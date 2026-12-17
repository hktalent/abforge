// views/data.js — 数据看板：连续打卡、热力图、规范分趋势、周容量、动作榜、围度、徽章、历史
import { esc, toast, fmtMD, fmtDuration, gradeClass, gradeLetter, lineChart, barChart, sourceName, todayISO } from '../util.js';
import { t } from '../i18n.js';

export async function render(root, ctx) {
  const { api } = ctx;

  async function paint() {
    const stats = await api.get('/api/stats');
    const { sessions } = await api.get('/api/sessions?limit=20');
    root.innerHTML = html(stats, sessions);
    requestAnimationFrame(() => drawCharts(root, stats));
    bind(root, api, paint);
  }
  await paint();
  return null;
}

function html(s, sessions) {
  const hm = s.heatmap || [];
  // 热力图按周分列（每列 7 天，周一开始）：heatmap 末尾是今天
  const first = hm.length ? new Date(hm[0].date + 'T00:00:00').getDay() : 1;
  const padStart = (first + 6) % 7;
  const cells = [];
  for (let i = 0; i < padStart; i++) cells.push('<i style="background:transparent"></i>');
  hm.forEach(d => cells.push(`<i class="l${d.level}" title="${d.date} ${d.completed ? t('已完成 ') + (d.score !== null && d.score !== undefined ? t('{0} 分', d.score) : '') : t('未打卡')}"></i>`));

  const weekly = s.weekly || [];
  // 找连续记录
  const series = s.measurement_series || [];

  const badgeHTML = (s.badges || []).map(b => `
    <div class="badge ${b.unlocked ? '' : 'locked'}">
      <span class="bi">${b.icon}</span>
      <div><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>
    </div>`).join('');

  const hist = sessions.map(sess => {
    const names = (sess.items || []).map(it => `${it.name}×${t('{0}组', (it.sets || []).length)}`).join(t('、'));
    const cues = [...new Set((sess.items || []).flatMap(it => (it.sets || []).flatMap(st => st.cues || [])))].slice(0, 2);
    return `<div class="hist-item">
      <div style="width:48px;flex:none"><div class="small"><b>${fmtMD(sess.date)}</b></div><div class="tiny muted">${sourceName(sess.source)}</div></div>
      <div class="grow">
        <div class="small">${esc(names || t('未记录动作'))}</div>
        <div class="tiny muted">${sess.reps ? t('{0} 次 ', sess.reps) : ''}${sess.hold_sec ? t('平板 {0} 秒 ', sess.hold_sec) : ''}${sess.duration_sec ? '· ' + fmtDuration(sess.duration_sec) : ''}${cues.length ? ' · ' + t('提示：') + esc(cues.join(t('；'))) : ''}</div>
      </div>
      ${sess.score !== null && sess.score !== undefined ? `<span class="grade ${gradeClass(sess.score)}" title="${t('规范分 {0}', sess.score)}">${gradeLetter(sess.score)}</span>` : `<span class="chip">${sess.completed ? '✓' : t('部分')}</span>`}
    </div>`;
  }).join('');

  return `
    <div class="stat-grid">
      <div class="stat hero"><b>${s.streak}</b><span>🔥 ${t('当前连续(天)')}</span></div>
      <div class="stat"><b>${s.longest_streak}</b><span>${t('最长连续')}</span></div>
      <div class="stat"><b>${s.total_sessions}</b><span>${t('累计训练(次)')}</span></div>
      <div class="stat"><b>${s.total_reps}</b><span>${t('累计动作(次)')}</span></div>
      <div class="stat"><b>${s.best_score === null ? '—' : s.best_score}</b><span>${t('最高规范分')}</span></div>
      <div class="stat"><b>${s.avg_score_recent === null ? '—' : s.avg_score_recent}</b><span>${t('近 7 次均分')}</span></div>
      <div class="stat"><b>${s.best_hold_sec}</b><span>${t('平板最佳(秒)')}</span></div>
      <div class="stat"><b>${s.full_weeks}</b><span>${t('全勤周数')}</span></div>
    </div>

    <div class="card">
      <h3>🗓 ${t('打卡热力图 · 最近 12 周')}</h3>
      <div class="heatmap">${cells.join('')}</div>
      <div class="row between tiny muted mt8"><span>${t('越亮 = 分数越高（≥90 分）')}</span><span>${t('每列一周（周一到周日）')}</span></div>
    </div>

    <div class="card">
      <h3>📈 ${t('规范分趋势 · 最近 24 次')}</h3>
      <canvas class="chart" id="chScore"></canvas>
      <div class="tiny muted">${t('低于 70 分的训练会让下一周自动降量打磨动作。')}</div>
    </div>

    <div class="card">
      <h3>📊 ${t('每周训练量 · 最近 8 周')}</h3>
      <canvas class="chart" id="chWeekly" style="height:130px"></canvas>
    </div>

    <div class="card">
      <h3>🏅 ${t('动作能力榜')}</h3>
      ${(s.per_exercise || []).length ? `
      <table class="report-table">
        <tr><th>${t('动作')}</th><th class="num">${t('练过')}</th><th class="num">${t('累计次数')}</th><th class="num">${t('均分')}</th><th class="num">${t('最高')}</th><th class="num">${t('最佳保持')}</th></tr>
        ${s.per_exercise.map(e => `<tr><td>${esc(e.name)}</td><td class="num">${e.sessions}</td><td class="num">${e.total_reps || '—'}</td>
          <td class="num">${e.avg_score === null ? '—' : e.avg_score}</td><td class="num">${e.best_score === null ? '—' : e.best_score}</td>
          <td class="num">${e.best_hold_sec ? e.best_hold_sec + '″' : '—'}</td></tr>`).join('')}
      </table>` : `<div class="empty">${t('还没有记录，去练一次吧')}</div>`}
    </div>

    <div class="card">
      <h3>📏 ${t('体重 / 腰围趋势')}</h3>
      <canvas class="chart" id="chMeasure"></canvas>
      ${series.length ? `<div class="row wrap tiny muted mt8"><span>🟡 ${t('体重 kg')}</span><span>🟢 ${t('腰围 cm')}</span><span>${t('共 {0} 次记录', series.length)}</span></div>` : `<div class="empty">${t('记录体重和腰围，才能看到腹肌有没有变明显（腰围比体重更重要）')}</div>`}
      <div class="form-row mt12">
        <input type="number" step="0.1" id="dWeight" placeholder="${t('体重 kg')}">
        <input type="number" step="0.1" id="dWaist" placeholder="${t('腰围 cm')}">
      </div>
      <button class="btn sm mt8" id="dSave">${t('记录今天')}</button>
    </div>

    <div class="card">
      <h3>🏆 ${t('徽章')} <small class="muted small">${t('已解锁 {0}/{1}', (s.badges || []).filter(b => b.unlocked).length, (s.badges || []).length)}</small></h3>
      <div class="badge-grid mt8">${badgeHTML}</div>
    </div>

    <div class="card">
      <h3>🧾 ${t('最近训练记录')}</h3>
      ${hist || `<div class="empty">${t('暂无训练记录')}</div>`}
    </div>`;
}

