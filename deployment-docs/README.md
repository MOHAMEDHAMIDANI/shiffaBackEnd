# 🏥 Shiffa — VPS Deployment Documentation

> **Complete production deployment guide for the Shiffa medical platform.**
> Backend: NestJS + PostgreSQL (PostGIS) + Redis + pg-boss
> Frontend: Nuxt 4 (SSR/SPA hybrid)

---

## Architecture Overview

```
                         ┌──────────────────────────────────────────────┐
                         │                  INTERNET                   │
                         └────────────────────┬───────────────────────-┘
                                              │
                                     ┌────────▼────────┐
                                     │  DNS (A Record)  │
                                     │  shiffa.online       │
                                     └────────┬─────────┘
                                              │
                                  ┌───────────▼───────────┐
                                  │     Nginx (Port 80/443)│
                                  │  TLS termination       │
                                  │  Let's Encrypt certs   │
                                  │  Reverse proxy         │
                                  │  Load balancer         │
                                  └───┬────────────┬──────-┘
                                      │            │
                          ┌───────────▼──┐   ┌─────▼──────────┐
                          │   Frontend   │   │    Backend      │
                          │   Nuxt 4     │   │    NestJS       │
                          │   :3001      │   │    :3000        │
                          └──────────────┘   └────┬───────┬───-┘
                                                  │       │
                                        ┌─────────▼──┐ ┌──▼────────┐
                                        │ PostgreSQL  │ │   Redis   │
                                        │  (PostGIS)  │ │ (3 roles) │
                                        │    :5432    │ │:6379-6381 │
                                        └─────────────┘ └───────────┘
```

---

## 📑 Documentation Index

| # | Guide | What It Covers |
|---|-------|----------------|
| 1 | [01-domain-dns.md](./01-domain-dns.md) | Connecting your domain name (shiffa.online) to your VPS IP |
| 2 | [02-docker-compose.md](./02-docker-compose.md) | Single docker-compose.yml that runs ALL services together |
| 3 | [03-tls-https.md](./03-tls-https.md) | TLS/HTTPS with Let's Encrypt auto-provisioning & renewal |
| 4 | [04-ssh-hardening.md](./04-ssh-hardening.md) | OpenSSH hardening — key-only auth, fail2ban, port change |
| 5 | [05-firewall.md](./05-firewall.md) | UFW firewall setup — only expose what's needed |
| 6 | [06-load-balancer.md](./06-load-balancer.md) | Nginx load balancing across multiple backend instances |
| 7 | [07-database-backup.md](./07-database-backup.md) | Automated PostgreSQL backups with retention & restore |
| 8 | [08-automated-deploys.md](./08-automated-deploys.md) | GitHub Actions CI/CD → VPS zero-downtime deploys |
| 9 | [09-monitoring.md](./09-monitoring.md) | Prometheus + Grafana + alerting + log management |
| 10 | [10-seaweedfs-storage.md](./10-seaweedfs-storage.md) | SeaweedFS setup + Rclone offsite backups |

---

## 📁 Config Files

All production-ready configuration files are in the [`configs/`](./configs/) directory:

| File | Purpose |
|------|---------|
| `docker-compose.prod.yml` | Single file to run everything |
| `.env.production.example` | Production environment template |
| `nginx/nginx.conf` | Main Nginx config |
| `nginx/sites/shiffa.conf` | Shiffa reverse proxy + TLS |
| `backup/backup-postgres.sh` | Database backup cron script |
| `backup/restore-postgres.sh` | Database restore script |
| `monitoring/prometheus.yml` | Prometheus config |
| `monitoring/alertmanager.yml` | Alert rules |
| `monitoring/grafana/` | Pre-built Grafana dashboards |

---

## ⚡ Quick Start (TL;DR)

If you want to get everything running fast, here's the sequence:

```bash
# 1. Set up SSH keys and harden SSH (Guide 4)
# 2. Configure firewall (Guide 5)
# 3. Point DNS to VPS (Guide 1)
# 4. Clone repos and set up configs
# 5. Run the stack (Guide 2)
# 6. Enable TLS (Guide 3)
# 7. Set up backups (Guide 7)
# 8. Set up CI/CD (Guide 8)
# 9. Set up monitoring (Guide 9)
```

---

## Prerequisites

- **VPS**: Ubuntu 22.04+ LTS (minimum 2 vCPU, 4 GB RAM, 40 GB SSD)
- **Domain**: A domain name (e.g., `shiffa.online`) with access to DNS settings
- **GitHub**: Repos for backend and frontend
- **Local**: Docker and Docker Compose installed on your dev machine
