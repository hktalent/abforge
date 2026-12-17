// views/account.js — 账号：基本信息、修改密码、退出登录
import { esc, toast } from '../util.js';
import { t } from '../i18n.js';

export async function render(root, ctx) {
  const { api, state } = ctx;
  let me = null;
  try { me = await api.get('/api/auth/me'); } catch (e) { /* 401 由壳处理 */ }
  const user = (me && me.user) || state.user || {};
  const profile = (me && me.profile) || {};
  const joined = String(user.created_at || '').slice(0, 10);

  root.innerHTML = `
    <div class="card">
      <h3>👤 ${t('我的账号')}</h3>
      <div class="kv"><span class="muted">${t('用户名')}</span><b>${esc(user.username || '')}</b></div>
      <div class="kv"><span class="muted">${t('昵称')}</span><b>${esc(user.display_name || user.username || '')}</b></div>
      ${joined ? `<div class="kv"><span class="muted">${t('注册时间')}</span><b>${esc(joined)}</b></div>` : ''}
      <div class="kv"><span class="muted">${t('训练目标')}</span><b>${esc((ctx.state.meta && (ctx.state.meta.levels || {})[profile.level]) ? ctx.state.meta.levels[profile.level].name : (profile.level || '—'))}</b></div>
      <div class="kv"><span class="muted">${t('每周训练')}</span><b>${profile.days_per_week ? t('{0} 天 / 周', profile.days_per_week) : '—'}</b></div>
      <p class="tiny muted mt8">${t('你的计划、训练记录、围度和统计只属于这个账号，其他账号看不到。')}</p>
    </div>

    ${user.is_admin ? `
    <div class="card">
      <h3>🛡 ${t('管理后台')} <span class="chip accent">${t('管理员')}</span></h3>
      <p class="small muted">${t('查看所有注册用户的信息与训练概况，重置用户密码，删除账号。')}</p>
      <a class="btn primary mt8" href="#/admin">${t('进入用户管理')}</a>
    </div>` : ''}

    <div class="card">
      <h3>🔒 ${t('修改密码')}</h3>
      <label class="field">${t('原密码')}<input type="password" id="pwOld" autocomplete="current-password" maxlength="128"></label>
      <label class="field">${t('新密码')}<input type="password" id="pwNew" autocomplete="new-password" maxlength="128" placeholder="${t('至少 6 位')}"></label>
      <label class="field">${t('确认新密码')}<input type="password" id="pwNew2" autocomplete="new-password" maxlength="128"></label>
      <div class="form-err small" id="pwErr"></div>
      <button class="btn primary mt12" id="pwSave">${t('保存新密码')}</button>
      <p class="tiny muted mt8">${t('修改后，其他设备上的登录会被注销。')}</p>
    </div>

    <div class="card">
      <h3>🚪 ${t('退出登录')}</h3>
      <p class="small muted">${t('退出后需要重新输入用户名和密码才能看到你的计划。')}</p>
      <button class="btn danger mt8" id="logoutBtn">${t('退出登录')}</button>
    </div>`;

  const errEl = root.querySelector('#pwErr');
  root.querySelector('#pwSave').onclick = async () => {
    errEl.textContent = '';
    const oldp = root.querySelector('#pwOld').value;
    const np = root.querySelector('#pwNew').value;
    const np2 = root.querySelector('#pwNew2').value;
    if (!oldp || !np) { errEl.textContent = t('请填写原密码和新密码'); return; }
    if (np.length < 6) { errEl.textContent = t('密码至少 6 位'); return; }
    if (np !== np2) { errEl.textContent = t('两次输入的密码不一致'); return; }
    try {
      await api.post('/api/auth/password', { old_password: oldp, new_password: np });
      root.querySelector('#pwOld').value = '';
      root.querySelector('#pwNew').value = '';
      root.querySelector('#pwNew2').value = '';
      toast(t('密码已修改'));
    } catch (e) { errEl.textContent = e.message || t('出了点问题'); }
  };
  root.querySelector('#logoutBtn').onclick = async () => {
    try { await api.post('/api/auth/logout'); } catch (e) { /* token 可能已失效，忽略 */ }
    ctx.onLogout();
  };
  return null;
}