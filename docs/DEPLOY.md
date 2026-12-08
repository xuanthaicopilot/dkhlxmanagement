# Triển khai staging và vận hành

## DKHLX Management V3.0

Schema 8 cần lệnh ngoại tuyến `migrate-v3 <tệp-backup-mới> --confirm-offline`. Luồng vận hành V2 tiếp tục dùng đến schema 7 theo tài liệu bên dưới. Cờ V3 mặc định tắt. Thứ tự sao lưu, kiểm tra, quay lui và điều kiện cần duyệt được ghi riêng cho ứng viên V3. [Runbook SQLite V3](v3/MIGRATION-RUNBOOK.md) · [Cổng phát hành V3](v3/RELEASE-REPORT.md)

## Staging trên VPS Oracle ARM64 qua Coolify Self-Hosted

Áp dụng hai chính sách trong [AGENTS.md](../AGENTS.md) trước mọi thao tác. Phạm vi là `dkhlx-management` trong môi trường Coolify `staging` tại `https://managed.daotaolaixe.ggff.net`. Giữ `https://daotaolaixe.ggff.net` cho WordPress hiện có. Giữ nguyên `dangkyhoclaixe.vn` và các workload hiện có. Chỉ dùng dữ liệu tổng hợp.

### Kiểm tra trước khi triển khai

