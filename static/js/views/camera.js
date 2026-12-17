// views/camera.js — 摄像头实时计数 + 动作矫正 + 打分（MediaPipe Pose Landmarker，浏览器本地推理）
import { esc, toast } from '../util.js';
import { pickSide, createAnalyzer, grade, clamp } from '../analyzers.js';
import * as voice from '../voice.js';
import { t } from '../i18n.js';

const FREE_TARGET = { crunch: 15, situp: 12, leg_raise: 12, mountain_climber: 24, plank: 30 };
const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [24, 26], [26, 28], [28, 30], [30, 32], [27, 31], [28, 32],
];
const KEY_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

function qty(n, kind) { return kind === 'hold' ? t('{0} 秒', n) : t('{0} 次', n); }

let landmarkerCache = { key: null, p: null };
async function loadLandmarker(model) {
  const key = model;
  if (landmarkerCache.key === key && landmarkerCache.p) return landmarkerCache.p;
  landmarkerCache.key = key;
  landmarkerCache.p = (async () => {
    const mod = await import('/static/vendor/mediapipe/vision_bundle.mjs');
    const fileset = await mod.FilesetResolver.forVisionTasks('/static/vendor/mediapipe/wasm');
    const opts = {
      baseOptions: { modelAssetPath: `/static/vendor/mediapipe/models/pose_landmarker_${model}.task`, delegate: 'GPU' },
      runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    };
    try {
      return await mod.PoseLandmarker.createFromOptions(fileset, opts);
    } catch (e) {
      opts.baseOptions.delegate = 'CPU';
      return await mod.PoseLandmarker.createFromOptions(fileset, opts);
    }
  })();
  try { return await landmarkerCache.p; } catch (e) { landmarkerCache = { key: null, p: null }; throw e; }
}

