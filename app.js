// Bike Coach — HUD total time + dancing finish + gestures + timeline + Spotify + logging
(function() {
  // ---------- UTIL ----------
  const fmt = (sec) => { sec = Math.max(0, Math.floor(sec)); const m = Math.floor(sec/60), s = sec%60; return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`; };
  const FT_CARDIO_KEY = 'fittracker.cardio.v1';

  const speak = (text) => {
    if (voiceSelect.value !== 'on') return;
    try {
      if (!window.speechSynthesis) return;
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.0; u.pitch = 1.0;
      duck(true);
      u.onend = () => duck(false);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) {}
  };

  // ---------- PRESET RIDES ----------
  const RIDES = [
    { id:'quick20', name:'20-min HIIT', steps:[
      { label:'Warm-up', duration:300, rpm:'80–90', R:'2–3', cue:'Get comfy pace.' },
      { label:'Work', duration:60, rpm:'95–105', R:'6', cue:'Push hard.' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Work', duration:60, rpm:'95–105', R:'6' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Work', duration:60, rpm:'95–105', R:'6' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Work', duration:60, rpm:'95–105', R:'6' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Cool-down', duration:300, rpm:'70–80', R:'2', cue:'Nice and easy.' }
    ]},
    { id:'hills30', name:'30-min Hills', steps:[
      { label:'Warm-up', duration:300, rpm:'80–90', R:'2–3' },
      { label:'Climb', duration:180, rpm:'70–80', R:'7', cue:'Add resistance.' },
      { label:'Recover', duration:120, rpm:'75–85', R:'3' },
      { label:'Climb', duration:240, rpm:'65–75', R:'8' },
      { label:'Recover', duration:120, rpm:'75–85', R:'3' },
      { label:'Climb', duration:180, rpm:'70–80', R:'7' },
      { label:'Cool-down', duration:300, rpm:'70–80', R:'2' }
    ]},
    { id:'endurance45', name:'45-min Endurance', steps:[
      { label:'Warm-up', duration:420, rpm:'80–90', R:'2–3' },
      { label:'Cruise', duration:1200, rpm:'85–95', R:'4–5', cue:'Chat pace.' },
      { label:'Spin-up', duration:120, rpm:'100–110', R:'3' },
      { label:'Cruise', duration:900, rpm:'85–95', R:'4–5' },
      { label:'Cool-down', duration:360, rpm:'70–80', R:'2' }
    ]}
  ];

  // ---------- DOM ----------
  const rideSelect = document.getElementById('rideSelect');
  const voiceSelect = document.getElementById('voiceSelect');
  const musicAuto = document.getElementById('musicAuto');
  const rideSteps = document.getElementById('rideSteps');
  const startRide = document.getElementById('startRide');
  const pauseRide = document.getElementById('pauseRide');
  const resetRide = document.getElementById('resetRide');
  const phasePill = document.getElementById('phasePill');
  const mainTimer = document.getElementById('mainTimer');
  const rideProgress = document.getElementById('rideProgress');
  const nextCue = document.getElementById('nextCue');

  const addStepBtn = document.getElementById('addStep');
  const useCustomBtn = document.getElementById('useCustom');
  const customList = document.getElementById('customList');

  // Spotify DOM
  const spStatus = document.getElementById('spStatus');
  const spConnect = document.getElementById('spConnect');
  const spPlay = document.getElementById('spPlay');
  const spPause = document.getElementById('spPause');
  const spInput = document.getElementById('spInput');

  // Metrics DOM
  const metPower = document.getElementById('metPower');
  const metCad = document.getElementById('metCad');
  const metRes = document.getElementById('metRes');
  const logSplitBtn = document.getElementById('logSplit');
  const exportSplitsBtn = document.getElementById('exportSplits');
  const splitNotice = document.getElementById('splitNotice');

  // HUD elements
  const rideHUD = document.getElementById('rideHUD');
  const hudTime = document.getElementById('hudTime');     // step remaining
  const hudTotal = document.getElementById('hudTotal');   // total remaining
  const hudRPM = document.getElementById('hudRPM');
  const hudR = document.getElementById('hudR');
  const dancer = document.getElementById('dancer');

  // ---------- STATE ----------
  let currentRide = RIDES[0];
  let flatSteps = [];
  let idx = -1;
  let remain = 0;
  let total = 1;
  let timer = null;
  let sessionSplits = []; let sessionStartTs = 0; let sessionRideName = '';

  // ---------- TIMELINE VISUAL ----------
  const timeline = document.getElementById('timelineCanvas');
  function parseRangeNum(str, fallback=0) {
    if (!str) return fallback;
    const m = String(str).match(/(\d+)(?:\D+(\d+))?/);
    if (!m) return fallback;
    const a = parseInt(m[1],10);
    const b = m[2] ? parseInt(m[2],10) : a;
    return (a + b) / 2;
  }
  function drawTimeline(elapsedSec=0) {
    if (!timeline) return;
    const W = timeline.clientWidth || timeline.width;
    const H = timeline.height;
    const dpr = window.devicePixelRatio || 1;
    if (timeline.width !== Math.floor(W * dpr)) { timeline.width = Math.floor(W * dpr); timeline.height = Math.floor(H * dpr); }
    const ctx = timeline.getContext('2d');
    ctx.setTransform(1,0,0,1,0,0); ctx.scale(dpr, dpr); ctx.clearRect(0,0,W,H);
    const pad = 10, trackGap = 8, trackH = (H/dpr - pad*2 - trackGap) / 2; const topY = pad, botY = pad + trackH + trackGap;
    ctx.strokeStyle = '#2a3a53'; ctx.lineWidth = 1;
    ctx.strokeRect(pad-6, topY, W - (pad-6)*2, trackH);
    ctx.strokeRect(pad-6, botY, W - (pad-6)*2, trackH);
    let x = pad-6; const usableW = W - (pad-6)*2; const totalDur = total || flatSteps.reduce((a,b)=>a+b.duration,0) || 1;
    flatSteps.forEach((s) => {
      const segW = (s.duration / totalDur) * usableW;
      const rpmMid = parseRangeNum(s.rpm, 80); const hue = Math.max(180 - (rpmMid-60)*3, 0);
      ctx.fillStyle = `hsl(${hue}, 60%, 28%)`; ctx.fillRect(x, topY, segW, trackH);
      const rMid = parseRangeNum(s.R, 3); const lum = Math.max(18, 48 - rMid*3);
      ctx.fillStyle = `hsl(210, 35%, ${lum}%)`; ctx.fillRect(x, botY, segW, trackH);
      ctx.fillStyle = '#cfe2ff'; ctx.font = '12px -apple-system, system-ui, Segoe UI, Roboto, Helvetica, Arial, sans-serif'; ctx.textBaseline = 'middle';
      ctx.fillText(s.rpm ? `RPM ${s.rpm}` : 'RPM —', x + 6, topY + trackH/2);
      ctx.fillText(s.R ? `R ${s.R}` : 'R —', x + 6, botY + trackH/2);
      ctx.strokeStyle = '#1e2a3a'; ctx.beginPath(); ctx.moveTo(x + segW, topY); ctx.lineTo(x + segW, topY + trackH); ctx.moveTo(x + segW, botY); ctx.lineTo(x + segW, botY + trackH); ctx.stroke();
      x += segW;
    });
    const usableW2 = W - (pad-6)*2; const progX = (elapsedSec / totalDur) * usableW2 + (pad-6);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(progX, topY-2); ctx.lineTo(progX, botY + trackH + 2); ctx.stroke();
  }

  // ---------- INIT ----------
  function populate() {
    rideSelect.innerHTML = RIDES.map(r => `<option value="${r.id}">${r.name}</option>`).join('');
    renderSteps(RIDES[0].steps);
    renderCustomEditor([]);
  }

  function renderSteps(steps) {
    flatSteps = steps.slice();
    total = flatSteps.reduce((a,b)=>a+b.duration,0) || 1;
    rideProgress.max = total;
    rideSteps.innerHTML = flatSteps.map((s,i)=>{
      const line = `${s.label} — ${fmt(s.duration)} • RPM ${s.rpm || '—'} • R ${s.R || '—'}`;
      const next = flatSteps[i+1] ? `Next: ${flatSteps[i+1].label}` : 'Last step';
      return `<div class="step" data-i="${i}"><div>${line}<small>${s.cue || ''}</small></div><div class="pill">${next}</div></div>`;
    }).join('');
    drawTimeline(0);
  }

  function renderCustomEditor(steps) {
    customList.innerHTML = steps.map((s,i)=>{
      return `<div class="step">
        <div style="flex:1; display:grid; grid-template-columns: 2fr 1fr 1fr 1fr; gap:8px;">
          <input data-k="label" data-i="${i}" placeholder="Label" value="${s.label||''}"/>
          <input data-k="duration" data-i="${i}" type="number" min="5" placeholder="sec" value="${s.duration||60}"/>
          <input data-k="rpm" data-i="${i}" placeholder="RPM" value="${s.rpm||''}"/>
          <input data-k="R" data-i="${i}" placeholder="R" value="${s.R||''}"/>
        </div>
        <button class="ghost" data-del="${i}">Delete</button>
      </div>`;
    }).join('');
  }

  addStepBtn.addEventListener('click', ()=>{
    const rows = Array.from(customList.querySelectorAll('input[data-k="label"]')).length;
    const s = { label: `Step ${rows+1}`, duration: 60, rpm:'', R:'' };
    const cur = getCustom();
    cur.push(s); renderCustomEditor(cur);
  });
  customList.addEventListener('input', (e)=>{
    const i = Number(e.target.getAttribute('data-i'));
    const k = e.target.getAttribute('data-k');
    if (i>=0 && k) {
      const cur = getCustom(); let val = e.target.value; if (k==='duration') val = Number(val||0); cur[i][k]=val; renderCustomEditor(cur);
    }
  });
  customList.addEventListener('click', (e)=>{
    const del = e.target.getAttribute('data-del');
    if (del!=null) { const cur = getCustom(); cur.splice(Number(del),1); renderCustomEditor(cur); }
  });
  function getCustom(){
    const rows = Array.from(customList.querySelectorAll('.step'));
    return rows.map(row=>{
      const inputs = row.querySelectorAll('input');
      return { label: inputs[0].value || 'Step', duration: Number(inputs[1].value || 60), rpm: inputs[2].value || '', R: inputs[3].value || '' };
    });
  }
  useCustomBtn.addEventListener('click', ()=>{
    const steps = getCustom(); if (!steps.length) { alert('Add at least one step.'); return; }
    currentRide = { id:'custom', name:'Custom Ride', steps }; rideSelect.value = 'custom'; renderSteps(steps);
  });
  rideSelect.addEventListener('change', ()=>{
    const id = rideSelect.value; if (id==='custom') { renderSteps(currentRide.steps); return; }
    currentRide = RIDES.find(r=>r.id===id) || RIDES[0]; renderSteps(currentRide.steps);
  });

  // ---------- RIDE ENGINE ----------
  function pushCurrentSplit(label) {
    const obj = {
      ts: Date.now(),
      label: label || (flatSteps[idx] && flatSteps[idx].label) || 'Step',
      duration: (flatSteps[idx] && flatSteps[idx].duration) || 0,
      power_w: Number(metPower?.value || 0),
      cadence_rpm: Number(metCad?.value || 0),
      resistance: metRes?.value ? String(metRes.value) : (flatSteps[idx] && flatSteps[idx].R) || ''
    };
    sessionSplits.push(obj);
    if (splitNotice) splitNotice.textContent = `Logged: ${obj.label} • ${obj.duration}s @ ${obj.power_w||'—'}W / ${obj.cadence_rpm||'—'}rpm`;
  }

  function writeSessionToFitTracker() {
    const date = new Date().toISOString().slice(0,10);
    const payload = { ts: sessionStartTs || Date.now(), date, ride_name: sessionRideName || (currentRide && currentRide.name) || 'Ride', splits: sessionSplits };
    try { const arr = JSON.parse(localStorage.getItem(FT_CARDIO_KEY) || '[]'); arr.push(payload); localStorage.setItem(FT_CARDIO_KEY, JSON.stringify(arr)); } catch(e){}
  }

  function remainingTotal() {
    if (idx<0) return total;
    let r = remain;
    for (let i=idx+1;i<flatSteps.length;i++) r+=flatSteps[i].duration;
    return r;
  }

  async function enterHUD() {
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) { await el.requestFullscreen(); }
      if (screen.orientation && screen.orientation.lock) { try { await screen.orientation.lock('landscape'); } catch(e){} }
    } catch(e){}
    rideHUD?.classList.add('active');
    dancer?.classList.remove('active');
    hudTime.textContent = fmt(remain || (flatSteps[0]?.duration || 0));
    hudTotal.textContent = fmt(total);
    const cur = flatSteps[idx] || flatSteps[0] || {};
    hudRPM.textContent = cur.rpm || '—'; hudR.textContent = cur.R || '—';
  }
  async function exitHUD() {
    rideHUD?.classList.remove('active');
    try { if (document.fullscreenElement && document.exitFullscreen) { await document.exitFullscreen(); } } catch(e){}
  }

  function start() {
    if (timer) return;
    if (!rideHUD.classList.contains('active')) { enterHUD(); }
    if (!sessionStartTs) sessionStartTs = Date.now(); sessionRideName = (currentRide && currentRide.name) || 'Ride';
    if (idx < 0) { idx = 0; remain = flatSteps[0].duration; phasePill.textContent = flatSteps[0].label; cueStep(flatSteps[0]); }
    timer = setInterval(tick, 1000);
    try { mainTimer.textContent = fmt(remain); hudTime.textContent = fmt(remain); hudTotal.textContent = fmt(remainingTotal()); } catch(e){}
    if (musicAuto.value==='on' && Spotify.ready()) { Spotify.ensureDevice().then(()=>Spotify.autoPlay(spInput.value).catch(()=>{})); }
  }
  function pause() { if (!timer) return; clearInterval(timer); timer=null; }
  function reset() { pause(); idx=-1; remain=0; phasePill.textContent='Ready'; mainTimer.textContent='00:00'; rideProgress.value=0; nextCue.textContent='Next: —'; sessionSplits=[]; sessionStartTs=0; if (splitNotice) splitNotice.textContent=''; dancer?.classList.remove('active'); hudTime.textContent='00:00'; hudTotal.textContent='00:00'; exitHUD(); }

  function tick() {
    remain -= 1;
    const elapsed = total - (remainingTotal());
    rideProgress.value = elapsed;
    mainTimer.textContent = fmt(remain);
    drawTimeline(elapsed);
    if (rideHUD) { hudTime.textContent = fmt(remain); hudTotal.textContent = fmt(remainingTotal()); }
    if (remain<=0) {
      idx += 1;
      if (idx>=flatSteps.length) { finish(); return; }
      try { pushCurrentSplit((flatSteps[idx-1] && flatSteps[idx-1].label) || 'Step'); } catch(e){}
      const step = flatSteps[idx];
      remain = step.duration;
      phasePill.textContent = step.label;
      if (rideHUD) { hudRPM.textContent = step.rpm || '—'; hudR.textContent = step.R || '—'; hudTime.textContent = fmt(remain); hudTotal.textContent = fmt(remainingTotal()); }
      cueStep(step);
    } else {
      if (remain%60===0 && remain>0) { speak(`${remain/60} minute${remain===60?'':'s'} left`); }
    }
  }

  function finish() {
    pause();
    try { pushCurrentSplit((flatSteps[idx-1] && flatSteps[idx-1].label) || 'Step'); } catch(e){}
    try { writeSessionToFitTracker(); } catch(e){}
    phasePill.textContent = 'Done 🎉'; mainTimer.textContent = '00:00'; nextCue.textContent = 'Great job!';
    if (rideHUD) { hudTime.textContent = '00:00'; hudTotal.textContent = '00:00'; dancer?.classList.add('active'); }
    speak('Ride complete. Nice work!');
  }

  function cueStep(step) {
    const next = flatSteps[idx+1];
    nextCue.textContent = next ? `Next: ${next.label} — ${fmt(next.duration)} • RPM ${next.rpm||'—'} • R ${next.R||'—'}` : 'Last step';
    const msg = `${step.label}. ${step.cue || ''} RPM ${step.rpm || 'as written'}, resistance ${step.R || 'to feel right'}.`;
    speak(msg);
  }

  // ---------- MUSIC DUCKING ----------
  let duckLevel = 0.3, preDuckVol = 1.0, duckTimer = null;
  async function duck(on) {
    if (!Spotify.ready()) return;
    try {
      const p = Spotify.getPlayer(); if (!p) return;
      if (on) { if (duckTimer) clearTimeout(duckTimer); preDuckVol = await p.getVolume(); await p.setVolume(duckLevel); }
      else { duckTimer = setTimeout(async()=>{ try { await p.setVolume(preDuckVol); } catch(e){} }, 150); }
    } catch(e){}
  }

  // ---------- GESTURES (HUD) ----------
  function pushSplitForIndex(i, durationOverride) {
    if (i == null || i < 0 || !flatSteps[i]) return;
    const s = flatSteps[i];
    const obj = {
      ts: Date.now(),
      label: s.label || 'Step',
      duration: Number(durationOverride != null ? durationOverride : s.duration) || 0,
      power_w: Number(metPower?.value || 0),
      cadence_rpm: Number(metCad?.value || 0),
      resistance: metRes?.value ? String(metRes.value) : (s.R || '')
    };
    sessionSplits.push(obj);
    if (splitNotice) splitNotice.textContent = `Logged: ${obj.label} • ${obj.duration}s @ ${obj.power_w||'—'}W / ${obj.cadence_rpm||'—'}rpm`;
  }
  function skipStep(dir) {
    if (!flatSteps.length) return;
    if (dir === 1) {
      if (idx >= 0 && idx < flatSteps.length) {
        const elapsedInStep = Math.max(0, (flatSteps[idx].duration || 0) - (remain || 0));
        if (elapsedInStep > 0) pushSplitForIndex(idx, elapsedInStep);
      }
      idx += 1; if (idx >= flatSteps.length) { finish(); return; }
    } else if (dir === -1) { idx = Math.max(0, idx - 1); }
    const step = flatSteps[idx]; remain = step.duration; phasePill.textContent = step.label;
    if (rideHUD) { hudRPM.textContent = step.rpm || '—'; hudR.textContent = step.R || '—'; hudTime.textContent = fmt(remain); hudTotal.textContent = fmt(remainingTotal()); }
    cueStep(step); const elapsed = total - (remainingTotal()); drawTimeline(elapsed);
  }
  function addHUDGestures() {
    if (!rideHUD) return;
    let sx=0, sy=0, st=0, moved=false;
    const TAP_MS = 300, SWIPE_PX = 60;
    function onStart(e) { const t = (e.touches && e.touches[0]) || e; sx = t.clientX; sy = t.clientY; st = Date.now(); moved = false; }
    function onMove(e) { const t = (e.touches && e.touches[0]) || e; if (!t) return; if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) moved = true; }
    function onEnd(e) {
      const t = (e.changedTouches && e.changedTouches[0]) || e; const dx = t.clientX - sx, dy = t.clientY - sy, dt = Date.now() - st;
      const absx = Math.abs(dx), absy = Math.abs(dy);
      if (absx > SWIPE_PX && absx > absy) { if (dx < 0) { skipStep(1); } else { skipStep(-1); } }
      else if (!moved && dt < TAP_MS) { if (timer) { pause(); } else { start(); } }
    }
    rideHUD.addEventListener('touchstart', onStart, {passive:true});
    rideHUD.addEventListener('touchmove', onMove, {passive:true});
    rideHUD.addEventListener('touchend', onEnd);
    rideHUD.addEventListener('mousedown', onStart);
    rideHUD.addEventListener('mousemove', onMove);
    rideHUD.addEventListener('mouseup', onEnd);
    rideHUD.addEventListener('click', (e)=>{ if (!moved) { if (timer) pause(); else start(); }});
  }

  // Buttons
  startRide.addEventListener('click', start);
  pauseRide.addEventListener('click', pause);
  resetRide.addEventListener('click', reset);
  logSplitBtn.addEventListener('click', () => pushCurrentSplit());
  exportSplitsBtn.addEventListener('click', () => {
    const header = ['date','time','ride','label','duration_s','power_w','cadence_rpm','resistance'];
    const date = new Date().toISOString().slice(0,10);
    const rows = sessionSplits.map(s => [date, new Date(s.ts).toLocaleTimeString(), sessionRideName || (currentRide && currentRide.name) || 'Ride', s.label, s.duration, s.power_w, s.cadence_rpm, s.resistance]);
    const csv = [header, ...rows].map(r => r.join(',')).join('\\n');
    const blob = new Blob([csv], {type: 'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'bike-coach-splits.csv'; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  });

  // ---------- SPOTIFY UI ----------
  function updateSpStatus() { spStatus.textContent = Spotify.ready() ? 'Connected' : 'Disconnected'; spStatus.style.background = Spotify.ready() ? 'linear-gradient(180deg,#198754,#0f6b40)' : 'transparent'; }
  spConnect.addEventListener('click', async () => { try { await Spotify.loginWithPKCE(); } catch(e){ alert('Spotify auth failed.'); } updateSpStatus(); });
  spPlay.addEventListener('click', async ()=>{ if (!Spotify.ready()) { alert('Connect Spotify first.'); return; } await Spotify.ensureDevice(); await Spotify.autoPlay(spInput.value).catch(()=>alert('Play failed.')); });
  spPause.addEventListener('click', async()=>{ try { await Spotify.pause(); } catch(e){} });

  // First render
  populate(); updateSpStatus(); addHUDGestures();
  window.addEventListener('resize', ()=>drawTimeline(total - (remainingTotal())));
})();