import { createServer, type Server } from 'node:http';
import type { Metrics } from './metrics.js';
import type { Readiness } from './readiness.js';

export function createOpsServer(metrics: Metrics, readiness: Readiness): Server {
  return createServer(async (request, response) => {
    switch (request.url) {
      case '/healthz':
        response.writeHead(200).end('ok');
        return;
      case '/readyz':
        response.writeHead(readiness.ok ? 200 : 503).end(readiness.ok ? 'ok' : 'not ready');
        return;
      case '/metrics':
        response
          .writeHead(200, { 'content-type': metrics.registry.contentType })
          .end(await metrics.registry.metrics());
        return;
      default:
        response.writeHead(404).end();
    }
  });
}
