// views/coach.js — 视频/语音陪练：火柴人示范 + 节奏计时 + 语音口令
import { esc, toast, setupCanvas, fmtDuration } from '../util.js';
import * as draw from '../figure.js';
import * as voice from '../voice.js';
import { t } from '../i18n.js';

const RING_C = 2 * Math.PI * 62;
const FREE_TARGET = { crunch: 15, situp: 12, leg_raise: 12, mountain_climber: 24, plank: 30 };

// 数量 + 单位（次 / 秒）
function qty(n, kind) { return kind === 'hold' ? t('{0} 秒', n) : t('{0} 次', n); }

export async function render(root, ctx) {
  const { api, params, state } = ctx;
  const meta = state.meta || await api.get('/api/meta');
  state.meta = meta;
  const exMap = Object.fromEntries(meta.exercises.map(e => [e.id, e]));
  const [today, plan] = await Promise.all([api.get('/api/today'), api.get('/api/plan/active')]);

  const mode = params.get('mode') || 'pick';
  let cancelled = false;
  let raf = 0, restTimer = 0;
  let videoEl = null;

  function cleanup() {
    cancelled = true;
    cancelAnimationFrame(raf);
    clearInterval(restTimer);
    if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
  }

  // ------------------------------------------------ 选择页
  function showPick() {
    cancelAnimationFrame(raf); clearInterval(restTimer);
    const td = today.today_day;
    const planQ = td && td.is_training ? td.items : null;
    root.innerHTML = `
      <div class="card">
        <h2 class="hero-title">🧑‍🏫 ${t('陪练模式')}</h2>
        <p class="muted small">${t('语音口令 + 火柴人示范 + 自动组间计时。跟着节奏练，不用数次数；练完一键打卡。想要实时纠错和打分，用「摄像头」模式。')}</p>
        ${planQ ? `
        <div class="divider"></div>
        <h3>${t('今日计划')} · ${esc(td.title)} <span class="chip accent">${t('推荐')}</span></h3>
        <ul class="item-list">${planQ.map((it, i) => `<li><span class="ex-idx">${i + 1}</span><div class="grow"><div class="ex-name">${esc(it.name)}</div><div class="ex-meta">${t('{0} 组 × {1} · 组休 {2} 秒', it.sets, qty(it.target, it.unit), it.rest_sec)}</div></div></li>`).join('')}</ul>
        <button class="btn primary lg mt12" id="startPlan">${t('开始今日陪练（约 {0} 分钟）', td.est_minutes)}</button>` : `<p class="small muted mt8">${td ? t('今天是恢复日，没有安排训练。可以选择自由组合练一下。') : t('当前没有进行中的计划。')}</p>`}
      </div>

      <div class="card">
        <h3>${t('自由组合')}</h3>
        <div class="ex-chips" id="exChips">
          ${meta.exercises.map(e => `<button class="ex-chip" data-id="${e.id}">${esc(e.name)}</button>`).join('')}
        </div>
        <div id="freeQueue" class="mt12"></div>
        <div id="freeTip" class="tiny muted mt8">${t('点上面的动作加入队列，可以调整组数和目标；再点一次取消。')}</div>
        <button class="btn primary lg mt12" id="startFree" disabled>${t('开始陪练')}</button>
      </div>

      <div class="card">
        <h3>🎬 ${t('想跟着真人视频练？')}</h3>
        <p class="small muted">${t('可以把一个动作教学 / 跟练视频的链接粘进来（mp4 直链或可跨域播放的地址）。陪练时视频会在「做组」时自动播放、组间休息时自动暂停。')}</p>
        <input type="url" id="videoUrl" placeholder="${t('https://.../abs-workout.mp4（可选）')}">
        <div class="tiny muted mt8">${t('提示：本地视频可以放到 static/vendor/videos/ 里，用 /static/vendor/videos/xxx.mp4 引用。')}</div>
      </div>`;

    const queue = [];
    const qBox = root.querySelector('#freeQueue');
    const startFree = root.querySelector('#startFree');
    function paintQueue() {
      qBox.innerHTML = queue.map((q, i) => `
        <div class="plan-day" style="cursor:default">
          <span class="ex-idx">${i + 1}</span>
          <div class="pd-body"><b>${esc(q.ex.name)}</b></div>
          <label class="tiny muted">${t('组')} <input type="number" min="1" max="8" value="${q.sets}" data-i="${i}" data-k="sets" style="width:52px;display:inline-block;padding:4px 6px"></label>
          <label class="tiny muted">${q.ex.kind === 'hold' ? t('秒') : t('次')} <input type="number" min="3" max="300" value="${q.target}" data-i="${i}" data-k="target" style="width:64px;display:inline-block;padding:4px 6px"></label>
        </div>`).join('');
      startFree.disabled = queue.length === 0;
      qBox.querySelectorAll('input').forEach(inp => {
        inp.onchange = () => {
          const i = Number(inp.dataset.i), k = inp.dataset.k;
          let v = Number(inp.value) || 1;
          if (k === 'sets') v = Math.max(1, Math.min(8, v)); else v = Math.max(3, Math.min(300, v));
          queue[i][k] = v; inp.value = v;
        };
      });
    }
    root.querySelectorAll('#exChips .ex-chip').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.id;
        const idx = queue.findIndex(q => q.ex.id === id);
        if (idx >= 0) { queue.splice(idx, 1); btn.classList.remove('on'); }
        else { const ex = exMap[id]; queue.push({ ex, sets: 3, target: FREE_TARGET[id] || 12, rest_sec: 45, note: null }); btn.classList.add('on'); }
        paintQueue();
      };
    });
    paintQueue();
    if (planQ) root.querySelector('#startPlan').onclick = () => {
      const q = planQ.map(it => ({ ex: exMap[it.exercise_id], sets: it.sets, target: it.target, rest_sec: it.rest_sec, note: it.note }));
      startRun(q, td.key, true);
    };
    startFree.onclick = () => {
      if (!queue.length) return;
      const url = (root.querySelector('#videoUrl').value || '').trim();
      startRun(queue, null, false, url);
    };
  }

  // ------------------------------------------------ 开练
  let st = null;   // 运行态
  function startRun(queue, planDayKey, fromPlan, videoUrl) {
    st = {
      queue, qi: 0, si: 0, done: [], paused: false, pauseAt: 0, setStart: 0,
      planDayKey, fromPlan, videoUrl: videoUrl || null, shownReps: 0, sessionStart: Date.now(), totalPlanned: queue.reduce((a, q) => a + q.sets, 0), totalDone: 0,
    };
    voice.goBeep();
    renderRun();
    beginSet();
  }

  function cur() { return { q: st.queue[st.qi], ex: st.queue[st.qi].ex, setIdx: st.si }; }

  function renderRun() {
    const { ex, q, setIdx } = cur();
    root.innerHTML = `
      <div class="card tight" style="padding:12px">
        <div class="row between">
          <div>
            <div class="row wrap" style="gap:6px">
              <span class="chip accent" id="setLabel">${t('第 {0} / {1} 组', setIdx + 1, q.sets)}</span>
              <span class="chip">${esc(ex.muscles || '')}</span>
            </div>
            <h2 class="hero-title" id="exName" style="margin-top:6px">${esc(ex.name)}</h2>
          </div>
          <button class="btn sm danger" id="btnQuit">${t('结束')}</button>
        </div>
        ${st.videoUrl ? `<video class="video-follow mt8" id="followVideo" src="${esc(st.videoUrl)}" muted loop playsinline></video>` : ''}
        <div class="coach-stage mt8" id="coachStage" ${st.videoUrl ? 'style="display:none"' : ''}>
          <canvas id="stageCanvas"></canvas>
          <div class="coach-overlay">
            <span class="chip cyan" id="overlayPhase">${t('准备')}</span>
            <span class="chip" id="overlayTip">${q.note ? esc(q.note) : (ex.kind === 'hold' ? t('保持住，别塌腰') : t('跟着节奏：起 · 停 · 落'))}</span>
          </div>
        </div>
        <div class="row between mt8" style="align-items:center">
          <div>
            <div class="row" style="align-items:baseline;gap:6px">
              <div class="coach-big" id="repNum">0</div>
              <div class="muted" id="repUnit">/ ${q.target} ${ex.kind === 'hold' ? t('秒') : t('次')}</div>
            </div>
            <div class="tiny muted" id="paceTip">${ex.kind === 'hold' ? t('保持 {0} 秒', q.target) : t('节奏约 {0} 秒 / 次', ex.demo.period.toFixed(1))}${q.note ? ' · ' + esc(q.note) : ''}</div>
          </div>
          <svg class="progress-ring" width="118" height="118" viewBox="0 0 150 150" style="flex:none">
            <circle cx="75" cy="75" r="62" stroke="rgba(255,255,255,.08)" stroke-width="10" fill="none"/>
            <circle id="ringFg" cx="75" cy="75" r="62" stroke="#c8f53b" stroke-width="10" fill="none" stroke-linecap="round"
              stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${RING_C.toFixed(1)}" transform="rotate(-90 75 75)"/>
            <text x="75" y="86" text-anchor="middle" font-size="34" font-weight="900" fill="#e8eef6" id="ringPct">0%</text>
          </svg>
        </div>
        <div class="row wrap mt8">
          <button class="btn grow" id="btnPause">⏸ ${t('暂停')}</button>
          <button class="btn grow" id="btnSkip">${t('跳过本组')} ›</button>
        </div>
        <div class="tiny muted mt8">${t('总进度 {0}/{1} 组 · 第 {2}/{3} 个动作', st.totalDone, st.totalPlanned, st.qi + 1, st.queue.length)}</div>
      </div>
      <div id="restArea"></div>`;

    root.querySelector('#btnQuit').onclick = () => { cancelAnimationFrame(raf); clearInterval(restTimer); finishRun(false); };
    root.querySelector('#btnPause').onclick = togglePause;
    root.querySelector('#btnSkip').onclick = () => { cancelAnimationFrame(raf); onSetDone(true); };
  }

  function togglePause() {
    if (!st) return;
    const btn = root.querySelector('#btnPause');
    if (!st.paused) {
      st.paused = true; st.pauseAt = performance.now();
      cancelAnimationFrame(raf);
      if (st.videoUrl && videoEl) videoEl.pause();
      btn.textContent = '▶️ ' + t('继续');
      const ov = root.querySelector('#overlayPhase'); if (ov) ov.textContent = t('已暂停');
    } else {
      st.paused = false;
      st.setStart += performance.now() - st.pauseAt;
      btn.textContent = '⏸ ' + t('暂停');
      if (st.videoUrl && videoEl) videoEl.play().catch(() => {});
      raf = requestAnimationFrame(loop);
    }
  }

  function beginSet() {
    const { ex, q, setIdx } = cur();
    st.shownReps = 0;
    st.paused = false;
    st.setStart = performance.now();
    if (st.videoUrl) {
      videoEl = root.querySelector('#followVideo');
      if (videoEl) { try { videoEl.currentTime = 0; } catch (e) {} videoEl.play().catch(() => {}); }
    }
    voice.speak(t('{0}，第 {1} 组，{2}，开始', ex.name, setIdx + 1, qty(q.target, ex.kind)), { interrupt: true });
    raf = requestAnimationFrame(loop);
  }

  function loop() {
    if (cancelled || !st || st.paused) return;
    const now = performance.now();
    const elapsed = Math.max(0, (now - st.setStart) / 1000);
    const { ex, q } = cur();
    const demo = ex.demo;
    const canvas = root.querySelector('#stageCanvas');
    if (canvas && !st.videoUrl) {
      draw.drawFigure(canvas, demo, (elapsed / demo.period) % 1, { accent: ex.kind === 'hold' ? '#3fe0d0' : '#c8f53b' });
    }
    const ring = root.querySelector('#ringFg'), pct = root.querySelector('#ringPct'),
      num = root.querySelector('#repNum'), ov = root.querySelector('#overlayPhase');
    if (!ring) return; // DOM 已被替换
    if (ex.kind === 'hold') {
      const remain = Math.max(0, q.target - elapsed);
      const p = Math.min(1, elapsed / q.target);
      ring.setAttribute('stroke-dashoffset', String(RING_C * (1 - p)));
      if (pct) pct.textContent = Math.round(p * 100) + '%';
      if (num) num.textContent = String(Math.ceil(remain));
      if (ov) ov.textContent = remain > 0 ? t('保持') : t('完成');
      if (remain <= 0) return onSetDone(false);
    } else {
      const reps = Math.min(q.target, Math.floor(elapsed / demo.period));
      if (reps > st.shownReps) {
        st.shownReps = reps;
        voice.repTick();
        if (reps < q.target && (q.target - reps) === 5) voice.speak(t('还剩 5 次'), { minGapMs: 800 });
      }
      const p = Math.min(1, reps / q.target);
      ring.setAttribute('stroke-dashoffset', String(RING_C * (1 - p)));
      if (pct) pct.textContent = Math.round(p * 100) + '%';
      if (num) num.textContent = String(reps);
      if (ov) ov.textContent = (elapsed % demo.period) < demo.period * 0.5 ? t('向上') : t('下放');
      if (reps >= q.target) return onSetDone(false);
    }
    raf = requestAnimationFrame(loop);
  }

  function onSetDone(skipped) {
    cancelAnimationFrame(raf);
    if (videoEl) videoEl.pause();
    if (st.paused) { st.setStart += performance.now() - st.pauseAt; st.paused = false; }
    const { ex, q, setIdx } = cur();
    const elapsed = Math.max(0, (performance.now() - st.setStart) / 1000);
    let rec;
    if (ex.kind === 'hold') {
      rec = { reps: 0, hold_sec: Math.round(Math.min(q.target, elapsed)), score: null };
    } else {
      rec = { reps: Math.min(q.target, st.shownReps), hold_sec: 0, score: null };
    }
    if (!st.done[st.qi]) st.done[st.qi] = { ex, target: q.target, kind: ex.kind, sets: [] };
    if (rec.reps > 0 || rec.hold_sec > 0) st.done[st.qi].sets.push(rec);
    st.totalDone += 1;
    voice.restOverBeep();
    if (!skipped) voice.speak(ex.kind === 'hold' ? t('时间到') : t('本组完成'), { interrupt: true });

    // 下一组 / 下一个动作
    let next = null;
    if (setIdx + 1 < q.sets) next = { qi: st.qi, si: setIdx + 1 };
    else if (st.qi + 1 < st.queue.length) next = { qi: st.qi + 1, si: 0 };
    if (!next) return finishRun(true);
    showRest(next, q.rest_sec);
  }

  function showRest(next, restSec) {
    const area = root.querySelector('#restArea');
    if (!area) return;
    if (!next) { return finishRun(true); }
    const bs = root.querySelector('#btnSkip'), bp = root.querySelector('#btnPause');
    if (bs) bs.disabled = true;
    if (bp) bp.disabled = true;
    const nq = st.queue[next.qi];
    let left = restSec;
    const nextLabel = nq.ex.name + ' · ' + (next.qi !== st.qi ? t('新动作') + ' ' : '') + t('第 {0} 组', next.si + 1);
    voice.speak(t('休息 {0} 秒，下一组 {1}', restSec, nq.ex.name), { interrupt: false, minGapMs: 500 });
    area.innerHTML = `
      <div class="card rest-box">
        <div class="muted small">${t('组间休息')}</div>
        <div class="rest-count" id="restCount">${left}</div>
        <div class="small muted">${t('下一组：')}<b style="color:var(--text)">${esc(nextLabel)}</b></div>
        <div class="row wrap mt12" style="justify-content:center">
          <button class="btn sm" id="skipRest">${t('跳过休息')} ›</button>
        </div>
      </div>`;
    clearInterval(restTimer);
    const go = () => {
      clearInterval(restTimer);
      st.qi = next.qi; st.si = next.si;
      renderRun();
      beginSet();
    };
    root.querySelector('#skipRest').onclick = go;
    restTimer = setInterval(() => {
      left -= 1;
      const el = root.querySelector('#restCount');
      if (!el) { clearInterval(restTimer); return; }
      if (left <= 0) { voice.restOverBeep(); if (next.si === 0 && next.qi !== st.qi) voice.speak(t('下一个动作，{0}', nq.ex.name), { interrupt: true }); go(); return; }
      el.textContent = String(left);
      if (left <= 3) voice.beep(880, 0.06, 0.1, 'triangle');
    }, 1000);
  }

  // ------------------------------------------------ 结算
  function finishRun(completedAll) {
    cancelAnimationFrame(raf); clearInterval(restTimer);
    if (videoEl) videoEl.pause();
    if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
    const items = st.done.filter(Boolean).map(d => ({
      exercise_id: d.ex.id, name: d.ex.name, target: d.target, kind: d.kind,
      sets: d.sets.map(s => ({ reps: s.reps, hold_sec: s.hold_sec, score: null })),
    }));
    const totalReps = items.reduce((a, it) => a + it.sets.reduce((b, s) => b + (s.reps || 0), 0), 0);
    const totalHold = items.reduce((a, it) => a + it.sets.reduce((b, s) => b + (s.hold_sec || 0), 0), 0);
    const dur = Math.round((Date.now() - st.sessionStart) / 1000);
    voice.speak(completedAll ? t('训练完成，做得不错') : t('已结束训练'), { interrupt: true });
    root.innerHTML = `
      <div class="card">
        <h2 class="hero-title">🎉 ${t('本次陪练完成')}</h2>
        <div class="row wrap mt8">
          <span class="chip accent">${t('{0} 个动作', items.length)}</span>
          <span class="chip">${t('共 {0} 组', items.reduce((a, it) => a + it.sets.length, 0))}</span>
          ${totalReps ? `<span class="chip">${t('{0} 次', totalReps)}</span>` : ''}
          ${totalHold ? `<span class="chip">${t('{0} 秒平板', totalHold)}</span>` : ''}
          <span class="chip">${t('用时 {0}', fmtDuration(dur))}</span>
        </div>
        <table class="report-table mt12">
          <tr><th>${t('动作')}</th><th class="num">${t('组数')}</th><th class="num">${t('完成量')}</th></tr>
          ${items.map(it => `<tr><td>${esc(it.name)}</td><td class="num">${it.sets.length}</td>
            <td class="num">${it.kind === 'hold' ? t('{0} 秒', it.sets.reduce((a, s) => a + s.hold_sec, 0)) : t('{0} 次', it.sets.reduce((a, s) => a + s.reps, 0))}</td></tr>`).join('')}
        </table>
        <p class="tiny muted mt8">${t('陪练模式只记录完成量，没有动作打分；想要打分请用「摄像头跟练」。')}</p>
        <div class="row wrap mt12">
          <button class="btn primary grow" id="saveBtn" ${items.length ? '' : 'disabled'}>${t('保存打卡')}</button>
          <button class="btn grow" id="againBtn">${t('返回')}</button>
        </div>
      </div>`;
    root.querySelector('#againBtn').onclick = () => showPick();
    const saveBtn = root.querySelector('#saveBtn');
    if (saveBtn) saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      try {
        const prevStats = await api.get('/api/stats');
        const r = await api.post('/api/sessions', {
          items, source: 'follow', plan_day: st.planDayKey, completed: !!completedAll, duration_sec: dur,
          known_badges: prevStats.unlocked_badge_ids || [],
        });
        root.innerHTML = savedHTML(r, t('陪练'));
        root.querySelector('#goToday').onclick = () => { location.hash = '#/today'; };
      } catch (e) { toast(e.message); saveBtn.disabled = false; }
    };
  }

  if (mode === 'plan' && today.today_day && today.today_day.is_training) {
    const td = today.today_day;
    const q = td.items.map(it => ({ ex: exMap[it.exercise_id], sets: it.sets, target: it.target, rest_sec: it.rest_sec, note: it.note }));
    startRun(q, td.key, true, null);
  } else {
    showPick();
  }
  return () => cleanup();
}


