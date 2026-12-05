#!/bin/bash
# Local setup for ProtoMCP: clone, install, build.
set -e

echo "Setting up ProtoMCP..."

need() {
    if ! command -v "$1" &> /dev/null; then
        echo "Error: $1 is required but not installed. $2"
        exit 1
    fi
}

need git "Install it from https://git-scm.com/downloads"
need bun "Install it from https://bun.sh/"

# The Jac toolchain needs Python 3.12 or newer.
PY=""
for cand in python3.13 python3.12 python3; do
    if command -v "$cand" &> /dev/null && "$cand" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)'; then
        PY="$cand"
        break
    fi
done
if [ -z "$PY" ]; then
    echo "Error: Python 3.12 or newer is required. Install it from https://www.python.org/downloads/"
    exit 1
fi

echo "Cloning ProtoMCP repository..."
git clone https://github.com/SahanUday/ProtoMCP.git
cd ProtoMCP

echo "Installing dependencies..."
bun install

echo "Building (Jac client bundle + prerendered pages)..."
PYTHON="$PY" bash scripts/vercel-build.sh

echo ""
echo "Setup complete! Next steps:"
echo "1. cd ProtoMCP"
echo "2. bun run dev"
echo "3. Open http://127.0.0.1:3000"
