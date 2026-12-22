#!/bin/sh
# Rebuilds lib/anthropic.js: the official Anthropic TypeScript SDK as one minified browser module.
# Only needed to move to a newer SDK. Usage: sh tools/build-sdk.sh
set -eu
SDK=1.24.0
ESBUILD=0.28.2
LIB=$(cd "$(dirname "$0")/../lib" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cd "$TMP"
npm init -y >/dev/null
npm install --silent --no-audit --no-fund --save-exact "@anthropic-ai/sdk@$SDK" "esbuild@$ESBUILD"
echo 'export { default } from "@anthropic-ai/sdk";' > entry.js
npx esbuild entry.js --bundle --minify --format=esm --platform=browser --target=es2022 --legal-comments=none \
  --banner:js="/* @anthropic-ai/sdk $SDK, bundled with esbuild $ESBUILD by tools/build-sdk.sh. Apache-2.0, see anthropic.LICENSE.txt */" \
  --outfile="$LIB/anthropic.js"
{ cat node_modules/@anthropic-ai/sdk/LICENSE; printf '\n\n'; cat node_modules/@anthropic-ai/sdk/LICENSE-MIT; } > "$LIB/anthropic.LICENSE.txt"
