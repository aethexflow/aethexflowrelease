#!/usr/bin/env bash
# dump-aethexflow.sh
# Produces ONE complete SQL file containing the entire AethexFlow infrastructure:
# schema + data for every D1 database, plus the Aethi planner policy.
#
# Usage:
#   chmod +x dump-aethexflow.sh
#   ./dump-aethexflow.sh              # schema + data
#   ./dump-aethexflow.sh --schema     # schema only (no rows)
#
# Requires: wrangler authenticated (npx wrangler whoami)

set -euo pipefail

MODE="${1:-full}"
OUT="aethexflow-infrastructure.sql"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Database names. Confirm with: npx wrangler d1 list
DBS=(
  "aethexflow_admin_db"
  "aethexflow-production"
  "aethexflow-license-db"
  "aethexflow-db"
)

echo "==> Mode: $MODE"
echo "==> Output: $OUT"
echo

# Start a clean file with a header
{
  echo "-- ============================================================"
  echo "-- AethexFlow — complete infrastructure dump"
  echo "-- Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "-- Mode: $MODE"
  echo "--"
  echo "-- Databases:"
  for db in "${DBS[@]}"; do echo "--   - $db"; done
  echo "--"
  echo "-- NOTE: D1 export blocks other database requests while running."
  echo "--       Run this during low traffic."
  echo "-- ============================================================"
  echo
} > "$OUT"

i=0
for db in "${DBS[@]}"; do
  i=$((i + 1))
  file="$TMP/$(printf '%02d' "$i")-$db.sql"

  echo "==> [$i/${#DBS[@]}] exporting $db"

  if [ "$MODE" = "--schema" ]; then
    npx wrangler d1 export "$db" --remote --no-data --skip-confirmation --output "$file"
  else
    npx wrangler d1 export "$db" --remote --skip-confirmation --output "$file"
  fi

  {
    echo
    echo "-- ============================================================"
    echo "-- DATABASE: $db"
    echo "-- ============================================================"
    echo
    cat "$file"
    echo
  } >> "$OUT"

  echo "    done ($(wc -c < "$file") bytes)"
done

# Append the Aethi planner policy so the file is genuinely complete.
if [ -f "aethi-planner-policy.sql" ]; then
  {
    echo
    echo "-- ============================================================"
    echo "-- SEED: Aethi planner policy (aethexflow_admin_db)"
    echo "-- ============================================================"
    echo
    cat aethi-planner-policy.sql
  } >> "$OUT"
  echo "==> appended aethi-planner-policy.sql"
else
  echo "!! aethi-planner-policy.sql not found — policy NOT included"
fi

echo
echo "==> Complete: $OUT ($(wc -c < "$OUT") bytes)"
echo
echo "Restore into a fresh database with:"
echo "  npx wrangler d1 execute <database_name> --remote --file=$OUT"
echo
echo "NOTE: the combined file contains multiple databases. To restore, split it"
echo "      at the '-- DATABASE: <name>' markers and import each section into"
echo "      its own database."
