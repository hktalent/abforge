// views/today.js — 今日
import { esc, toast, wdName, fmtMD, fmtDateCN, todayISO } from '../util.js';
import { t } from '../i18n.js';

export async function render(root, ctx) {
  const { api } = ctx;

  async function paint() {
    const [today, stats, plan] = await Promise.all([
      api.get('/api/today'), api.get('/api/stats'), api.get('/api/plan/active'),
    ]);
    root.innerHTML = paintHTML(today, stats, plan, ctx.state.meta);
    bind(root, ctx, today, paint);
  }

  await paint();
  return null;
}

function phaseName(meta, week) {
  const wp = meta && meta.week_plan ? meta.week_plan[week - 1] : null;
  return wp ? wp.phase : '';
}

function unitLabel(unit) { return unit === 'sec' ? t('秒') : t('次'); }

function paintHTML(today, stats, plan, meta) {
  const parts = [];
  const prog = today.program;
  // 本周进度条
  if (prog) {
    const days = plan.schedule.filter(d => d.week === today.current_week);
    const trainDays = days.filter(d => d.is_training);
    const doneCnt = trainDays.filter(d => d.status === 'done').length;
    const pct = trainDays.length ? Math.round(doneCnt / trainDays.length * 100) : 0;
    parts.push(`
      <div class="card tight">
        <div class="row between">
          <div><b>${t('第 {0} / {1} 周', today.current_week, prog.weeks)}</b>
            <span class="chip cyan" style="margin-left:6px">${esc(phaseName(meta, today.current_week))}</span></div>
          <span class="small muted">${t('本周完成 {0}/{1} 次训练', doneCnt, trainDays.length)}</span>
        </div>
        <div class="bar" style="margin:8px 0 10px"><i style="width:${pct}%"></i></div>
        <div class="week-strip">
          ${days.map(d => dayCellHTML(d)).join('')}
        </div>
      </div>`);
  }

  // 主卡片
  if (!prog) {
    parts.push(`
      <div class="card hero-card center">
        <div style="font-size:44px">🧱</div>
        <h2 class="hero-title">${t('还没有训练计划')}</h2>
        <p class="muted small">${t('先生成一个 8 周周期计划：基础适应 → 容量积累 → 强度强化 → 减量测试，每周自动复盘调整。')}</p>
        <a class="btn primary lg" href="#/plan">${t('生成我的 8 周腹肌计划')}</a>
        <div class="row wrap mt12" style="justify-content:center">
          <a class="btn sm" href="#/coach?mode=free">${t('先随便练练（陪练）')}</a>
          <a class="btn sm" href="#/camera?mode=free">${t('摄像头自由练习')}</a>
        </div>
      </div>`);
  } else {
    const d = today.today_day;
    if (d && d.is_training) {
      const done = today.done_today;
      parts.push(`
        <div class="card hero-card">
          <div class="row between">
            <span class="chip accent">${t('{0} · 训练日', fmtDateCN(today.today))}</span>
            ${done ? `<span class="chip good">✅ ${t('已完成')} ${today.last_score !== null && today.last_score !== undefined ? `· ${t('{0} 分', today.last_score)}` : ''}</span>` : `<span class="chip warn">${t('待完成')}</span>`}
          </div>
          <h2 class="hero-title">${esc(d.title)}</h2>
          <div class="row wrap">
            <span class="chip">${esc(d.focus)}</span>
            <span class="chip">${t('约 {0} 分钟', d.est_minutes)}</span>
            <span class="chip">${t('{0} 个动作', d.items.length)}</span>
            ${d.note ? `<span class="chip cyan">${esc(d.note)}</span>` : ''}
          </div>
          <ul class="item-list">
            ${d.items.map((it, i) => itemLi(it, i)).join('')}
          </ul>
          <div class="row wrap mt12">
            <a class="btn primary grow" href="#/coach?mode=plan">🧑‍🏫 ${t('陪练开始')}</a>
            <a class="btn cyan grow" href="#/camera?mode=plan">📷 ${t('摄像头跟练（打分）')}</a>
          </div>
          ${done ? '' : `<div class="tiny muted mt8">${t('摄像头跟练会实时数次数、纠动作、打分；陪练模式用语音 + 火柴人示范带你做完。')}</div>`}
        </div>`);
    } else if (d) {
      const next = today.next_training_day;
      parts.push(`
        <div class="card hero-card">
          <span class="chip">${t('{0} · 恢复日', fmtDateCN(today.today))}</span>
          <h2 class="hero-title">${t('今天休息，让腹肌长出来 💪')}</h2>
          <p class="muted small">${esc(d.note || '')}</p>
          ${next ? `<div class="item-list mt8"><li><span class="ex-idx">›</span><div><div class="ex-name">${t('下一次训练：{0} · {1}', fmtDateCN(next.date), next.title)}</div>
            <div class="ex-meta">${next.items.map(i => `${esc(i.name)} ${i.sets}×${i.target} ${unitLabel(i.unit)}`).join(' · ')}</div></div></li></div>` : ''}
          <div class="row wrap mt12">
            <a class="btn grow" href="#/coach?mode=free">🧑‍🏫 ${t('自由陪练')}</a>
            <a class="btn grow" href="#/camera?mode=free">📷 ${t('自由摄像头练习')}</a>
          </div>
        </div>`);
    } else {
      parts.push(`<div class="card"><h3>${t('今天不在计划周期内')}</h3><p class="muted small">${t('计划从 {0} 开始。可以先自由练习，或到「计划」里查看安排。', prog.start_date)}</p>
        <div class="row wrap mt8"><a class="btn" href="#/coach?mode=free">${t('自由陪练')}</a><a class="btn" href="#/camera?mode=free">${t('摄像头自由练习')}</a><a class="btn" href="#/plan">${t('查看计划')}</a></div></div>`);
    }
  }

  // 周复盘
  const reviews = (plan.reviews || []).slice().reverse();
  if (reviews.length) {
    const r = reviews[0];
    const dec = r.decision || {};
    const sep = t('、');
    parts.push(`
      <div class="card tight">
        <h3>📋 ${t('最近一次周期复盘 · 第 {0} 周', r.week)}</h3>
        <div class="row wrap">
          <span class="chip">${t('完成 {0}/{1} 次', r.completed, r.scheduled)}</span>
          <span class="chip">${t('平均分 {0}', r.avg_score === null ? '—' : r.avg_score)}</span>
          <span class="chip ${dec.mult > 1 ? 'good' : dec.mult < 1 ? 'warn' : ''}">${esc(dec.action || '')}</span>
        </div>
        <p class="small muted mt8">${esc(dec.reason || '')}</p>
        ${r.weak && r.weak.length ? `<p class="small" style="color:var(--warn)">${t('弱项：{0}', r.weak.map(w => t('{0}（均分 {1}）', w.name, w.avg_score)).join(sep))}</p>` : ''}
      </div>`);
  }

  // 快捷记录
  parts.push(`
    <div class="card tight">
      <h3>📏 ${t('记一笔 · 体重 / 腰围')}</h3>
      <div class="form-row">
        <input type="number" step="0.1" id="mWeight" placeholder="${t('体重 kg（可不填）')}">
        <input type="number" step="0.1" id="mWaist" placeholder="${t('腰围 cm（可不填）')}">
      </div>
      <button class="btn sm mt8" id="mSave">${t('保存今日记录')}</button>
      <span class="tiny muted" style="margin-left:8px">${t('已记录 {0} 次', stats.measurements)}</span>
    </div>`);

  // 小贴士
  parts.push(`
    <div class="card tight">
      <h3>💡 ${t('腹肌养成小贴士')}</h3>
      <ul class="tips">
        <li>${t('腹肌是练出来的，也是「吃」出来的：体脂不降，腹肌不显。每周固定时间称重、量腰围看趋势。')}</li>
        <li>${t('每天练腹不必贪多：按计划 3~5 次/周、每次 10~15 分钟足够，关键是每一次都做标准。')}</li>
        <li>${t('摄像头判定看的是关节角度：卷腹「幅度不够、太快、抬屁股」和「平板塌腰」都会扣分，练之前先看动作要点。')}</li>
      </ul>
    </div>`);

  return parts.join('');
}

