# The migrator: psql + database/ (ADR-026, ADR-030). No .NET: migrations are plain SQL files that
# database/migrate.sh applies; database/run.sh creates the database first when it is missing.
# Base image pinned by digest (tag kept for humans); Dependabot moves the digest within 16.
# postgres:16-alpine carries psql 16, the server's major version (pgvector/pgvector:pg16). Not alpine +
# postgresqlNN-client: each new Alpine drops the old PostgreSQL packages, so Dependabot's alpine bump broke the
# build (3.25 has no postgresql16-client, #1866).
FROM postgres:16-alpine@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
COPY database/migrate.sh database/run.sh /database/
COPY database/migrations/ /database/migrations/
# Non-root; the image needs no writable path.
USER nobody
# `docker compose run --rm migrator down 3` replaces CMD; a plain `up -d` runs `up`.
ENTRYPOINT ["sh", "/database/run.sh"]
CMD ["up"]