function bind(root, api, paint) {
  const dSave = root.querySelector('#dSave');
  if (dSave) dSave.onclick = async () => {
    const w = root.querySelector('#dWeight').value, wa = root.querySelector('#dWaist').value;
    if (!w && !wa) { toast(t('体重和腰围至少填一项')); return; }
    try {
      await api.post('/api/measurements', { date: todayISO(), weight_kg: w || null, waist_cm: wa || null });
      toast(t('已记录 📏'));
      await paint();
    } catch (e) { toast(e.message); }
  };
}

// 在 DOM 插入后画图（单独导出给 render 用）
export function drawCharts(root, s) {
  const cs = root.querySelector('#chScore');
  if (cs) {
    const arr = s.score_trend || [];
    lineChart(cs, arr.map(x => fmtMD(x.date)), [{ name: t('规范分'), color: '#c8f53b', values: arr.map(x => x.score) }]);
  }
  const cw = root.querySelector('#chWeekly');
  if (cw) {
    const w = s.weekly || [];
    barChart(cw, w.map(x => fmtMD(x.week_start)), w.map(x => x.reps || 0), '#3fe0d0');
  }
  const cm = root.querySelector('#chMeasure');
  if (cm) {
    const ms = s.measurement_series || [];
    lineChart(cm, ms.map(x => fmtMD(x.date)), [
      { name: t('体重'), color: '#ffb020', values: ms.map(x => x.weight_kg) },
      { name: t('腰围'), color: '#4ade80', values: ms.map(x => x.waist_cm) },
    ]);
  }
}