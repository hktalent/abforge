// 运行：node --test tests/analyzers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angleDeg, createAnalyzer, grade, pickSide, MedianFilter,
} from '../static/js/analyzers.js';

function blankLm() {
  const lm = [];
  for (let i = 0; i < 33; i++) lm.push({ x: 0.5, y: 0.5, z: 0, visibility: 1 });
  return lm;
}
function rot(v, deg) {
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}
function norm(v) { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; }
function add(p, v, k) { return { x: p.x + v.x * k, y: p.y + v.y * k }; }

// 构造一个以 hip 为顶点、夹角为 angle 的侧视姿态（肩-髋-膝）
function repSide(angle, side = 'L', dx = 0, { hipLift = 0, kneeBend = 180 } = {}) {
  const idx = side === 'L'
    ? { sh: 11, hip: 23, knee: 25, ank: 27 }
    : { sh: 12, hip: 24, knee: 26, ank: 28 };
  const hip = { x: 0.5 + dx, y: 0.72 - hipLift };
  const dKnee = norm({ x: 0.5, y: -0.25 });
  const knee = add(hip, dKnee, 0.3);
  const dSh = rot(dKnee, -angle);              // 肩方向与膝方向夹角 = angle
  const sh = add(hip, dSh, 0.28);
  const dThigh = { x: knee.x - hip.x, y: knee.y - hip.y };
  const dShin = rot(norm(dThigh), -(180 - kneeBend));
  const ankle = add(knee, dShin, 0.28);
  return { sh, hip, knee, ankle, idx };
}
function repLm(angle, opts = {}) {
  const lm = blankLm();
  const p = repSide(angle, 'L', 0, opts);
  const q = repSide(angle, 'R', 0.01, opts);
  for (const o of [p, q]) {
    lm[o.idx.sh] = { ...o.sh, z: 0, visibility: 1 };
    lm[o.idx.hip] = { ...o.hip, z: 0, visibility: 1 };
    lm[o.idx.knee] = { ...o.knee, z: 0, visibility: 1 };
    lm[o.idx.ank] = { ...o.ank, z: 0, visibility: 1 };
  }
  return lm;
}

// 构造 肩-髋-踝 夹角为 angle 的平板姿态；hipBelow=true 表示髋在肩踝连线下方（塌腰）
function plankLm(angle, { hipBelow = true } = {}) {
  const lm = blankLm();
  const hip = { x: 0.5, y: 0.6 };
  const dSh = norm({ x: -1, y: 0.02 });
  const dAnk = rot(dSh, (hipBelow ? 1 : -1) * angle);
  const sh = add(hip, dSh, 0.3);
  const ankle = add(hip, dAnk, 0.45);
  for (const [i, p] of [[11, sh], [12, sh], [23, hip], [24, hip], [27, ankle], [28, ankle]]) {
    lm[i] = { ...p, z: 0, visibility: 1 };
  }
  return lm;
}

function ease(t) { return t * t * (3 - 2 * t); }

test('angleDeg / grade / MedianFilter 基础', () => {
  assert.equal(Math.round(angleDeg({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })), 90);
  assert.equal(grade(93), 'A');
  assert.equal(grade(59), 'F');
  assert.equal(grade(null), null);
  const f = new MedianFilter(5);
  [1, 2, 100, 3, 2, 2].forEach(v => f.push(v));
  assert.equal(f.last, 2);
});

test('卷腹：3 次干净动作 → 计数 3、满分附近', () => {
  const cfg = {
    type: 'rep', angle: ['shoulder', 'hip', 'knee'], smooth: 5, up: { lte: 62 }, down: { gte: 85 }, startState: 'down',
    rom: { good: 56, tolerance: 5, penalty: 2.6, maxPenalty: 45, warn: '幅不够' },
    rules: [
      { type: 'tempo', minSec: 1.4, penalty: 15, warn: '太快' },
      { type: 'hipLift', maxRiseRatio: 0.12, penalty: 18, warn: '屁股抬起' },
    ],
  };
  const an = createAnalyzer(cfg, 'L');
  let reps = 0, lastScore = null;
  for (let f = 0; f < 30 * 8; f++) {
    const tms = f * 1000 / 30;
    const p = (tms / 1000 % 2.4) / 2.4;      // 2.4 秒 1 次
    let ang;
    if (p < 0.3) ang = 100 - 55 * ease(p / 0.3);
    else if (p < 0.45) ang = 45;
    else ang = 45 + 55 * ease((p - 0.45) / 0.55);
    const r = an.feed(repLm(ang), tms);
    if (r.rep) { reps++; lastScore = r.rep.score; }
  }
  assert.equal(reps, 3);
  assert.equal(an.summary().reps, 3);
  assert.ok(lastScore >= 90, '干净动作应 >= 90，实际 ' + lastScore);
});

test('卷腹：幅度不够 + 太快 + 抬屁股 都会扣分并给提示', () => {
  const cfg = {
    type: 'rep', angle: ['shoulder', 'hip', 'knee'], smooth: 3, up: { lte: 70 }, down: { gte: 88 },
    rom: { good: 56, tolerance: 5, penalty: 2.6, maxPenalty: 45, warn: '幅度不够' },
    rules: [
      { type: 'tempo', minSec: 1.4, penalty: 15, warn: '太快' },
      { type: 'hipLift', maxRiseRatio: 0.12, penalty: 18, warn: '屁股抬起' },
    ],
  };
  const an = createAnalyzer(cfg, 'L');
  let rep = null;
  for (let f = 0; f < 30 * 2 && !rep; f++) {
    const tms = f * 1000 / 30;
    const p = (tms / 1000 % 0.8) / 0.8;       // 0.8 秒 1 次 → 太快
    let ang = p < 0.5 ? 100 - 32 * ease(p / 0.5) : 68 + 32 * ease((p - 0.5) / 0.5);
    const lift = 0.08 * (p < 0.2 ? ease(p / 0.2) : p < 0.7 ? 1 : 1 - ease((p - 0.7) / 0.3));
    const r = an.feed(repLm(ang, { hipLift: lift }), tms);
    if (r.rep) rep = r.rep;
  }
  assert.ok(rep, '应产出一次计数');
  assert.ok(rep.score <= 60, '三项都犯应低分，实际 ' + rep.score);
  assert.ok(rep.cues.includes('幅度不够'));
  assert.ok(rep.cues.includes('太快'));
  assert.ok(rep.cues.includes('屁股抬起'));
});

