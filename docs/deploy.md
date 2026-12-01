# Deploy the test site

Normal laptop development still uses `make dev`: Vite provides hot reload and
proxies requests to Go. Leave `FRONTEND_DIR` unset in your local `.env`.

Deployment uses a built image containing Go, frontend assets, and the migration
CLI. GitHub Actions publishes the image; you explicitly deploy it on the VM.
Publishing does not update the running site. Commands below run in a laptop or
VM terminal, as labeled, not inside the app container.

## What runs on the VM

```text
Browser -- HTTPS --> Caddy -- HTTP --> app -- SQL --> chalkline-db
```

`compose.deploy.yaml` manages the app and Caddy. Caddy handles HTTPS and
WebSockets; only Caddy publishes ports 80 and 443. Certificates persist in Docker
volumes, and both services restart unless explicitly stopped.

Postgres is an existing, separately managed container named `chalkline-db`, on
network `chalkline`, with persistent volume `chalkline-db`. It is already
configured and migrated. The deployment script preserves that container and
volume. A short-lived `migrate` service applies migrations from the app image
before the app is replaced.

The test server is `chalkline-test.canadacentral.cloudapp.azure.com`, Ubuntu on
Arm64. Images are built on GitHub's Arm64 runner, not on this small VM.

## One-time setup

### Laptop: make the deployment branch available

Commit the deployment files and push your branch before continuing:

```sh
git push -u origin feature/containerize-app
```

### VM: obtain the deployment files

Connect from your laptop:

```sh
ssh evan@chalkline-test.canadacentral.cloudapp.azure.com
```

Then run in the VM's terminal:

```sh
git clone --branch feature/containerize-app https://github.com/ubclaunchpad/chalkline.git ~/chalkline
cd ~/chalkline
```

Git supplies Compose, Caddy configuration, and scripts. The application image
comes from GHCR; the VM does not compile the source.

The existing `/opt/chalkline/staging.env` supplies `DATABASE_URL`, using host
`chalkline-db`, port `5432`, database `chalkline`, and `sslmode=disable`. It remains
root-only (`0600`). Do not replace it with your laptop's `.env` or commit it.
`/opt/chalkline/.env` belongs to the existing Postgres setup and is also preserved.

The following non-secret settings have been prepared in
`/opt/chalkline/deploy.env` on the current VM:

```dotenv
SITE_ADDRESS=chalkline-test.canadacentral.cloudapp.azure.com
DATABASE_NETWORK=chalkline
```

On a new host, copy `deploy/deploy.env.example` there and adjust it. Docker and
Compose must be installed, Docker must start on boot, the database network must
exist, DNS must point at the VM, and inbound TCP ports 80/443 must be open. UDP
443 enables HTTP/3.

### GitHub: choose package visibility after the first publish

New GHCR packages default to private. For anonymous downloads, open the
repository's **Packages → chalkline → Package settings** and make the package
public. A package administrator may need to do this.

If it stays private, log in once **on the VM** using your GitHub username and a
personal access token (classic) with `read:packages`. Paste the token at the
password prompt; never put it in a command or repository file:

```sh
sudo docker login ghcr.io -u YOUR_GITHUB_USERNAME
```

Use `sudo` because deployment runs Docker as root. Enable organization SSO for
the token if required. Publishing uses `GITHUB_TOKEN`, with no personal token or
SSH key in GitHub Actions.

## Automatic deploys from dev

Every merge into `dev` deploys itself. **Actions → Publish test image** runs CI,
publishes the image, then its `deploy` job connects to the VM and runs the same
`scripts/deploy.sh` described below. The job fails, and GitHub emails whoever
merged, if the deploy script or the public `/healthz` check fails. Deploys run
one at a time; a newer merge waits for the current one.

How the pieces fit:

- GitHub environment **dev** (only the `dev` branch may use it) holds the secret
  `DEPLOY_SSH_KEY` and the variables `DEPLOY_HOST` and `DEPLOY_KNOWN_HOSTS`.
- On the VM, the `deploy` user's key is restricted to one command,
  `sudo -n /opt/chalkline/bin/auto-deploy`. It cannot open a shell and has no Docker group or
  other sudo rights.
- `/opt/chalkline/bin/auto-deploy` is a root-owned copy of
  `scripts/auto-deploy.sh`. It reads `COMMIT IMAGE@DIGEST` from the job, refuses
  any commit that is not on `dev` or any image outside
  `ghcr.io/ubclaunchpad/chalkline`, checks out that commit in
  `/opt/chalkline/app` (a checkout only automation uses), and runs
  `scripts/deploy.sh`.

If `scripts/auto-deploy.sh` changes, reinstall it on the VM:

```sh
sudo install -o root -g root -m 755 scripts/auto-deploy.sh /opt/chalkline/bin/auto-deploy
```

To rotate the deploy key, generate a new pair, replace the `DEPLOY_SSH_KEY`
secret, and replace `/home/deploy/.ssh/authorized_keys` with the new public key
behind the same `restrict,command="sudo -n /opt/chalkline/bin/auto-deploy"`
prefix. To pause automatic deploys, disable the workflow in Actions or remove
the secret. The manual steps below still work for `test-*` tags.

## Publish a version — on your laptop

Start from a committed, clean checkout. Choose a new tag each time:

