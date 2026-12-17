// views/auth.js — 登录 / 注册（未登录时由 app.js 渲染）
import { t } from '../i18n.js';

export async function render(root, ctx) {
  const { api } = ctx;
  let mode = ctx.params && ctx.params.get('mode') === 'register' ? 'register' : 'login';

  function html() {
    return `
      <div class="auth-wrap">
        <div class="auth-hero center">
          <div class="auth-logo">▲</div>
          <h1 class="auth-title">AbForge</h1>
          <p class="muted small">${t('腹肌养成教练 · 8 周计划 / 陪练 / 摄像头矫正打分')}</p>
        </div>
        <div class="card auth-card">
          <div class="seg auth-tabs" id="authTabs">
            <button type="button" data-mode="login" class="${mode === 'login' ? 'on' : ''}">${t('登录')}</button>
            <button type="button" data-mode="register" class="${mode === 'register' ? 'on' : ''}">${t('注册')}</button>
          </div>
          <form id="authForm" novalidate>
            <label class="field">${t('用户名')}
              <input type="text" id="afUser" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="32" placeholder="${t('3~32 位字母、数字、下划线、点或连字符')}">
            </label>
            <div id="afDisplayRow" class="${mode === 'register' ? '' : 'hidden'}">
              <label class="field">${t('昵称（可选）')}
                <input type="text" id="afDisplay" name="nickname" maxlength="32" placeholder="${t('显示在顶栏，留空则用用户名')}">
              </label>
            </div>
            <label class="field">${t('密码')}
              <input type="password" id="afPass" name="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" maxlength="128" placeholder="${t('至少 6 位')}">
            </label>
            <div id="afConfirmRow" class="${mode === 'register' ? '' : 'hidden'}">
              <label class="field">${t('确认密码')}
                <input type="password" id="afPass2" name="password2" autocomplete="new-password" maxlength="128">
              </label>
            </div>
            <div class="form-err small" id="afErr"></div>
            <button class="btn primary lg mt12" id="afSubmit" type="submit">${mode === 'login' ? t('登录') : t('注册并开始')}</button>
          </form>
          <p class="tiny muted center mt12">${t('每个人都有自己的账号、计划和记录，互相看不到。')}</p>
        </div>
        <p class="tiny muted center auth-foot">${t('任何人均可免费注册；建议设置一个只有自己知道的密码，不要在多个网站复用。')}</p>
      </div>`;
  }

  function paint() {
    root.innerHTML = html();
    bind();
  }

  function setMode(next) {
    mode = next;
    root.querySelectorAll('#authTabs button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    root.querySelector('#afDisplayRow').classList.toggle('hidden', mode !== 'register');
    root.querySelector('#afConfirmRow').classList.toggle('hidden', mode !== 'register');
    root.querySelector('#afSubmit').textContent = mode === 'login' ? t('登录') : t('注册并开始');
    root.querySelector('#afPass').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
    root.querySelector('#afErr').textContent = '';
  }

  function bind() {
    const tabs = root.querySelector('#authTabs');
    tabs.onclick = (e) => {
      const b = e.target.closest('button[data-mode]');
      if (b) setMode(b.dataset.mode);
    };
    const form = root.querySelector('#authForm');
    const errEl = root.querySelector('#afErr');
    const submit = root.querySelector('#afSubmit');
    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.textContent = '';
      const username = root.querySelector('#afUser').value.trim();
      const password = root.querySelector('#afPass').value;
      if (!username || !password) { errEl.textContent = t('请输入用户名和密码'); return; }
      let body = { username, password };
      if (mode === 'register') {
        const password2 = root.querySelector('#afPass2').value;
        if (password.length < 6) { errEl.textContent = t('密码至少 6 位'); return; }
        if (password !== password2) { errEl.textContent = t('两次输入的密码不一致'); return; }
        const dn = root.querySelector('#afDisplay').value.trim();
        if (dn) body.display_name = dn;
      }
      submit.disabled = true;
      submit.textContent = mode === 'login' ? t('登录中…') : t('注册中…');
      try {
        const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
        const data = await api.post(path, body, { noAuthEvent: true });
        ctx.onAuthed(data.token, data.user, mode);
      } catch (err) {
        errEl.textContent = err.message || t('出了点问题');
        submit.disabled = false;
        submit.textContent = mode === 'login' ? t('登录') : t('注册并开始');
      }
    };
    const u = root.querySelector('#afUser');
    if (u) setTimeout(() => { try { u.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  paint();
  return null;
}