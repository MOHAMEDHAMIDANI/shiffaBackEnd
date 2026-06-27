# 9️⃣ Monitoring — Prometheus + Grafana + Alerts

## Why This Matters

Without monitoring, you only know something is broken when a user complains.
With monitoring, you know about problems **before users notice**.

Example:
- 🔴 Without monitoring: "Users say the app is slow" → SSH in → check logs → find out DB was full 3 hours ago
- ✅ With monitoring: Get a Slack alert at 2 AM saying "DB disk at 85%" → fix it before users wake up

---

## Architecture

```
┌────────────┐     ┌────────────────┐     ┌──────────┐
│  Backend   │────▶│  Prometheus    │────▶│ Grafana  │
│  /metrics  │     │  (scrapes      │     │  (UI +   │
│            │     │   every 15s)   │     │  alerts) │
│  Node      │     │                │     │          │
│  Exporter  │────▶│                │     │          │
│            │     │                │     │          │
│  Postgres  │     │                │     │          │
│  Exporter  │────▶│                │     │          │
│            │     │                │     │          │
│  cAdvisor  │────▶│                │     │          │
│  (Docker)  │     │                │     │          │
└────────────┘     └────────────────┘     └──────────┘
                                                │
                                                ▼
                                       ┌──────────────┐
                                       │ Alertmanager │
                                       │ → Slack      │
                                       │ → Email      │
                                       └──────────────┘
```

---

## What We Monitor and Why

| Metric | Why | Alert Threshold |
|--------|-----|-----------------|
| **CPU usage** | High CPU = slow responses | > 80% for 5 min |
| **Memory usage** | OOM kills crash containers | > 85% for 5 min |
| **Disk usage** | Full disk = DB crash | > 80% |
| **HTTP response time** | Slow API = bad UX | p95 > 2 seconds |
| **HTTP error rate** | 5xx errors = broken features | > 5% of requests |
| **DB connections** | Connection pool exhaustion | > 80% of max |
| **DB query time** | Slow queries = bottleneck | p95 > 1 second |
| **Redis memory** | Redis full = cache misses | > 80% of maxmemory |
| **Container restarts** | Crash loops | > 3 restarts in 10 min |
| **SSL cert expiry** | Expired cert = site down | < 14 days |
| **Backup status** | Failed backup = data risk | Any failure |

---

## Step 1: Add Monitoring Services to Docker Compose

These services are already included in [`configs/docker-compose.prod.yml`](./configs/docker-compose.prod.yml):

```yaml
# ── Prometheus (Metrics Storage) ──────────────────
prometheus:
  image: prom/prometheus:latest
  restart: unless-stopped
  volumes:
    - ./monitoring/prometheus.yml:/etc/prometheus/prometheus.yml:ro
    - prometheus_data:/prometheus
  command:
    - '--config.file=/etc/prometheus/prometheus.yml'
    - '--storage.tsdb.retention.time=30d'    # Keep 30 days of metrics
    - '--storage.tsdb.retention.size=5GB'    # Max 5GB storage
  networks:
    - shiffa-internal

# ── Grafana (Dashboard UI) ────────────────────────
grafana:
  image: grafana/grafana:latest
  restart: unless-stopped
  environment:
    GF_SECURITY_ADMIN_USER: ${GRAFANA_USER:-admin}
    GF_SECURITY_ADMIN_PASSWORD: ${GRAFANA_PASSWORD}
    GF_SERVER_ROOT_URL: https://monitor.shiffa.online
  volumes:
    - grafana_data:/var/lib/grafana
  networks:
    - shiffa-internal

# ── Node Exporter (VPS OS Metrics) ────────────────
node-exporter:
  image: prom/node-exporter:latest
  restart: unless-stopped
  command:
    - '--path.rootfs=/host'
  volumes:
    - '/:/host:ro,rslave'
  networks:
    - shiffa-internal

# ── cAdvisor (Docker Container Metrics) ───────────
cadvisor:
  image: gcr.io/cadvisor/cadvisor:latest
  restart: unless-stopped
  volumes:
    - /:/rootfs:ro
    - /var/run:/var/run:ro
    - /sys:/sys:ro
    - /var/lib/docker/:/var/lib/docker:ro
  networks:
    - shiffa-internal

# ── Postgres Exporter ─────────────────────────────
postgres-exporter:
  image: prometheuscommunity/postgres-exporter:latest
  restart: unless-stopped
  environment:
    DATA_SOURCE_NAME: "postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}?sslmode=disable"
  networks:
    - shiffa-internal
```

### What Each Service Does

