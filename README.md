# Ecommerce API NestJS

Hệ thống REST API cho sàn thương mại điện tử đa người bán (Multi-vendor E-commerce), xây dựng với **NestJS 11**, **TypeScript**, **PostgreSQL 16**, **Prisma ORM 6** và **Zod (`nestjs-zod`)**.

---

## Tổng quan & Trạng thái tính năng

Hệ thống phục vụ 3 vai trò chính (**Admin**, **Seller**, **Client**) và được triển khai tăng dần theo từng phân hệ nghiệp vụ.

### Đã hoàn thành

- **Authentication & Security (`/api/v1/auth`)**: Đăng ký xác thực OTP qua email, đăng nhập/đăng xuất gắn với thiết bị (`Device`), Refresh Token Rotation, quên mật khẩu, đăng nhập Google OAuth 2.0 và xác thực 2 yếu tố (2FA TOTP).
- **Dynamic RBAC (`/api/v1/roles`, `/api/v1/permissions`)**: Kiểm tra quyền tự động theo cặp `(path, method)` truy vấn trực tiếp từ PostgreSQL cho mọi route bảo vệ; hỗ trợ CLI `npm run permissions:sync` để đồng bộ danh mục quyền từ controller vào DB và gán cho vai trò `ADMIN`.
- **Hồ sơ & Quản lý người dùng (`/api/v1/profile`, `/api/v1/users`)**: Tự cập nhật hồ sơ, đổi mật khẩu, quản trị người dùng với bảo vệ phân cấp vai trò và thu hồi phiên đăng nhập tức thời khi đổi mật khẩu hoặc vô hiệu hóa tài khoản.
- **Đa ngôn ngữ i18n (`/api/v1/languages`)**: Quản lý danh mục ngôn ngữ, phân giải ngôn ngữ theo query `?lang=` hoặc header `Accept-Language` (`nestjs-i18n`), hỗ trợ lấy toàn bộ bản dịch bằng `lang=all`.
- **Media Upload (`/api/v1/media`)**: Upload nhiều ảnh qua Multer (tối đa 5 file x 5MB), hỗ trợ AWS S3 (buffer upload và Presigned PUT URL) kèm cơ chế tự động fallback về lưu trữ cục bộ (`upload/`) và phục vụ ảnh tĩnh an toàn.
- **Catalog nền tảng (`/api/v1/brands`, `/api/v1/brand-translations`, `/api/v1/categories`, `/api/v1/category-translations`)**: Quản lý thương hiệu, cây danh mục 2 cấp và bản dịch đa ngôn ngữ với xóa mềm theo chuỗi trong giao dịch (`$transaction`).
- **Sản phẩm, Biến thể & Bản dịch (`/api/v1/products`, `/api/v1/manage-product/products`, `/api/v1/product-translations`)**: Storefront công khai hỗ trợ tìm kiếm đa ngôn ngữ, lọc theo thương hiệu/danh mục/khoảng giá/gian hàng và sắp xếp (`createdAt`, `price`, `sale`); khu vực quản trị RBAC xác minh quyền sở hữu gian hàng trực tiếp từ DB, đối chiếu tổ hợp `variants` <-> `SKU`, khóa dòng `FOR UPDATE` cùng đồng bộ 3 nhánh bảo toàn `sku.id`, xóa mềm theo chuỗi 3 bước trong `$transaction` và CRUD bản dịch sản phẩm đa ngôn ngữ.
- **Giỏ hàng đa gian hàng (`/api/v1/cart`)**: 4 endpoint bảo vệ bởi Dynamic RBAC (`CART`), phân trang 2 bước gom nhóm theo Shop (`MAX_CART_PAGE`, cắt PII 2 lớp, hỗ trợ `?lang=`), khóa đồng thời thống nhất `pg_advisory_xact_lock` theo `userId` cho cả thêm/sửa/xóa, chống tự mua sản phẩm của chính gian hàng mình, ràng buộc đổi SKU cùng `Product` kèm Auto-Merge nguyên tử (`ORDER BY id ASC FOR UPDATE`) và xóa chọn lọc hàng loạt an toàn BOLA.
- **Đơn hàng đa gian hàng & Quản lý vận hành (`/api/v1/orders`, `/api/v1/manage-orders`)**: 7 endpoint bảo vệ bởi Dynamic RBAC (`ORDERS`: 4, `MANAGE-ORDERS`: 3) kèm 4 B-tree index tối ưu truy vấn; Checkout đa gian hàng nguyên tử trong `$transaction` (dùng chung khóa `pg_advisory_xact_lock` theo `userId` với giỏ hàng, trừ `SKU.stock` tuần tự theo `skuId ASC` chống oversell/deadlock và rollback toàn phần khi thiếu hàng, đóng băng `ProductSKUSnapshot` bất biến, dedupe `_OrderToProduct` và xóa chọn lọc `CartItem`), hủy phiên `PENDING_PAYMENT` đồng bộ (`Payment = FAILED` + hoàn kho theo khóa 1 chiều `Payment -> Orders ASC`), cùng API quản trị cho Seller/Admin xác minh quyền `ADMIN` trực tiếp từ DB, chống lộ tồn tại đơn hàng (`404` kể cả khi `shopId = null`) và khóa chặt ma trận chuyển trạng thái (`PENDING_PICKUP -> PENDING_DELIVERY -> DELIVERED -> RETURNED`, hủy đơn lẻ `PENDING_PICKUP` giữ nguyên `Payment = SUCCESS`).

