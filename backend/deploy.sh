#!/usr/bin/env bash
# Deploy the Drive API on this server: get the latest code, rebuild, restart, check it is healthy.
#
#   ./deploy.sh            # pull the latest code, then build and restart
#   ./deploy.sh --no-pull  # build and restart the code that is here now
#
# Settings come from backend/.env. Migrations run by themselves when the API starts.
# Files in backend/data and the .env files are never touched.
set -euo pipefail

cd "$(dirname "$0")"

CONTAINER=drive-api
PULL=1
[[ "${1:-}" == "--no-pull" ]] && PULL=0

step() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nDeploy failed: %s\n' "$1" >&2; exit 1; }

# 1. Settings
if [[ ! -f .env ]]; then
  cp .env.example .env
  fail "backend/.env did not exist, so it was created from .env.example. Fill it in (DATABASE_URL at least), then run ./deploy.sh again."
fi
command -v docker >/dev/null || fail "docker is not installed."
docker compose version >/dev/null 2>&1 || fail "docker compose is not available."

# 2. Code
if [[ $PULL == 1 ]]; then
  step "Getting the latest code"
  git fetch origin
  if ! git -c advice.diverging=false pull --ff-only; then
    fail "this copy and GitHub have different histories. See what is only here with
  git log --oneline origin/main..HEAD
If none of it needs keeping, run: git reset --hard origin/main   (.env and data/ are kept)"
  fi
fi
echo "Code: $(git log -1 --format='%h %s' 2>/dev/null || echo 'not a git copy')"

# 3. Build and restart
step "Building and restarting the API"
docker compose up -d --build

# 4. Wait until the health check passes (migrations run first, so give it time)
step "Waiting for the API to be healthy"
for _ in $(seq 1 60); do
  status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER" 2>/dev/null || echo missing)
  case "$status" in
    healthy)
      docker image prune -f >/dev/null 2>&1 || true # old image layers from earlier builds
      step "Done: the API is running on port 4800"
      exit 0
      ;;
    unhealthy | exited | dead | missing) break ;;
  esac
  sleep 2
done

echo "Status: $status. Last log lines:" >&2
docker compose logs --tail 40 api >&2 || true
fail "the API did not become healthy. Fix the problem shown above, then run ./deploy.sh again."
