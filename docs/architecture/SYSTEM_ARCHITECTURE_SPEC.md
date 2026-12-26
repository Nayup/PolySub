# PolySub – System Architecture & Deployment Specification

**Version:** 1.1 (Đã rà soát & bổ sung theo codebase `PolySub-chromium` v2.1.0)\
**Date:** 2026-12-18  
**Architecture:** Client-side MV3 Extension + Modular Monolith Backend  
**Deployment:** Docker Compose  
**Backend:** Java 25 LTS + Spring Boot 4.x  
**Database:** PostgreSQL  
**Payment:** SePay QR Banking (VietQR) + Webhook  
**Scope Status:** Bản thiết kế kiến trúc — **chưa triển khai code** cho tới khi chốt các mục quyết định mở ở Mục 16.

> [!NOTE]
> **Tóm tắt thay đổi so với v1.0:** Tài liệu này giữ nguyên toàn bộ 12 quyết định kiến trúc cốt lõi ở Mục 14, đồng thời bổ sung các ràng buộc thực tế từ mã nguồn PolySub v2.1.0 (hiện trạng MV3, `check-boundaries.mjs`, `StorageCoordinator`, `restrictCloud`, `manifest.json`, i18n 3 ngôn ngữ, rủi ro bản quyền IPA), chi tiết kỹ thuật SePay Webhook (đã đối chiếu), tương thích Java 25 / Spring Boot 4.x, ma trận Free/Pro, chiến lược Offline/Signed Entitlement, chuẩn hóa API trùng lặp, và cấu trúc repo/CI/CD.

---

# 1. PROJECT OVERVIEW

## 1.1. Mục tiêu

PolySub là Chrome Extension (Manifest V3) hỗ trợ học ngoại ngữ thông qua phụ đề song ngữ, tra từ ngữ cảnh, lời bài hát đồng bộ, phiên âm, dịch AI và tạo phụ đề Whisper trên **YouTube** (`/watch`, `/shorts`, `/live`, `/embed`) và **Bilibili**.

Hệ thống được định hướng thương mại hóa theo mô hình Freemium:

- **Anonymous / Free:** Cung cấp các chức năng học ngoại ngữ cơ bản; người dùng chưa đăng nhập vẫn sử dụng được mà **không gửi dữ liệu về Backend**.
- **Pro:** Cung cấp các tính năng nâng cao theo gói đăng ký hoặc thời hạn sử dụng.
- Người dùng có thể thanh toán trực tuyến qua chuyển khoản QR (SePay) và được kích hoạt quyền Pro tự động.

Backend **không** chịu trách nhiệm xử lý phụ đề, dịch thuật, phiên âm hoặc các chức năng học ngoại ngữ cốt lõi trong giai đoạn MVP.

Backend chỉ chịu trách nhiệm quản lý:
- Tài khoản người dùng.
- Xác thực và phân quyền.
- Gói dịch vụ và subscription.
- Thanh toán (Order, VietQR payload, SePay Webhook, đối soát).
- License và quyền sử dụng Pro (Entitlement).
- Quản lý thiết bị.
- Quản trị hệ thống & xử lý ngoại lệ thanh toán thủ công.
- Các chức năng hỗ trợ vận hành thương mại.

> [!TIP]
> **Định hướng Post-MVP (ngoài phạm vi MVP):** Đồng bộ đám mây (Cloud Sync) cho từ vựng (`ltSavedWords`, tối đa 5.000 mục), cài đặt (`ltSettings` — trừ BYOK API keys), giao diện (`ltAppearance`) và `ltLyricsOffsets`. Đây là tính năng Pro có giá trị server-side thực sự (khó bypass ở client) và tái sử dụng trực tiếp schema đã chuẩn hóa trong `src/core/backup.js`.

## 1.2. Nguyên tắc kiến trúc

1. Giữ phần lớn chức năng xử lý của Extension ở Client-side.
2. Không xây dựng AI Server hoặc Whisper Server trong giai đoạn đầu.
3. Không sử dụng Microservices ở giai đoạn MVP.
4. Backend sử dụng Modular Monolith.
5. PostgreSQL là cơ sở dữ liệu chính.
6. Redis chưa cần thiết ở giai đoạn đầu.
7. Không sử dụng Kafka, RabbitMQ hoặc Kubernetes.
8. Triển khai bằng Docker Compose.
9. Backend phải có khả năng chạy Local trước khi triển khai VPS.
10. Kiến trúc phải dễ mở rộng nhưng không thiết kế quá phức tạp so với quy mô ban đầu.
11. **Bảo toàn 100% tính năng, hợp đồng wire/storage và bộ kiểm tra tĩnh/E2E hiện có của Extension** (không phá vỡ các luồng đang hoạt động ở v2.1.0).
12. **Local-first & Privacy-preserving:** Người dùng chưa đăng nhập không phát sinh traffic tới Backend; tôn trọng chế độ `restrictCloud` (Ollama / custom loopback).

## 1.3. Hiện trạng Extension (`PolySub-chromium` v2.1.0) *(Mới bổ sung)*

Bản đối chiếu nhanh với mã nguồn thực tế (branch `develop`, commit `8034ba8`):