| Service | Purpose | Resources |
|---------|---------|-----------|
| **Prometheus** | Scrapes metrics from all services every 15s, stores time-series data | ~200 MB RAM, ~5 GB disk |
| **Grafana** | Beautiful dashboards, alerting rules, visualizations | ~150 MB RAM |
| **Node Exporter** | Exports VPS-level metrics (CPU, RAM, disk, network) | ~20 MB RAM |
| **cAdvisor** | Exports per-container metrics (CPU, RAM, network per container) | ~100 MB RAM |
| **Postgres Exporter** | Exports PostgreSQL metrics (connections, queries, locks) | ~30 MB RAM |

---

## Step 2: Prometheus Configuration

File: [`configs/monitoring/prometheus.yml`](./configs/monitoring/prometheus.yml)

```yaml
global:
  scrape_interval: 15s      # How often to scrape metrics
  evaluation_interval: 15s  # How often to evaluate alert rules
  scrape_timeout: 10s       # Timeout per scrape

scrape_configs:
  # NestJS backend (needs /metrics endpoint)
  - job_name: 'backend'
    static_configs:
      - targets: ['backend:3000']
    metrics_path: /metrics

  # VPS system metrics
  - job_name: 'node'
    static_configs:
      - targets: ['node-exporter:9100']

  # Docker container metrics
  - job_name: 'cadvisor'
    static_configs:
      - targets: ['cadvisor:8080']

  # PostgreSQL metrics
  - job_name: 'postgres'
    static_configs:
      - targets: ['postgres-exporter:9187']

  # Prometheus self-monitoring
  - job_name: 'prometheus'
    static_configs:
      - targets: ['localhost:9090']
```

---

## Step 3: Add /metrics Endpoint to Your NestJS Backend

Your backend needs to expose Prometheus metrics. Install the package:

```bash
cd backend
npm install @willsoto/nestjs-prometheus prom-client
```

Add to your `app.module.ts`:

```typescript
import { PrometheusModule } from '@willsoto/nestjs-prometheus';

@Module({
  imports: [
    PrometheusModule.register({
      path: '/metrics',          // Endpoint path
      defaultMetrics: {
        enabled: true,           // Collect Node.js default metrics
      },
    }),
    // ... your other modules
  ],
})
export class AppModule {}
```

This automatically exposes:
- HTTP request duration (by route, method, status code)
- Node.js event loop lag
- Heap memory usage
- Active handles/requests
- Garbage collection stats

### Custom Business Metrics (Optional)

```typescript
import { Counter, Histogram } from 'prom-client';

// Count appointments booked
const appointmentsBooked = new Counter({
  name: 'shiffa_appointments_booked_total',
  help: 'Total appointments booked',
  labelNames: ['clinic_id', 'status'],
});

// Track API response times
const apiDuration = new Histogram({
  name: 'shiffa_api_duration_seconds',
  help: 'API endpoint duration in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.1, 0.3, 0.5, 1, 2, 5],
});
```

---

## Step 4: Grafana Dashboards

Access Grafana at `https://monitor.shiffa.online` (set up in Nginx config).

### Pre-Built Dashboards to Import

Grafana has a marketplace of community dashboards. Import these by ID:

| Dashboard | Grafana ID | What It Shows |
|-----------|-----------|---------------|
| Node Exporter Full | **1860** | CPU, RAM, disk, network (VPS level) |
| Docker & cAdvisor | **14282** | Per-container CPU, RAM, network |
| PostgreSQL Database | **9628** | Connections, query times, table sizes |
| Nginx | **12708** | Request rates, error rates, response times |

**How to import:**
1. Grafana → Dashboards → Import
2. Enter the Dashboard ID
3. Select the Prometheus data source
4. Click Import

---

## Step 5: Alert Rules

### Prometheus Alert Rules

File: [`configs/monitoring/alert-rules.yml`](./configs/monitoring/alert-rules.yml)

