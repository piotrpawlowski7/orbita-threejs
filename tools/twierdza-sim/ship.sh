#!/bin/sh
# ship.sh <message-file>: checks, commit, push, wait for GitHub Pages, then check every asset live
set -e
cd "$(dirname "$0")/../.."
node tools/twierdza-sim/golden.mjs
log=$(mktemp); node tools/twierdza-sim/skills.mjs > "$log" 2>&1 || { tail -20 "$log"; echo 'RULE TESTS FAILED: nothing was published'; exit 1; }
tail -1 "$log"
node tools/twierdza-sim/lang.mjs
git diff --quiet HEAD -- twierdza/ && echo "classic untouched"
rm -rf .playwright-mcp
git add index.html zamrok twierdza-hd tools
git commit -q -F "$1"
git push -q origin main
sha=$(git rev-parse HEAD | cut -c1-7)
for i in $(seq 1 40); do
  s=$(gh api repos/piotrpawlowski7/orbita-threejs/pages/builds/latest --jq '.status+" "+.commit[0:7]')
  [ "$s" = "built $sha" ] && break
  sleep 10
done
echo "$s"
B=https://piotrpawlowski7.github.io/orbita-threejs/zamrok
bad=0; n=0
for f in $(git ls-files zamrok/assets | grep -E 'webp|png|jpg' | sed 's#zamrok/##'); do
  n=$((n+1)); c=$(curl -s -o /dev/null -w '%{http_code}' "$B/$f"); [ "$c" = 200 ] || { bad=$((bad+1)); echo "$c $f"; }
done
echo "$n assets, $bad bad"
curl -s "$B/" | cmp - zamrok/index.html && curl -s "$B/lang-en.js" | cmp - zamrok/lang-en.js && echo "live page = local page"
