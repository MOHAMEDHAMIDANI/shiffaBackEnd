# 🔟 SeaweedFS — Production Storage, Backups, & Monitoring

## Why SeaweedFS?

Shiffa handles a large volume of **patient documents, DICOM scans, invoices, and clinic logos**. We need a storage solution that is:
1. **S3-Compatible:** So the backend can easily interact with it.
2. **Highly Performant for Small Files:** Medical documents and thumbnails.
3. **Open-Source & Free:** Avoiding Supabase/AWS vendor lock-in and high bandwidth costs.

SeaweedFS fulfills all these requirements and is integrated directly into the `docker-compose.prod.yml` alongside the backend and database.

---

## 🏗️ Architecture

```text
                  ┌──────────────────────┐
                  │    NestJS Backend    │
                  └──────────┬───────────┘
                             │ (Internal network: http://seaweedfs-s3:8333)
                             ▼
                  ┌──────────────────────┐
                  │ SeaweedFS S3 Gateway │
                  └──────────┬───────────┘
                             │
            ┌────────────────▼────────────────┐
            │         SeaweedFS Filer         │
            └──────┬───────────────────┬──────┘
                   │                   │
         ┌─────────▼────────┐ ┌────────▼─────────┐
         │ SeaweedFS Master │ │ SeaweedFS Volume │
         │ (Tracks topology)│ │ (Stores .dat files│
         └──────────────────┘ └──────────────────┘
```

1. **Master:** Manages the volume servers and metadata.
2. **Volume:** Stores the actual file data in highly optimized `.dat` blocks.
3. **Filer:** Provides a directory tree structure (directories/files) on top of the volumes.
4. **S3 Gateway:** Provides an S3-compatible API that the backend uses to upload/download files.

All SeaweedFS data is persisted in a single Docker volume: `seaweedfs-volume-data`.

---

## 🛡️ Step 1: External Backups (Disaster Recovery)

While SeaweedFS stores data safely on your VPS disk, **if the VPS is destroyed, your data is gone**. We must back up the data offsite.

Since the backend accesses files via the S3 Gateway, the easiest and most robust backup strategy is to use `rclone` to sync the S3 Gateway to **Backblaze B2**.

### Why Backblaze B2?
- **Cost:** First 10GB is free, then $0.005/GB/month. (Extremely cheap).
- **Format:** The files in B2 will just be standard PDFs and JPEGs. If your VPS dies, you can log into Backblaze and download your files directly. No need to spin up a SeaweedFS instance to recover them.

### Setting up `rclone`

1. **Install rclone on the VPS:**
   ```bash
   sudo -v ; curl https://rclone.org/install.sh | sudo bash
   ```

2. **Configure rclone:**
   ```bash
   rclone config
   ```
   - Press `n` for New remote.
   - Name it `shiffa-b2`.
   - Choose `b2` (Backblaze B2).
   - Enter your `Account ID` and `Application Key`.
   - Create a bucket in Backblaze named `shiffa-production-storage`.

3. **Configure local SeaweedFS in rclone:**
   ```bash
   rclone config
   ```
   - Press `n` for New remote.
   - Name it `shiffa-local-s3`.
   - Choose `s3`.
   - Provider: `Any`.
   - Enter your access key (`shiffa_local_access_key`) and secret key.
   - Endpoint: `http://localhost:8333`.

### The Backup Script

The script is located at [`configs/backup/backup-seaweedfs.sh`](./configs/backup/backup-seaweedfs.sh).
It runs a one-way sync from SeaweedFS to Backblaze B2.

```bash
# Set up the cron job to run nightly at 3:00 AM
crontab -e
```
Add:
```cron
# Sync SeaweedFS to Backblaze B2 every night at 3:00 AM
0 3 * * * /opt/shiffa/deployment-docs/configs/backup/backup-seaweedfs.sh >> /opt/shiffa/backups/seaweed-backup.log 2>&1
```

---

## 📊 Step 2: Monitoring via Prometheus & Grafana

SeaweedFS natively exports Prometheus metrics. 
We've added them to [`configs/monitoring/prometheus.yml`](./configs/monitoring/prometheus.yml).

| Component | Port | What it tracks |
|-----------|------|----------------|
| **Master** | 9333 | Total cluster capacity, volume health, topology. |
| **Volume** | 8080 | Disk I/O, available space, chunk operations. |
| **Filer**  | 8888 | File creation/deletion rates, metadata latency. |

### Pre-Built Grafana Dashboard

You can monitor SeaweedFS using the official community dashboard.

1. Go to your Grafana (`https://monitor.shiffa.online`).
2. Dashboards → Import.
3. Enter ID **`16278`** (SeaweedFS Master/Volume).
4. Select your Prometheus data source and click Import.

You will immediately see charts for **Disk usage**, **File counts**, and **Read/Write operations**.

---

## ✅ Verification Checklist

- [ ] `seaweedfs-master`, `volume`, `filer`, and `s3` show "Up" in `docker compose ps`.
- [ ] Backend can successfully upload/download a profile picture.
- [ ] `rclone sync` command completes without errors.
- [ ] Files appear in the Backblaze B2 dashboard as readable PDFs/Images.
- [ ] Grafana dashboard `16278` shows active SeaweedFS metrics.
