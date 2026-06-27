#!/bin/bash
# ============================================
# Shiffa — PostgreSQL Restore Script
# /opt/shiffa/restore.sh
#
# Usage:
#   ./restore.sh latest                    # Restore latest backup
#   ./restore.sh 2026-06-26_020000         # Restore specific backup
#   ./restore.sh latest --target=test_db   # Restore to a test database
# ============================================

set -euo pipefail

BACKUP_DIR="/opt/shiffa/backups"
COMPOSE_DIR="/opt/shiffa"

# Source env vars
set -a
source "${COMPOSE_DIR}/.env.production"
set +a

# ── Parse Arguments ─────────────────────────
BACKUP_NAME="${1:-latest}"
TARGET_DB="${POSTGRES_DB}"

for arg in "$@"; do
    case $arg in
        --target=*)
            TARGET_DB="${arg#*=}"
            ;;
    esac
done

# ── Find Backup File ────────────────────────
if [[ "$BACKUP_NAME" == "latest" ]]; then
    BACKUP_FILE="${BACKUP_DIR}/latest-shiffa.dump"
    if [[ ! -f "$BACKUP_FILE" ]]; then
        echo "❌ No latest backup found at ${BACKUP_FILE}"
        exit 1
    fi
    BACKUP_FILE=$(readlink -f "$BACKUP_FILE")
else
    BACKUP_FILE=$(find "${BACKUP_DIR}" -name "*${BACKUP_NAME}*-shiffa.dump" -print -quit)
    if [[ -z "$BACKUP_FILE" ]]; then
        echo "❌ No backup found matching: ${BACKUP_NAME}"
        echo "Available backups:"
        find "${BACKUP_DIR}" -name "*-shiffa.dump" -printf "  %f (%s bytes, %Tc)\n" | sort -r | head -10
        exit 1
    fi
fi

BACKUP_SIZE=$(du -sh "${BACKUP_FILE}" | cut -f1)
echo "╔══════════════════════════════════════════════╗"
echo "║         Shiffa Database Restore              ║"
echo "╠══════════════════════════════════════════════╣"
echo "║ Backup file: $(basename ${BACKUP_FILE})"
echo "║ Backup size: ${BACKUP_SIZE}"
echo "║ Target DB:   ${TARGET_DB}"
echo "╚══════════════════════════════════════════════╝"
echo ""

# ── Safety Confirmation ─────────────────────
if [[ "$TARGET_DB" == "$POSTGRES_DB" ]]; then
    echo "⚠️  WARNING: You are about to OVERWRITE the production database!"
    echo "   This action is IRREVERSIBLE."
    echo ""
    read -p "Type 'RESTORE' to confirm: " CONFIRM
    if [[ "$CONFIRM" != "RESTORE" ]]; then
        echo "❌ Restore cancelled."
        exit 1
    fi
fi

# ── Stop Backend ────────────────────────────
echo ""
echo "⏸️  Stopping backend to prevent writes during restore..."
docker compose -f "${COMPOSE_DIR}/docker-compose.yml" stop backend

# ── Create or Reset Database ────────────────
echo "🗑️  Dropping database '${TARGET_DB}' (if exists)..."
docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    psql -U "${POSTGRES_USER}" -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${TARGET_DB}' AND pid <> pg_backend_pid();" postgres 2>/dev/null || true

docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    psql -U "${POSTGRES_USER}" -c "DROP DATABASE IF EXISTS \"${TARGET_DB}\";" postgres

echo "📦 Creating database '${TARGET_DB}'..."
docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    psql -U "${POSTGRES_USER}" -c "CREATE DATABASE \"${TARGET_DB}\";" postgres

# Enable PostGIS extension
docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    psql -U "${POSTGRES_USER}" -d "${TARGET_DB}" -c "CREATE EXTENSION IF NOT EXISTS postgis;"

# ── Restore ─────────────────────────────────
echo "🔄 Restoring from backup..."
echo "   This may take several minutes for large databases..."

docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    pg_restore \
    -U "${POSTGRES_USER}" \
    -d "${TARGET_DB}" \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --verbose \
    < "${BACKUP_FILE}"

RESTORE_STATUS=$?

# ── Verify ──────────────────────────────────
echo ""
echo "🔍 Verifying restore..."

TABLE_COUNT=$(docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
    psql -U "${POSTGRES_USER}" -d "${TARGET_DB}" -t -c \
    "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")

echo "   Tables restored: ${TABLE_COUNT}"

# Count records in key tables
echo "   Key table row counts:"
for table in patient clinic appointment doctor branch; do
    COUNT=$(docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T postgres \
        psql -U "${POSTGRES_USER}" -d "${TARGET_DB}" -t -c \
        "SELECT count(*) FROM \"${table}\" 2>/dev/null;" 2>/dev/null || echo "N/A")
    echo "     - ${table}: ${COUNT}"
done

# ── Restart Backend ─────────────────────────
if [[ "$TARGET_DB" == "$POSTGRES_DB" ]]; then
    echo ""
    echo "▶️  Restarting backend..."
    docker compose -f "${COMPOSE_DIR}/docker-compose.yml" start backend

    # Wait for health check
    echo "⏳ Waiting for backend health check..."
    for i in $(seq 1 20); do
        if docker compose -f "${COMPOSE_DIR}/docker-compose.yml" exec -T backend \
            wget --spider -q http://localhost:3000/health/liveness 2>/dev/null; then
            echo "✅ Backend is healthy!"
            break
        fi
        sleep 3
    done
fi

echo ""
if [[ $RESTORE_STATUS -eq 0 ]]; then
    echo "╔══════════════════════════════════════════════╗"
    echo "║  ✅ RESTORE COMPLETED SUCCESSFULLY           ║"
    echo "╚══════════════════════════════════════════════╝"
else
    echo "╔══════════════════════════════════════════════╗"
    echo "║  ⚠️  RESTORE COMPLETED WITH WARNINGS         ║"
    echo "║  (Some warnings are normal for pg_restore)   ║"
    echo "╚══════════════════════════════════════════════╝"
fi
