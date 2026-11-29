#!/usr/bin/env bash
# ==============================================================================
# SAMAAN Automated Hourly Encrypted Backup Script
# Runs every hour at minute 0 (0 * * * *) inside the `backup` container:
#   1. Dumps PostgreSQL via `pg_dump --format=custom --compress=6`
#   2. Archives /app/uploads via `tar -czf`
#   3. Bundles DB dump + uploads archive + manifest + SHA-256 checksums
#   4. Encrypts with `openssl enc -aes-256-cbc -pbkdf2 -salt` using BACKUP_ENCRYPTION_KEY
#      passed via `-pass env:BACKUP_ENCRYPTION_KEY` (never exposed in process args)
#   5. Saves hourly backup to /backups/hourly/ (host: ./server-backups/hourly/)
#   6. Copies one daily snapshot per day to /backups/daily/ (host: ./server-backups/daily/)
#   7. Prunes hourly backups older than 7 days and daily backups older than 30 days
# ==============================================================================

set -euo pipefail
umask 077

BACKUP_ROOT="${BACKUP_ROOT:-/backups}"
HOURLY_DIR="${BACKUP_ROOT}/hourly"
DAILY_DIR="${BACKUP_ROOT}/daily"
UPLOADS_DIR="${SAMAAN_UPLOADS_DIR:-/app/uploads}"

PGHOST="${PGHOST:-postgres}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-${POSTGRES_USER:-}}"
PGDATABASE="${PGDATABASE:-${POSTGRES_DB:-}}"
PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"

if [[ -z "${PGUSER}" || -z "${PGDATABASE}" || -z "${PGPASSWORD}" ]]; then
  echo "[backup] ERROR: PGUSER, PGDATABASE, and PGPASSWORD must be set." >&2
  exit 1
fi

if [[ -z "${BACKUP_ENCRYPTION_KEY:-}" || "${#BACKUP_ENCRYPTION_KEY}" -lt 16 ]]; then
  echo "[backup] ERROR: BACKUP_ENCRYPTION_KEY must be set (minimum 16 characters)." >&2
  exit 1
fi

export PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD BACKUP_ENCRYPTION_KEY

mkdir -p "${HOURLY_DIR}" "${DAILY_DIR}"

STAMP="$(date +%Y%m%d-%H%M%S)"
DAY_STAMP="$(date +%Y%m%d)"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/samaan-backup-${STAMP}-XXXXXX")"

cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT INT TERM

echo "[backup] Starting hourly encrypted backup at ${STAMP} (host=${PGHOST}, db=${PGDATABASE})..."

# 1. PostgreSQL custom-format compressed dump (fast, transactional snapshot)
pg_dump \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-privileges \
  --file="${WORK_DIR}/db.dump"

# 2. Archive uploaded binary attachments (/app/uploads)
if [[ -d "${UPLOADS_DIR}" ]]; then
  tar -czf "${WORK_DIR}/uploads.tar.gz" -C "${UPLOADS_DIR}" .
else
  mkdir -p "${WORK_DIR}/empty_uploads"
  tar -czf "${WORK_DIR}/uploads.tar.gz" -C "${WORK_DIR}/empty_uploads" .
fi

# 3. Record metadata manifest and integrity checksums
cat > "${WORK_DIR}/manifest.txt" <<EOF
format=samaan-encrypted-backup-v1
timestamp=${STAMP}
day=${DAY_STAMP}
database=${PGDATABASE}
pg_host=${PGHOST}
uploads_dir=${UPLOADS_DIR}
cipher=aes-256-cbc-pbkdf2-iter100000
EOF

(
  cd "${WORK_DIR}"
  sha256sum db.dump uploads.tar.gz manifest.txt > sha256sums.txt
)

# 4. Create combined compressed archive and encrypt atomically via OpenSSL
BUNDLE_PATH="${WORK_DIR}/samaan-bundle-${STAMP}.tar.gz"
tar -czf "${BUNDLE_PATH}" -C "${WORK_DIR}" db.dump uploads.tar.gz manifest.txt sha256sums.txt

TMP_ENC="${HOURLY_DIR}/.samaan-hourly-${STAMP}.tar.gz.enc.tmp"
FINAL_HOURLY="${HOURLY_DIR}/samaan-hourly-${STAMP}.tar.gz.enc"

openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt \
  -in "${BUNDLE_PATH}" \
  -out "${TMP_ENC}" \
  -pass env:BACKUP_ENCRYPTION_KEY

mv -f "${TMP_ENC}" "${FINAL_HOURLY}"
chmod 600 "${FINAL_HOURLY}"

ARCHIVE_SIZE="$(du -h "${FINAL_HOURLY}" | awk '{print $1}')"
echo "[backup] Saved hourly archive: ${FINAL_HOURLY} (${ARCHIVE_SIZE})"

# 5. Promote one snapshot per calendar day to daily backups (30-day retention)
DAILY_TARGET="${DAILY_DIR}/samaan-daily-${DAY_STAMP}.tar.gz.enc"
if [[ ! -f "${DAILY_TARGET}" ]]; then
  cp -p "${FINAL_HOURLY}" "${DAILY_TARGET}.tmp"
  mv -f "${DAILY_TARGET}.tmp" "${DAILY_TARGET}"
  chmod 600 "${DAILY_TARGET}"
  echo "[backup] Promoted daily snapshot: ${DAILY_TARGET}"
fi

# 6. Retention pruning: hourly > 7 days, daily > 30 days
PRUNED_HOURLY="$(find "${HOURLY_DIR}" -maxdepth 1 -type f -name '*.tar.gz.enc' -mtime +7 -print -delete | wc -l | tr -d ' ')"
PRUNED_DAILY="$(find "${DAILY_DIR}" -maxdepth 1 -type f -name '*.tar.gz.enc' -mtime +30 -print -delete | wc -l | tr -d ' ')"

echo "[backup] Completed successfully (pruned hourly=${PRUNED_HOURLY}, daily=${PRUNED_DAILY})."
