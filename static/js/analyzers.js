// analyzers.js — 纯 JS 的动作判定与打分逻辑（浏览器 + Node 均可运行，便于单元测试）
// 角度是二维图像平面上的关节夹角（度），阈值来自 app/exercises.py 的 analyzer 配置。

export const LM = {
  lShoulder: 11, rShoulder: 12,
  lElbow: 13, rElbow: 14,
  lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24,
  lKnee: 25, rKnee: 26,
  lAnkle: 27, rAnkle: 28,
};

// 关节名 -> [左, 右] 关键点下标
const JOINT_IDX = {
  shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16],
  hip: [23, 24], knee: [25, 26], ankle: [27, 28],
};

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
export function round1(v) { return Math.round(v * 10) / 10; }

export function angleDeg(a, b, c) {
  // 以 b 为顶点的夹角（度）
  const v1x = a.x - b.x, v1y = a.y - b.y;
  const v2x = c.x - b.x, v2y = c.y - b.y;
  const n1 = Math.hypot(v1x, v1y), n2 = Math.hypot(v2x, v2y);
  if (n1 < 1e-6 || n2 < 1e-6) return null;
  const cos = clamp((v1x * v2x + v1y * v2y) / (n1 * n2), -1, 1);
  return Math.acos(cos) * 180 / Math.PI;
}

export function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

export function getJoint(lm, side, name) {
  const idx = JOINT_IDX[name];
  if (!idx) return null;
  return lm[side === 'L' ? idx[0] : idx[1]] || null;
}

export function visible(lm, side, names, minVis = 0.45) {
  if (!lm) return false;
  for (const n of names) {
    const p = getJoint(lm, side, n);
    if (!p || (p.visibility !== undefined && p.visibility < minVis)) return false;
  }
  return true;
}

// 自动选可见度更高的一侧（侧拍时靠近镜头的一侧）
export function pickSide(lm) {
  const names = ['shoulder', 'hip', 'knee', 'ankle'];
  let best = 'L', bestScore = -1;
  for (const side of ['L', 'R']) {
    let s = 0, ok = true;
    for (const n of names) {
      const p = getJoint(lm, side, n);
      if (!p) { ok = false; break; }
      s += (p.visibility === undefined ? 1 : p.visibility);
    }
    if (ok) s += 0; else s -= 10;
    if (s > bestScore) { bestScore = s; best = side; }
  }
  return best;
}

export class MedianFilter {
  constructor(n = 5) { this.n = n; this.buf = []; }
  push(v) {
    this.buf.push(v);
    if (this.buf.length > this.n) this.buf.shift();
    const sorted = [...this.buf].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }
  get last() { return this.buf.length ? this.buf[this.buf.length - 1] : null; }
  reset() { this.buf = []; }
}

function applyRom(score, peak, rom, cues) {
  // shortfall = 实测最远位置比“标准位置”差多少度
  const shortfall = peak - rom.good;
  if (shortfall > (rom.tolerance || 0)) {
    const pen = Math.min(rom.maxPenalty || 45, (shortfall - (rom.tolerance || 0)) * rom.penalty);
    score -= pen;
    if (rom.warn) cues.push(rom.warn);
    return score - 0;
  }
  return score;
}

function applyAuxAtPeak(score, aux, lm, side, cues) {
  const [an, bn, cn] = aux.joints;
  const a = getJoint(lm, side, an), b = getJoint(lm, side, bn), c = getJoint(lm, side, cn);
  if (!a || !b || !c) return score;
  const ang = angleDeg(a, b, c);
  if (ang === null) return score;
  let bad = false;
  if (aux.gte !== undefined && ang < aux.gte) bad = true;
  if (aux.lte !== undefined && ang > aux.lte) bad = true;
  if (bad) {
    score -= aux.penalty;
    if (aux.warn) cues.push(aux.warn);
  }
  return score;
}

// ---------------------------------------------------------------- 计数型（次数动作）

export class RepAnalyzer {
  constructor(cfg, side) {
    this.cfg = cfg;
    this.side = side;                // 可被外部更新（每帧重新 pickSide 后传入）
    this.filter = new MedianFilter(cfg.smooth || 5);
    this.state = null;               // 'up' | 'down' | null
    this.active = false;             // 当前是否在跟踪一次有效行程
    this.reps = 0;
    this.startT = 0;
    this.peak = null;
    this.auxPeak = null;
    this.auxLm = null;
    this.hipBaseY = null;
    this.minHipY = null;
    this.torsoLen = null;
    this.lastRep = null;
    this.scoreSum = 0;
    this.cueCounts = {};
    this.downHipY = null;
  }

