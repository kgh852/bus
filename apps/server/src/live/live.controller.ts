import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CatalogService } from '../catalog/catalog.service.js';
import { LiveStreams } from './live.streams.js';

@Controller('api/live')
export class LiveController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(LiveStreams) private readonly streams: LiveStreams,
  ) {}

  @Get()
  open(
    @Query('route') route: unknown,
    @Query('stop') stop: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): void {
    const catalog = this.catalog.current();
    if (!catalog) throw new ServiceUnavailableException();
    const viewer = {
      routeId: known(route, (id) => this.catalog.hasRoute(id)),
      stopId: known(stop, (id) => this.catalog.hasStop(id)),
    };
    this.streams.open(viewer, request.ip ?? '', catalog.version, response);
  }
}

function known(value: unknown, exists: (id: string) => boolean): string | null {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException();
  if (!exists(value)) throw new NotFoundException();
  return value;
}
