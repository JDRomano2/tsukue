#!/bin/sh
# Double-click on a Mac, or run ./start-mac-linux.command in a terminal on Linux.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  printf '\nTsukue needs Node.js, which is not installed yet.\n'
  printf 'Install the LTS version from https://nodejs.org and run this file again.\n\n'
  exit 1
fi

exec node scripts/start.mjs
