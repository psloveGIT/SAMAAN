#!/usr/bin/env bash
# ==============================================================================
# SAMAAN Safe Interactive Encrypted Backup Restore Script
# Decrypts a SAMAAN `.tar.gz.enc` backup archive, validates SHA-256 integrity
# in an isolated temporary directory BEFORE touching live services, and restores
# both PostgreSQL (`db.dump`) and the `samaan_uploads` volume (`/app/uploads`).
#
# Usage:
#   ./scripts/restore-backup.sh <path/to/backup.tar.gz.enc> [--env-file .env] [--yes]
# ==============================================================================

set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${PROJECT_ROOT}/.env"
AUTO_CONFIRM="false"
BACKUP_FILE=""

usage() {
  cat <<EOF
Usage: $0 <path/to/backup.tar.gz.enc> [--env-file <path>] [--yes]

Options:
  --env-file <path>   Path to .env file containing POSTGRES_* and BACKUP_ENCRYPTION_KEY (default: ./.env)
  --yes               Skip interactive confirmation prompt (for scripted disaster recovery)
  -h, --help          Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      [[ $# -ge 2 ]] || { echo "[restore] ERROR: --env-file requires a path." >&2; exit 1; }
      ENV_FILE="$2"
      shift 2
      ;;
    --yes)
      AUTO_CONFIRM="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "[restore] ERROR: Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -z "${BACKUP_FILE}" ]]; then
        BACKUP_FILE="$1"
      else
        echo "[restore] ERROR: Unexpected extra argument: $1" >&2
        usage >&2
        exit 1
      fi
      shift
      ;;
  esac
done

if [[ -z "${BACKUP_FILE}" ]]; then
  echo "[restore] ERROR: You must provide the path to an encrypted .tar.gz.enc backup archive." >&2
  usage >&2
  exit 1
fi

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "[restore] ERROR: Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

