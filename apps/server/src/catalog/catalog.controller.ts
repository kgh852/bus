import type { Catalog } from '@bus/shared';
import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { gzipSync } from 'node:zlib';
import { CatalogService } from './catalog.service.js';

interface Encoded {
  version: string;
  plain: Buffer;
  gzip: Buffer;
}

@Controller('api/catalog')
export class CatalogController {
  private encoded: Encoded | null = null;

  constructor(@Inject(CatalogService) private readonly service: CatalogService) {}

  @Get()
  get(@Req() request: Request, @Res() response: Response): void {
    const catalog = this.service.current();
    if (!catalog) {
      response.status(503).end();
      return;
    }
    const etag = `"${catalog.version}"`;
    response.set({ etag, 'cache-control': 'no-cache', vary: 'accept-encoding' });
    if (request.headers['if-none-match']?.includes(etag)) {
      response.status(304).end();
      return;
    }
    const { plain, gzip } = this.encode(catalog);
    const zipped = request.acceptsEncodings('gzip') === 'gzip';
    if (zipped) response.set('content-encoding', 'gzip');
    response.set('content-type', 'application/json; charset=utf-8');
    response.end(zipped ? gzip : plain);
  }

  private encode(catalog: Catalog): Encoded {
    if (this.encoded?.version !== catalog.version) {
      const plain = Buffer.from(JSON.stringify(catalog));
      this.encoded = { version: catalog.version, plain, gzip: gzipSync(plain) };
    }
    return this.encoded;
  }
}
