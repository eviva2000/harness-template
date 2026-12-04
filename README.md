# harness-template

Next.js (App Router, TypeScript strict) + Postgres 17 + Drizzle.

## Requirements

- Node: the version in `.nvmrc` (also enforced by `engines.node`).
- pnpm: the version in `packageManager`. npm and yarn are refused.
- Docker, for the Postgres service.

## Getting started

```sh
cp .env.example .env
docker compose up -d db        # Postgres 17 with app_dev and app_test databases
pnpm install
pnpm db:migrate                # apply all migrations to DATABASE_URL
pnpm dev
```

`GET /api/health` returns 200 after running a query against the database, and 503 when it can't.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js, with telemetry disabled |
| `pnpm verify` | lint + typecheck + unit tests (no database) |
| `pnpm test:integration` | DB integration tests against `TEST_DATABASE_URL`; migrates it first |
| `pnpm db:migrate` | apply committed migrations in `drizzle/` to `DATABASE_URL` (safe to rerun) |
| `pnpm db:generate` | generate a new migration after changing `src/db/schema.ts` |

## Databases

The dev database (`app_dev`) and the test database (`app_test`) are separate.
Integration tests use only `TEST_DATABASE_URL`, and refuse to run if its database
name doesn't end in `_test` or if it matches `DATABASE_URL`.

The test database is created by `docker/postgres/init/` the first time the volume
is created. If you already have a volume from before, run
`docker compose down -v` and start again.
