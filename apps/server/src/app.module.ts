import { type DynamicModule, Module } from '@nestjs/common';
import type { Config } from './config/config.js';
import { Metrics } from './ops/metrics.js';
import { Readiness } from './ops/readiness.js';

export const CONFIG = Symbol('config');

@Module({})
export class AppModule {
  static create(config: Config): DynamicModule {
    return {
      module: AppModule,
      providers: [{ provide: CONFIG, useValue: config }, Metrics, Readiness],
    };
  }
}
