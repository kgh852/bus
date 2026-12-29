import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from '@prometheus-io/client';
import type { NextFunction, Request, Response } from 'express';

const EVENT_STREAM = 'text/event-stream';

export class Metrics {
  readonly registry = new Registry();

  readonly tagoRequests = new Counter({
    name: 'bus_tago_requests_total',
    help: 'Calls to TAGO',
    labelNames: ['operation', 'result'],
    registers: [this.registry],
  });

  readonly tagoDropped = new Counter({
    name: 'bus_tago_dropped_records_total',
    help: 'Records from TAGO that could not be read',
    labelNames: ['operation'],
    registers: [this.registry],
  });

  readonly tagoRemaining = new Gauge({
    name: 'bus_tago_remaining',
    help: 'Calls left today as reported by TAGO',
    labelNames: ['operation'],
    registers: [this.registry],
  });

  readonly viewers = new Gauge({
    name: 'bus_viewers',
    help: 'Open live streams',
    registers: [this.registry],
  });

  readonly positionAge = new Gauge({
    name: 'bus_position_age_seconds',
    help: 'Age of the oldest real position on the map, 0 when nobody watches',
    registers: [this.registry],
  });

  readonly estimateError = new Histogram({
    name: 'bus_estimate_error_meters',
    help: 'Distance between the estimate and the next real position after 30 s or more',
    buckets: [50, 100, 200, 300, 500, 1000, 2000, 5000],
    registers: [this.registry],
  });

  private readonly requests = new Counter({
    name: 'bus_http_requests_total',
    help: 'HTTP requests answered',
    labelNames: ['route', 'code'],
    registers: [this.registry],
  });

  private readonly duration = new Histogram({
    name: 'bus_http_request_duration_seconds',
    help: 'Time to answer an HTTP request',
    labelNames: ['route', 'code'],
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  readonly observeHttp = (request: Request, response: Response, next: NextFunction): void => {
    const started = performance.now();
    response.once('close', () => {
      const labels = { route: routePattern(request), code: String(response.statusCode) };
      this.requests.inc(labels);
      if (response.getHeader('content-type') === EVENT_STREAM) return;
      this.duration.observe(labels, (performance.now() - started) / 1000);
    });
    next();
  };
}

function routePattern(request: Request): string {
  const route = request.route as { path?: unknown } | undefined;
  return typeof route?.path === 'string' ? route.path : 'unmatched';
}
