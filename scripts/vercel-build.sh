#!/usr/bin/env bash
# Build the whole site: Jac client bundle -> prerendered static HTML in ./site.
# Used by Vercel (see vercel.json) and runnable locally. Set SKIP_JAC_BUILD=1 to reuse .jac/client/dist.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${SKIP_JAC_BUILD:-}" != "1" ]; then
  # jaclang 0.14 needs Python >= 3.12; pick the newest interpreter available.
  PY="${PYTHON:-}"
  for cand in python3.13 python3.12 python3; do
    [ -n "$PY" ] && break
    command -v "$cand" >/dev/null 2>&1 && PY="$cand"
  done
  echo "Using $("$PY" --version) at $(command -v "$PY")"
  "$PY" -m venv .venv
  # shellcheck disable=SC1091
  . .venv/bin/activate
  pip install --quiet --disable-pip-version-check "jaclang==0.14.0" "jac-client==0.3.12"
  # Incremental state in .jac/ can go stale between builds (seen: runtime "not a function" errors); always build clean.
  rm -rf .jac
  jac build main.jac
fi

node scripts/prerender.mjs
