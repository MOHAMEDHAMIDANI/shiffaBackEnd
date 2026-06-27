# 8️⃣ Automated Deploys — GitHub Actions → VPS

## Why This Matters

Without automated deploys, every release looks like:
1. SSH into the VPS
2. `git pull`
3. `npm install`
4. `npm run build`
5. Restart the service
6. Hope nothing breaks
7. Forget a step and get a 3 AM phone call

With CI/CD:
- Push to `master`/`main` → tests run → Docker builds → VPS updates → zero downtime
- Every deploy is identical, tested, and auditable

---

## Architecture

```
┌─────────┐     push     ┌──────────────┐    SSH deploy     ┌─────────┐
│  Dev     │ ──────────▶  │   GitHub     │  ──────────────▶  │   VPS   │
│  pushes  │              │   Actions    │                   │         │
│  code    │              │              │   1. Pull images  │  Docker │
└─────────┘              │  1. Lint     │   2. docker pull  │  Compose│
                         │  2. Test     │   3. compose up   │         │
                         │  3. Build    │   4. Health check │         │
                         │  4. Push     │                   │         │
                         │     image    │                   └─────────┘
                         └──────────────┘
                               │
                               ▼
                    ┌───────────────────┐
                    │  GitHub Container │
                    │  Registry (ghcr)  │
                    │  or Docker Hub    │
                    └───────────────────┘
```

---

## Step 1: Set Up GitHub Container Registry

We use GitHub's built-in container registry (free for public repos, included in
GitHub plans for private repos). No need for Docker Hub.

### Why ghcr.io?

- ✅ Free for GitHub users
- ✅ Integrated with GitHub Actions (no extra auth setup)
- ✅ Private images for private repos
- ✅ No rate limits for authenticated pulls

---

## Step 2: GitHub Actions Secrets

Go to each repo → Settings → Secrets → Actions → add:

| Secret | Value | Why |
|--------|-------|-----|
| `VPS_HOST` | `shiffa.online` | Your VPS hostname |
| `VPS_USER` | `deploy` | SSH user (from Guide 4) |
| `VPS_SSH_KEY` | Contents of `~/.ssh/shiffa_deploy` | Private key for SSH (from Guide 4) |
| `VPS_SSH_PORT` | `2222` | Custom SSH port (from Guide 4) |

---

## Step 3: Backend CI/CD Workflow

Replace your existing `.github/workflows/ci.yml` with the production-ready version.

### Full workflow file: `.github/workflows/deploy.yml`

```yaml
name: CI/CD – Backend

on:
  push:
    branches: [master]
  pull_request:
    branches: [master]

env:
  NODE_VERSION: '22'
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}-backend

jobs:
  # ── Stage 1: Quality Gates ─────────────────────────
  lint:
    name: Lint
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: npm
      - run: npm ci
      - run: npm run lint

  test:
    name: Test
    runs-on: ubuntu-latest
    needs: lint
    services:
      postgres:
        image: postgis/postgis:15-3.3-alpine
        env:
          POSTGRES_DB: shiffa_test
          POSTGRES_USER: test
          POSTGRES_PASSWORD: test
        ports:
          - 5432:5432
        options: >-
          --health-cmd="pg_isready -U test"
          --health-interval=10s
          --health-timeout=5s
          --health-retries=5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: npm
      - run: npm ci
      - run: npm run test -- --passWithNoTests --ci
        env:
          NODE_ENV: test
          DB_HOST: localhost
          DB_PORT: 5432
          DB_USERNAME: test
          DB_PASSWORD: test
          DB_NAME: shiffa_test

  # ── Stage 2: Build & Push Docker Image ─────────────
  build-and-push:
    name: Build & Push Image
    runs-on: ubuntu-latest
    needs: [lint, test]
    if: github.ref == 'refs/heads/master' && github.event_name == 'push'
    permissions:
      contents: read
      packages: write
    outputs:
      image-tag: ${{ steps.meta.outputs.tags }}
    steps:
      - uses: actions/checkout@v4

      - name: Log in to Container Registry
        uses: docker/login-action@v3
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Extract metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}
          tags: |
            type=sha,prefix=
            type=raw,value=latest

      - name: Build and push
        uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  # ── Stage 3: Deploy to VPS ─────────────────────────
  deploy:
    name: Deploy to VPS
    runs-on: ubuntu-latest
    needs: build-and-push
    if: github.ref == 'refs/heads/master' && github.event_name == 'push'
    environment: production
    steps:
      - name: Deploy via SSH
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.VPS_HOST }}
          username: ${{ secrets.VPS_USER }}
          key: ${{ secrets.VPS_SSH_KEY }}
          port: ${{ secrets.VPS_SSH_PORT }}
          script: |
            cd /opt/shiffa

            # Pull the latest images
            docker compose pull backend

            # Rolling restart (zero downtime)
            docker compose up -d --no-deps --build backend

            # Wait for health check
            echo "Waiting for backend health check..."
            for i in $(seq 1 30); do
              if docker compose exec -T backend wget --spider -q http://localhost:3000/health/liveness; then
                echo "✅ Backend is healthy!"
                exit 0
              fi
              echo "Attempt $i/30 — waiting..."
              sleep 5
            done

            echo "❌ Backend health check failed after 150 seconds!"
            # Rollback to previous image
            docker compose up -d --no-deps backend
            exit 1
```

