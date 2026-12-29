# Config

All configuration comes from environment variables, read once at startup. If a value is missing or
malformed, the process prints every problem and exits with status 1. Error messages name the
variable, never its value.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `BUS_TAGO_KEY` | yes, secret | | The general key from data.go.kr |
| `BUS_TAGO_URL` | | `https://apis.data.go.kr/1613000` | Only tests change it. The key travels in the address, so `http://` works only for a name without dots or `127.0.0.1`. |
| `BUS_DATABASE_URL` | yes, secret | | `postgres://user:password@host:5432/bus` |
| `BUS_PORT` | | `8080` | Public pages and API |
| `BUS_OPS_PORT` | | `9090` | `/healthz`, `/readyz` and `/metrics`. Never expose it publicly. |
| `BUS_TRUSTED_PROXIES` | | `0` | How many proxies in front add to `X-Forwarded-For`. Too low: everyone shares one address limit. Too high: visitors can fake their address. |
| `BUS_CITY_CODE` | | `38010` | TAGO city code. `38010` is Changwon. |
| `BUS_SWEEP_INTERVAL` | | `3m` | Shortest time between two updates of the whole city |
| `BUS_FOCUS_INTERVAL` | | `5s` | Shortest time between two updates of a chosen route. At least `5s`. |
| `BUS_LOG_LEVEL` | | `info` | `debug`, `info`, `warn`, `error` |
