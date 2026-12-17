// api.js — 后端接口封装（每个请求带 X-Lang，后端按语言返回文案）
import { getLang } from './i18n.js';

async function req(method, path, body) {
  const opt = { method, headers: { 'X-Lang': getLang() } };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok) {
    const msg = (data && (data.detail && (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)))) || `HTTP ${r.status}`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return data;
}
export const get = (p) => req('GET', p);
export const post = (p, b) => req('POST', p, b === undefined ? {} : b);
export const put = (p, b) => req('PUT', p, b);