  setSide(side) { if (side) { this.side = side; } }

  // 单帧：返回 { ok, angle, state, reps, rep, live }
  feed(lm, t) {
    const need = this.cfg.angle;
    if (!visible(lm, this.side, need)) {
      return { ok: false, reason: '未检测到完整身体', reps: this.reps, rep: null, live: null };
    }
    const [an, bn, cn] = need;
    const A = getJoint(lm, this.side, an), B = getJoint(lm, this.side, bn), C = getJoint(lm, this.side, cn);
    const raw = angleDeg(A, B, C);
    if (raw === null) return { ok: false, reason: '关键点不可用', reps: this.reps, rep: null, live: null };
    const a = this.filter.push(raw);
    if (this.state === null) {
      this.state = a <= this.cfg.up.lte ? 'up' : 'down';
      this.active = false;
    }
    let rep = null;
    if (this.state === 'down' && a <= this.cfg.up.lte) {
      // 开始向上行程
      this.state = 'up';
      this.active = true;
      this.startT = t;
      this.peak = a;
      this.auxLm = lm;
      // 基线：仰卧在最低点时髋的位置（屏幕 y 最大 = 最贴地）
      this.hipBaseY = this.downHipY !== null ? this.downHipY : B.y;
      this.downHipY = null;
      this.minHipY = B.y;
      this.torsoLen = Math.max(1e-4, dist(A, B));
    } else if (this.state === 'down') {
      // 记录低位时髋部最贴地的位置，作为抬髋判定的基线
      if (this.downHipY === null || B.y > this.downHipY) this.downHipY = B.y;
    } else if (this.state === 'up') {
      if (a < this.peak) { this.peak = a; this.auxLm = lm; }
      if (B.y < this.minHipY) this.minHipY = B.y;
      if (a >= this.cfg.down.gte) {
        this.state = 'down';
        if (this.active) {
          rep = this._finishRep(t, lm);
          this.active = false;
        }
      }
    }
    const live = {
      cue: rep ? rep.cues[0] || null : null,
      phase: this.state,
      lastScore: this.lastRep ? this.lastRep.score : null,
    };
    return { ok: true, angle: round1(a), state: this.state, reps: this.reps, rep, live };
  }

  _finishRep(t, lm) {
    const c = this.cfg;
    let score = 100;
    const cues = [];
    score = applyRom(score, this.peak, c.rom, cues);
    const dur = (t - this.startT) / 1000;
    for (const rule of (c.rules || [])) {
      if (rule.type === 'tempo') {
        if (dur < rule.minSec) { score -= rule.penalty; cues.push(rule.warn); }
      } else if (rule.type === 'hipLift') {
        const rise = (this.hipBaseY - this.minHipY) / this.torsoLen;
        if (rise > rule.maxRiseRatio) { score -= rule.penalty; cues.push(rule.warn); }
      } else if (rule.type === 'auxAngleAtPeak') {
        score = applyAuxAtPeak(score, rule, this.auxLm, this.side, cues);
      } else if (rule.type === 'plankLine') {
        const a = getJoint(this.auxLm, this.side, rule.joints[0]);
        const b = getJoint(this.auxLm, this.side, rule.joints[1]);
        const cc = getJoint(this.auxLm, this.side, rule.joints[2]);
        if (a && b && cc) {
          const ang = angleDeg(a, b, cc);
          const dev = Math.abs(180 - ang);
          if (dev > rule.toleranceDeg) {
            const pen = Math.min(rule.maxPenalty || 20, (dev - rule.toleranceDeg) * rule.penaltyPerDeg);
            score -= pen;
            const cross = (cc.x - a.x) * (b.y - a.y) - (cc.y - a.y) * (b.x - a.x);
            cues.push(cross > 0 ? rule.warnSag : rule.warnPike);
          }
        }
      }
    }
    score = Math.round(clamp(score, 0, 100));
    this.reps += 1;
    const rep = {
      index: this.reps, score, cues, peakAngle: round1(this.peak),
      durationSec: round1(dur), t,
    };
    this.lastRep = rep;
    this.scoreSum += score;
    for (const q of cues) this.cueCounts[q] = (this.cueCounts[q] || 0) + 1;
    return rep;
  }

  summary() {
    const scores = [];
    return {
      reps: this.reps,
      hold_sec: 0,
      score: this.reps ? Math.round(this.scoreSum / this.reps) : null,
      cues: Object.keys(this.cueCounts).sort((a, b) => this.cueCounts[b] - this.cueCounts[a]),
      cue_counts: this.cueCounts,
    };
  }
}

