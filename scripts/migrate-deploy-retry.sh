#!/usr/bin/env bash
# `prisma migrate deploy` runs once per build against a small pooled
# Postgres (Supabase's Supavisor in session mode, capped at 15 clients —
# see src/lib/prisma.ts). A burst of concurrent builds/traffic can
# transiently exhaust that pool right as this step tries to connect. Retry
# a few times with backoff before failing the build outright.
#
# When a previous deploy left a migration marked failed (P3009) — e.g. the
# SQL raced a column that an older preview branch already added — mark that
# migration rolled back once and retry so a fixed, idempotent migration can
# apply. Only the failed record is cleared; schema changes still come from
# re-running the migration SQL.
set -euo pipefail

attempts=3
delay=5

resolve_failed_migration() {
  local output="$1"
  local failed
  failed="$(printf '%s\n' "$output" | sed -n 's/.*The `\([^`]*\)` migration started.*/\1/p' | head -n1)"
  if [[ -z "$failed" ]]; then
    return 1
  fi
  echo "resolving failed migration as rolled back: $failed" >&2
  npx prisma migrate resolve --rolled-back "$failed"
}

for ((i = 1; i <= attempts; i++)); do
  set +e
  output="$(npx prisma migrate deploy 2>&1)"
  status=$?
  set -e
  printf '%s\n' "$output"
  if [[ $status -eq 0 ]]; then
    exit 0
  fi
  echo "prisma migrate deploy failed (attempt $i/$attempts)" >&2
  if printf '%s\n' "$output" | grep -q 'P3009'; then
    resolve_failed_migration "$output" || true
  fi
  if [[ $i -lt $attempts ]]; then
    sleep "$delay"
  fi
done

echo "prisma migrate deploy failed after $attempts attempts" >&2
exit 1