# Safely parse .env without executing arbitrary shell commands
load_env_file() {
  local file="$1"
  local line key val
  while IFS= read -r line || [[ -n "${line}" ]]; do
    line="${line%$'\r'}"
    [[ -z "${line}" || "${line}" =~ ^[[:space:]]*# ]] && continue
    [[ "${line}" == *=* ]] || continue
    key="${line%%=*}"
    val="${line#*=}"
    key="$(printf '%s' "${key}" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
    [[ "${key}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    if [[ "${val}" =~ ^\".*\"$ ]]; then
      val="${val:1:${#val}-2}"
    elif [[ "${val}" =~ ^\'.*\'$ ]]; then
      val="${val:1:${#val}-2}"
    fi
    if [[ -z "${!key+x}" ]]; then
      export "${key}=${val}"
    fi
  done < "${file}"
}

if [[ -f "${ENV_FILE}" ]]; then
  load_env_file "${ENV_FILE}"
else
  echo "[restore] WARNING: Env file not found at ${ENV_FILE}; relying on current shell environment." >&2
fi

if [[ -z "${BACKUP_ENCRYPTION_KEY:-}" ]]; then
  if [[ -t 0 ]]; then
    read -r -s -p "Enter BACKUP_ENCRYPTION_KEY: " BACKUP_ENCRYPTION_KEY
    echo ""
  else
    echo "[restore] ERROR: BACKUP_ENCRYPTION_KEY is not set." >&2
    exit 1
  fi
fi

POSTGRES_DB="${POSTGRES_DB:-samaan}"
POSTGRES_USER="${POSTGRES_USER:-samaan}"
export BACKUP_ENCRYPTION_KEY

for cmd in openssl tar sha256sum docker; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "[restore] ERROR: Required command not found: ${cmd}" >&2
    exit 1
  fi
done

if docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_CMD=(docker-compose)
else
  echo "[restore] ERROR: Neither 'docker compose' nor 'docker-compose' is installed." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/samaan-restore-XXXXXX")"
APP_STOPPED="false"

cleanup() {
  rm -rf "${WORK_DIR}"
  if [[ "${APP_STOPPED}" == "true" ]]; then
    echo "[restore] Restarting app container..."
    (cd "${PROJECT_ROOT}" && "${COMPOSE_CMD[@]}" start app) || true
  fi
}
trap cleanup EXIT INT TERM

echo "[restore] Step 1/5: Decrypting and validating archive in isolated temp directory..."
if ! openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
  -in "${BACKUP_FILE}" \
  -out "${WORK_DIR}/bundle.tar.gz" \
  -pass env:BACKUP_ENCRYPTION_KEY; then
  echo "[restore] ERROR: Decryption failed. Verify BACKUP_ENCRYPTION_KEY and archive integrity." >&2
  exit 1
fi

tar -xzf "${WORK_DIR}/bundle.tar.gz" -C "${WORK_DIR}"

for required in db.dump uploads.tar.gz manifest.txt sha256sums.txt; do
  if [[ ! -f "${WORK_DIR}/${required}" ]]; then
    echo "[restore] ERROR: Archive is missing required file: ${required}" >&2
    exit 1
  fi
done

(
  cd "${WORK_DIR}"
  sha256sum -c sha256sums.txt
)

echo ""
echo "================ BACKUP MANIFEST ================"
cat "${WORK_DIR}/manifest.txt"
echo "================================================="
echo "Target PostgreSQL DB : ${POSTGRES_DB} (user: ${POSTGRES_USER})"
echo "Target Uploads Path  : /app/uploads (samaan_uploads volume)"
echo ""
echo "WARNING: This will OVERWRITE the live PostgreSQL database and /app/uploads volume!"

if [[ "${AUTO_CONFIRM}" != "true" ]]; then
  read -r -p "Type RESTORE to proceed: " CONFIRM_WORD
  if [[ "${CONFIRM_WORD}" != "RESTORE" ]]; then
    echo "[restore] Aborted by user. Live data was NOT modified."
    exit 0
  fi
fi

cd "${PROJECT_ROOT}"

echo "[restore] Step 2/5: Ensuring PostgreSQL is running and stopping app container..."
"${COMPOSE_CMD[@]}" up -d postgres
"${COMPOSE_CMD[@]}" stop app
APP_STOPPED="true"

# Wait for postgres readiness
for i in $(seq 1 30); do
  if "${COMPOSE_CMD[@]}" exec -T postgres pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1; then
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "[restore] ERROR: PostgreSQL did not become ready in time." >&2
    exit 1
  fi
  sleep 1
done

echo "[restore] Step 3/5: Terminating active DB sessions and restoring PostgreSQL..."
"${COMPOSE_CMD[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d postgres \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${POSTGRES_DB}' AND pid <> pg_backend_pid();" >/dev/null

"${COMPOSE_CMD[@]}" exec -T postgres pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --single-transaction \
  -U "${POSTGRES_USER}" \
  -d "${POSTGRES_DB}" < "${WORK_DIR}/db.dump"

echo "[restore] Step 4/5: Restoring /app/uploads persistent volume..."
"${COMPOSE_CMD[@]}" run --rm -T --no-deps --user 0 --entrypoint sh app -c \
  'rm -rf /app/uploads/* /app/uploads/.[!.]* /app/uploads/..?* 2>/dev/null || true; tar -xzf - -C /app/uploads && chown -R 1001:1001 /app/uploads' \
  < "${WORK_DIR}/uploads.tar.gz"

echo "[restore] Step 5/5: Starting SAMAAN app service and verifying /api/health..."
"${COMPOSE_CMD[@]}" start app
APP_STOPPED="false"

for i in $(seq 1 30); do
  if "${COMPOSE_CMD[@]}" exec -T app node -e \
    "const p=process.env.PORT||'3000';fetch('http://127.0.0.1:'+p+'/api/health?deep=1').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1));" \
    >/dev/null 2>&1; then
    echo "[restore] Restore completed and verified healthy!"
    exit 0
  fi
  sleep 2
done

echo "[restore] WARNING: Restore finished, but app health check did not turn green within 60s. Inspect 'docker compose logs app'." >&2
exit 1