```sh
git status --short
release="test-$(date -u +%Y%m%d-%H%M%S)"
git tag "$release"
git push origin "$release"
printf 'Release tag: %s\n' "$release"
```

Pushing a `test-*` tag runs **Actions → Publish test image**. Ordinary branch
pushes and PRs do not publish. This works before the workflow reaches the default
branch. Once it is on the default branch, **Run workflow** is another option;
select the desired source branch there.

The workflow runs CI on that same commit before publishing an Arm64 image named
`ghcr.io/ubclaunchpad/chalkline:sha-<full-commit-sha>`. Wait for it to finish. Its
summary gives the source commit and a complete deployment command containing the
immutable image digest. Copy that command. Fix failed checks before publishing a
new test tag.

## Deploy the version — on the VM

Fetch the deployment files for the **same release tag** you pushed:

```sh
cd ~/chalkline
git fetch origin --tags
git switch --detach YOUR_TEST_TAG
```

Replace `YOUR_TEST_TAG` with the actual tag. Paste the exact deployment command
from the workflow summary; it has this form:

```sh
sudo ./scripts/deploy.sh ghcr.io/ubclaunchpad/chalkline@sha256:FULL_DIGEST
```

`FULL_DIGEST` is a placeholder; use GitHub's complete command.

The script:

1. Validates configuration and pulls the pinned app and Caddy images.
2. Checks that the image's source commit matches the clean VM checkout and
   validates the Caddy configuration.
3. Backs up staging Postgres under `/opt/chalkline/releases/backups/`.
4. Runs migrations from the image. Backup or migration failure stops deployment
   before replacing the app.
5. Starts or updates app and Caddy, checks app health through their Docker
   network, and reloads Caddy configuration. Postgres stays running. Reloading
   Caddy can close existing WebSocket connections, which clients reconnect.
6. Records the successful image in `/opt/chalkline/releases/current.env`, keeping
   the previous successful image in `previous.env`.

App replacement briefly interrupts connections. Review migrations before
releasing: changes incompatible with the running app need a maintenance window.
A failed migration run may already have applied earlier files. The script never
runs migration `down` and does not automatically roll back failures.

Verify public HTTPS after the script succeeds. Initial certificate issuance may
take a little time:

```sh
curl --fail https://chalkline-test.canadacentral.cloudapp.azure.com/healthz
```

Open `https://chalkline-test.canadacentral.cloudapp.azure.com/?board=demo` from two
different networks and verify shared editing. You can then close SSH; Docker
keeps the services running.

## Status and rollback — on the VM

After a successful deployment, define this helper in your SSH terminal:

```sh
stack() {
  sudo docker compose \
    --env-file /opt/chalkline/staging.env \
    --env-file /opt/chalkline/deploy.env \
    --env-file /opt/chalkline/releases/current.env \
    -f compose.deploy.yaml "$@"
}
stack ps
stack logs --tail=100 app caddy
```

If the first deployment failed before recording a release, inspect started
containers with `sudo docker logs chalkline-app-1` and
`sudo docker logs chalkline-caddy-1`. Do not share full Compose configuration
output: it includes database credentials.

For rollback, read `/opt/chalkline/releases/previous.env` with `sudo cat` and
identify that image's source commit. Check out that commit's deployment files.
Confirm that the old app supports the current database schema. Use Compose with
`previous.env` instead of `current.env` to pull and recreate **only `app`**, without
running old migrations. Verify health and update the release record afterward.
No database downgrade or restore is automatic.

Backups remain on this VM; an off-VM backup plan and retention are separate work.
Monitor disk usage. Never use `docker compose down -v` to deploy or roll back.

## Local container checks — on your laptop

Use `make dev` for ordinary development. To test packaging on Docker Desktop:

```sh
make docker-build
make db-up
make db-migrate
docker run --rm --name chalkline-app -p 127.0.0.1:8080:8080 \
  -e DATABASE_URL='postgres://chalkline:chalkline@host.docker.internal:5432/chalkline?sslmode=disable' \
  chalkline:local
```

These are the throwaway database defaults from `compose.yaml`; adjust them if
you changed your local settings. On Linux, join the database's Docker network
and use its service name instead of `host.docker.internal`.

`make check-deploy` validates Compose and tests deployment success/failure paths
without contacting the VM. `make check` also runs frontend checks, Go race tests,
and workflow lint. `make docker-build` builds locally and never publishes.

Builder images and Caddy are pinned by digest. Bun matches
`frontend/package.json`; Go follows `server/go.mod`; packaged Goose matches
`GOOSE_VERSION` in the Makefile. Update both Goose pins together. The image runs
as a non-root user, contains CA certificates, and supports a read-only filesystem.

## Acceptance

```gherkin
Scenario: Publish without deploying
  Given a committed source revision tagged test-<version>
  When all checks pass
  Then its Arm64 image is published with its source revision
  And the VM remains unchanged

Scenario: Deploy a checked image
  Given the VM checkout matches the image source revision
  And the staging database backup succeeds
  When migrations complete and the app is replaced
  Then app health succeeds and the image digest is recorded
  And users can edit a shared board over HTTPS and WebSockets

Scenario: Stop before replacing the app
  Given a backup or migration fails
  When the deployment script exits
  Then the app has not been replaced
  And the previous successful release record is preserved
```
