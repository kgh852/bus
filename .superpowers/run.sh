set -a; . ./.env; set +a
export BUS_DATABASE_URL=postgres://bus:bus@127.0.0.1:15439/${DB:-postgres} BUS_PORT=18080 BUS_OPS_PORT=18090
exec node apps/server/dist/main.js