export function savedHTML(r, label) {
  const s = r.session;
  return `
    <div class="card center">
      <div style="font-size:46px">✅</div>
      <h2 class="hero-title">${label}${t('已打卡')}</h2>
      <div class="row wrap mt8" style="justify-content:center">
        <span class="chip accent">🔥 ${t('连续 {0} 天', r.streak)}</span>
        ${s.score !== null && s.score !== undefined ? `<span class="chip cyan">${t('规范分 {0}', s.score)}</span>` : ''}
        ${s.reps ? `<span class="chip">${t('{0} 次', s.reps)}</span>` : ''}
        ${s.hold_sec ? `<span class="chip">${t('{0} 秒', s.hold_sec)}</span>` : ''}
      </div>
      ${(r.new_badges || []).length ? `<div class="mt12"><div class="small muted">${t('解锁新徽章')}</div>
        <div class="badge-grid mt8">${r.new_badges.map(b => `<div class="badge"><span class="bi">${b.icon}</span><div><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div></div>`).join('')}</div></div>` : ''}
      ${(r.new_reviews || []).length ? `<div class="plan-detail mt12" style="text-align:left"><b>📋 ${t('周期复盘：')}${esc((r.new_reviews[0].decision || {}).action || '')}</b><br>${esc((r.new_reviews[0].decision || {}).reason || '')}</div>` : ''}
      <button class="btn primary lg mt16" id="goToday">${t('回到今日')}</button>
    </div>`;
}