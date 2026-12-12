#!/bin/bash
# Assemble the demo video from the real frames.
#
# Every input is something the pipeline actually produced. The one scene with
# motion is the edited clip itself - the real MP4 the on-device renderer
# produced - placed on a dark canvas beside the claim it demonstrates.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK=/tmp/ec_video
OUT="$ROOT/video"
FONT="$ROOT/public/fonts/Roboto-Bold.ttf"
CLIP=/tmp/ecproto/real_out2.mp4

mkdir -p "$WORK/scenes" "$OUT"

# ---------------------------------------------------------------- #
# Helper: a still frame becomes a clip segment, with a slow zoom so  #
# the video has motion without faking anything.                       #
# ---------------------------------------------------------------- #
still_scene () {
  local png="$1" seconds="$2" out="$3"
  # A slow zoom-in: the picture moves, the content does not change.
  ffmpeg -y -v error -loop 1 -i "$png" -t "$seconds" \
    -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080:x='(in_w-1920)/2+26*sin(t*0.3)':y='(in_h-1080)/2+16*sin(t*0.21)',fps=30" \
    -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p "$out"
}

echo "rendering still scenes…"

# 1 · title
still_scene "$WORK/deck0.png" 5 "$WORK/scenes/01.mp4"
# 2 · the problem
still_scene "$WORK/deck1.png" 7 "$WORK/scenes/02.mp4"
# 3 · the insight (worker in the pool)
still_scene "$WORK/deck2.png" 7 "$WORK/scenes/03.mp4"
# 4 · how it works
still_scene "$WORK/deck3.png" 8 "$WORK/scenes/04.mp4"

# 5 · THE REAL CLIP, in motion, on a dark canvas.
#     The clip is the artefact. It plays beside the claim it proves.
if [ ! -f "$CLIP" ]; then
  echo "missing $CLIP" >&2
  exit 1
fi
ffmpeg -y -v error -f lavfi -i "color=c=0x0b0b0f:s=1920x1080:r=30:d=6" -i "$CLIP" -t 6 \
  -filter_complex "[1:v]scale=-2:900,pad=iw:ih:(ow-iw)/2:0:color=0x0b0b0f[vclip];[0:v][vclip]overlay=x=90:y=90,drawtext=fontfile=$FONT:text='The artefact':fontcolor=0x7c5cff:fontsize=44:x=1060:y=140,drawtext=fontfile=$FONT:text='Rendered on the creator':fontcolor=white:fontsize=46:x=1060:y=230,drawtext=fontfile=$FONT:text='device, in wasm.':fontcolor=white:fontsize=46:x=1060:y=286,drawtext=fontfile=$FONT:text='1080x1920. 8 seconds.':fontcolor=0x9b9ba6:fontsize=32:x=1060:y=390,drawtext=fontfile=$FONT:text='Caption, brand watermark':fontcolor=0x9b9ba6:fontsize=32:x=1060:y=440,drawtext=fontfile=$FONT:text='and AI disclosure burned in.':fontcolor=0x9b9ba6:fontsize=32:x=1060:y=490,drawtext=fontfile=$FONT:text='uploaded_to_server\: false':fontcolor=0x35d07f:fontsize=32:x=1060:y=570" \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -r 30 "$WORK/scenes/05.mp4"

# 6 · THE PRIVATE-FIRST PROOF — the captured request list
still_scene "$WORK/proof.png" 9 "$WORK/scenes/06.mp4"
# 7 · the seven checks, measured
still_scene "$WORK/still0.png" 9 "$WORK/scenes/07.mp4"
# 7 · the provenance record
still_scene "$WORK/still1.png" 9 "$WORK/scenes/08.mp4"
# 8 · competitive analysis
still_scene "$WORK/deck5.png" 9 "$WORK/scenes/09.mp4"
# 9 · market and business value
still_scene "$WORK/deck6.png" 8 "$WORK/scenes/10.mp4"
# 10 · roadmap and close
still_scene "$WORK/deck8.png" 7 "$WORK/scenes/11.mp4"

echo "concatenating…"
cat > "$WORK/list.txt" <<'LIST'
file '/tmp/ec_video/scenes/01.mp4'
file '/tmp/ec_video/scenes/02.mp4'
file '/tmp/ec_video/scenes/03.mp4'
file '/tmp/ec_video/scenes/04.mp4'
file '/tmp/ec_video/scenes/05.mp4'
file '/tmp/ec_video/scenes/06.mp4'
file '/tmp/ec_video/scenes/07.mp4'
file '/tmp/ec_video/scenes/08.mp4'
file '/tmp/ec_video/scenes/09.mp4'
file '/tmp/ec_video/scenes/10.mp4'
file '/tmp/ec_video/scenes/11.mp4'
LIST

ffmpeg -y -v error -f concat -safe 0 -i "$WORK/list.txt" -c copy "$OUT/EdgeCut-Agent-demo.mp4"

echo "done:"
ls -lh "$OUT/EdgeCut-Agent-demo.mp4"
ffprobe -v error -show_entries format=duration -show_entries stream=width,height -of default=nw=1 "$OUT/EdgeCut-Agent-demo.mp4"
