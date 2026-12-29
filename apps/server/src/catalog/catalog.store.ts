import type { Catalog, Route, RouteStop, Stop } from '@bus/shared';
import { runner } from 'node-pg-migrate';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createCatalog } from './catalog.js';

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));

const INSERT_ROUTES = `
  insert into routes (id, name, type, start_name, end_name)
  select id, name, type, "startName", "endName"
  from jsonb_to_recordset($1) as r (id text, name text, type text, "startName" text, "endName" text)`;

const INSERT_STOPS = `
  insert into stops (id, name, number, lat, lng)
  select id, name, number, lat, lng
  from jsonb_to_recordset($1)
    as s (id text, name text, number text, lat double precision, lng double precision)`;

const INSERT_ROUTE_STOPS = `
  insert into route_stops (route_id, position, stop_id, stop_order, direction)
  select "routeId", position, "stopId", "order", direction
  from jsonb_to_recordset($1)
    as x ("routeId" text, position integer, "stopId" text, "order" integer, direction smallint)`;

const SELECT_ROUTES = `
  select r.id, r.name, r.type, r.start_name as "startName", r.end_name as "endName",
    jsonb_agg(
      jsonb_build_object('stopId', x.stop_id, 'order', x.stop_order, 'direction', x.direction)
      order by x.position
    ) as stops
  from routes r join route_stops x on x.route_id = r.id
  group by r.id`;

type RouteRow = Omit<Route, 'stops'> & { stops: RouteStop[] };

export class CatalogStore {
  private readonly pool: pg.Pool;
  private migrated = false;

  constructor(
    private readonly databaseUrl: string,
    onIdleError: (error: Error) => void = () => {},
  ) {
    this.pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 2,
      connectionTimeoutMillis: 5_000,
      query_timeout: 30_000,
    });
    this.pool.on('error', onIdleError);
  }

  async load(): Promise<Catalog | null> {
    await this.migrate();
    const routes = await this.pool.query<RouteRow>(SELECT_ROUTES);
    const stops = await this.pool.query<Stop>('select id, name, number, lat, lng from stops');
    return routes.rows.length === 0 ? null : createCatalog(routes.rows.map(toRoute), stops.rows);
  }

  async replace(catalog: Catalog): Promise<void> {
    await this.migrate();
    const routeStops = catalog.routes.flatMap((route) =>
      route.stops.map((stop, position) => ({ ...stop, routeId: route.id, position })),
    );
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query('delete from route_stops');
      await client.query('delete from routes');
      await client.query('delete from stops');
      await client.query(INSERT_ROUTES, [JSON.stringify(catalog.routes)]);
      await client.query(INSERT_STOPS, [JSON.stringify(catalog.stops)]);
      await client.query(INSERT_ROUTE_STOPS, [JSON.stringify(routeStops)]);
      await client.query('commit');
      client.release();
    } catch (error) {
      client.release(true);
      throw error;
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }

  private async migrate(): Promise<void> {
    if (this.migrated) return;
    await runner({
      databaseUrl: this.databaseUrl,
      dir: MIGRATIONS,
      direction: 'up',
      migrationsTable: 'migrations',
      log: () => {},
    });
    this.migrated = true;
  }
}

function toRoute(row: RouteRow): Route {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    startName: row.startName,
    endName: row.endName,
    stops: row.stops.map(({ stopId, order, direction }) => ({ stopId, order, direction })),
  };
}