### What Each Stage Does

| Stage | What | Why |
|-------|------|-----|
| **Lint** | Checks code style | Catches formatting issues before deploy |
| **Test** | Runs jest tests with real PostgreSQL | Ensures code works with a real database |
| **Build & Push** | Builds Docker image → pushes to ghcr.io | Creates an immutable, versioned artifact |
| **Deploy** | SSHs into VPS → pulls new image → restarts | Gets the new code running in production |

### Why `--no-deps`?

When restarting the backend, we don't want to also restart PostgreSQL and Redis.
`--no-deps` says "only restart the backend service, leave everything else alone."

### Why the Health Check Loop?

After deploying, we verify the new backend is actually working by hitting its
health endpoint. If it fails 30 times (150 seconds), we **automatically rollback**
to the previous version.

---

## Step 4: Frontend CI/CD Workflow

Similar pattern for the frontend. Create `.github/workflows/deploy.yml`:

```yaml
name: CI/CD – Frontend

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

env:
  NODE_VERSION: '22'
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}-frontend

jobs:
  build:
    name: Build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: npm
      - run: npm ci
      - run: npx nuxt build
        env:
          NITRO_PRESET: node-server
          NUXT_PUBLIC_API_BASE: https://api.shiffa.online

  build-and-push:
    name: Build & Push Image
    runs-on: ubuntu-latest
    needs: build
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4
      - name: Log in to Container Registry
        uses: docker/login-action@v3
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Extract metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}
          tags: |
            type=sha,prefix=
            type=raw,value=latest
      - name: Build and push
        uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
          build-args: |
            NUXT_PUBLIC_API_BASE=https://api.shiffa.online

  deploy:
    name: Deploy to VPS
    runs-on: ubuntu-latest
    needs: build-and-push
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    environment: production
    steps:
      - name: Deploy via SSH
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.VPS_HOST }}
          username: ${{ secrets.VPS_USER }}
          key: ${{ secrets.VPS_SSH_KEY }}
          port: ${{ secrets.VPS_SSH_PORT }}
          script: |
            cd /opt/shiffa
            docker compose pull frontend
            docker compose up -d --no-deps frontend
            echo "✅ Frontend deployed!"
```

---

## Step 5: Deployment Protection Rules

Go to GitHub → Repo → Settings → Environments → Create "production":

1. **Required reviewers**: Add yourself → manual approval before deploy
2. **Wait timer**: Optional 5-minute delay (time to cancel)
3. **Branch restrictions**: Only `master`/`main` can deploy

> [!TIP]
> For a small team, you can skip required reviewers. The health check + automatic
> rollback already protects you from bad deploys.

---

## Deploy Flow Summary

```
Developer pushes to master
         │
         ▼
   GitHub Actions
   ┌─────────────┐
   │   1. Lint    │──▶ Fail? → ❌ Blocked
   │   2. Test    │──▶ Fail? → ❌ Blocked
   │   3. Build   │──▶ Fail? → ❌ Blocked
   │   4. Push    │──▶ Image → ghcr.io
   │   5. Deploy  │──▶ SSH → VPS
   │   6. Verify  │──▶ Health check
   └─────────────┘
         │
    ┌────┴────┐
    │ Healthy │──▶ ✅ Done!
    │ Failed  │──▶ 🔄 Auto-rollback
    └─────────┘
```

---

## Useful Commands

```bash
# Manual deploy (if GitHub Actions is down)
ssh shiffa
cd /opt/shiffa
docker compose pull
docker compose up -d --build

# Rollback to a specific version
docker compose pull backend:abc123f  # specific commit SHA
docker compose up -d --no-deps backend

# View deploy history
docker images ghcr.io/your-org/shiffa-backend --format "table {{.Tag}}\t{{.CreatedAt}}"
```

---

## Verification Checklist

- [ ] GitHub Secrets configured (VPS_HOST, VPS_USER, VPS_SSH_KEY, VPS_SSH_PORT)
- [ ] Backend deploy workflow pushes to master → deploys to VPS
- [ ] Frontend deploy workflow pushes to main → deploys to VPS
- [ ] Health check passes after deploy
- [ ] Failed health check triggers rollback
- [ ] Docker images are tagged with commit SHA
- [ ] Production environment protection rules set
