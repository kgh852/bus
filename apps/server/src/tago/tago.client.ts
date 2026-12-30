import type { Arrival, BusPosition, RouteStop, Stop } from '@bus/shared';
import type { z } from 'zod';
import type { Metrics } from '../ops/metrics.js';
import type { Limiter } from './limiter.js';
import {
  arrivalRecord,
  type Page,
  positionRecord,
  readPage,
  readReasonCode,
  routeRecord,
  routeStopRecord,
  type RouteSummary,
} from './parse.js';

const PATHS = {
  routes: 'BusRouteInfo/GetRouteNoList',
  routeStops: 'BusRouteInfo/GetRouteAcctoThrghSttnList',
  positions: 'BusLcInfo/GetRouteAcctoBusLcList',
  arrivals: 'ArvlInfo/GetSttnAcctoArvlPrearngeInfoList',
} as const;

const DAILY_LIMIT = '22';

export type Operation = keyof typeof PATHS;

export interface Budget {
  remaining: number;
  limit: number;
}

export type TagoErrorKind = 'timeout' | 'network' | 'throttled' | 'exhausted' | 'key' | 'upstream';

const UNANSWERED: ReadonlySet<TagoErrorKind> = new Set(['timeout', 'network']);

export class TagoError extends Error {
  constructor(
    readonly operation: Operation,
    readonly kind: TagoErrorKind,
  ) {
    super(`tago ${operation} failed: ${kind}`);
  }
}

export interface TagoOptions {
  key: string;
  cityCode: string;
  baseUrl: string;
  timeoutMs?: number;
}

export interface TagoLog {
  warn(message: string): void;
}

interface Answer {
  status: number;
  body: string;
}

export class TagoClient {
  private readonly budgets = new Map<Operation, Budget>();
  private readonly cutShort = new Set<Operation>();

  constructor(
    private readonly options: TagoOptions,
    private readonly limiter: Limiter,
    private readonly metrics: Metrics,
    private readonly log: TagoLog,
  ) {}

  routes(): Promise<RouteSummary[]> {
    return this.list('routes', {}, routeRecord);
  }

  async routeStops(routeId: string): Promise<{ stops: Stop[]; order: RouteStop[] }> {
    const records = await this.list('routeStops', { routeId }, routeStopRecord);
    return {
      stops: records.map((record) => record.stop),
      order: records.map((record) => record.routeStop),
    };
  }

  positions(routeId: string): Promise<BusPosition[]> {
    return this.list('positions', { routeId }, positionRecord);
  }

  arrivals(stopId: string): Promise<Arrival[]> {
    return this.list('arrivals', { nodeId: stopId }, arrivalRecord);
  }

  budget(operation: Operation): Budget | null {
    return this.budgets.get(operation) ?? null;
  }

  private async list<T>(
    operation: Operation,
    parameters: Record<string, string>,
    record: z.ZodType<T>,
  ): Promise<T[]> {
    const items = await this.request(operation, parameters);
    const records: T[] = [];
    for (const item of items) {
      const parsed = record.safeParse(item);
      if (parsed.success) records.push(parsed.data);
      else this.metrics.tagoDropped.inc({ operation });
    }
    return records;
  }

  private async request(
    operation: Operation,
    parameters: Record<string, string>,
  ): Promise<unknown[]> {
    try {
      const items = await this.askTwice(operation, parameters);
      this.metrics.tagoRequests.inc({ operation, result: 'ok' });
      return items;
    } catch (error) {
      if (error instanceof TagoError) {
        this.metrics.tagoRequests.inc({ operation, result: error.kind });
      }
      throw error;
    }
  }

  private async askTwice(
    operation: Operation,
    parameters: Record<string, string>,
  ): Promise<unknown[]> {
    const ask = () =>
      this.limiter.run(async () => {
        const answer = await this.fetchOnce(operation, parameters);
        const items = this.readAnswer(operation, answer);
        this.limiter.succeeded();
        return items;
      });
    try {
      return await ask();
    } catch (error) {
      if (error instanceof TagoError && UNANSWERED.has(error.kind)) return ask();
      throw error;
    }
  }

  private async fetchOnce(
    operation: Operation,
    parameters: Record<string, string>,
  ): Promise<Answer> {
    const signal = AbortSignal.timeout(this.options.timeoutMs ?? 5_000);
    try {
      const response = await fetch(this.url(operation, parameters), { signal });
      if (response.ok) this.recordBudget(operation, response.headers);
      return { status: response.status, body: await response.text() };
    } catch {
      throw new TagoError(operation, signal.aborted ? 'timeout' : 'network');
    }
  }

  private url(operation: Operation, parameters: Record<string, string>): string {
    const query = new URLSearchParams({
      serviceKey: this.options.key,
      _type: 'json',
      cityCode: this.options.cityCode,
      pageNo: '1',
      numOfRows: '500',
      ...parameters,
    });
    return `${this.options.baseUrl}/${PATHS[operation]}?${query}`;
  }

  private recordBudget(operation: Operation, headers: Headers): void {
    const remaining = headers.get('x-ratelimit-remaining');
    const limit = headers.get('x-ratelimit-limit');
    if (!remaining || !limit || !/^\d+$/.test(remaining) || !/^[1-9]\d*$/.test(limit)) return;
    this.setBudget(operation, { remaining: Number(remaining), limit: Number(limit) });
  }

  private readAnswer(operation: Operation, answer: Answer): unknown[] {
    if (answer.status === 429) throw this.throttled(operation, answer.body);
    if (answer.status === 401 || answer.status === 403) throw new TagoError(operation, 'key');
    const page = answer.status === 200 ? readPage(answer.body) : null;
    if (!page) throw new TagoError(operation, 'upstream');
    this.warnWhenCutShort(operation, page);
    return page.items;
  }

  private warnWhenCutShort(operation: Operation, { items, total }: Page): void {
    if (total <= items.length || this.cutShort.has(operation)) return;
    this.cutShort.add(operation);
    this.log.warn(`tago ${operation} sent ${items.length} of ${total} records`);
  }

  private throttled(operation: Operation, body: string): TagoError {
    if (readReasonCode(body) === DAILY_LIMIT) {
      this.setBudget(operation, { remaining: 0, limit: this.budget(operation)?.limit ?? 1 });
      return new TagoError(operation, 'exhausted');
    }
    this.limiter.pause();
    return new TagoError(operation, 'throttled');
  }

  private setBudget(operation: Operation, budget: Budget): void {
    this.budgets.set(operation, budget);
    this.metrics.tagoRemaining.set({ operation }, budget.remaining);
  }
}
