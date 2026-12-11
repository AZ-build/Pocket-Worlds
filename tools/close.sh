#!/bin/bash
# close.sh world out.png pose yaw [extra js]
W=$1; OUT=$2; POSE=${3:-stand}; YAW=${4:-0.6}; EX=$5
CLIP=${CLIP:-'{"x":40,"y":430,"width":313,"height":360}'} DSF=${DSF:-2} node /home/claude/tools/shot.js "world=$W&light=${LIGHT:-day}" $OUT ${WAIT:-2500} 0 0 "(()=>{const {engine,world}=window.__pw; const c=world.creatures[0]; c.pos.x=${X:-0}; c.pos.z=${Z:--1.6}; c.yaw=$YAW; c.alt=0; c.surface='floor'; c.plan=[{type:'pose',pose:'$POSE',dur:999,look:'none'}]; c.activity='test'; $EX })()"
