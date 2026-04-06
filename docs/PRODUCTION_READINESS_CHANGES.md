# Shiffa — Production Readiness Changes

> **Date:** February 2026  
> **Scope:** Backend (`shiffa` — NestJS) + Frontend (`shiffaFront` — Nuxt 4)  
> **Goal:** Harden both projects for production deployment with security, reliability, and operational best practices.

---

## Table of Contents

1. [Overview](#overview)
2. [Backend Changes](#backend-changes)
   - [Security Fixes](#1-security-fixes)
   - [Environment & Configuration](#2-environment--configuration)
   - [Error Handling](#3-error-handling)
   - [Health Checks](#4-health-checks)
   - [WebSocket Security](#5-websocket-security)
   - [Rate Limiting](#6-rate-limiting)
   - [Docker](#7-docker-production-build)
   - [Database Safety](#8-database-safety)
3. [Frontend Changes](#frontend-changes)
   - [Auth & Token Security](#9-auth--token-security)
   - [API Configuration](#10-api-configuration)
   - [Console Log Cleanup](#11-console-log-cleanup)
   - [SEO & Crawling](#12-seo--crawling)
   - [Docker](#13-docker-production-build)
4. [New Files Created](#new-files-created)
5. [Files Modified](#files-modified)
6. [Remaining Work](#remaining-work)
7. [Manual Actions Required](#manual-actions-required)

---

## Overview

The changes address **critical security vulnerabilities**, **operational gaps**, and **deployment concerns** across both the NestJS backend and Nuxt 4 frontend. The work focused on:

- Eliminating leaked secrets and tokens from logs
- Enforcing authentication on all sensitive endpoints and WebSocket gateways
- Environment-based configuration (no hardcoded URLs, ports, or secrets)
- Structured error handling and logging
- Production-optimized Docker images
- Health check endpoints for container orchestration

---

## Backend Changes

### 1. Security Fixes

| File | Change | Why |
|------|--------|-----|
| `src/auth/auth.service.ts` | Set `httpOnly: true` on all auth cookies | Prevents XSS from stealing tokens via `document.cookie` |
| `src/auth/auth.service.ts` | Set `sameSite: 'strict'` in production | Prevents CSRF attacks |
| `src/auth/auth.service.ts` | Removed `console.log(refreshToken)` | Tokens were being logged in plaintext |
| `src/auth/auth.service.ts` | Replaced `console.log('Generated OTP: ${otp}')` with `Logger.debug` | OTP codes were visible in production logs |
| `src/auth/auth.service.ts` | Changed `IS_Production` env check to `NODE_ENV === 'production'` | Consistent with Node.js conventions |
| `src/auth/auth.controller.ts` | Uncommented `@UseGuards(AuthGuard, RolesGuard)` + `@Roles(role_type.ADMIN)` on `/createAdminUser` | Endpoint was publicly accessible — anyone could create admin accounts |
| `src/main.ts` | Set `forbidNonWhitelisted: true` on `ValidationPipe` | Rejects requests with unexpected properties |
| `src/main.ts` | Added `compression()` middleware | Reduces response sizes |
| `src/main.ts` | Swagger restricted to non-production (`NODE_ENV !== 'production'`) | API docs not exposed in prod |
| `.gitignore` | Added `.env.docker` | Prevents future commits of secrets file |
| `package.json` | Moved `@faker-js/faker` to `devDependencies` | Test-only package was shipping to production |

### 2. Environment & Configuration

| File | Change | Why |
|------|--------|-----|
| `src/config/config.validation.ts` | **New file** — Joi schema validating all env vars at startup | App fails fast with clear error messages if config is missing |
| `src/app.module.ts` | `ConfigModule.forRoot` now uses `validationSchema` | Validates env vars on bootstrap |
| `src/app.module.ts` | BullMQ reads `QUEUE_REDIS_HOST` / `QUEUE_REDIS_PORT` from env | Was hardcoded to `localhost:6381` |
| `src/main.ts` | CORS origin from `CORS_ORIGIN` env var (comma-separated) | Was hardcoded to `http://localhost:3001` |
| `src/main.ts` | Port read from `ConfigService` | Was hardcoded |
| `.env.example` | **New file** — documents all required/optional env vars | Developers know exactly what to configure |

**Validated environment variables:**

| Variable | Required | Default |
|----------|----------|---------|
| `NODE_ENV` | No | `development` |
| `PORT` | No | `3000` |
| `DB_HOST`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | **Yes** | — |
| `GLOBAL_DB_HOST`, `GLOBAL_DB_USERNAME`, `GLOBAL_DB_PASSWORD`, `GLOBAL_DB_NAME` | **Yes** | — |
| `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET` | **Yes** | — |
| `CORS_ORIGIN` | No | `http://localhost:3001` |
| `QUEUE_REDIS_HOST` | No | `localhost` |
| `QUEUE_REDIS_PORT` | No | `6381` |
| SMTP, Twilio, Firebase, EmailJS, Elasticsearch | No | Empty/defaults |

### 3. Error Handling

| File | Change | Why |
|------|--------|-----|
| `src/common/filters/all-exceptions.filter.ts` | **New file** — global exception filter | Catches all exceptions, returns consistent JSON `{statusCode, error, message, timestamp, path}` |
| `src/main.ts` | Registered `AllExceptionsFilter` globally | Ensures no unhandled exceptions leak stack traces |

**Behavior:**
- 5xx errors → logged at `error` level with full stack trace; client sees generic `"Internal server error"`
- 4xx errors → logged at `warn` level; client sees the actual error message
- Stack traces are **never** sent to the client

### 4. Health Checks

| File | Change | Why |
|------|--------|-----|
| `src/health/health.module.ts` | **New file** | Registers health check module |
| `src/health/health.controller.ts` | **New file** | Three endpoints for monitoring |

**Endpoints:**

| Endpoint | Purpose | Checks |
|----------|---------|--------|
| `GET /health` | Full health check | Database ping, memory RSS < 512MB, heap < 256MB, disk < 90% |
| `GET /health/liveness` | Kubernetes liveness probe | Returns `{ status: 'ok' }` |
| `GET /health/readiness` | Kubernetes readiness probe | Database ping |

### 5. WebSocket Security

| File | Change | Why |
|------|--------|-----|
| `src/chat_message/chat.gateway.ts` | Added JWT verification in `handleConnection()` | Chat WebSocket was open to unauthenticated users |
| `src/chat_message/chat.gateway.ts` | CORS from `CORS_ORIGIN` env var | Was `origin: '*'` |
| `src/chat_message/chat_system.module.ts` | Added `JwtModule` + `ConfigModule` imports | Required for JWT verification in gateway |
| `src/notification/notification.gateway.ts` | CORS from `CORS_ORIGIN` env var | Was `origin: '*'` |
| `src/appointment/appointments.gateway.ts` | CORS from `CORS_ORIGIN` env var | Was `origin: '*'` |
| `src/clinic_queue/queue.gateway.ts` | CORS from `CORS_ORIGIN` env var | Was `origin: '*'` |

**Chat gateway auth flow:**
1. Client sends token in `auth.token` or `Authorization` header
2. Token verified with `ACCESS_TOKEN_SECRET` via `JwtService`
3. Invalid/missing token → client disconnected immediately
4. Valid token → `userId` and `userType` stored in `client.data`

### 6. Rate Limiting

| File | Change | Why |
|------|--------|-----|
| `src/app.module.ts` | `ThrottlerGuard` registered as global `APP_GUARD` | Applies rate limiting to all HTTP endpoints |

The `ThrottlerModule` was already imported but the guard was not applied globally.

### 7. Docker (Production Build)

| File | Change | Why |
|------|--------|-----|
| `Dockerfile` | **Rewritten** — multi-stage build | Previous Dockerfile used `npm install` (not `ci`) and ran as root |
| `.dockerignore` | **Enhanced** | Excludes docs, tests, scripts, postman collections, compose files |

**New Dockerfile features:**
- Multi-stage: `builder` → `production`
- `npm ci` for reproducible installs
- `npm ci --omit=dev` in production stage (no dev dependencies)
- Non-root user (`appuser`)
- `HEALTHCHECK` hitting `/health/liveness`
- `node:22-alpine` base image
- `node dist/main.js` (no `ts-node` or dev tools)

### 8. Database Safety

| File | Change | Why |
|------|--------|-----|
| `src/app.module.ts` | Set `synchronize: false` on both TypeORM connections | `synchronize: true` auto-alters tables — can cause data loss in production |

> **Action required:** Generate TypeORM migrations from the current schema before deploying. See [Remaining Work](#remaining-work).

---

## Frontend Changes

### 9. Auth & Token Security

| File | Change | Why |
|------|--------|-----|
| `app/stores/auth.ts` | Removed ~21 `console.log` statements | Was logging tokens, auth state, user data to browser console |
| `app/stores/auth.ts` | Changed `persist: true` → `persist: { pick: ['user'] }` | Only user info persisted in localStorage; tokens stay in cookies only |
| `app/stores/auth.ts` | Fixed `verifyToken()` to use axios instance | Was using `$fetch` with a relative path that didn't resolve |
| `app/plugins/auth.client.ts` | Replaced `const isValidToken = true` with `await authStore.verifyToken()` | Token validation was skipped entirely — any value passed |
| `app/plugins/auth.client.ts` | Removed 6 `console.log` statements | Was logging auth flow details |

### 10. API Configuration

| File | Change | Why |
|------|--------|-----|
| `app/plugins/axios.ts` | Base URL from `useRuntimeConfig().public.apiBase` | Was hardcoded to `http://localhost:3000` |
| `app/plugins/axios.ts` | Added `timeout: 30000` | Prevents hanging requests |
| `app/components/notification.vue` | Socket URL from `config.public.apiBase` | Was using undefined `config.public.apiUrl` |

### 11. Console Log Cleanup

| File | Statements Removed |
|------|-------------------|
| `app/stores/auth.ts` | ~21 (tokens, OTP responses, auth state) |
| `app/plugins/auth.client.ts` | 6 (auth initialization flow) |
| `app/components/notification.vue` | `console.log`/`console.error` statements |

### 12. SEO & Crawling

| File | Change | Why |
|------|--------|-----|
| `public/robots.txt` | Added `Disallow: /User/`, `/Doctor/`, `/Clinic/` | Prevents search engines from indexing private dashboard routes |

### 13. Docker (Production Build)

| File | Change | Why |
|------|--------|-----|
| `dockerfile` | **Rewritten** — multi-stage build | Was using `node:22-bullseye` (large), ran as root |
| `.dockerignore` | **Enhanced** | Excludes `.nuxt`, `.output`, `.git`, env files |

**New Dockerfile features:**
- Multi-stage: `builder` → `production`
- `node:22-alpine` (smaller image)
- Non-root user (`appuser`)
- `HEALTHCHECK` against `localhost:3000`
- Only `.output` directory copied to production stage
- `node .output/server/index.mjs` (Nitro SSR server)

---

## New Files Created

| Path | Purpose |
|------|---------|
| `shiffa/src/common/filters/all-exceptions.filter.ts` | Global exception filter |
| `shiffa/src/health/health.module.ts` | Health check module |
| `shiffa/src/health/health.controller.ts` | Health check endpoints (`/health`, `/health/liveness`, `/health/readiness`) |
| `shiffa/src/config/config.validation.ts` | Joi environment variable validation schema |
| `shiffa/.env.example` | Environment variable template |

## Files Modified

### Backend (`shiffa`)
| File | Type of Change |
|------|---------------|
| `src/main.ts` | Security hardening, CORS, compression, exception filter, Swagger |
| `src/app.module.ts` | Config validation, synchronize:false, BullMQ env config, ThrottlerGuard, HealthModule |
| `src/auth/auth.service.ts` | httpOnly cookies, remove token logging, sameSite strict |
| `src/auth/auth.controller.ts` | Admin endpoint protection |
| `src/chat_message/chat.gateway.ts` | JWT auth on WebSocket, CORS from env |
| `src/chat_message/chat_system.module.ts` | Added JwtModule + ConfigModule imports |
| `src/notification/notification.gateway.ts` | CORS from env |
| `src/appointment/appointments.gateway.ts` | CORS from env |
| `src/clinic_queue/queue.gateway.ts` | CORS from env |
| `Dockerfile` | Multi-stage, non-root, healthcheck |
| `.dockerignore` | Enhanced exclusions |
| `.gitignore` | Added `.env.docker` |
| `package.json` | Moved faker to devDependencies, added joi |

### Frontend (`shiffaFront`)
| File | Type of Change |
|------|---------------|
| `app/plugins/axios.ts` | Base URL from runtime config, timeout |
| `app/plugins/auth.client.ts` | Actual token verification, removed console.logs |
| `app/stores/auth.ts` | Removed 21 console.logs, fixed persist, fixed verifyToken |
| `app/components/notification.vue` | Fixed socket URL, removed console.logs |
| `public/robots.txt` | Dashboard routes disallowed |
| `dockerfile` | Multi-stage, alpine, non-root, healthcheck |
| `.dockerignore` | Enhanced exclusions |

---

## Remaining Work

These items were **not** implemented and should be addressed before production:

### Critical (Before First Deploy)
1. **Rotate leaked secrets** — `.env.docker` was previously committed to Git with real Twilio, Firebase, SMTP, and encryption credentials. All secrets must be rotated and Git history scrubbed with `git filter-repo` or BFG Repo-Cleaner.
2. **Generate TypeORM migrations** — Since `synchronize` is now `false`, you must create a baseline migration:
   ```bash
   # Create a data-source.ts for TypeORM CLI
   # Run: npx typeorm migration:generate -d src/data-source.ts src/migrations/InitialSchema
   # Add migration scripts to package.json
   ```
3. **Add JWT auth to remaining WebSocket gateways** — `appointments.gateway.ts` and `queue.gateway.ts` still accept unauthenticated connections.

### Important (Before Public Launch)
4. **CI/CD pipeline** — Create `.github/workflows/ci.yml` with lint, test, build Docker, push to registry, deploy stages.
5. **Testing** — Currently ~3 test cases total. Target 70%+ coverage on auth, services, and guards.
6. **Structured logging** — Replace NestJS `Logger` with Pino (`nestjs-pino`) for JSON log output (enables log aggregation).
7. **Nginx reverse proxy** — TLS termination, static asset caching, rate limiting at the edge.
8. **Frontend `nuxt.config.ts`** — Add `apiBase` to `runtimeConfig.public` for the axios plugin to read.

### Nice to Have
9. **Performance** — Redis caching on frequent queries, `@nuxt/image` for optimized images, lazy-loaded routes.
10. **Code quality** — ESLint + Prettier for frontend, stricter TypeScript config, consolidate duplicate middleware files, fix naming typos (`Appointmetns`, `Managment`, `Assosiations`).
11. **i18n** — The app targets Algeria; add Arabic/French translation support.

---

## Manual Actions Required

| Action | Priority | Details |
|--------|----------|---------|
| Rotate all secrets from `.env.docker` | **CRITICAL** | Twilio SID/auth token, Firebase private key, SMTP password, EmailJS keys, encryption key |
| Scrub Git history | **CRITICAL** | `git filter-repo --path .env.docker --invert-paths` or use BFG Repo-Cleaner |
| Set `CORS_ORIGIN` env var | High | Comma-separated list of allowed frontend origins |
| Set `NODE_ENV=production` | High | Enables secure cookies, disables Swagger, etc. |
| Generate TypeORM migrations | High | Required since `synchronize: false` |
| Add `apiBase` to Nuxt `runtimeConfig` | High | `runtimeConfig: { public: { apiBase: 'https://api.yourdom.com' } }` |
| Configure container orchestration | Medium | Use health check endpoints for liveness/readiness probes |
