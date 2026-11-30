#!/bin/sh
# Backup diário: bancos evolution e leadzero (pg_dump) e a sessão do WhatsApp (volume de instâncias).
# Fica em /root/backups no próprio VPS e guarda 14 dias. Roda pelo /etc/cron.d/leadzero-backup.
set -eu
umask 077
DIR=/root/backups
KEEP_DAYS=14
STAMP=$(date +%F_%H%M)
mkdir -p "$DIR"

for db in evolution leadzero; do
  docker exec evolution_postgres pg_dump -U postgres -Fc "$db" > "$DIR/.$db.tmp"
  mv "$DIR/.$db.tmp" "$DIR/$db-$STAMP.dump"
done

# A sessão do WhatsApp fica no banco evolution (tabela Session); o volume quase não tem nada, mas vai junto.
# Usa a imagem do redis que já está no servidor, só pelo tar.
docker run --rm --entrypoint tar \
  -v evolution_evolution_instances:/v:ro -v "$DIR":/b \
  redis:7-alpine czf /b/.instances.tmp -C /v .
mv "$DIR/.instances.tmp" "$DIR/instances-$STAMP.tgz"
chmod 600 "$DIR/instances-$STAMP.tgz"

find "$DIR" -maxdepth 1 -type f \( -name '*.dump' -o -name '*.tgz' \) -mtime +$KEEP_DAYS -delete
echo "$(date '+%F %T') ok: $(ls "$DIR"/*-"$STAMP".* | xargs -n1 basename | tr '\n' ' ')"
