// views/today.js — 今日
import { esc, toast, WD, fmtMD, fmtDateCN, gradeLetter, gradeClass, todayISO } from '../util.js';

export async function render(root, ctx) {
  const { api } = ctx;

  async function paint() {
    const [today, stats, plan] = await Promise.all([
      api.get('/api/today'), api.get('/api/stats'), api.get('/api/plan/active'),
    ]);
    root.innerHTML = paintHTML(today, stats, plan);
    bind(root, ctx, today, paint);
  }

  await paint();
  return null;
}

function phaseOf(meta, week) {
  return meta && meta.week_plan ? meta.week_plan[week - 1] : null;
}

function paintHTML(today, stats, plan) {
  const parts = [];
  const prog = today.program;
  // 本周进度条
  if (prog) {
    const days = plan.schedule.filter(d => d.week === today.current_week);
    const trainDays = days.filter(d => d.is_training);
    const doneCnt = trainDays.filter(d => d.status === 'done').length;
    const pct = trainDays.length ? Math.round(doneCnt / trainDays.length * 100) : 0;
    const wp = (prog.week_plan || [])[today.current_week - 1];
    parts.push(`
      <div class="card tight">
        <div class="row between">
          <div><b>第 ${today.current_week} / ${prog.weeks} 周</b>
            <span class="chip cyan" style="margin-left:6px">${esc(phaseName(today.current_week))}</span></div>
          <span class="small muted">本周完成 ${doneCnt}/${trainDays.length} 次训练</span>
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
        <h2 class="hero-title">还没有训练计划</h2>
        <p class="muted small">先生成一个 8 周周期计划：基础适应 → 容量积累 → 强度强化 → 减量测试，每周自动复盘调整。</p>
        <a class="btn primary lg" href="#/plan">生成我的 8 周腹肌计划</a>
        <div class="row wrap mt12" style="justify-content:center">
          <a class="btn sm" href="#/coach?mode=free">先随便练练（陪练）</a>
          <a class="btn sm" href="#/camera?mode=free">摄像头自由练习</a>
        </div>
      </div>`);
  } else {
    const d = today.today_day;
    if (d && d.is_training) {
      const done = today.done_today;
      parts.push(`
        <div class="card hero-card">
          <div class="row between">
            <span class="chip accent">${fmtDateCN(today.today)} · 训练日</span>
            ${done ? `<span class="chip good">✅ 已完成 ${today.last_score !== null && today.last_score !== undefined ? `· ${today.last_score} 分` : ''}</span>` : `<span class="chip warn">待完成</span>`}
          </div>
          <h2 class="hero-title">${esc(d.title)}</h2>
          <div class="row wrap">
            <span class="chip">${esc(d.focus)}</span>
            <span class="chip">约 ${d.est_minutes} 分钟</span>
            <span class="chip">${d.items.length} 个动作</span>
            ${d.note ? `<span class="chip cyan">${esc(d.note)}</span>` : ''}
          </div>
          <ul class="item-list">
            ${d.items.map((it, i) => itemLi(it, i)).join('')}
          </ul>
          <div class="row wrap mt12">
            <a class="btn primary grow" href="#/coach?mode=plan">🧑‍🏫 陪练开始</a>
            <a class="btn cyan grow" href="#/camera?mode=plan">📷 摄像头跟练（打分）</a>
          </div>
          ${done ? '' : `<div class="tiny muted mt8">摄像头跟练会实时数次数、纠动作、打分；陪练模式用语音 + 火柴人示范带你做完。</div>`}
        </div>`);
    } else if (d) {
      const next = today.next_training_day;
      parts.push(`
        <div class="card hero-card">
          <span class="chip">${fmtDateCN(today.today)} · 恢复日</span>
          <h2 class="hero-title">今天休息，让腹肌长出来 💪</h2>
          <p class="muted small">${esc(d.note || '')}</p>
          ${next ? `<div class="item-list mt8"><li><span class="ex-idx">›</span><div><div class="ex-name">下一次训练：${fmtDateCN(next.date)} · ${esc(next.title)}</div>
            <div class="ex-meta">${next.items.map(i => `${esc(i.name)} ${i.sets}×${i.target}${i.unit === 'sec' ? '秒' : '次'}`).join(' · ')}</div></div></li></div>` : ''}
          <div class="row wrap mt12">
            <a class="btn grow" href="#/coach?mode=free">🧑‍🏫 自由陪练</a>
            <a class="btn grow" href="#/camera?mode=free">📷 自由摄像头练习</a>
          </div>
        </div>`);
    } else {
      parts.push(`<div class="card"><h3>今天不在计划周期内</h3><p class="muted small">计划从 ${prog.start_date} 开始。可以先自由练习，或到「计划」里查看安排。</p>
        <div class="row wrap mt8"><a class="btn" href="#/coach?mode=free">自由陪练</a><a class="btn" href="#/camera?mode=free">摄像头自由练习</a><a class="btn" href="#/plan">查看计划</a></div></div>`);
    }
  }

  // 周复盘
  const reviews = (plan.reviews || []).slice().reverse();
  if (reviews.length) {
    const r = reviews[0];
    const dec = r.decision || {};
    parts.push(`
      <div class="card tight">
        <h3>📋 最近一次周期复盘 · 第 ${r.week} 周</h3>
        <div class="row wrap">
          <span class="chip">完成 ${r.completed}/${r.scheduled} 次</span>
          <span class="chip">平均分 ${r.avg_score === null ? '—' : r.avg_score}</span>
          <span class="chip ${dec.mult > 1 ? 'good' : dec.mult < 1 ? 'warn' : ''}">${esc(dec.action || '')}</span>
        </div>
        <p class="small muted mt8">${esc(dec.reason || '')}</p>
        ${r.weak && r.weak.length ? `<p class="small" style="color:var(--warn)">弱项：${r.weak.map(w => `${esc(w.name)}（均分 ${w.avg_score}）`).join('、')}</p>` : ''}
      </div>`);
  }

  // 快捷记录
  parts.push(`
    <div class="card tight">
      <h3>📏 记一笔 · 体重 / 腰围</h3>
      <div class="form-row">
        <input type="number" step="0.1" id="mWeight" placeholder="体重 kg（可不填）">
        <input type="number" step="0.1" id="mWaist" placeholder="腰围 cm（可不填）">
      </div>
      <button class="btn sm mt8" id="mSave">保存今日记录</button>
      <span class="tiny muted" style="margin-left:8px">已记录 ${stats.measurements} 次</span>
    </div>`);

  // 小贴士
  parts.push(`
    <div class="card tight">
      <h3>💡 腹肌养成小贴士</h3>
      <ul class="tips">
        <li>腹肌是练出来的，也是「吃」出来的：体脂不降，腹肌不显。每周固定时间称重、量腰围看趋势。</li>
        <li>每天练腹不必贪多：按计划 3~5 次/周、每次 10~15 分钟足够，关键是每一次都做标准。</li>
        <li>摄像头判定看的是关节角度：卷腹「幅度不够、太快、抬屁股」和「平板塌腰」都会扣分，练之前先看动作要点。</li>
      </ul>
    </div>`);

  return parts.join('');
}

