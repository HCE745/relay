# Relay — Development & Deployment Guide

## Repository layout

```
relay/
├── apps/relay/          Next.js app (deployed to Vercel)
├── packages/auth/       Shared auth helpers
├── packages/ui/         Shared UI components
├── packages/database/   Shared Prisma types
└── .github/workflows/   CI/CD pipelines
```

## Daily development

```bash
# Run the app locally
cd apps/relay && pnpm dev

# Type check only (fast, no env vars needed)
pnpm --filter relay exec tsc --noEmit

# Full build (needs .env.local)
pnpm --filter relay build
```

## Production deployment workflow

**Vercel auto-deploy is disabled** (`vercel.json` → `ignoreCommand: "exit 0"`).  
Every push to `main` that touches `apps/relay/**` triggers the GitHub Actions
deploy pipeline instead. The pipeline is the **only** path to production.

```
git push origin main
      │
      └─► .github/workflows/deploy.yml
            1. TypeScript check (tsc --noEmit)
            2. Analytics integration tests (postgres docker service)
            3. Check pending migrations (prisma migrate status → DIRECT_DATABASE_URL)
            4. If pending migrations:
               a. pg_dump production DB → upload to Supabase Storage (bucket: backups)
               b. prisma migrate deploy → DIRECT_DATABASE_URL
            5. POST to VERCEL_DEPLOY_HOOK_URL → Vercel builds and deploys
            6. Wait for Vercel deployment to reach READY state
            7. Smoke test: /api/health (200), /api/ext/v1/report (401), analytics page
```

Concurrency is serialised — a second push queues behind the running deploy.

## Database migrations

Migrations live in `apps/relay/prisma/migrations/`.  
Never run `prisma migrate dev` in production. Use `prisma migrate deploy`.

**Writing a migration:**
```bash
cd apps/relay
pnpm exec prisma migrate dev --name describe_the_change
# Review the generated SQL in prisma/migrations/<name>/migration.sql
# Commit it — CI applies it automatically on the next push to main
```

The migration SQL template at `apps/relay/prisma/migrations/MIGRATION_TEMPLATE.sql`
shows the expected header format.

**Migration safety rules:**
- Always additive: `CREATE TABLE`, `ADD COLUMN`, `CREATE INDEX`
- Never destructive without a staged rollout plan: no `DROP COLUMN`, `DROP TABLE`, `ALTER COLUMN` that changes type
- CI backs up the production DB before every migration run
- Backups are in Supabase Storage → bucket `backups`

## Required GitHub Actions secrets

Configure in GitHub → Settings → Secrets and variables → Actions:

| Secret | Description | How to get |
|---|---|---|
| `DIRECT_DATABASE_URL` | Direct (non-pooled) Supabase connection — required for migrations and pg_dump. Port 5432. | Supabase dashboard → Project Settings → Database → Connection string → URI (direct connection, not pooler) |
| `VERCEL_DEPLOY_HOOK_URL` | Webhook to trigger a production deployment | Vercel dashboard → Project → Settings → Git → Deploy Hooks → create "CI Deploy" on branch `main` |
| `VERCEL_TOKEN` | API token to poll deployment status | Vercel dashboard → Account Settings → Tokens → create "relay-ci" (Full Account scope) |
| `SUPABASE_URL` | Already set (used by existing integration-packages workflow) | — |
| `SUPABASE_SERVICE_ROLE_KEY` | Already set (used by existing integration-packages workflow) | — |

**After adding secrets, trigger the workflow once manually:**
```
GitHub → Actions → Production Deploy → Run workflow → Branch: main
```

## Incident audit migration (migration 0085)

Commit `8af60ee` (incident audit timeline + response metrics + PDF report) is on
`main` but migration 0085 has NOT yet been applied to production.

**To deploy:**
1. Ensure `DIRECT_DATABASE_URL` is configured as a GitHub Actions secret
2. Push local `main` to origin: `git push origin main`
3. CI will: type-check → test → back up DB → apply 0085 → deploy to Vercel → smoke test

The incident audit features are gated behind migration 0085 at the Prisma schema level;
the app will error on those pages until the migration is applied.

## Manual rollback procedure

If a deployment introduces a regression:

```bash
# 1. Revert the commit on main
git revert HEAD --no-edit
git push origin main   # triggers CI deploy of the revert

# 2. If a migration needs rolling back (rare — prefer a new forward migration)
#    Download the latest backup from Supabase Storage → bucket: backups
#    Restore: pg_restore -d $DIRECT_DATABASE_URL backup_pre_deploy_YYYYMMDD_HHMMSS.dump
```

## SQL query safety rules (lessons from production incidents)

When writing `Prisma.$queryRaw` templates with JOINs:

1. **Always use table aliases** for every column reference when the query JOINs two or more
   tables. Even if a column name looks unique, another joined table may have it too.
   ```typescript
   // WRONG — "source" and "createdAt" are ambiguous when Prospect is joined
   Prisma.sql` AND "source" = ${val}`
   // RIGHT
   Prisma.sql` AND v."source" = ${val}`
   ```

2. **Lead every conditional fragment with a space**: `` Prisma.sql` AND ...` `` not
   `` Prisma.sql`AND ...` `` — prevents `$1AND` syntax errors (PostgreSQL 42601).

3. **Isolate optional sections** in their own `try { } catch { return [] }` block so a
   failure in a non-critical query cannot crash the page.

## Code style notes

- Comments only when the WHY is non-obvious
- No feature flags — just change the code
- Prefer `Prisma.sql` fragments with explicit table aliases over raw string concatenation