### Dự kiến triển khai tiếp theo

- **Thanh toán QR Code Online**: `Payment`, đối soát webhook giao dịch ngân hàng (`PaymentTransaction`).
- **Đánh giá, Giao tiếp Realtime & Tác vụ định kỳ**: `Review`, `ReviewMedia`, chat/thông báo qua WebSocket (`Message`, `Websocket`) và Cron Job dọn token/OTP hết hạn.

---

## Tech Stack

| Thành phần | Công nghệ sử dụng |
|---|---|
| **Framework** | NestJS v11 (Node.js + TypeScript 5.7) |
| **Database** | PostgreSQL 16 (Docker Compose) |
| **ORM** | Prisma ORM v6 + `prisma-json-types-generator` |
| **Validation & Serialization** | Zod + `nestjs-zod` v5 |
| **Authentication & Security** | `@nestjs/jwt` v11, `bcrypt`, `otpauth` (TOTP), `googleapis` (OAuth 2.0), `helmet` |
| **Email & Storage** | Resend (OTP email), AWS S3 SDK v3 (với fallback đĩa cục bộ) |
| **Internationalization** | `nestjs-i18n` |
| **API Documentation** | Swagger / OpenAPI (`@nestjs/swagger` + `cleanupOpenApiDoc`) |
| **Testing & Quality** | Jest, Supertest, ESLint v9, Prettier |

---

## Cấu trúc thư mục

```text
Ecommerce-API-NestJS/
├── docker-compose.yml              # Khởi chạy PostgreSQL 16 cục bộ
├── .env.example                    # Mẫu biến môi trường
├── prisma/
│   ├── schema.prisma               # Định nghĩa 24 model và 6 enum
│   ├── migrations/                 # Lịch sử migration SQL (kèm 8 Partial Unique Indexes)
│   ├── seed.ts                     # System Seed (mọi môi trường): 3 role, Admin và 2 ngôn ngữ (en, vi)
│   ├── seed-dev.ts                 # Dev Catalog Seed CLI (chỉ non-production, hỗ trợ --reset)
│   └── seeds/                      # Fixture Catalog, Zod/SKU validator và engine seed idempotent
├── scripts/
│   └── sync-permissions.ts         # CLI đồng bộ route bảo vệ vào bảng Permission và gán cho ADMIN
├── src/
│   ├── main.ts                     # Bootstrap ứng dụng, Helmet, CORS, Global Prefix, Swagger
│   ├── app.module.ts               # Root module, đăng ký I18n, Global Pipe/Interceptors/Filter/Guard
│   ├── app.controller.ts           # Health check (GET /api/v1/health)
│   ├── common/                     # Thành phần tầng HTTP (decorators, guards, filters, interceptors)
│   ├── i18n/                       # Tài nguyên đa ngôn ngữ (en, vi)
│   ├── shared/                     # Global SharedModule (config, constants, DTO/model/repo/service dùng chung)
│   └── modules/                    # Các feature module độc lập
│       ├── auth/
│       ├── brand/
│       ├── brand-translation/
│       ├── cart/
│       ├── category/
│       ├── category-translation/
│       ├── languages/
│       ├── media/
│       ├── order/
│       ├── permissions/
│       ├── product/
│       ├── product-translation/
│       ├── profile/
│       ├── roles/
│       └── user/
└── test/                           # Bộ kiểm thử End-to-End (Supertest)
```

