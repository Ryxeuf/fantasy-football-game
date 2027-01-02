#!/usr/bin/env bash
# Synthetic only. Neither production configuration nor a real dump is read.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
container=""
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
node_modules/.bin/prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script >"$tmp/schema.sql"
container=$(docker run -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
pg() { docker exec -i -u postgres "$container" "$@"; }
for attempt in {1..60}; do
  if pg pg_isready -h 127.0.0.1 -q; then break; fi
  sleep 1
done
pg pg_isready -h 127.0.0.1
pg createdb source_db
pg createdb restored_db
pg psql -X -q -v ON_ERROR_STOP=1 -d source_db <"$tmp/schema.sql"
pg psql -X -v ON_ERROR_STOP=1 -d source_db <<'SQL'
INSERT INTO "FeatureFlag" (id,key,enabled,"updatedAt") VALUES
  ('fixture1','match_sheet_live',false,now()), ('fixture2','friendly_sheets',true,now());
INSERT INTO "DataMigration" (id) VALUES ('restore-check');
SQL
pg pg_dump -Fc -d source_db >"$tmp/source.dump"
pg pg_restore --exit-on-error --single-transaction -d restored_db <"$tmp/source.dump"
# Compare table and constraint inventories plus the actual fixture values.
for db in source_db restored_db; do
  pg psql -X -At -v ON_ERROR_STOP=1 -d "$db" >"$tmp/$db" <<'SQL'
SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1;
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
SELECT key,enabled FROM "FeatureFlag" ORDER BY key;
SELECT id,"appliedAt" FROM "DataMigration" ORDER BY id;
SELECT count(*) FROM "LeagueMatchSheet";
SELECT count(*) FROM "Team";
SQL
done
diff -u "$tmp/source_db" "$tmp/restored_db"
echo "PostgreSQL 16 restore drill passed"
