# 0001 Sweep the city slowly and estimate in between

## Context

The map shows every bus at once. TAGO returns one route per call and allows 10,000 position calls a
day. On 2026-12-29 at least 145 routes had buses, so the city every 10 seconds for 18 hours would
take 939,600 calls.

## Options

| Option | For | Against |
|---|---|---|
| Poll only opened routes | Always real | Not the whole city, which is the point |
| Poll everything evenly | Simple | One update every 16 minutes |
| Sweep every 3 minutes while someone watches, estimate in between, chosen route every 5 seconds | The city moves and the chosen bus is exact | Estimates are wrong in traffic |

## Decision

The third. Intervals grow as the calls left shrink. Estimated buses look different from real ones.

## Costs

- About 6 hours of continuous watching a day.
- Buses move in straight lines between stops.

## Revisit when

- The limit is raised: shorten `BUS_SWEEP_INTERVAL`.
- The median of `bus_estimate_error_meters` stays above 300 m.
