#!/bin/bash
# Make the finished guns light for the game, two at a time:  tools/guns/pack.sh [pip ranger …]   (none = all 13)
# assets-src/guns/hd/<id>.blend → assets-src/guns/game/<id>.glb. Then `pnpm assets` and `pnpm assets:glb`.
cd "$(dirname "$0")/../.." || exit 1
export B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
[ $# -eq 0 ] && set -- pip needle hornet wasp gale brute ranger lancer halberd mauler kite longbow knife
printf '%s\n' "$@" | xargs -P "${JOBS:-2}" -I{} sh -c '"$B" -b assets-src/guns/hd/{}.blend -P tools/guns/pack.py -- {} 2>&1 | grep -E "→|PACKED|Error|error|line [0-9]+, in|never seen"'