function phaseName(week) {
  const phases = ['基础适应', '基础适应', '容量积累', '容量积累', '强度强化', '强度强化', '巩固峰值', '减量测试'];
  return phases[week - 1] || '';
}

function dayCellHTML(d) {
  const wd = WD[d.weekday];
  let inner = '·', cls = d.status;
  if (d.status === 'done') inner = '✓';
  else if (d.status === 'partial') inner = '~';
  else if (d.status === 'missed') inner = '×';
  else if (d.status === 'rest' || d.status === 'rest_today') inner = '休';
  return `<div class="day-cell ${cls}" title="${d.date} ${d.title}">
    <span class="wd">${wd}</span><span class="dot">${inner}</span>
    <span class="tiny muted">${d.status === 'done' && d.score !== null && d.score !== undefined ? Math.round(d.score) + '分' : fmtMD(d.date)}</span>
  </div>`;
}

function itemLi(it, i) {
  const tgt = it.unit === 'sec' ? `${it.target} 秒` : `${it.target} 次`;
  return `<li>
    <span class="ex-idx">${i + 1}</span>
    <div class="grow">
      <div class="ex-name">${esc(it.name)}</div>
      <div class="ex-meta">${it.sets} 组 × ${tgt} · 组间休息 ${it.rest_sec} 秒${it.note ? ' · ' + esc(it.note) : ''}</div>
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
      if (!w && !wa) { toast('体重和腰围至少填一项'); return; }
      try {
        await api.post('/api/measurements', { date: todayISO(), weight_kg: w || null, waist_cm: wa || null });
        toast('已记录 📏');
        await paint();
      } catch (e) { toast(e.message); }
    };
  }
  // 复盘卡片点击进入计划页对应周
  root.querySelectorAll('.week-strip .day-cell').forEach(() => {});
}