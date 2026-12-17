// api.js — 后端接口封装（每个请求带 X-Lang 与 Authorization；401 时通知壳回到登录页）
import { getLang } from './i18n.js';

const TOKEN_KEY = 'abforge_token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}
export function setToken(t) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
}
export function clearToken() { setToken(''); }

async function req(method, path, body, opts = {}) {
  const headers = { 'X-Lang': getLang() };
  const token = getToken();
  if (token) headers.Authorization = 'Bearer ' + token;
  const opt = { method, headers };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok) {
    if (r.status === 401 && !opts.noAuthEvent) {
      clearToken();
      try { window.dispatchEvent(new CustomEvent('abforge:unauthorized')); } catch (e) { /* ignore */ }
    }
    const msg = (data && (data.detail && (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)))) || `HTTP ${r.status}`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return data;
}
export const get = (p, o) => req('GET', p, undefined, o);
export const post = (p, b, o) => req('POST', p, b === undefined ? {} : b, o);
export const put = (p, b, o) => req('PUT', p, b, o);
export const del = (p, o) => req('DELETE', p, undefined, o);