test('仰卧抬腿：直膝干净 2 次', () => {
  const cfg = {
    type: 'rep', angle: ['shoulder', 'hip', 'knee'], smooth: 5, up: { lte: 105 }, down: { gte: 160 },
    rom: { good: 98, tolerance: 6, penalty: 2.0, maxPenalty: 45, warn: '行程不完整' },
    rules: [{ type: 'tempo', minSec: 1.6, penalty: 15, warn: '太快' },
            { type: 'auxAngleAtPeak', joints: ['hip', 'knee', 'ankle'], gte: 140, penalty: 12, warn: '膝盖弯' }],
  };
  const an = createAnalyzer(cfg, 'L');
  let reps = 0, cue = null;
  for (let f = 0; f < 30 * 7; f++) {
    const tms = f * 1000 / 30;
    const p = (tms / 1000 % 3.0) / 3.0;
    let ang;
    if (p < 0.4) ang = 178 - 88 * ease(p / 0.4);
    else if (p < 0.55) ang = 90;
    else ang = 90 + 88 * ease((p - 0.55) / 0.45);
    const r = an.feed(repLm(ang, { kneeBend: 175 }), tms);
    if (r.rep) { reps++; cue = r.rep.cues; }
  }
  assert.equal(reps, 2);
  assert.deepEqual(cue, []);
});

test('平板支撑：标准保持 3 秒满分；塌腰扣分并提示', () => {
  const cfg = {
    type: 'hold', angle: ['shoulder', 'hip', 'ankle'], smooth: 5, toleranceDeg: 9, penaltyPerDeg: 1.8,
    minScore: 20, warnSag: '塌腰了', warnPike: '屁股撅了', aux: [],
  };
  const good = createAnalyzer(cfg, 'L');
  for (let f = 0; f <= 90; f++) good.feed(plankLm(180), f * 1000 / 30);
  const gs = good.summary();
  assert.ok(gs.score >= 95, '标准平板应接近满分，实际 ' + gs.score);
  assert.ok(Math.abs(gs.hold_sec - 3) <= 0.2, 'hold_sec≈3 实际 ' + gs.hold_sec);

  const bad = createAnalyzer(cfg, 'L');
  let last = null;
  for (let f = 0; f <= 90; f++) last = bad.feed(plankLm(158, { hipBelow: true }), f * 1000 / 30);
  const bs = bad.summary();
  assert.ok(bs.score < 85 && bs.score > 60, '塌腰应扣到 60~85，实际 ' + bs.score);
  assert.equal(last.live.cue, '塌腰了');
  assert.ok(bs.cues.includes('塌腰了'));
});

test('登山跑：左右交替计数 + 左右失衡扣分', () => {
  const cfg = {
    type: 'rep_alt', angleBySide: ['shoulder', 'hip', 'knee'], plankAngle: ['shoulder', 'hip', 'ankle'], smooth: 3,
    up: { lte: 98 }, down: { gte: 142 },
    rom: { good: 90, tolerance: 6, penalty: 2.2, maxPenalty: 40, warn: '提膝不够' },
    rules: [{ type: 'tempo', minSec: 0.3, penalty: 12, warn: '太慢/太弹' }],
    imbalance: { maxRatio: 0.35, penalty: 10, warn: '左右不均' },
  };
  function climber(lAng, rAng) {
    const lm = blankLm();
    const p = repSide(lAng, 'L', 0);
    const q = repSide(rAng, 'R', 0.01);
    for (const o of [p, q]) {
      lm[o.idx.sh] = { ...o.sh, z: 0, visibility: 1 };
      lm[o.idx.hip] = { ...o.hip, z: 0, visibility: 1 };
      lm[o.idx.knee] = { ...o.knee, z: 0, visibility: 1 };
      lm[o.idx.ank] = { ...o.ank, z: 0, visibility: 1 };
    }
    return lm;
  }
  const an = createAnalyzer(cfg, 'L');
  let reps = 0;
  // 故意只抬左膝：右腿一直伸直（角度 ~160）
  for (let cycle = 0; cycle < 6; cycle++) {
    for (let f = 0; f < 24; f++) {
      const tms = cycle * 800 + f * 1000 / 30;
      const ang = f < 12 ? 160 - 80 * Math.sin(Math.PI * f / 12) : 80 + 80 * Math.sin(Math.PI * (f - 12) / 11.9);
      const r = an.feed(climber(ang, 165), tms);
      if (r.rep) { reps++; assert.equal(r.rep.side, 'L'); }
    }
  }
  assert.equal(reps, 6);
  const s = an.summary();
  assert.equal(s.counts.L, 6);
  assert.equal(s.counts.R, 0);
  assert.ok(s.cues.includes('左右不均'), '单侧 6 次应触发失衡提示');
  assert.equal(s.imbalance_penalty, 10);
});

test('pickSide：可见度低的一侧不选', () => {
  const lm = blankLm();
  for (const i of [11, 23, 25, 27]) lm[i].visibility = 0.2;
  assert.equal(pickSide(lm), 'R');
});