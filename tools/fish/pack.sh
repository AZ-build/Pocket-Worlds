#!/bin/sh
# Rebuild the sculpted fish: dump species data, build in Blender, pack with gltfpack.
# Needs: node, blender (4.x, with python3-numpy), gltfpack (npm i -g gltfpack)
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT="$HERE/../.."
TMP=$(mktemp -d)
node --import "$HERE/reg.mjs" "$HERE/dump.mjs" > "$TMP/species.json"
blender -b -P "$HERE/build_fish.py" -- "$TMP/species.json" "$TMP" "$@" | grep BUILT
for f in "$TMP"/*.raw.glb; do
  id=$(basename "$f" .raw.glb)
  gltfpack -i "$f" -o "$ROOT/assets/fish/$id.glb" -cc -kn -km -kv -vtf
done
ls -la "$ROOT/assets/fish"
