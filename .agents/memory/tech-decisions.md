---
type: project
created: 2026-07-18
updated: 2026-11-19
---

# Technical Decisions

- Component metadata uses SemVer while the toolkit release keeps CalVer.
- `manifest.json` and `manifest.lock.json` must remain synchronized with component frontmatter.
- **Backend Stack**: NestJS 11 + TypeScript + PostgreSQL 16 (Docker Compose) + Prisma ORM (`prisma` / `@prisma/client`).
- **Validation & Serialization**: `nestjs-zod` + `zod` (global `ZodValidationPipe`, `ZodSerializerInterceptor`, and `envConfig` validation).
- **Formatting & Linting**: Prettier (`.prettierrc`: singleQuote, trailingComma all, printWidth 100, semi) + ESLint v9 (`eslint-plugin-prettier`).
- **Incremental Infrastructure**: Start minimal with PostgreSQL only; add Redis/Queue/Mailer/etc. incrementally when implementing the corresponding modules.
