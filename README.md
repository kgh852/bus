# bus

A web map of every bus in Changwon, moving in real time, with arrival times at each stop.

Status: built, not deployed yet.

## Try it

```sh
cp .env.example .env
docker compose up --build
```

Put a [data.go.kr](https://www.data.go.kr) key for the four TAGO bus services in `.env`, then open
http://127.0.0.1:8080.

## Docs

- [design.md](docs/design.md): what it is and why it is built this way
- [run.md](docs/run.md): running, deploying and measuring it
- [config.md](docs/config.md): settings
- [adr/](docs/adr/): decisions
- [plans/](docs/superpowers/plans/): implementation plans
