# 1️⃣ Domain & DNS — Connecting `shiffa.online` to Your VPS

## Why This Matters

Your VPS has a public IP address like `154.62.x.x`. Nobody wants to type that.
A domain name (`shiffa.online`) is how humans find your app. DNS is the "phone book"
that translates `shiffa.online` → `154.62.x.x`.

---

## Step 1: Get Your VPS Public IP

```bash
# SSH into your VPS and run:
curl -4 ifconfig.me
# Example output: 154.62.12.34
```

---

## Step 2: Configure DNS Records

Go to your domain registrar's DNS panel (wherever you bought `shiffa.online` — Namecheap,
Cloudflare, GoDaddy, etc.) and create these records:

| Type | Name | Value | TTL | Why |
|------|------|-------|-----|-----|
| **A** | `@` | `154.62.12.34` | 300 | Points root domain (`shiffa.online`) → VPS |
| **A** | `www` | `154.62.12.34` | 300 | Points `www.shiffa.online` → VPS |
| **A** | `api` | `154.62.12.34` | 300 | Points `api.shiffa.online` → VPS (backend) |
| **A** | `monitor` | `154.62.12.34` | 3600 | Points `monitor.shiffa.online` → Grafana dashboard |
| **CAA** | `@` | `0 issue "letsencrypt.org"` | 3600 | Tells browsers only Let's Encrypt can issue certs for you |

> [!IMPORTANT]
> Replace `154.62.12.34` with your actual VPS IP. The TTL of `300` (5 min)
> is low so changes propagate fast during setup. Increase to `3600` (1 hour) later.

---

## Step 3: Verify DNS Propagation

```bash
# From your local machine or VPS:
dig +short shiffa.online
# Should return: 154.62.12.34

dig +short api.shiffa.online
# Should return: 154.62.12.34

# Or use an online tool:
# https://www.whatsmydns.net/#A/shiffa.online
```

> [!NOTE]
> DNS propagation can take 5 minutes to 48 hours depending on your registrar.
> With a low TTL (300), most providers propagate within 5-15 minutes.

---

## Architecture Decision: Subdomains vs. Path-Based Routing

We use **subdomain-based routing**:

| URL | Goes to |
|-----|---------|
| `shiffa.online` | Frontend (Nuxt) |
| `api.shiffa.online` | Backend (NestJS) |
| `monitor.shiffa.online` | Grafana (monitoring) |

### Why Subdomains (Not Path-Based)?

- ✅ **Clean separation**: Frontend and backend are completely independent
- ✅ **Independent scaling**: Can put `api.shiffa.online` on a separate server later
- ✅ **CORS is simpler**: Each service has its own origin
- ✅ **SSL certs are per-subdomain**: More secure, easier to manage
- ✅ **No path rewriting bugs**: No confusion between `/api/patients` (backend) and `/patients` (frontend route)
- ❌ **Path-based** (`shiffa.online/api/*`) requires complex Nginx rewriting, breaks when frontend routes collide with API paths

---

## Step 4: (Optional) Cloudflare Proxy

If you use Cloudflare as your DNS provider, you get free benefits:

1. **DDoS protection** — Cloudflare absorbs attacks before they reach your VPS
2. **CDN caching** — Static assets served from Cloudflare's edge (faster globally)
3. **Free SSL** — Cloudflare provides an additional SSL layer

### How to Set It Up

1. Create a free Cloudflare account
2. Add `shiffa.online` as a site
3. Cloudflare gives you 2 nameservers (e.g., `ada.ns.cloudflare.com`)
4. Go to your registrar → change nameservers to Cloudflare's
5. In Cloudflare dashboard → DNS → add the A records from Step 2
6. Set **SSL/TLS mode** to **Full (Strict)** (because we'll have Let's Encrypt on the VPS too)

> [!WARNING]
> If using Cloudflare Proxy (orange cloud), set SSL mode to **Full (Strict)**.
> Otherwise, you'll get redirect loops between Cloudflare and your Let's Encrypt setup.

---

## Verification Checklist

- [ ] VPS public IP noted
- [ ] A records created for `@`, `www`, `api`
- [ ] `dig +short shiffa.online` returns your VPS IP
- [ ] `dig +short api.shiffa.online` returns your VPS IP
- [ ] CAA record created for Let's Encrypt
