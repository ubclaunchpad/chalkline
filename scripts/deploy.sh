#!/usr/bin/env bash
# Run on the VM from the checkout matching the published image's source commit.
set -euo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }

if [[ $# != 1 ]]; then
  fail 'Usage: sudo ./scripts/deploy.sh REGISTRY/IMAGE@sha256:DIGEST'
fi
if [[ ! $1 =~ ^[a-zA-Z0-9][a-zA-Z0-9._:/-]*@sha256:[a-f0-9]{64}$ ]]; then
  fail 'Use the exact image@sha256:digest printed by the publishing workflow.'
fi

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
database_env=${DATABASE_ENV_FILE:-/opt/chalkline/staging.env}
deploy_env=${DEPLOY_ENV_FILE:-/opt/chalkline/deploy.env}
state_dir=${DEPLOY_STATE_DIR:-/opt/chalkline/releases}
database_container=${DATABASE_CONTAINER:-chalkline-db}
for file in "$database_env" "$deploy_env"; do
  [[ -r $file ]] || fail "Cannot read $file. Run this script with sudo after the one-time setup."
done
for tool in docker flock git; do
  command -v "$tool" >/dev/null || fail "Missing command: $tool"
done
mkdir -p "$state_dir/backups"
exec 9>"$state_dir/deploy.lock"
flock -n 9 || fail 'Another deployment is running.'

export APP_IMAGE=$1
compose=(docker compose --project-directory "$repo_dir" \
  --env-file "$database_env" --env-file "$deploy_env" \
  -f "$repo_dir/compose.deploy.yaml")
"${compose[@]}" config --quiet

printf 'Pulling %s\n' "$APP_IMAGE"
"${compose[@]}" pull app caddy
image_revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$APP_IMAGE")
checkout_revision=$(git -c "safe.directory=$repo_dir" -C "$repo_dir" rev-parse HEAD)
[[ $image_revision == "$checkout_revision" ]] || fail "Image and checkout differ. Check out source commit $image_revision before deploying."
[[ -z $(git -c "safe.directory=$repo_dir" -C "$repo_dir" status --porcelain --untracked-files=no) ]] || fail 'The VM checkout has modified tracked files. Use a clean checkout.'

"${compose[@]}" run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile

# The staging database is an existing, separately managed container. Preserve it
# and back it up before migrations. The backup never leaves this machine.
backup="$state_dir/backups/$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
printf 'Backing up staging database to %s\n' "$backup"
if ! docker exec "$database_container" sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$backup"; then
  rm -f "$backup"
  fail 'Database backup failed; the running app was not replaced.'
fi

printf 'Applying migrations from the published image\n'
"${compose[@]}" run --rm --no-deps migrate
printf 'Starting app and HTTPS proxy\n'
"${compose[@]}" up -d --no-build app caddy

# Check through Caddy's Docker network. Public TLS issuance can take longer and
# is checked separately with the browser/curl command in the runbook.
healthy=false
for ((attempt=0; attempt<30; attempt++)); do
  if "${compose[@]}" exec -T caddy wget -q -O /dev/null http://app:8080/healthz; then
    healthy=true
    break
  fi
  sleep 2
done
if [[ $healthy != true ]]; then
  fail 'App health check failed. Inspect Compose logs; the previous release record and database backup are preserved. No automatic rollback was attempted.'
fi

# Git can replace configuration files without changing the Compose service
# definition. Reload explicitly so Caddy picks up the checked-out Caddyfile.
"${compose[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile

if [[ -f $state_dir/current.env ]]; then
  cp "$state_dir/current.env" "$state_dir/previous.env"
fi
printf 'APP_IMAGE=%s\n' "$APP_IMAGE" > "$state_dir/current.env.tmp"
mv "$state_dir/current.env.tmp" "$state_dir/current.env"
printf 'App is healthy. Release recorded in %s/current.env\n' "$state_dir"
printf 'Check the public HTTPS URL before calling the deployment complete.\n'
