// voice.js — 语音播报与提示音（语音语言跟随界面语言）
import { getLang } from './i18n.js';

let enabled = true;
let lastSpokeAt = 0;
let audioCtx = null;

export function isEnabled() { return enabled; }
export function setEnabled(v) {
  enabled = !!v;
  if (!enabled && 'speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
}

function audio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

export function beep(freq = 880, dur = 0.09, vol = 0.16, type = 'sine') {
  const ctx = audio();
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + dur + 0.02);
}

export function repTick() { beep(660, 0.05, 0.08, 'triangle'); }
export function goBeep() { beep(980, 0.12, 0.18); setTimeout(() => beep(1320, 0.16, 0.18), 130); }
export function restOverBeep() { beep(1320, 0.1, 0.2); setTimeout(() => beep(1320, 0.1, 0.2), 160); }
export function warnBeep() { beep(300, 0.16, 0.14, 'square'); }

export function speak(text, { interrupt = false, minGapMs = 0 } = {}) {
  if (!enabled || !('speechSynthesis' in window) || !text) return;
  const now = Date.now();
  if (!interrupt && minGapMs && now - lastSpokeAt < minGapMs) return;
  lastSpokeAt = now;
  try {
    if (interrupt) speechSynthesis.cancel();
    const en = getLang() === 'en';
    const u = new SpeechSynthesisUtterance(text);
    u.lang = en ? 'en-US' : 'zh-CN';
    u.rate = 1.05;
    u.pitch = 1.0;
    u.volume = 0.95;
    const all = speechSynthesis.getVoices();
    const vs = en ? all.filter(v => /^en(-|_|$)/i.test(v.lang)) : all.filter(v => /zh|Chinese/i.test(v.lang));
    if (vs.length) {
      u.voice = en
        ? (vs.find(v => /Samantha|Google US English|Alex|Daniel|Karen|Zira/i.test(v.name)) || vs[0])
        : (vs.find(v => /Tingting|Xiaoxiao|Yunxi|Meijia/i.test(v.name)) || vs[0]);
    }
    speechSynthesis.speak(u);
  } catch (e) { /* 忽略语音异常 */ }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  // 提前触发一次 voices 加载
  window.speechSynthesis.getVoices();
}
