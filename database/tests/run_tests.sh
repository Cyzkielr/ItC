#!/bin/sh
# =====================================================================
# Runs the full database + API test cycle on a FRESH disposable database:
#   1. drop + recreate $TEST_DB (name must end in _test)
#   2. schema.sql
#   3. seed.sql, twice (the second run must change nothing)
#   4. tests/workflow_procedures.sql
#   5. tests/test_workflows.sql      (stops with an error if any check fails)
#   6. tests/test_concurrency.php    (needs PHP with mysqli)
#   7. tests/api/run.php --mysql     (the PHP API end to end; needs PHP with pdo_mysql + curl;
#                                     it recreates $TEST_DB itself)
#
# Usage, from anywhere:
#   sh database/tests/run_tests.sh
#
# Connection settings come from environment variables (nothing is stored in
# the project). All are optional:
#   TEST_DB    disposable database name   (default: sari_sari_store_test)
#   DB_USER    database user              (default: your login name)
#   DB_PASS    password                   (default: none, e.g. unix-socket login)
#   DB_HOST    host                       (default: localhost)
#   DB_PORT    port                       (default: 3306)
#   DB_SOCKET  unix socket path           (default: the client's default)
# Example:
#   DB_USER=sari_test DB_PASS='your-password' sh database/tests/run_tests.sh
# Run it twice in a row to confirm the cycle also works from a clean database again.
# =====================================================================
set -eu

cd "$(dirname "$0")/../.."

TEST_DB="${TEST_DB:-sari_sari_store_test}"
case "$TEST_DB" in
  *_test) ;;
  *) echo "Refusing to run: TEST_DB must end in _test (got '$TEST_DB')." >&2; exit 2 ;;
esac

if command -v mariadb >/dev/null 2>&1; then
  CLIENT=mariadb
elif command -v mysql >/dev/null 2>&1; then
  CLIENT=mysql
else
  echo "No 'mariadb' or 'mysql' command found. Install the MariaDB/MySQL client first." >&2
  exit 2
fi

set --
[ -n "${DB_USER:-}" ] && set -- "$@" --user="$DB_USER"
[ -n "${DB_HOST:-}" ] && set -- "$@" --host="$DB_HOST"
[ -n "${DB_PORT:-}" ] && set -- "$@" --port="$DB_PORT"
[ -n "${DB_SOCKET:-}" ] && set -- "$@" --socket="$DB_SOCKET"
# The client reads the password from MYSQL_PWD, so it never appears in the process list.
if [ -n "${DB_PASS:-}" ]; then
  MYSQL_PWD="$DB_PASS"
  export MYSQL_PWD
fi

sql() { "$CLIENT" "$@"; }
step() { printf '\n== %s\n' "$1"; }
CURRENT_STEP="start"
trap 'status=$?; if [ "$status" -ne 0 ]; then printf "\nFAILED during: %s (exit code %s)\n" "$CURRENT_STEP" "$status" >&2; fi' EXIT

CURRENT_STEP="server check"
step "Server"
sql "$@" --batch -e "SELECT VERSION() AS version, @@sql_mode AS sql_mode, @@default_storage_engine AS engine"

CURRENT_STEP="1/7 recreate $TEST_DB"
step "$CURRENT_STEP"
sql "$@" -e "DROP DATABASE IF EXISTS \`$TEST_DB\`; CREATE DATABASE \`$TEST_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

CURRENT_STEP="2/7 schema.sql"
step "$CURRENT_STEP"
sql "$@" "$TEST_DB" < database/schema.sql
echo "ok"

CURRENT_STEP="3/7 seed.sql (first run)"
step "3/7 seed.sql, run twice"
sql "$@" "$TEST_DB" < database/seed.sql
CURRENT_STEP="3/7 seed.sql (second run)"
sql "$@" "$TEST_DB" < database/seed.sql
sql "$@" --table "$TEST_DB" -e "SELECT
  (SELECT COUNT(*) FROM categories) AS categories, (SELECT COUNT(*) FROM products) AS products,
  (SELECT COUNT(*) FROM inventory) AS inventory_rows, (SELECT COUNT(*) FROM users) AS users,
  (SELECT COUNT(*) FROM store_settings) AS settings"

CURRENT_STEP="4/7 workflow_procedures.sql"
step "$CURRENT_STEP"
sql "$@" "$TEST_DB" < database/tests/workflow_procedures.sql
echo "ok"

CURRENT_STEP="5/7 test_workflows.sql"
step "$CURRENT_STEP"
sql "$@" --table "$TEST_DB" < database/tests/test_workflows.sql

CURRENT_STEP="6/7 test_concurrency.php"
step "$CURRENT_STEP"
if command -v php >/dev/null 2>&1 && php -m | grep -qi '^mysqli$'; then
  TEST_DB="$TEST_DB" php database/tests/test_concurrency.php
  CONCURRENCY="passed"
else
  echo "SKIPPED: PHP with the mysqli extension was not found. Concurrency is NOT verified."
  CONCURRENCY="skipped"
fi

CURRENT_STEP="7/7 API tests (tests/api/run.php --mysql)"
step "$CURRENT_STEP"
if command -v php >/dev/null 2>&1 && php -m | grep -qi '^pdo_mysql$' && php -m | grep -qi '^curl$'; then
  # The API runner recreates $TEST_DB from schema.sql + seed.sql and starts its own PHP server.
  TEST_DB="$TEST_DB" php tests/api/run.php --mysql
  API="passed"
else
  echo "SKIPPED: PHP with pdo_mysql and curl was not found. The API is NOT verified on MySQL/MariaDB."
  API="skipped"
fi

CURRENT_STEP="done"
printf '\n== RESULT: schema, seed (x2) and workflow tests passed; concurrency tests %s; API tests %s.\n' "$CONCURRENCY" "$API"
printf '   The disposable database %s was kept so you can inspect it.\n' "$TEST_DB"