---

## Hướng dẫn cài đặt & Chạy dự án (Quick Start)

### 1. Yêu cầu môi trường

- **Node.js**: `>= 20.x` (khuyến nghị `v22` hoặc `v24 LTS`)
- **npm**: `>= 10.x`
- **Docker** và **Docker Compose**

### 2. Thiết lập biến môi trường

Sao chép file mẫu [.env.example](.env.example) thành `.env` và điền các giá trị cần thiết:

```bash
cp .env.example .env
```

#### Biến lõi & Bảo mật

| Biến | Bắt buộc | Mô tả | Mặc định |
|---|---|---|---|
| `NODE_ENV` | Không | Môi trường chạy (`development`, `production`, `test`) | `development` |
| `PORT` | Không | Cổng HTTP Server | `3000` |
| `APP_NAME` | Không | Tên hiển thị trên Swagger, email và healthcheck | `Ecommerce API NestJS` |
| `API_PREFIX` | Không | Tiền tố chung cho toàn bộ API routes | `api/v1` |
| `DATABASE_URL` | **Có** | Chuỗi kết nối Prisma tới PostgreSQL | — |
| `ACCESS_TOKEN_SECRET` | **Có** | Khóa ký Access Token (tối thiểu 16 ký tự) | — |
| `ACCESS_TOKEN_EXPIRES_IN` | Không | Thời hạn Access Token | `15m` |
| `REFRESH_TOKEN_SECRET` | **Có** | Khóa ký Refresh Token (tối thiểu 16 ký tự) | — |
| `REFRESH_TOKEN_EXPIRES_IN` | Không | Thời hạn Refresh Token | `7d` |
| `OTP_EXPIRES_IN` | Không | Thời hạn mã OTP | `5m` |
| `PREFIX_STATIC_ENDPOINT` | Không | URL gốc phục vụ ảnh lưu cục bộ | `http://localhost:3000/api/v1/media/static` |

#### Biến khởi tạo Seed & PostgreSQL Docker

| Biến | Mô tả | Mặc định |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Cấu hình PostgreSQL container trong `docker-compose.yml` | `postgres` / `postgres` / `ecommerce_db` / `5432` |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_PHONE_NUMBER` | Thông tin tài khoản quản trị mặc định tạo bởi `prisma:seed` | `Admin` / `admin@ecommerce.local` / `Admin@123456` / `0900000000` |
| `DEV_SEED_PASSWORD` | Mật khẩu dùng chung cho 4 tài khoản dev tạo bởi `prisma:seed:dev` (tùy chọn) | `Dev@123456` |

#### Biến tích hợp tùy chọn (có cơ chế fallback ở môi trường local)

| Biến | Hành vi khi để trống |
|---|---|
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Tự động ghi mã OTP ra console log để phục vụ phát triển cục bộ thay vì gọi Resend API. |
| `S3_BUCKET_NAME`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Endpoint upload ảnh tự động lưu xuống thư mục cục bộ `upload/`; endpoint presigned URL trả về `503 Error.S3NotConfigured`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_CLIENT_REDIRECT_URI` | Dùng cho luồng đăng nhập Google OAuth 2.0 và điều hướng về ứng dụng Frontend. |

### 3. Khởi chạy Database, Migration, Seed và Đồng bộ quyền

```bash
# 1. Khởi chạy PostgreSQL 16
docker compose up -d

# 2. Cài đặt dependencies
npm install

# 3. Sinh Prisma Client và chạy migrations
npm run prisma:generate
npm run prisma:migrate

# 4. System Seed: tạo role mặc định (ADMIN, CLIENT, SELLER), tài khoản Admin và ngôn ngữ (en, vi)
npm run prisma:seed

# 5. Đồng bộ 54 quyền RBAC từ các controller vào bảng Permission và gán cho ADMIN
npm run permissions:sync

# 6. (Tùy chọn - chỉ môi trường local/dev) Seed dữ liệu Catalog mẫu (Users, 9 quyền SELLER, Brands, Categories 2 cấp, Products & SKUs)
npm run prisma:seed:dev

# Hoặc chạy gọn cả chuỗi migrate -> seed -> permissions:sync -> seed:dev trong 1 lệnh:
npm run db:setup:dev
```