```yaml
groups:
  - name: shiffa-critical
    rules:
      # ── VPS Resource Alerts ────────────────────────
      - alert: HighCPU
        expr: 100 - (avg by(instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100) > 80
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "CPU usage above 80% for 5 minutes"
          description: "CPU is at {{ $value }}%"

      - alert: HighMemory
        expr: (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes) * 100 > 85
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "Memory usage above 85%"

      - alert: DiskSpaceLow
        expr: (1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"}) * 100 > 80
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: "Disk space above 80%"
          description: "Only {{ printf \"%.1f\" $value }}% disk remaining"

      # ── Application Alerts ─────────────────────────
      - alert: HighErrorRate
        expr: rate(http_requests_total{status=~"5.."}[5m]) / rate(http_requests_total[5m]) > 0.05
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "More than 5% of requests returning 5xx errors"

      - alert: SlowResponses
        expr: histogram_quantile(0.95, rate(http_request_duration_seconds_bucket[5m])) > 2
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "p95 response time above 2 seconds"

      # ── Database Alerts ────────────────────────────
      - alert: PostgresConnectionsHigh
        expr: pg_stat_activity_count / pg_settings_max_connections > 0.8
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "PostgreSQL connections above 80% of max"

      - alert: PostgresDown
        expr: pg_up == 0
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: "PostgreSQL is DOWN!"

      # ── Container Alerts ───────────────────────────
      - alert: ContainerCrashLooping
        expr: rate(container_restart_count[10m]) > 3
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "Container {{ $labels.name }} is crash-looping"

      # ── SSL Certificate ────────────────────────────
      - alert: SSLCertExpiringSoon
        expr: probe_ssl_earliest_cert_expiry - time() < 14 * 24 * 3600
        for: 1h
        labels:
          severity: warning
        annotations:
          summary: "SSL certificate expires in less than 14 days"
```

---

## Step 6: Alertmanager Configuration

File: [`configs/monitoring/alertmanager.yml`](./configs/monitoring/alertmanager.yml)

```yaml
global:
  smtp_smarthost: 'smtp.gmail.com:587'
  smtp_from: 'alerts@shiffa.online'
  smtp_auth_username: 'your-email@gmail.com'
  smtp_auth_password: 'app-password'

route:
  group_by: ['alertname']
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  receiver: 'team-alerts'

  routes:
    - match:
        severity: critical
      receiver: 'critical-alerts'
      repeat_interval: 1h

receivers:
  - name: 'team-alerts'
    email_configs:
      - to: 'team@shiffa.online'
        send_resolved: true

  - name: 'critical-alerts'
    email_configs:
      - to: 'team@shiffa.online'
        send_resolved: true
    # Optional: Slack webhook
    # slack_configs:
    #   - api_url: 'https://hooks.slack.com/services/YOUR/WEBHOOK/URL'
    #     channel: '#alerts'
    #     send_resolved: true
```

---

## Step 7: Log Management

### Option A: Simple (Docker Logs + Rotation)

Docker logs are already available. Set up rotation to prevent disk fill:

```bash
# /etc/docker/daemon.json
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "5"
  }
}
```

```bash
# View logs
docker compose logs -f backend --tail=100
docker compose logs -f nginx --tail=100

# Search logs
docker compose logs backend | grep "ERROR"
```

### Option B: Loki + Grafana (Advanced)

For searchable, centralized logs, add Loki:

```yaml
loki:
  image: grafana/loki:latest
  restart: unless-stopped
  volumes:
    - loki_data:/loki
  networks:
    - shiffa-internal

promtail:
  image: grafana/promtail:latest
  restart: unless-stopped
  volumes:
    - /var/log:/var/log:ro
    - /var/lib/docker/containers:/var/lib/docker/containers:ro
  networks:
    - shiffa-internal
```

Then in Grafana → Data Sources → Add Loki → `http://loki:3100`

Now you can search all container logs from the Grafana UI!

---

## Step 8: Uptime Monitoring (External)

Internal monitoring can't detect if your entire VPS is down. Use an external service:

| Service | Free Tier | What It Does |
|---------|-----------|-------------|
| **UptimeRobot** | 50 monitors | Pings your site every 5 min, alerts on downtime |
| **Better Uptime** | Unlimited | Status page + incident management |
| **Cronitor** | 5 monitors | Also monitors cron jobs (backup script!) |

Set up at minimum:
1. `https://shiffa.online` — Frontend up check
2. `https://api.shiffa.online/health/liveness` — Backend up check
3. `https://api.shiffa.online/health/readiness` — Backend + DB check

---

## Quick Reference: Monitoring URLs

| URL | What | Access |
|-----|------|--------|
| `https://monitor.shiffa.online` | Grafana dashboards | Login required |
| `http://prometheus:9090` (internal) | Prometheus query UI | Docker internal only |
| `http://backend:3000/metrics` (internal) | Raw Prometheus metrics | Docker internal only |
| `https://api.shiffa.online/health/liveness` | Backend alive check | Public |
| `https://api.shiffa.online/health/readiness` | Backend + deps check | Public |

---

## Verification Checklist

- [ ] Prometheus scraping all services (check Targets page)
- [ ] Grafana accessible at `monitor.shiffa.online`
- [ ] Node Exporter dashboard shows VPS metrics
- [ ] PostgreSQL dashboard shows DB metrics
- [ ] Backend `/metrics` endpoint is working
- [ ] Alert rules loaded in Prometheus
- [ ] Test alert fires and notification received
- [ ] Docker log rotation configured
- [ ] External uptime monitoring set up (UptimeRobot)