function dayCellHTML(d) {
  const wd = wdName(d.weekday);
  let inner = '·', cls = d.status;
  if (d.status === 'done') inner = '✓';
  else if (d.status === 'partial') inner = '~';
  else if (d.status === 'missed') inner = '×';
  else if (d.status === 'rest' || d.status === 'rest_today') inner = t('休');
  return `<div class="day-cell ${cls}" title="${d.date} ${esc(d.title)}">
    <span class="wd">${wd}</span><span class="dot">${inner}</span>
    <span class="tiny muted">${d.status === 'done' && d.score !== null && d.score !== undefined ? t('{0}分', Math.round(d.score)) : fmtMD(d.date)}</span>
  </div>`;
}

function itemLi(it, i) {
  const tgt = it.unit === 'sec' ? t('{0} 秒', it.target) : t('{0} 次', it.target);
  return `<li>
    <span class="ex-idx">${i + 1}</span>
    <div class="grow">
      <div class="ex-name">${esc(it.name)}</div>
      <div class="ex-meta">${t('{0} 组 × {1} · 组间休息 {2} 秒{3}', it.sets, tgt, it.rest_sec, it.note ? ' · ' + esc(it.note) : '')}</div>
    </div>
  </li>`;
}

function bind(root, ctx, today, paint) {
  const { api } = ctx;
  const btn = root.querySelector('#mSave');
  if (btn) {
    btn.onclick = async () => {
      const w = root.querySelector('#mWeight').value;
      const wa = root.querySelector('#mWaist').value;
      if (!w && !wa) { toast(t('体重和腰围至少填一项')); return; }
      try {
        await api.post('/api/measurements', { date: todayISO(), weight_kg: w || null, waist_cm: wa || null });
        toast(t('已记录 📏'));
        await paint();
      } catch (e) { toast(e.message); }
    };
  }
}