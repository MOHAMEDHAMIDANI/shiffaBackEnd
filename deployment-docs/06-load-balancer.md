# 6️⃣ Load Balancing — Multiple Backend Instances with Nginx

## Why This Matters

Right now you have 1 backend instance handling ALL requests. If it crashes or gets
overloaded, your entire API goes down. Load balancing solves this by running multiple
copies of your backend and distributing traffic across them.

```
                    ┌─────────────────┐
                    │      Nginx      │
                    │ (Load Balancer) │
                    └───┬────┬────┬───┘
                        │    │    │
              ┌─────────▼┐ ┌▼────┴───┐ ┌──────────┐
              │ Backend-1 │ │Backend-2│ │ Backend-3│
              │  :3000    │ │  :3002  │ │  :3004   │
              └───────────┘ └─────────┘ └──────────┘
                        │    │    │
                        ▼    ▼    ▼
                    ┌─────────────────┐
                    │   PostgreSQL    │
                    │   Redis x3     │
                    └─────────────────┘
```

---

## When Do You Need This?

| Scenario | Instances Needed |
|----------|-----------------|
| Just launched, < 100 concurrent users | 1 (no load balancer needed) |
| Growing, 100-500 concurrent users | 2-3 |
| Production, 500-2000 concurrent users | 3-5 |
| Heavy load, 2000+ concurrent users | 5+ (consider multiple VPS) |

> [!TIP]
> **Start with 1 instance.** Add more when you see CPU consistently above 70%
> or response times climbing above 500ms. Don't over-engineer on day one.

---

## Step 1: Scale Backend with Docker Compose

Docker Compose has built-in scaling:

```yaml
# In docker-compose.prod.yml:
backend:
  build:
    context: ./backend
    dockerfile: Dockerfile
  restart: unless-stopped
  deploy:
    replicas: 3               # ← Run 3 copies of the backend
    resources:
      limits:
        cpus: '1.0'           # ← Max 1 CPU per instance
        memory: 512M          # ← Max 512MB RAM per instance
  env_file: .env.production
  depends_on:
    postgres:
      condition: service_healthy
  networks:
    - shiffa-internal
```

Start with scaling:

```bash
# Scale to 3 instances
docker compose up -d --scale backend=3

# Or set it in the compose file with deploy.replicas
docker compose up -d
```

---

## Step 2: Nginx Upstream Configuration

Nginx acts as the load balancer. The configuration:

```nginx
# Define the backend pool
upstream shiffa_backend {
    # Load balancing strategy: least_conn
    # Routes each request to the server with fewest active connections
    least_conn;

    # Docker Compose DNS resolves "backend" to all replicas
    server backend:3000;

    # Keepalive connections (reuse TCP connections, don't re-handshake)
    keepalive 32;
}

server {
    listen 443 ssl http2;
    server_name api.shiffa.online;

    location / {
        proxy_pass http://shiffa_backend;

        # Required headers for the backend to know the real client
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Connection reuse
        proxy_http_version 1.1;
        proxy_set_header Connection "";
    }
}
```

### Load Balancing Strategies

| Strategy | Config | Best For | Why We Chose It |
|----------|--------|----------|-----------------|
| **Round Robin** | (default) | Equal servers | Sends requests 1→2→3→1→2→3... |
| **Least Connections** | `least_conn` | Uneven request times | Sends to server with fewest active requests |
| **IP Hash** | `ip_hash` | Sticky sessions | Same client always hits same server |
| **Random** | `random two least_conn` | Large clusters | Pick 2 random servers, use the one with fewer connections |

**We use `least_conn`** because:
- Medical API requests vary wildly in processing time (a quick health check vs. generating a PDF report)
- `least_conn` ensures slow requests don't pile up on one server
- No need for sticky sessions because your JWTs are stateless

---

## Step 3: WebSocket Load Balancing

Your backend uses Socket.IO for real-time features. WebSockets need special handling:

