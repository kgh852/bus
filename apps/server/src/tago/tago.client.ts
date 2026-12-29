import type { Arrival, BusPosition, RouteStop, Stop } from '@bus/shared';
import type { z } from 'zod';
import type { Metrics } from '../ops/metrics.js';
import type { Limiter } from './limiter.js';
import {
  arrivalRecord,
  positionRecord,
  readItems,
  readReasonCode,
  routeRecord,
  routeStopRecord,
  type RouteSummary,
} from './parse.js';

export const TAGO_URL = 'https://apis.data.go.kr/1613000';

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
  baseUrl?: string;
  timeoutMs?: number;
}

interface Answer {
  status: number;
  body: string;
}

export class TagoClient {
  private readonly budgets = new Map<Operation, Budget>();

  constructor(
    private readonly options: TagoOptions,
    private readonly limiter: Limiter,
    private readonly metrics: Metrics,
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
    const items = await this.limiter.run(() => this.request(operation, parameters));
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
      const answer = await this.fetchTwice(operation, parameters);
      const items = this.readAnswer(operation, answer);
      this.limiter.succeeded();
      this.metrics.tagoRequests.inc({ operation, result: 'ok' });
      return items;
    } catch (error) {
      if (error instanceof TagoError) {
        this.metrics.tagoRequests.inc({ operation, result: error.kind });
      }
      throw error;
    }
  }

  private async fetchTwice(
    operation: Operation,
    parameters: Record<string, string>,
  ): Promise<Answer> {
    try {
      return await this.fetchOnce(operation, parameters);
    } catch {
      return this.fetchOnce(operation, parameters);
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
    return `${this.options.baseUrl ?? TAGO_URL}/${PATHS[operation]}?${query}`;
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
    const items = answer.status === 200 ? readItems(answer.body) : null;
    if (!items) throw new TagoError(operation, 'upstream');
    return items;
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
