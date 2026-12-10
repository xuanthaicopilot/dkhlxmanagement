# Nghiệm thu gộp Lead Intelligence V1.2 và Care Copilot / KB GPLX

## Phạm vi và bảo toàn

- Nền: `main` `f41d7dd` → PR #2 `2fbfa57` → PR #3 `df74938`. PR gộp giữ lịch sử của cả hai, sửa các phát hiện rà soát của GPT‑6.2 Astra và không ghi trực tiếp vào `main`.
- Lead, quyền tư vấn, phân công, học viên, thanh toán, LIVE, lịch sử và KB tiếp tục ở DKHLX Management trên SQLite. Không bỏ endpoint cũ, không đổi engine/volume hoặc thêm nhà cung cấp trả phí. Không nhắn TikTok/Zalo và không tự chốt.
- [Vận hành Lead Intelligence](lead-intelligence/05-operations.md), [Care Copilot](CARE-COPILOT.md), [khởi tạo và kiểm duyệt KB GPLX](LEGAL-KB.md). Cờ tính năng tắt mặc định. Thử migration khi dừng hết tiến trình ghi; checkpoint SQLite, chọn file backup mới và kiểm tra việc phục hồi vào một thư mục riêng.
- Danh mục hiện tại chỉ có nhãn riêng `Cấp đổi GPLX`. Chưa thêm nhãn/template riêng ở luồng nhập Lead cho cấp mất/cấp lại; không suy diễn dịch vụ từ `Khác`. Có số điện thoại không đồng nghĩa có quyền tư vấn Zalo.

## Cách chạy lại

Dùng .NET 10, Node.js 24, Python 3 + Playwright với Chromium/Edge. Chỉ dùng cổng loopback và DB tạm. Build Release bản đang xét, bản `main` nêu trên và (nếu thử chuyển từ v7) `03a484a`, tại các checkout riêng. Các đường dẫn DLL dưới đây là đường dẫn tuyệt đối tới các bản Release tương ứng.

```sh
dotnet build src/DKHLX.Web -c Release
dotnet list src/DKHLX.Web package --vulnerable --include-transitive
npm --prefix live-worker audit --omit=dev
node --check src/DKHLX.Web/wwwroot/js/live.js
DKHLX_TEST_DLL=<release-dll> node --test tests/*.test.mjs
DKHLX_MAIN_TEST_DLL=<main-release-dll> python tests/consolidated_upgrade.py
DKHLX_V2_TEST_DLL=<v7-release-dll> DKHLX_V3_TEST_DLL=<release-dll> python tests/v3_migration.py
python tests/smoke_api.py
python tests/lead_intelligence_ui.py
python tests/care_copilot.py
dotnet run --project tests/CareKnowledge -c Release
python tests/legal_import.py
python tests/legal_kb_acceptance.py
python tests/legal_kb_ui.py
```

Các lệnh mẫu dùng ký hiệu `<…>` cần thay bằng giá trị trước khi chạy. Các bộ kiểm thử trình duyệt legacy chỉ định Edge; lượt kiểm thử trên Linux dùng Chromium headless thay thế. Kiểm thử phiên LIVE bên dưới dùng nguồn giả, không gọi kênh thật.

## Trước triển khai

- Hồ sơ nội bộ: đối soát 173 mục, 60 nguồn, 39 mục theo dõi và 14 ghi chú hiệu chỉnh. 55 mục chưa kiểm chứng vẫn cách ly; 0 bài thật được xuất bản. Thử xuất bản/soạn nháp chỉ dùng FAQ giả. Sau staging, phải xác minh nguồn và phê duyệt riêng từng bài thật trước khi tư vấn.
- Chưa nghiệm thu Docker/Coolify ARM64, hiệu năng Whisper thật, API TikTok/Zalo hay phí triển khai. Không dùng kết quả kiểm thử bằng dữ liệu giả để suy ra các kết quả đó. Không tự triển khai hay đổi cấu hình production từ PR này.
