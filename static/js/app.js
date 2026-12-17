// app.js — 路由与壳（登录态 / 语言切换 / 顶栏底栏）
import * as api from './api.js';
import { esc, toast } from './util.js';
import * as voice from './voice.js';
import { getLang, initLang, toggleLang, t } from './i18n.js';
import * as todayView from './views/today.js';
import * as planView from './views/plan.js';
import * as coachView from './views/coach.js';
import * as cameraView from './views/camera.js';
import * as dataView from './views/data.js';
import * as accountView from './views/account.js';
import * as adminView from './views/admin.js';
import * as authView from './views/auth.js';

const VIEWS = { today: todayView, plan: planView, coach: coachView, camera: cameraView, data: dataView, account: accountView, admin: adminView };
const state = { meta: null, cleanup: null, user: null };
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

function paintUserChip() {
  const el = document.getElementById('userName');
  if (!el) return;
  const u = state.user;
  const name = u ? (u.display_name || u.username || '') : '';
  el.textContent = name;
  const btn = document.getElementById('userBtn');
  if (btn) btn.title = u ? t('账号：{0}', u.username || '') : '';
}

async function refreshShell() {
  if (!state.user) return;
  paintUserChip();
  try {
    const d = await api.get('/api/today');
    const el = document.getElementById('streakNum');
    if (el) el.textContent = String(d.streak || 0);
  } catch (e) { /* 忽略 */ }
}

function cleanupView() {
  if (state.cleanup) {
    try { state.cleanup(); } catch (e) { console.error(e); }
    state.cleanup = null;
  }
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function onAuthed(token, user, mode) {
  api.setToken(token);
  state.user = user;
  state.meta = null;
  const name = user.display_name || user.username || '';
  toast(mode === 'register' ? t('注册成功，欢迎 {0}', name) : t('欢迎回来，{0}', name));
  go('#/today');
}

function onLogout() {
  api.clearToken();
  state.user = null;
  state.meta = null;
  cleanupView();
  toast(t('已退出登录'));
  go('#/today');
}

async function route() {
  const myToken = ++routeToken;
  const hash = location.hash || '#/today';
  const [pathPart, queryPart] = hash.slice(2).split('?');
  const name = VIEWS[pathPart] ? pathPart : 'today';
  const params = new URLSearchParams(queryPart || '');

  cleanupView();
  const root = document.getElementById('view');

  // 未登录：任何路由都显示登录 / 注册页
  if (!state.user) {
    document.body.classList.add('auth-mode');
    document.querySelectorAll('#tabbar a').forEach(a => a.classList.remove('active'));
    try {
      const cleanup = await authView.render(root, { api, state, params, onAuthed });
      if (myToken !== routeToken) { if (typeof cleanup === 'function') cleanup(); return; }
      state.cleanup = typeof cleanup === 'function' ? cleanup : null;
    } catch (e) {
      console.error(e);
      root.innerHTML = `<div class="card"><h3>${t('出了点问题')}</h3><p class="small muted">${esc(e.message || e)}</p></div>`;
    }
    return;
  }

  document.body.classList.remove('auth-mode');
  document.querySelectorAll('#tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === name));
  paintUserChip();
  root.innerHTML = `<div class="empty">${t('加载中…')}</div>`;
  try {
    if (!state.meta) state.meta = await api.get('/api/meta');
    if (myToken !== routeToken) return;
    const ctx = { api, state, params, onLogout };
    const cleanup = await VIEWS[name].render(root, ctx);
    if (myToken !== routeToken) { if (typeof cleanup === 'function') cleanup(); return; }
    state.cleanup = typeof cleanup === 'function' ? cleanup : null;
  } catch (e) {
    if (e.status !== 401) {
      console.error(e);
      if (myToken === routeToken) {
        root.innerHTML = `<div class="card"><h3>${t('出了点问题')}</h3><p class="small muted">${esc(e.message || e)}</p><button class="btn sm mt8" onclick="location.reload()">${t('重试')}</button></div>`;
      }
    }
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

// 任一接口返回 401：清 token 回到登录页
window.addEventListener('abforge:unauthorized', () => {
  if (!state.user && !api.getToken()) return;
  api.clearToken();
  state.user = null;
  state.meta = null;
  cleanupView();
  route();
});

initLang();
applyStatic();

async function boot() {
  if (api.getToken()) {
    try {
      const me = await api.get('/api/auth/me', { noAuthEvent: true });
      state.user = me.user;
    } catch (e) {
      api.clearToken();
      state.user = null;
    }
  }
  if (!location.hash) location.hash = '#/today';
  route();
}

window.addEventListener('hashchange', route);
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();