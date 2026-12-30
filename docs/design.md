# Design

Status: approved by the owner on 2026-12-29, not built yet. Lines marked *proposal* are choices made
while writing this; they stand until the owner changes them.

## Intent

A web map that shows every bus in Changwon moving at the same time, in the style of
[train.lth.so/map](https://train.lth.so/map), and tells when a bus reaches a stop.

Given by the owner:

- NestJS, deployed to the existing homelab cluster.
- Changwon first.
- All routes on one map. Showing only a chosen route is not what this is for.
- Between real updates buses move by estimate. A clicked route shows real positions every 5 seconds.

### Goals

- Opening the page shows the whole city, with no search or login first.
- Clicking a bus or route switches it to real positions within one update.
- Clicking a stop lists the next buses with minutes and stops left.
- A visitor can always tell a real position from an estimated one, and how old it is.
- The daily API limit slows updates down step by step. It never breaks the page without a word.

### Non-goals for the first version

Login, alerts, delay statistics, stored position history, other cities, route planning, native app.

### What would make it a failure

- An estimated position is presented as a real one.
- One forgotten browser tab uses up the day's calls.
- The API key reaches a browser, a log line or the repository.

## What a user sees

*Proposal.* UI text is Korean, because the riders are.

```
┌──────────────────────────────────────────────────────────┐
│ [ 노선 또는 정류장 검색 ]                         ◎ 내 위치  │
│                                                          │
│        (100)→            ·(53)→                          │
│                 ○ 산호시장입구                             │
│   ·(160)→                          (106)→                │
│                                                          │
│ 버스 630대 · 실제 위치 2분 전                                │
└──────────────────────────────────────────────────────────┘
```

| Action | Result |
|---|---|
| Open the page | Every running bus. Estimated ones are drawn lighter. |
| Click a bus or pick a route | Its stops and line appear, other buses fade, positions are real and refresh every 5 seconds |
| Click or search a stop | Every route that stops there. Arrivals: route, minutes, stops left, time of arrival in Korean time (none when under a minute away), low-floor bus or not, refreshed every 30 seconds and counted down in between; then the routes with no bus coming |
| The same with a route chosen | That route first: its next four buses and how far apart they are now. The route stays chosen only if it stops there |
| Zoom | All stops as dots from zoom 12.5 and with names from 13; stops of the chosen route from 10 and 10.5. Names that would overlap are left out |
| Click an arrival | The map moves to that vehicle, matched by its number plate |
| My location | Nearby stops. The position stays in the browser and is never sent to the server |
| Hide the tab, or no input for 10 minutes | Updates stop. Coming back or pressing "계속 보기" resumes them |

## What the API gives

Source: TAGO, Ministry of Land, Infrastructure and Transport, city code `38010`. The city's own API
closes on 2027-01-01 and takes no new users, so it is not an option.

| Service | Operation | Used for |
|---|---|---|
| `BusRouteInfo` | `GetRouteNoList`, `GetRouteAcctoThrghSttnList` | Routes, and the stops of each route with names and coordinates |
| `BusLcInfo` | `GetRouteAcctoBusLcList` | Positions of the buses on **one** route |
| `ArvlInfo` | `GetSttnAcctoArvlPrearngeInfoList` | Arrivals at one stop |

Measured on 2026-12-29 between about 10:20 and 11:10, from the owner's PC:

| Finding | Consequence |
|---|---|
| 169 routes, 2,766 stops | Small enough to keep in memory |
| 145 routes had 630 buses; 5 more routes failed to answer | One picture of the city costs about 145 calls |
| The limit is 10,000 calls a day for each operation checked, reported in `X-RateLimit-Remaining` | The header is the call counter; we keep none of our own |
| More than 10 calls in a second give HTTP 429, whose headers show that limit and not the daily one | At most 3 calls at a time and 5 starts a second; the headers of a 429 are ignored |
| Most coordinates changed on nearly every 5-second poll | 5 seconds is worth asking for |
| Responses carry no measurement time | We show when we fetched it, not when the bus was there |
| The stop number (`nodeord`) of a bus is often missing from the route's stop list, and can be hundreds of metres from its coordinates | It tells the direction only; the coordinates tell the position |
| One stop list covers both directions, with gaps in its numbers | A route is one path, there and back |
| `arrtime` is in seconds. `0` with 0 stops left is a bus that has passed: all 22 found on 2026-12-30 were 293 m to 3.2 km beyond the stop | Left out |
| Arrivals name only the next bus of a route, rarely two | The buses behind it are worked out from their positions. An arrival may come without a plate; then the bus with the closest number of stops left, at most 3 off, is taken for the same one |
| `GetRouteInfoIem` has headways for Saturday and Sunday, but the weekday one is missing for 167 of 169 routes and 0 for the other two (2026-12-30) | Not used. The page shows how far apart the coming buses are now |

Not known yet: when the daily limit resets, and whether a higher limit will be granted.

## Approaches

### Showing the whole city

At 18 hours a day, 145 routes need 939,600 calls at 10 seconds and 156,600 at one minute.
The limit is 10,000.

| Option | For | Against |
|---|---|---|
| Poll only routes someone opened | Always real, few calls | Not the whole city; rejected by the owner |
| Poll everything evenly all day | Simple | One update every 16 minutes |
| **Slow sweep of all routes, estimate in between, clicked route every 5 s** (*chosen*) | Whole city moves, and the bus you care about is exact | Estimates are wrong in traffic and at long stops |

### Sending updates to the browser

| Option | For | Against |
|---|---|---|
| Browser polls our server | Simplest | Delay on top of the 5 seconds |
| **Server-Sent Events** (*proposal*) | One direction is all we need; browsers reconnect by themselves | One open connection per viewer |
| WebSocket | Both directions | Nothing to send upstream |

### Keeping data

| Option | For | Against |
|---|---|---|
| Memory only | No dependency | A restart while TAGO is down leaves no routes or stops |
| **Memory for positions, Postgres for routes and stops** (*proposal*) | Starts without TAGO; Postgres already runs in the lab | Positions are lost on restart, for up to one sweep |
| Redis as well | Shares positions between pods | There is only one pod |

## Architecture

```mermaid
flowchart LR
  tago["TAGO API"] --> client["tago client: 3 at a time, budget"]
  client --> collector["collector"]
  client --> catalog["catalog"]
  catalog <--> pg[(Postgres)]
  collector --> state["live state, in memory"]
  state --> sse["live API, SSE"]
  catalog --> rest["catalog API"]
  sse --> web["browser: MapLibre, estimator"]
  rest --> web
```

One repository with three parts (*proposal*): `apps/server` (NestJS, also serves the built web
files), `apps/web` (React, Vite, MapLibre GL), `packages/shared` (types and the estimator).

| Server module | Does |
|---|---|
| `config` | Reads and validates `BUS_*`, prints every problem at once |
| `tago` | The only code that calls TAGO: parsing, concurrency, timeouts, retries, budget |
| `catalog` | Routes and stops: refreshed at 04:00 KST, stored in Postgres, served with an ETag |
| `collector` | Decides which route or stop to fetch next |
| `live` | Latest positions, who is watching what, the event stream |
| `ops` | `/healthz`, `/readyz`, `/metrics` on a separate port |

### Endpoints

| Path | Returns |
|---|---|
| `GET /api/catalog` | Routes, stops and the stop order of each route |
| `GET /api/live?route=<id>&stop=<id>` | Event stream. Both parameters are optional; at most one of each. Unknown IDs get 404 and never reach TAGO |

Events: `snapshot` once on connect, then `positions` per route, `arrivals` for the chosen stop, and
`status` with the current intervals. A `beat` every 20 seconds keeps proxies from closing the
stream; a page that hears nothing for 50 seconds opens a new one. A refused stream makes the page load the
catalog again, because its route or stop may be gone. Changing the selection opens a new stream.

### Deciding what to fetch

- Nobody watching: no position or arrival calls at all.
- Someone watching: sweep the running routes, spread evenly over the sweep interval.
- First viewer after a pause: sweep at once, routes with the most buses first. Buses appear as
  answers arrive; the full picture takes about 35 seconds.
- A route that answered with no buses is asked again only every 15 minutes. After a pause of 30 minutes or
  more it is swept at once like the others, so the first visitor of the morning sees a full map.
- Chosen routes go ahead of the sweep. Ten people on one route cost the same as one.
- At most 5 chosen routes get the short interval; with more, they take turns.
- Calls for chosen routes start at least 1 second apart, for chosen stops 1.5 seconds, longer when calls run
  low. So a visitor who keeps changing the choice costs no more than five fixed routes or twenty stops.

Intervals follow the calls left today. Shares are of the limit in the response header, so a higher
limit needs no code change.

| Calls left | Whole city | Chosen route |
|---|---|---|
| over 50 % | 3 min | 5 s |
| 25 to 50 % | 5 min | 10 s |
| 10 to 25 % | 10 min | 30 s |
| 2 to 10 % | 20 min | 60 s |
| under 2 % | stopped | stopped |

With 145 routes this lasts about 6.7 hours of continuous watching a day, or 5.7 hours with one route
always chosen. When it stops, the page says so and shows the last real positions without moving them.
After that one probe call every 15 minutes finds out when the limit has reset.

Arrivals have their own 10,000 calls: 30 seconds per chosen stop, 60 below 25 %, stopped below 2 %.

### Estimating a position

The estimator is a pure function in `packages/shared`. The browser uses it to draw; the server uses
it to measure how wrong it is.

1. The path of a route is the line through its stops in order.
2. Place the real position on the path segments around the reported `nodeord`, which separates
   the two directions. Each segment away from it counts as 15 m farther, so a few metres of GPS error near the
   turn do not turn the bus around. If the nearest of them is over 300 m away, the bus is off its route: draw it
   at its coordinates and do not move it.
3. Move along the path at a constant 18 km/h. The estimate starts at the coordinates and drifts onto
   the path over 300 m, so a bus does not jump sideways.
4. Stop after twice the shortest sweep interval and stand still.
5. A bus at the first or last stop does not move until a real position says it left.
6. On a new real position, glide there in 2 to 5 seconds, as long as the last two are apart, so a chosen
   route moves without stopping. Jump if it is more than 500 m away.

Checked on 2026-12-29 around 11:35 against 16 routes and 161 buses recorded every 30 seconds for 6
minutes:

| After | Not moving at all | 18 km/h | Speed measured over the last 60 s |
|---|---|---|---|
| 60 s | 228 m | 160 m | 130 m |
| 120 s | 491 m | 205 m | 228 m |
| 180 s | 752 m | **235 m** | 330 m |

These are medians. At 180 s one bus in ten was more than about 800 m off. A measured speed is better only
for the first minute, because it catches a red light or a clear road and carries it too far, so every
bus gets the same speed. 95 % of positions were within 300 m of their route.

Minutes for the buses behind the next one of a chosen route use the distance along the path at 7 m/s and are shown
with "약", their time of arrival with "쯤". On 2026-12-30 around 08:50, 30 arrivals more than 5 minutes away matched TAGO's own times best near that
speed. A bus still at the first stop is left out, and waiting at the turn is not counted.

This is one weekday morning. `bus_estimate_error_meters`, the distance between the estimate and the next
real position, keeps measuring. Target: median under 300 m at the 3-minute interval. If it is missed,
the result is written down and the method is changed, not the target.

Stops are about 360 m apart (median on three routes), so straight lines between them cut corners.
The first version accepts that; road geometry from OpenStreetMap is the next step if it looks wrong.

## Failures

| What happens | What the app does |
|---|---|
| TAGO times out or drops a connection | 5 s timeout, one retry that waits its turn like any other call, then the next round. The old position stays and ages |
| HTTP 429 for too many calls in a second | Pause all calls, starting at 5 s and doubling to 60 s |
| Error inside an HTTP 200 body, or a field that does not parse | Counted and dropped. One bad bus does not drop its route |
| No answer for 30 seconds | Collection goes on, the page says live data is unavailable and buses stand still |
| Arrivals fail or are used up | The map is not affected, a stop says its arrivals cannot be loaded |
| Key rejected | Collection stops, an error is logged and counted, the page says live data is unavailable |
| Postgres down after start | No effect until the next catalog refresh, which is tried again until it can be stored |
| Postgres down at start | Not ready until it answers |
| First start with an empty database | Loads the catalog from TAGO, about 170 calls, and is not ready until then |
| Catalog refresh fails | The previous catalog stays; it is replaced only as a whole. Tried again after 1 minute, doubling to 1 hour, until it works |
| TAGO has more records than the 500 asked for | The rest is missing; a warning is logged once per operation. In Changwon the longest list has 198 |
| Map background unavailable | Buses move over an empty background |
| Restart or deploy | Streams close, browsers reconnect, positions fill again |

## Running it

- One replica. A second would double the calls. During a rollout two pods overlap briefly, which is
  acceptable because both read the same remaining count.
- Shuts down cleanly on SIGTERM: fail `/readyz`, end the streams, exit.
- Non-root, read-only root filesystem, no capabilities, no Kubernetes token. Outgoing traffic only to
  TAGO, Postgres and DNS. Image for linux/amd64 and linux/arm64.
- Manifests, secrets and DNS live in the lab repository.
- The four TAGO approvals end on **2028-12-29** and must be extended before that.

| Variable | Default | Notes |
|---|---|---|
| `BUS_TAGO_KEY` | required, secret | Sent in the query string, so upstream URLs are never logged |
| `BUS_DATABASE_URL` | required, secret | |
| `BUS_PORT` | `8080` | |
| `BUS_OPS_PORT` | `9090` | Never public |
| `BUS_TRUSTED_PROXIES` | `0` | Number of proxies in front, needed to see the client address |
| `BUS_CITY_CODE` | `38010` | |
| `BUS_SWEEP_INTERVAL` | `3m` | Shortest whole-city interval; the slower steps scale from it |
| `BUS_FOCUS_INTERVAL` | `5s` | Shortest chosen-route interval; the slower steps scale from it |
| `BUS_LOG_LEVEL` | `info` | |

Metrics: `bus_http_requests_total` and `bus_http_request_duration_seconds` with labels `route` and
`code`, event streams left out of the duration; `bus_tago_requests_total` by operation and result;
`bus_tago_remaining` by operation; `bus_position_age_seconds`; `bus_viewers`;
`bus_estimate_error_meters`.

## Security

- The key is used only by the server. The browser never calls TAGO.
- Anyone can open the page, so visitors must not be able to spend calls freely: fixed intervals, IDs
  checked against the catalog, at most 5 routes and 20 stops at full speed, more take turns, 20 streams per client
  address and 200 in total. Mobile carriers put many people behind one address, so the first of the
  two stream limits is not strict. Limits are *proposals*.
- Client addresses are held in memory for the stream limit and never logged or stored.

## Testing

- `tago`: recorded real responses, including an empty list, a single item, a 429 and an error body.
- `collector`: a fake clock and a fake TAGO check the calls made for each row of the interval table,
  and that zero viewers means zero calls.
- Estimator: a bus between listed stops, off its route, at the terminal, and going back on the road it
  came by.
- `catalog`: real Postgres.
- Whole app: a fake TAGO, a browser, a click on a route and on a stop.
- CI never calls the real TAGO.

## Later

- Ask for a higher limit with an operating account once the service is up. One sweep a minute all day
  needs about 157,000 calls, and `BUS_SWEEP_INTERVAL=1m`.
- Road geometry instead of straight lines.
- Stored positions and delay statistics.

## Left to the builder

Library versions, database access library and visual style. Map background: [ADR 0003](adr/0003-openfreemap.md).
