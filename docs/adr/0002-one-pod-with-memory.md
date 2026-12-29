# 0002 One pod, positions in memory

## Context

Something has to hold the latest positions and make sure each route is fetched once.

## Options

| Option | For | Against |
|---|---|---|
| One pod, memory | No extra dependency; calls cannot double | No second pod; positions refill after a restart |
| Several pods with Redis and a lock | Survives losing a pod | A second dependency and a lock, for data that is minutes old |
| Collector and web as two deployments | Web can scale | Needs Redis between them |

## Decision

The first. Postgres keeps only routes and stops, so the app can start while TAGO is down.

## Costs

- A deploy closes all streams and the map refills for up to a minute.
- Two pods overlap briefly in a rollout and both make calls.

## Revisit when

- Open streams regularly pass 150 of the 200 allowed.
