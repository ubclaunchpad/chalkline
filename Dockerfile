# syntax=docker/dockerfile:1

# Keep Bun aligned with frontend/package.json. Build assets on the builder's
# architecture; only the Go binary needs to target the deployment architecture.
FROM --platform=$BUILDPLATFORM oven/bun:1.3.4@sha256:7608db4aeb44f1fe8169cc8ec7055376b3013557b106407ccf092b00e426407d AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/bun.lock ./
COPY frontend/patches ./patches
RUN bun install --frozen-lockfile
COPY frontend/ ./
RUN bun --bun run build

FROM --platform=$BUILDPLATFORM golang:1.25@sha256:699337d620559a59b4a2bb298ad59611e535d2ee755a34cf2d2a98f37578dc80 AS go-toolchain

# Package the same migration CLI version as make db-migrate. Exclude database
# drivers we do not use; migrations run explicitly before the app is replaced.
FROM go-toolchain AS migrations
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go install -trimpath -ldflags="-s -w" \
    -tags='no_clickhouse no_libsql no_mssql no_mysql no_sqlite3 no_vertica no_ydb' \
    github.com/pressly/goose/v3/cmd/goose@v3.27.0 \
    && mkdir /out \
    && find /go/bin -type f -name goose -exec cp {} /out/goose \;

FROM go-toolchain AS backend
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags="-s -w" -o /out/chalkline .

# A static Go binary only needs frontend assets and CA certificates (for TLS
# database connections). Build tools and application source stay in build stages.
FROM scratch
LABEL org.opencontainers.image.source="https://github.com/ubclaunchpad/chalkline"
WORKDIR /app
COPY --from=backend /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=backend /out/chalkline /app/chalkline
COPY --from=migrations /out/goose /app/goose
COPY server/migrations /app/migrations
COPY --from=frontend /src/frontend/dist /app/frontend
ENV PORT=8080 FRONTEND_DIR=/app/frontend
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/chalkline"]
