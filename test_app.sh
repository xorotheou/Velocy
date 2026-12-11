#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

TEST_VENV="${TEST_VENV:-.runtime/test-venv}"
PYTHON_BIN="$TEST_VENV/bin/python"

if [ ! -x "$PYTHON_BIN" ]; then
  python3 -m venv "$TEST_VENV"
fi

"$PYTHON_BIN" -m pytest --version >/dev/null 2>&1 || {
  "$PYTHON_BIN" -m pip install --upgrade pip setuptools wheel >/dev/null
  "$PYTHON_BIN" -m pip install -r backend/requirements-dev.txt >/dev/null
}
"$PYTHON_BIN" -m pytest -q
