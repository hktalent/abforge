// views/plan.js — 8 周周期计划
import { esc, toast, wdName, fmtMD, gradeClass } from '../util.js';
import { t } from '../i18n.js';

export async function render(root, ctx) {
  const { api, state, params } = ctx;
  let selWeek = Number(params.get('week')) || null;
  let showCreator = false;

  async function paint() {
    const [plan, meta] = await Promise.all([api.get('/api/plan/active'), api.get('/api/meta')]);
    state.meta = meta;
    const prog = plan.program;
    if (!prog) {
      root.innerHTML = creatorHTML(meta, plan.profile || {}, null);
      bindCreator(root, ctx, meta, paint);
      return;
    }
    if (!selWeek) selWeek = plan.current_week;
    root.innerHTML = programHTML(plan, meta, selWeek, showCreator);
    bindProgram(root, ctx, plan, meta, paint, (w) => { selWeek = w; }, (v) => { showCreator = v; });
  }

  await paint();
  return null;
}

function creatorHTML(meta, profile, prog) {
  const levels = Object.entries(meta.levels);
  const curLevel = (prog && prog.level) || profile.level || 'beginner';
  const curDpw = (prog && prog.days_per_week) || profile.days_per_week || 3;
  const daysHint = (n) => n === 3 ? t('（一三五）') : n === 4 ? t('（一二四五）') : t('（一至五）');
  return `
  <div class="card">
    <h2 class="hero-title">${t('生成 8 周腹肌周期计划')}</h2>
    <p class="muted small">${t('四个阶段循序渐进：基础适应（1-2 周）→ 容量积累（3-4 周）→ 强度强化（5-6 周，慢下放）→ 巩固峰值（7 周）→ 减量测试（8 周）。每周结束后自动复盘：全勤且高分就加量 15%，完成差或动作分低就降量打磨。')}</p>

    <h3 style="margin-top:14px">${t('① 选训练水平')}</h3>
    <div class="row wrap mt8" id="levelPick">
      ${levels.map(([id, lv]) => `
        <label class="select-card ${id === curLevel ? 'on' : ''}" data-level="${id}">
          <input type="radio" name="lv" value="${id}" ${id === curLevel ? 'checked' : ''} hidden>
          <b>${esc(lv.name)}</b><small>${esc(lv.desc)}</small>
        </label>`).join('')}
    </div>

    <h3 style="margin-top:16px">${t('② 每周练几天')}</h3>
    <div class="row wrap mt8" id="dpwPick">
      ${[3, 4, 5].map(n => `<button type="button" class="ex-chip ${n === Number(curDpw) ? 'on' : ''}" data-dpw="${n}">${t('{0} 天{1}', n, daysHint(n))}</button>`).join('')}
    </div>

    <h3 style="margin-top:16px">${t('③ 从哪天开始')}</h3>
    <input type="date" id="startDate" style="max-width:220px">

    <div class="mt16"><button class="btn primary lg" id="genBtn">${t('生成计划')}</button></div>
    <p class="tiny muted mt8">${prog ? t('注意：重新生成会替换当前计划（历史训练记录保留）。') : ''}</p>
  </div>`;
}

