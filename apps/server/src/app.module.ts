import { type DynamicModule, Module } from '@nestjs/common';
import { CatalogController } from './catalog/catalog.controller.js';
import { CatalogService, type Log } from './catalog/catalog.service.js';
import { CatalogStore } from './catalog/catalog.store.js';
import type { Config } from './config/config.js';
import { Metrics } from './ops/metrics.js';
import { Readiness } from './ops/readiness.js';
import { Limiter } from './tago/limiter.js';
import { TagoClient } from './tago/tago.client.js';

@Module({})
export class AppModule {
  static create(config: Config, log: Log): DynamicModule {
    return {
      module: AppModule,
      controllers: [CatalogController],
      providers: [
        Metrics,
        Readiness,
        {
          provide: TagoClient,
          inject: [Metrics],
          useFactory: (metrics: Metrics) =>
            new TagoClient(
              { key: config.tagoKey, cityCode: config.cityCode },
              new Limiter(),
              metrics,
            ),
        },
        {
          provide: CatalogStore,
          useFactory: () =>
            new CatalogStore(config.databaseUrl, (error) =>
              log.warn(`database connection lost: ${error.message}`),
            ),
        },
        {
          provide: CatalogService,
          inject: [TagoClient, CatalogStore, Readiness],
          useFactory: (tago: TagoClient, store: CatalogStore, readiness: Readiness) =>
            new CatalogService(tago, store, readiness, log),
        },
      ],
    };
  }
}