#### Tài khoản Dev mẫu (tạo bởi `npm run prisma:seed:dev`, chặn chạy khi `NODE_ENV=production`)

| Vai trò | Email | Mật khẩu mặc định | Trạng thái | Mục đích kiểm thử |
|---|---|---|---|---|
| `SELLER` | `seller1@dev.ecommerce.local` | `Dev@123456` | `ACTIVE` | Shop 1 (`TechNova Official`), sở hữu 7 sản phẩm & 9 quyền quản trị sản phẩm/bản dịch |
| `SELLER` | `seller2@dev.ecommerce.local` | `Dev@123456` | `ACTIVE` | Shop 2 (`UrbanStyle Studio`), sở hữu 7 sản phẩm để kiểm thử cô lập gian hàng & chống IDOR |
| `CLIENT` | `client1@dev.ecommerce.local` | `Dev@123456` | `ACTIVE` | Khách hàng thường, dùng kiểm thử luồng Storefront, Profile và `403` trên route quản trị |
| `CLIENT` | `inactive@dev.ecommerce.local` | `Dev@123456` | `INACTIVE` | Tài khoản chưa kích hoạt, dùng kiểm thử chặn đăng nhập `401 Error.UserNotActive` |

### 4. Khởi chạy Server

```bash
# Chế độ development (watch mode)
npm run start:dev

# Hoặc biên dịch và chạy chế độ production
npm run build
npm run start:prod
```

Sau khi khởi chạy thành công:

- **Health Check**: `http://localhost:3000/api/v1/health`
- **Swagger UI**: `http://localhost:3000/docs`
- **OpenAPI JSON**: `http://localhost:3000/docs-json`

---

## Các câu lệnh (Scripts)

| Câu lệnh | Mô tả |
|---|---|
| `npm run start:dev` | Chạy server ở chế độ development (tự động reload) |
| `npm run build` | Biên dịch mã nguồn TypeScript sang thư mục `dist/` |
| `npm run format` | Định dạng toàn bộ mã nguồn (`src/`, `test/`, `scripts/`, `prisma/`) bằng Prettier |
| `npm run format:check` | Kiểm tra định dạng Prettier (không ghi đè file) |
| `npm run lint` | Kiểm tra và tự sửa lỗi ESLint (`src/`, `test/`, `scripts/`, `prisma/`) |
| `npm test` | Chạy bộ Unit Tests (Jest) |
| `npm run test:cov` | Chạy Unit Tests kèm báo cáo độ phủ (coverage) |
| `npm run test:e2e` | Chạy bộ End-to-End Tests (Supertest + PostgreSQL) |
| `npm run prisma:generate` | Sinh Prisma Client từ [prisma/schema.prisma](prisma/schema.prisma) |
| `npm run prisma:migrate` | Tạo và áp dụng migration PostgreSQL (`prisma migrate dev`) |
| `npm run prisma:seed` | Chạy [prisma/seed.ts](prisma/seed.ts) khởi tạo Role, Admin và ngôn ngữ nền (`en`, `vi`) |
| `npm run prisma:seed:dev` | Chạy [prisma/seed-dev.ts](prisma/seed-dev.ts) seed dữ liệu Catalog mẫu idempotent cho môi trường local/dev |
| `npm run prisma:seed:dev:reset` | Xóa khoanh vùng dữ liệu dev seed (bảo toàn dữ liệu tạo tay bên ngoài) và seed lại từ đầu |
| `npm run db:setup:dev` | Chạy liên tiếp `prisma:migrate` -> `prisma:seed` -> `permissions:sync` -> `prisma:seed:dev` |
| `npm run prisma:studio` | Mở giao diện quản trị dữ liệu Prisma Studio |
| `npm run permissions:sync` | Đồng bộ quyền RBAC từ controller vào DB (hỗ trợ `-- --dry-run` để xem trước) |
