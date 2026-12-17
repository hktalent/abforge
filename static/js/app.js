// app.js — 路由与壳（含语言切换）
import * as api from './api.js';
import { esc, toast } from './util.js';
import * as voice from './voice.js';
import { getLang, initLang, toggleLang, t } from './i18n.js';
import * as todayView from './views/today.js';
import * as planView from './views/plan.js';
import * as coachView from './views/coach.js';
import * as cameraView from './views/camera.js';
import * as dataView from './views/data.js';

const VIEWS = { today: todayView, plan: planView, coach: coachView, camera: cameraView, data: dataView };
const state = { meta: null, cleanup: null };
let routeToken = 0;

// 把 index.html 里带 data-i18n / data-i18n-title 的静态文案切到当前语言
function applyStatic() {
  document.title = t('AbForge · 腹肌养成教练');
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  const lb = document.getElementById('langBtn');
  if (lb) {
    lb.textContent = getLang() === 'en' ? '中' : 'EN';
    lb.title = t('切换语言');
    lb.setAttribute('aria-label', getLang() === 'en' ? '切换到中文' : 'Switch to English');
  }
}

async function refreshShell() {
  try {
    const d = await api.get('/api/today');
    const el = document.getElementById('streakNum');
    if (el) el.textContent = String(d.streak || 0);
  } catch (e) { /* 忽略 */ }
}

async function route() {
  const myToken = ++routeToken;
  const hash = location.hash || '#/today';
  const [pathPart, queryPart] = hash.slice(2).split('?');
  const name = VIEWS[pathPart] ? pathPart : 'today';
  const params = new URLSearchParams(queryPart || '');

  if (state.cleanup) {
    try { state.cleanup(); } catch (e) { console.error(e); }
    state.cleanup = null;
  }
  document.querySelectorAll('#tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === name));
  const root = document.getElementById('view');
  root.innerHTML = `<div class="empty">${t('加载中…')}</div>`;
  try {
    if (!state.meta) state.meta = await api.get('/api/meta');
    if (myToken !== routeToken) return;
    const cleanup = await VIEWS[name].render(root, { api, state, params });
    if (myToken !== routeToken) { if (typeof cleanup === 'function') cleanup(); return; }
    state.cleanup = typeof cleanup === 'function' ? cleanup : null;
  } catch (e) {
    console.error(e);
    if (myToken === routeToken) root.innerHTML = `<div class="card"><h3>${t('出了点问题')}</h3><p class="small muted">${esc(e.message || e)}</p><button class="btn sm mt8" onclick="location.reload()">${t('重试')}</button></div>`;
  }
  refreshShell();
}

// 语言切换：清掉缓存的 meta，重画壳和当前页面
function switchLang() {
  toggleLang();
  state.meta = null;
  applyStatic();
  route();
}

// 语音开关
const voiceBtn = document.getElementById('voiceBtn');
voiceBtn.classList.toggle('off', !voice.isEnabled());
voiceBtn.onclick = () => {
  const next = !voice.isEnabled();
  voice.setEnabled(next);
  voiceBtn.classList.toggle('off', !next);
  voiceBtn.textContent = next ? '🔊' : '🔇';
  toast(next ? t('语音提示已开启') : t('语音提示已关闭'));
};

const langBtn = document.getElementById('langBtn');
if (langBtn) langBtn.onclick = switchLang;

initLang();
applyStatic();
window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', () => { if (!location.hash) location.hash = '#/today'; route(); });
if (document.readyState !== 'loading') { if (!location.hash) location.hash = '#/today'; route(); }