```nginx
# WebSocket support
location /socket.io/ {
    proxy_pass http://shiffa_backend;
    proxy_http_version 1.1;

    # These two headers upgrade the connection from HTTP to WebSocket
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";

    # Longer timeout for WebSocket connections (they're long-lived)
    proxy_read_timeout 86400s;   # 24 hours
    proxy_send_timeout 86400s;
}
```

**Why special WebSocket handling?**
- HTTP connections are short-lived (request → response → done)
- WebSocket connections stay open for minutes/hours
- Without `Upgrade` headers, Nginx would treat WebSocket connections as broken HTTP

> [!IMPORTANT]
> **Socket.IO Sticky Sessions**: If you scale to multiple backend instances with
> WebSockets, Socket.IO's polling fallback needs sticky sessions. Add Redis adapter:
>
> In your NestJS backend, use `@nestjs/platform-socket.io` with Redis adapter so
> all instances share the same WebSocket state. You already have Redis — just add:
> ```bash
> npm install @socket.io/redis-adapter redis
> ```

---

## Step 4: Health Checks for Load Balancing

Nginx should only send traffic to healthy backends:

```nginx
upstream shiffa_backend {
    least_conn;

    server backend:3000 max_fails=3 fail_timeout=30s;

    keepalive 32;
}
```

**What this does:**
- `max_fails=3` — If a backend fails 3 consecutive health checks, mark it as down
- `fail_timeout=30s` — Wait 30 seconds before trying the failed backend again

Combined with your Dockerfile's `HEALTHCHECK`, Docker Compose will also restart
unhealthy containers automatically.

---

## Step 5: Monitor Load Distribution

Check which backends are receiving traffic:

```bash
# See all backend container logs
docker compose logs -f backend

# Check individual replica logs
docker compose logs -f backend-1
docker compose logs -f backend-2
docker compose logs -f backend-3

# Check Nginx access log for upstream info
docker compose exec nginx tail -f /var/log/nginx/access.log
```

---

## Scaling on a Single VPS vs. Multiple VPS

### Single VPS (Current Approach)

```bash
# Scale within one machine
docker compose up -d --scale backend=3
```

**Pros:** Simple, all services on one machine
**Cons:** Single point of failure for hardware

### Multiple VPS (Future Growth)

When you outgrow one VPS, the architecture evolves:

```
                    ┌───────────────┐
                    │ Load Balancer │
                    │   (Nginx)     │
                    │   VPS #1      │
                    └───┬───────┬───┘
                        │       │
              ┌─────────▼─┐  ┌──▼────────┐
              │   VPS #2   │  │   VPS #3  │
              │ Backend +  │  │ Backend + │
              │ Frontend   │  │ Frontend  │
              └────────────┘  └───────────┘
                        │       │
                        ▼       ▼
                  ┌────────────────┐
                  │    VPS #4      │
                  │  Database +    │
                  │  Redis         │
                  └────────────────┘
```

This requires Docker Swarm or Kubernetes, which is beyond the scope of this guide.
Start with single VPS scaling — it handles much more traffic than you'd expect.

---

## Resource Guidelines

| VPS Size | Recommended Replicas | Expected Capacity |
|----------|---------------------|-------------------|
| 2 vCPU, 4 GB | 1-2 backend, 1 frontend | ~200 concurrent users |
| 4 vCPU, 8 GB | 2-3 backend, 1 frontend | ~500 concurrent users |
| 8 vCPU, 16 GB | 3-5 backend, 1-2 frontend | ~1500 concurrent users |

---

## Verification Checklist

- [ ] Backend scaled to 2+ replicas
- [ ] Nginx `upstream` block configured with `least_conn`
- [ ] WebSocket connections work with multiple backends
- [ ] Nginx health checks detect failed backends
- [ ] Traffic is distributed across replicas (check logs)
- [ ] Docker resource limits set per container