function bindCreator(root, ctx, meta, paint, onCancel) {
  const { api } = ctx;
  let level = root.querySelector('#levelPick .on')?.dataset.level || 'beginner';
  let dpw = Number(root.querySelector('#dpwPick .on')?.dataset.dpw || 3);
  root.querySelectorAll('#levelPick .select-card').forEach(c => {
    c.onclick = () => {
      root.querySelectorAll('#levelPick .select-card').forEach(x => x.classList.remove('on'));
      c.classList.add('on'); level = c.dataset.level;
    };
  });
  root.querySelectorAll('#dpwPick .ex-chip').forEach(b => {
    b.onclick = () => {
      root.querySelectorAll('#dpwPick .ex-chip').forEach(x => x.classList.remove('on'));
      b.classList.add('on'); dpw = Number(b.dataset.dpw);
    };
  });
  const sd = root.querySelector('#startDate');
  if (sd && !sd.value) {
    const d = new Date(); const p = (n) => String(n).padStart(2, '0');
    sd.value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  root.querySelector('#genBtn').onclick = async (e) => {
    e.target.disabled = true;
    try {
      await api.post('/api/plan/generate', { level, days_per_week: dpw, start_date: sd.value || undefined });
      toast(t('已生成 8 周计划 💪'));
      if (onCancel) onCancel(false);
      await paint();
    } catch (err) { toast(err.message); e.target.disabled = false; }
    // 重新生成后 meta 可能变化（语言未变，仅刷新视图）
  };
}

function programHTML(plan, meta, selWeek, showCreator) {
  const prog = plan.program;
  const lv = meta.levels[prog.level] || { name: prog.level };
  const trainAll = plan.schedule.filter(d => d.is_training);
  const doneAll = trainAll.filter(d => d.status === 'done').length;
  const totalScheduledToToday = trainAll.filter(d => d.date <= plan.today).length;
  const wp = meta.week_plan[selWeek - 1];
  const weekDays = plan.schedule.filter(d => d.week === selWeek);
  const review = (prog.reviews || {})[String(selWeek)];
  const ov = (prog.overrides || {})[String(selWeek)];

  const weekBtn = (w) => {
    const days = plan.schedule.filter(d => d.week === w && d.is_training);
    const done = days.filter(d => d.status === 'done').length;
    const cls = [w === selWeek ? 'on' : '', done === days.length && days.length ? 'done' : ''].join(' ');
    return `<button class="${cls}" data-week="${w}">${t('第{0}周', w)}<small style="display:block;font-size:10px;color:var(--muted)">${done}/${days.length}</small></button>`;
  };

  const sep = t('、');
  return `
  <div class="card">
    <div class="row between wrap">
      <div>
        <h2 class="hero-title">${t('我的腹肌周期计划')}</h2>
        <div class="row wrap mt8">
          <span class="chip accent">${esc(lv.name)}</span>
          <span class="chip">${t('每周 {0} 天', prog.days_per_week)}</span>
          <span class="chip">${t('{0} 起 · 共 {1} 周', prog.start_date, prog.weeks)}</span>
          <span class="chip cyan">${t('进行到第 {0} 周', plan.current_week)}</span>
        </div>
      </div>
      <div class="row">
        <button class="btn sm cyan" id="adaptBtn">🔄 ${t('周期复盘')}</button>
        <button class="btn sm" id="toggleCreator">${showCreator ? t('收起') : t('重新生成')}</button>
      </div>
    </div>
    <div class="bar" style="margin:12px 0 6px"><i style="width:${trainAll.length ? Math.round(doneAll / trainAll.length * 100) : 0}%"></i></div>
    <div class="tiny muted">${t('整个周期已完成 {0} / {1} 次训练（截至今日应完成 {2} 次）', doneAll, trainAll.length, totalScheduledToToday)}</div>
    ${(plan.reviews || []).length ? `<div class="tiny muted mt8">${t('已复盘：{0}', (plan.reviews || []).map(r => t('第{0}周（{1}）', r.week, (r.decision || {}).action || '')).join(sep))}</div>` : ''}
  </div>

  ${showCreator ? creatorHTML(meta, {}, prog) : ''}

  <div class="week-tabs mt8">${Array.from({ length: prog.weeks }, (_, i) => weekBtn(i + 1)).join('')}</div>

  <div class="card">
    <div class="row between wrap">
      <h3>${t('第 {0} 周 · {1}', selWeek, wp.phase)}</h3>
      <span class="chip ${wp.test ? 'warn' : wp.tempo ? 'cyan' : ''}">${t('总量倍率 ×{0}{1}{2}', wp.mult, wp.tempo ? t(' · 慢下放 {0}', wp.tempo) : '', wp.test ? t(' · 测试周') : '')}</span>
    </div>
    <p class="small muted mt8">${esc(wp.note)}</p>
    ${ov ? `<div class="plan-detail"><b>${t('本周调整：{0}', esc(ov.action || ''))}</b>${t('（量 ×{0}）', ov.mult)}<br>${esc(ov.reason || '')}</div>` : ''}
    ${review && review.next_week === null ? `<div class="plan-detail"><b>${t('周期完成')}</b><br>${esc((review.decision || {}).reason || '')}</div>` : ''}

    <div class="mt12">
      ${weekDays.map(d => dayRowHTML(d, plan)).join('')}
    </div>
  </div>`;
}

function dayRowHTML(d, plan) {
  const wd = wdName(d.weekday);
  const st = d.status;
  let chip = '';
  if (st === 'done') chip = `<span class="chip good">✓ ${d.score !== null && d.score !== undefined ? t('{0} 分 ', d.score) + gradeCls(d.score) : t('已完成')}</span>`;
  else if (st === 'partial') chip = `<span class="chip warn">${t('部分完成')}${d.score !== null && d.score !== undefined ? ' · ' + t('{0} 分', d.score) : ''}</span>`;
  else if (st === 'missed') chip = `<span class="chip bad">${t('未完成')}</span>`;
  else if (st === 'today') chip = `<span class="chip accent">${t('今天')}</span>`;
  else if (st === 'rest_today') chip = `<span class="chip">${t('恢复日 · 今天')}</span>`;
  else if (!d.is_training) chip = `<span class="chip">${t('休息')}</span>`;
  const summary = d.is_training
    ? d.items.map(i => `${i.name} ${i.sets}×${i.target}${i.unit === 'sec' ? '″' : ''}`).join(' · ')
    : t('散步 + 拉伸');
  return `
    <div class="plan-day ${st}" data-key="${d.key}">
      <div class="pd-date">${wd}<br><b style="color:var(--text)">${fmtMD(d.date)}</b></div>
      <div class="pd-body">
        <b>${esc(d.title)}</b> ${d.est_minutes ? `<small>· ${t('{0} 分钟', d.est_minutes)}</small>` : ''}
        <div class="tiny muted">${esc(summary)}</div>
      </div>
      ${chip}
    </div>
    <div class="plan-detail hidden" data-detail="${d.key}">
      ${d.note ? `<p class="small" style="color:var(--cyan)">${esc(d.note)}</p>` : ''}
      ${d.is_training ? `
        <table class="report-table">
          <tr><th>${t('动作')}</th><th class="num">${t('组×目标')}</th><th class="num">${t('组休')}</th><th>${t('备注')}</th></tr>
          ${d.items.map(it => `<tr><td>${esc(it.name)}</td><td class="num">${it.sets} × ${it.target}${it.unit === 'sec' ? t('秒') : t('次')}</td><td class="num">${it.rest_sec}″</td><td>${esc(it.note || '')}</td></tr>`).join('')}
        </table>
        ${st === 'today' ? `<div class="row wrap mt8"><a class="btn sm primary" href="#/coach?mode=plan">🧑‍🏫 ${t('陪练')}</a><a class="btn sm cyan" href="#/camera?mode=plan">📷 ${t('摄像头跟练')}</a></div>` : ''}
      ` : ''}
    </div>`;
}

function gradeCls(score) { return `<span class="grade ${gradeClass(score)}" style="width:20px;height:20px;font-size:11px;display:inline-grid">${score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F'}</span>`; }

function bindProgram(root, ctx, plan, meta, paint, setWeek, setCreator) {
  const { api } = ctx;
  root.querySelectorAll('.week-tabs button').forEach(b => {
    b.onclick = () => { setWeek(Number(b.dataset.week)); paint(); };
  });
  root.querySelectorAll('.plan-day').forEach(row => {
    row.onclick = () => {
      const key = row.dataset.key;
      const det = root.querySelector(`[data-detail="${key}"]`);
      if (det) det.classList.toggle('hidden');
    };
  });
  // 打开今天的详情
  root.querySelectorAll('.plan-day.today').forEach(row => {
    const det = root.querySelector(`[data-detail="${row.dataset.key}"]`);
    if (det) det.classList.remove('hidden');
  });
  const adaptBtn = root.querySelector('#adaptBtn');
  if (adaptBtn) adaptBtn.onclick = async () => {
    adaptBtn.disabled = true;
    try {
      const r = await api.post('/api/plan/adapt');
      if (r.new_reviews && r.new_reviews.length) {
        const last = r.new_reviews[r.new_reviews.length - 1];
        toast(t('复盘完成：{0}', (last.decision || {}).action || ''));
      } else {
        toast(t('本周还没结束，过完这一周会自动复盘'));
      }
      await paint();
    } catch (e) { toast(e.message); adaptBtn.disabled = false; }
  };
  const tc = root.querySelector('#toggleCreator');
  if (tc) tc.onclick = () => { setCreator(!root.querySelector('#genBtn')); paint(); };
  // creator（如果展开）
  if (root.querySelector('#genBtn')) bindCreator(root, ctx, meta, paint, setCreator);
}