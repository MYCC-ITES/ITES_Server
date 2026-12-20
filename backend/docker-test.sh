#!/bin/sh
set -eu

python - <<'PY'
import os

import psycopg
from psycopg import sql

test_url = os.environ["TEST_DATABASE_URL"]
admin_url = test_url.rsplit("/", 1)[0] + "/postgres"
database = test_url.rsplit("/", 1)[1].split("?", 1)[0]
with psycopg.connect(admin_url, autocommit=True) as conn:
    exists = conn.execute(
        "SELECT 1 FROM pg_database WHERE datname = %s",
        (database,),
    ).fetchone()
    if not exists:
        conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
PY

python -m unittest discover -s backend/tests -t . -v
