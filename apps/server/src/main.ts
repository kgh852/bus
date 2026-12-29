import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { fileURLToPath } from 'node:url';
import { AppModule } from './app.module.js';
import { CatalogService } from './catalog/catalog.service.js';
import { CatalogStore } from './catalog/catalog.store.js';
import { CollectorService } from './collector/collector.service.js';
import { loadConfig } from './config/config.js';
import { LiveStreams } from './live/live.streams.js';
import { createLogger } from './ops/logger.js';
import { Metrics } from './ops/metrics.js';
import { createOpsServer } from './ops/ops.server.js';
import { Readiness } from './ops/readiness.js';
import { serveWeb } from './web/web.js';

const WEB_DIRECTORY = fileURLToPath(new URL('../../web/dist', import.meta.url));

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.create(config, logger), {
    logger,
    forceCloseConnections: true,
  });
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustedProxies);
  const metrics = app.get(Metrics);
  const readiness = app.get(Readiness);
  app.use(metrics.observeHttp);
  serveWeb(app, WEB_DIRECTORY);

  const ops = createOpsServer(metrics, readiness);
  ops.listen(config.opsPort);
  await app.listen(config.port);
  const catalog = app.get(CatalogService);
  catalog.start();
  const collector = app.get(CollectorService);
  collector.start();
  logger.log(`listening on ${config.port}, ops on ${config.opsPort}`);

  const stop = async (signal: string) => {
    logger.log(`stopping on ${signal}`);
    readiness.setDraining();
    collector.stop();
    app.get(LiveStreams).close();
    catalog.stop();
    await app.close();
    await app.get(CatalogStore).close();
    process.exit(0);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
