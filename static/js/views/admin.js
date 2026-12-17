// views/admin.js — 管理后台（仅管理员可见）：查看所有注册用户、重置密码、删除账号
import { esc, toast } from '../util.js';
import { t } from '../i18n.js';

export async function render(root, ctx) {
  const { api, state } = ctx;
  const meId = state.user ? state.user.id : null;
  let openResetFor = null;

  function levelName(meta, level) {
    const lv = meta && meta.levels ? meta.levels[level] : null;
    return lv ? lv.name : (level || '—');
  }

  function userCard(u, meta) {
    const isSelf = u.id === meId;
    const plan = u.plan;
    const planTxt = plan && plan.weeks
      ? t('{0} · {1} 周 · {2}/周 · {3} 起', levelName(meta, plan.level), plan.weeks, plan.days_per_week, plan.start_date)
      : t('暂无计划');
    const resetOpen = openResetFor === u.id;
    return `
      <div class="card admin-user" data-uid="${u.id}">
        <div class="row between wrap">
          <div class="row wrap" style="gap:6px">
            <b class="admin-username">${esc(u.username)}</b>
            ${u.is_admin ? `<span class="chip accent">${t('管理员')}</span>` : ''}
            ${isSelf ? `<span class="chip cyan">${t('你')}</span>` : ''}
            ${u.display_name && u.display_name !== u.username ? `<span class="small muted">${esc(u.display_name)}</span>` : ''}
          </div>
          <span class="tiny muted">ID ${u.id}</span>
        </div>
        <div class="kv tiny"><span class="muted">${t('注册时间')}</span><span>${esc(String(u.created_at || '').slice(0, 16))}</span></div>
        <div class="kv tiny"><span class="muted">${t('训练目标')}</span><span>${u.level ? esc(levelName(meta, u.level)) + ' · ' + t('{0} 天 / 周', u.days_per_week) : '—'}</span></div>
        <div class="kv tiny"><span class="muted">${t('当前计划')}</span><span>${esc(planTxt)}</span></div>
        <div class="kv tiny"><span class="muted">${t('训练记录')}</span><span>${t('完成 {0} / 共 {1} 次 · 累计 {2} 次动作', u.completed_sessions, u.sessions, u.total_reps)}</span></div>
        <div class="kv tiny"><span class="muted">${t('最近训练')}</span><span>${u.last_session ? esc(u.last_session) : '—'} · ${t('围度 {0} 条', u.measurements)} · ${t('在线设备 {0}', u.tokens)}</span></div>
        ${isSelf ? `<div class="tiny muted mt8">${t('这是你自己的账号：改密码请到「我的账号」，不能在此删除。')}</div>` : `
        <div class="row wrap mt8">
          <button class="btn sm" data-act="reset" data-uid="${u.id}">🔑 ${t('重置密码')}</button>
          <button class="btn sm danger" data-act="delete" data-uid="${u.id}" data-name="${esc(u.username)}">🗑 ${t('删除账号')}</button>
        </div>
        ${resetOpen ? `
        <div class="admin-reset mt8">
          <div class="row wrap">
            <input type="text" id="rsPw-${u.id}" class="grow" maxlength="128" placeholder="${t('新密码（至少 6 位）')}" autocomplete="off">
            <button class="btn sm primary" data-act="reset-save" data-uid="${u.id}">${t('确认重置')}</button>
            <button class="btn sm ghost" data-act="reset-cancel">${t('取消')}</button>
          </div>
          <div class="tiny muted mt8">${t('重置后该用户所有设备会被强制退出，需要用新密码重新登录；训练数据不变。')}</div>
        </div>` : ''}`}
      </div>`;
  }

  async function paint() {
    let data;
    try {
      data = await api.get('/api/admin/users');
    } catch (e) {
      if (e.status === 403) {
        root.innerHTML = `<div class="card"><h3>${t('需要管理员权限')}</h3><p class="small muted">${t('当前账号不是管理员，无法查看用户列表。')}</p><a class="btn sm mt8" href="#/account">${t('返回我的账号')}</a></div>`;
        return;
      }
      throw e;
    }
    const meta = state.meta || await api.get('/api/meta');
    const users = data.users || [];
    root.innerHTML = `
      <div class="card tight">
        <div class="row between wrap">
          <h3 style="margin:0">🛡 ${t('用户管理')} <small class="muted small">${t('共 {0} 个注册账号', data.total)}</small></h3>
          <a class="btn sm ghost" href="#/account">${t('返回我的账号')}</a>
        </div>
        <p class="tiny muted mt8">${t('这里能看到所有注册用户的基本信息和训练概况（看不到密码）。可以重置用户密码或删除账号（连同其计划、记录、围度一起删除，不可恢复）。')}</p>
      </div>
      ${users.map(u => userCard(u, meta)).join('')}`;
    bind(root, users, paint);
  }

  function bind(box, users, repaint) {
    box.onclick = async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const uid = Number(btn.dataset.uid);
      if (act === 'reset') { openResetFor = uid; await repaint(); const inp = box.querySelector('#rsPw-' + uid); if (inp) inp.focus(); return; }
      if (act === 'reset-cancel') { openResetFor = null; await repaint(); return; }
      if (act === 'reset-save') {
        const inp = box.querySelector('#rsPw-' + uid);
        const pw = inp ? inp.value : '';
        if (pw.length < 6) { toast(t('密码至少 6 位')); return; }
        btn.disabled = true;
        try {
          await api.post(`/api/admin/users/${uid}/password`, { new_password: pw });
          openResetFor = null;
          toast(t('密码已重置，该用户需用新密码重新登录'));
          await repaint();
        } catch (err) { toast(err.message || t('出了点问题')); btn.disabled = false; }
        return;
      }
      if (act === 'delete') {
        const name = btn.dataset.name || '';
        const ok = window.confirm(t('确定删除账号 {0} 吗？该用户的计划、训练记录、围度和统计会被一并删除，且无法恢复。', name));
        if (!ok) return;
        btn.disabled = true;
        try {
          await api.del(`/api/admin/users/${uid}`);
          toast(t('账号 {0} 已删除', name));
          await repaint();
        } catch (err) { toast(err.message || t('出了点问题')); btn.disabled = false; }
      }
    };
  }

  await paint();
  return () => { openResetFor = null; };
}