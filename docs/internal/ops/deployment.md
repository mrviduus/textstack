# Production Deployment

## Architecture Overview

```
Internet
    │
    ▼
Cloudflare (DNS + SSL + DDoS protection)
    │
    ▼
Cloudflare Tunnel (cloudflared daemon)
    │
    ▼
Host nginx (port 80)
    ├── textstack.app     → SPA (dist/) + /reader/ + /api/ → :8080 + /mcp → :8090; catalog URLs 410
    └── textstack.dev     → admin panel :81 (auth-gated)
    │
    ▼
Docker containers (localhost only)
    ├── API           (127.0.0.1:8080)
    ├── Worker        (retention cleanup)
    ├── Admin         (127.0.0.1:81)
    ├── Migrator      (runs once, then exits)
    ├── PostgreSQL    (pgvector/pgvector:pg16 image, internal only)
    ├── MCP server    (127.0.0.1:8090, `--profile mcp`)
    └── Aspire Dashboard (127.0.0.1:18888, `--profile observability` opt-in)
```

## Prerequisites

- Ubuntu 22.04+ server
- Docker & Docker Compose
- Node.js at the version in `.nvmrc`, with corepack (pnpm). Only the fallback web build uses it.
- Domain(s) registered with DNS provider
- Cloudflare account (free tier)

## Security Model

| Component | Exposure | Protection |
|-----------|----------|------------|
| Web frontend | Public | Cloudflare WAF, rate limiting |
| API | Public via /api/ path | Rate limiting, JWT auth |
| Admin panel | Public at textstack.dev via the tunnel; container bound to 127.0.0.1:81 | Admin JWT auth, not indexed |
| PostgreSQL | Docker internal | No external ports |
| Aspire Dashboard | localhost only | Not exposed |
| SSH | Port 22 | UFW firewall, key auth |

## Initial Setup

### 1. System Preparation

```bash
sudo apt-get update
sudo apt-get install -y nginx ufw docker.io docker-compose-plugin

# Add user to docker group
sudo usermod -aG docker $USER
newgrp docker
```

### 2. Firewall Configuration

```bash
sudo ufw allow 22/tcp comment 'SSH'
sudo ufw allow 80/tcp comment 'HTTP (Cloudflare tunnel)'
sudo ufw --force enable
sudo ufw status
```

**Note:** Port 443 not needed - Cloudflare handles SSL termination.

### 3. Cloudflare Setup

1. Add domain(s) to Cloudflare
2. Update nameservers at registrar
3. Create Cloudflare Tunnel:
   - Zero Trust → Networks → Tunnels → Create
   - Install cloudflared: `sudo cloudflared service install <TOKEN>`
   - Add routes: `domain.com` → `http://localhost:80`

### 4. Nginx Configuration

```bash
# Remove default site
sudo rm -f /etc/nginx/sites-enabled/default

# Install config (auto-replaces paths)
make nginx-setup

# Or manually:
sudo cp infra/nginx/textstack.conf /etc/nginx/sites-available/textstack
sudo ln -sf /etc/nginx/sites-available/textstack /etc/nginx/sites-enabled/textstack

# Set permissions
chmod 755 /home/$USER
chmod -R 755 /home/$USER/projects/onlinelib/textstack/apps/web/dist

# Test and restart
sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx
```

### 5. Environment Configuration

Create `.env` from example (never commit secrets to git):

```bash
cp .env.example .env

# Generate secure values
openssl rand -base64 24  # for POSTGRES_PASSWORD
openssl rand -base64 32  # for JWT_SECRET

# Edit .env with generated values
nano .env
```

Example `.env`:
```env
POSTGRES_USER=textstack_prod
POSTGRES_PASSWORD=<generated>
POSTGRES_DB=postgres
TEXTSTACK_DB=textstack_v2

ASPNETCORE_ENVIRONMENT=Production

JWT_SECRET=<generated_32+_chars>
JWT_ISSUER=textstack.app
JWT_AUDIENCE=textstack.app

GOOGLE_CLIENT_ID=<your-google-client-id>
```

See `.env.example` for the full list. The migrator creates `TEXTSTACK_DB`.

### 6. Start Services

Merge to `main`, or run `gh workflow run deploy.yml`. The deploy workflow pulls the images and
the web bundle, starts the containers and syncs nginx (see "Deployment").

## Verification Checklist

```bash
# Services running
docker ps
make status
sudo systemctl status nginx
sudo systemctl status cloudflared

# Health checks
curl http://localhost:8080/health
curl http://localhost:80

# From phone (mobile data, not WiFi)
# https://textstack.app
# https://textstack.dev
```

## Operations

### Daily Commands

```bash
make up           # Start all services
make down         # Stop all services
make restart      # Restart all services
make logs         # View logs (tail -f)
make status       # Show service status
```

### Deployment

**Normal path: merge to `main`.** `.github/workflows/deploy.yml` does these steps:

