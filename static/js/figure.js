// figure.js — 陪练用火柴人示范动画（把 exercise.demo 的 a/b 两套关节姿势按相位插值）
import { setupCanvas } from './util.js';

const BONES = [
  ['head', 'shoulder'], ['shoulder', 'elbow'], ['elbow', 'wrist'],
  ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'toe'],
];

export function drawFigure(canvas, demo, phase, { accent = '#c8f53b', ghost = true, floor = true } = {}) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  const s = Math.min(w / 1.06, h / 0.70);
  const ox = (w - 1.04 * s) / 2;
  const oy = (h - 0.70 * s) / 2;
  const map = (p) => [ox + (p[0] - 0.0) * s, oy + (p[1] - 0.24) * s];

  // 地面
  if (floor) {
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    const fy = map([0, 0.84])[1];
    ctx.beginPath(); ctx.moveTo(ox - 10, fy); ctx.lineTo(w, fy); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 目标姿势虚影
  if (ghost && demo.b) {
    ctx.strokeStyle = 'rgba(63,224,208,.22)';
    ctx.lineWidth = Math.max(2, s * 0.008);
    ctx.setLineDash([4, 5]);
    for (const [a, b] of BONES) {
      const pa = demo.b[a], pb = demo.b[b];
      if (!pa || !pb) continue;
      const [x1, y1] = map(pa), [x2, y2] = map(pb);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // 插值
  const k = (1 - Math.cos(phase * Math.PI * 2)) / 2;
  const pose = {};
  for (const name of Object.keys(demo.a)) {
    const pa = demo.a[name], pb = (demo.b && demo.b[name]) || pa;
    pose[name] = [pa[0] + (pb[0] - pa[0]) * k, pa[1] + (pb[1] - pa[1]) * k];
  }

  // 骨架
  ctx.lineCap = 'round';
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 16;
  ctx.lineWidth = Math.max(4, s * 0.016);
  for (const [a, b] of BONES) {
    const pa = pose[a], pb = pose[b];
    if (!pa || !pb) continue;
    const [x1, y1] = map(pa), [x2, y2] = map(pb);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // 头部
  const [hx, hy] = map(pose.head);
  const hr = Math.max(8, s * 0.045);
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();

  // 关节高亮
  ctx.fillStyle = '#0a0e13';
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2, s * 0.01);
  for (const name of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) {
    if (!pose[name]) continue;
    const [x, y] = map(pose[name]);
    ctx.beginPath(); ctx.arc(x, y, Math.max(3, s * 0.014), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  return { k };
}