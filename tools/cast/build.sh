#!/bin/zsh
# Rebuilds the finished character files from blender-final/source:  tools/cast/build.sh [rider mama helper news guard ammu]
# Bodies and movements → blender-final/characters/<name>.blend, then blender-final/tokkor.blend with all six. Two Blenders at a time.
# It overwrites those files: your own changes belong in blender-final/my-work, which nothing here touches.
set -e; cd "${0:a:h}/../.."; B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; F=$PWD/blender-final; T=$PWD/blender-final/source/built; mkdir -p $T
all=(rider mama helper news guard ammu); who=(${@:-$all})
one() {
  $B -b $F/source/$1.blend --python-exit-code 1 -P tools/cast/moves.py -- $1 - $F/source/clips.npz $F/source/work.npz $T/$1.blend > $T/$1.log 2>&1 || { echo "$1 failed: $T/$1.log"; return 1 }
  grep -E "arm short|CHECK" $T/$1.log | cut -c1-200
  $B -b $T/$1.blend --python-exit-code 1 -P tools/cast/stage.py -- $F/characters/$1.blend 2>&1 | grep -E "STAGED|Error"
}
for ((i = 1; i <= $#who; i += 2)); do
  one $who[i] & a=$!; if [[ -n $who[i+1] ]]; then one $who[i+1]; fi; wait $a
done
parts=(); for n in $all; do parts+=($n=$T/$n.blend); [[ -f $T/$n.blend ]] || { echo "tokkor.blend not rebuilt: no $n yet, run without names"; exit 1 }; done
$B -b $F/old/first-cast.blend --python-exit-code 1 -P tools/cast/stage.py -- $F/tokkor.blend $parts 2>&1 | grep -E "STAGED|Error"
rm -f $F/tokkor.blend1 $F/characters/${^all}.blend1 $T/${^all}.blend1
