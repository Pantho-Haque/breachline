#!/bin/bash
# Pack characters for the game, one after another (about a minute each):  tools/cast/pack.sh [mama helper …]   (none = all six)
# Needs assets-src/cast/cast.blend (tools/cast/save.py). Then `pnpm assets` (local) and `pnpm assets:glb` (compressed) pick them up.
cd "$(dirname "$0")/../.." || exit 1
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
[ $# -eq 0 ] && set -- rider mama helper news guard ammu
for n in "$@"; do "$B" -b assets-src/cast/cast.blend -P tools/cast/pack.py -- "$n" 2>&1 | grep -E "triangles|Error|error" || exit 1; done
