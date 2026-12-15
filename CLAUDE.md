# WheresMyMoney
Expense tracker: Go backend (Echo v5, pgx v5, JWT), Postgres 17 in Docker. Frontend: Vite + React + TS SPA on the real API (cookie login).

## Layout
- `backend/internal/{handler,service,repository,model,middleware,router}`: requests go handler → service → repository.
- New resources follow the notebook code as the pattern.
- `frontend/src`: `api/` (the only data layer: `fetch('/api/...')`, failures throw `ApiError`), `pages/`, `features/<page>/`, `components/ui/` (shadcn). Tailwind v4 colour tokens from the Figma draft are in `index.css`.
- `backend/migrations`: SQL migrations. `docs/er-diagram.drawio`: ER diagram of the schema.
- `bruno/`: Bruno API test collection (YAML). Env file holds only `URL`; scripts use `bru.setVar`, never `setEnvVar`, so no token is written to git.
- `docs/backend/<package>/`: HTML docs per Go file, built from `docs/_src/` by the `html-docs` skill.
- `docs/architecture/`: architecture overview (C4 levels 1–3, `index.html` + `index.en.html`) and a C4 explainer (`c4.html` + `c4.en.html`). Diagrams are `diagrams/*.drawio`; after editing one (or `docs/er-diagram.drawio`), run `bash docs/architecture/export-diagrams.sh` and commit the regenerated SVGs.
- `_script/`: personal notes. `commands/` (how to run things, one file per topic: docker, database, backend, bruno, frontend), `idea.txt` (feature ideas), `next-task.txt` (todo list).

## Conventions
- IDs: UUID v7 generated in Go (`uuid.NewV7()`), never by the DB.
- Soft delete: `is_delete BOOLEAN`. Every query filters `is_delete = FALSE`, and indexes are partial (`WHERE is_delete = FALSE`).
- Ownership: the user id comes from the JWT (`/users/me`, `/notebooks`), never from the URL or body.
- Money: BIGINT in satang, never float.
- Commits: conventional style (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`).

## Migrations
golang-migrate, files named `NNNNNN_name.up.sql` / `.down.sql`.
- Every up has a down that exactly undoes it.
- Never edit a migration that has already been applied; add a new one.
- After a schema change, update `docs/er-diagram.drawio` and the affected requests in `bruno/`.

## Commands (from repo root)
- DB: `docker compose up -d`
- Migrate: `migrate -path backend/migrations -database "$DB" up` with `DB="postgres://postgres:postgres@localhost:5432/wheresmymoney?sslmode=disable"`
- Run API: `cd backend && go run ./cmd/api` (port 1323)
- Seed mock data: `cd backend && go run ./cmd/seed [-reset]` (users `alice@seed.local` / `bob@seed.local`, password `password123`; `-reset` hard-deletes only `@seed.local` users' data)
- Check: `cd backend && go build ./... && go test ./...`
- Frontend: `cd frontend && npm run dev` (port 5173, proxies `/api` to 1323); check with `npm run build && npm run lint`
- Whole stack in containers: `docker compose --profile app up -d --build` (db, migrate, api on 1323, web on http://localhost:8080; api reads `backend/.env`). Seed: `docker compose --profile app run --rm --entrypoint /app/seed api`. In Git Bash prefix compose with `MSYS_NO_PATHCONV=1 BUILDX_BAKE_ENTITLEMENTS_FS=0` (PowerShell needs neither). Don't run it alongside a native `go run` (both use 1323).
