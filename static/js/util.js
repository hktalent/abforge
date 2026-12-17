// util.js — 通用小工具
import { t, getLang } from './i18n.js';

export function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

let toastTimer = null;
export function toast(msg, ms = 2200) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const WD_ZH = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const WD_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function wdName(i) { return (getLang() === 'en' ? WD_EN : WD_ZH)[i] || ''; }
export function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fmtMD(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}`;
}
export function fmtDateCN(iso) {
  const d = new Date(iso + 'T00:00:00');
  const wd = wdName((d.getDay() + 6) % 7);
  if (getLang() === 'en') return `${MON_EN[d.getMonth()]} ${d.getDate()} ${wd}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${wd}`;
}
export function gradeClass(score) {
  if (score === null || score === undefined) return '';
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}
export function gradeLetter(score) {
  if (score === null || score === undefined) return '—';
  if (score >= 95) return 'S';
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}
export function scoreColor(score) {
  if (score === null || score === undefined) return '#8a9bb0';
  if (score >= 90) return '#c8f53b';
  if (score >= 80) return '#3fe0d0';
  if (score >= 70) return '#ffb020';
  return '#ff6b6b';
}
export function fmtDuration(sec) {
  sec = Math.round(sec || 0);
  const m = Math.floor(sec / 60), s = sec % 60;
  if (getLang() === 'en') return m ? `${m}m ${s}s` : `${s}s`;
  return m ? `${m}分${s}秒` : `${s}秒`;
}
export function sourceName(src) {
  const zh = { camera: '摄像头跟练', follow: '视频陪练', manual: '手动记录' };
  const en = { camera: 'Camera', follow: 'Coach', manual: 'Manual' };
  return (getLang() === 'en' ? en : zh)[src] || src;
}

export function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement.clientWidth || 320;
  const h = canvas.clientHeight || 150;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// 折线图：series = [{name, color, values:[num|null]}], labels:[str]
export function lineChart(canvas, labels, series) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  const pad = { l: 34, r: 10, t: 12, b: 22 };
  const all = series.flatMap(s => s.values.filter(v => v !== null && v !== undefined));
  if (!all.length) {
    ctx.fillStyle = '#6d7f95'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(t('暂无数据'), w / 2, h / 2);
    return;
  }
  let min = Math.min(...all), max = Math.max(...all);
  if (max - min < 1e-6) { max += 1; min -= 1; }
  const span = max - min;
  min -= span * 0.12; max += span * 0.12;
  const n = Math.max(labels.length, ...series.map(s => s.values.length));
  const X = (i) => pad.l + (n === 1 ? 0 : (w - pad.l - pad.r) * i / (n - 1));
  const Y = (v) => pad.t + (h - pad.t - pad.b) * (1 - (v - min) / (max - min));
  // 网格
  ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const y = pad.t + (h - pad.t - pad.b) * g / 3;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
    ctx.fillStyle = '#6d7f95'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
    ctx.fillText((max - (max - min) * g / 3).toFixed(0), pad.l - 4, y + 3);
  }
  // 标签
  ctx.textAlign = 'center'; ctx.fillStyle = '#6d7f95'; ctx.font = '10px sans-serif';
  const step = Math.max(1, Math.ceil(n / 5));
  labels.forEach((lb, i) => { if (i % step === 0 || i === n - 1) ctx.fillText(lb, X(i), h - 6); });
  // 线
  series.forEach(s => {
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    let started = false;
    ctx.beginPath();
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) { started = false; return; }
      const x = X(i), y = Y(v);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    });
    ctx.stroke();
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      ctx.beginPath(); ctx.arc(X(i), Y(v), 3, 0, Math.PI * 2); ctx.fill();
    });
  });
}

export function barChart(canvas, labels, values, color = '#3fe0d0') {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  const pad = { l: 8, r: 8, t: 14, b: 20 };
  const maxV = Math.max(1, ...values);
  const n = values.length || 1;
  const bw = (w - pad.l - pad.r) / n;
  values.forEach((v, i) => {
    const bh = (h - pad.t - pad.b) * (v / maxV);
    const x = pad.l + i * bw + bw * 0.2, y = h - pad.b - bh, ww = bw * 0.6;
    const g = ctx.createLinearGradient(0, y, 0, h - pad.b);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(63,224,208,.15)');
    ctx.fillStyle = v ? g : 'rgba(255,255,255,.05)';
    const r = Math.min(5, ww / 2);
    ctx.beginPath();
    ctx.moveTo(x, h - pad.b); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.lineTo(x + ww - r, y); ctx.quadraticCurveTo(x + ww, y, x + ww, y + r); ctx.lineTo(x + ww, h - pad.b); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6d7f95'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(labels[i] || '', x + ww / 2, h - 5);
    if (v) { ctx.fillStyle = '#c7d3e2'; ctx.fillText(String(v), x + ww / 2, Math.max(10, y - 4)); }
  });
}