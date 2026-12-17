// api.js — 后端接口封装
async function req(method, path, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok) {
    const msg = (data && (data.detail && (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)))) || `请求失败 (${r.status})`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return data;
}
export const get = (p) => req('GET', p);
export const post = (p, b) => req('POST', p, b === undefined ? {} : b);
export const put = (p, b) => req('PUT', p, b);
