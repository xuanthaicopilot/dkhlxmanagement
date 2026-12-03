# Triển khai staging và vận hành

## Điều kiện

- Máy chủ Linux đã thiết lập an toàn, Docker Engine/Compose plugin hoạt động; xác minh `uname -m`, `free -h`, `df -h`, `docker version`, `docker compose version`, cổng 5085 còn trống. Các image .NET phải tải/build được trên kiến trúc thực tế. Không sử dụng emulation mặc định.
- Có phương án backup ngoài máy chủ đã mã hóa, giới hạn quyền truy cập SSH; không mở DB/public port 5085. Không sửa DNS/site chính/index/noindex WordPress. Chưa xác minh VPS Singapore; đánh giá yêu cầu bảo vệ dữ liệu cá nhân và lưu trữ/chuyển dữ liệu xuyên biên giới trước dữ liệu thật.
- Nếu có proxy/hosting khác trên máy, kiểm tra xung đột và giữ nguyên cấu hình đang chạy.

## Staging từng bước

```bash
# From extracted project root
cp .env.example .env
chmod 600 .env
# Edit .env: set unique strong bootstrap password; use single quotes for literal $/#.
docker compose --env-file .env -f deploy/compose.yml config --quiet
docker compose --env-file .env -f deploy/compose.yml build
docker compose --env-file .env -f deploy/compose.yml up -d
docker compose --env-file .env -f deploy/compose.yml ps
curl -fsS http://127.0.0.1:5085/health
```

Do not print resolved compose config containing secrets. Cookie Secure is enforced in Production; HTTP loopback only health works directly, use real HTTPS for browser login. Review `deploy/nginx/manager.conf.example`; install cert for proposed subdomain, configure existing Nginx reverse proxy without replacing other sites. Verify `nginx -t` before reload. Cloudflare DNS optionally proxy with Full (strict) TLS. For private internal staging, restrict access via VPN/allowlist or Cloudflare Access; for partner/student portal, implement a suitable identity access policy. Use server-to-server service auth for any intake exception. Never publish intake token in JS.

Set `TRUSTED_PROXY_IP` to exact reverse proxy IP observed by app (Docker bridge gateway for host Nginx as appropriate); confirm by network inspection, don't broadly trust all proxy headers. After admin is verified, blank `BOOTSTRAP_PASSWORD` in `.env`, recreate container; do not remove DB. Use `docker compose ... logs --tail=100 manager` to inspect failures without disclosing secrets. Default sample cap: 1 CPU, 1 GB RAM; tune after measuring. No claim that this cap has passed load testing. Use single app replica for SQLite.

## Backup and restore

Run `bash deploy/backup.sh`. This uses SQLite BackupDatabase then integrity and schema check, writes to backup volume. The volume is **not an off-host backup and not encrypted by the script**. Copy verified snapshot to encrypted offsite storage using approved process. Protect database, keys, `.env` separately; don't commit or expose them. Establish retention and test restore regularly. Example offline restore (stop app first, don't delete volumes):

```bash
docker compose --env-file .env -f deploy/compose.yml stop manager
docker compose --env-file .env -f deploy/compose.yml run --rm --no-deps manager restore /backups/dkhlx-YYYYMMDDTHHMMSSZ.db --confirm-offline
docker compose --env-file .env -f deploy/compose.yml up -d
curl -fsS http://127.0.0.1:5085/health
```

Restore refuses existing WAL/SHM sidecars; investigate safely if present, do not blindly delete them. Copies previous main DB to pre-restore file. Test with synthetic database first; confirm row counts, login, financial totals. After restore, previously disabled accounts may revert; review access, rotate sessions/credentials as necessary. Data protection keys persist in data volume; implement at-rest encryption using approved host storage controls. Backup tool does not backup key ring or config automatically.

## Rollback and updates

Tag version, keep source and verified image digest; backup before release. Build new image under staging and test first. Stop if DB schema mismatch. This initial V2.0 creates a fresh database using EnsureCreated, not a migration from earlier production versions. New schema versions require explicit EF migration/rehearsal. Never run `down -v` or delete volume to fix a failed update. For compatible schema, switch back to prior image; for incompatible schema, stop app, restore reviewed backup (data loss after backup possible), then prior image; reconcile new records before return to service.

## Gates before production

Pass real build, smoke API, browser against actual app, user acceptance with fake data, penetration/security review (IDOR, CSRF, rate limits, MFA/edge security), backup/restore drill, ARM64 build and health, legal review of consent, roles, data retention/deletion and cross-border processing, stress test and monitoring. Set authorized responsible person, incident response and access review. Google/WordPress integrations remain optional, disabled by empty settings.
