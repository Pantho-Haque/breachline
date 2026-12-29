#!/bin/bash
# Pack characters for the game, two at a time (a few minutes each):  tools/cast/pack.sh [mama helper …]   (none = all six)
# Needs blender-final/source/<name>.blend. Then `pnpm assets` (local) and `pnpm assets:glb` (compressed) pick them up.
cd "$(dirname "$0")/../.." || exit 1
export B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
[ $# -eq 0 ] && set -- rider mama helper news guard ammu
printf '%s\n' "$@" | xargs -P "${JOBS:-2}" -I{} sh -c '"$B" -b blender-final/source/{}.blend -P tools/cast/pack.py -- {} 2>&1 | grep -E "triangles|photographed|Error|error"'
