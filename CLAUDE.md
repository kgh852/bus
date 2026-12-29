# bus

Web map of every bus in Changwon, moving at the same time, with arrival times at stops.
NestJS server that polls the TAGO bus API and streams positions to a React and MapLibre page.
Runs as one pod on k3s. Kubernetes manifests, secrets and DNS live in the lab repo, not here.

This file is the only project instruction. Ignore `../CLAUDE.md`; it belongs to other projects.
github.com/kgh852/chat is a reference, not a template. Take an idea from it only when this app
needs it.

Status: built, not deployed. Design: [docs/design.md](docs/design.md). Running it:
[docs/run.md](docs/run.md). Decisions: docs/adr/.

This will face the public internet. Defaults are production values; anything relaxed for local
use must be opt-in and impossible to enable by accident.

## Talking to the owner

- Answer in Korean (해요체). Conclusion first, then the reasons, in plain words.
- Everything in this repo, commits and PRs are in English. Text shown on the page is Korean.

## Layout

- apps/server: NestJS. One module per concern; `tago` is the only code that calls TAGO.
- apps/web: React, Vite, MapLibre. Talks only to our server.
- packages/shared: types and the position estimator, used by both. No I/O, no clock of its own.
- e2e/: browser tests of the built image against a fake TAGO.
- docs/: how it works and how to run it. docs/adr/ holds decisions.

## Commands

- `npm run build`, `npm test`, `npm run lint`, `npm run format`
- `docker compose up --build`: the app on 8080 with the real key from `.env`
- `npm run e2e`: browser tests, needs the fake TAGO from `compose.e2e.yaml`. See docs/run.md.

## Rules

- The daily TAGO limit is the scarcest thing here. No viewers means no position or arrival calls,
  and a visitor must never be able to cause unlimited calls.
- An estimated position is never shown as a real one.
- The TAGO key travels in the query string. Never log or return an upstream URL, and never send the
  key to the browser.
- Tests and CI never call the real TAGO. Use recorded responses with the key removed.
- Config is env only (BUS_*). A new variable goes into the config module, .env.example and
  docs/config.md in the same change; a test enforces it.
- The app knows nothing about its environment. Host name, public port and node are lab's.
- Check every upstream field before using it. One bad record is dropped and counted, never thrown.
- Never log or store client addresses or a visitor's location.
- One replica. State in memory depends on it; changing that needs an ADR.
- The pod gets no Kubernetes token, no capabilities, no writable disk and no route except TAGO,
  Postgres and DNS. A change that needs more needs an ADR.
- Metric labels never contain plates, route IDs or stop IDs.
- Constructor parameters use explicit `@Inject(...)`, so nothing depends on emitted decorator metadata.
- Test first. Time is passed in, never read inside logic. Database tests hit real Postgres.
- No comments in code, YAML or SQL. Names and small functions carry the meaning.
- Never edit an applied migration; add a new one.
- A behavior change updates its docs/ page in the same PR. A new choice gets an ADR.

## Git

- `feat|fix|chore: summary`, no scope, `!` for breaking.
- One topic per PR, squash merged. Body: Problem / Cause / Fix / Verification.
- Merge each PR as soon as its checks pass, before starting the next. Do not stack PRs.
- Release: push tag vX.Y.Z on main. lab Image Updater follows the semver image tag.

## Notes

Non-obvious findings. Add one line when something surprises you; delete it when it stops being true.

- TAGO's own dataset page shows an old address. `BusLcInfo`, `BusRouteInfo` and `ArvlInfo` with `GetXxx`
  work; `BusLcInfoInqireService` answers 403 to our key, and a lowercase `getXxx` answers 400.
- TAGO sends numbers as strings in some services and as numbers in others.
- TAGO also allows only 10 calls a second. That 429 carries `X-RateLimit-Limit: 10` and `Remaining: 0` in the
  same headers as the daily limit, so only answers with status 200 tell the calls left today.
- `X-RateLimit-Remaining` is per operation.
- A bus's `nodeord` is often not in the route's stop list and can be hundreds of metres off. Use it for
  direction, coordinates for position.
- At the terminal `nodeord` can be higher than the last stop's number.
- The TAGO approvals end on 2028-12-29.