// ---------------------------------------------------------------- 交替计数型（登山跑）

export class AltRepAnalyzer {
  constructor(cfg) {
    this.cfg = cfg;
    this.sides = { L: this._mkSide(), R: this._mkSide() };
    this.reps = 0;
    this.counts = { L: 0, R: 0 };
    this.lastRep = null;
    this.lastUpT = { L: -1e9, R: -1e9 };
    this.scoreSum = 0;
    this.cueCounts = {};
    this.imbalancePenalty = 0;
  }

  _mkSide() {
    return { filter: new MedianFilter((this.cfg && this.cfg.smooth) || 3), state: null };
  }

  feed(lm, t) {
    const c = this.cfg;
    if (!lm) return { ok: false, reason: '未检测到人体', reps: this.reps, rep: null, live: null };
    let any = false;
    let rep = null;
    for (const side of ['L', 'R']) {
      const S = this.sides[side];
      const need = ['shoulder', 'hip', 'knee'];
      if (!visible(lm, side, need, 0.4)) continue;
      const A = getJoint(lm, side, 'shoulder'), B = getJoint(lm, side, 'hip'), C = getJoint(lm, side, 'knee');
      const raw = angleDeg(A, B, C);
      if (raw === null) continue;
      any = true;
      const a = S.filter.push(raw);
      if (S.state === null) S.state = a <= c.up.lte ? 'up' : 'down';
      if (S.state === 'down' && a <= c.up.lte) {
        S.state = 'up';
        // 提膝到位：计 1 次
        let score = 100;
        const cues = [];
        score = applyRom(score, a, c.rom, cues);
        const dt = (t - this.lastUpT[side]) / 1000;
        for (const rule of (c.rules || [])) {
          if (rule.type === 'tempo') {
            if (dt < rule.minSec) { score -= rule.penalty; cues.push(rule.warn); }
          } else if (rule.type === 'plankLine') {
            const pA = getJoint(lm, side, rule.joints[0]);
            const pB = getJoint(lm, side, rule.joints[1]);
            const pC = getJoint(lm, side, rule.joints[2]);
            if (pA && pB && pC) {
              const ang = angleDeg(pA, pB, pC);
              const dev = Math.abs(180 - ang);
              if (dev > rule.toleranceDeg) {
                const pen = Math.min(rule.maxPenalty || 20, (dev - rule.toleranceDeg) * rule.penaltyPerDeg);
                score -= pen;
                const cross = (pC.x - pA.x) * (pB.y - pA.y) - (pC.y - pA.y) * (pB.x - pA.x);
                cues.push(cross > 0 ? rule.warnSag : rule.warnPike);
              }
            }
          }
        }
        score = Math.round(clamp(score, 0, 100));
        this.reps += 1;
        this.counts[side] += 1;
        this.lastUpT[side] = t;
        this.scoreSum += score;
        for (const q of cues) this.cueCounts[q] = (this.cueCounts[q] || 0) + 1;
        rep = { index: this.reps, side, score, cues, peakAngle: round1(a), t };
        this.lastRep = rep;
      } else if (S.state === 'up' && a >= c.down.gte) {
        S.state = 'down';
      }
    }
    if (!any) return { ok: false, reason: '未检测到完整身体', reps: this.reps, rep: null, live: null };
    const live = { cue: rep ? rep.cues[0] || null : null, phase: rep ? rep.side : '', lastScore: this.lastRep ? this.lastRep.score : null };
    return { ok: true, angle: rep ? rep.peakAngle : null, state: 'run', reps: this.reps, rep, live, counts: { ...this.counts } };
  }

  summary() {
    let score = this.reps ? this.scoreSum / this.reps : null;
    const cues = [];
    const im = this.cfg.imbalance;
    let pen = 0;
    if (!score || !im) return {
      reps: this.reps, hold_sec: 0, score: score === null ? null : Math.round(score),
      cues: Object.keys(this.cueCounts), cue_counts: this.cueCounts, counts: { ...this.counts },
    };
    const minor = Math.min(this.counts.L, this.counts.R);
    const major = Math.max(this.counts.L, this.counts.R);
    if (major >= 4 && (major - minor) / major > im.maxRatio) {
      pen = im.penalty;
      cues.push(im.warn);
    }
    score = Math.round(clamp(score - pen, 0, 100));
    return {
      reps: this.reps, hold_sec: 0, score, cues,
      cue_counts: this.cueCounts, counts: { ...this.counts }, imbalance_penalty: pen,
    };
  }
}

