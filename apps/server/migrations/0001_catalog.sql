create table routes (
  id text primary key,
  name text not null,
  type text not null,
  start_name text not null,
  end_name text not null
);

create table stops (
  id text primary key,
  name text not null,
  number text,
  lat double precision not null,
  lng double precision not null
);

create table route_stops (
  route_id text not null references routes (id) on delete cascade,
  position integer not null,
  stop_id text not null references stops (id),
  stop_order integer not null,
  direction smallint not null check (direction in (0, 1)),
  primary key (route_id, position)
);
