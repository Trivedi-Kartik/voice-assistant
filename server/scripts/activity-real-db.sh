#!/usr/bin/env bash
# Runs the Activity query against a real, disposable Postgres (real migrations, no shared data).
set -euo pipefail
cd "$(dirname "$0")/.."
name="karvix-activity-$$"
trap 'docker stop "$name" >/dev/null 2>&1 || true' EXIT
docker run --rm -d --name "$name" -e POSTGRES_USER=fixture -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=karvix_test \
  -p 127.0.0.1::5432 pgvector/pgvector:pg17 >/dev/null
for _ in $(seq 1 60); do docker exec "$name" pg_isready -U fixture -d karvix_test >/dev/null 2>&1 && break; sleep 1; done
export DATABASE_URL="postgresql://fixture:fixture@$(docker port "$name" 5432 | head -1)/karvix_test"
export DOTENV_CONFIG_PATH=/dev/null GROQ_API_KEY=fixture-only REDIS_URL=redis://127.0.0.1:1 JWT_SECRET=fixture-only
export BYOK_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
npx prisma migrate deploy --schema prisma/schema.prisma >/dev/null
npx tsx scripts/activity-real-db.ts
