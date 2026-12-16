#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/opt/etecspace/backups"
mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/etecspace_${STAMP}.sql.gz"

# Load DB credentials from .env
if [ -f /opt/etecspace/.env ]; then
  # shellcheck disable=SC1091
  source /opt/etecspace/.env
fi

PG_USER="${POSTGRES_USER:-etec}"
PG_DB="${POSTGRES_DB:-etecspace}"

docker exec etec_postgres pg_dump -U "$PG_USER" -d "$PG_DB" --no-owner --no-acl | gzip -9 > "$OUT_FILE"

# Keep last 30 days of backups
find "$BACKUP_DIR" -type f -name "etecspace_*.sql.gz" -mtime +30 -delete

echo "[$(date -Iseconds)] Backup saved: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
