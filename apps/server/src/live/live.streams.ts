import { type Snapshot, staleAfter } from '@bus/shared';
import type { Response } from 'express';
import type { LiveChange, LiveState } from './live.state.js';
import type { StreamLimits } from './stream-limits.js';
import type { Viewer, Viewers } from './viewers.js';

interface Stream {
  viewer: Viewer;
  response: Response;
}

export interface StreamOptions {
  heartbeatMs: number;
}

const MOST_WAITING_BYTES = 1024 * 1024;
const HEADERS = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-store',
  'x-accel-buffering': 'no',
};

export class LiveStreams {
  private readonly streams = new Set<Stream>();
  private readonly heartbeat: NodeJS.Timeout;
  private readonly unsubscribe: () => void;
  private closed = false;

  constructor(
    private readonly live: LiveState,
    private readonly viewers: Viewers,
    private readonly limits: StreamLimits,
    options: StreamOptions,
  ) {
    this.unsubscribe = live.on((change) => this.publish(change));
    this.heartbeat = setInterval(() => this.sendAll(event('beat', 0)), options.heartbeatMs);
    this.heartbeat.unref();
  }

  open(viewer: Viewer, address: string, catalogVersion: string, response: Response): void {
    if (response.destroyed) return;
    if (this.closed) return void response.status(503).end();
    const place = this.limits.take(address);
    if (typeof place === 'string') {
      return void response.status(place === 'address' ? 429 : 503).end();
    }
    const stream = { viewer, response };
    const leave = this.viewers.add(viewer);
    this.streams.add(stream);
    response.once('close', () => {
      this.streams.delete(stream);
      leave();
      place();
    });
    response.writeHead(200, HEADERS);
    this.send(stream, event('snapshot', this.snapshot(viewer, catalogVersion)));
  }

  close(): void {
    this.closed = true;
    clearInterval(this.heartbeat);
    this.unsubscribe();
    for (const { response } of this.streams) response.end();
  }

  private snapshot(viewer: Viewer, catalogVersion: string): Snapshot {
    const now = Date.now();
    const status = this.live.status();
    const oldest = now - staleAfter(status);
    return {
      catalogVersion,
      now,
      positions: this.live.positions().filter((route) => route.fetchedAt >= oldest),
      arrivals: viewer.stopId ? this.live.arrivals(viewer.stopId) : null,
      status,
    };
  }

  private publish(change: LiveChange): void {
    const text = event(change.type, change.data);
    if (change.type === 'arrivals') this.sendAll(text, change.data.stopId);
    else this.sendAll(text);
  }

  private sendAll(text: string, stopId?: string): void {
    for (const stream of this.streams) {
      if (stopId === undefined || stream.viewer.stopId === stopId) this.send(stream, text);
    }
  }

  private send({ response }: Stream, text: string): void {
    response.write(text);
    if (response.writableLength > MOST_WAITING_BYTES) response.destroy();
  }
}

function event(type: string, data: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}
