# E-commerce API NestJS - Initial Codebase Scaffold Plan

## Overview
Initialize a clean, production-ready NestJS Core Base scaffold for the Multi-vendor E-commerce API (Shopee-like platform) following user choices:
1. **Database & ORM**: PostgreSQL + Prisma ORM (with `docker-compose.yml` for local PostgreSQL only).
2. **Validation & Serialization**: `nestjs-zod` + `zod` (ZodValidationPipe, ZodSerializerInterceptor, and Zod-validated environment configuration).
3. **Infrastructure**: Minimal Base (PostgreSQL only; implement additional services incrementally as needed).
4. **Package Manager & Structure**: `npm` + Core Base only (`src/shared`, `src/common`, health check, global filters/interceptors, Swagger setup).

## Project Type
**BACKEND** (NestJS REST API)

## Success Criteria
- [x] Dedicated feature branch `feature/init-scaffold` created per project git convention.
- [x] NestJS application initialized with TypeScript, `npm`, ESLint, and Prettier.
- [x] `docker-compose.yml` configured with PostgreSQL 16 service and `.env.example` / `.env` files.
- [x] Prisma configured (`prisma/schema.prisma`) with initial PostgreSQL datasource and `PrismaService` inside global `SharedModule`.
- [x] Environment config validated at startup using `zod` (`src/shared/config/env.config.ts`).
- [x] Global `ZodValidationPipe`, `ZodSerializerInterceptor`, `HttpExceptionFilter`, and `TransformInterceptor` registered.
- [x] Swagger/OpenAPI with `patchNestJsSwagger()` configured at `/docs`.
- [x] `npm run lint`, `npx tsc --noEmit`, `npm run build`, and `npm test` all pass.

## Tech Stack
- **Runtime**: Node.js (v24 LTS) + TypeScript
- **Framework**: NestJS 11 (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/swagger`)
- **Database & ORM**: PostgreSQL 16 (Docker) + Prisma (`prisma`, `@prisma/client`)
- **Validation**: `zod` + `nestjs-zod`
- **Security & Middleware**: `helmet`

## File Structure
```text
Ecommerce-API-NestJS/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── nest-cli.json
├── eslint.config.mjs
├── .prettierrc
├── .prettierignore
├── prisma/
│   └── schema.prisma
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── app.controller.ts
│   ├── app.service.ts
│   ├── common/
│   │   ├── decorators/
│   │   │   └── response-message.decorator.ts
│   │   ├── filters/
│   │   │   └── http-exception.filter.ts
│   │   └── interceptors/
│   │       └── transform.interceptor.ts
│   └── shared/
│       ├── shared.module.ts
│       ├── config/
│       │   └── env.config.ts
│       └── services/
│           └── prisma.service.ts
└── test/
    ├── app.e2e-spec.ts
    └── jest-e2e.json
```

## Task Breakdown

| Task ID | Name | Agent | Skills | Priority | Dependencies | INPUT → OUTPUT → VERIFY |
|---|---|---|---|---|---|---|
| **T1** | Git Branch & Base NestJS Project Init | `backend-specialist` | `clean-code`, `nodejs-best-practices` | P0 | None | Create branch `feature/init-scaffold`, initialize `package.json`, `tsconfig.json`, `nest-cli.json`, `.gitignore`, `.prettierrc`, `.prettierignore` → Install NestJS core, Swagger, Zod, Prisma, Prettier (`prettier`, `eslint-config-prettier`, `eslint-plugin-prettier`) packages via `npm` → `node_modules` installed cleanly |
| **T2** | Docker Compose & Environment Setup | `backend-specialist` | `database-design` | P0 | T1 | Create `docker-compose.yml` (PostgreSQL 16), `.env.example`, `.env`, and `src/shared/config/env.config.ts` (Zod env validation) → Env parsed safely at startup |
| **T3** | Prisma Setup & SharedModule | `backend-specialist` | `database-design` | P0 | T2 | Create `prisma/schema.prisma`, `src/shared/services/prisma.service.ts`, and `@Global()` `src/shared/shared.module.ts` → Run `npx prisma generate` → Prisma client generated |
| **T4** | Common Layer (Zod, Filters, Interceptors) | `backend-specialist` | `api-patterns`, `clean-code` | P1 | T3 | Implement `HttpExceptionFilter`, `TransformInterceptor`, `@ResponseMessage()` decorator, and register `ZodValidationPipe` & `ZodSerializerInterceptor` in `AppModule` / `main.ts` with Swagger (`/docs`) |
| **T5** | Health Check Endpoint & Unit Tests | `backend-specialist` | `api-patterns`, `lint-and-validate` | P1 | T4 | Implement `GET /health` in `AppController` & `src/app.controller.spec.ts` → Verify unit test passes |
| **Phase X** | Verification & Quality Gate | `backend-specialist` | `lint-and-validate`, `api-patterns` | P0 | T5 | Run `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm test`, and validation scripts |

## Phase X: Final Verification Checklist
- [x] `npm run lint` passes with 0 errors
- [x] `npx tsc --noEmit` passes with 0 type errors
- [x] `npm run build` succeeds
- [x] `npm test` passes unit tests
- [x] Validation scripts executed (`lint_runner.py`, `api_validator.py`)

## ✅ PHASE X COMPLETE
- Lint: ✅ Pass
- Security: ✅ No critical issues
- Build: ✅ Success
- Date: 2026-11-19
