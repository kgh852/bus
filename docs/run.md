# Run

## Locally

```sh
cp .env.example .env
docker compose up --build
```

Put the TAGO key in `.env`, then open http://127.0.0.1:8080. The first start loads every route from TAGO,
about 170 calls in 30 seconds.

```sh
npm ci
npm run build
npm test
npm run lint
```

The database tests are skipped unless `BUS_TEST_DATABASE_URL` points at a Postgres whose user may create
databases.

The browser tests use a fake TAGO and need Chrome. Never point them at a server with a real key:

```sh
COMPOSE_FILE=compose.yaml:compose.e2e.yaml docker compose up -d --build
npm run e2e
```

The last test uses up the fake daily limit, so restart both containers before running them again.

## Image

`ghcr.io/kgh852/bus`, linux/amd64 and linux/arm64, pushed as `X.Y.Z` and `X.Y` when a `vX.Y.Z` tag is
pushed. The GHCR package starts private: make it public or give the cluster a pull secret.

## Pod

These settings are the least the app needs. Names in angle brackets belong to lab.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: bus
spec:
  replicas: 1
  strategy:
    rollingUpdate: {maxSurge: 1, maxUnavailable: 0}
  selector:
    matchLabels: {app: bus}
  template:
    metadata:
      labels: {app: bus}
    spec:
      automountServiceAccountToken: false
      enableServiceLinks: false
      terminationGracePeriodSeconds: 30
      securityContext:
        runAsNonRoot: true
        runAsUser: 65532
        runAsGroup: 65532
        seccompProfile: {type: RuntimeDefault}
      containers:
        - name: bus
          image: ghcr.io/kgh852/bus:<version>
          envFrom:
            - secretRef: {name: bus}
          env:
            - {name: BUS_TRUSTED_PROXIES, value: "<proxies in front>"}
          ports:
            - {name: http, containerPort: 8080}
            - {name: ops, containerPort: 9090}
          startupProbe:
            httpGet: {path: /healthz, port: ops}
            periodSeconds: 2
            failureThreshold: 60
          livenessProbe:
            httpGet: {path: /healthz, port: ops}
          readinessProbe:
            httpGet: {path: /readyz, port: ops}
            periodSeconds: 3
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: {drop: [ALL]}
          resources:
            requests: {cpu: 50m, memory: 128Mi}
            limits: {memory: 384Mi, ephemeral-storage: 64Mi}
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: bus
spec:
  podSelector:
    matchLabels: {app: bus}
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: <gateway namespace>}
      ports: [{port: http}]
    - from:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: <monitoring namespace>}
      ports: [{port: ops}]
  egress:
    - to:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: <postgres namespace>}
      ports: [{port: 5432}]
    - to:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: kube-system}
          podSelector:
            matchLabels: {k8s-app: kube-dns}
      ports: [{port: 53, protocol: UDP}, {port: 53, protocol: TCP}]
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0
            except: [10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16]
      ports: [{port: 443}]
```

- The Secret holds `BUS_TAGO_KEY` and `BUS_DATABASE_URL`, and nothing else is secret.
- TAGO has no fixed addresses, so the policy can only say "port 443 outside the cluster".
- `BUS_TRUSTED_PROXIES` is the number of proxies that add to `X-Forwarded-For`: behind Cloudflare and a
  gateway it is 2. Check it after the first deploy, see below.
- The proxy must not buffer `/api/live` and must allow a quiet stream for at least 30 seconds.
- Expose only the `http` port. `ops` needs a cluster-internal Service or a `PodMonitor`.
- The Postgres role owns the `bus` database and nothing else. Use the direct read-write Service, not a
  transaction-mode pooler.

## After the first deploy

1. Open the page from two networks, more than 20 tabs on one. Only that one may get `429`. If both do,
   `BUS_TRUSTED_PROXIES` is too low.
2. Watch `bus_tago_remaining{operation="positions"}` for an evening. It must not go down while
   `bus_viewers` is 0.

## Worth an alert

| Condition | Meaning |
|---|---|
| `bus_tago_requests_total{result="key"}` grows | The key was rejected or an approval ended |
| `bus_tago_remaining{operation="positions"} < 1000` | Updates have slowed down and will stop today |
| `bus_position_age_seconds > 1800` for 5 minutes | Positions are not coming in |
| The pod is not ready for 5 minutes | Postgres or the first catalog load |

## The TAGO account

- The four approvals end on 2028-12-29. Extend them on data.go.kr before that, under 마이페이지.
- A development account allows 10,000 calls a day for each operation. An operating account can ask for more
  with a link to the running service, so ask after the first deploy.
- To change the key, replace the Secret and restart the pod.

## Release

```sh
git switch main && git pull
git tag vX.Y.Z && git push origin vX.Y.Z
```

CI refuses to publish a tag whose commit is not on `main`.

## Measured

2026-12-29, 12:07 to 13:07, a Tuesday, against the real TAGO: 60 minutes of watching with one route and one
stop chosen, the last 10 minutes with 50 open streams. Node 24 on a Windows PC, not the container.

| What | Result |
|---|---|
| Position calls | 3,678 in the hour, all answered |
| Arrival calls | 120, all answered |
| Answers with 429 | 0 |
| Estimate against the next real position, median of 11,302 | 265 m. Target: under 300 m, met |
| The same, 90th percentile | 981 m |
| Oldest position on the map | 189 s typical, 215 s at most |
| Memory (RSS), 1 stream and 50 streams | 98 MiB and 91 MiB at most |
| CPU, 1 stream and 50 streams | 0.8 % and 1.0 % of one core |

- The median and percentile are interpolated from the buckets of `bus_estimate_error_meters`.
- One bus in ten is about 1 km off after three minutes. This is why estimated buses are drawn lighter.
- The hour ran on the version before #12, which changed how calls are paced and how a bus is placed near the
  turn. It has not been measured again.
- The memory limit above leaves room for 200 streams that read slowly, up to 1 MiB each. Not measured.
- At this rate the 10,000 calls last under three hours at full speed; then updates slow down step by step.
