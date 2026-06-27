# 3️⃣ TLS + HTTPS — Auto-Provisioning with Let's Encrypt

## Why This Matters

Without HTTPS:
- 🔴 Browsers show "Not Secure" warning — patients won't trust a medical platform
- 🔴 Passwords, patient data, JWT tokens sent in **plaintext** — anyone on the network can read them
- 🔴 Google ranks HTTP sites lower in search results
- 🔴 Modern browser features (geolocation, service workers, WebSockets) require HTTPS

---

## How It Works

```
┌──────────┐     HTTPS (443)     ┌─────────┐     HTTP     ┌──────────┐
│  Browser  │ ──────────────────▶ │  Nginx   │ ──────────▶ │ Backend  │
│           │ ◀────────────────── │ (TLS     │ ◀────────── │ Frontend │
│           │   Encrypted         │  termination)          │          │
└──────────┘                     └─────────┘              └──────────┘
                                      │
                                      │ Reads certs from
                                      ▼
                                ┌────────────┐
                                │ Let's      │
                                │ Encrypt    │
                                │ Certs      │
                                │ /etc/      │
                                │ letsencrypt│
                                └────────────┘
```

**TLS Termination** = Nginx handles all encryption/decryption. Backend and frontend
don't need to know about HTTPS at all. They just serve plain HTTP internally.

---

## Step 1: Install Certbot on the VPS

```bash
# Install Certbot (Let's Encrypt client)
sudo apt update
sudo apt install -y certbot
```

> [!NOTE]
> We do NOT use `python3-certbot-nginx` because we manage the Nginx config ourselves
> via Docker. Certbot just generates/renews the certificates.

---

## Step 2: Stop Nginx Temporarily (First-Time Only)

For the initial certificate request, Certbot needs port 80:

```bash
# Stop the Docker stack if it's running
docker compose down

# Request certificates using standalone mode
sudo certbot certonly \
  --standalone \
  --non-interactive \
  --agree-tos \
  --email admin@shiffa.online \
  -d shiffa.online \
  -d www.shiffa.online \
  -d api.shiffa.online \
  -d monitor.shiffa.online
```

**What this does:**
1. Certbot starts a temporary web server on port 80
2. Let's Encrypt connects to your domain to verify you own it
3. Certbot saves certificates to `/etc/letsencrypt/live/shiffa.online/`

**Output files:**

| File | What It Is |
|------|-----------|
| `fullchain.pem` | Your certificate + intermediate CA certs (send to browsers) |
| `privkey.pem` | Your private key (never share this!) |
| `chain.pem` | Intermediate CA certificate |
| `cert.pem` | Just your certificate (without chain) |

---

## Step 3: Generate DH Parameters (One-Time)

Diffie-Hellman parameters strengthen the key exchange:

```bash
sudo openssl dhparam -out /etc/letsencrypt/dhparam.pem 2048
```

> [!NOTE]
> This takes 1-2 minutes. It generates a unique prime number used to make
> the TLS handshake more secure against certain attacks.

---

## Step 4: Nginx TLS Configuration

The full Nginx config is at [`configs/nginx/sites/shiffa.conf`](./configs/nginx/sites/shiffa.conf).

Key TLS settings explained:

```nginx
# Only allow modern TLS versions (1.2 and 1.3)
ssl_protocols TLSv1.2 TLSv1.3;

# WHY: TLS 1.0 and 1.1 have known vulnerabilities (BEAST, POODLE).
# All modern browsers support TLS 1.2+.

# Use strong cipher suites only
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:...;
ssl_prefer_server_ciphers off;

# WHY: Server doesn't force cipher preference — lets modern clients
# choose the best cipher they support (usually AES-GCM or ChaCha20).

# Enable HSTS (HTTP Strict Transport Security)
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;

# WHY: Tells browsers "NEVER connect to this domain via HTTP again."
# max-age=63072000 = 2 years. Prevents SSL-stripping attacks.

# OCSP Stapling
ssl_stapling on;
ssl_stapling_verify on;

# WHY: Instead of browsers checking if your cert is revoked (slow),
# Nginx checks and staples the response to the TLS handshake (fast).
```

---

## Step 5: Auto-Renewal with Cron

Let's Encrypt certificates expire every 90 days. Set up auto-renewal:

```bash
# Test renewal first (dry run)
sudo certbot renew --dry-run

# If the test passes, add the renewal cron job
sudo crontab -e
```

Add this line:

```cron
# Renew Let's Encrypt certificates at 3:30 AM every day
# Certbot only renews if cert expires within 30 days
# After renewal, reload Nginx to pick up new certs
30 3 * * * certbot renew --quiet --deploy-hook "docker exec shiffa-nginx nginx -s reload"
```

**Why every day?** — Certbot is smart. It checks if the cert expires within 30 days.
If not, it does nothing. Running daily means if one attempt fails, there are 29 more
days of retries before the cert actually expires.

**Why `--deploy-hook`?** — Only runs when a renewal actually happens. Reloads Nginx
so it uses the new certificate without downtime.

---

## Step 6: Mount Certificates into Docker

In `docker-compose.prod.yml`, the Nginx container mounts the certificate directory:

```yaml
nginx:
  volumes:
    - /etc/letsencrypt:/etc/letsencrypt:ro   # Certificates (read-only)
```

**Why `:ro`?** — Read-only mount. Nginx only needs to read the certs, never write them.
If the container is compromised, it can't modify the certificates.

---

## Step 7: HTTP → HTTPS Redirect

All HTTP traffic is automatically redirected to HTTPS:

```nginx
server {
    listen 80;
    server_name shiffa.online www.shiffa.online api.shiffa.online;

    # Allow Let's Encrypt verification
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    # Redirect everything else to HTTPS
    location / {
        return 301 https://$host$request_uri;
    }
}
```

**Why `301`?** — Permanent redirect. Browsers cache it, so subsequent visits go
directly to HTTPS without the redirect hop.

**Why keep `/.well-known/acme-challenge/`?** — Let's Encrypt uses this path
for certificate renewal verification (webroot mode).

---

## Security Headers

Our Nginx config adds these headers to every response:

| Header | Value | Why |
|--------|-------|-----|
| `Strict-Transport-Security` | `max-age=63072000` | Forces HTTPS for 2 years |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME-type sniffing attacks |
| `X-Frame-Options` | `DENY` | Prevents clickjacking (your pages can't be iframed) |
| `X-XSS-Protection` | `1; mode=block` | Legacy XSS protection for older browsers |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Controls what referer info is sent |
| `Content-Security-Policy` | (see config) | Controls which resources can load |

---

## Testing Your TLS Setup

After everything is running:

```bash
# Quick test
curl -I https://shiffa.online
# Should show: HTTP/2 200 + security headers

# Comprehensive test (external)
# Visit: https://www.ssllabs.com/ssltest/analyze.html?d=shiffa.online
# Target: A+ rating
```

---

## Verification Checklist

- [ ] Certificates generated at `/etc/letsencrypt/live/shiffa.online/`
- [ ] `https://shiffa.online` loads with green padlock
- [ ] `http://shiffa.online` redirects to `https://`
- [ ] `https://api.shiffa.online` responds with backend health check
- [ ] `sudo certbot renew --dry-run` succeeds
- [ ] Cron job is set for daily renewal
- [ ] SSL Labs test shows A or A+ rating
