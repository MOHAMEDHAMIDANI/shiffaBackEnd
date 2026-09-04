#!/bin/bash
# -----------------------------------------------------------------------------
# SeaweedFS Rclone Backup Script
# Synchronizes the SeaweedFS S3 gateway to an external Backblaze B2/S3 bucket.
# -----------------------------------------------------------------------------

# Exit on error
set -e

# Setup variables
TIMESTAMP=$(date +"%Y-%m-%d-%H%M")
BACKUP_LOG="/opt/shiffa/backups/seaweed-backup.log"

# Rclone remotes (configure these via `rclone config`)
SOURCE="shiffa-local-s3:"
DESTINATION="shiffa-b2:shiffa-production-storage"

echo "[${TIMESTAMP}] 🚀 Starting SeaweedFS backup..." >> "${BACKUP_LOG}"

# 1. Sync buckets
# Note: rclone sync will make DESTINATION exactly match SOURCE.
# It deletes files from DESTINATION if they were deleted from SOURCE.
# If you want to keep deleted files in B2, use `rclone copy` instead.
rclone sync "${SOURCE}" "${DESTINATION}" \
  --fast-list \
  --transfers 16 \
  --checkers 16 \
  --log-level INFO \
  --log-file="${BACKUP_LOG}"

# 2. Check for success
if [ $? -eq 0 ]; then
  echo "[$(date +"%Y-%m-%d-%H%M")] ✅ SeaweedFS backup succeeded!" >> "${BACKUP_LOG}"
else
  echo "[$(date +"%Y-%m-%d-%H%M")] ❌ SeaweedFS backup FAILED!" >> "${BACKUP_LOG}"
  
  # Optional: send alert via Slack/Email webhook here
  # curl -X POST "https://hooks.slack.com/services/..." -d '{"text":"🚨 SeaweedFS backup FAILED!"}'
  
  exit 1
fi
