# Baseline

- `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release --no-restore` thành công với 0 cảnh báo và 0 lỗi trên Windows x64, .NET SDK 10.0.403.
- `node --test tests/*.test.mjs` chạy 8 test collector, 8 qua.
- Restore và audit NuGet thông thường bị ACL chặn ở NuGet.Config của máy. Bản build dùng assets lưu sẵn.
- Python, Docker và FFmpeg chưa có lệnh chạy được trong sandbox. Cần xác minh thêm smoke API, browser, Docker và ARM64.
