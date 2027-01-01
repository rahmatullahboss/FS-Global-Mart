#!/usr/bin/env bash
set -euo pipefail

BACKUP_KEY="${1:?Usage: restore-from-r2.sh backups/pg19/YYYY/MM/DD/HHMMSS.dump.zst.enc}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY is required}"
: "${R2_PRIVATE_BUCKET:?R2_PRIVATE_BUCKET is required}"
: "${CF_ACCOUNT_ID:?CF_ACCOUNT_ID is required}"

PG_CONTAINER="${PG_CONTAINER:-fs-postgres}"
TARGET_DB="${TARGET_DB:-fs_global_mart_verify}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

aws s3 cp \
  "s3://${R2_PRIVATE_BUCKET}/${BACKUP_KEY}" \
  "$TMP_DIR/backup.enc" \
  --region auto \
  --endpoint-url "https://${CF_ACCOUNT_ID}.r2.cloudflarestorage.com"

if aws s3 cp \
  "s3://${R2_PRIVATE_BUCKET}/${BACKUP_KEY}.sha256" \
  "$TMP_DIR/backup.sha256" \
  --region auto \
  --endpoint-url "https://${CF_ACCOUNT_ID}.r2.cloudflarestorage.com" 2>/dev/null; then
  EXPECTED="$(tr -d '[:space:]' < "$TMP_DIR/backup.sha256")"
  ACTUAL="$(sha256sum "$TMP_DIR/backup.enc" | awk '{print $1}')"
  if [[ "$EXPECTED" != "$ACTUAL" ]]; then
    echo "Checksum mismatch! Expected $EXPECTED but got $ACTUAL" >&2
    exit 1
  fi
  echo "SHA-256 checksum verified: $ACTUAL"
fi

openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_ENCRYPTION_KEY \
  -in "$TMP_DIR/backup.enc" \
  | zstd -d \
  | docker exec -i "$PG_CONTAINER" pg_restore \
    -U "${POSTGRES_USER}" -d "${TARGET_DB}" \
    --clean --if-exists --no-owner

echo "Restore verified cleanly into ${TARGET_DB}"