1. The `ci` job runs CI on the merged tree. The `images` job (`images.yml`) builds, secret-scans and
   pushes the images and the web bundle to GHCR.
2. The `deploy` job runs on a self-hosted runner on the server. It checks out the commit.
3. It makes a pre-deploy dump of `textstack_v2`. A failed dump stops the deploy.
4. It pulls the web bundle by digest, scans it, and swaps it into `apps/web/dist/`
   (`infra/scripts/swap-web-dist.sh`).
5. It pulls the images by digest and runs `docker compose --profile mcp up -d`. The migrator runs
   first.
6. It syncs the nginx config from `infra/nginx/textstack.conf`.
7. It checks the API, the frontend, the MCP server and the CSP. Then it removes old images.

If a pull fails, the server builds the web bundle and the images itself (the fallback steps).
Never deploy by hand over SSH.

Re-deploy or roll back without a merge: run the same workflow by hand.
```bash
gh workflow run deploy.yml                                  # redeploy main
gh workflow run deploy.yml -f rollback_commit=<sha>         # roll back
```
The `rollback_commit` must be a commit on `main` (the `guard` job checks it).
The web build's public values are in `apps/web/production.env`.

### Database Access

```bash
# Connect to the app's database (reads the user from .env)
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" textstack_v2'
```

## Backup & Restore

### Backup

```bash
make backup           # Creates timestamped backup in ~/backups/textstack/
make backup-list      # List existing backups
```

### Restore

```bash
make restore FILE=~/backups/textstack/textstack_v2-db_2026-11-18_120000.sql.gz   # V2, into an absent database
```

### Automated Backups

GitHub Actions runs daily backup at 3 AM UTC (see `.github/workflows/backup.yml`).

## Monitoring

### Aspire Dashboard

The dashboard is opt-in: `docker compose --profile observability up -d aspire-dashboard`.
UI: `http://localhost:18888`. The app sends traces only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
Production does not set it, so the dashboard shows nothing there.
Errors go to Sentry (see the `operations` skill, "Telemetry").

### Health Endpoints

| Endpoint | Expected |
|----------|----------|
| `http://localhost:8080/health` | 200 OK |
| `https://textstack.app/api/health` | 200 OK |

### Logs

```bash
# All services
make logs

# Specific service
docker logs textstack_api_prod -f
docker logs textstack_worker_prod -f
docker logs textstack_admin_prod -f
docker logs textstack_mcp_prod -f

# Nginx
sudo tail -f /var/log/nginx/error.log

# Cloudflared
sudo journalctl -u cloudflared -f
```

### Resource Usage

```bash
docker stats --no-stream
df -h
free -h
```

## Troubleshooting

| Issue | Check | Fix |
|-------|-------|-----|
| Site not loading | `sudo systemctl status cloudflared` | Restart cloudflared |
| 502 Bad Gateway | `docker ps` | Restart API container |
| API errors | `docker logs textstack_api_prod` | Check logs for details |
| DNS not resolving | `dig textstack.app` | Wait for propagation / check Cloudflare |
| Permission denied | nginx logs | `chmod 755` on directories; `make fix-permissions` for `data/` |

## Security Checklist

- [ ] `.env` not in git (check: `git status`)
- [ ] Strong passwords (24+ chars, generated)
- [ ] JWT secret 32+ chars
- [ ] UFW enabled with minimal ports
- [ ] SSH key authentication (disable password)
- [ ] Regular backups configured
- [ ] Cloudflare SSL mode: Full (strict)

## Rollback Procedure

Run the **Deploy** workflow by hand with `rollback_commit=<sha>`:
`gh workflow run deploy.yml -f rollback_commit=<sha>`.

A rollback does not revert the schema. If the bad commit changed the schema, run
`make migrate-down V=<n>` first (schema first, then the code). If data is lost, restore a dump:
`make migrate-drop CONFIRM=textstack_v2`, then `make restore FILE=<dump>`.

## File Locations

| Item | Path |
|------|------|
| Project root | `/home/vasyl/projects/onlinelib/textstack` |
| Docker Compose | `docker-compose.yml` |
| Environment file | `.env` (not in git) |
| Nginx config | `/etc/nginx/sites-available/textstack` |
| Nginx config source | `infra/nginx/textstack.conf` |
| Frontend dist | `apps/web/dist/` |
| Reader frame | `apps/web/dist/reader/` |
| Storage data (avatars, covers) | `data/storage/` |
| Book files | `data/library/` |
| Database data | `data/postgres-prod/` |
| Backups | `~/backups/textstack/` (`make backup`); nightly job: see `.github/workflows/backup.yml` |

## See Also

- [Environment Variables](../../reference/environment-variables.md)
- [CI/CD Pipeline](../../../.github/workflows/)
- [Delivery pipeline](../../architecture/delivery.md)
- [Backup](backup.md)