// ---------------------------------------------------------------- 保持型（平板支撑）

export class HoldAnalyzer {
  constructor(cfg, side) {
    this.cfg = cfg;
    this.side = side;
    this.filter = new MedianFilter(cfg.smooth || 5);
    this.scoreW = 0;   // Σ score*dt
    this.time = 0;     // Σ dt（秒）
    this.goodTime = 0; // 得分 >= 80 的时间
    this.holdSec = 0;  // 有效保持时间（检测到人且姿态偏差不过大）
    this.lastT = null;
    this.frameScore = null;
    this.frameCue = null;
    this.minScore = null;
    this.devSum = 0; this.devN = 0;
    this.cueCounts = {};
    this.lastCue = null;
  }

  setSide(side) { if (side) this.side = side; }

  feed(lm, t) {
    const c = this.cfg;
    const need = c.angle;
    if (!visible(lm, this.side, need)) {
      this.lastT = null;
      return { ok: false, reason: '未检测到完整身体', live: { holdSec: this.holdSec, score: this._avg(), frameScore: null, cue: null } };
    }
    const [an, bn, cn] = need;
    const A = getJoint(lm, this.side, an), B = getJoint(lm, this.side, bn), C = getJoint(lm, this.side, cn);
    const raw = angleDeg(A, B, C);
    if (raw === null) return { ok: false, reason: '关键点不可用', live: { holdSec: this.holdSec, score: this._avg(), frameScore: null, cue: null } };
    const a = this.filter.push(raw);
    const dev = 180 - a;                       // 正：角度小于 180
    const absDev = Math.abs(dev);
    const cross = (C.x - A.x) * (B.y - A.y) - (C.y - A.y) * (B.x - A.x);
    let score = 100;
    const cues = [];
    if (absDev > c.toleranceDeg) {
      score -= Math.min(70, (absDev - c.toleranceDeg) * c.penaltyPerDeg);
      cues.push(cross > 0 ? c.warnSag : c.warnPike);
    }
    for (const aux of (c.aux || [])) {
      score = applyAuxAtPeak(score, aux, lm, this.side, cues);
    }
    score = clamp(score, c.minScore || 0, 100);
    // 时间加权
    if (this.lastT !== null) {
      const dt = clamp((t - this.lastT) / 1000, 0, 0.25);
      if (dt > 0) {
        this.scoreW += score * dt;
        this.time += dt;
        if (score >= 80) this.goodTime += dt;
        this.holdSec += dt;
        this.devSum += absDev * dt; this.devN += dt;
        if (score < (this.minScore === null ? 101 : this.minScore)) this.minScore = score;
      }
    }
    this.lastT = t;
    this.frameScore = Math.round(score);
    this.frameCue = cues[0] || null;
    if (this.frameCue && this.frameCue !== this.lastCue) {
      this.cueCounts[this.frameCue] = (this.cueCounts[this.frameCue] || 0) + 1;
    }
    this.lastCue = this.frameCue;
    return {
      ok: true, angle: round1(a), state: 'hold', reps: 0, rep: null,
      live: {
        holdSec: Math.round(this.holdSec * 10) / 10,
        goodSec: Math.round(this.goodTime * 10) / 10,
        frameScore: this.frameScore, score: this._avg(), cue: this.frameCue,
      },
    };
  }

  _avg() {
    if (!this.time) return null;
    return Math.round(this.scoreW / this.time);
  }

  summary() {
    return {
      reps: 0,
      hold_sec: Math.round(this.holdSec),
      score: this._avg(),
      good_sec: Math.round(this.goodTime),
      min_score: this.minScore === null ? null : Math.round(this.minScore),
      avg_dev_deg: this.devN ? round1(this.devSum / this.devN) : null,
      cues: Object.keys(this.cueCounts).filter(k => this.cueCounts[k] > 0),
      cue_counts: this.cueCounts,
    };
  }
}

export function createAnalyzer(cfg, side) {
  if (cfg.type === 'hold') return new HoldAnalyzer(cfg, side);
  if (cfg.type === 'rep_alt') return new AltRepAnalyzer(cfg);
  return new RepAnalyzer(cfg, side);
}

export function grade(score) {
  if (score === null || score === undefined) return null;
  if (score >= 95) return 'S';
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

// 合成姿态：给测试与“无摄像头回放”用。angles 为各关节角度不方便，直接给出已算好的角度序列即可见测试文件。