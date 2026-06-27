# 5️⃣ Firewall — UFW (Uncomplicated Firewall)

## Why This Matters

Your VPS has many ports (65,535 of them). By default, they're all open.
That's like having a building with 65,535 doors and no locks.

A firewall says: **"Only doors 80, 443, and 2222 are open. Everything else is LOCKED."**

Without a firewall:
- 🔴 PostgreSQL (5432) is accessible from the internet → attackers can try to brute-force your DB
- 🔴 Redis (6379-6381) is exposed → anyone can read/write your cache and queues
- 🔴 Random services/backdoors can listen on any port undetected

---

## Step 1: Install UFW

```bash
# UFW is usually pre-installed on Ubuntu
sudo apt install -y ufw
```

---

## Step 2: Set Default Policies

```bash
# Block ALL incoming traffic by default
sudo ufw default deny incoming

# Allow ALL outgoing traffic (your server needs to reach the internet)
sudo ufw default allow outgoing
```

**Why deny incoming?** — Whitelist approach. Nothing gets in unless you explicitly allow it.
This is the security gold standard.

**Why allow outgoing?** — Your server needs to:
- Download package updates (`apt update`)
- Pull Docker images
- Connect to external APIs (Twilio, Firebase, EmailJS)
- Verify Let's Encrypt certificates

---

## Step 3: Allow Only What You Need

```bash
# SSH (on custom port 2222, from Guide 4)
sudo ufw allow 2222/tcp comment "SSH"

# HTTP (for Let's Encrypt challenges + redirect to HTTPS)
sudo ufw allow 80/tcp comment "HTTP"

# HTTPS (main traffic)
sudo ufw allow 443/tcp comment "HTTPS"
```

**That's it.** Only 3 ports open to the world.

### What About the Other Ports?

| Port | Service | Exposed? | Why |
|------|---------|----------|-----|
| 2222 | SSH | ✅ Yes | You need to manage the server |
| 80 | HTTP | ✅ Yes | Let's Encrypt + HTTPS redirect |
| 443 | HTTPS | ✅ Yes | All real traffic goes here |
| 3000 | Backend (NestJS) | ❌ No | Only Nginx talks to it (Docker internal network) |
| 3001 | Frontend (Nuxt) | ❌ No | Only Nginx talks to it (Docker internal network) |
| 5432 | PostgreSQL | ❌ No | Only backend talks to it (Docker internal network) |
| 5433 | Global PostgreSQL | ❌ No | Only backend talks to it (Docker internal network) |
| 6379 | Redis Cache | ❌ No | Only backend talks to it (Docker internal network) |
| 6380 | Redis Geo | ❌ No | Only backend talks to it (Docker internal network) |
| 6381 | Redis Queue | ❌ No | Only backend talks to it (Docker internal network) |
| 9090 | Prometheus | ❌ No | Only Grafana talks to it (Docker internal network) |
| 3100 | Grafana | ❌ No | Accessed via `monitor.shiffa.online` through Nginx |

> [!IMPORTANT]
> Docker manages its own iptables rules for container-to-container communication.
> UFW rules only apply to traffic coming from **outside** the Docker network.
> Services inside Docker can still talk to each other freely.

---

## Step 4: Enable UFW

```bash
# IMPORTANT: Make sure SSH rule is added BEFORE enabling!
sudo ufw enable
```

You'll see: `Command may disrupt existing SSH connections. Proceed with operation (y|n)?`

Type `y`.

> [!CAUTION]
> If you forgot to allow port 2222 (your SSH port) before enabling UFW,
> you'll be **locked out** of your VPS. Always verify the SSH rule first:
> ```bash
> sudo ufw status numbered
> ```

---

## Step 5: Verify Firewall Rules

```bash
sudo ufw status verbose
```

Expected output:

```
Status: active
Logging: on (low)
Default: deny (incoming), allow (outgoing), disabled (routed)
New profiles: skip

To                         Action      From
--                         ------      ----
2222/tcp                   ALLOW IN    Anywhere       # SSH
80/tcp                     ALLOW IN    Anywhere       # HTTP
443/tcp                    ALLOW IN    Anywhere       # HTTPS
2222/tcp (v6)              ALLOW IN    Anywhere (v6)  # SSH
80/tcp (v6)                ALLOW IN    Anywhere (v6)  # HTTP
443/tcp (v6)               ALLOW IN    Anywhere (v6)  # HTTPS
```

---

## Step 6: Docker + UFW Compatibility Fix

> [!WARNING]
> Docker bypasses UFW by default! Docker manipulates iptables directly, which means
> even if UFW blocks port 5432, Docker can still expose PostgreSQL to the internet
> if you accidentally add `ports: "5432:5432"` to docker-compose.

### The Fix

Edit Docker daemon config to play nice with UFW:

```bash
sudo nano /etc/docker/daemon.json
```

Add:

```json
{
  "iptables": false
}
```

Then restart Docker:

```bash
sudo systemctl restart docker
```

**What this does:** Tells Docker "don't touch iptables directly, let UFW handle it."

**Side effect:** You need to manually set up forwarding for Docker. Add to UFW:

```bash
sudo nano /etc/ufw/after.rules
```

Add at the end of the file (before `COMMIT` if it exists):

```
# Docker NAT rules
*nat
:POSTROUTING ACCEPT [0:0]
-A POSTROUTING -s 172.16.0.0/12 -o eth0 -j MASQUERADE
COMMIT
```

Then:

```bash
sudo ufw reload
```

> [!NOTE]
> An alternative approach (simpler): keep Docker's iptables enabled BUT never use
> `ports:` in your docker-compose except for Nginx. This is what we do in our
> `docker-compose.prod.yml` — only Nginx exposes ports 80 and 443.

---

## Step 7: Rate Limiting (Optional)

Add rate limiting for SSH to slow down brute-force attacks at the firewall level
(in addition to Fail2Ban from Guide 4):

```bash
# Rate limit: max 6 connections per 30 seconds from a single IP
sudo ufw limit 2222/tcp comment "SSH rate limit"
```

This replaces the basic `allow 2222/tcp` rule with a rate-limited version.

---

## Useful Commands

| Command | What It Does |
|---------|-------------|
| `sudo ufw status` | Show active rules |
| `sudo ufw status numbered` | Show rules with numbers (for deletion) |
| `sudo ufw delete 4` | Delete rule #4 |
| `sudo ufw allow from 203.0.113.0/24 to any port 2222` | Allow SSH from specific IP range |
| `sudo ufw deny from 198.51.100.5` | Block a specific IP |
| `sudo ufw reset` | Reset all rules to default |
| `sudo ufw reload` | Reload rules without resetting |
| `sudo ufw logging on` | Enable logging |
| `sudo tail -f /var/log/ufw.log` | Watch firewall logs |

---

## Verification Checklist

- [ ] UFW installed and enabled
- [ ] Default policy: deny incoming, allow outgoing
- [ ] Port 2222 (SSH) allowed
- [ ] Port 80 (HTTP) allowed
- [ ] Port 443 (HTTPS) allowed
- [ ] No database/Redis ports exposed
- [ ] `sudo ufw status` shows only 3 rules
- [ ] SSH still works after enabling UFW
- [ ] Docker containers can still communicate internally