export async function render(root, ctx) {
  const { api, params, state } = ctx;
  const meta = state.meta || await api.get('/api/meta');
  state.meta = meta;
  const exMap = Object.fromEntries(meta.exercises.map(e => [e.id, e]));
  const [today, plan] = await Promise.all([api.get('/api/today'), api.get('/api/plan/active')]);

  const td = today.today_day;
  let mode = params.get('mode') || (td && td.is_training ? 'plan' : 'free');
  if (mode === 'plan' && !(td && td.is_training)) mode = 'free';

  let cancelled = false;
  let stream = null, video = null, canvas = null, landmarker = null, raf = 0;
  let phase = 'setup';       // setup | ready | countdown | tracking | paused | rest | report | saved
  let mirror = true, model = 'full';
  let st = null;             // 运行态
  let lastVT = -1, frameCount = 0, lastHudT = 0, lastCueAt = 0, countdownTimer = 0, restTimer = 0;
  let freeCfg = { exId: (meta.exercises[0] || {}).id || 'crunch', sets: 3, target: null };

  function cleanup() {
    cancelled = true;
    cancelAnimationFrame(raf);
    clearInterval(restTimer); clearTimeout(countdownTimer);
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
  }

  // ------------------------------------------------ 选择 / 准备界面
  function showSetup(errMsg) {
    phase = 'setup';
    const exs = meta.exercises;
    const forTarget = (id) => FREE_TARGET[id] || 12;
    const freeEx = exMap[freeCfg.exId] || exs[0];
    const freeTarget = freeCfg.target || forTarget(freeEx.id);
    root.innerHTML = `
      <div class="card">
        <h2 class="hero-title">📷 ${t('摄像头动作矫正')}</h2>
        <p class="muted small">${t('浏览器本地运行 MediaPipe 姿态识别，画面不上传。实时数次数 / 计时，按关节角度判定动作规范并打分（满分 100），动作走形会当场提示。')}</p>
        <div class="row wrap mt8">
          ${td && td.is_training ? `<a class="ex-chip ${mode === 'plan' ? 'on' : ''}" href="#/camera?mode=plan">${t('按今日计划（{0}）', esc(td.title))}</a>` : ''}
          <a class="ex-chip ${mode === 'free' ? 'on' : ''}" href="#/camera?mode=free">${t('自由练习')}</a>
          <a class="ex-chip" href="#/coach?mode=${mode === 'plan' ? 'plan' : 'free'}">${t('没有摄像头？用陪练模式')}</a>
        </div>
      </div>

      ${mode === 'plan' ? `
      <div class="card">
        <h3>${t('今日计划')} · ${esc(td.title)}</h3>
        <ul class="item-list">${td.items.map((it, i) => `<li><span class="ex-idx">${i + 1}</span><div class="grow"><div class="ex-name">${esc(it.name)}</div>
          <div class="ex-meta">${t('{0} 组 × {1} · 组休 {2} 秒{3}', it.sets, qty(it.target, it.unit), it.rest_sec, it.note ? ' · ' + esc(it.note) : '')}</div></div></li>`).join('')}</ul>
        <p class="tiny muted mt8">${t('按顺序跟练：摄像头会自动计数，达到目标即进入组间休息，全部完成后结算打分。')}</p>
      </div>` : `
      <div class="card">
        <h3>${t('① 选动作')}</h3>
        <div class="ex-chips" id="exChips">
          ${exs.map(e => `<button class="ex-chip ${e.id === freeEx.id ? 'on' : ''}" data-id="${e.id}">${esc(e.name)}</button>`).join('')}
        </div>
        <div class="row wrap mt12" id="freeNums">
          <label class="tiny muted">${t('组数')} <input type="number" min="1" max="6" value="${freeCfg.sets}" id="freeSets" style="width:64px;display:inline-block;padding:6px 8px"></label>
          <label class="tiny muted">${freeEx.kind === 'hold' ? t('每组秒数') : t('每组次数')} <input type="number" min="3" max="180" value="${freeTarget}" id="freeTarget" style="width:76px;display:inline-block;padding:6px 8px"></label>
        </div>
        <div class="divider"></div>
        <h3>${esc(freeEx.name)} · ${t('动作要点')}</h3>
        <p class="small muted">${esc(freeEx.summary)}</p>
        <ul class="tips">${freeEx.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      </div>`}

      <div class="card">
        <h3>${t('② 摆好机位')}</h3>
        <ul class="tips">
          <li>${esc(freeEx.camera)}</li>
          <li>${esc(meta.side_tip)}</li>
          <li>${t('光线充足，穿贴身一点的衣服，背景尽量干净；不要正对镜头做卷腹（侧面才看得出角度）。')}</li>
        </ul>
        <div class="row wrap mt8">
          <label class="tiny muted">${t('识别模型')}
            <select id="modelSel" style="width:auto;display:inline-block;padding:6px 8px">
              <option value="full">${t('完整版（更准，推荐）')}</option>
              <option value="lite">${t('轻量版（老电脑更流畅）')}</option>
            </select>
          </label>
          <label class="tiny muted"><input type="checkbox" id="mirrorChk" checked> ${t('镜像画面')}</label>
        </div>
        ${errMsg ? `<p class="small" style="color:var(--bad)">${esc(errMsg)}</p>` : ''}
        <button class="btn primary lg mt12" id="camStart">${t('开启摄像头并准备')}</button>
        <p class="tiny muted mt8">${t('首次使用需要允许浏览器访问摄像头；模型文件约 10MB，从本机服务加载，不需要外网。')}</p>
      </div>`;

    if (mode === 'free') {
      root.querySelectorAll('#exChips .ex-chip').forEach(c => {
        c.onclick = () => { freeCfg.exId = c.dataset.id; freeCfg.target = null; showSetup(); };
      });
      const fs = root.querySelector('#freeSets'), ft = root.querySelector('#freeTarget');
      fs.onchange = () => { freeCfg.sets = clamp(Number(fs.value) || 3, 1, 6); fs.value = freeCfg.sets; };
      ft.onchange = () => { freeCfg.target = clamp(Number(ft.value) || 12, 3, 180); ft.value = freeCfg.target; };
    }
    root.querySelector('#modelSel').onchange = (e) => { model = e.target.value; };
    root.querySelector('#mirrorChk').onchange = (e) => { mirror = e.target.checked; if (video) video.classList.toggle('mirror', mirror); };
    root.querySelector('#camStart').onclick = () => beginCamera();
  }

  // ------------------------------------------------ 开启摄像头
  async function beginCamera() {
    const btn = root.querySelector('#camStart');
    if (btn) { btn.disabled = true; btn.textContent = t('正在开启摄像头…'); }
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(t('当前浏览器不支持摄像头，或页面不是 https / localhost 安全环境'));
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
      if (btn) btn.textContent = t('正在加载姿态识别模型…');
      if (!landmarker) landmarker = await loadLandmarker(model);
      buildQueue();
      showStage();
      await attachStream();
    } catch (e) {
      console.error(e);
      const msg = e && e.name === 'NotAllowedError' ? t('摄像头权限被拒绝了：请在浏览器地址栏允许摄像头后重试')
        : (e && e.message) || t('摄像头/模型加载失败');
      showSetup(msg);
    }
  }

  function buildQueue() {
    if (mode === 'plan') {
      st = {
        planDayKey: td.key, fromPlan: true, done: [], qi: 0, si: 0, sets: null,
        queue: td.items.map(it => ({ ex: exMap[it.exercise_id], sets: it.sets, target: it.target, rest_sec: it.rest_sec, note: it.note })),
        startedAt: Date.now(),
      };
    } else {
      const ex = exMap[freeCfg.exId];
      st = {
        planDayKey: null, fromPlan: false, done: [], qi: 0, si: 0,
        queue: [{ ex, sets: freeCfg.sets, target: freeCfg.target || FREE_TARGET[ex.id] || 12, rest_sec: ex.kind === 'hold' ? 60 : 45, note: null }],
        startedAt: Date.now(),
      };
    }
  }

  function showStage() {
    root.innerHTML = `
      <div class="card tight" style="padding:10px">
        <div class="row between" style="margin-bottom:8px">
          <div>
            <span class="chip accent" id="setLabel">${t('第 {0} 组', 1)}</span>
            <span class="chip" id="exChip">—</span>
          </div>
          <button class="btn sm danger" id="btnEndCam">${t('结束并结算')}</button>
        </div>
        <div class="cam-stage" id="camStage">
          <video id="camVideo" playsinline muted></video>
          <canvas id="camCanvas"></canvas>
          <div class="cam-hud">
            <div class="hud-pill"><div class="tiny muted" id="hudExName">—</div><div class="hud-big" id="hudReps">0</div></div>
            <div class="hud-pill" style="text-align:right"><div class="tiny muted" id="hudScoreLabel">${t('规范分')}</div><div class="hud-big" id="hudScore">—</div></div>
          </div>
          <div class="cue-banner" id="cueBanner"></div>
          <div class="cam-bottom">
            <span class="hud-pill" id="hudAngle">${t('角度')} —</span>
            <span class="hud-pill" id="hudTip">${t('调整位置')}</span>
          </div>
          <div class="cam-placeholder" id="camPlaceholder">${t('正在开启摄像头…')}</div>
        </div>
        <div class="row wrap mt8">
          <button class="btn grow" id="btnPauseCam" disabled>⏸ ${t('暂停')}</button>
          <button class="btn grow" id="btnMirror">🪞 ${t('镜像：')}${mirror ? t('开') : t('关')}</button>
        </div>
        <div id="camRest" class="mt8"></div>
        <div class="tiny muted mt8" id="camHint"></div>
      </div>`;
    video = root.querySelector('#camVideo');
    canvas = root.querySelector('#camCanvas');
    video.classList.toggle('mirror', mirror);
    root.querySelector('#btnMirror').onclick = (e) => {
      mirror = !mirror;
      video.classList.toggle('mirror', mirror);
      e.target.textContent = '🪞 ' + t('镜像：') + (mirror ? t('开') : t('关'));
    };
    root.querySelector('#btnEndCam').onclick = () => endSession();
    root.querySelector('#btnPauseCam').onclick = togglePause;
  }

  async function attachStream() {
    video.srcObject = stream;
    await video.play().catch(() => {});
    phase = 'ready';
    raf = requestAnimationFrame(frameLoop);
    const ph0 = root.querySelector('#camPlaceholder');
    if (ph0) { ph0.style.display = 'none'; ph0.innerHTML = ''; }
    const ex = st.queue[0].ex;
    voice.speak(t('摄像头已就绪。请躺到垫子上，全身入镜后点开始'), { interrupt: true });
    showPrompt(t('请调整位置：{0}', ex.camera), t('我准备好了，开始第 1 组'), () => startCountdown());
    updateLabels();
  }

  // 阶段提示条（ready / rest / countdown 共用）
  function showPrompt(text, btnText, onClick) {
    const box = root.querySelector('#camRest');
    if (!box) return;
    box.innerHTML = `<div class="rest-box"><p class="small muted">${esc(text)}</p>
      <button class="btn primary" id="promptBtn">${esc(btnText)}</button></div>`;
    box.querySelector('#promptBtn').onclick = onClick;
  }
  function clearPrompt() { const box = root.querySelector('#camRest'); if (box) box.innerHTML = ''; }

  function updateLabels() {
    const q = st.queue[st.qi];
    const setLabel = root.querySelector('#setLabel'); if (setLabel) setLabel.textContent = t('第 {0} / {1} 组', st.si + 1, q.sets);
    const exChip = root.querySelector('#exChip'); if (exChip) exChip.textContent = `${st.qi + 1}/${st.queue.length} · ${q.ex.name}`;
    const hn = root.querySelector('#hudExName'); if (hn) hn.textContent = `${q.ex.name} · ${t('第 {0}/{1} 组', st.si + 1, q.sets)}`;
  }

  // ------------------------------------------------ 倒计时与开始
  function startCountdown() {
    phase = 'countdown';
    clearPrompt();
    let n = 3;
    const place = root.querySelector('#camPlaceholder');
    const tick = () => {
      if (cancelled) return;
      if (n > 0) {
        if (place) { place.style.display = 'grid'; place.innerHTML = `<div><div style="font-size:72px;font-weight:900;color:var(--accent)">${n}</div><div class="small muted">${t('准备…')}</div></div>`; }
        voice.speak(String(n), { interrupt: true });
        voice.beep(660, 0.08, 0.14);
        n -= 1;
        countdownTimer = setTimeout(tick, 800);
      } else {
        if (place) place.style.display = 'none';
        voice.goBeep(); voice.speak(t('开始'), { interrupt: true });
        beginTracking();
      }
    };
    tick();
  }

  function beginTracking() {
    const q = st.queue[st.qi];
    const ex = q.ex;
    st.analyzer = createAnalyzer(ex.analyzer, 'L');
    st.setStartT = performance.now();
    st.currentCues = [];
    st.shownCue = '';
    st.lowVisFrames = 0;
    phase = 'tracking';
    const btn = root.querySelector('#btnPauseCam'); if (btn) { btn.disabled = false; btn.textContent = '⏸ ' + t('暂停'); }
    updateLabels();
    const tip = root.querySelector('#hudTip'); if (tip) tip.textContent = q.note || t('跟踪中');
  }

  function togglePause() {
    const btn = root.querySelector('#btnPauseCam');
    if (phase === 'tracking') {
      phase = 'paused';
      if (btn) btn.textContent = '▶️ ' + t('继续');
      speakCue(t('已暂停'));
    } else if (phase === 'paused') {
      phase = 'tracking';
      if (btn) btn.textContent = '⏸ ' + t('暂停');
      st.setStartT = performance.now();  // 避免暂停时间计入节奏
    }
  }

  // ------------------------------------------------ 主循环：检测 → 判定 → 画面
  function frameLoop() {
    if (cancelled) return;
    raf = requestAnimationFrame(frameLoop);
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    if (video.currentTime === lastVT) return;
    lastVT = video.currentTime;
    let res = null;
    try { res = landmarker.detectForVideo(video, performance.now()); } catch (e) { return; }
    const lm = res && res.landmarks && res.landmarks[0];
    const now = performance.now();
    let out = null;
    if (phase === 'tracking' && lm) {
      const side = pickSide(lm);
      if (st.analyzer.setSide) st.analyzer.setSide(side);
      out = st.analyzer.feed(lm, now);
      handleOut(out, lm, now);
    } else if (phase === 'tracking' && !lm) {
      st.lowVisFrames = (st.lowVisFrames || 0) + 1;
      if (st.lowVisFrames === 45) speakCue(t('没看到人，请全身入镜'));
    } else if ((phase === 'held' || phase === 'ready') && lm) {
      // 就绪阶段也画出骨架，方便用户调整位置
    } else if (phase === 'rest' && lm) {
      // 休息阶段继续画骨架
    }
    drawScene(lm, out);
    if (phase === 'tracking' || phase === 'rest' || phase === 'ready') updateHud(out, now);
  }

  function handleOut(out, lm, now) {
    const q = st.queue[st.qi], ex = q.ex;
    if (!out) return;
    if (out.rep) {
      voice.repTick();
      if (out.rep.cues && out.rep.cues.length) {
        speakCue(out.rep.cues[0]);
        showCue(out.rep.cues[0]);
      } else {
        showCue(t('第 {0} 个 · {1} 分', out.rep.index, out.rep.score), 700);
      }
    }
    // 完成一组？
    if (ex.kind === 'hold') {
      const held = out.live && out.live.holdSec || 0;
      if (held >= q.target) completeSet();
    } else {
      if (out.reps >= q.target) completeSet();
    }
  }

  function showCue(text, ms = 1400) {
    const el = root.querySelector('#cueBanner');
    if (!el) return;
    lastCueAt = performance.now();
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(showCue._t);
    showCue._t = setTimeout(() => el.classList.remove('show'), ms);
  }
  function speakCue(text) { voice.speak(text, { minGapMs: 2600 }); }

  function completeSet() {
    if (phase !== 'tracking') return;
    const q = st.queue[st.qi], ex = q.ex;
    const summary = st.analyzer.summary();
    if (!st.done[st.qi]) st.done[st.qi] = { ex, target: q.target, kind: ex.kind, sets: [] };
    st.done[st.qi].sets.push({
      reps: summary.reps, hold_sec: summary.hold_sec, score: summary.score, cues: summary.cues || [],
    });
    st.lastSetSummary = summary;
    voice.restOverBeep();
    const hasScore = summary.score !== null && summary.score !== undefined;
    voice.speak(hasScore ? t('第 {0} 组完成，{1} 分', st.si + 1, summary.score) : t('第 {0} 组完成', st.si + 1), { interrupt: true });
    showCue(`✅ ` + (hasScore ? t('第 {0} 组完成 · {1} 分', st.si + 1, summary.score) : t('第 {0} 组完成', st.si + 1)), 1800);

    let next = null;
    if (st.si + 1 < q.sets) next = { qi: st.qi, si: st.si + 1 };
    else if (st.qi + 1 < st.queue.length) next = { qi: st.qi + 1, si: 0 };
    if (!next) { return endSession(); }

    phase = 'rest';
    const btn = root.querySelector('#btnPauseCam'); if (btn) btn.disabled = true;
    clearPrompt();
    const box = root.querySelector('#camRest');
    let left = q.rest_sec;
    const nextQ = st.queue[next.qi];
    const label = t('下一组：{0} · 第 {1}/{2} 组', nextQ.ex.name, next.si + 1, nextQ.sets);
    box.innerHTML = `<div class="rest-box"><div class="muted small">${t('组间休息')}</div>
      <div class="rest-count" id="restCount">${left}</div>
      <div class="small muted">${esc(label)}</div>
      <div class="row wrap mt8" style="justify-content:center"><button class="btn sm" id="skipRest">${t('跳过休息')} ›</button></div>
      ${summary.cues && summary.cues.length ? `<div class="tiny mt8" style="color:var(--warn)">${t('本组提示：')}${esc(summary.cues.slice(0, 3).join(t('；')))}</div>` : ''}
      </div>`;
    const go = () => {
      clearInterval(restTimer);
      if (cancelled) return;
      st.qi = next.qi; st.si = next.si;
      updateLabels();
      startCountdown();
    };
    box.querySelector('#skipRest').onclick = () => { voice.goBeep(); go(); };
    clearInterval(restTimer);
    restTimer = setInterval(() => {
      left -= 1;
      const el = root.querySelector('#restCount');
      if (!el) { clearInterval(restTimer); return; }
      if (left <= 0) { voice.restOverBeep(); go(); return; }
      el.textContent = String(left);
      if (left <= 3) voice.beep(880, 0.06, 0.1, 'triangle');
    }, 1000);
  }

  // ------------------------------------------------ 画面与 HUD
  function drawScene(lm, out) {
    if (!canvas) return;
    const stage = canvas.parentElement;
    const cw = stage.clientWidth, ch = stage.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    if (!lm || !video || !video.videoWidth) return;

    const vw = video.videoWidth, vh = video.videoHeight;
    const scale = Math.max(cw / vw, ch / vh);
    const dx = (cw - vw * scale) / 2, dy = (ch - vh * scale) / 2;
    const P = (p) => {
      let x = p.x * vw * scale + dx;
      if (mirror) x = cw - x;
      return [x, p.y * vh * scale + dy];
    };
    // 规范分决定骨架颜色
    let color = '#c8f53b';
    if (out && out.live) {
      const fs = out.live.frameScore;
      const sc = fs !== null && fs !== undefined ? fs : out.live.lastScore;
      if (sc !== null && sc !== undefined) color = sc >= 85 ? '#c8f53b' : sc >= 70 ? '#ffb020' : '#ff6b6b';
    }
    g.lineCap = 'round';
    g.lineWidth = Math.max(2, cw * 0.006);
    g.strokeStyle = color;
    g.shadowColor = color; g.shadowBlur = 8;
    g.globalAlpha = 0.92;
    for (const [a, b] of CONNECTIONS) {
      if (!lm[a] || !lm[b]) continue;
      const [x1, y1] = P(lm[a]), [x2, y2] = P(lm[b]);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.shadowBlur = 0;
    g.fillStyle = '#ffffff';
    for (const i of KEY_JOINTS) {
      if (!lm[i]) continue;
      const [x, y] = P(lm[i]);
      g.beginPath(); g.arc(x, y, Math.max(2.5, cw * 0.006), 0, Math.PI * 2); g.fill();
    }
    const ph = root.querySelector('#camPlaceholder');
    if (ph && ph.style.display !== 'none' && phase !== 'countdown') ph.style.display = 'none';
  }

  function updateHud(out, now) {
    if (now - lastHudT < 80) return;
    lastHudT = now;
    const q = st.queue[st.qi], ex = q.ex;
    const repsEl = root.querySelector('#hudReps'), scoreEl = root.querySelector('#hudScore'),
      angEl = root.querySelector('#hudAngle'), tipEl = root.querySelector('#hudTip');
    if (!repsEl) return;
    if (!out || !out.ok) {
      if (phase === 'tracking') {
        repsEl.textContent = ex.kind === 'hold' ? t('0 / {0} 秒', q.target) : `0 / ${q.target}`;
        tipEl.textContent = (out && out.reason) ? t(out.reason) : t('未检测到完整身体');
      }
      return;
    }
    if (ex.kind === 'hold') {
      repsEl.textContent = t('{0} / {1} 秒', (out.live.holdSec || 0).toFixed(1), q.target);
      if (out.live.frameScore !== null && out.live.frameScore !== undefined) scoreEl.textContent = String(out.live.frameScore);
      if (out.live.cue && out.live.cue !== st.shownCue) { st.shownCue = out.live.cue; showCue(out.live.cue, 1500); speakCue(out.live.cue); }
      tipEl.textContent = out.live.cue ? t('姿态提醒') : t('保持住');
    } else {
      repsEl.textContent = `${out.reps} / ${q.target}`;
      const sc = out.live && out.live.lastScore;
      if (sc !== null && sc !== undefined) scoreEl.textContent = String(sc);
      tipEl.textContent = out.state === 'up' ? t('到位，慢放…') : t('保持节奏');
    }
    if (angEl) angEl.textContent = `${t('关节角')} ${out.angle !== null && out.angle !== undefined ? Math.round(out.angle) + '°' : '—'}`;
  }

  // ------------------------------------------------ 结算
  function endSession() {
    // 正在跟练时提前结束：把当前这一组的已完成部分也记入报告
    if (phase === 'tracking' && st && st.analyzer) {
      try {
        const q = st.queue[st.qi], ex = q.ex;
        const sm = st.analyzer.summary();
        if ((sm.reps || 0) > 0 || (sm.hold_sec || 0) >= 1) {
          if (!st.done[st.qi]) st.done[st.qi] = { ex, target: q.target, kind: ex.kind, sets: [] };
          st.done[st.qi].sets.push({ reps: sm.reps || 0, hold_sec: sm.hold_sec || 0, score: sm.score === undefined ? null : sm.score, cues: sm.cues || [] });
        }
      } catch (e) {}
    }
    clearInterval(restTimer); clearTimeout(countdownTimer);
    phase = 'report';
    cancelAnimationFrame(raf);
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
    voice.speak(t('本次训练结束'), { interrupt: true });

    const items = st.done.filter(Boolean).map((d) => {
      const sets = d.sets.map(s => ({ reps: s.reps || 0, hold_sec: s.hold_sec || 0, score: s.score === undefined ? null : s.score, cues: s.cues || [] }));
      const scores = sets.filter(s => s.score !== null).map(s => s.score);
      const itemScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length * 10) / 10 : null;
      return { exercise_id: d.ex.id, name: d.ex.name, kind: d.kind, target: d.target, sets, score: itemScore };
    });
    const scs = items.filter(i => i.score !== null).map(i => i.score);
    const total = scs.length ? Math.round(scs.reduce((a, b) => a + b, 0) / scs.length * 10) / 10 : null;
    const plannedDone = mode === 'plan' ? items.length === st.queue.length && items.every((it, idx) => it.sets.length >= st.queue[idx].sets) : items.length > 0;
    const dur = Math.round((Date.now() - st.startedAt) / 1000);
    const cueCounts = {};
    items.forEach(it => it.sets.forEach(s => (s.cues || []).forEach(c => { cueCounts[c] = (cueCounts[c] || 0) + 1; })));
    const topCues = Object.keys(cueCounts).sort((a, b) => cueCounts[b] - cueCounts[a]).slice(0, 4);

    root.innerHTML = `
      <div class="card">
        <h2 class="hero-title">📊 ${t('本次训练报告')}</h2>
        <div class="row wrap mt8">
          <span class="chip accent">${t('综合得分 {0}', total === null ? '—' : total)}</span>
          ${total !== null ? `<span class="grade ${grade(total)}">${grade(total)}</span>` : ''}
          <span class="chip">${t('{0} 个动作 / {1} 组', items.length, items.reduce((a, it) => a + it.sets.length, 0))}</span>
          <span class="chip">${t('用时 {0}', t('{0} 分 {1} 秒', Math.floor(dur / 60), dur % 60))}</span>
        </div>
        ${items.length ? `<table class="report-table mt12">
          <tr><th>${t('动作')}</th><th class="num">${t('组')}</th><th class="num">${t('次数 / 时长')}</th><th class="num">${t('得分')}</th><th>${t('主要提示')}</th></tr>
          ${items.map(it => `<tr>
            <td>${esc(it.name)}</td>
            <td class="num">${it.sets.length}</td>
            <td class="num">${it.kind === 'hold' ? t('{0} 秒', it.sets.reduce((a, s) => a + s.hold_sec, 0)) : t('{0} 次', it.sets.reduce((a, s) => a + s.reps, 0))}</td>
            <td class="num">${it.score === null ? '—' : it.score}</td>
            <td class="tiny">${esc([...new Set(it.sets.flatMap(s => s.cues || []))].slice(0, 2).join(t('；')) || t('动作标准 👍'))}</td>
          </tr>`).join('')}
        </table>` : `<div class="card tight mt12" style="background:rgba(255,176,32,.08);border-color:rgba(255,176,32,.35)">
          <b>${t('这次没有记录到有效动作')}</b>
          <div class="small muted mt8">${t('常见原因：身体没有完整入镜、光线太暗、动作幅度太小，或者还没做完一次就结束了。')}<br>${t('请让全身（头、肩、髋、膝、踝）都在画面内，最好从侧面拍摄，再试一次。')}</div>
        </div>`}
        ${!items.length ? '' : topCues.length ? `<div class="mt8"><div class="small muted">${t('下次重点改正：')}</div><ul class="tips">${topCues.map(c => `<li>${esc(c)}（${t('{0} 次', cueCounts[c])}）</li>`).join('')}</ul></div>` : `<p class="small mt8" style="color:var(--good)">${t('全程没有扣分提示，动作很标准 👍')}</p>`}
        <p class="tiny muted mt8">${t('打分规则：每个动作满分 100，按「幅度不足、节奏过快、借力代偿（抬髋/屈膝/塌腰）」逐项扣分；组得分取各次平均，综合得分取各动作平均。阈值是经验值，请结合自己的机位校准。')}</p>
        <div class="row wrap mt12">
          <button class="btn primary grow" id="saveCam" ${items.length ? '' : 'disabled'}>${t('保存到今日打卡')}</button>
          <button class="btn grow" id="retryCam">${t('不保存，重新练')}</button>
        </div>
      </div>`;

    root.querySelector('#retryCam').onclick = () => { showSetup(); };
    const saveBtn = root.querySelector('#saveCam');
    if (saveBtn) saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      try {
        const prev = await api.get('/api/stats');
        const r = await api.post('/api/sessions', {
          items: items.map(it => ({ exercise_id: it.exercise_id, target: it.target,
            sets: it.sets.map(s => ({ reps: s.reps, hold_sec: s.hold_sec, score: s.score, cues: s.cues })) })),
          source: 'camera', plan_day: st.planDayKey, completed: plannedDone, duration_sec: dur,
          known_badges: prev.unlocked_badge_ids || [],
        });
        showSaved(r);
      } catch (e) { toast(e.message); saveBtn.disabled = false; }
    };
  }

  function showSaved(r) {
    phase = 'saved';
    const s = r.session;
    root.innerHTML = `
      <div class="card center">
        <div style="font-size:46px">✅</div>
        <h2 class="hero-title">${t('打卡成功')}</h2>
        <div class="row wrap mt8" style="justify-content:center">
          ${s.score !== null && s.score !== undefined ? `<span class="chip accent">${t('综合 {0} 分 · {1}', s.score, grade(s.score))}</span>` : ''}
          <span class="chip">🔥 ${t('连续 {0} 天', r.streak)}</span>
          ${s.reps ? `<span class="chip">${t('{0} 次', s.reps)}</span>` : ''}
          ${s.hold_sec ? `<span class="chip">${t('{0} 秒平板', s.hold_sec)}</span>` : ''}
          <span class="chip ${s.completed ? 'good' : 'warn'}">${s.completed ? t('今日计划已完成') : t('已记录（未完成全部计划）')}</span>
        </div>
        ${(r.new_badges || []).length ? `<div class="mt12"><div class="small muted">${t('解锁新徽章')}</div>
          <div class="badge-grid mt8">${r.new_badges.map(b => `<div class="badge"><span class="bi">${b.icon}</span><div><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div></div>`).join('')}</div></div>` : ''}
        ${(r.new_reviews || []).length ? `<div class="plan-detail mt12" style="text-align:left"><b>📋 ${t('周期复盘 · 第 {0} 周：', r.new_reviews[0].week)}${esc((r.new_reviews[0].decision || {}).action || '')}</b><br>${esc((r.new_reviews[0].decision || {}).reason || '')}</div>` : ''}
        <div class="row wrap mt16">
          <a class="btn primary grow" href="#/today">${t('回到今日')}</a>
          <a class="btn grow" href="#/data">${t('查看数据')}</a>
        </div>
      </div>`;
  }

  showSetup();
  return () => cleanup();
}