#!/bin/bash
# build-body.sh module SPEC out-name [voxel] [faces] [smooth] [pose]
set -e
node /home/claude/tools/dump-rig.js $1 $2 /tmp/$3.json ${7:-stand}
/home/claude/bpyenv/bin/python /home/claude/tools/blender/body.py /tmp/$3.json /home/claude/pocket-worlds/assets/creatures/$3.bin ${4:-0.011} ${5:-6000} ${6:-10} 2>&1 | grep -E "outside|final|wrote|Error"
