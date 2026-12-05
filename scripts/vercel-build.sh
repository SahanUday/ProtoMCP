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

  # Jac 0.14 can compile a plain call to a prop callback (e.g. `onClose()`) into `new onClose()`,
  # which throws at runtime. Fail the build if any lowercase constructor call sneaks in.
  if grep -rnE "new [a-z][A-Za-z0-9_]*\(" .jac/client/compiled --include=*.js | grep -vE "node_modules|client_runtime|pwa_runtime"; then
    echo "ERROR: Jac emitted 'new <fn>(...)' for a function call. Write it as props.<fn>(...) instead." >&2
    exit 1
  fi
fi

node scripts/prerender.mjs
