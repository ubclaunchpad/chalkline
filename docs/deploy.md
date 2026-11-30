# Application container

The application image builds React assets with Bun and a static Go binary. Only
Go runs in the final image, as an unprivileged user; it serves the frontend,
`/ws`, `/healthz`, and future `/api` routes on one port. PostgreSQL runs separately.

## Build

From the repository root:

```sh
make docker-build
# Or override the local image tag:
make docker-build IMAGE=chalkline:v0.1.0
```

For the Azure test VM (Ubuntu, Arm64), build locally rather than using
the VM's limited memory:

```sh
docker buildx build --platform linux/arm64 --load -t chalkline:local .
```

The frontend builder uses the Bun version in `frontend/package.json`. The Go
builder uses the 1.25 toolchain series from `server/go.mod` and cross-compiles for
the requested platform. Both builder images are pinned by digest; update those
pins deliberately when updating toolchains. Dependencies use the existing Bun
lockfile and Go sums.
Local environment files, dependency directories, and build output are excluded
from the Docker context. No database credentials are needed during the build.

## Run locally

Start the existing development database and apply migrations first:

```sh
make db-up
make db-migrate
```

On Docker Desktop, the app container reaches the published development database
through `host.docker.internal`. These are the throwaway credentials from
`compose.yaml`; adjust them if you changed your local database settings:

```sh
docker run --rm --name chalkline-app -p 127.0.0.1:8080:8080 \
  -e DATABASE_URL='postgres://chalkline:chalkline@host.docker.internal:5432/chalkline?sslmode=disable' \
  chalkline:local
```

Open `http://localhost:8080/?board=demo` in two windows. Check
`curl --fail http://localhost:8080/healthz` and verify edits appear in both windows.
On Linux, attach the app to the database's Docker network and use its service
name and internal port in `DATABASE_URL` instead of `host.docker.internal`.

| Variable | Behavior |
| --- | --- |
| `DATABASE_URL` | Required at runtime; the database must be reachable and migrated. |
| `PORT` | Defaults to `8080`; match the container port mapping if overridden. |
| `FRONTEND_DIR` | Image defaults to `/app/frontend`. Unset during `make dev` so Vite continues serving the frontend. |
| `PERSIST_FLUSH_INTERVAL` | Existing persistence setting; defaults to `250ms`. |
| `PERSIST_CHECKPOINT_INTERVAL` | Existing persistence setting; defaults to `30s`. |

Missing or unreadable `index.html` in a configured frontend directory fails
startup. Frontend navigation falls back to `index.html`; missing assets and
reserved server paths return errors rather than HTML. The image contains CA
certificates for TLS database connections and receives shutdown signals directly.
Migrations remain an explicit pre-start operation, not an automatic container
startup side effect.

## Test host and remaining deployment work

The test host is
`chalkline-test.canadacentral.cloudapp.azure.com`, an Arm64 VM with Docker and
Compose installed. Staging Postgres runs in container `chalkline-db` on the
`chalkline` network, with runtime settings managed outside
the repository in `/opt/chalkline/.env`. Inspect that setup before integrating the
app; preserve the existing database and its volume.

This change packages the app. Publishing to GHCR, deployment Compose, Caddy HTTPS,
and the VM deployment/rollback runbook remain follow-up work. Staging must use the
staging database. Deployment should pin a published image digest and keep the
previous digest; database migration compatibility must be checked before rollback.

## Acceptance

```gherkin
Scenario: Serve the application from one container
  Given a migrated PostgreSQL database and the built application image
  When the container starts with DATABASE_URL configured
  Then /healthz returns 200
  And /?board=demo serves the built frontend
  And the frontend can connect to /ws on the same origin

Scenario: Preserve server errors and frontend navigation
  Given the built frontend is configured
  When a browser requests a frontend navigation path
  Then the server serves index.html
  But missing assets and unknown API routes return 404

Scenario: Reject an incomplete frontend deployment
  Given FRONTEND_DIR points to a directory without index.html
  When the server starts
  Then startup fails
```

HTTP routing, missing frontend files, and the WebSocket join sequence are covered
by `server/internal/httpapi` tests. Run `make check` as well as the container smoke
checks above before deployment.
