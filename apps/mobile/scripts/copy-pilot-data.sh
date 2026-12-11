#!/usr/bin/env bash
# Copy the private San Mateo pilot data into the app for a personal build.
#
#   npm run copy-pilot-data                    # from ../../data/pilot/netlify/nosh-lunch-pick/data.json
#   npm run copy-pilot-data -- /path/to/data.json
#
# The destination (assets/pilot/data.json) is git-ignored so it never reaches
# the public repository, but it is NOT in .easignore, so EAS cloud builds
# upload and bundle it (see the repository-root .easignore).
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
src="${1:-$here/../../data/pilot/netlify/nosh-lunch-pick/data.json}"
dest="$here/assets/pilot/data.json"

if [ ! -f "$src" ]; then
  echo "No data file at: $src" >&2
  echo "Pass the path to the lunch-pick data.json: npm run copy-pilot-data -- /path/to/data.json" >&2
  exit 1
fi

node -e '
const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
if (!Array.isArray(d.restaurants) || typeof d.dishes !== "object" || typeof d.nb !== "object") {
  console.error("That file does not look like the lunch-pick data (restaurants, dishes, nb).");
  process.exit(1);
}
console.log(`${d.area || "?"}, built ${d.built || "?"}: ${d.restaurants.length} restaurants, ${Object.keys(d.dishes).length} dishes`);
' "$src"

mkdir -p "$(dirname "$dest")"
# Replace rather than overwrite: a read-only source gives a read-only copy,
# which a later plain `cp` (a data update) could not write over.
rm -f "$dest"
cp "$src" "$dest"
chmod u+w "$dest"
echo "Copied to $dest (git-ignored). Restart Expo with: EXPO_PUBLIC_NOSH_MODE=personal npx expo start -c"
