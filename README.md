# E-commerce API NestJS

Hệ thống REST API cho sàn thương mại điện tử đa người bán (Multi-vendor E-commerce tương tự Shopee), được xây dựng với **NestJS 11**, **PostgreSQL**, **Prisma ORM**, và **Zod (`nestjs-zod`)**.

---

## 🎯 Giới thiệu dự án & Tính năng mục tiêu

### Vai trò người dùng (Actors)
- **Khách hàng (Customer)**: Xem sản phẩm, thêm vào giỏ hàng, đặt hàng, thanh toán, xem lịch sử mua hàng, đánh giá sản phẩm.
- **Người bán (Seller)**: Đăng sản phẩm, quản lý sản phẩm & biến thể, xem lịch sử bán hàng, đánh giá khách hàng.
- **Quản trị viên (Admin)**: Quản lý toàn bộ người dùng, phân quyền, danh mục, sản phẩm và hoạt động của hệ thống.

### Một số chức năng đặc biệt
- **Authentication & Device Management**: Sử dụng `Access Token` và `Refresh Token`, đồng thời quản lý và theo dõi danh sách thiết bị đang đăng nhập.
- **Xác thực 2 yếu tố (2FA)**: Hỗ trợ bảo mật tài khoản qua TOTP / OTP.
- **Phân quyền động (RBAC)**: Phân quyền chi tiết dựa trên `Role` và `Permission`.
- **Product Variants (SKU)**: Sản phẩm hỗ trợ nhiều biến thể động (Size, Màu sắc, Số lượng tồn kho, Giá bán...).
- **Thanh toán QR Code Online**: Tích hợp cổng thanh toán / webhook tự động qua **SePay**, **Casso**, hoặc **PayOS** (`https://payos.vn/`).
- **Thông báo tự động (Cron Job)**: Gửi email định kỳ thông báo cho khách hàng khi có sản phẩm mới.

---

## 🛠️ Tech Stack

| Thành phần | Công nghệ sử dụng |
|---|---|
| **Framework** | [NestJS v11](https://nestjs.com/) (Node.js + TypeScript) |
| **Database** | PostgreSQL 16 (Docker Compose) |
| **ORM** | [Prisma ORM v6](https://www.prisma.io/) |
| **Validation & Serialization** | [Zod](https://zod.dev/) + [`nestjs-zod`](https://github.com/BenLorantfy/nestjs-zod) |
| **API Documentation** | Swagger / OpenAPI (`@nestjs/swagger`) |
| **Code Quality** | ESLint v9 + Prettier + Jest + Supertest |

---

## 📁 Cấu trúc thư mục (Core Base)

```text
Ecommerce-API-NestJS/
├── docker-compose.yml        # Khởi chạy PostgreSQL 16 local
├── .env.example              # File mẫu cấu hình biến môi trường
├── prisma/
│   └── schema.prisma         # Khai báo Prisma Schema & Datasource
├── src/
│   ├── main.ts               # Điểm khởi chạy ứng dụng, Helmet, CORS, Swagger
│   ├── app.module.ts         # Root module, đăng ký Global Pipes / Interceptors / Filters
│   ├── app.controller.ts     # Health check controller (GET /api/v1/health)
│   ├── app.service.ts        # Health check service
│   ├── common/               # Các thành phần dùng chung cho tầng HTTP
│   │   ├── decorators/
│   │   │   └── response-message.decorator.ts
│   │   ├── filters/
│   │   │   └── http-exception.filter.ts
│   │   └── interceptors/
│   │       └── transform.interceptor.ts
│   └── shared/               # Global module cung cấp các core services (Prisma, Config...)
│       ├── shared.module.ts
│       ├── config/
│       │   └── env.config.ts # Validate biến môi trường bằng Zod khi khởi động
│       └── services/
│           └── prisma.service.ts
└── test/                     # E2E Tests
```

---

## 🚀 Hướng dẫn cài đặt & Chạy dự án (Quick Start)

### 1. Yêu cầu môi trường
- **Node.js**: `>= 20.x` (khuyến nghị `v22` hoặc `v24 LTS`)
- **npm**: `>= 10.x`
- **Docker** & **Docker Compose** (để chạy PostgreSQL)

### 2. Thiết lập biến môi trường
Sao chép file `.env.example` thành `.env`:

```bash
cp .env.example .env
```

Bảng cấu hình biến môi trường trong `.env`:

| Biến | Mô tả | Mặc định |
|---|---|---|
| `NODE_ENV` | Môi trường chạy (`development`, `production`, `test`) | `development` |
| `PORT` | Cổng chạy HTTP Server | `3000` |
| `APP_NAME` | Tên hiển thị trên Swagger & Healthcheck | `"Ecommerce API NestJS"` |
| `API_PREFIX` | Tiền tố chung cho các API routes | `api/v1` |
| `POSTGRES_USER` | User của PostgreSQL container | `postgres` |
| `POSTGRES_PASSWORD` | Password của PostgreSQL container | `postgres` |
| `POSTGRES_DB` | Tên database trong PostgreSQL | `ecommerce_db` |
| `POSTGRES_PORT` | Cổng ánh xạ PostgreSQL ra máy host | `5432` |
| `DATABASE_URL` | Chuỗi kết nối Prisma tới PostgreSQL | `postgresql://postgres:postgres@localhost:5432/ecommerce_db?schema=public` |

### 3. Khởi chạy PostgreSQL với Docker Compose

```bash
docker compose up -d
```

### 4. Cài đặt dependencies & Generate Prisma Client

```bash
npm install
npm run prisma:generate
```

### 5. Khởi chạy Server

```bash
# Chạy ở chế độ development (watch mode)
npm run start:dev

# Hoặc build và chạy ở chế độ production
npm run build
npm run start:prod
```

Sau khi server chạy thành công:
- **Health Check Endpoint**: `http://localhost:3000/api/v1/health`
- **Swagger UI Documentation**: `http://localhost:3000/docs`

---

## 📜 Các câu lệnh hữu ích (Scripts)

| Câu lệnh | Mô tả |
|---|---|
| `npm run start:dev` | Chạy server ở chế độ development (tự động reload khi sửa code) |
| `npm run build` | Biên dịch mã nguồn TypeScript sang thư mục `dist/` |
| `npm run lint` | Kiểm tra và tự động sửa lỗi ESLint |
| `npm run format` | Format toàn bộ code trong `src/` và `test/` bằng Prettier |
| `npm run format:check` | Kiểm tra định dạng code với Prettier |
| `npm test` | Chạy Unit Tests với Jest |
| `npm run test:e2e` | Chạy End-to-End (E2E) Tests |
| `npm run prisma:generate` | Sinh Prisma Client từ `prisma/schema.prisma` |
| `npm run prisma:migrate` | Tạo và chạy migration cho PostgreSQL (`prisma migrate dev`) |
| `npm run prisma:studio` | Mở giao diện quản trị dữ liệu trực quan Prisma Studio |
