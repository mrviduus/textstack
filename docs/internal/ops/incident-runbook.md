# Incident Runbook

First-response steps for common production incidents. All commands run on the
prod server (`ssh asus` → `~/projects/onlinelib/textstack`).

## Diagnosis cheatsheet

```bash
docker compose ps                       # which containers are up/healthy
docker compose logs --tail=100 <svc>    # recent logs
docker compose logs -f <svc>            # tail live
docker stats --no-stream                # CPU/mem per container
df -h / /mnt/data                       # disk space — prod docker data-root is /mnt/data
```

Health endpoints:
- `curl -sS https://textstack.app/api/health` → `healthy` (liveness)
- `curl -sS https://textstack.app/api/health/ready | jq` → per-component
  status: `db`, `schema`, `storage`, `library` (critical, `503` if not ok),
  `collation` and `v2`.
- `docker compose ps` → all services show `(healthy)`
- GitHub Actions → **Health Check** workflow for external view

---

## 1. Public site returns 5xx / down

**Symptom**: UptimeRobot pages on `textstack.app/`. Users report blank page.

1. `curl -I https://textstack.app/` — Cloudflare edge reachable?
2. If 5xx from Cloudflare → check **cloudflared** service on host:
   `systemctl --user status cloudflared` (or wherever it's run).
3. If tunnel OK → check nginx: `sudo systemctl status nginx` + `sudo tail -50 /var/log/nginx/error.log`.
4. If nginx fine → `docker compose ps` and look for unhealthy containers.

**Escalation**: if Cloudflare Tunnel is down → check tunnel logs, restart
`cloudflared`; meanwhile public site is unreachable (no DNS bypass available).

---

## 2. `/api/health` returns 503

**Symptom**: UptimeRobot keyword monitor fails (`healthy` not in body) or
`/api/health` returns 503.

```bash
docker compose ps db api
docker compose logs --tail=100 api db
docker compose exec db pg_isready -U textstack_prod -d textstack_v2
```

Likely causes:
- DB container unhealthy → see §3.
- API container crash-looping → `docker compose logs api` for stack trace.
  Restart: `docker compose restart api`.
- Migrations pending/failed → `docker compose logs migrator` (should exit 0).

---

## 3. Postgres down / unhealthy

**Symptom**: `db` container not running, or `(unhealthy)`, or API logs show
`Npgsql.NpgsqlException`.

```bash
docker compose ps db
docker compose logs --tail=200 db
docker compose exec db pg_isready -U textstack_prod -d textstack_v2   # or fails
df -h ./data/postgres-prod                          # disk full?
```

First-response:
1. **Disk full** → most common cause. Free space (`docker system prune`,
   rotate old backups in `~/backups/textstack/`, move logs).
2. **Corruption** → `pg_isready` succeeds but queries fail. Check
   `docker compose logs db | tail -50` for `PANIC` / `FATAL`.
3. **Restart DB**: `docker compose restart db`. Wait 30s, verify healthcheck.
4. **Restore from backup** (last resort, data loss):
   `make restore FILE=~/backups/textstack/textstack_v2-db_<latest>.sql.gz` (into an absent V2 database).
   See [backup.md](backup.md).

---

## 4. Worker unhealthy

**Symptom**: the worker container shows `(unhealthy)`. The worker runs the retention cleanup and
the file sweeps of the library. It parses no books (ADR-033).

```bash
docker compose ps worker
docker compose logs --tail=200 worker
docker compose exec worker ls -la /tmp/worker-alive
```

Worker health is a heartbeat file (`/tmp/worker-alive` inside container,
touched every 30s by `HeartbeatWorker`). 2min-old file = unhealthy.

First-response:
1. **OOM** → check `dmesg | tail` or `docker events --since=1h | grep OOM`.
   Worker limit is 2G (`docker-compose.yml`).
2. **Hang** → logs stop. Restart: `docker compose restart worker`.

---

## 5. Admin panel login loop / 401

**Symptom**: Correct password but redirects to login.

```bash
docker compose logs api --tail=100 | grep -i "admin\|jwt"
```

Likely causes:
- **JWT secret changed** → refresh tokens invalid. Users re-login.
- **Refresh token GC removed active token** → unlikely; GC only deletes
  `ExpiresAt < now`.
- **Clock skew** between client/server > 15min (access token TTL).

Hard-reset: admin user runs `/admin/auth/logout` then logs in fresh.

---

## 6. Disk filling up fast

```bash
df -h /
du -sh ./data/* ~/backups/textstack/* 2>/dev/null | sort -h | tail
docker system df            # prod docker data-root is /mnt/data, not /var/lib/docker
```

Common culprits:
- `./data/library/` — the uploaded book files. Large.
- `./data/storage/` — avatars and the covers of uploaded books.
- `./data/tts-cache/` — 1GB cap but check `du -sh`. Also `explain-cache/`, `translate-cache/`.
- Docker data-root (`/mnt/data` on prod) — `docker system prune -a --volumes` (careful: nukes
  stopped containers + unused volumes). Orphaned pgdata volumes from `backup-verify` once
  leaked 156G here.
- `~/backups/textstack/` — `backup.yml` and the deploy keep the 2 newest of each type; rotate others manually.

---

## Escalation contacts

- Admin email (from `.env`): `${ADMIN_ALERT_EMAIL}`
- GitHub repo: <https://github.com/mrviduus/textstack>

## See also

- [Backup & Restore](backup.md) — DR procedure, restore drill
- [Uptime Monitoring](uptime-monitoring.md) — external probes
- [Deployment](deployment.md) — full prod architecture
