#!/usr/bin/env bash
# 下载浏览器端姿态识别所需的 MediaPipe tasks-vision 与 Pose Landmarker 模型（约 45MB）
# 产物目录：static/vendor/mediapipe/{vision_bundle.mjs,wasm/*,models/*.task}
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
V="$ROOT/static/vendor/mediapipe"
MODEL_BASE="https://storage.googleapis.com/mediapipe-models/pose_landmarker"
PKG="${TASKS_VISION_PKG:-@mediapipe/tasks-vision}"

mkdir -p "$V/wasm" "$V/models"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[1/3] npm pack $PKG"
( cd "$TMP" && npm pack "$PKG" --silent >/dev/null && tar xzf ./*.tgz )
cp "$TMP"/package/wasm/* "$V/wasm/"
cp "$TMP"/package/vision_bundle.mjs "$V/"
cp "$TMP"/package/LICENSE "$V/"

echo "[2/3] download pose_landmarker models"
for m in full lite; do
  curl -fsSL -o "$V/models/pose_landmarker_$m.task" \
    "$MODEL_BASE/pose_landmarker_$m/float16/latest/pose_landmarker_$m.task"
done

echo "[3/3] done -> $V"
du -sh "$V"
