# 7️⃣ Database Backup — Automated PostgreSQL Backups

## Why This Matters

Your PostgreSQL database contains **patient records, appointments, billing data,
clinic information** — the most critical data in your entire application.

If the database is lost (disk failure, accidental deletion, ransomware), everything is gone.
Backups are your insurance policy. This is **non-negotiable** for a medical platform.

---

## Backup Strategy: 3-2-1 Rule

| Rule | What | How We Implement It |
|------|------|---------------------|
| **3** copies | 3 copies of your data | 1 live DB + 1 local backup + 1 remote backup |
| **2** media | On 2 different storage types | VPS disk + remote object storage (S3/Backblaze) |
| **1** offsite | 1 copy offsite | Remote upload to cloud storage |

---

## Step 1: Automated Local Backups

The backup script is at [`configs/backup/backup-postgres.sh`](./configs/backup/backup-postgres.sh).

### How the Script Works

```bash
#!/bin/bash
# Runs inside the VPS via cron

# 1. Uses pg_dump to create a compressed SQL dump
docker compose exec -T postgres pg_dump \
  -U "${POSTGRES_USER}" \
  -d "${POSTGRES_DB}" \
  --format=custom \
  --compress=9 \
  > "/opt/shiffa/backups/${TIMESTAMP}-shiffa.dump"

# 2. Also backs up the global database
docker compose exec -T postgres-global pg_dump \
  -U "${GLOBAL_POSTGRES_USER}" \
  -d "${GLOBAL_POSTGRES_DB}" \
  --format=custom \
  --compress=9 \
  > "/opt/shiffa/backups/${TIMESTAMP}-globaldb.dump"
```

**Why `--format=custom`?** — PostgreSQL's custom format supports:
- Compression (smaller files)
- Selective restore (restore just one table if needed)
- Parallel restore (faster on multi-core)

**Why `--compress=9`?** — Maximum compression. A 500 MB database becomes ~50 MB.

---

## Step 2: Set Up the Backup Cron Job

```bash
# On the VPS:
sudo mkdir -p /opt/shiffa/backups
sudo chown deploy:deploy /opt/shiffa/backups

# Copy the backup script
cp /opt/shiffa/backend/deployment-docs/configs/backup/backup-postgres.sh /opt/shiffa/backup.sh
chmod +x /opt/shiffa/backup.sh

# Add to crontab
crontab -e
```

Add these lines:

```cron
# ── Database Backups ─────────────────────────────────
# Daily backup at 2:00 AM (low traffic time)
0 2 * * * /opt/shiffa/backup.sh >> /opt/shiffa/backups/backup.log 2>&1

# Weekly full backup with WAL archiving on Sunday at 1:00 AM
0 1 * * 0 /opt/shiffa/backup.sh --full >> /opt/shiffa/backups/backup.log 2>&1
```

**Why 2:00 AM?** — Lowest traffic period. `pg_dump` doesn't lock the database, but
it does add some I/O load. Running at off-peak hours minimizes impact on users.

---

## Step 3: Backup Retention Policy

Old backups accumulate and fill up your disk. The script auto-cleans:

```bash
# Keep daily backups for 7 days
find /opt/shiffa/backups -name "*.dump" -mtime +7 -delete

# Keep weekly backups for 30 days
find /opt/shiffa/backups -name "*-weekly-*.dump" -mtime +30 -delete

# Keep monthly backups forever (or for 1 year)
find /opt/shiffa/backups -name "*-monthly-*.dump" -mtime +365 -delete
```

| Backup Type | Frequency | Retention | Why |
|-------------|-----------|-----------|-----|
| Daily | Every night at 2 AM | 7 days | Recover from recent mistakes |
| Weekly | Sunday at 1 AM | 30 days | Recover from issues discovered late |
| Monthly | 1st of month at 1 AM | 1 year | Compliance, long-term recovery |

---

## Step 4: Remote Backup (Offsite)

Local backups are useless if the VPS disk fails. Upload to remote storage:

### Option A: Backblaze B2 (Cheapest — Recommended)

