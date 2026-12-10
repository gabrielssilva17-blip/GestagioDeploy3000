#!/bin/sh
# Backup do MySQL do Docker (Linux/servidor). Agende no cron, ex.: diariamente às 2h:
#   0 2 * * * cd /opt/gestagio && ./scripts/backup-docker.sh >> backups/backup.log 2>&1
# Mantém os últimos $RETER_DIAS dias (padrão 14). Não altera o banco.
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
ARQ="backups/gestagio_$(date +%Y%m%d_%H%M%S).sql.gz"
docker exec gestagio-mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --events --set-gtid-purged=OFF --databases "$MYSQL_DATABASE"' | gzip > "$ARQ"
[ -s "$ARQ" ] || { echo "backup vazio: $ARQ"; rm -f "$ARQ"; exit 1; }
find backups -name 'gestagio_*.sql.gz' -mtime +"${RETER_DIAS:-14}" -delete
echo "$(date -Is) backup ok: $ARQ"
