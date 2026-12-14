#!/usr/bin/env bash
set -euo pipefail

# Daily automated PostgreSQL backup script for cron (02:00 AM)
# Crontab example:
# 0 2 * * * /opt/etecspace/scripts/backup-pg.sh >> /var/log/etec-backup.log 2>&1

BACKUP_DIR="${BACKUP_DIR:-/opt/etecspace/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
FILENAME="etecspace_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

docker exec etec_postgres pg_dump -U "${POSTGRES_USER:-etec}" -d etecspace | gzip > "$BACKUP_DIR/$FILENAME"

find "$BACKUP_DIR" -type f -name "etecspace_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[$(date)] Backup completed: $BACKUP_DIR/$FILENAME"
