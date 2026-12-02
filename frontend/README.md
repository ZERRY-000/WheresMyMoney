# WheresMyMoney frontend

Vite + React + TypeScript SPA, styled with Tailwind v4 + shadcn/ui, data via TanStack Query.
The UI follows the Figma draft (file `1dsj99iXyd0xSfSEdSrVmF`).

All data comes from the Go API through `src/api/index.ts`: the dev server proxies `/api` to `localhost:1323`, so Postgres and the API must be running (`docker compose up -d`, then `go run ./cmd/api` in `backend/`). Log in as a seed user (`go run ./cmd/seed`) to have data straight away.

How to run, build and lint it: [`_script/commands/frontend.md`](../_script/commands/frontend.md).