```bash
# Install B2 CLI
sudo apt install -y python3-pip
pip3 install b2

# Configure
b2 authorize-account YOUR_KEY_ID YOUR_APPLICATION_KEY

# Upload in the backup script
b2 upload-file shiffa-backups \
  "/opt/shiffa/backups/${TIMESTAMP}-shiffa.dump" \
  "daily/${TIMESTAMP}-shiffa.dump"
```

**Cost:** ~$0.005/GB/month + $0.01/GB download. A 1 GB database costs ~$0.06/year to back up.

### Option B: AWS S3

```bash
# Install AWS CLI
sudo apt install -y awscli

# Configure
aws configure
# Enter: Access Key, Secret Key, Region, Output format

# Upload in the backup script
aws s3 cp \
  "/opt/shiffa/backups/${TIMESTAMP}-shiffa.dump" \
  "s3://shiffa-backups/daily/${TIMESTAMP}-shiffa.dump" \
  --storage-class STANDARD_IA
```

**Why `STANDARD_IA`?** — Infrequent Access tier. Same durability as standard S3,
but 45% cheaper for data you rarely read (backups are write-often, read-rarely).

### Option C: Another VPS / rsync

```bash
# Sync backups to a second VPS
rsync -avz --delete \
  /opt/shiffa/backups/ \
  deploy@backup-vps:/opt/shiffa-backups/
```

---

## Step 5: How to Restore

The restore script is at [`configs/backup/restore-postgres.sh`](./configs/backup/restore-postgres.sh).

### Restore to the Same Database

```bash
# 1. Stop the backend (prevents writes during restore)
docker compose stop backend

# 2. Drop and recreate the database
docker compose exec postgres psql -U mohamed -c "DROP DATABASE IF EXISTS shiffa;"
docker compose exec postgres psql -U mohamed -c "CREATE DATABASE shiffa;"

# 3. Restore from backup
docker compose exec -T postgres pg_restore \
  -U mohamed \
  -d shiffa \
  --clean \
  --if-exists \
  --no-owner \
  < /opt/shiffa/backups/2026-06-26-0200-shiffa.dump

# 4. Start the backend
docker compose start backend
```

### Restore to a Different Database (Testing)

```bash
# Create a test database
docker compose exec postgres psql -U mohamed -c "CREATE DATABASE shiffa_test;"

# Restore to the test database
docker compose exec -T postgres pg_restore \
  -U mohamed \
  -d shiffa_test \
  < /opt/shiffa/backups/2026-06-26-0200-shiffa.dump

# Verify
docker compose exec postgres psql -U mohamed -d shiffa_test -c "SELECT count(*) FROM patient;"
```

---

## Step 6: Test Your Backups (Critical!)

> [!CAUTION]
> **A backup that has never been tested is not a backup.** Schedule monthly
> restore tests to verify your backups actually work.

```bash
# Monthly test procedure:
# 1. Download latest backup
# 2. Restore to a test database
# 3. Run key queries to verify data integrity
# 4. Document the result

# Quick integrity check
docker compose exec -T postgres pg_restore \
  --list /opt/shiffa/backups/latest-shiffa.dump | head -20
```

---

## Step 7: Backup Monitoring

Get alerted if backups fail:

```bash
# Add to the end of backup.sh:
if [ $? -eq 0 ]; then
  echo "[$(date)] ✅ Backup succeeded" >> /opt/shiffa/backups/backup.log
else
  echo "[$(date)] ❌ Backup FAILED" >> /opt/shiffa/backups/backup.log
  # Send alert (email, Slack, etc.)
  curl -X POST "https://hooks.slack.com/services/YOUR/WEBHOOK/URL" \
    -H 'Content-type: application/json' \
    -d '{"text":"🚨 Shiffa DB backup FAILED! Check /opt/shiffa/backups/backup.log"}'
fi
```

---

## Verification Checklist

- [ ] Backup script created and executable
- [ ] Cron job set for daily 2 AM backups
- [ ] Backup directory exists with correct permissions
- [ ] First manual backup runs successfully
- [ ] Restore test completed successfully
- [ ] Remote backup upload configured (B2/S3/rsync)
- [ ] Retention policy active (auto-delete old backups)
- [ ] Backup failure alerts configured
- [ ] Global database also backed up