1. Kết nối quản trị Coolify qua mạng riêng hoặc SSH tunnel và xác minh phiên bản API. Dùng token chỉ đọc để đối chiếu project, environment, server, Docker destination và các ứng dụng hiện có. Kiểm tra hostname, router và cổng trùng. Kiểm tra TLS, DNS A/AAAA và quyền sở hữu tuyến staging trước khi gán domain.
2. Ghi baseline từ OCI Console hoặc API chỉ đọc và từ VPS. Ghi subscription, home region, region, shape, CPU/RAM/đĩa, tình trạng Docker/Coolify, mức sử dụng theo SKU, báo cáo chi phí và credit, usage/hạn mức còn lại, quota, IAM và cảnh báo. Tính phần tăng thêm cho build cache, image rollback, SQLite, backup, logs và egress. Xác minh chính sách giữ log/backup trên storage hiện có và phần dung lượng tránh ảnh hưởng các dịch vụ khác. Dừng cấu hình hoặc build trên VPS khi chưa chứng minh chi phí bổ sung nằm trong phạm vi được phép. Mức miễn phí công bố phải đối chiếu với subscription và usage toàn tenancy. [Bảng giá OCI PAYG](https://www.oracle.com/cloud/price-list/) · [Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [Cost Analysis](https://docs.oracle.com/en-us/iaas/Content/Billing/Concepts/costanalysisoverview.htm)
3. Chốt SHA đã rà soát trên `main` của `xuanthaicopilot/dkhlxmanagement`. Đối chiếu checkout local với SHA này. Kiểm tra .NET 10 Release, audit NuGet trực tiếp/bắc cầu và smoke test bằng dữ liệu giả. Sau khi qua phần kiểm tra chi phí, xác minh các base image và build container native ARM64 trên máy build đã được phép, rồi kiểm tra image và runtime là `linux/arm64`. Ghi SHA nguồn, phiên bản gói đã restore và digest hoặc image ID để có thể tái sử dụng bản đã kiểm tra.

### Cấu hình và kiểm thử

- Trên server `localhost` đang chạy Coolify Self-Hosted, quản trị viên của instance tạo resource staging trong giao diện và lưu trước khi triển khai. Sau khi resource đã tồn tại, dùng token `write` tạm để cấu hình chính ứng dụng staging. Xác minh lại và thu hẹp token vào UUID ứng dụng trước khi cấp `deploy`. [Quyền tạo tài nguyên trên localhost](https://coolify.io/docs/core/team/roles-and-permissions)
- Chọn build strategy Dockerfile từ Git, branch `main` và SHA đã duyệt. Base Directory là `/`, Dockerfile Location là `deploy/Dockerfile` tính từ thư mục gốc, cổng nội bộ `8080`, không đặt host port mapping. Tắt instant deploy, auto-deploy và preview khi tạo để hoàn tất kiểm tra trước lần chạy đầu tiên. Dùng nguồn public nếu repo vẫn công khai. Chỉ dùng GitHub App giới hạn vào repo nếu cần xác thực. [Dockerfile trên Coolify](https://coolify.io/docs/applications/builds/dockerfile) · [API tạo ứng dụng public](https://coolify.io/docs/api/endpoints/applications/create-public-application)
- Tạo hai volume Docker dành riêng cho staging, gắn vào `/data` và `/backups`. Xác minh UID/GID của user `app` trong image có quyền ghi hai volume. `/data` chứa cả SQLite và key ring. Dùng một replica, đặt tên container cố định để Coolify dừng container cũ trước khi khởi động container mới. Kiểm tra giới hạn CPU/RAM và log trong cấu hình được sinh ra vì mục Dockerfile không áp dụng giới hạn trong `deploy/compose.yml`. [Coolify Rolling Updates](https://coolify.io/docs/applications/deployments/rolling-updates)
- Chỉ đặt runtime variables. Dùng `DataDir=/data`, `ASPNETCORE_URLS=http://+:8080` và `ASPNETCORE_ENVIRONMENT=Production` cho cấu hình cookie/HSTS của ứng dụng. Đặt `Proxy__TrustedIp` thành địa chỉ IP chính xác của proxy trực tiếp xác minh từ Docker network. Kiểm thử lại sau khi thay container. Giữ `Intake__Token` và cấu hình `GoogleCalendar__*` trống. Chỉ khi sẵn sàng cho lần khởi tạo đầu tiên, người vận hành nhập `Bootstrap__Username` và mật khẩu riêng tối thiểu 12 ký tự trong mục secret runtime của giao diện Coolify qua kết nối riêng. Tắt build-time cho secret và che giá trị nếu phiên bản hỗ trợ. Sau khi xác nhận đăng nhập quản trị thành công, bỏ giá trị `Bootstrap__Password`, redeploy và kiểm tra lại trên cùng volume.
- Bật HTTPS và hạn chế staging bằng ACL riêng trên proxy, VPN hoặc xác thực biên đã được phép trên hạ tầng hiện có. Nếu dùng Basic Auth tích hợp, dùng credential riêng cho staging và giữ phân quyền ứng dụng. Kiểm tra truy cập ẩn danh bị chặn, cookie `Secure` qua HTTPS, `X-Robots-Tag: noindex`, `robots.txt` chặn crawl, và `GET /health` trả 200 với SQLite sẵn sàng từ đường kiểm tra được phép. Bật HTTP health check trong container khi đã xác nhận image có `curl` hoặc `wget`. Nếu thiếu, kiểm tra `/health` từ phía proxy/kết nối quản trị và ghi giới hạn của kiểm tra tự động cho bản image. [Coolify Health Checks](https://coolify.io/docs/applications/configuration/health-checks) · [Basic Auth trên Traefik](https://coolify.io/docs/core/networking/proxy/traefik/basic-auth)
- Dùng tài khoản giả để kiểm thử đăng nhập, tạo Lead, ghi danh, quyền theo vai trò và theo hồ sơ, từ chối CSRF và bảo vệ trường nội bộ. Xác nhận hồ sơ/phiên còn hợp lệ sau restart và redeploy, tài nguyên nằm trong ngân sách và log không có thông tin nhạy cảm. Trên VPS dùng quyền vận hành Coolify đã cấp để chạy `dotnet DKHLX.Web.dll backup /backups/<tên-snapshot-mới>.db` trong container. Để diễn tập restore, người vận hành chạy `dotnet DKHLX.Web.dll restore /backups/<snapshot>.db --confirm-offline` từ container chạy một lần dùng đúng image, volume thử cô lập và dữ liệu giả. Dừng ứng dụng thử trước và xác nhận volume đích không còn tiến trình nào đang ghi. Đối chiếu integrity, phiên bản schema, số bản ghi và đăng nhập sau phục hồi. Tính cả dung lượng cho bản sao trước restore và bảo vệ bản sao key ring/cấu hình riêng.

### Rollback và bàn giao

- Lần triển khai đầu tiên chưa có image tốt trước đó. Nếu lỗi, ngưng nhận truy cập hoặc dừng riêng ứng dụng staging đã tạo. Giữ hai volume và bằng chứng đã lọc secret. Với bản cập nhật sau, rollback về image đã xác minh nếu DB tương thích. Nếu không, dừng riêng ứng dụng, giữ bản sao hiện tại, phục hồi snapshot tương ứng offline và chạy lại bản cũ. Đối chiếu dữ liệu kể từ mốc snapshot trước khi mở lại. [Coolify Rollbacks](https://coolify.io/docs/applications/deployments/rollbacks)
- Ghi kết quả kiểm thử, thay đổi cấu hình, tài nguyên trước/sau, rủi ro và phần chưa kiểm tra. So sánh Cost Analysis/Usage với baseline sau triển khai và lặp lại khi dữ liệu billing của cửa sổ triển khai đã cập nhật. Ghi chi phí hiện tại, mức tăng, hạn mức còn lại và timestamp bằng chứng. Thu hồi quyền thiết lập tạm và giữ token `read`/`deploy` giới hạn vào staging nếu được cấp. [Quyền Coolify API](https://coolify.io/docs/api/permissions)

### Chủ tài khoản cấp quyền OCI chỉ đọc

1. Trong OCI Console, chọn home region, vào **Identity & Security → Domains → Default → Groups → Create group**. Tạo `DKHLXAIReadOnly` trong domain hiện có. Tại **Users → Create user**, tạo người dùng `dkhlx-ai` và thêm vào nhóm này. Nếu domain bắt buộc email, dùng địa chỉ riêng do chủ tài khoản quản lý. Rà soát các quyền mà user nhận qua nhóm mặc định, không thêm vào `Administrators`. Dùng **Edit user capabilities** để chỉ giữ API keys cho danh tính gọi API. [Người dùng và nhóm](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/addingusers.htm) · [User capabilities](https://docs.oracle.com/en-us/iaas/Content/Identity/users/edit-users-capabilities.htm)
2. Vào **Identity & Security → Policies**, chọn root compartment, **Create Policy → Show manual editor**, đặt tên `DKHLXAIReadOnly` và xem lại mẫu dưới đây trước khi tạo. VPS hiện nằm ở root compartment. Phần inventory compute/storage giới hạn ở Singapore. Phần chi phí, subscription, giới hạn tenancy, budget và các policy kế thừa cần đọc ở root. Giữ nguyên các policy hiện có. Với một VPS nằm trong compartment con, giới hạn compute/storage và `read resource-availability` vào compartment liên quan. [Policy Builder](https://docs.oracle.com/en-us/iaas/Content/Identity/policymgmt/managingpolicies_topic-Using_the_Policy_Builder.htm) · [Thông tin thanh toán chỉ đọc](https://docs.oracle.com/en-us/iaas/Content/Billing/Concepts/billingtoolsoverview.htm) · [Quyền đọc Limits](https://docs.oracle.com/en-us/iaas/Content/General/service-limits/overview.htm) · [Quyền đọc Quotas](https://docs.oracle.com/en-us/iaas/Content/Identity/Reference/quotaspolicyreference.htm)

```text
Allow group DKHLXAIReadOnly to inspect tenancies in tenancy
Allow group DKHLXAIReadOnly to read usage-reports in tenancy
Allow group DKHLXAIReadOnly to read subscription, subscribed-services, rate-cards in tenancy
Allow group DKHLXAIReadOnly to inspect computed-usages in tenancy
Allow group DKHLXAIReadOnly to inspect resource-availability in tenancy
Allow group DKHLXAIReadOnly to read resource-availability in tenancy where request.region = 'SIN'
Allow group DKHLXAIReadOnly to read instances in tenancy where request.region = 'SIN'
Allow group DKHLXAIReadOnly to inspect volumes, volume-attachments, boot-volume-backups, volume-backups in tenancy where request.region = 'SIN'
Allow group DKHLXAIReadOnly to {QUOTA_INSPECT, QUOTA_READ} in tenancy
Allow group DKHLXAIReadOnly to read usage-budgets in tenancy
Allow group DKHLXAIReadOnly to inspect policies in tenancy
```

3. Mở danh tính `dkhlx-ai` → **API Keys** (hoặc **Token and keys**) → **Add API Key → Choose public key file**. Chọn tệp PEM công khai đã tạo cho danh tính này. Sau khi bấm **Add**, lưu **Configuration file preview** trên máy Windows vào `%LOCALAPPDATA%\DKHLX\Credentials\oci-config.txt`. Giữ metadata hồ sơ do Console xuất. SDK có thể nạp khóa riêng được bảo vệ bằng DPAPI vào bộ nhớ để ký, vì vậy không cần điền đường dẫn `key_file` trong bản preview. Chỉ thông báo đã lưu hồ sơ. Khi kiểm kê instance, chỉ lấy các trường cần cho đối chiếu tài nguyên, lọc bỏ user metadata và `user_data` khỏi kết quả. [OCI API signing key](https://docs.oracle.com/en-us/iaas/Content/API/Concepts/apisigningkey.htm) · [Quyền đọc Compute](https://docs.oracle.com/en-us/iaas/Content/Identity/Reference/corepolicyreference.htm)

### Chủ team cấp token Coolify chỉ đọc

1. Mở Coolify qua SSH tunnel loopback đã xác minh. Trong team hiện có, dùng danh tính Member dành riêng cho staging. Nếu cần tạo Member, chủ team vào **Team → Members** và mời địa chỉ do người vận hành quản lý, chỉ cấp quyền đọc phạm vi staging. Nếu API access đang tắt, chủ team kiểm tra thiết lập truy cập riêng và ảnh hưởng đối với tích hợp hiện có trước khi bật trong **Settings → Advanced**. [Vai trò Coolify](https://coolify.io/docs/core/team/roles-and-permissions) · [API allowlist](https://coolify.io/docs/api/ip-allowlist)
2. Đăng nhập bằng danh tính dành riêng. Vào **Keys & Tokens → API Tokens → New token**. Đặt tên `dkhlx-staging-read`, hạn **7 ngày** nếu có, chỉ chọn `read`. Mục **Access → Selected** chọn ứng dụng `dkhlx-management` nếu đã có, hoặc environment `staging` trong project đúng. Nếu bản cài đặt thiếu giới hạn phù hợp, nhờ chủ team kiểm kê trong giao diện trước khi cấp token phạm vi rộng hơn. [Coolify API tokens](https://coolify.io/docs/core/security/credentials/api-tokens)
3. Trên cùng máy Windows, mở **Credential Manager → Windows Credentials → Add a generic credential**. Đặt địa chỉ `DKHLX-Coolify-Staging-Read`, username `dkhlx-ai` và dán token vào trường Password. Lưu xong chỉ thông báo tên mục. Windows Credential Manager và DPAPI dùng công cụ có sẵn trên Windows. Thay token khi hết hạn hoặc thu hồi sau kiểm kê. [Windows Credential Manager](https://support.microsoft.com/en-us/windows/security/credential-manager-in-windows)

## Điều kiện cho Docker Compose độc lập

- Máy chủ Linux đã thiết lập an toàn, Docker Engine/Compose plugin hoạt động; xác minh `uname -m`, `free -h`, `df -h`, `docker version`, `docker compose version`, cổng 5085 còn trống. Các image .NET phải tải/build được trên kiến trúc thực tế. Không sử dụng emulation mặc định.
- Có phương án backup ngoài máy chủ đã mã hóa, giới hạn quyền truy cập SSH; không mở DB/public port 5085. Không sửa DNS/site chính/index/noindex WordPress. Chưa xác minh VPS Singapore; đánh giá yêu cầu bảo vệ dữ liệu cá nhân và lưu trữ/chuyển dữ liệu xuyên biên giới trước dữ liệu thật.
- Nếu có proxy/hosting khác trên máy, kiểm tra xung đột và giữ nguyên cấu hình đang chạy.

## Staging từng bước bằng Docker Compose độc lập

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

## Nâng cấp V2.2

Hệ thống đang chạy ghi tại /data và giữ bản sao tại /backups. GitHub main và lần chạy staging đã xác minh ngày 06/12/2026 là 278f3ce, schema 2. Kiểm tra lại SHA, schema, số dòng, disk, snapshot, Data Protection và ingress trước mỗi lần thử.

1. Xác nhận quyền deploy ứng dụng này, thời gian bảo trì, cost preflight và image đích chạy ARM64. Đo tải trước nâng cấp rồi kiểm thử image V2.2 trên SQLite tổng hợp. Đặt Live__Mode=Disabled.
2. Sao lưu SQLite nhất quán, key ring và cấu hình qua kênh được duyệt. Lưu SHA hoặc digest hiện tại và đối chiếu integrity_check, foreign_key_check, số dòng Contact/Lead/Enrollment/Activity và sổ giao dịch. Bảo vệ các tệp sao lưu như dữ liệu nguồn.
3. Dừng tiến trình ghi của riêng DKHLX trong cửa sổ bảo trì. Giải quyết sidecar WAL qua checkpoint; giữ volume và khóa.
4. Chạy tuần tự lệnh trong image V2.2 với DataDir=/data. Dùng hai tên tệp backup mới và riêng.

```sh
dotnet DKHLX.Web.dll migrate-operations /backups/before-operations-NEW.db --confirm-offline
dotnet DKHLX.Web.dll migrate-live /backups/before-v22-NEW.db --confirm-offline
```

5. Khởi động image V2.2 với volume hiện tại. Đối chiếu số liệu đối với bước 2 và các thay đổi dự kiến của migration. Kiểm tra HTTPS, noindex, đăng nhập theo vai trò, các chức năng quản lý và WordPress. Xác minh lại chi phí khi cửa sổ sử dụng đã được OCI cập nhật.

### Quay lui

Dừng writers và giữ snapshot sau nâng cấp để đối soát mọi thay đổi trong cửa sổ vận hành. Với bản 278f3ce, phục hồi snapshot schema 2 qua lệnh restore có --confirm-offline, giữ key ring và khởi động image trước triển khai. Nếu quay về image Công việc hỗ trợ schema 3, dùng snapshot schema 3. Kiểm tra health, login, quyền, số dòng và sổ giao dịch. Mọi bản ghi phát sinh sau snapshot cần được đối soát trước khi mở lại tác vụ ghi.

Cổng triển khai ngày 06/12/2026 còn thiếu xác nhận subscription áp dụng cho tenancy và quyền deploy Coolify theo ứng dụng. Tình trạng kiểm tra trên OCI và quyền tích hợp được theo dõi trong [hồ sơ V2.2](V22.md).

### Redeploy thủ công trên Coolify

Ứng dụng staging dùng Dockerfile với tên container cố định và đã tắt automatic deployment. Người vận hành chịu trách nhiệm nhấn **Redeploy**. Trước khi bấm, kiểm tra **Configuration → Git Source → Commit SHA** khớp commit bàn giao. Một SHA được ghim ở bản cũ sẽ tiếp tục build bản cũ dù main đã có cập nhật.

Bản phát hành hỗ trợ lệnh nâng cấp một lần thông qua marker riêng trong volume staging, cần được chuẩn bị bởi người có quyền trên máy chủ. Khi container cũ đã dừng, ứng dụng kiểm tra SQLite còn bận hay không, tạo bản sao trước từng migration, nâng cấp lên schema 7 và tạo kênh thử ở trạng thái tắt. /data và /backups phải giữ các mount hiện tại. Chuỗi credential gốc ở Windows, còn phía ứng dụng chỉ lưu hash và ngày hết hạn. Trên bản cài khác hoặc khi thiếu marker, chạy các lệnh migration offline tương ứng.

Không chọn deployment song song cho lần nâng cấp. Nếu lỗi xảy ra sau thay đổi schema, lưu bản sao lỗi để đối chiếu, phục hồi DB schema 2 khi dừng writers rồi chạy lại image 278f3ce. Giữ cấu hình staging và khóa dữ liệu. Dừng thu thập dữ liệu nếu chưa duyệt nguồn và quyền sử dụng. Dùng nút **Kiểm tra LIVE điện thoại** trong Start-Live.cmd để thử một bình luận có mã mà không lưu dữ liệu khách.

[Hướng dẫn Coolify về rolling update](https://coolify.io/docs/applications/deployments/rolling-updates)

## Nâng cấp xóa kết nối LIVE

Với SQLite đang ở schema 4, dừng ứng dụng và các tiến trình ghi khác. Từ image mới, chạy lệnh sau bằng
container chạy một lần có cùng `DataDir=/data`, volume `/data` và volume `/backups`. Dùng tên bản sao chưa tồn tại.

```sh
dotnet DKHLX.Web.dll migrate-live-channels /backups/before-live-channels-v5.db --confirm-offline
```

Lệnh lưu bản sao schema 4 rồi thêm thời điểm xóa kết nối cho kênh LIVE. Sau khi khởi động, xác nhận các
phiên, Lead và thông tin kênh cũ còn xem được. Nếu quay về image schema 4, dừng writers, giữ bản sao để
đối chiếu thay đổi sau nâng cấp và khôi phục snapshot schema 4 trước khi chạy image cũ.

## Nâng cấp nghiệp vụ văn phòng

Chụp bản sao và xác định schema hiện tại trước khi nâng cấp. Với schema 2 hoặc 3, chạy các bước
còn thiếu trong [Nâng cấp V2.2](#nâng-cấp-v22). Với schema 4, chạy bước
[Xóa kết nối LIVE](#nâng-cấp-xóa-kết-nối-live) để lên schema 5. Dừng ứng dụng và các tiến trình ghi
trong suốt thời gian nâng cấp. Từ schema 5, chạy lệnh sau **bên trong container chạy một lần từ image
mới**, thư mục chứa DLL và cùng các mount `/data`, `/backups`. Dùng tên tệp sao lưu chưa tồn tại.

```sh
dotnet DKHLX.Web.dll migrate-office /backups/before-office-v6.db --confirm-offline
```

Sau khi khởi động, kiểm tra tổng thu và hoàn phí trước/sau nâng cấp. Các giao dịch cũ hiển thị ở
nhóm **Chưa phân loại** trong đối soát. Rà soát hồ sơ thiếu thông tin đồng ý trước khi tiếp tục xử lý.
Nếu cần quay lại bản schema 5, dừng các tiến trình ghi, giữ một bản sao schema 6 để đối chiếu
giao dịch phát sinh và khôi phục snapshot schema 5 trước khi chạy lại image cũ.

Trong Coolify, đặt `Backup__Directory=/backups` và `Backup__HourVietnam=2` để tạo bản sao mỗi ngày
từ 02:00 giờ Việt Nam khi ứng dụng đang chạy. Với Docker Compose, dùng `BACKUP_DIRECTORY=/backups`
và `BACKUP_HOUR_VIETNAM=2`. Thư mục cần được mount riêng, có quyền ghi cho container và nằm ngoài
thư mục phục vụ tệp web. Admin xem lần sao lưu gần nhất trong **Sao lưu**. Copy bản sao đã kiểm tra
ra nơi lưu trữ được mã hóa, đặt thời hạn lưu và diễn tập phục hồi theo mục
[Backup and restore](#backup-and-restore) trên bản cài cô lập.

Để bật kiểm tra trùng CCCD, đặt `Privacy__CccdKey` trong Coolify hoặc `CCCD_KEY` trong Compose.
Dùng giá trị Base64 của 32 byte ngẫu nhiên. Giữ khóa ổn định và lưu bí mật riêng để có thể dùng lại
sau khi phục hồi. Hệ thống lưu mã đối chiếu có khóa và Admin mới được nhập, tra cứu CCCD.

## Nâng cấp nghiệp vụ đào tạo

Sau khi lên schema 6, giữ các tiến trình ghi đã dừng. Chạy trong container một lần từ image mới,
với cùng `DataDir=/data` và hai mount `/data`, `/backups`. Dùng tên bản sao mới.

```sh
dotnet DKHLX.Web.dll migrate-training /backups/before-training-v7.db --confirm-offline
```

Hồ sơ đã xếp lớp giữ nguyên lớp. Hồ sơ cũ có nút **Tạo checklist chuẩn** để bổ sung giấy tờ trước lần
xếp lớp mới hoặc đăng ký thi. Sau nâng cấp, kiểm tra tổng giao dịch, lớp đang học và quyền đối tác
trên staging. Quay lại schema 6 bằng bản sao trước nâng cấp khi đã dừng ứng dụng, sau đó chạy lại image schema 6.
Giữ một bản sao schema 7 để đối chiếu dữ liệu phát sinh.

Đặt `OfficeAutomation__Enabled=true` để quét điều kiện mỗi 10 phút. Ban đầu có thể thử từ mục **Nhắc việc
vận hành**. Các tác vụ này tạo công việc nội bộ. Nhật ký ghi lượt đã tạo, đã có việc và lỗi khi bộ lập lịch chạy.

Để gửi Zalo OA, SMS hoặc email, quản trị cấu hình cổng đã được đơn vị phê duyệt qua
`Notices__Enabled`, `Notices__RelayUrl` (HTTPS) và `Notices__RelayToken` (bí mật tối thiểu 32 ký tự).
Cổng nhận POST JSON `id`, `channel`, `recipient`, `template`, `text` cùng `Authorization: Bearer`
và `Idempotency-Key`. Yêu cầu cổng giữ khóa idempotency và dùng đúng nhà cung cấp theo kênh. Với Zalo OA,
địa chỉ nhận là ID đã xác minh ở hội thoại liên kết. Tài khoản Admin xác nhận từng bản nháp.
Môi trường Development chỉ soạn thử. HTTP 2xx xác nhận cổng đã nhận, còn trạng thái phát thực tế cần đối chiếu
tại nhà cung cấp. Kiểm tra tài khoản, điều kiện mẫu, chi phí và quyền gửi tại staging trước khi bật.

## Triển khai thủ công bản schema 7 trên Coolify

Bản phát hành nằm trên nhánh `release/dkhlx-schema7`. Giữ **Manual deployments only**
trong phần Auto deploy. Khi sẵn sàng chạy, chọn nhánh phát hành và ghim SHA đã nghiệm thu trong
**Git Source**. Build pack là **Dockerfile**, Base Directory là `/`, Dockerfile Location là
`deploy/Dockerfile` và cổng nội bộ là `8080`. Giữ một replica, tên container cố định,
cùng hai mount ghi được `/data` và `/backups`. Ghi lại SHA hoặc image digest đang chạy để quay lui.
[Cấu hình deploy thủ công của Coolify](https://coolify.io/docs/applications/deployments/automatic-deployments)

Trên staging ARM64, kiểm tra chi phí và dung lượng theo quy trình trước khi build hoặc thay đổi
cấu hình. Dùng checkout đúng SHA phát hành và xác nhận container đang chạy là ứng dụng DKHLX.
Các lệnh dưới đây chạy qua Docker trên máy chủ. `dotnet` chạy trong image của ứng dụng.

```bash
docker ps --format '{{.Names}}\t{{.Image}}'
# Điền tên container đã xác nhận.
app_container='TEN_CONTAINER_DKHLX'
docker inspect --format '{{.Image}}{{println}}{{range .Mounts}}{{println .Destination .Type .RW}}{{end}}' "$app_container"
release_sha="$(git rev-parse --short=12 HEAD)"
release_image="dkhlx:verify-${release_sha}"
docker build -f deploy/Dockerfile -t "$release_image" .
backup_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
docker exec -w /app "$app_container" dotnet DKHLX.Web.dll backup "/backups/dkhlx-before-redeploy-${backup_stamp}.db"
```

Kiểm tra lệnh backup trả về `Backup verified`. Giữ bản sao đã kiểm tra ở nơi lưu trữ được bảo vệ.
Trong cửa sổ bảo trì, dừng riêng container DKHLX và mọi tiến trình đang ghi vào cùng SQLite.
Giữ container cũ để lấy cấu hình mount. Chỉ dùng `--volumes-from` sau khi đã xác nhận container này
có hai mount của DKHLX và các mount đi kèm phù hợp cho container kiểm tra.

```bash
docker stop "$app_container"
docker run --rm --network none --volumes-from "${app_container}:ro" "$release_image" schema-version
```

Kết quả là số schema hiện hành. Chạy từng bước còn thiếu theo thứ tự dưới đây. Dừng khi một lệnh
trả lỗi hoặc báo WAL/SHM còn tồn tại để kiểm tra tiến trình ghi và checkpoint.

| Schema hiện tại | Lệnh migration và tên bản sao |
|---|---|
| 2 | `migrate-operations /backups/before-schema3-<stamp>.db --confirm-offline` |
| 3 | `migrate-live /backups/before-schema4-<stamp>.db --confirm-offline` |
| 4 | `migrate-live-channels /backups/before-schema5-<stamp>.db --confirm-offline` |
| 5 | `migrate-office /backups/before-schema6-<stamp>.db --confirm-offline` |
| 6 | `migrate-training /backups/before-schema7-<stamp>.db --confirm-offline` |
| 7 | Đã ở schema đích. |

Ví dụ khi lệnh kiểm tra trả về 6:

```bash
docker run --rm --network none --volumes-from "$app_container" "$release_image" \
  migrate-training "/backups/before-schema7-${backup_stamp}.db" --confirm-offline
docker run --rm --network none --volumes-from "${app_container}:ro" "$release_image" schema-version
```

Khi đã xác nhận schema 7, người vận hành chọn **Redeploy** với SHA phát hành đã ghim. Kiểm tra
`/health` qua HTTPS, đăng nhập theo vai trò, mở phiên LIVE cũ và đối chiếu số hồ sơ, số thu/hoàn
trước khi mở lại nghiệp vụ. Giữ các cổng gửi tin và lịch nhắc việc ở trạng thái đã được duyệt.
Nếu phải quay lui, dừng các tiến trình ghi, giữ bản sao sau nâng cấp để đối chiếu, dùng lệnh
`restore <snapshot-trước-nâng-cấp> --confirm-offline` trong image mới với cùng hai mount,
rồi chạy lại image hoặc Git SHA cũ tương ứng với snapshot.