| Hạng mục | Hiện trạng thực tế |
|---|---|
| **Manifest / Runtime** | MV3, target `chrome116`, phiên bản `2.1.0`, `node` 24. |
| **Nền tảng hỗ trợ** | YouTube (`/watch`, `/shorts`, `/live`, `/embed`), Bilibili. (Ngoài ra có repo/thư mục anh em `PolySub-firefox`). |
| **Kiến trúc nội bộ** | Modular Feature-based (93 module JS), 3 Registries (Adapters, Providers, Effects), `esbuild` đóng gói thành **đúng 5 file IIFE độc lập** (`background.js`, `content.js`, `injected.js`, `popup.js`, `options.js`), 0 shared chunks. |
| **Tính năng đã có** | 7 translation providers (Google, Bing, MyMemory, Gemini, Groq, Ollama, Custom OpenAI-compat — BYOK), Whisper ASR (Groq/Local), 4 nguồn lyrics + SponsorBlock, 15+ hiệu ứng chữ (60fps), 3 box styles, 5 line transitions, tra từ Shadow DOM + TTS, IPA US/UK offline + G2P, 5.000 từ vựng, Backup/Restore có 1 bản recovery, import/export `.SRT`/`.VTT`, phím tắt UniKey-safe. |
| **Giao diện hiện tại** | `popup.html` (425×590 px + chế độ floating), `options.html` (7 tab: `overview`, `appearance`, `providers`, `prompts`, `srt`, `vocab`, `backup`). |
| **Đa ngôn ngữ (i18n)** | 3 ngôn ngữ: `vi`, `en`, `zh` (`src/i18n/`). Test tự động bắt buộc khớp 100% key cả 3 ngôn ngữ và cấm chứa chuỗi `DuazTube`. |
| **Lưu trữ** | `chrome.storage.local` (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`, `dtBingAuth`, `ltBackupRecovery`) + IndexedDB cache (12.000 bản dịch / 30 ngày, 200 lyrics / 7 ngày). |
| **Kiểm thử & CI** | 161/161 Node unit/integration/security tests, `scripts/check-boundaries.mjs`, 6 kịch bản Playwright E2E (`.github/workflows/extension.yml`). |
| **Permissions hiện tại** | `permissions`: `storage`, `activeTab`. `host_permissions`: **6** origins (test `manifest-and-i18n.test.js` đang assert `<= 6`). `optional_host_permissions`: 17 origins. |
| **Rào cản phát hành** | `THIRD_PARTY_NOTICES.txt` đang tạm giữ 2 file từ điển IPA (`ipa-en.tsv.gz`, `ipa-en-gb.tsv.gz`) ở trạng thái nội bộ do liên quan giấy phép thượng nguồn **GPL-3.0** (`ipacards`) và **CC BY-SA 4.0** (`FrequencyWords`). `LICENSE` hiện là **MIT**. |

---

# 2. SYSTEM ARCHITECTURE

## 2.1. Tổng quan

```text
                    END USERS
                        |
                        v
        CHROME EXTENSION (PolySub v2.1.0 MV3)
        +-----------------------------------+
        |  options.html / popup.html (UI)   |  <-- Chỉ UI mở thao tác Auth / Order QR / Devices
        +----------------+------------------+
                         | runtime.sendMessage (chỉ từ isExtensionPageSender)
                         v
        |  background.js (Service Worker)   |  <-- Single HTTP client, Single-Writer Storage,
        |  [Auth / Entitlement / API]       |      Single-flight Refresh Lock, Token isolation
        +----------------+------------------+
                         |
                 HTTPS / REST API
                 (Origin: chrome-extension://<ID>)
                         |
                         v
              CLOUDFLARE (DNS / TLS / WAF)
                         |
                         v
              NGINX REVERSE PROXY
              (TLS, Rate Limit, Real IP)
                         |
                         v
              SPRING BOOT BACKEND
                MODULAR MONOLITH
                        |
        +---------------+----------------+
        |               |                |
        v               v                v
    AUTH MODULE     USER MODULE      LICENSE MODULE
        |               |                |
        +---------------+----------------+
                        |
        +---------------+----------------+
        |               |                |
        v               v                v
   PAYMENT MODULE   DEVICE MODULE    SUBSCRIPTION
        |               |                |
        +---------------+----------------+
                        |
                        v
                  ADMIN / PLAN
                        |
                        v
                   POSTGRESQL
                   (Internal only)
                        ^
                        |
                 PAYMENT WEBHOOK
                 (POST /api/v1/webhooks/sepay)
                 (Authorization: Apikey <SECRET>)
                        |
                      SEPAY
                        |
                 BANK TRANSFER (VietQR)
```

> Lưu ý: `content.js` (ISOLATED world trên YouTube/Bilibili) và `injected.js` (MAIN world) **tuyệt đối không** gọi Backend trực tiếp và **không** được đọc Access/Refresh Token. `content.js` chỉ nhận trạng thái entitlement rút gọn (read-only) từ `background.js` khi cần khóa/mở tính năng Pro trên overlay.

## 2.2. Các thành phần

### A. Chrome Extension

Chịu trách nhiệm:
- Hiển thị phụ đề song ngữ, dịch thuật, phiên âm, tra từ điển, lưu từ vựng, hiệu ứng phụ đề, quản lý cài đặt, lyrics, Whisper ASR (BYOK/Local).
- Giao diện đăng nhập / đăng ký / quản lý tài khoản & thiết bị (ưu tiên thêm **tab Tài khoản** trong `options.html` và **trạng thái gọn** trong `popup.html`).
- Giao diện nâng cấp Pro & hiển thị QR thanh toán (**bắt buộc mở trong `options.html`**, không đặt luồng QR trong `popup.html` vì popup tự đóng khi người dùng chuyển cửa sổ).
- Kiểm tra trạng thái tài khoản và quyền sử dụng.

Extension **không** được chứa:
- Database credentials.
- Private key ký License/JWT (chỉ được phép nhúng **Public Key** để xác minh chữ ký Entitlement ngoại tuyến).
- SePay API secret / Webhook API key.
- Các khóa bí mật của Backend.

#### Ràng buộc kỹ thuật bắt buộc khi tích hợp vào Extension hiện tại *(Mới bổ sung)*

1. **Tuân thủ `scripts/check-boundaries.mjs`:**
   - **Zero circular dependencies** trong `src/**`.
   - **Core Purity (`src/core/**`):** Không import `src/platform/`, không dùng `chrome`/`browser`/`document`/`window`/`HTMLElement`.
   - **SW & Providers Purity:** `background.js` và `src/providers/**` không dùng `document`/`window`/`HTMLElement`/`localStorage`.
   - **Single-Writer Storage:** Mọi thao tác `storage.local.set` **phải** nằm trong `src/platform/storage-coordinator.js`.
   - **Zero unsafe DOM sinks:** Cấm `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`. Khi hiển thị QR thanh toán, render bằng `<canvas>` (từ chuỗi VietQR) hoặc `<img>` với URL an toàn; **không** chèn raw SVG/HTML.
2. **Tuân thủ 5 IIFE bundles (`scripts/build.mjs` & `tests/build-integrity.test.js`):**
   - Không tạo thêm shared chunk JS hoặc thêm thẻ `<script>` thứ hai trong `popup.html` / `options.html`.
   - Bổ sung cơ chế **inject cấu hình lúc build** (qua `esbuild` `define`, ví dụ `__POLYSUB_API_BASE__` và `__POLYSUB_ENV__`) để tách `dev` (`http://localhost:8080`) và `prod` (`https://api.polysub.tld`) mà không hardcode URL trong source.
3. **Cô lập Token & Storage (bảo vệ trước `Backup/Restore` và Content Script):**
   - **Không** lưu token hoặc entitlement vào `ltSettings` hay bất kỳ key nào trong `ALLOWED_BACKUP_KEYS` / `SHARED_STORAGE_KEYS`.
   - Tách riêng storage key mới (ví dụ `psAuthMeta`, `psEntitlement`, `psDeviceId`, `psPendingOrder`), đảm bảo `src/core/backup.js` **không bao giờ** xuất token, không lưu token vào `ltBackupRecovery`, và không cho phép import file backup để ghi đè trạng thái Pro.
   - `accessToken` nên lưu trong **`chrome.storage.session`** (đã hỗ trợ từ Chrome 116+, thiết lập `setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` để content script không đọc được) hoặc bộ nhớ Service Worker; `refreshToken` và `deviceId` lưu trong `chrome.storage.local` và **chỉ** `background.js` đọc/ghi qua `storage-coordinator.js` (từ chối mọi request từ content script bằng `isExtensionPageSender`).
4. **Cập nhật `manifest.json` & Permissions:**
   - Test `tests/manifest-and-i18n.test.js` hiện giới hạn `host_permissions.length <= 6` (đã dùng đủ 6).
   - Cần chốt 1 trong 2 phương án cho domain Backend (`https://api.polysub.tld/*`):
     - *Phương án 1:* Thêm vào `host_permissions` và nâng ngưỡng test lên `7` (trải nghiệm mượt, cần giải trình khi review CWS).
     - *Phương án 2:* Đặt vào `optional_host_permissions` và gọi `ensureOriginsPermission` ngay trong sự kiện click "Đăng nhập" (giữ nguyên nguyên tắc least-privilege cho user Free/local).
   - **Không** thêm `https://qr.sepay.vn/*` vào `host_permissions` nếu có thể vẽ QR trực tiếp trên `<canvas>` từ chuỗi VietQR hoặc proxy/trả data URL từ Backend.
   - Cân nhắc **không** thêm quyền `alarms` trong MVP: kiểm tra entitlement theo cơ chế **lazy refresh** khi mở `popup`/`options` hoặc khởi động phiên xem video nếu cache đã quá hạn `refreshAfter`.
5. **Single-flight Refresh Token & MV3 SW Lifecycle:**
   - Service Worker có thể ngủ sau ~30 giây không hoạt động. Vì vậy không dùng `setInterval` thuần trong SW để polling thanh toán; thay vào đó `options.html` giữ vòng lặp polling (3–5 giây) và gửi message qua `background.js`.
   - Khi nhiều request đồng thời nhận `401 Unauthorized`, `background.js` phải dùng **Promise lock (single-flight)** để chỉ gửi **1** request `POST /auth/refresh`, tránh Refresh Token Rotation làm thu hồi nhầm phiên hợp lệ.
6. **Tương thích `restrictCloud`:**
   - Khi chưa đăng nhập: **0 request** tới Backend.
   - Khi đã đăng nhập và bật chế độ cục bộ (`ollama` / custom loopback với `allowCloudForLocal = false`): chỉ gọi Backend khi người dùng chủ động thao tác tài khoản/thanh toán, hoặc tuân thủ cấu hình cho phép xác thực license (cần ghi rõ trong `PRIVACY.txt`).
7. **Mô hình tin cậy thực tế & Offline Grace Period:**
   - Vì 100% tính năng học ngoại ngữ chạy ở client-side, người dùng có kỹ năng vẫn có thể sửa source code extension giải nén cục bộ để vượt qua UI gate. Do đó:
     - **Backend** là nguồn chân lý tuyệt đối cho quyền thương mại, thanh toán, subscription, giới hạn thiết bị và các tính năng server-side tương lai.
     - **Client MVP** sử dụng **Signed Entitlement Token (JWS ký bằng Ed25519 hoặc RS256, public key nhúng trong extension)** kèm `validUntil` và `graceUntil` (ví dụ 24–72 giờ offline) để chống sửa `chrome.storage.local` tầm thường và cho phép dùng mượt khi mất mạng tạm thời.
8. **i18n Parity:**
   - Mọi chuỗi UI mới phải có đủ 3 ngôn ngữ `vi`, `en`, `zh` trong `src/i18n/`.

### B. Spring Boot Backend

Backend sử dụng **Modular Monolith**. Các module được tổ chức theo domain nghiệp vụ, có ranh giới trách nhiệm rõ ràng.

Mỗi module quản lý:
- Controller (REST API + validation).
- Service (business logic + transaction boundary).
- Repository (Spring Data JPA).
- Entity & DTO.
- Mapper / Exception / Event (nếu cần).

Không chia thành nhiều Spring Boot application độc lập trong giai đoạn đầu. Khuyến nghị dùng quy ước gói rõ ràng (có thể dùng ArchUnit hoặc Spring Modulith nhẹ ở mức kiểm tra phụ thuộc, không over-engineering).

### C. PostgreSQL

Lưu trữ:
- `users`, `roles`, `user_roles`
- `refresh_tokens`, `verification_tokens`
- `plans`
- `orders`, `payment_transactions`, `webhook_events`
- `subscriptions`
- `entitlements`
- `devices`
- `audit_logs`

Quy ước: Toàn bộ mốc thời gian lưu **`TIMESTAMPTZ` theo UTC**; tiền tệ lưu **`BIGINT`** (đơn vị nhỏ nhất, với VND là đồng nguyên, không dùng `FLOAT`/`DOUBLE`).

### D. SePay

Chịu trách nhiệm:
- Hỗ trợ quy trình thanh toán VietQR.
- Gửi webhook thông báo giao dịch ngay khi có biến động số dư.
- Cung cấp thông tin giao dịch để Backend xác minh.

Backend phải tự xác minh và xử lý thanh toán. Không cho phép Extension hoặc bất kỳ ứng dụng trung gian nào (như MacroDroid) tự xác nhận thanh toán.

---

# 3. BACKEND MODULE DESIGN

## 3.1. Auth Module

Chức năng:
- Đăng ký tài khoản.
- Đăng nhập (kèm đăng ký/liên kết `deviceId`).
- Đăng xuất (thu hồi refresh token của thiết bị hiện tại; tùy chọn đăng xuất tất cả thiết bị).
- Cấp mới Access Token (Refresh Token Rotation + phát hiện tái sử dụng / reuse detection).
- Đổi mật khẩu (tùy chọn thu hồi toàn bộ phiên cũ).
- Quên mật khẩu / Đặt lại mật khẩu (token 1 lần, hash trong DB, TTL 15–30 phút).
- Xác minh email (qua SMTP provider chi phí thấp như Resend/Brevo/AWS SES).

Định hướng:
- Spring Security (stateless filter chain cho `/api/v1/**`).
- JWT (Access Token thời hạn ngắn: 10–15 phút).
- Refresh Token: chuỗi ngẫu nhiên độ entropy cao (≥ 256-bit), **chỉ lưu SHA-256 hash trong DB**, thời hạn 14–30 ngày, liên kết `device_id` (FK tới `devices`), hỗ trợ thu hồi & phát hiện reuse (nếu token đã bị rotate tiếp tục được gửi lên → thu hồi cả token family).
- Password hashing: **Argon2id** (hoặc BCrypt cost ≥ 12). Không lưu mật khẩu dạng plaintext.
- Chuẩn hóa email (trim + lowercase) trước khi lưu và tra cứu.

## 3.2. User Module

Chức năng:
- Xem thông tin cá nhân.
- Cập nhật hồ sơ (`displayName`).
- Xem trạng thái tài khoản (`ACTIVE`, `PENDING_VERIFICATION`, `LOCKED`, `DELETED`).

Thông tin tài khoản: `id`, `email`, `password_hash`, `display_name`, `status`, `email_verified_at`, `created_at`, `updated_at`.

## 3.3. Plan Module & Ma trận Free / Pro *(Đã bổ sung)*

Quản lý các gói sản phẩm. Giá và thời hạn cấu hình từ Backend, không hardcode trong Extension. Lưu **snapshot giá và tên gói** tại thời điểm tạo Order để thay đổi giá không làm sai lệch đơn hàng cũ.

| Plan Code | Thời hạn | Quyền | Giá |
|---|---|---|---|
| `FREE` | Không giới hạn | Basic | 0 VND |
| `PRO_MONTHLY` | 30 ngày | Pro | Cấu hình DB |
| `PRO_YEARLY` | 365 ngày | Pro | Cấu hình DB |

Thông tin Plan: `id`, `code`, `name`, `description`, `price_amount` (`BIGINT`), `currency` (`VND`), `duration_days`, `max_devices`, `features` (`JSONB`), `status` (`ACTIVE`/`INACTIVE`), `created_at`, `updated_at`.

### Ma trận phân tách Free vs Pro *(Cần chốt chính thức ở Phase 0)*

> [!IMPORTANT]
> Hiện tại PolySub v2.1.0 chưa có bất kỳ gate Free/Pro nào. Bảng dưới đây là **đề xuất khởi điểm** — không thay đổi hành vi của tính năng nào cho đến khi chốt:

| Nhóm tính năng | Free (không cần đăng nhập) | Pro (đã đăng nhập) |
|---|---|---|
| Phụ đề song ngữ cơ bản (YouTube & Bilibili) | ✅ | ✅ |
| Dịch Google / Bing / MyMemory | ✅ | ✅ |
| Tra từ ngữ cảnh, TTS, phím tắt UniKey-safe | ✅ | ✅ |
| Từ vựng đã lưu cục bộ | Giới hạn đề xuất (vd: 200 từ) | Đầy đủ (5.000 từ) |
| Hiệu ứng phụ đề | Cơ bản (`none`, `lyric`, `karaoke`) | Toàn bộ 15+ hiệu ứng + box styles + transitions |
| AI Providers (BYOK) & Whisper ASR (BYOK/Local) | Đang mở — cần quyết định giữ Free hay đưa lên Pro | ✅ |
| Lời bài hát đồng bộ + SponsorBlock + Xuất `.SRT`/`.VTT` | Cơ bản | Đầy đủ |
| Số thiết bị đăng nhập đồng thời | 1–2 (hoặc không bắt buộc) | 3–5 thiết bị (cấu hình theo Plan) |
| Cloud Sync *(Post-MVP)* | ❌ | ✅ |

**Quy tắc chuyển tiếp (Downgrade / Grandfathering):** Khi tài khoản hết hạn Pro về Free (hoặc user nâng cấp từ bản v2.1.0 cũ đã chọn hiệu ứng Pro / có > 200 từ), **tuyệt đối không xóa dữ liệu người dùng**. Hệ thống chỉ rơi về hiệu ứng mặc định (`none`) khi render và chuyển danh sách từ vượt hạn sang chế độ **chỉ đọc / cho phép xuất backup**, không cho thêm mới cho đến khi nâng cấp hoặc xóa bớt.

## 3.4. Subscription Module

Quản lý quyền sử dụng dịch vụ theo thời hạn.

Trạng thái:
```text
PENDING
ACTIVE
EXPIRED
CANCELLED
SUSPENDED
```

Quy tắc:
- Subscription chỉ được `ACTIVE` sau khi thanh toán được xác nhận (hoặc Admin cấp thủ công có `audit_log`).
- Không kích hoạt Pro dựa trên thông tin Client gửi lên.
- **Quy tắc gia hạn (Stacking):** Nếu người dùng mua tiếp khi còn subscription `ACTIVE` (`ends_at > now()`), thời hạn mới được cộng nối tiếp từ `ends_at` hiện tại (hoặc tạo bản ghi mới với `starts_at = current.ends_at`).
- Xử lý hết hạn: Có `@Scheduled` job chuyển `ACTIVE` → `EXPIRED`, nhưng **mọi API kiểm tra quyền phải luôn kiểm tra thêm điều kiện `ends_at > now()`** (không phụ thuộc tuyệt đối vào độ trễ của cron).

## 3.5. Payment Module

Đây là module quan trọng nhất trong hệ thống thương mại.

Chức năng:
- Tạo Order (chống spam: giới hạn 1–3 Order `PENDING` đồng thời / user, hoặc tái sử dụng Order `PENDING` cùng `planCode` còn hạn).
- Sinh mã chuyển khoản duy nhất (`transfer_code`) và QR payload (chuỗi VietQR / URL QR).
- Lấy trạng thái Order (chỉ chủ sở hữu).
- Hủy Order đang `PENDING`.
- Nhận & xác minh Webhook từ SePay.
- Lưu trữ raw webhook (`webhook_events`) để đối soát và chống mất dữ liệu.
- Xử lý các ca ngoại lệ thanh toán (thiếu tiền, thừa tiền, chuyển trễ sau khi hết hạn, sai mã đơn, giao dịch tiền ra).
- Tự động hết hạn Order quá `expired_at` (mặc định 15–30 phút).

Trạng thái Order:
```text
PENDING
PAID
EXPIRED
CANCELLED
FAILED
```

Trạng thái đối soát `payment_transactions` *(Mới bổ sung)*:
```text
MATCHED           -- Khớp hoàn toàn, đã cấp Pro
UNDERPAID         -- Chuyển thiếu tiền (không tự cấp Pro, chờ Admin xử lý)
OVERPAID          -- Chuyển thừa tiền (cần chốt chính sách: cấp Pro + cảnh báo hoàn tiền, hay chờ Admin)
LATE_PAYMENT      -- Đúng mã & tiền nhưng Order đã EXPIRED/CANCELLED (chờ Admin duyệt)
UNMATCHED         -- Không tìm thấy mã đơn trong nội dung chuyển khoản
IGNORED_OUTBOUND  -- Giao dịch tiền ra (transferType = "out")
```

**Quy tắc sinh `transfer_code`:**
- Chỉ gồm chữ in hoa ASCII và chữ số, **không có dấu gạch ngang `-` hoặc ký tự đặc biệt** (vì nhiều ngân hàng Việt Nam tự động loại bỏ ký tự đặc biệt khỏi nội dung chuyển khoản).
- Có tiền tố cố định + mã ngẫu nhiên không dễ đoán, tránh ký tự dễ nhầm (`0/O`, `1/I/L` — ví dụ Crockford Base32): `PS7K9M2X4P` (10–12 ký tự).
- Có `UNIQUE` constraint trong DB.

## 3.6. License / Entitlement Module

- Quyền Pro gắn với tài khoản người dùng (không dùng License Key nhập tay trong MVP).
- Backend tính toán và lưu bảng `entitlements` (nguồn từ `subscriptions` hoặc `ADMIN_GRANT`).
- Khi Extension gọi `GET /api/v1/entitlements/me`, Backend trả về:
  - Dữ liệu JSON dễ đọc: `tier` (`FREE`/`PRO`), `status`, `features`, `validUntil`, `maxDevices`, `serverTime`.
  - **Signed Entitlement Token (`token`)**: Chuỗi JWS (ký bằng **Ed25519** hoặc **RS256**) chứa các claim tối thiểu (`sub`, `did`, `tier`, `features`, `iat`, `exp`, `graceUntil`) để Extension xác minh cục bộ bằng **Public Key** nhúng sẵn khi offline.
- Khi tài khoản bị `LOCKED` hoặc `SUSPENDED` hoặc `device` bị thu hồi → từ chối cấp entitlement Pro ngay lập tức.
- Thiết kế mở để sau này có thể bổ sung bảng `license_keys` mà không thay đổi cấu trúc `entitlements`.

## 3.7. Device Module

- Đăng ký thiết bị gắn với tài khoản khi đăng nhập (`deviceId` là UUID v4 được Extension tự sinh và lưu trong `chrome.storage.local` — không thu thập hardware fingerprint).
- Thông tin: `id`, `user_id`, `device_uuid`, `device_name`, `browser_family` (chromium/firefox), `extension_version`, `status` (`ACTIVE`/`REVOKED`), `last_active_at`, `created_at`.
- **Liên kết thu hồi phiên:** Khi thu hồi thiết bị (`DELETE /api/v1/devices/{deviceId}`), trong cùng transaction sẽ **thu hồi toàn bộ `refresh_tokens`** gắn với thiết bị đó.
- Giới hạn thiết bị: Kiểm tra theo `plan.max_devices` (mặc định Free: 2, Pro: 3–5). Nếu vượt giới hạn khi đăng nhập mới → trả HTTP `409 Conflict` kèm mã lỗi `DEVICE_LIMIT_EXCEEDED` và danh sách thiết bị tóm tắt để người dùng chọn gỡ bớt thiết bị cũ.

## 3.8. Admin Module

Chức năng quản trị (bảo vệ bởi role `ROLE_ADMIN`, không tạo Admin Frontend riêng trong MVP — dùng REST API):
- Xem/tìm kiếm danh sách người dùng, khóa/mở khóa tài khoản.
- Xem đơn hàng, giao dịch (`payment_transactions`), raw webhook (`webhook_events`), subscription, entitlement.
- Quản lý Plan (tạo, cập nhật giá/trạng thái — không xóa cứng plan đã có order).
- **Xử lý ngoại lệ thanh toán & cấp/thu hồi Pro thủ công** *(Mới bổ sung)*: duyệt `UNDERPAID`/`LATE_PAYMENT`/`UNMATCHED`, gán giao dịch vào đơn, hoặc gia hạn/thu hồi thủ công — **bắt buộc nhập `reason`** và ghi `audit_logs`.
- Xem Audit Log.

---

# 4. PAYMENT FLOW – SEPAY INTEGRATION

## 4.1. Quy trình tổng thể

```text
USER
 | 1. Chọn gói Pro (trong options.html — tab riêng, không dùng popup.html)
 v
EXTENSION (options.html -> background.js)
 | 2. POST /api/v1/orders { "planCode": "PRO_MONTHLY" }
 v
SPRING BOOT
 | 3. Xác thực JWT, kiểm tra Plan, kiểm tra giới hạn Order PENDING
 | 4. Lưu Order PENDING (snapshot price, transfer_code duy nhất, expired_at = now + 15m)
 | 5. Trả Order + thông tin ngân hàng + chuỗi VietQR (để client vẽ <canvas>)
 v
EXTENSION (options.html)
 | 6. Lưu psPendingOrder, hiển thị QR + countdown + nút copy số tiền/nội dung
 v
BANKING APP
 | 7. User chuyển khoản
 v
SEPAY
 | 8. POST /api/v1/webhooks/sepay (Header: Authorization: Apikey <SECRET>)
 v
SPRING BOOT
 | 9. Xác thực API key (constant-time), lưu raw webhook_events
 | 10. Kiểm tra transferType == "in" (nếu "out" -> IGNORED_OUTBOUND, trả 200)
 | 11. Kiểm tra idempotency theo sepay_transaction_id (nếu trùng -> trả 200)
 | 12. Kiểm tra accountNumber / subAccount
 | 13. Parse transfer_code bằng regex word-boundary từ content/code
 | 14. Khóa Order (SELECT ... FOR UPDATE), kiểm tra PENDING & số tiền
 | 15. Atomic: lưu payment_transactions -> Order PAID -> Subscription -> Entitlement
 | 16. Trả HTTP 200 OK { "success": true }
 v
POSTGRESQL
 ^
 |
EXTENSION (options.html -> background.js)
 | 17. Polling GET /api/v1/orders/{orderId} (mỗi 3–5s, dừng khi khác PENDING hoặc hết giờ)
 |     (Nếu user đóng tab rồi mở lại -> đọc psPendingOrder để check tiếp)
 v
SPRING BOOT
 | 18. Trả PAID + gọi GET /api/v1/entitlements/me
 v
EXTENSION
 | 19. Cập nhật psEntitlement (Signed JWS), phát storage.onChanged -> mở khóa Pro
```

## 4.2. Chi tiết xác thực & Payload SePay Webhook *(Đã chuẩn hóa)*

- **Endpoint:** `POST /api/v1/webhooks/sepay` (không yêu cầu JWT người dùng).
- **Xác thực:** Header `Authorization: Apikey <SEPAY_WEBHOOK_API_KEY>` (chú ý đúng chữ hoa `A`, chữ thường `pikey`, 1 dấu cách). So sánh bằng hàm **constant-time** (`MessageDigest.isEqual`). Sai → trả `401 Unauthorized`.
- **Payload mẫu từ SePay:**
  ```json
  {
    "id": 92704,
    "gateway": "Vietcombank",
    "transactionDate": "2024-07-02 11:08:33",
    "accountNumber": "1017588888",
    "subAccount": "",
    "code": "PS7K9M2X4P",
    "content": "MBVCB.12345.PS7K9M2X4P.CT tu NGUYEN VAN A",
    "transferType": "in",
    "description": "...",
    "transferAmount": 50000,
    "accumulated": 10500000,
    "referenceCode": "FT24012345678"
  }
  ```
- **Lưu ý phản hồi cho SePay:**
  - Luôn trả **HTTP `200 OK`** với body `{"success": true}` trong vòng `< 30s` (mục tiêu `< 500ms`) khi đã nhận và ghi nhận an toàn (kể cả khi trùng lặp, `transferType = "out"`, hoặc `UNMATCHED`/`UNDERPAID`), để tránh SePay retry vô hạn.
  - Chỉ trả `401` khi sai API key và `5xx` khi lỗi hệ thống thực sự (DB down) để SePay retry.
- **Khớp `transfer_code`:** Ưu tiên tìm theo regex word-boundary không phân biệt hoa/thường `(?i)\bPS[0-9A-Z]{8,10}\b` trên `code` trước, sau đó trên `content`.

## 4.3. Atomic payment processing

Trong **một database transaction** (`@Transactional`):
1. Chèn/kiểm tra `payment_transactions` với `UNIQUE (provider, provider_tx_id)` (bắt `DataIntegrityViolationException` nếu race condition đồng thời gửi 2 webhook).
2. Khóa bi quan dòng đơn hàng: `SELECT ... FROM orders WHERE transfer_code = :code FOR UPDATE`.
3. Kiểm tra trạng thái `PENDING` và `expired_at > now()` (nếu không → đánh dấu `LATE_PAYMENT`, không cấp Pro).
4. Kiểm tra `transferAmount`:
   - `transferAmount == order.amount` → `MATCHED`, tiếp tục bước 5.
   - `transferAmount < order.amount` → `UNDERPAID`, lưu `payment_transactions`, **không** cấp Pro, ghi log cảnh báo.
   - `transferAmount > order.amount` → `OVERPAID`, xử lý theo chính sách đã chốt (mặc định MVP: lưu `OVERPAID`, chờ Admin hoặc cấp Pro + log hoàn tiền chênh lệch).
5. Cập nhật `orders.status = 'PAID'`, `orders.paid_at = now()`.
6. Khóa subscription hiện tại của user (hoặc dùng `SELECT ... FOR UPDATE` trên `users.id` để tránh 2 đơn PAID đồng thời cộng chồng sai ngày), tạo/gia hạn `subscriptions`.
7. Cập nhật `entitlements` (cập nhật `valid_until`, `status = 'ACTIVE'`, `version = version + 1`).
8. Ghi `audit_logs`.

---

# 5. DATABASE DESIGN

Sử dụng PostgreSQL. Primary Key thống nhất dùng **UUID** (hoặc **UUIDv7** để tối ưu B-tree index). Quản lý migration bằng **Flyway** tại `src/main/resources/db/migration/` (chuẩn Spring Boot — không để ngoài classpath).

## 5.1. Danh sách bảng

| Table | Chức năng |
|---|---|
| `users` | Tài khoản người dùng (`email` UNIQUE, `status`, `email_verified_at`) |
| `roles` | Vai trò (`ROLE_USER`, `ROLE_ADMIN`) |
| `user_roles` | Bảng nối phân quyền |
| `devices` | Thiết bị đăng nhập (`UNIQUE (user_id, device_uuid)`) |
| `refresh_tokens` | SHA-256 hash của refresh token, gắn `device_id`, `family_id`, `revoked_at` |
| `verification_tokens` | *(Mới)* Token xác minh email / đặt lại mật khẩu (hash, `type`, `expires_at`, `used_at`) |
| `plans` | Gói dịch vụ (`code` UNIQUE, `price_amount` BIGINT, `duration_days`, `max_devices`, `features` JSONB) |
| `orders` | Đơn hàng (`order_code` UNIQUE, `transfer_code` UNIQUE, snapshot `plan_name`/`amount`/`duration_days`, `expired_at`) |
| `webhook_events` | *(Mới)* Raw webhook từ SePay để audit & đối soát (`provider_event_id`, `payload` JSONB, `processing_status`) |
| `payment_transactions` | Giao dịch đã phân tích (`UNIQUE (provider, provider_tx_id)`, `reconciliation_status`, `order_id` nullable) |
| `subscriptions` | Đăng ký dịch vụ (`user_id`, `plan_id`, `order_id`, `starts_at`, `ends_at`, `status`) |
| `entitlements` | Quyền sử dụng hiện hành (`user_id` UNIQUE, `plan_id`, `status`, `valid_until`, `features` JSONB) |
| `audit_logs` | Nhật ký hệ thống (`actor_id`, `actor_type`, `action`, `target_type`, `target_id`, `reason`, `metadata` JSONB) |

## 5.2. Quan hệ cơ bản

```text
users
  |
  +---- user_roles ---- roles
  +---- devices
  |       +---- refresh_tokens
  +---- verification_tokens
  +---- orders ---- plans
  |       +---- payment_transactions (nullable order_id)
  +---- subscriptions ---- plans / orders
  +---- entitlements (1:1 active snapshot per user)
  +---- audit_logs

webhook_events (độc lập, tham chiếu mềm tới payment_transactions)
```

Yêu cầu:
- Mọi bảng đều có `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` và `updated_at` cho bảng có cập nhật.
- Không sửa schema production thủ công; mọi thay đổi qua Flyway script (`V1__init.sql`, `V2__...`).
- Có index cho các cột hay lọc/join: `orders(user_id, status)`, `orders(status, expired_at)`, `subscriptions(user_id, status, ends_at)`, `refresh_tokens(family_id)`, `payment_transactions(reconciliation_status)`.

---

# 6. API DESIGN *(Đã khử trùng lặp)*

Base URL: `/api/v1`  
Định dạng response chuẩn hóa (ví dụ `{"data": ..., "meta": {"requestId": "..."}}` và lỗi theo **RFC 9457 Problem Details** `application/problem+json` hoặc cấu trúc `{"error": {"code": "...", "message": "...", "requestId": "..."}}`).

> Đã loại bỏ các endpoint trùng lặp từ v1.0 (`/users/me/subscription` gộp vào `/subscriptions/me`, `/users/me/entitlements` gộp vào `/entitlements/me`).

## Authentication
```text
POST   /auth/register
POST   /auth/login
POST   /auth/refresh
POST   /auth/logout
POST   /auth/logout-all
POST   /auth/change-password
POST   /auth/forgot-password
POST   /auth/reset-password
POST   /auth/verify-email
```

## User
```text
GET    /users/me
PATCH  /users/me
```

## Plans
```text
GET    /plans
GET    /plans/{planCode}
```

## Orders
```text
POST   /orders
GET    /orders
GET    /orders/{orderId}
POST   /orders/{orderId}/cancel
```

## Subscription
```text
GET    /subscriptions/me
GET    /subscriptions/me/history
```

## License / Entitlement
```text
GET    /entitlements/me          # Trả JSON quyền + Signed JWS Token
```

## Devices
```text
GET    /devices
DELETE /devices/{deviceId}       # Thu hồi thiết bị + toàn bộ refresh token của thiết bị đó
```
*(Đăng ký/cập nhật thiết bị thực hiện tự động trong `POST /auth/login` và cập nhật `last_active_at` khi `POST /auth/refresh` hoặc `GET /entitlements/me`.)*

## Webhook
```text
POST   /webhooks/sepay
```

## Admin (`ROLE_ADMIN`)
```text
GET    /admin/users
PATCH  /admin/users/{userId}/status
GET    /admin/orders
GET    /admin/payments
POST   /admin/payments/{paymentId}/resolve     # Gán giao dịch / xử lý UNDERPAID, LATE_PAYMENT, UNMATCHED
GET    /admin/subscriptions
POST   /admin/entitlements/grant               # Cấp/gia hạn thủ công (bắt buộc reason)
POST   /admin/entitlements/revoke              # Thu hồi thủ công (bắt buộc reason)
GET    /admin/plans
POST   /admin/plans
PATCH  /admin/plans/{planId}
GET    /admin/audit-logs
```

---

# 7. TECHNOLOGY STACK

| Technology | Version / Note | Purpose |
|---|---|---|
| **Java** | **25 LTS** (class file v69) | Programming language |
| **Spring Boot** | **4.0+** (Spring Framework 7.0.1+) | Backend framework (hỗ trợ first-class Java 25; lưu ý Spring Boot 3.x đã hết hạn OSS) |
| **Spring Security** | Đi kèm Spring Boot 4.x | Authentication / Authorization |
| **Spring Data JPA** | Đi kèm Spring Boot 4.x | Database access |
| **Spring Boot Actuator** | Đi kèm Spring Boot 4.x | `/actuator/health` (chỉ nội bộ Docker) |
| **PostgreSQL** | 16 hoặc 17 LTS | Primary database |
| **Flyway** | Tương thích PostgreSQL & Boot 4.x | Database migration |
| **JWT / JWS** | `nimbus-jose-jwt` hoặc `jjwt` | Access Token & Signed Entitlement Token (Ed25519/RS256) |
| **Password Hashing** | Argon2id (`bouncycastle`) hoặc BCrypt | Password hashing |
| **Rate Limiting** | Bucket4j (in-memory) + Nginx `limit_req` | Chống brute-force & spam (không cần Redis) |
| **Build Tool** | Maven (hoặc Gradle) + Wrapper | Lưu ý Lombok ≥ 1.18.36, Mockito/Byte Buddy tương thích Java 25 |
| **Testing** | JUnit 5, Spring Boot Test, **Testcontainers** | Unit & Integration test chạy trên PostgreSQL thật |
| **Docker / Compose** | Docker Engine + Compose v2 | Local / Production deployment |
| **Nginx** | Alpine stable | Reverse proxy |
| **Cloudflare** | DNS / HTTPS / Proxy (Flexible **tắt**, dùng **Full (Strict)**) | Edge protection & SSL |
| **SePay** | VietQR + Webhook | Payment integration |

Không sử dụng trong MVP: Kubernetes, Kafka, RabbitMQ, Elasticsearch, Redis, Microservices, AI inference server, Whisper server.

---

# 8. DEPLOYMENT ARCHITECTURE

## 8.1. Local Development

Môi trường: Windows 11 + Docker Desktop.
- PostgreSQL chạy bằng `docker-compose.local.yml`.
- Spring Boot chạy trực tiếp trên Windows (`localhost:8080`, profile `local`, `-Duser.timezone=UTC`) hoặc trong Docker.
- Chrome Extension build bằng `npm run build:dev` (trỏ `__POLYSUB_API_BASE__` về `http://localhost:8080`).
- Webhook testing: Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:8080`) hoặc ngrok.

## 8.2. Production VPS

```text
INTERNET -> CLOUDFLARE (Full Strict) -> NGINX (443) -> SPRING BOOT (:8080) -> POSTGRESQL (:5432, internal network)
```

Yêu cầu bổ sung:
- Ubuntu 24.04 LTS, 2 vCPU, 4 GB RAM, 50 GB NVMe (Vietnam / Singapore).
- Firewall (UFW): chỉ mở `22` (SSH key only), `80`, `443`. **Không** public `:5432` và `:8080` ra ngoài.
- Nginx cấu hình `set_real_ip_from` cho dải IP Cloudflare và dùng `CF-Connecting-IP` làm khóa rate limit.
- **Không** expose `/actuator/**` ra Internet (chỉ mở cho Docker healthcheck bên trong).
- Spring Boot bật **graceful shutdown** (`server.shutdown=graceful`).
- **Scheduled Jobs (`@Scheduled`):** Hết hạn `orders` quá `expired_at`, hết hạn `subscriptions`, dọn `refresh_tokens` & `verification_tokens` cũ, dọn `webhook_events` quá hạn lưu giữ.
- **Backup Database Off-site:** Cron chạy `pg_dump --format=custom` hàng ngày, nén + mã hóa, đẩy ra bộ nhớ ngoài VPS (ví dụ Cloudflare R2 / Backblaze B2 / S3) và kiểm thử phục hồi định kỳ (không chỉ lưu trên cùng ổ đĩa VPS).
- **Log Rotation:** Cấu hình Docker logging driver (`json-file` với `max-size`, `max-file`) và structured JSON logs kèm `requestId`.
- **Không** commit `.env` chứa secret vào Git.

## 8.3. Ước tính chi phí vận hành MVP

- **VPS (2 vCPU, 4 GB RAM, 50 GB NVMe):** khoảng 170.000–250.000 VND/tháng.
- **Domain:** theo nhà cung cấp và chu kỳ đăng ký.
- **Cloudflare DNS/Proxy & Off-site Backup (R2/Backblaze B2):** có thể tận dụng gói miễn phí ở quy mô ban đầu.
- **SePay:** theo gói và biểu phí thực tế.
- **Email (SMTP/API):** bắt đầu với gói miễn phí/chi phí thấp (Resend, Brevo, AWS SES).

*(Các mức giá chỉ mang tính lập ngân sách, cần xác minh lại trước khi mua.)*

---

# 9. SECURITY REQUIREMENTS

1. Mật khẩu hash bằng Argon2id (hoặc BCrypt ≥ 12).
2. JWT Access Token thời hạn ngắn (10–15 phút).
3. Refresh Token chỉ lưu SHA-256 hash, hỗ trợ rotation, reuse detection và thu hồi theo thiết bị.
4. Phân quyền theo Role (`ROLE_USER`, `ROLE_ADMIN`).
5. CORS whitelist nghiêm ngặt đúng `chrome-extension://<EXTENSION_ID>` (prod + dev) và `moz-extension://<ID>` nếu hỗ trợ Firefox; **không** dùng `*` với credentials.
6. Kiểm tra quyền sở hữu Order, Device, Subscription ở mọi endpoint.
7. Cô lập token trong Extension: chỉ `background.js` (và `isExtensionPageSender`) thao tác auth/payment; `content.js` không có quyền đọc token; `Backup/Restore` loại trừ hoàn toàn các key auth/entitlement.
8. Không để lộ secret hay private key ký JWS trong Extension.
9. Xác minh SePay webhook bằng `Authorization: Apikey <KEY>` (constant-time) + kiểm tra `transferType == "in"` + `accountNumber` + `amount`.
10. Idempotency & pessimistic locking cho xử lý thanh toán.
11. Rate limit 2 tầng (Nginx + Bucket4j) cho `/auth/login`, `/auth/register`, `/auth/forgot-password`, `POST /orders`.
12. Validate toàn bộ request DTO (`jakarta.validation`), giới hạn kích thước body ở Nginx.
13. Không log password, JWT, refresh token, API key, hay raw header `Authorization`.
14. Audit Log bắt buộc `reason` cho mọi thao tác thủ công của Admin.
15. Backup DB off-site và kiểm thử restore trước khi go-live.
16. Thu hồi quyền tức thì khi tài khoản bị khóa hoặc subscription hết hạn.

---

# 10. REPOSITORY & PROJECT STRUCTURE *(Đã cập nhật)*

Hiện tại `PolySub-chromium` đang đặt toàn bộ mã nguồn extension ngay ở **thư mục gốc** (kèm `package.json`, `.github/workflows/extension.yml`, nhánh `develop`/`main`, giấy phép **MIT**). Có 2 phương án tổ chức:

### Phương án A — Tách 2 Repository *(Khuyến nghị cho MVP)*
- Repo 1: `PolySub-chromium` (giữ nguyên 100% cấu trúc, CI/CD, E2E, `git blame` hiện tại; có thể giữ open-source hoặc đổi license riêng).
- Repo 2: `polysub-backend` (private repo — chứa Spring Boot Backend, Flyway migrations, Docker Compose, Nginx config, tài liệu API/ops).

### Phương án B — Monorepo `PolySub/`
- Di chuyển extension vào `extension/` và backend vào `backend/`. **Lưu ý:** Cần cập nhật lại toàn bộ đường dẫn trong `.github/workflows/extension.yml`, `working-directory`, và scripts liên quan.

Cấu trúc thư mục đề xuất cho `polysub-backend` (hoặc `backend/`):

```text
polysub-backend/
├── src/
│   ├── main/
│   │   ├── java/com/polysub/api/
│   │   │   ├── auth/
│   │   │   ├── user/
│   │   │   ├── plan/
│   │   │   ├── payment/
│   │   │   ├── subscription/
│   │   │   ├── entitlement/
│   │   │   ├── device/
│   │   │   ├── admin/
│   │   │   └── common/          # config, security, exception, time, audit, response
│   │   └── resources/
│   │       ├── application.yml
│   │       ├── application-local.yml
│   │       ├── application-prod.yml
│   │       └── db/migration/    # Flyway SQL migrations (V1__init.sql, ...)
│   └── test/
├── deployment/
│   ├── docker-compose.yml
│   ├── docker-compose.local.yml
│   ├── nginx/
│   ├── scripts/                 # backup-db.sh, restore-db.sh
│   └── .env.example
├── docs/
│   ├── architecture/
│   ├── database/
│   ├── api/                     # OpenAPI 3.1 / Swagger
│   └── deployment/
├── Dockerfile
├── pom.xml
└── mvnw
```

---

# 11. COMPLIANCE & LEGAL PRE-RELEASE GATES *(Mới bổ sung)*

Trước khi công bố thương mại trên Chrome Web Store (CWS) hoặc mở bán công khai, bắt buộc hoàn tất:

1. **Xử lý bản quyền 2 file từ điển IPA (`THIRD_PARTY_NOTICES.txt`):**
   - `assets/ipa/ipa-en-gb.tsv.gz` có nguồn `ipacards` (**GPL-3.0**) và `FrequencyWords` (**CC BY-SA 4.0**).
   - `assets/ipa/ipa-en.tsv.gz` có nguồn `cmudict-ipa` + `FrequencyWords` (**CC BY-SA 4.0**).
   - Cần quyết định: thay thế bằng dữ liệu có giấy phép thương mại rõ ràng (MIT/BSD/Public Domain), tuân thủ đầy đủ nghĩa vụ phân phối nguồn, hoặc tạm tắt gói IPA offline trên bản phát hành cửa hàng.
2. **Chiến lược giấy phép mã nguồn (`LICENSE`):**
   - `PolySub-chromium` hiện đang dùng **MIT License**. Xác nhận mô hình (giữ client MIT + backend proprietary, hay đóng nguồn cả 2).
3. **Cập nhật `PRIVACY.txt` & Chính sách CWS:**
   - Bổ sung mục thu thập dữ liệu Backend (email, mật khẩu hash, UUID thiết bị, phiên bản extension, lịch sử đơn hàng, địa chỉ IP).
   - Công bố trang Privacy Policy, Terms of Service, và chính sách hoàn tiền trên domain chính thức.
   - Hoàn thiện khai báo Data Disclosure trong Chrome Web Store Developer Dashboard.

---

# 12. IMPLEMENTATION ROADMAP

Không triển khai toàn bộ cùng một lúc.

- **Phase 0 – Architecture & Planning**
  - Chốt 7 quyết định mở ở Mục 16 (repo layout, Free/Pro matrix, `host_permissions`, `OVERPAID`, license IPA, v.v.).
  - Deliverables: `SYSTEM_ARCHITECTURE_SPEC.md` (file này), `DATABASE_ERD.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `IMPLEMENTATION_PLAN.md`.
- **Phase 1 – Backend Foundation**
  - Khởi tạo Spring Boot 4.x (Java 25 LTS), PostgreSQL (Docker Compose), Flyway, Spring Security (CORS + stateless), Global Exception Handler, Response Format, Actuator healthcheck, Testcontainers setup.
- **Phase 2 – Authentication, User & Device Link**
  - Register, Login (kèm đăng ký thiết bị), JWT, Refresh Token Rotation + reuse detection, Logout / Logout-all, User Profile, RBAC, Rate Limiting, Email verification / Forgot password.
- **Phase 3 – Plan, Subscription & Entitlement**
  - Plan CRUD/query, Subscription lifecycle + stacking, Signed Entitlement JWS (Ed25519/RS256), `@Scheduled` expiration job.
- **Phase 4 – Payment & SePay**
  - Order creation + chống spam, VietQR payload + `transfer_code`, SePay Webhook (`Apikey`, `transferType = "in"`, `webhook_events`), atomic processing + idempotency + các ca ngoại lệ (`UNDERPAID`, `OVERPAID`, `LATE_PAYMENT`, `UNMATCHED`), Admin resolve APIs.
- **Phase 5 – Device Management & Admin**
  - Danh sách/thu hồi thiết bị (kèm thu hồi refresh token), giới hạn `max_devices`, Admin query + manual grant/revoke + Audit Logs.
- **Phase 6 – Extension Integration (`PolySub-chromium`)**
  - Bổ sung build-time API URL config (`scripts/build.mjs`), tách storage keys auth/entitlement ngoài `ALLOWED_BACKUP_KEYS`, HTTP client + single-flight refresh lock trong `background.js`, xác minh JWS offline + grace period, tab **Tài khoản & Nâng cấp Pro** trong `options.html` (kèm QR `<canvas>` + polling + `psPendingOrder`), badge gọn trong `popup.html`, i18n `vi`/`en`/`zh`, feature gating + downgrade gracefully. Đảm bảo `npm test` (kể cả `check-boundaries.mjs`) và E2E pass 100%.
- **Phase 7 – Testing, Security Audit & Legal Check**
  - Unit + Integration (Testcontainers) + Webhook chaos tests + Extension E2E + hoàn tất Mục 11 (IPA license, `PRIVACY.txt`).
- **Phase 8 – Production Deployment**
  - VPS Ubuntu 24.04, UFW, Cloudflare Full (Strict), Nginx, Docker Compose, off-site PostgreSQL backup + test restore, kiểm thử webhook production & giao dịch thật.

---

# 13. TESTING SCENARIOS

Tối thiểu phải có test tự động cho:

| Scenario | Expected Result |
|---|---|
| Đăng ký tài khoản hợp lệ | `201 Created`, email được chuẩn hóa lowercase |
| Email đã tồn tại (kể cả khác hoa/thường) | `409 Conflict` |
| Login sai mật khẩu | `401 Unauthorized` (kích hoạt rate limit khi vượt ngưỡng) |
| Access Token hết hạn | `401 Unauthorized` |
| Refresh Token rotation & reuse token cũ | Thu hồi toàn bộ token family, trả `401` |
| Thu hồi thiết bị | Thiết bị `REVOKED`, refresh token của thiết bị đó bị từ chối |
| Device vượt `max_devices` | `409 Conflict` (`DEVICE_LIMIT_EXCEEDED`) + danh sách thiết bị |
| Tạo Order hợp lệ | `201 Created`, `PENDING`, snapshot giá đúng |
| Spam tạo nhiều Order `PENDING` | Reject hoặc tái sử dụng Order còn hạn |
| Webhook sai `Authorization: Apikey` | `401 Unauthorized` |
| Webhook `transferType = "out"` | Lưu `IGNORED_OUTBOUND`, trả `200`, không cấp Pro |
| Thanh toán đúng số tiền & mã đơn | `PAID`, tạo/gia hạn Subscription, cập nhật Entitlement, trả `200` |
| Thanh toán khi còn hạn Pro | Cộng nối tiếp thời hạn vào `ends_at` hiện tại |
| Thanh toán thiếu tiền (`UNDERPAID`) | Không cấp Pro, lưu `UNDERPAID`, trả `200` |
| Thanh toán thừa tiền (`OVERPAID`) | Xử lý đúng chính sách đã chốt, ghi `OVERPAID`, trả `200` |
| Webhook trùng / 2 webhook gửi song song | Không cấp Pro lần hai, trả `200` |
| Sai mã đơn (`UNMATCHED`) | Không cấp Pro, lưu `UNMATCHED`, trả `200` |
| Chuyển tiền sau khi Order hết hạn (`LATE_PAYMENT`) | Không cấp Pro, lưu `LATE_PAYMENT`, trả `200` |
| User không sở hữu Order | `403 Forbidden` hoặc `404 Not Found` |
| Subscription hết hạn (kể cả trước khi cron chạy) | `GET /entitlements/me` trả `FREE` |
| Extension: Content script đọc/sửa auth hoặc entitlement | Bị `sender-auth.js` / `storage-coordinator.js` từ chối |
| Extension: Xuất/nhập Backup | Không xuất token; import file sửa `isPro` bị bỏ qua |
| Extension: 5 request gặp `401` đồng thời | Chỉ gửi **1** request `/auth/refresh` (single-flight) |
| Extension: Downgrade từ Pro về Free | Không xóa từ vựng, không crash, rơi về hiệu ứng mặc định |

---

# 14. IMPORTANT ARCHITECTURAL DECISIONS

Không được tự ý thay đổi 12 quyết định sau nếu chưa trình bày lý do và xin xác nhận:

1. Giữ Extension là Client-side application.
2. Không xây dựng AI/Whisper Server.
3. Backend sử dụng Spring Boot.
4. Database sử dụng PostgreSQL.
5. Kiến trúc Backend là Modular Monolith.
6. Triển khai bằng Docker Compose.
7. Không dùng Microservices trong MVP.
8. Không bắt buộc Redis.
9. Thanh toán qua QR và xác nhận bằng SePay Webhook.
10. Backend là nguồn dữ liệu chính thức về quyền Pro.
11. Người dùng ưu tiên đăng nhập tài khoản thay vì nhập License Key thủ công.
12. Phải hỗ trợ Local Development trước Production VPS.

---

# 15. INSTRUCTIONS FOR AI AGENT

Khi tiếp tục từ Phase 0 sang triển khai:
- Không over-engineering, không tự ý thêm công nghệ ngoài Mục 7.
- Chỉ bắt đầu viết code sau khi hoàn thành tài liệu thiết kế chi tiết (`DATABASE_ERD.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `IMPLEMENTATION_PLAN.md`) và nhận xác nhận các quyết định mở ở Mục 16.
- Không bỏ qua bảo mật thanh toán, không tin tưởng trạng thái Pro từ Extension, không hardcode secret.
- Không sửa các chức năng đang hoạt động của Extension không liên quan; luôn đảm bảo `npm test` (build + `check-boundaries.mjs` + unit/integration/security tests) pass.
- Mỗi Phase phải có tiêu chí nghiệm thu rõ ràng, báo cáo file đã tạo/sửa, test đã chạy và kết quả thực tế.

---

# 16. OPEN DECISIONS (CẦN XÁC NHẬN TRƯỚC KHI CODE) *(Mới bổ sung)*

1. **Cấu trúc Repository:** Chọn **Phương án A** (tách repo `polysub-backend` riêng — khuyến nghị) hay **Phương án B** (gộp monorepo `PolySub/` và sửa CI)?
2. **Ma trận Free vs Pro:** Chốt danh sách tính năng chính xác nằm ở Free vs Pro (đặc biệt: AI BYOK providers, Whisper ASR, số lượng từ vựng giới hạn, danh sách hiệu ứng, và `max_devices`).
3. **Permission `manifest.json`:** Thêm domain API vào `host_permissions` (nâng ngưỡng test `<= 6` lên `7`) hay để `optional_host_permissions` (xin quyền khi user bấm Đăng nhập)?
4. **Chính sách `OVERPAID`:** Khi khách chuyển thừa tiền, tự động cấp Pro + đánh dấu chờ hoàn tiền chênh lệch, hay giữ nguyên trạng thái chờ Admin duyệt?
5. **Xác minh Email:** Cho phép đăng nhập/dùng ngay rồi nhắc xác minh email, hay bắt buộc xác minh email mới được mua Pro / đăng nhập?
6. **Chính sách `restrictCloud` khi đã đăng nhập:** Khi user Pro bật Ollama/local mode (`allowCloudForLocal = false`), có cho phép Extension gọi Backend định kỳ để làm mới Signed Entitlement hay chỉ gia hạn khi user bấm thủ công?
7. **Bản quyền IPA & License:** Kế hoạch xử lý 2 file từ điển IPA (`GPL-3.0` / `CC BY-SA 4.0`) và giấy phép repo (`MIT` vs proprietary) trước khi phát hành thương mại.
