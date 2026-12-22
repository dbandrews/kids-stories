#!/bin/sh
# Deploys the voices to your own Modal account and prints the link that connects a browser to them.
# The address and the code are made once and kept in .env.voices, which git ignores. Delete that file to get new ones.
set -e
cd "$(dirname "$0")/.."
SITE=${SITE:-https://dbandrews.github.io/kids-stories/}
if [ ! -f .env.voices ]; then
  umask 077
  rand() { python3 -c "import secrets; print(secrets.token_hex($1))"; }
  printf 'VOICES_LABEL=voices-%s\nVOICES_CODE=%s\n' "$(rand 6)" "$(rand 16)" > .env.voices
fi
. ./.env.voices
export VOICES_LABEL
modal secret create --force kids-stories-voices VOICES_CODE="$VOICES_CODE" > /dev/null
log=$(mktemp); trap 'rm -f "$log"' EXIT
modal deploy server/voices.py > "$log" 2>&1 || { cat "$log"; exit 1; }
HOST=$(tr -d '\n ' < "$log" | grep -oE "[a-z0-9-]+--[a-z0-9-]*$VOICES_LABEL[a-z0-9.-]*\.modal\.direct" | head -1 | sed 's/\.modal\.direct$//')
[ -n "$HOST" ] || { cat "$log"; echo "No address found above."; exit 1; }
printf 'VOICES_LABEL=%s\nVOICES_CODE=%s\nLINK=%s\n' "$VOICES_LABEL" "$VOICES_CODE" "'$SITE#voices=$HOST:$VOICES_CODE'" > .env.voices
echo "Open this once in each browser that should use the fast voices, and keep it to yourself:"
sed -n "s/^LINK='\(.*\)'/\1/p" .env.voices
