#!/bin/bash
# ============================================
# Shiffa — PostgreSQL Backup Script
# /opt/shiffa/backup.sh
#
# Usage: ./backup.sh [--full]
# ============================================

set -euo pipefail

# ── Configuration ────────────────────────────
BACKUP_DIR="/opt/shiffa/backups"
COMPOSE_DIR="/opt/shiffa"
TIMESTAMP=$(date +"%Y-%m-%d_%H%M%S")
DAY_OF_WEEK=$(date +%u)   # 1=Monday, 7=Sunday
DAY_OF_MONTH=$(date +%d)
LOG_FILE="${BACKUP_DIR}/backup.log"

# Source env vars
set -a
source "${COMPOSE_DIR}/.env.production"
set +a

# ── Create Directories ──────────────────────
mkdir -p "${BACKUP_DIR}/daily"
mkdir -p "${BACKUP_DIR}/weekly"
mkdir -p "${BACKUP_DIR}/monthly"

# ── Determine Backup Type ───────────────────
if [[ "${1:-}" == "--full" ]] || [[ "$DAY_OF_MONTH" == "01" ]]; then
    BACKUP_TYPE="monthly"
elif [[ "$DAY_OF_WEEK" == "7" ]]; then
    BACKUP_TYPE="weekly"
else
    BACKUP_TYPE="daily"
fi

BACKUP_FILE="${BACKUP_DIR}/${BACKUP_TYPE}/${TIMESTAMP}-shiffa.dump"
GLOBAL_BACKUP_FILE="${BACKUP_DIR}/${BACKUP_TYPE}/${TIMESTAMP}-globaldb.dump"

echo "[$(date)] ── Starting ${BACKUP_TYPE} backup ──────────" >> "$LOG_FILE"

# ── Backup Primary Database ─────────────────
echo "[$(date)] Backing up primary database (shiffa)..." >> "$LOG_FILE"

docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    pg_dump \
    -U "${POSTGRES_USER}" \
    -d "${POSTGRES_DB}" \
    --format=custom \
    --compress=9 \
    --verbose \
    > "${BACKUP_FILE}" 2>> "$LOG_FILE"

PRIMARY_SIZE=$(du -sh "${BACKUP_FILE}" | cut -f1)
echo "[$(date)] ✅ Primary DB backup: ${PRIMARY_SIZE} → ${BACKUP_FILE}" >> "$LOG_FILE"

# ── Backup Global Database ──────────────────
echo "[$(date)] Backing up global database (globaldb)..." >> "$LOG_FILE"

docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres-global \
    pg_dump \
    -U "${GLOBAL_POSTGRES_USER}" \
    -d "${GLOBAL_POSTGRES_DB}" \
    --format=custom \
    --compress=9 \
    --verbose \
    > "${GLOBAL_BACKUP_FILE}" 2>> "$LOG_FILE"

GLOBAL_SIZE=$(du -sh "${GLOBAL_BACKUP_FILE}" | cut -f1)
echo "[$(date)] ✅ Global DB backup: ${GLOBAL_SIZE} → ${GLOBAL_BACKUP_FILE}" >> "$LOG_FILE"

# ── Verify Backups ──────────────────────────
echo "[$(date)] Verifying backup integrity..." >> "$LOG_FILE"

# Check primary backup
if docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    pg_restore --list "${BACKUP_FILE}" > /dev/null 2>&1; then
    echo "[$(date)] ✅ Primary backup integrity check PASSED" >> "$LOG_FILE"
else
    echo "[$(date)] ❌ Primary backup integrity check FAILED!" >> "$LOG_FILE"
    BACKUP_FAILED=true
fi

# Check global backup
if docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres-global \
    pg_restore --list "${GLOBAL_BACKUP_FILE}" > /dev/null 2>&1; then
    echo "[$(date)] ✅ Global backup integrity check PASSED" >> "$LOG_FILE"
else
    echo "[$(date)] ❌ Global backup integrity check FAILED!" >> "$LOG_FILE"
    BACKUP_FAILED=true
fi

# ── Symlink Latest ──────────────────────────
ln -sf "${BACKUP_FILE}" "${BACKUP_DIR}/latest-shiffa.dump"
ln -sf "${GLOBAL_BACKUP_FILE}" "${BACKUP_DIR}/latest-globaldb.dump"

# ── Cleanup Old Backups ─────────────────────
echo "[$(date)] Cleaning up old backups..." >> "$LOG_FILE"

# Daily: keep 7 days
DAILY_DELETED=$(find "${BACKUP_DIR}/daily" -name "*.dump" -mtime +7 -delete -print | wc -l)

# Weekly: keep 30 days
WEEKLY_DELETED=$(find "${BACKUP_DIR}/weekly" -name "*.dump" -mtime +30 -delete -print | wc -l)

# Monthly: keep 365 days
MONTHLY_DELETED=$(find "${BACKUP_DIR}/monthly" -name "*.dump" -mtime +365 -delete -print | wc -l)

echo "[$(date)] Cleaned: ${DAILY_DELETED} daily, ${WEEKLY_DELETED} weekly, ${MONTHLY_DELETED} monthly" >> "$LOG_FILE"

# ── Remote Upload (Optional) ────────────────
# Uncomment ONE of these options:

# Option A: Backblaze B2
# b2 upload-file shiffa-backups "${BACKUP_FILE}" "${BACKUP_TYPE}/${TIMESTAMP}-shiffa.dump"
# b2 upload-file shiffa-backups "${GLOBAL_BACKUP_FILE}" "${BACKUP_TYPE}/${TIMESTAMP}-globaldb.dump"

# Option B: AWS S3
# aws s3 cp "${BACKUP_FILE}" "s3://shiffa-backups/${BACKUP_TYPE}/${TIMESTAMP}-shiffa.dump" --storage-class STANDARD_IA
# aws s3 cp "${GLOBAL_BACKUP_FILE}" "s3://shiffa-backups/${BACKUP_TYPE}/${TIMESTAMP}-globaldb.dump" --storage-class STANDARD_IA

# Option C: rsync to another server
# rsync -avz "${BACKUP_FILE}" deploy@backup-server:/opt/shiffa-backups/

# ── Final Report ────────────────────────────
TOTAL_BACKUPS=$(find "${BACKUP_DIR}" -name "*.dump" | wc -l)
TOTAL_SIZE=$(du -sh "${BACKUP_DIR}" | cut -f1)

echo "[$(date)] ── Backup Complete ──────────────────" >> "$LOG_FILE"
echo "[$(date)] Type: ${BACKUP_TYPE}" >> "$LOG_FILE"
echo "[$(date)] Primary: ${PRIMARY_SIZE}" >> "$LOG_FILE"
echo "[$(date)] Global: ${GLOBAL_SIZE}" >> "$LOG_FILE"
echo "[$(date)] Total backups on disk: ${TOTAL_BACKUPS} (${TOTAL_SIZE})" >> "$LOG_FILE"
echo "" >> "$LOG_FILE"

# ── Alert on Failure ────────────────────────
if [[ "${BACKUP_FAILED:-false}" == "true" ]]; then
    echo "[$(date)] 🚨 BACKUP FAILED — Sending alert..." >> "$LOG_FILE"

    # Uncomment to enable Slack alerts:
    # curl -s -X POST "https://hooks.slack.com/services/YOUR/WEBHOOK/URL" \
    #   -H 'Content-type: application/json' \
    #   -d "{\"text\":\"🚨 Shiffa DB backup FAILED on $(date)! Check ${LOG_FILE}\"}"

    exit 1
fi

exit 0
