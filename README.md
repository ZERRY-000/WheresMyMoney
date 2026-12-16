# WheresMyMoney

A personal expense tracker. You keep income and expenses in separate **notebooks** (for example Daily, Travel, Business) and tag each entry with a **category**. You can edit everything in a spreadsheet-like grid and see totals by category and by day or month on a dashboard. Rows can come in from a CSV or XLSX file, or be read from a receipt or slip (picture, PDF or text) by an AI model. Both are shown for review and saved only when you confirm. Data exports to CSV or XLSX. You sign in with email and password, or with Google.

Architecture docs in Thai: [docs/architecture/index.html](docs/architecture/index.html)

## Stack
- **Backend:** Go, Echo v5, pgx v5, JWT in an httpOnly cookie, golang-migrate
- **Database:** PostgreSQL 17 (Docker locally)
- **Frontend:** Vite, React, TypeScript, Tailwind v4, shadcn/ui
- **Optional:** Google OIDC sign-in, Gemini for reading receipts
- **Production:** API on AWS Lambda (Terraform in `infra/`), frontend on Vercel, Postgres on Neon

## Quick start
Copy the env file and set `JWT_SECRET` (`openssl rand -base64 32`). The Google and Gemini settings are optional; if you leave them empty, those features are turned off.
```bash
cp backend/.env.example backend/.env
```

**Whole stack in containers** (needs only Docker). Open http://localhost:8080:
```bash
docker compose --profile app up -d --build
docker compose --profile app run --rm --entrypoint /app/seed api   # optional mock data
```
In Git Bash, prefix these commands with `MSYS_NO_PATHCONV=1 BUILDX_BAKE_ENTITLEMENTS_FS=0`. PowerShell needs no prefix.

**Native dev** (Go, Node and the `migrate` CLI). Open http://localhost:5173:
```bash
docker compose up -d                                   # Postgres only
migrate -path backend/migrations -database "postgres://postgres:postgres@localhost:5432/wheresmymoney?sslmode=disable" up
cd backend && go run ./cmd/seed && go run ./cmd/api    # API on :1323
cd frontend && npm install && npm run dev              # proxies /api to :1323
```
Both setups use port 1323, so run only one of them at a time.

Seed users: `alice@seed.local` and `bob@seed.local`, password `password123`.

Checks: `cd backend && go build ./... && go test ./...` and `cd frontend && npm run build && npm run lint`.

## Docs
| What | Where |
|---|---|
| Architecture: C4 levels 1 to 3, request flow, API, security, design decisions | [docs/architecture/index.en.html](docs/architecture/index.en.html) ([Thai](docs/architecture/index.html)) |
| What the C4 model is | [docs/architecture/c4.en.html](docs/architecture/c4.en.html) ([Thai](docs/architecture/c4.html)) |
| Database schema (ER diagram) | [docs/er-diagram.drawio](docs/er-diagram.drawio) |
| Per-file Go docs | [docs/backend/](docs/backend/) |
| API test collection (Bruno) | [bruno/](bruno/) |
| AWS infrastructure (Terraform) | [infra/](infra/) |

The HTML docs are static files. Open them in a browser from a local clone, because GitHub shows only their source.

## Layout
```
backend/     Go API: cmd/{api,seed}, internal/{handler,service,repository,model,middleware,router}, migrations/
frontend/    React SPA: src/{api,pages,features,components}, e2e/ (Playwright)
bruno/       API tests
docs/        architecture, ER diagram, per-file backend docs
infra/       Terraform for the Lambda deploy
docker-compose.yml
```
