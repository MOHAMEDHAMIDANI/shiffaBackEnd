# 2️⃣ Docker Compose — Running Everything Together

## Why ONE docker-compose.yml for Everything?

You asked: "Should I use separate Dockerfiles or one file for both?"

### Answer: **Separate Dockerfiles, ONE docker-compose.yml**

Here's why:

| Approach | Verdict | Reason |
|----------|---------|--------|
| Separate Dockerfiles per service | ✅ **Yes** | Each app has different build steps. Backend = NestJS build. Frontend = Nuxt build. Keep them independent. |
| One combined Dockerfile | ❌ **No** | Monolithic, can't rebuild one without the other, breaks caching. |
| Separate docker-compose files | ❌ **No** | Services can't talk to each other on the same Docker network. You'd have to manually wire networking. Pain. |
| **One docker-compose.yml** | ✅ **Yes** | All services share one network, start/stop together, env vars in one place, health checks coordinate startup order. |

### Architecture

```
docker-compose.prod.yml
├── postgres       ← PostGIS 15 (primary database)
├── postgres-global ← PostgreSQL 15 (global/medication database)
├── backend        ← NestJS app (:3000)
├── frontend       ← Nuxt app (:3001)
└── nginx          ← Reverse proxy + TLS (:80, :443)
```

> [!IMPORTANT]
> Each service uses its **own existing Dockerfile** (you already have good ones!).
> The docker-compose.yml just orchestrates how they run together.

---

## The Production docker-compose.yml

The full file is at [`configs/docker-compose.prod.yml`](./configs/docker-compose.prod.yml).

Here's what each service does and **why** it's configured that way:

### PostgreSQL (Primary)

```yaml
postgres:
  image: postgis/postgis:15-3.3-alpine
  restart: unless-stopped
  environment:
    POSTGRES_DB: ${POSTGRES_DB}
    POSTGRES_USER: ${POSTGRES_USER}
    POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
  volumes:
    - postgres_data:/var/lib/postgresql/data
  networks:
    - shiffa-internal
  healthcheck:
    test: ['CMD-SHELL', 'pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}']
    interval: 10s
    timeout: 5s
    retries: 10
```

**Why PostGIS?** — Your backend uses `postgis/postgis:15-3.3-alpine` because you have geospatial features (clinic branches, location search via Redis Geo).

**Why `unless-stopped`?** — Restarts on crash but not when you intentionally stop it. Perfect for production.

**Why named volume?** — `postgres_data` persists across container restarts. Without it, your data is gone when the container stops.

**Why no port mapping?** — No `ports:` section! The database is only accessible within the Docker network. Never expose your database to the internet.

### Backend (NestJS)

```yaml
backend:
  build:
    context: ../                # Points to your shiffa/ repo root
    dockerfile: Dockerfile
  restart: unless-stopped
  env_file: .env.production
  depends_on:
    postgres:
      condition: service_healthy
  networks:
    - shiffa-internal
  healthcheck:
    test: ['CMD', 'wget', '--spider', '-q', 'http://localhost:3000/health/liveness']
    interval: 30s
    timeout: 5s
    retries: 3
```

**Why `depends_on` with `service_healthy`?** — Backend needs PostgreSQL to be accepting connections before it starts. The `condition: service_healthy` waits for PostgreSQL's healthcheck to pass.

**Why no `ports:`?** — Backend is not directly exposed to the internet. Nginx (the reverse proxy) forwards requests to it internally.

### Frontend (Nuxt)

```yaml
frontend:
  build:
    context: ../../shiffaFront   # Points to your shiffaFront/ repo
    dockerfile: dockerfile
  restart: unless-stopped
  environment:
    NUXT_PUBLIC_API_BASE: https://api.shiffa.online
    NODE_ENV: production
  networks:
    - shiffa-internal
```

**Why separate `context`?** — Frontend and backend are separate repos. The `context` points Docker to the right source directory.

### Nginx (Reverse Proxy)

```yaml
nginx:
  image: nginx:alpine
  ports:
    - "80:80"      # HTTP (redirects to HTTPS)
    - "443:443"    # HTTPS
  volumes:
    - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    - ./nginx/sites/:/etc/nginx/conf.d/:ro
    - certbot_certs:/etc/letsencrypt:ro
    - certbot_webroot:/var/www/certbot:ro
```

**Why is Nginx the ONLY service with `ports:`?** — This is the security principle of minimal exposure. Only Nginx talks to the internet. Everything else is hidden behind Docker's internal network.

---

## How Services Communicate

```
Internet → Nginx(:443) → frontend(:3001)  [shiffa.online]
Internet → Nginx(:443) → backend(:3000)   [api.shiffa.online]

backend → postgres(:5432)      [via Docker DNS: "postgres"]
backend → postgres-global(:5432) [via Docker DNS: "postgres-global"]
```

Inside Docker Compose, services can reach each other by **service name** (e.g., `postgres`, `postgres-global`). Docker handles the DNS internally.

---

## Step-by-Step: First Deploy

```bash
# 1. SSH into your VPS
ssh deploy@shiffa.online

# 2. Create the project directory
sudo mkdir -p /opt/shiffa
sudo chown deploy:deploy /opt/shiffa
cd /opt/shiffa

# 3. Clone both repos
git clone git@github.com:your-org/shiffa.git backend
git clone git@github.com:your-org/shiffaFront.git frontend

# 4. Copy deployment configs
cp backend/deployment-docs/configs/docker-compose.prod.yml ./docker-compose.yml
cp backend/deployment-docs/configs/.env.production.example ./.env.production
mkdir -p nginx/sites backup monitoring

cp backend/deployment-docs/configs/nginx/nginx.conf ./nginx/
cp backend/deployment-docs/configs/nginx/sites/shiffa.conf ./nginx/sites/

# 5. Edit production environment variables
nano .env.production
# Fill in REAL passwords, API keys, secrets

# 6. Build and start everything
docker compose up -d --build

# 7. Check status
docker compose ps
docker compose logs -f backend
```

---

## Useful Commands

| Command | What It Does |
|---------|-------------|
| `docker compose up -d` | Start all services in background |
| `docker compose down` | Stop all services |
| `docker compose logs -f backend` | Follow backend logs |
| `docker compose ps` | Check service status |
| `docker compose restart backend` | Restart only the backend |
| `docker compose up -d --build backend` | Rebuild and restart backend |
| `docker compose exec postgres psql -U shiffa_admin -d shiffa` | Open PostgreSQL shell |

---

## Verification Checklist

- [ ] All services show "Up" in `docker compose ps`
- [ ] `curl http://localhost:3000/health/liveness` returns OK (backend)
- [ ] `curl http://localhost:3001` returns HTML (frontend)
- [ ] Backend logs show successful DB connection
- [ ] No port conflicts on the VPS
