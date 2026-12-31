/* HOOD JUNKIES PINBALL — vanilla JS / canvas. In the trap, we trust. 💊💉
   Fan game built from hoodjunkies.world lore. Logical playfield 600 x 1100, HUD 170 on top. */
(() => {
'use strict';

// ---------------------------------------------------------------- constants
const LW = 600, HUD = 170, TH = 1100, LH = HUD + TH;
const GRAV = 1650, BALL_R = 11, MAX_SPEED = 3000;
const TICK = 1 / 120, SUBSTEPS = 10;
const LIME = '#b9f26a', LIME_DIM = '#6fae3c', INK = '#04120f', SOOT = '#071a16', GRIME = '#0f2620',
      PAPER = '#d9d2b6', RUST = '#7a3b1d', DANGER = '#ff4d3d', PINK = '#ff8a3d', CYAN = '#22e6ff',
      PURPLE = '#a74dff', GOLD = '#ffc531', DIAMOND = '#9ff4ff';
const FONT = '"Krocco Round", "Arial Black", Impact, sans-serif';
const BODY = '"Space Grotesk", "Arial", sans-serif';
const UI_FONT = '"Arial Narrow","Helvetica Neue",Arial,sans-serif';
function uiFont(sz, w = 800) { return `${w} ${sz}px ${UI_FONT}`; }

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function fitFont(c, text, size, maxW, family = FONT) { c.font = `${size}px ${family}`; const w = c.measureText(text).width; if (w > maxW) c.font = `${Math.floor(size * maxW / w)}px ${family}`; }
const fmt = n => Math.floor(n).toLocaleString('en-US');

// ---------------------------------------------------------------- characters (user-supplied art)
// Display names are game nicknames (descriptive placeholders), not official lore names.
const CHARS = [
  { key: 'char1_pink_cap_beard', nick: 'CLASSIC', color: '#7fe0c0',
    mode: 'FIREFLY FRENZY', desc: 'Bonk the lily bumpers 20x', line: 'Rough day. Still chill.' },
  { key: 'char2_red_hat_flower', nick: 'PARTY', color: LIME,
    mode: 'REED MAZE RUN', desc: 'Hit the ghost shot 4x', line: 'Show up and vanish.' },
  { key: 'char3_pepe_cash_fist', nick: 'KING', color: GOLD,
    mode: 'LOG JAM', desc: 'Collect 15 flies & shots', line: 'Stack the flies, homie.' },
  { key: 'char4_purple_flattop', nick: 'GOLD', color: PURPLE,
    mode: 'MOONLIT CROSSING', desc: 'Hit all 5 shots', line: 'Every angle, all chill.' },
  { key: 'char5_green_hair_cup', nick: 'PINK', color: PINK,
    mode: 'CROC CHOMP FEAST', desc: '2-ball, 6 shots, 2x score', line: 'Keep it chill. Keep it Krocco.' },
];

// ---------------------------------------------------------------- assets
const IMG = {};
const assetList = {
  logo: 'assets/ogbe_krocco.webp', rock: 'assets/face1.webp', wordmark: 'assets/ogbe_krocco.webp',
  playfield: 'assets/playfield.webp', backglass: 'assets/backglass.webp', acid: 'assets/warp.webp', ogbe: 'assets/ogbe_krocco.webp',
};
CHARS.forEach((c, i) => {
  assetList['p' + i] = `assets/cut${i}.webp`;
  assetList['cut' + i] = `assets/cut${i}.webp`;
  assetList['face' + i] = `assets/face${i}.webp`;
});
function loadAssets() {
  const ps = Object.entries(assetList).map(([k, src]) => new Promise(res => {
    const data = window.KP_ASSETS && window.KP_ASSETS[k];
    const im = new Image(); im.onload = () => { IMG[k] = im; res(); };
    im.onerror = () => { if (data && im.src !== src && !im.dataset.fb) { im.dataset.fb = 1; im.src = src; } else { IMG[k] = null; res(); } };
    im.src = data || src;
  }));
  if (window.KP_FONT_URL && window.FontFace) {
    ps.push(new FontFace('Krocco Round', `url(${window.KP_FONT_URL})`).load()
      .then(f => document.fonts.add(f)).catch(() => {}));
  }
  return Promise.all(ps);
}

// ---------------------------------------------------------------- audio (all synthesized)
const Audio = (() => {
  // ============================================================ custom Hood Junkies SFX engine
  // SFX ONLY: no song, no beat, no loop, no drone. Every sound is a one-shot event.
  // Sound buffers are synthesized by js/sounds.js (HJ_SFX) in small idle slices, turned into AudioBuffers on first
  // use, and played through: [dry | acid FX chain] -> bus -> compressor -> brickwall limiter -> master -> speakers.
  // If a buffer isn't ready (or synthesis fails) the old procedural oscillator voice plays instead.
  let ac = null, recDest = null, master = null, bus = null, comp = null, lim = null, noiseBuf = null, analyser = null;
  let muted = false, acidOn = false, acidChain = null;
  const SFXLIB = (typeof window !== 'undefined' && window.KP_SFX) || null;
  const CACHE = {}, BUFS = {}, lastPlay = {}, lastVar = {};
  const stats = { played: 0, fallback: 0, skipped: 0, muted: 0, active: 0, maxActive: 0, byName: {}, acidNodesLive: 0, acidChains: 0, errors: 0, rendered: 0, renderMs: 0 };
  const evlog = [];
  // ---- background synthesis in idle slices: main-table sounds first, then the bonus stage
  const FIRST = ['ui', 'start', 'flipper', 'launch', 'spring', 'bumper', 'sling', 'wall', 'drop', 'punch', 'rock', 'lane', 'thump', 'saucer', 'ramp', 'drain', 'horn', 'mode', 'jackpot', 'levelup', 'save', 'gameover'];
  const rank = a => a[2] === 'main' ? FIRST.indexOf(a[0]) : 100;
  const queue = SFXLIB ? SFXLIB.PLAN.slice().sort((a, b) => rank(a) - rank(b) || a[1] - b[1]) : [];
  let pumpT = null;
  const HEAVY = { a_in: 1, a_out: 1, a_jackpot: 1, a_rock: 1, a_thump: 1, gameover: 1 }; // 30-90ms each: never synthesize these mid-play (frame hitch on phones)
  function pump() {
    pumpT = null; if (!queue.length) return; if (typeof G !== 'undefined' && G.mode === 'play') { pumpT = setTimeout(pump, 600); return; }
    if (queue[0] && HEAVY[queue[0][0]] && typeof G !== 'undefined' && G.mode === 'play' && !(G.acidNext && G.score > G.acidNext * 0.6)) { const j = queue.findIndex(q => !HEAVY[q[0]]); if (j < 0) { pumpT = setTimeout(pump, 600); return; } queue.unshift(queue.splice(j, 1)[0]); }
    const t0 = performance.now();
    do { const [n, v] = queue.shift(); try { (CACHE[n] = CACHE[n] || [])[v] = SFXLIB.render(n, v); stats.rendered++; } catch (e) { stats.errors++; } } while (queue.length && performance.now() - t0 < 4 && !(HEAVY[queue[0][0]] && typeof G !== 'undefined' && G.mode === 'play'));
    stats.renderMs += performance.now() - t0;
    pumpT = setTimeout(pump, 16);
  }
  function startSynth() { if (!pumpT && queue.length) pumpT = setTimeout(pump, 40); }
  // Core sounds (first flip / bumper / sling / launch / menu click...) are rendered right away on the first gesture so the very
  // first hit on a slow phone already plays the real custom sound instead of the fallback beep.
  const CORE = { flipper: 1, bumper: 1, sling: 1, launch: 1, ui: 1, start: 1, rock: 1, wall: 1 };
  let coreDone = false;
  function renderCore() {
    if (coreDone || !SFXLIB) return; coreDone = true;
    for (let i = queue.length - 1; i >= 0; i--) { const [n, v] = queue[i]; if (!CORE[n]) continue; queue.splice(i, 1); try { (CACHE[n] = CACHE[n] || [])[v] = SFXLIB.render(n, v); stats.rendered++; } catch (e) { stats.errors++; } }
  }

  // ---- iPhone / iPad sound unlock -----------------------------------------------------------------------------------------------------
  // iOS plays Web Audio in the "ambient" audio session, which the side Ring/Silent switch mutes (HTML <audio> is not muted). Two fixes, both applied:
  //  (a) ask for the "playback" session: navigator.audioSession.type = 'playback' (Safari 16.4+ / iOS 16.4+);
  //  (b) on iOS, start a tiny silent <audio> clip (plays inline, not muted) inside the tap, which moves the page onto the media channel on older iOS.
  // The silent clip is one-shot (0.1 s, not a loop, not music) and is only restarted after returning from the background / an interruption.
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const SILENT_WAV = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
  let silEl = null, silPlays = 0, unlocked = false, gestures = 0, resumes = 0;
  function iosPlayback(force) {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
    if (!IOS) return;
    try {
      if (!silEl) {
        const a = document.createElement('audio'); a.id = 'hj-ios-silent'; a.src = SILENT_WAV; a.preload = 'auto';
        a.setAttribute('playsinline', ''); a.setAttribute('webkit-playsinline', ''); a.playsInline = true; a.muted = false; a.volume = 1;
        a.setAttribute('aria-hidden', 'true'); a.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none';
        (document.body || document.documentElement).appendChild(a); silEl = a;
      }
      // first tap: always play it (inside the gesture). Later taps: only if the session may have been lost (force) — never overlap a playing clip.
      if (silEl.paused && (force || silPlays === 0)) { silPlays++; const pr = silEl.play(); if (pr && pr.catch) pr.catch(() => { silPlays--; }); }
    } catch (e) {}
  }
  function silentTick() { // iOS unlock: a 1-sample silent buffer started synchronously inside the gesture
    try { const sb = ac.createBuffer(1, 1, ac.sampleRate || 22050), s = ac.createBufferSource(); s.buffer = sb; s.connect(ac.destination); s.start(0); } catch (e) {}
  }
  function wake() { // resume from 'suspended' or iOS 'interrupted'
    if (!ac || ac.state === 'running' || ac.state === 'closed') return;
    resumes++;
    try { const p = ac.resume(); if (p && p.then) p.then(() => {}, () => {}); } catch (e) {}
    if (ac.state === 'interrupted') { const c = ac; setTimeout(() => { if (ac === c && c.state === 'interrupted') { try { const q = c.suspend(); (q && q.then ? q : Promise.resolve()).then(() => c.resume()).catch(() => {}); } catch (e) {} } }, 250); }
  }
  // Called synchronously from every gesture (touchstart, touchend, pointerup, click, keydown, and the canvas touch handlers).

  // ---- Krocco swamp music: a looping chill swamp groove synthesized once into an AudioBuffer (no files),
  // played through the same master gain so the SOUND toggle and iOS unlock cover it too.
  const MUSIC = { src: null, gain: null, buf: null, building: false, warp: false, filter: null };
  function buildMusic() {
    const sr = ac.sampleRate, bpm = 86, beat = 60 / bpm, bars = 8, len = Math.round(bars * 4 * beat * sr);
    const L = new Float32Array(len), Rr = new Float32Array(len);
    let seed = 12345; const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
    const put = (t0, dur, fn, pan) => {
      const o = Math.round(t0 * sr), n = Math.round(dur * sr), gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
      for (let i = 0; i < n; i++) { const v = fn(i / sr, i / n); const j = (o + i) % len; L[j] += v * gl; Rr[j] += v * gr; } // wrap tails for a seamless loop
    };
    // progression: Dm9, Bbmaj7, Gm9, A7sus (2 bars each) — laid-back swamp
    const chords = [[50, 53, 57, 60, 64], [46, 50, 53, 57, 60], [43, 46, 50, 53, 57], [45, 50, 52, 55, 59]];
    const roots = [38, 34, 31, 33];
    for (let bar = 0; bar < bars; bar++) {
      const ch = chords[Math.floor(bar / 2) % 4], t0 = bar * 4 * beat;
      // warm pad
      for (const m of ch) { const f = mtof(m + 12); put(t0, 4 * beat + 0.4, (t, k) => { const e = Math.min(1, t / 0.6) * Math.min(1, (1 - k) * 6); const w = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.25 * t); return (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2.003 * t) + 0.12 * Math.sin(2 * Math.PI * f * 3 * t)) * 0.035 * e * (0.8 + 0.2 * w); }, (m % 2 ? 0.35 : -0.35)); }
      // bass: root on 1, fifth on the "and" of 2, octave bounce
      const rf = mtof(roots[Math.floor(bar / 2) % 4]);
      [[0, 1], [1.5, 0.5], [2, 1], [2.75, 0.5], [3.5, 0.5]].forEach(([b, d], idx) => {
        const f = idx === 4 ? rf * 1.5 : rf;
        put(t0 + b * beat, d * beat * 0.95, (t, k) => { const e = Math.min(1, t / 0.01) * Math.exp(-3.2 * t); return Math.tanh(1.6 * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t))) * 0.16 * e; }, 0);
      });
      // drums: soft kick, rim on 2 & 4, shaker eighths
      [0, 2.5].forEach(b => put(t0 + b * beat, 0.35, (t) => Math.sin(2 * Math.PI * (48 + 70 * Math.exp(-28 * t)) * t) * 0.32 * Math.exp(-9 * t), 0));
      [1, 3].forEach(b => put(t0 + b * beat, 0.12, (t) => ((R() * 2 - 1) * 0.5 + Math.sin(2 * Math.PI * 1750 * t) * 0.5) * 0.12 * Math.exp(-45 * t), 0.15));
      for (let e8 = 0; e8 < 8; e8++) put(t0 + e8 * beat / 2 + (e8 % 2 ? 0.02 : 0), 0.07, (t) => (R() * 2 - 1) * 0.05 * Math.exp(-60 * t) * (e8 % 2 ? 1 : 0.6), e8 % 2 ? -0.4 : 0.4);
      // marimba-ish melody, pentatonic, sparse
      const scale = [62, 65, 67, 69, 72, 74, 77];
      for (let s16 = 0; s16 < 8; s16++) {
        if (R() < 0.42) continue;
        const m = scale[Math.floor(R() * scale.length)] + (bar >= 4 && R() < 0.3 ? 12 : 0), f = mtof(m);
        put(t0 + s16 * beat / 2, 0.5, (t) => (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * f * 4 * t) * Math.exp(-30 * t)) * 0.07 * Math.exp(-6 * t) * Math.min(1, t / 0.004), s16 % 2 ? 0.3 : -0.3);
      }
      // distant croc croak once per two bars
      if (bar % 2 === 1) { const f = 78 + R() * 12; put(t0 + 3.1 * beat, 0.42, (t, k) => { const trem = 0.5 + 0.5 * Math.sin(2 * Math.PI * 26 * t); const ph = (t * f * (1 - 0.2 * k)) % 1; return (ph < 0.3 ? 1 : -0.5) * trem * 0.05 * Math.sin(Math.PI * k); }, -0.5); }
    }
    // night-swamp ambience: soft filtered rain/insects
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < len; i++) { const n = R() * 2 - 1; lp1 += 0.08 * (n - lp1); lp2 += 0.02 * (lp1 - lp2); const chirp = Math.sin(2 * Math.PI * 4200 * i / sr) * (Math.sin(2 * Math.PI * 7.3 * i / sr) > 0.93 ? 0.012 : 0); L[i] += lp1 * 0.05 + chirp; Rr[i] += lp2 * 0.25 + chirp * 0.6; }
    let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(Rr[i]));
    const g = pk > 0 ? 0.8 / pk : 1;
    const buf = ac.createBuffer(2, len, sr); const a = buf.getChannelData(0), b = buf.getChannelData(1);
    for (let i = 0; i < len; i++) { a[i] = L[i] * g; b[i] = Rr[i] * g; }
    return buf;
  }
  function musicStart() {
    if (!ac || !master || MUSIC.src || MUSIC.building) return;
    MUSIC.building = true;
    setTimeout(() => {
      try {
        if (!MUSIC.buf) MUSIC.buf = buildMusic();
        if (MUSIC.src) return;
        const src = ac.createBufferSource(); src.buffer = MUSIC.buf; src.loop = true;
        const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = MUSIC.warp ? 9000 : 5200; f.Q.value = 0.7;
        const g = ac.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(MUSIC.warp ? 0.42 : 0.32, ac.currentTime, 1.2);
        src.connect(f); f.connect(g); g.connect(master); src.start();
        MUSIC.src = src; MUSIC.gain = g; MUSIC.filter = f;
      } catch (e) { stats.errors++; }
      MUSIC.building = false;
    }, 300);
  }
  function musicWarp(on) {
    MUSIC.warp = !!on;
    if (!MUSIC.src || !ac) return;
    try { MUSIC.src.playbackRate.setTargetAtTime(on ? 1.0595 : 1, ac.currentTime, 0.4); MUSIC.filter.frequency.setTargetAtTime(on ? 11000 : 5200, ac.currentTime, 0.5); MUSIC.gain.gain.setTargetAtTime(on ? 0.42 : 0.32, ac.currentTime, 0.5); } catch (e) {}
  }
  function gesture(fromGesture) {
    gestures += fromGesture ? 1 : 0;
    if (fromGesture) iosPlayback(false);
    if (ac && ac.state === 'closed') { ac = null; master = null; }
    if (!ac) { if (fromGesture) init(); return; }
    wake();
    if (fromGesture && !unlocked) { unlocked = true; silentTick(); }
    if (fromGesture) musicStart();
  }
  function init() {
    iosPlayback(false); renderCore();
    if (ac) { wake(); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      bus = ac.createGain(); bus.gain.value = 1;
      comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.15;
      lim = ac.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
      // last-resort soft clipper: linear to 0.7, then a smooth knee that can never exceed 0.95
      const clip = ac.createWaveShaper(), cv = new Float32Array(2049); for (let i = 0; i < cv.length; i++) { const x = i / 1024 - 1, a = Math.abs(x); cv[i] = (a <= 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)) * (x < 0 ? -1 : 1); } clip.curve = cv;
      const warm = ac.createBiquadFilter(); warm.type = 'highshelf'; warm.frequency.value = 6000; warm.gain.value = -3.8;
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.74;
      bus.connect(comp); comp.connect(lim); lim.connect(clip); clip.connect(warm); warm.connect(master); master.connect(ac.destination);
      analyser = ac.createAnalyser(); analyser.fftSize = 2048; master.connect(analyser); try { if (ac.createMediaStreamDestination) { recDest = ac.createMediaStreamDestination(); master.connect(recDest); } } catch (e) { recDest = null; }
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // iOS/Safari unlock: resume + a silent one-sample buffer inside the gesture
      try { ac.resume(); } catch (e) {}
      silentTick(); unlocked = true;
      try { ac.addEventListener('statechange', () => { if (ac && ac.state !== 'running' && ac.state !== 'closed' && !document.hidden) setTimeout(() => { if (ac && ac.state !== 'running' && !document.hidden) wake(); }, 300); }); } catch (e) {}
    } catch (e) { ac = null; }
    startSynth();
  }
  const ok = () => ac && ac.state !== 'closed';
  // ---- play a synthesized one-shot. opts: v (variant), gain, rate, jit (pitch jitter), gap (rate limit s), prio (2 = never dropped)
  function getBuf(name, v) {
    const key = name + '#' + v; let b = BUFS[key]; if (b) return b;
    const arr = CACHE[name] && CACHE[name][v]; if (!arr) return null;
    b = ac.createBuffer(arr.length, arr[0].length, SFXLIB.SR); for (let c = 0; c < arr.length; c++) { if (b.copyToChannel) b.copyToChannel(arr[c], c); else b.getChannelData(c).set(arr[c]); }
    CACHE[name][v] = 0; // the AudioBuffer owns the samples now (halves memory)
    return (BUFS[key] = b);
  }
  function play(name, o) {
    o = o || {};
    if (!ok() || !SFXLIB) return false;
    const now = ac.currentTime, key = o.key || name; if (o.gap && now - (lastPlay[key] || -9) < o.gap) { stats.skipped++; return true; }
    if (stats.active >= (o.prio >= 2 ? 40 : 26)) { stats.skipped++; return true; }
    const nv = SFXLIB.DEFS[name].n; let v = o.v;
    if (v == null) { do { v = Math.floor(Math.random() * nv); } while (nv > 1 && v === lastVar[name]); }
    lastVar[name] = v;
    const buf = getBuf(name, v % nv); if (!buf) return false;
    lastPlay[key] = now; stats.played++; stats.byName[name] = (stats.byName[name] || 0) + 1; evlog.push(name); if (evlog.length > 400) evlog.shift();
    if (muted) { stats.muted++; return true; }
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf; src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - 0.5) * (o.jit == null ? 0.07 : o.jit));
    g.gain.value = (o.gain == null ? 1 : o.gain) * (1 + (Math.random() - 0.5) * 0.16);
    src.connect(g); g.connect(o.dry ? bus : (acidOn && acidChain ? acidChain.input : bus));
    stats.active++; stats.maxActive = Math.max(stats.maxActive, stats.active);
    src.onended = () => { stats.active--; try { src.disconnect(); g.disconnect(); } catch (e) {} };
    try { src.start(); } catch (e) { stats.active--; stats.errors++; }
    return true;
  }
  // ---- bonus-stage FX chain: slow flanger + wobbling echo. Created on entry, torn down (and every node disconnected) after exit.
  function makeAcidChain() {
    const nodes = [], oscs = []; const N = n => { nodes.push(n); stats.acidNodesLive++; return n; };
    const input = N(ac.createGain());
    input.connect(bus);                                              // dry
    const fl = N(ac.createDelay(0.03)); fl.delayTime.value = 0.004; // flanger
    const fo = N(ac.createOscillator()), fg = N(ac.createGain()); fo.frequency.value = 0.23; fg.gain.value = 0.0028; fo.connect(fg); fg.connect(fl.delayTime); oscs.push(fo);
    const fw = N(ac.createGain()); fw.gain.value = 0.3; input.connect(fl); fl.connect(fw); fw.connect(bus);
    const ec = N(ac.createDelay(1.2)); ec.delayTime.value = 0.34;   // tape-wobble echo
    const eo = N(ac.createOscillator()), eg = N(ac.createGain()); eo.frequency.value = 0.55; eg.gain.value = 0.006; eo.connect(eg); eg.connect(ec.delayTime); oscs.push(eo);
    const lp = N(ac.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 2200; const fb = N(ac.createGain()); fb.gain.value = 0.34; const ew = N(ac.createGain()); ew.gain.value = 0.28;
    input.connect(ec); ec.connect(lp); lp.connect(fb); fb.connect(ec); lp.connect(ew); ew.connect(bus);
    oscs.forEach(o => o.start());
    stats.acidChains++;
    return { input, fw, ew, fb, oscs, nodes, dead: false };
  }
  function killAcidChain(ch) { // fade the wet tails, then stop LFOs and disconnect everything
    if (!ch || ch.dead) return; const t = ac.currentTime;
    try { ch.fw.gain.setTargetAtTime(0, t, 0.4); ch.ew.gain.setTargetAtTime(0, t, 0.5); ch.fb.gain.setTargetAtTime(0, t, 0.25); } catch (e) {}
    setTimeout(() => { ch.dead = true; ch.oscs.forEach(o => { try { o.stop(); } catch (e) {} }); ch.nodes.forEach(n => { try { n.disconnect(); } catch (e) {} stats.acidNodesLive--; }); }, 4600);
  }
  // ---- procedural fallback voices (only used if a synthesized buffer isn't ready or the engine failed)
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function fbKick(t, vol, f0, f1, dec) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.12); env(g, t, 0.003, vol, dec); o.connect(g); g.connect(bus); o.start(t); o.stop(t + dec + 0.05); }
  function fbNoise(t, dur, vol, hp, bp) { const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = bp ? 'bandpass' : 'highpass'; f.frequency.value = bp || hp; const g = ac.createGain(); env(g, t, 0.001, vol, dur); s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); }
  function fbTone(t, type, f, dur, vol, f2) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); env(g, t, 0.005, vol, dur); o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05); }
  const FB = {
    flipper() { const t = ac.currentTime; fbNoise(t, 0.05, 0.25, 2500); fbTone(t, 'square', 120, 0.04, 0.08, 60); },
    bumper() { const t = ac.currentTime; fbKick(t, 0.6, 220, 60, 0.18); fbTone(t, 'square', 600, 0.07, 0.07, 300); },
    sling() { const t = ac.currentTime; fbNoise(t, 0.06, 0.3, 0, 1800); fbKick(t, 0.4, 180, 70, 0.1); },
    wall() { const t = ac.currentTime; fbNoise(t, 0.03, 0.08, 0, 900); },
    target() { const t = ac.currentTime; fbTone(t, 'square', 880, 0.08, 0.1, 440); fbNoise(t, 0.05, 0.2, 4000); },
    rock() { const t = ac.currentTime; fbTone(t, 'triangle', 1318, 0.08, 0.16); fbTone(t + 0.06, 'triangle', 1975, 0.16, 0.14); },
    lane() { const t = ac.currentTime; fbTone(t, 'sine', 660, 0.12, 0.15, 990); },
    ramp() { const t = ac.currentTime; fbTone(t, 'sawtooth', 200, 0.9, 0.06, 1200); fbNoise(t, 0.9, 0.05, 3000); },
    thump() { const t = ac.currentTime; fbKick(t, 0.8, 120, 38, 0.5); },
    big() { const t = ac.currentTime; fbKick(t, 0.9, 160, 40, 0.6); [0, .08, .16, .24].forEach((d, i) => fbTone(t + d, 'square', [784, 988, 1175, 1568][i], 0.12, 0.08)); },
    tick() { fbTone(ac.currentTime, 'square', 1500, 0.02, 0.05); },
    drain() { const t = ac.currentTime; fbKick(t, 0.9, 82, 30, 1.0); fbTone(t, 'sawtooth', 300, 0.8, 0.06, 80); },
  };
  const FBMAP = { flipper: 'flipper', bumper: 'bumper', sling: 'sling', wall: 'wall', drop: 'target', punch: 'target', rock: 'rock', lane: 'lane', ramp: 'ramp', saucer: 'thump', thump: 'thump', launch: 'thump', spring: 'tick', drain: 'drain', horn: 'big', jackpot: 'big', levelup: 'big', ui: 'tick', start: 'big', gameover: 'drain', save: 'thump', mode: 'big' };
  function ev(name, o) {
    try {
      if (!ok()) return;
      if (play(name, o)) return;
      // fallback voice
      const g = name.replace(/^a_/, ''); const f = FB[FBMAP[g] || 'thump']; if (f && !muted && !(o && o.gap && ac.currentTime - (lastPlay['fb_' + g] || -9) < o.gap)) { lastPlay['fb_' + g] = ac.currentTime; stats.fallback++; f(); }
    } catch (e) { stats.errors++; }
  }
  const rv = n => Math.floor(Math.random() * n);
  const S = {
    flipper(i) { ev(acidOn ? 'a_flip' : 'flipper', { v: (i ? 1 : 0) + 2 * rv(acidOn ? 2 : 3), key: 'flip' + (i ? 1 : 0), gap: 0.03, prio: 2, jit: 0.05 }); },
    bumper(i) { ev(acidOn ? 'a_bumper' : 'bumper', { v: (i == null ? rv(3) : i % 3) + 3 * rv(2), gap: 0.045, jit: 0.04 }); },
    sling() { ev(acidOn ? 'a_sling' : 'sling', { gap: 0.09, prio: 1 }); },
    wall(v) { ev(acidOn ? 'a_wall' : 'wall', { gain: clamp(v / 2500, 0.25, 1), gap: 0.07 }); },
    target(kind) { if (acidOn) ev('a_zap', { gap: 0.05, prio: 1 }); else ev(kind === 'punch' ? 'punch' : 'drop', { gap: 0.05, prio: 1 }); },
    rock() { ev(acidOn ? 'a_rock' : 'rock', { gap: 0.04, prio: 1 }); },
    lane(i) { ev('lane', { v: (i || 0) % 4, gap: 0.06, prio: 1, jit: 0.04 }); },
    ramp() { ev('ramp', { prio: 1, gap: 0.2 }); },
    saucer() { ev(acidOn ? 'a_saucer' : 'saucer', { prio: 1, gap: 0.15 }); },
    thump() { ev(acidOn ? 'a_thump' : 'thump', { prio: 1, gap: 0.1 }); },
    launch(p) { ev('launch', { gain: 0.6 + 0.4 * clamp(p, 0, 1), rate: 0.92 + 0.16 * clamp(p, 0, 1), prio: 2, jit: 0.03 }); },
    spring(p) { if (Math.abs(p - (S._sp || 0)) < 0.07) return; S._sp = p; ev('spring', { v: Math.min(3, Math.floor(p * 4)), rate: 0.85 + 0.5 * p, gain: 0.5 + 0.4 * p, gap: 0.05, jit: 0.02 }); },
    drain() { ev('drain', { prio: 2, jit: 0.02, gap: 0.4 }); },
    horn() { ev(acidOn ? 'a_jackpot' : 'horn', { prio: 2, jit: 0.02, gap: 0.25 }); },
    mode() { ev('mode', { prio: 2, jit: 0.02, gap: 0.25 }); },
    jackpot() { ev(acidOn ? 'a_jackpot' : 'jackpot', { prio: 2, jit: 0.02, gap: 0.25 }); },
    levelup() { ev('levelup', { prio: 2, jit: 0.02, gap: 0.25 }); },
    save() { ev('save', { prio: 2, jit: 0.02, gap: 0.25 }); },
    tick() { ev('ui', { v: rv(2), gap: 0.03, prio: 2, jit: 0.03 }); },
    start() { ev('start', { prio: 2, jit: 0.01 }); },
    gameover() { ev('gameover', { prio: 2, jit: 0.01 }); },
    laced() { ev('a_in', { prio: 2, jit: 0.01, dry: true }); },
    comedown() { ev('a_out', { prio: 2, jit: 0.01, dry: true }); },
    acidTick(n) { ev('a_tick', { v: clamp(5 - n, 0, 5), prio: 2, jit: 0.01, gain: n <= 3 ? 1 : 0.8 }); },
    // v3 one-shots
    spin(k) { ev('spin', { v: (k || 0) % 4, gain: 0.7, gap: 0.035, prio: 1, jit: 0.05 }); },
    pull(p) { ev('pull', { v: Math.min(3, Math.floor(clamp(p, 0, 0.999) * 4)), gain: 0.6, gap: 0.08, jit: 0.03 }); },
    kickback() { ev('kickback', { prio: 2, jit: 0.02, gap: 0.2 }); },
    siren() { ev('siren', { prio: 1, jit: 0.02, gap: 0.5 }); },
    raidcash() { ev('raidcash', { prio: 2, jit: 0.02, gap: 0.25 }); },
    raidfail() { ev('raidfail', { prio: 1, jit: 0.02, gap: 0.25 }); },
    dmd(v) { ev('dmd', { v: (v || 0) % 3, gain: 0.6, gap: 0.12, prio: 1, jit: 0.02 }); },
    badge() { ev('badge', { prio: 2, jit: 0.01, gap: 0.3 }); },
    savetick(v) { ev('savetick', { v: clamp(v | 0, 0, 2), prio: 2, jit: 0.01, gap: 0.15 }); },
    skillshot(sup) { ev('skillshot', { v: sup ? 1 : 0, prio: 2, jit: 0.01, gap: 0.3 }); },
    odcharge() { ev('odcharge', { prio: 2, jit: 0.01, gap: 0.4 }); },
    overdrive() { ev('overdrive', { prio: 2, jit: 0.01, gap: 0.3 }); },
    odend() { ev('odend', { prio: 2, jit: 0.01, gap: 0.3 }); },
    miniflip() { ev('miniflip', { v: 0, prio: 2, jit: 0.04, gap: 0.05 }); },
    lighter() { ev('lighter', { prio: 1, jit: 0.03, gap: 0.08 }); },
    bong() { ev('bong', { prio: 1, jit: 0.03, gap: 0.18 }); },
    spray() { ev('spray', { prio: 1, jit: 0.04, gap: 0.12 }); },
    acidRain(v) { ev('a_rain', { v: (v || 0) % 4, prio: 1, jit: 0.04, gap: 0.04 }); },
    crossshot() { ev('crossshot', { prio: 2, jit: 0.02, gap: 0.2 }); },
  };
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  return {
    init, S, FB,
    acid(on) {
      if (on) { if (!ok()) { acidOn = true; musicWarp(true); return; } if (!acidChain || acidChain.dead) { try { acidChain = makeAcidChain(); } catch (e) { acidChain = null; stats.errors++; } } acidOn = true; }
      else { acidOn = false; if (acidChain) { killAcidChain(acidChain); acidChain = null; } }
      musicWarp(on);
    },
    get acidOn() { return acidOn; },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.9; return muted; },
    get muted() { return muted; },
    // test/debug hooks
    stats() { return { ...stats, queue: queue.length, state: ac ? ac.state : 'none', sampleRate: ac ? ac.sampleRate : 0, acidChain: !!acidChain, library: !!SFXLIB, music: !!MUSIC.src, ios: IOS, gestures, resumes, session: (typeof navigator !== 'undefined' && navigator.audioSession) ? navigator.audioSession.type : 'n/a', silentEl: silEl ? { plays: silPlays, paused: silEl.paused, muted: silEl.muted, volume: silEl.volume, inline: silEl.hasAttribute('playsinline') } : null, coreDone, masterGain: master ? master.gain.value : null }; },
    gesture, back() { if (document.hidden) return; try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {} if (IOS && silEl) iosPlayback(true); if (ac) wake(); },
    events: evlog,
    playTest(name, v) { return play(name, { v, prio: 2, jit: 0 }); },
    names() { return SFXLIB ? Object.keys(SFXLIB.DEFS) : []; },
    variants(n) { return SFXLIB.DEFS[n].n; },
    peak() { if (!analyser) return 0; const a = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(a); let p = 0; for (let i = 0; i < a.length; i++) p = Math.max(p, Math.abs(a[i])); return p; },
    ready() { return !queue.length; },
    renderAllNow() { while (queue.length) { const [n, v] = queue.shift(); try { (CACHE[n] = CACHE[n] || [])[v] = SFXLIB.render(n, v); stats.rendered++; } catch (e) { stats.errors++; } } },
    startSynth,
    musicLevel(v) { if (MUSIC.gain && ac) { try { MUSIC.gain.gain.setTargetAtTime(v, ac.currentTime, 0.4); } catch (e) {} } },
    ctx: () => ac, bus: () => bus, master: () => master, recDest: () => recDest,
  };

})();

// ---------------------------------------------------------------- table geometry
const T = { segs: [], circs: [], flippers: [], drops: [], punches: [], bumpers: [], slings: [], arc: [] };
const SHOTS = ['lorbit', 'lramp', 'saucer', 'rramp', 'rorbit'];
const SHOT_NAME = { lorbit: 'LEFT CORNER', lramp: 'LILY LOOP', saucer: 'THE WARP HOLE', rramp: 'MANGROVE RUN', rorbit: 'RIGHT CORNER' };
const SHOT_POS = { lorbit: [47, 600], lramp: [143, 585], saucer: [280, 610], rramp: [417, 585], rorbit: [513, 600] };
const SAUCER = { x: 280, y: 560, r: 17 };
const LANES = [182, 247, 312, 377];     // H O O D top lane centres
const LANE_LETTERS = ['K', 'R', 'O', 'C'];
const ROCK_SPOTS = [[160, 640], [400, 640], [280, 700], [215, 440], [345, 440], [280, 190], [110, 420], [450, 420],
  [210, 760], [350, 760], [280, 430], [130, 300], [430, 300], [240, 620], [320, 620]];
const SAFE_SPOT = { x: 280, y: 660 };
// ramp paths (visual wireforms; ball is carried along them)
const RAMP_L = [[143, 505], [146, 430], [158, 330], [160, 262], [146, 222], [118, 210], [96, 232], [88, 300], [86, 420], [86, 560], [84, 680], [80, 790]];
const RAMP_R = RAMP_L.map(([x, y]) => [560 - x, y]);

function buildTable() {
  const seg = (ax, ay, bx, by, o = {}) => {
    const s = Object.assign({ type: 'seg', ax, ay, bx, by, r: 3, e: 0.45, f: 0.06, kind: 'wall', draw: 'rail', on: true, cool: 0 }, o);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); s.len = L; s.tx = dx / L; s.ty = dy / L;
    if (o.blockSide) { // one-way: normal points to the side that is blocked
      let nx = -s.ty, ny = s.tx; const [px, py] = o.blockSide;
      if ((px - ax) * nx + (py - ay) * ny < 0) { nx = -nx; ny = -ny; }
      s.nx = nx; s.ny = ny; s.oneWay = true;
    }
    T.segs.push(s); return s;
  };
  const poly = (pts, o) => { const out = []; for (let i = 0; i < pts.length - 1; i++) out.push(seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], o)); return out; };
  const circ = (x, y, r, o = {}) => { const c = Object.assign({ type: 'circ', x, y, r, e: 0.5, kind: 'post', on: true, cool: 0, flash: 0 }, o); T.circs.push(c); return c; };

  // outer shell: left wall, top arc, right wall (shooter lane outer)
  const arc = [];
  for (let i = 0; i <= 56; i++) { const a = Math.PI + (i / 56) * Math.PI; arc.push([300 + 280 * Math.cos(a), 300 + 280 * Math.sin(a)]); }
  T.arc = arc;
  poly([[20, 1120], [20, 300]], { r: 4, e: 0.4 });
  poly(arc, { r: 4, e: 0.4, draw: 'arc' });
  poly([[580, 300], [580, 1120]], { r: 4, e: 0.35 });
  // shooter lane inner wall + plunger floor + one-way gate
  seg(540, 1120, 540, 336, { r: 4, e: 0.3 });
  T.plunger = seg(542, 1052, 578, 1052, { r: 4, e: 0.05, f: 0.5, kind: 'plunger', draw: 'none' });
  T.gate = seg(541, 334, 579, 290, { r: 3, e: 0.35, blockSide: [520, 290], draw: 'gate' });
  // orbit corridors
  seg(76, 560, 76, 282, { r: 5, draw: 'guide' });
  seg(484, 560, 484, 340, { r: 5, draw: 'guide' });
  // orbit exit one-way deflectors (block balls coming DOWN the corridor, let shots go UP)
  seg(22, 566, 70, 616, { r: 4, e: 0.3, blockSide: [30, 540], draw: 'gate' });
  seg(538, 566, 490, 616, { r: 4, e: 0.3, blockSide: [530, 540], draw: 'gate' });
  // top lane dividers
  [150, 215, 280, 345, 410].forEach(x => seg(x, 96, x, 140, { r: 4, draw: 'post' }));
  // ramp entrances (with peaked roofs so nothing can rest on top)
  [[118, 168], [392, 442]].forEach(([a, b], i) => {
    const m = (a + b) / 2;
    seg(a, 548, a, 492, { r: 5, draw: 'guide' }); seg(b, 548, b, 492, { r: 5, draw: 'guide' });
    seg(a, 492, m, 466, { r: 5, draw: 'guide' }); seg(m, 466, b, 492, { r: 5, draw: 'guide' });
  });
  // inlane / outlane guides
  poly([[60, 782], [60, 905], [188, 978]], { r: 4, draw: 'guide' });
  poly([[500, 782], [500, 905], [372, 978]], { r: 4, draw: 'guide' });
  // slingshots: vertical back, bottom, kicking face
  const slingL = [[100, 792], [100, 876], [164, 922]], slingR = [[460, 792], [460, 876], [396, 922]];
  [slingL, slingR].forEach((p, i) => {
    seg(p[0][0], p[0][1], p[1][0], p[1][1], { r: 5, draw: 'sling' });
    seg(p[1][0], p[1][1], p[2][0], p[2][1], { r: 5, draw: 'sling' });
    const k = seg(p[2][0], p[2][1], p[0][0], p[0][1], { r: 5, e: 0.6, kind: 'sling', draw: 'slingface', side: i });
    k.flash = 0; T.slings.push(k);
  });
  // drop targets J R O K on left wall, punch (clock-in) standups on right wall
  for (let i = 0; i < 4; i++) T.drops.push(seg(35, 632 + i * 32, 35, 656 + i * 32, { r: 6, e: 0.3, kind: 'drop', draw: 'drop', idx: i }));
  for (let i = 0; i < 3; i++) T.punches.push(seg(525, 622 + i * 42, 525, 650 + i * 42, { r: 6, e: 0.35, kind: 'punch', draw: 'punch', idx: i, lit: false }));
  // pop bumpers = the stoves
  [[205, 238], [355, 238], [280, 322]].forEach(([x, y], i) => T.bumpers.push(circ(x, y, 27, { kind: 'bumper', e: 0.9, idx: i })));
  // flippers
  const mk = (side, px, py) => ({ side, px, py, len: 74, r0: 12.5, r1: 6.5,
    rest: side === 0 ? 0.52 : Math.PI - 0.52, up: side === 0 ? -0.46 : Math.PI + 0.46, a: 0, w: 0, held: false });
  T.flippers = [mk(0, 195, 992), mk(1, 365, 992)];
  T.flippers.forEach(f => f.a = f.rest);
}

// ---------------------------------------------------------------- physics
function hitSeg(b, s) {
  const abx = s.bx - s.ax, aby = s.by - s.ay;
  let t = ((b.x - s.ax) * abx + (b.y - s.ay) * aby) / (s.len * s.len); t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = s.ax + abx * t, qy = s.ay + aby * t; let dx = b.x - qx, dy = b.y - qy;
  const R = b.r + s.r, d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return;
  if (s.oneWay && ((b.x - s.ax) * s.nx + (b.y - s.ay) * s.ny) < 0) return;
  let d = Math.sqrt(d2), nx, ny;
  if (d < 1e-6) { nx = s.oneWay ? s.nx : -s.ty; ny = s.oneWay ? s.ny : s.tx; d = 0; } else { nx = dx / d; ny = dy / d; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  resolve(b, nx, ny, 0, 0, s.e, s.f, s);
}
function hitCirc(b, c) {
  let dx = b.x - c.x, dy = b.y - c.y; const R = b.r + c.r, d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return;
  let d = Math.sqrt(d2), nx, ny; if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx = dx / d; ny = dy / d; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  resolve(b, nx, ny, 0, 0, c.e, 0.05, c);
}
let FLIP_PASS = 0; // collision iteration inside the substep (feel tweaks run once per substep)
function it_first(b) { return FLIP_PASS === 0; }
function hitFlipper(b, f) {
  const ca = Math.cos(f.a), sa = Math.sin(f.a), tx = f.px + ca * f.len, ty = f.py + sa * f.len;
  const abx = tx - f.px, aby = ty - f.py;
  let t = ((b.x - f.px) * abx + (b.y - f.py) * aby) / (f.len * f.len); t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = f.px + abx * t, qy = f.py + aby * t; const rr = f.r0 + (f.r1 - f.r0) * t;
  let dx = b.x - qx, dy = b.y - qy; const R = b.r + rr, d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return;
  let d = Math.sqrt(d2), nx, ny; if (d < 1e-6) { nx = -sa; ny = ca; if (ny > 0) { nx = -nx; ny = -ny; } d = 0; } else { nx = dx / d; ny = dy / d; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  // surface velocity of the flipper at contact point
  const rx = qx - f.px, ry = qy - f.py; const svx = -f.w * ry, svy = f.w * rx;
  resolve(b, nx, ny, svx, svy, 0.35, 0.12, f);
  if (it_first(b)) flipperFeel(b, f, t, nx, ny);
  if (f.held || f.w !== 0) b.lastFlip = G.time;
}
function resolve(b, nx, ny, svx, svy, e, fr, obj) {
  const rvx = b.vx - svx, rvy = b.vy - svy; const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return;
  // restitution along the normal, Coulomb friction (proportional to the normal impulse → substep-independent)
  const ee = -vn < 60 ? 0 : e; // kill micro-bounces on resting contact
  const jn = -(1 + ee) * vn;
  let nvx = rvx + jn * nx, nvy = rvy + jn * ny;
  const tx = -ny, ty = nx, vt = nvx * tx + nvy * ty, dvt = Math.min(Math.abs(vt), fr * jn) * Math.sign(vt);
  if (ny < -0.96 && obj && obj.kind !== 'plunger' && obj.type !== undefined) {
    // balanced on top of a post/peak: no static friction + a tiny nudge so nothing can ever perch there
    nvx += dvt * tx; nvy += dvt * ty;
    if (Math.abs(nvx) < 10) nvx += (b.x >= (obj.x !== undefined ? obj.x : (obj.ax + obj.bx) / 2) ? 1 : -1) * 30;
  }
  b.vx = nvx + svx; b.vy = nvy + svy;
  if (obj && obj.kind) onContact(b, obj, -vn, nx, ny);
}
function ballBall(a, c) {
  let dx = c.x - a.x, dy = c.y - a.y; const R = a.r + c.r, d2 = dx * dx + dy * dy;
  if (d2 >= R * R || d2 < 1e-9) return;
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, p = (R - d) / 2;
  a.x -= nx * p; a.y -= ny * p; c.x += nx * p; c.y += ny * p;
  const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny; if (rv >= 0) return;
  const j = -(1 + 0.9) * rv / 2; a.vx -= j * nx; a.vy -= j * ny; c.vx += j * nx; c.vy += j * ny;
}
function stepFlippers(h) {
  for (const f of T.flippers) {
    const target = f.held ? f.up : f.rest, dir = Math.sign(target - f.a);
    const speed = f.held ? 26 : 17;
    if (Math.abs(target - f.a) < 1e-4) { f.w = 0; continue; }
    let na = f.a + dir * speed * h;
    if ((dir > 0 && na > target) || (dir < 0 && na < target)) { na = target; }
    f.w = (na - f.a) / h; f.a = na;
  }
}
function physicsTick() {
  const h = TICK / SUBSTEPS;
  const balls = G.balls, TT = G.acid ? TA : T; // bonus table swaps in its own (real) collision geometry; flippers are shared
  for (let s = 0; s < SUBSTEPS; s++) {
    stepFlippers(h);
    for (const b of balls) {
      if (b.state !== 'play') continue;
      const px = b.x, py = b.y;
      b.vy += GRAV * h;
      b.x += b.vx * h; b.y += b.vy * h;
      for (let it = 0; it < 2; it++) {
        for (const sg of TT.segs) if (sg.on) hitSeg(b, sg);
        for (const c of TT.circs) if (c.on) hitCirc(b, c);
        FLIP_PASS = it;
        for (const f of T.flippers) { if (f.mini && G.acid) continue; hitFlipper(b, f); }
      }
      const sp = Math.hypot(b.vx, b.vy); if (sp > MAX_SPEED) { b.vx *= MAX_SPEED / sp; b.vy *= MAX_SPEED / sp; }
      if (G.acid) acidSensors(b, px, py); else { sensors(b, px, py); v3Sensors(b, px, py); if (typeof v4Sensors === 'function') v4Sensors(b, px, py); }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++)
      if (balls[i].state === 'play' && balls[j].state === 'play') ballBall(balls[i], balls[j]);
  }
}

// ---------------------------------------------------------------- game state
const G = {
  mode: 'loading', // loading | title | play | bonus | initials | scores | paused
  time: 0, balls: [], score: 0, ballNum: 1, ballsPerGame: 3, extra: 0,
  stats: { kicks: 0, teleports: 0, drains: 0, oob: 0, nan: 0, maxStuck: 0, games: 0, ballsPlayed: 0, saved: 0 },
};
const FX = { parts: [], smoke: [], pops: [], callouts: [], chars: [], shake: 0, flash: 0, flashColor: LIME };
let bot = false, botState = { plungeT: 0, plungeHold: 0, flipT: [0, 0] }, headless = false;

function newGameState() {
  Object.assign(G, {
    score: 0, ballNum: 1, extra: 0, balls: [], lastScore: 0,
    jrok: 0, levelJrok: 0, level: 1, pipes: { gold: false, diamond: false }, hoodDone: 0,
    lanes: [false, false, false, false], drops: [false, false, false, false], dropReset: 0,
    lockLit: false, locks: 0, multiball: false, mbKind: '', jackpot: 500000, jackpots: 0, superLit: false,
    punches: [false, false, false], modeLit: false, clockIns: 0, streakAwarded: false,
    litChar: 0, done: [false, false, false, false, false], md: null, wizard: false,
    ballSave: 0, saveFlash: 0, serveQueue: 0, serveT: 0, rocks: [], rockT: 2, storm: 0,
    ballStartScore: 0, ballJrok: 0, skill: { lane: 0, t: 0 }, bonusX: 1, laneSpin: 0,
    combo: { last: '', t: 0, n: 0 }, ghost: { shot: 'lramp', t: 0 },
    acid: null, acidNext: ACID.first, acidVisits: 0, acidFade: 0, acidLast: null,
  });
  T.drops.forEach(d => d.on = true); T.punches.forEach(p => p.lit = false);
}
function mult() { return G.level * (G.pipes.gold ? 1.75 : 1) * (G.pipes.diamond ? 2.5 : 1) * (G.md && G.md.id === 4 ? 2 : 1) * (typeof OD !== 'undefined' && OD.active ? 2 : 1); }
function addScore(base, x, y, label) {
  const v = Math.round(base * mult() / 10) * 10; G.score += v;
  if (x !== undefined) pop(x, y, label ? `${label} +${fmt(v)}` : '+' + fmt(v), v >= 250000 ? LIME : '#fff');
  return v;
}
function addJrok(n, x, y) {
  G.jrok += n; G.levelJrok += n; G.ballJrok += n; G.jackpot += n * 7500;
  if (x !== undefined) pop(x, y - 16, `+${n} FLIES`, LIME);
  const th = [0, 30, 80, 150];
  if (G.level < 4 && G.levelJrok >= th[G.level]) levelUp();
}
const AURA = ['', 'CHILL', 'CCFF00 POWER', 'SWAMP GLOW', 'FULL MOON'];
function levelUp() {
  G.level++;
  Audio.S.levelup(); shake(10); flash(LIME);
  if (G.level === 2) callout('LEVEL 2', 'LILY POWER · 2X', LIME);
  if (G.level === 3) callout('LEVEL 3', 'SWAMP GLOW · 3X', '#ffd31a');
  if (G.level === 4) { callout('FULL MOON', 'FIREFLY STORM · 4X', LIME); G.storm = 20; Audio.S.horn(); }
}

// ---------------------------------------------------------------- balls
function makeBall(x, y, vx = 0, vy = 0) {
  return { x, y, vx, vy, r: BALL_R, state: 'play', id: Math.random(), hist: [], histT: 0, longHist: [], kicks: 0, lastKick: -99,
    stuckT: 0, trail: [], ramp: null, held: 0, lastFlip: -99, waitT: 0, born: G.time };
}
function serveBall() { G.balls.push(makeBall(560, 1052 - 4 - BALL_R - 1)); }
function inShooter(b) { return b.x > 541 && b.y > 340; }
function shooterBall() { return G.balls.find(b => b.state === 'play' && inShooter(b) && b.y > 990); }
function laneBusy() { return G.balls.some(b => b.state === 'play' && inShooter(b) && b.y > 850); }
let plunge = { held: false, p: 0, auto: 0 };
function launch(power, manual) {
  const b = shooterBall(); if (!b) return false;
  b.vy = -(1250 + 1350 * clamp(power, 0, 1)); b.vx = 0; b.waitT = 0;
  Audio.S.launch(power); shake(4);
  G.skill.t = 4.5; G.skill.manual = !!manual; G.skill.power = clamp(power, 0, 1); G.skill.super = !!manual; G.skill.at = G.time;
  return true;
}
function addMultiballBalls(n) { G.serveQueue += n; G.serveT = 0.4; G.mbStartT = G.time; }

// ---------------------------------------------------------------- effects
function pop(x, y, text, color = '#fff') { FX.pops.push({ x: clamp(x, 90, 470), y: y + HUD, text, color, t: 0, dur: 1.1 }); if (FX.pops.length > 24) FX.pops.shift(); }
function callout(title, sub = '', color = LIME, dur = 1.8) {
  if (FX.callouts.length > 3) FX.callouts.splice(1, FX.callouts.length - 3);
  FX.callouts.push({ title, sub, color, t: 0, dur });
}
function charPop(i, text) { FX.chars = [{ i, t: 0, dur: 2.4, text, side: i % 2 }]; if (G.mode === 'play' && !G.acid) Audio.S.spray(); }
function shake(n) { FX.shake = Math.min(18, FX.shake + n); }
function flash(c, a = 0.35) { if (G.acid) return; FX.flash = a; FX.flashColor = c; } // no full-screen flashes on the trip (photosensitivity)
function burst(x, y, color, n = 14, sp = 260) {
  if (headless) return;
  const cap = (typeof KP4 !== 'undefined' && KP4.lowPower) ? 20 : 44;
  const cnt = (typeof KP4 !== 'undefined' && KP4.lowPower) ? Math.min(n, 5) : Math.min(n, 9);
  for (let i = 0; i < cnt; i++) {
    const a = Math.random() * 6.2832, v = sp * (0.3 + Math.random() * 0.7);
    if (FX.parts.length >= cap) {
      const o = FX.parts.shift();
      o.x = x; o.y = y + HUD; o.vx = Math.cos(a) * v; o.vy = Math.sin(a) * v; o.c = color; o.s = 2 + Math.random() * 3; o.t = 0; o.dur = 0.25 + Math.random() * 0.35;
      FX.parts.push(o);
    } else {
      FX.parts.push({ x, y: y + HUD, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: color, s: 2 + Math.random() * 3, t: 0, dur: 0.25 + Math.random() * 0.35 });
    }
  }
}
function puff(x, y, color = 'rgba(160,255,60,', n = 2) {
  if (headless) return;
  const cap = (typeof KP4 !== 'undefined' && KP4.lowPower) ? 6 : 12;
  for (let i = 0; i < Math.min(n, 2); i++) {
    if (FX.smoke.length >= cap) {
      const o = FX.smoke.shift();
      o.x = x + rand(-10, 10); o.y = y + HUD + rand(-6, 6); o.vx = rand(-14, 14); o.vy = rand(-34, -14); o.s = rand(10, 18); o.c = color; o.t = 0; o.dur = rand(0.5, 0.9);
      FX.smoke.push(o);
    } else {
      FX.smoke.push({ x: x + rand(-10, 10), y: y + HUD + rand(-6, 6), vx: rand(-14, 14), vy: rand(-34, -14), s: rand(10, 18), c: color, t: 0, dur: rand(0.5, 0.9) });
    }
  }
}
function onContact(b, o, imp, nx, ny) {
  if (o.acid) { acidContact(b, o, imp, nx, ny); return; }
  if (o.kind === 'bumper') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 820) { b.vx += (820 - vn) * nx; b.vy += (820 - vn) * ny; }
    if (o.cool > 0) return; o.cool = 0.06; o.flash = 1;
    Audio.S.bumper(o.idx); shake(3); burst(o.x, o.y, LIME, 8, 200); puff(o.x, o.y - 10, undefined, 3);
    lightPool(o.x, o.y, o.idx === 2 ? AMBER : LIME, 78, 0.75, 0.55);
    addScore(5000, o.x, o.y - 34); addJrok(perkIs(0) ? 1.25 : 1); odCharge(2);
    if (G.md && G.md.id === 0) modeProgress(1, o.x, o.y);
  } else if (o.kind === 'sling') {
    if (imp < 70 || o.cool > 0) return;
    // only the kicking face kicks: normal must face toward table centre
    const kick = 620; b.vx += nx * kick; b.vy += ny * kick; o.cool = 0.1; o.flash = 1;
    Audio.S.sling(); shake(2); addScore(1000);
    lightPool((o.ax + o.bx) / 2, (o.ay + o.by) / 2, AMBER, 60, 0.6, 0.45);
    G.litChar = nextChar(G.litChar); // slings rotate the lit Junkie
  } else if (o.kind === 'drop') {
    if (imp < 40 || !o.on) return;
    o.on = false; G.drops[o.idx] = true; G.stats.dropHits = (G.stats.dropHits || 0) + 1; Audio.S.target('drop'); burst(o.ax, (o.ay + o.by) / 2, LIME, 10);
    addScore(25000, o.ax + 30, o.ay, 'KROC'[o.idx]);
    if (G.drops.every(Boolean)) {
      if (!G.multiball) { G.lockLit = true; callout('K · R · O · C', 'LOCK IS LIT — HIT THE WARP HOLE', LIME); }
      else callout('K · R · O · C', '+' + fmt(addScore(250000)), LIME);
      Audio.S.horn(); G.dropReset = 1.6;
      if (!KICK.lit) { KICK.lit = true; pop(70, 600, 'KICKBACK LIT', LIME); }
    }
  } else if (o.kind === 'punch') {
    if (imp < 40 || o.cool > 0) return; o.cool = 0.25;
    Audio.S.target('punch'); addScore(15000, o.ax - 30, o.ay, 'SNAP');
    if (!G.punches[o.idx]) { G.punches[o.idx] = true; o.lit = true; }
    if (G.punches.every(Boolean)) {
      G.punches = [false, false, false]; T.punches.forEach(p => p.lit = false);
      G.clockIns++; addJrok(5);
      if (!G.md && !G.modeLit && !G.wizard) { G.modeLit = true; callout('SNAP!', `SNAPS ${G.clockIns} · MODE LIT AT THE WARP HOLE`, LIME); }
      else callout('SNAP!', `SNAP STREAK ${G.clockIns}`, LIME);
      if (G.clockIns >= 7 && !G.streakAwarded) { G.streakAwarded = true; G.extra++; callout('7 SNAP STREAK', "EXTRA BALL · WE AIN'T GOING NOWHERE", GOLD, 2.4); Audio.S.jackpot(); }
    }
  } else if (o.kind === 'wall' || o.kind === 'plunger') {
    if (imp > 900) Audio.S.wall(imp);
  }
}
function crossH(py, y, line) { return py < line && y >= line; } // moving down across
function crossUp(py, y, line) { return py > line && y <= line; }
function sensors(b, px, py) {
  // top lanes (rolling down through)
  if (KP_LAYOUT.lanes) {
    for (let i = 0; i < 4; i++) { const L = KP_LAYOUT.lanes[i], ly = (L.top + L.bot) / 2 + 8; if (crossH(py, b.y, ly) && Math.abs(b.x - L.x) < 30) laneHit(i, b); }
  } else if (crossH(py, b.y, 118) && b.y < 160) {
    for (let i = 0; i < 4; i++) if (Math.abs(b.x - LANES[i]) < 30) laneHit(i, b);
  }
  // $JROK coin lanes (inlanes) and outlanes
  if (crossH(py, b.y, 850)) {
    if ((b.x > 62 && b.x < 98) || (b.x > 462 && b.x < 498)) { Audio.S.rock(); addJrok(2, b.x, 850); addScore(5000); burst(b.x, 850, LIME, 8, 150); G.stats.coinLanes = (G.stats.coinLanes || 0) + 1; }
    else if (b.x < 58 || (b.x > 502 && b.x < 540)) { if (G.ballSave <= 0 && !G.multiball) callout('OUTLANE', 'OOPS. THE SWAMP TAKES ITS CUT', DANGER, 1.2); }
  }
  // orbits (moving up the corridor)
  if (crossUp(py, b.y, 520)) {
    if (b.x < 76 && b.x > 20) shotMade('lorbit', b);
    else if (b.x > 484 && b.x < 540) shotMade('rorbit', b);
  }
  // ramp entrances
  if (b.vy < -240 && b.y < 532 && b.y > 480) {
    if (b.x > 124 && b.x < 162) captureRamp(b, 'lramp');

  }
  if (b.state !== 'play') return;
  kpLogSensor(b, px, py);
  // saucer
  const dx = b.x - SAUCER.x, dy = b.y - SAUCER.y, d = Math.hypot(dx, dy);
  const sv = Math.hypot(b.vx, b.vy), cool = G.time - (b.ejectT || -99) < 1.6;
  const want = G.lockLit || G.modeLit || G.superLit;
  if (d < (want ? 18 : 15) && sv < (want ? 1400 : 800) && !cool) { b.state = 'held'; b.held = 0; b.x = SAUCER.x; b.y = SAUCER.y; b.vx = b.vy = 0; saucerHit(b); }
  else if (d < 30 && !cool && sv < 900) { b.vx -= dx * 2.5 * TICK; b.vy -= dy * 2.5 * TICK; }
  // $JROK rocks
  for (const r of G.rocks) if (!r.got && Math.abs(b.x - r.x) < 26 && Math.abs(b.y - r.y) < 26 && Math.hypot(b.x - r.x, b.y - r.y) < 25) {
    r.got = true; Audio.S.rock(); burst(r.x, r.y, LIME, 12, 220); lightPool(r.x, r.y, LIME, 64, 0.8, 0.6);
    addJrok(perkIs(0) ? 3.75 : 3, r.x, r.y); addScore(10000);
    if (G.md && G.md.id === 2) modeProgress(1, r.x, r.y);
  }
}
function laneHit(i, b) {
  if (G.lanes[i]) { addScore(2500); return; }
  G.lanes[i] = true; Audio.S.lane(i); addScore(10000, LANES[i], 125, LANE_LETTERS[i]);
  if (G.skill.t > 0 && i === G.skill.lane) { callout('SKILL SHOT', 'PICK YOUR CORNER', LIME, 1.4); addScore(500000); addJrok(10); G.skill.t = 0; RUN.skill++; G.stats.skillShots = (G.stats.skillShots || 0) + 1; Audio.S.skillshot(false); }
  if (G.lanes.every(Boolean)) {
    G.lanes = [false, false, false, false]; G.hoodDone++;
    if (!G.pipes.gold) { G.pipes.gold = true; callout('K · R · O · C', 'GOLDEN LILY · 1.75X', GOLD); }
    else if (!G.pipes.diamond) { G.pipes.diamond = true; callout('K · R · O · C', 'DIAMOND LILY · BOTH = 4.375X', DIAMOND); }
    else { G.bonusX = Math.min(G.bonusX + 1, 9); callout('K · R · O · C', `BONUS ${G.bonusX}X`, LIME); }
    Audio.S.horn(); flash(GOLD, 0.25);
  }
}
function captureRamp(b, shot) {
  b.state = 'ramp'; b.ramp = { path: shot === 'lramp' ? RAMP_L : RAMP_R, t: 0, dur: 1.05 };
  Audio.S.ramp(); shotMade(shot, b); hitStop(20); shake(3);
}
function saucerHit(b) {
  Audio.S.saucer(); shake(6); burst(SAUCER.x, SAUCER.y, LIME, 18, 300);
  b.holdFor = 1.1;
  shotMade('saucer', b);
  if (G.skill.super && G.skill.manual && G.time - G.skill.at < 6 && !G.multiball) {
    G.skill.super = false; RUN.superSkill++; G.stats.superSkill = (G.stats.superSkill || 0) + 1;
    const sv = addScore(1500000); addJrok(15);
    callout('SUPER SKILL SHOT', 'STRAIGHT TO THE WARP HOLE · ' + fmt(sv), GOLD, 2.4); Audio.S.skillshot(true); flash(GOLD, 0.4); shake(12); hitStop(24);
  }
  if (G.multiball && G.superLit) {
    G.superLit = false; G.jackpots = 0; const v = addScore(G.jackpot * 3);
    callout('SUPER JACKPOT', 'THE SWAMP LIGHTS UP · ' + fmt(v), LIME, 2.4); Audio.S.jackpot(); flash(LIME, 0.6); shake(16); hitStop(25);
  } else if (G.lockLit && !G.multiball && !G.wizard) {
    b.holdFor = 1.6; doLock();
  } else if (G.modeLit && !G.md && !G.multiball && !G.wizard) {
    G.modeLit = false; b.holdFor = 2.2; startMode(G.litChar);
  } else if (!G.md || G.md.id !== 3) {
    addScore(100000, SAUCER.x, SAUCER.y - 20, 'LOCKED'); addJrok(3);
  }
}
function doLock() {
  G.lockLit = false; G.locks++;
  if (G.locks >= 2) { G.locks = 0; startMultiball('assemble'); }
  else { callout(`KROCCO LOCKED ${G.locks}`, 'INTO THE SWAMP IT GOES.', LIME); Audio.S.thump(); }
}
function nextChar(i) { for (let k = 1; k <= 5; k++) { const j = (i + k) % 5; if (!G.done[j]) return j; } return i; }

// ---------------------------------------------------------------- shots, combos, modes, multiball
function shotMade(shot, b) {
  G.stats.shots = G.stats.shots || {}; G.stats.shots[shot] = (G.stats.shots[shot] || 0) + 1;
  const [sx, sy] = SHOT_POS[shot];
  if (shot !== 'saucer') {
    addScore(shot.includes('ramp') ? 75000 : 50000, sx, sy - 40, SHOT_NAME[shot]);
    addJrok(shot.includes('ramp') ? 5 : 3);
  }
  // combos
  if (G.combo.t > 0 && G.combo.last !== shot) { G.combo.n++; addScore(100000 * G.combo.n); callout(`${G.combo.n + 1}X COMBO`, 'FLIP IT', CYAN, 1.1);
    if (G.combo.n + 1 >= 3) stickerCut(G.md ? G.md.id : (G.litChar || 0), `${G.combo.n + 1}X COMBO`); } else G.combo.n = 0;
  G.combo.last = shot; G.combo.t = comboWindow(); G.combo.max = comboWindow();
  RUN.maxCombo = Math.max(RUN.maxCombo, G.combo.n + 1);
  RAID.shots++; raidShot(shot);
  odCharge(8 + (G.combo.n > 0 ? 6 : 0));
  if (shot.includes('ramp') && G.lockLit && !G.multiball && !G.wizard) doLock();
  // multiball jackpots on ramps & orbits
  if (G.multiball && shot !== 'saucer') {
    const v = addScore(G.wizard ? 1000000 : G.jackpot);
    G.jackpots++; Audio.S.jackpot(); flash(LIME, 0.4); shake(10); hitStop(24);
    callout(G.wizard ? 'CROWN SHOT' : 'FIREFLY JACKPOT', fmt(v), LIME, 1.5);
    G.jackpot += 250000;
    if (!G.wizard && G.jackpots >= 3 && !G.superLit) { G.superLit = true; callout('SUPER JACKPOT LIT', 'SHOOT THE WARP HOLE', LIME); }
  }
  const md = G.md; if (!md) return;
  if (md.id === 1 && shot === G.ghost.shot) { modeProgress(1, sx, sy); G.ghost.t = 0; pickGhost(); }
  else if (md.id === 2 && shot !== 'saucer') modeProgress(1, sx, sy);
  else if (md.id === 3 && !md.hit[shot]) { md.hit[shot] = true; modeProgress(1, sx, sy); }
  else if (md.id === 4) modeProgress(1, sx, sy);
}
function pickGhost() { const opts = SHOTS.filter(s => s !== G.ghost.shot); G.ghost.shot = opts[Math.floor(Math.random() * opts.length)]; }
const MODE_GOAL = [20, 4, 15, 5, 6], MODE_TIME = [30, 35, 35, 40, 45];
function startMode(i) {
  const c = CHARS[i]; G.stats.modes = (G.stats.modes || 0) + 1;
  G.md = { id: i, t: MODE_TIME[i], prog: 0, goal: MODE_GOAL[i], hit: {} };
  stickerCut(i, c.mode); callout(c.mode, c.desc.toUpperCase(), c.color, 2.4); Audio.S.mode(); flash(c.color, 0.35);
  if (i === 1) { G.ghost.t = 0; pickGhost(); }
  if (i === 2) { for (let k = 0; k < 6; k++) spawnRock(true); }
  if (i === 4) { addMultiballBalls(1); G.multiball = true; G.mbKind = 'smoke'; G.ballSave = Math.max(G.ballSave, 8); }
}
function modeProgress(n, x, y) {
  const md = G.md; if (!md) return;
  md.prog += n; addScore(50000 * md.prog, x, y - 20);
  if (md.prog >= md.goal) {
    const v = addScore(2000000 + 500000 * G.done.filter(Boolean).length);
    G.stats.modesDone = (G.stats.modesDone || 0) + 1;
    G.done[md.id] = true; callout('MODE COMPLETE', `${CHARS[md.id].mode} · ${fmt(v)}`, CHARS[md.id].color, 2.4);
    Audio.S.jackpot(); flash(CHARS[md.id].color, 0.5); shake(12); addJrok(15); hitStop(25);
    stickerCut(md.id, 'MODE COMPLETE');
    endMode();
    if (G.done.every(Boolean)) startWizard();
  }
}
function endMode() {
  G.md = null; G.litChar = nextChar(G.litChar === undefined ? 0 : G.litChar);
  if (G.done[G.litChar]) G.litChar = nextChar(G.litChar);
}
function startMultiball(kind) {
  G.multiball = true; G.mbKind = kind; G.jackpots = 0; G.superLit = false; G.stats.mb = (G.stats.mb || 0) + 1;
  callout('LILY LAGOON MULTIBALL', '3-BALL MULTIBALL · RAMPS & ORBITS = JACKPOT', LIME, 2.6);
  Audio.S.jackpot(); flash(LIME, 0.6); shake(14);
  addMultiballBalls(2); G.ballSave = Math.max(G.ballSave, 10);
}
function startWizard() { G.stats.wizard = (G.stats.wizard || 0) + 1;
  G.wizard = true; G.done = [false, false, false, false, false];
  G.multiball = true; G.mbKind = 'wizard'; G.wizT = 60; charPop(G.litChar, 'CROWN OF THE LAGOON');
  callout('CROWN OF THE LAGOON', 'ONE CROWN · EVERY SHOT 1,000,000', GOLD, 3); addMultiballBalls(2); G.ballSave = 12;
}
function endMultiball() {
  if (!G.multiball) return;
  if (G.wizard) { G.wizard = false; callout('CROWN NAMED', 'IT LASTS UNTIL THE NEXT DAWN', GOLD); }
  if (G.md && G.md.id === 4) { endMode(); }
  G.multiball = false; G.mbKind = ''; G.superLit = false;
}
function spawnRock(force) {
  if (G.rocks.filter(r => !r.got).length >= (G.storm > 0 || (G.md && G.md.id === 2) ? 9 : 3) && !force) return;
  const free = ROCK_SPOTS.filter(([x, y]) => !G.rocks.some(r => !r.got && r.x === x && r.y === y));
  if (!free.length) return;
  const [x, y] = free[Math.floor(Math.random() * free.length)];
  G.rocks.push({ x, y, t: 0, got: false, life: G.storm > 0 ? 9 : 14, ph: rand(0, 6) });
}

// ---------------------------------------------------------------- ACID TRIP bonus table ("WARPED INTO THE KROCCOVERSE")
// Pass the score threshold → the ball leaves for a separate 30 s table, then comes back through The Trap with a ball save.
// Collision geometry here is real and static; all the melting / breathing / kaleidoscope is drawn on top as an effect.
const ACID = { first: 1500000, grow: 2.5, dur: 30 };
const TA = { segs: [], circs: [], flippers: null, bumpers: [], stands: [], slings: [], kickers: [], megas: [], deflectors: [], posts: [], walls: [], arc: [] };
const LACED = ['W', 'A', 'R', 'P', '!'];
function buildAcid() {
  TA.segs = []; TA.circs = []; TA.bumpers = []; TA.stands = []; TA.slings = []; TA.kickers = []; TA.megas = []; TA.deflectors = []; TA.posts = []; TA.walls = []; TA.arc = [];
  const seg = (ax, ay, bx, by, o = {}) => {
    const sg = Object.assign({ type: 'seg', ax, ay, bx, by, r: 4, e: 0.42, f: 0.06, kind: 'wall', on: true, cool: 0, acid: true }, o);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); sg.len = L; sg.tx = dx / L; sg.ty = dy / L; TA.segs.push(sg); return sg;
  };
  const poly = (pts, o) => { TA.walls.push(pts); for (let i = 0; i < pts.length - 1; i++) seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], o); };
  const circ = (x, y, r, o = {}) => { const c = Object.assign({ type: 'circ', x, y, r, e: 0.5, kind: 'post', on: true, cool: 0, flash: 0, acid: true }, o); TA.circs.push(c); return c; };
  const arc = []; for (let i = 0; i <= 48; i++) { const a = Math.PI + (i / 48) * Math.PI; arc.push([280 + 260 * Math.cos(a), 300 + 260 * Math.sin(a)]); }
  TA.arc = arc;
  poly([[186, 975], [20, 880], [20, 300]]); poly(arc); poly([[540, 300], [540, 880], [374, 975]]);
  // v6: Upper arch deflectors & crown posts — breaks top-arch looping and drops balls into center targets
  const dl = seg(20, 295, 92, 208, { r: 6, e: 0.92, kind: 'aciddeflect', side: 0 }); dl.flash = 0; TA.deflectors.push(dl);
  const dr = seg(540, 295, 468, 208, { r: 6, e: 0.92, kind: 'aciddeflect', side: 1 }); dr.flash = 0; TA.deflectors.push(dr);
  [[138, 120, 13], [214, 94, 13], [280, 84, 14], [346, 94, 13], [422, 120, 13]].forEach(([x, y, r], i) => {
    TA.posts.push(circ(x, y, r, { kind: 'acidpost', e: 0.95, idx: i }));
  });
  // v6: Mid-table angled side kickers
  const kl = seg(20, 415, 76, 488, { r: 6, e: 0.85, kind: 'acidkicker', side: 0 }); kl.flash = 0; TA.kickers.push(kl);
  const kr = seg(540, 415, 484, 488, { r: 6, e: 0.85, kind: 'acidkicker', side: 1 }); kr.flash = 0; TA.kickers.push(kr);
  // Slingshots
  [[[100, 792], [100, 876], [164, 922]], [[460, 792], [460, 876], [396, 922]]].forEach((p, i) => {
    seg(p[0][0], p[0][1], p[1][0], p[1][1], { r: 5 }); seg(p[1][0], p[1][1], p[2][0], p[2][1], { r: 5 });
    const k = seg(p[2][0], p[2][1], p[0][0], p[0][1], { r: 5, e: 0.65, kind: 'acidsling', side: i }); k.flash = 0; k.pts = p; TA.slings.push(k);
  });
  // v6: 5-bumper staggered psychedelic cluster
  [[175, 295, 27, 0], [385, 295, 27, 1], [280, 395, 35, -1], [158, 505, 25, 2], [402, 505, 25, 3]].forEach(([x, y, r, i], idx) => {
    TA.bumpers.push(circ(x, y, r, { kind: 'acidbumper', e: 0.92, face: i, idx }));
  });
  // v6: 2 Trap Mega Pop-Targets on mid-lower flanks
  [[78, 635, 15, 0], [482, 635, 15, 1]].forEach(([x, y, r, idx]) => {
    TA.megas.push(circ(x, y, r, { kind: 'acidmega', e: 0.95, idx }));
  });
  // 5 L-A-C-E-D standups right below the crown posts
  for (let i = 0; i < 5; i++) TA.stands.push(circ(176 + i * 52, 188, 11, { kind: 'acidstand', e: 0.6, idx: i }));
  TA.flippers = T.flippers;
}
function spawnAcidRainDrop(A, yOverride) {
  return {
    x: rand(54, 506),
    y: yOverride != null ? yOverride : rand(-90, -15),
    vy: rand(125, 205),
    swayA: rand(10, 26),
    swayF: rand(1.6, 3.2),
    ph: rand(0, 6.28),
    rot: rand(0, 6.28),
    vrot: rand(-3.5, 3.5),
    sz: rand(24, 34),
    baseX: 0
  };
}
function spawnAcidRainBurst(A, n) {
  for (let i = 0; i < n; i++) {
    const d = spawnAcidRainDrop(A, rand(-40, 120));
    d.baseX = d.x; d.vy = rand(155, 235);
    if (A.rain.length < 26) A.rain.push(d);
  }
}
function acidHue(k = 0, l = 60) { return `hsl(${((72 + (G.acid ? G.acid.el : 0) * 14 + k) % 360 + 360) % 360},100%,${l}%)`; }
function acidContact(b, o, imp, nx, ny) {
  const A = G.acid; if (!A) return;
  const rm = A.rainMult || 1;
  if (o.kind === 'acidbumper') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 860) { b.vx += (860 - vn) * nx; b.vy += (860 - vn) * ny; }
    if (o.cool > 0) return; o.cool = 0.055; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.bumper(o.idx); shake(3.5); burst(o.x, o.y, acidHue(o.x), 12, 260);
    if (o.face < 0) { addScore(Math.round(50000 * rm), o.x, o.y - 50, rm > 1 ? `SWAMP EYE ${rm.toFixed(1)}X` : 'SWAMP EYE'); addJrok(5); A.eye++; }
    else { addScore(Math.round(25000 * rm), o.x, o.y - 36); addJrok(3); }
  } else if (o.kind === 'acidpost') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 580) { b.vx += (580 - vn) * nx; b.vy += (580 - vn) * ny; }
    if (b.vy < 180) b.vy += 220;
    if (o.cool > 0) return; o.cool = 0.08; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.target(); burst(o.x, o.y, LIME, 7, 190);
    addScore(Math.round(15000 * rm), o.x, o.y + 22); addJrok(2);
  } else if (o.kind === 'aciddeflect') {
    b.vx += (o.side === 0 ? 340 : -340); b.vy += 200;
    if (o.cool > 0) return; o.cool = 0.1; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.sling();
    addScore(Math.round(18000 * rm), (o.ax + o.bx) / 2, (o.ay + o.by) / 2); addJrok(2);
  } else if (o.kind === 'acidkicker') {
    b.vx += nx * 560 + (o.side === 0 ? 220 : -220); b.vy += ny * 460 - 180;
    if (o.cool > 0) return; o.cool = 0.1; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.sling(); shake(2.5);
    burst((o.ax + o.bx) / 2, (o.ay + o.by) / 2, PINK, 10, 240);
    addScore(Math.round(25000 * rm), (o.ax + o.bx) / 2, (o.ay + o.by) / 2, 'SWAMP KICK'); addJrok(3);
  } else if (o.kind === 'acidmega') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 760) { b.vx += (760 - vn) * nx; b.vy += (760 - vn) * ny; }
    if (o.cool > 0) return; o.cool = 0.18; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.bong(); shake(4);
    burst(o.x, o.y, LIME, 16, 300);
    addScore(Math.round(60000 * rm), o.x, o.y - 26, 'FIREFLY STORM!'); addJrok(6, o.x, o.y);
    spawnAcidRainBurst(A, 5);
  } else if (o.kind === 'acidsling') {
    if (imp < 70 || o.cool > 0) return;
    b.vx += nx * 640; b.vy += ny * 640; o.cool = 0.1; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.sling(); shake(2); addScore(Math.round(12000 * rm));
  } else if (o.kind === 'acidstand') {
    if (imp < 35 || o.cool > 0) return; o.cool = 0.22; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.target();
    if (!A.laced[o.idx] && A.resetT <= 0) {
      A.laced[o.idx] = true; addScore(Math.round(45000 * rm), o.x, o.y + 34, LACED[o.idx]); addJrok(3);
      if (A.laced.every(Boolean)) {
        A.fully++; const v = addScore(Math.round(500000 * rm)); addJrok(20);
        callout('FULLY WARPED', 'FIREFLY FRENZY · +' + fmt(v), LIME, 2.0);
        Audio.S.jackpot(); spawnAcidRainBurst(A, 8); A.resetT = 1.2;
      }
    } else addScore(Math.round(20000 * rm));
  } else if (o.kind === 'wall') { if (imp > 900) Audio.S.wall(imp); }
}
function acidSensors(b) {
  const A = G.acid; if (!A || b.state !== 'play') return;
  const rm = A.rainMult || 1;
  for (const r of A.rocks) if (!r.got && Math.abs(b.x - r.x) < 30 && Math.abs(b.y - r.y) < 30 && Math.hypot(b.x - r.x, b.y - r.y) < 28) {
    r.got = true; r.respawn = 1.1; A.rocksGot++; Audio.S.rock(); burst(r.x, r.y, LIME, 14, 240); addJrok(5, r.x, r.y); addScore(Math.round(25000 * rm));
  }
  if (A.rain) {
    for (let i = 0; i < A.rain.length; i++) {
      const d = A.rain[i];
      if (Math.abs(b.x - d.x) < 30 && Math.abs(b.y - d.y) < 30 && Math.hypot(b.x - d.x, b.y - d.y) < 30) {
        A.rainCaught++; A.rainStreak++; A.rainStreakT = 4.0;
        A.rainMult = Math.min(5, 1 + Math.floor(A.rainStreak / 3) * 0.5);
        addScore(Math.round(30000 * A.rainMult), d.x, d.y, A.rainMult > 1 ? `FLIES ${A.rainMult.toFixed(1)}X` : '+FLY');
        addJrok(3, d.x, d.y);
        burst(d.x, d.y, i % 2 ? LIME : PINK, 12, 230);
        Audio.S.acidRain(A.rainCaught);
        const nd = spawnAcidRainDrop(A); nd.baseX = nd.x; A.rain[i] = nd;
      }
    }
  }
}
function tryAcid() {
  if (G.acid || G.mode !== 'play' || G.score < G.acidNext) return;
  const b = G.balls[0];
  if (G.multiball || G.wizard || G.serveQueue > 0 || G.balls.length !== 1 || !b || b.state !== 'play' || inShooter(b)) return;
  G.acidVisits++; G.stats.acid = (G.stats.acid || 0) + 1;
  const rain = [];
  for (let i = 0; i < 16; i++) { const d = spawnAcidRainDrop(null, rand(-40, 820)); d.baseX = d.x; rain.push(d); }
  const ambientRain = [];
  for (let i = 0; i < 28; i++) ambientRain.push({ x: rand(24, 536), y: rand(0, 1080), vy: rand(190, 340), sz: rand(10, 18), ph: rand(0, 6.28), a: rand(0.22, 0.52) });
  G.acid = { t: ACID.dur, el: 0, start: G.score, threshold: G.acidNext, visit: G.acidVisits, rocks: [], rain, ambientRain,
    rainCaught: 0, rainStreak: 0, rainStreakT: 0, rainMult: 1, hits: 0,
    laced: [false, false, false, false, false], resetT: 0, drains: 0, rocksGot: 0, eye: 0, fully: 0, ballNum: G.ballNum };
  for (let i = 0; i < 6; i++) G.acid.rocks.push({ ph: i * 1.05, sp: (i % 2 ? 0.58 : -0.48) * (1 + i * 0.05), rr: 110 + (i * 39) % 85, got: false, respawn: 0, x: 280, y: 560 });
  TA.circs.forEach(c => { c.cool = 0; c.flash = 0; });
  TA.slings.forEach(s => s.flash = 0); TA.kickers.forEach(s => s.flash = 0); TA.deflectors.forEach(s => s.flash = 0);
  b.state = 'acidhold'; b.held = 0; b.holdFor = 1.6; b.x = 280; b.y = 640; b.vx = b.vy = 0; b.trail.length = 0; b.hist.length = 0; b.longHist.length = 0; b.ramp = null;
  FX.pops = []; FX.callouts = []; FX.chars = []; FX.flash = 0;
  callout('WARPED INTO THE KROCCOVERSE', `${ACID.dur} SECONDS · CATCH THE FIREFLIES`, LIME, 2.8);
  Audio.S.laced(); Audio.acid(true); acidQualityInit();
}
function acidRespawn(b) {
  const A = G.acid; A.drains++; G.stats.acidDrains = (G.stats.acidDrains || 0) + 1;
  b.state = 'acidhold'; b.held = 0; b.holdFor = 0.65; b.x = 280; b.y = 640; b.vx = b.vy = 0; b.trail.length = 0;
  Audio.S.saucer(); pop(280, 600, 'STILL WARPED', LIME);
}
function acidUpdate(dt) {
  const A = G.acid; const prevT = A.t; A.t -= dt; A.el += dt;
  for (let k = 5; k >= 1; k--) if (prevT > k && A.t <= k) Audio.S.acidTick(k);
  physicsTick();
  for (const b of G.balls) {
    if (b.state === 'acidhold') {
      b.held += dt; b.x = 280; b.y = 640; b.vx = b.vy = 0;
      if (b.held >= b.holdFor) { b.state = 'play'; b.vx = rand(-260, 260); b.vy = -rand(920, 1180); b.hist.length = 0; b.longHist.length = 0; Audio.S.thump(); }
    }
    watchdog(b, dt);
  }
  for (const c of TA.circs) { c.cool = Math.max(0, c.cool - dt); c.flash = Math.max(0, c.flash - dt * 3); }
  for (const sg of TA.segs) { if (sg.cool) sg.cool = Math.max(0, sg.cool - dt); if (sg.flash) sg.flash = Math.max(0, sg.flash - dt * 4); }
  if (A.resetT > 0) { A.resetT -= dt; if (A.resetT <= 0) A.laced = [false, false, false, false, false]; }
  if (A.rainStreakT > 0) { A.rainStreakT -= dt; if (A.rainStreakT <= 0) { A.rainStreak = 0; A.rainMult = 1; } }
  for (const r of A.rocks) {
    if (r.got) { r.respawn -= dt; if (r.respawn <= 0) { r.got = false; r.ph = rand(0, 6.28); } }
    const a = r.ph + A.el * r.sp, rad = r.rr * (0.85 + 0.15 * Math.sin(A.el * 0.9 + r.ph));
    r.x = 280 + Math.cos(a) * rad * 0.95; r.y = 560 + Math.sin(a) * rad * 1.25;
  }
  if (A.rain) {
    for (let i = 0; i < A.rain.length; i++) {
      const d = A.rain[i];
      d.y += d.vy * dt; d.rot += d.vrot * dt;
      d.x = clamp(d.baseX + Math.sin(A.el * d.swayF + d.ph) * d.swayA, 48, 512);
      if (d.y > 965) { const nd = spawnAcidRainDrop(A); nd.baseX = nd.x; A.rain[i] = nd; }
    }
  }
  if (A.ambientRain) {
    for (const d of A.ambientRain) {
      d.y += d.vy * dt;
      if (d.y > 1090) { d.y = rand(-40, -5); d.x = rand(24, 536); }
    }
  }
  if (A.t <= 0) acidExit();
}
function acidExit() {
  const A = G.acid; if (!A) return;
  const total = Math.floor(G.score - A.start);
  G.acid = null; G.acidFade = 1.4; G.acidLast = { total, visit: A.visit, rainCaught: A.rainCaught || 0 };
  G.acidNext = Math.ceil(Math.max(A.threshold * ACID.grow, G.score + A.threshold) / 10000) * 10000;
  if (perkIs(3)) G.acidNext = Math.round(G.acidNext * 0.8);
  for (const b of G.balls) { b.state = 'held'; b.held = 0; b.holdFor = 1.4; b.x = SAUCER.x; b.y = SAUCER.y; b.vx = b.vy = 0; b.trail.length = 0; b.hist.length = 0; b.longHist.length = 0; b.ramp = null; }
  G.ballSave = Math.max(G.ballSave, 8);
  FX.pops = []; FX.callouts = [];
  callout('WARPING BACK', `WARP BONUS +${fmt(total)}`, LIME, 3.2);
  Audio.acid(false); Audio.S.comedown();
  (G.stats.acidTotals = G.stats.acidTotals || []).push(total);
}
// ---- trip visuals (render only; never touches physics)
const AV = { q: 2, inited: false, reduce: false, fb: null, fb2: null, sc: 0.5, pl: null, plc: null, img: null, slowT: 0 };
function acidQualityInit() {
  if (AV.inited) return; AV.inited = true;
  AV.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  AV.q = AV.reduce ? 0 : (isTouch ? 1 : 2);
}
function avBuffers() {
  const sc = AV.q >= 2 ? 0.5 : 0.36, w = Math.round(LW * sc), h = Math.round(TH * sc);
  if (!AV.fb || AV.fb.width !== w) { const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }; AV.fb = mk(); AV.fb2 = mk(); AV.sc = sc; }
  if (!AV.pl) { AV.pl = document.createElement('canvas'); AV.pl.width = 40; AV.pl.height = 72; AV.plc = AV.pl.getContext('2d'); AV.img = AV.plc.createImageData(40, 72); }
}
function avPlasma(t) {
  const d = AV.img.data, W = 40, H = 72, base = 72 + t * 14;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const v = Math.sin(x * 0.21 + t * 0.9) + Math.sin(y * 0.13 - t * 0.6) + Math.sin((x + y) * 0.11 + t * 0.7) + Math.sin(Math.hypot(x - 20, y - 36) * 0.28 - t * 1.3);
    const hh = (((base + v * 40) % 360) + 360) % 360 / 60, l = 0.26 + 0.1 * Math.sin(v * 1.5 + t), cc = (1 - Math.abs(2 * l - 1)), xx = cc * (1 - Math.abs(hh % 2 - 1)), m = l - cc / 2;
    let r = 0, g = 0, bl = 0; const k = hh | 0;
    if (k === 0) { r = cc; g = xx; } else if (k === 1) { r = xx; g = cc; } else if (k === 2) { g = cc; bl = xx; } else if (k === 3) { g = xx; bl = cc; } else if (k === 4) { r = xx; bl = cc; } else { r = cc; bl = xx; }
    d[i] = (r + m) * 255; d[i + 1] = (g + m) * 255; d[i + 2] = (bl + m) * 255; d[i + 3] = 255;
  }
  AV.plc.putImageData(AV.img, 0, 0);
}
function wob(x, y, t, R) { const a = 4.5 * R; return [x + Math.sin(y * 0.015 + t * 1.8) * a, y + HUD + Math.cos(x * 0.018 - t * 1.5) * a]; }
function wobPath(pts, t, R, close) {
  ctx.beginPath(); let first = true;
  for (let i = 0; i < pts.length - (close ? 0 : 1); i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 18));
    for (let k = 0; k <= n; k++) { if (k === 0 && !first) continue; const [x, y] = wob(lerp(ax, bx, k / n), lerp(ay, by, k / n), t, R); if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y); }
  }
  if (close) ctx.closePath();
}
function kaleido(t, R) {
  const cx = 280, cy = HUD + 470, rad = 240, segs = 8, src = AV.fb, s = AV.sc, sw = 150 * s;
  ctx.save(); ctx.globalAlpha = 0.24;
  for (let k = 0; k < segs; k++) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.15 * R + k * Math.PI * 2 / segs); if (k % 2) ctx.scale(1, -1);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rad, -Math.PI / segs - 0.01, Math.PI / segs + 0.01); ctx.closePath(); ctx.clip();
    ctx.drawImage(src, 220 * s, 300 * s, sw, sw * 1.6, 0, -rad * 0.5, rad, rad);
    ctx.restore();
  }
  ctx.restore();
}
function drawAcid(dt) {
  const A = G.acid, t = A.el, R = AV.reduce ? 0.35 : 1;
  avBuffers();
  if (t > 0.8) { AV.slowT = frameDt > 1 / 42 ? AV.slowT + frameDt : Math.max(0, AV.slowT - frameDt * 0.5); if (AV.slowT > 1.2 && AV.q > 0) { AV.q--; AV.slowT = 0; avBuffers(); } }
  const f = AV.fb2, c = f.getContext('2d'), w = f.width, h = f.height, s = AV.sc;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = INK; c.fillRect(0, 0, w, h);
  if (AV.q > 0) { c.save(); c.globalAlpha = 0.82; c.translate(w / 2, h * 0.46); c.rotate(0.01 * Math.sin(t * 0.5) * R); const z = 1 + 0.025 * R; c.scale(z, z * (1 + 0.01 * Math.sin(t))); c.translate(-w / 2, -h * 0.46); c.drawImage(AV.fb, 0, 0); c.restore(); }
  avPlasma(t); c.globalAlpha = AV.q > 0 ? 0.28 : 0.45; c.imageSmoothingEnabled = true; c.drawImage(AV.pl, 0, 0, w, h);
  const maxN = AV.q >= 2 ? 14 : AV.q === 1 ? 9 : 5, n = Math.min(maxN, 4 + Math.floor(t / ACID.dur * maxN));
  c.globalAlpha = 0.72;
  for (let i = 0; i < n; i++) {
    const kind = i % 6, img = kind === 5 ? IMG.logo : (i % 12 < 6 ? IMG['face' + kind] : IMG['cut' + kind]); if (!img) continue;
    const ph = i * 2.399, sp = 0.25 + (i % 5) * 0.06;
    const x = (280 + Math.sin(t * sp * R + ph) * 220 + Math.sin(t * 0.37 + i) * 35) * s, y = (520 + Math.cos(t * sp * 0.8 * R + ph * 1.3) * 410) * s;
    const sz = (52 + 30 * Math.sin(t * 0.9 + ph)) * s * (kind === 5 ? 1.4 : 1), sq = 1 + 0.24 * Math.sin(t * 1.6 + ph) * R, ar = img.height / img.width;
    c.save(); c.translate(x, y); c.rotate((t * 0.4 + ph) * (i % 2 ? 1 : -1) * R); c.scale(sq, 2 - sq); c.drawImage(img, -sz / 2, -sz * ar / 2, sz, sz * ar); c.restore();
  }
  AV.fb2 = AV.fb; AV.fb = f;
  // v6: Bespoke psychedelic Hood Junkies mural + breathing warp + feedback overlay
  ctx.save(); ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip(); ctx.imageSmoothingEnabled = true;
  if (IMG.acid) {
    const breathe = 1.02 + 0.02 * Math.sin(t * 1.1) * R;
    ctx.save();
    ctx.translate(LW / 2, HUD + TH / 2); ctx.scale(breathe, breathe); ctx.rotate(0.014 * Math.sin(t * 0.7) * R);
    ctx.drawImage(IMG.acid, -LW / 2, -TH / 2, LW, TH);
    ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.36; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(AV.fb, 0, HUD, LW, TH); ctx.restore();
  } else {
    ctx.drawImage(AV.fb, 0, HUD, LW, TH);
  }
  if (AV.q >= 2) kaleido(t, R);
  const lg = ctx.createLinearGradient(0, HUD + 620, 0, HUD + TH);
  lg.addColorStop(0, 'rgba(6,2,14,0)'); lg.addColorStop(1, 'rgba(6,2,14,0.58)');
  ctx.fillStyle = lg; ctx.fillRect(0, HUD + 620, LW, TH - 620);

  ctx.beginPath(); ctx.rect(0, HUD, LW, TH);
  const field = TA.walls[0].slice().concat(TA.arc.slice(1), TA.walls[2].slice(1));
  field.forEach(([x, y], i) => { const [wx, wy] = wob(x, y, t, R); if (i) ctx.lineTo(wx, wy); else ctx.moveTo(wx, wy); });
  ctx.lineTo(374, HUD + TH); ctx.lineTo(186, HUD + TH); ctx.closePath();
  ctx.fillStyle = 'rgba(5,3,10,0.65)'; ctx.fill('evenodd');

  const rk = IMG.rock;
  if (A.ambientRain) {
    ctx.save();
    for (const d of A.ambientRain) {
      ctx.globalAlpha = d.a;
      ctx.strokeStyle = d.ph > 3.14 ? LIME : PINK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(d.x, d.y + HUD - 14); ctx.lineTo(d.x, d.y + HUD); ctx.stroke();
      if (rk) ctx.drawImage(rk, d.x - d.sz / 2, d.y + HUD - d.sz / 2, d.sz, d.sz);
    }
    ctx.restore();
  }

  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  TA.walls.forEach((pts, wi) => {
    wobPath(pts, t, R, false);
    ctx.strokeStyle = acidHue(wi * 90, 55); ctx.globalAlpha = 0.24; ctx.lineWidth = 16; ctx.stroke();
    ctx.globalAlpha = 0.7; ctx.lineWidth = 6; ctx.stroke();
    ctx.globalAlpha = 1; ctx.strokeStyle = '#f4ffd0'; ctx.lineWidth = 2.2; ctx.stroke();
  });
  for (const df of TA.deflectors) {
    ctx.save(); ctx.strokeStyle = df.flash > 0.1 ? '#fff' : CYAN; ctx.lineWidth = 8 + df.flash * 4;
    if (!headless) { ctx.shadowColor = CYAN; ctx.shadowBlur = 0; }
    ctx.beginPath(); ctx.moveTo(df.ax, df.ay + HUD); ctx.lineTo(df.bx, df.by + HUD); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.stroke(); ctx.restore();
  }
  for (const kk of TA.kickers) {
    ctx.save(); ctx.strokeStyle = kk.flash > 0.1 ? '#fff' : PINK; ctx.lineWidth = 9 + kk.flash * 5;
    if (!headless) { ctx.shadowColor = PINK; ctx.shadowBlur = 0; }
    ctx.beginPath(); ctx.moveTo(kk.ax, kk.ay + HUD); ctx.lineTo(kk.bx, kk.by + HUD); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.restore();
  }
  for (const p of TA.posts) {
    const py = p.y + HUD, pr = p.r + p.flash * 4;
    ctx.save();
    ctx.fillStyle = p.flash > 0.1 ? '#fff' : LIME;
    if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
    ctx.beginPath(); ctx.arc(p.x, py, pr, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#0c0814'; ctx.beginPath(); ctx.arc(p.x, py, pr * 0.45, 0, 6.2832); ctx.fill();
    ctx.restore();
  }
  for (const sl of TA.slings) {
    wobPath(sl.pts, t, R, true); ctx.fillStyle = acidHue(180 + sl.side * 60, 50); ctx.globalAlpha = 0.28 + 0.5 * sl.flash; ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = sl.flash > 0.1 ? '#fff' : acidHue(sl.side * 60, 65); ctx.lineWidth = 4; ctx.stroke();
  }
  for (const b of TA.bumpers) {
    const br = b.r * (1 + 0.06 * Math.sin(t * 2.6 + b.x) * R) + b.flash * 6;
    ctx.globalAlpha = 0.35 + 0.45 * b.flash; ctx.fillStyle = acidHue(b.x, 50); ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br + 11, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
    if (b.face < 0) {
      const lg = IMG.logo;
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.fill();
      if (lg) { const sz = br * 2.5, ar = lg.height / lg.width; ctx.save(); ctx.translate(b.x, b.y + HUD); ctx.rotate(0.12 * Math.sin(t * 1.3) * R); ctx.drawImage(lg, -sz / 2, -sz * ar / 2 - 5, sz, sz * ar); ctx.restore(); }
    } else {
      const k = t / 3 + b.face * 2.1, i0 = Math.floor(k) % 5, i1 = (i0 + 1) % 5, mix = clamp((k % 1) * 3 - 2, 0, 1);
      ctx.save(); ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.clip(); ctx.fillStyle = INK; ctx.fill();
      if (IMG['face' + i0]) { ctx.globalAlpha = 1 - mix; ctx.drawImage(IMG['face' + i0], b.x - br, b.y + HUD - br, br * 2, br * 2); }
      if (IMG['face' + i1] && mix > 0) { ctx.globalAlpha = mix; ctx.drawImage(IMG['face' + i1], b.x - br, b.y + HUD - br, br * 2, br * 2); }
      ctx.restore();
    }
    ctx.strokeStyle = b.flash > 0.1 ? '#fff' : acidHue(b.x + 120, 62); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.stroke();
  }
  for (const m of TA.megas) {
    const my = m.y + HUD, mr = m.r + m.flash * 5;
    ctx.save();
    ctx.fillStyle = '#0e0618'; ctx.beginPath(); ctx.arc(m.x, my, mr, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = m.flash > 0.1 ? '#fff' : GOLD; ctx.lineWidth = 3.5;
    if (!headless) { ctx.shadowColor = GOLD; ctx.shadowBlur = 0; }
    ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = uiFont(10, 900); ctx.fillStyle = LIME;
    ctx.fillText('KROC', m.x, my + 1);
    ctx.restore();
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const st of TA.stands) {
    const lit = A.laced[st.idx], y = st.y + HUD + Math.sin(t * 2 + st.idx) * 2 * R;
    ctx.fillStyle = lit ? LIME : 'rgba(5,6,5,0.88)'; ctx.beginPath(); ctx.arc(st.x, y, st.r + 3, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = st.flash > 0.1 ? '#fff' : lit ? LIME : acidHue(st.idx * 50, 62); ctx.lineWidth = 3; ctx.stroke();
    ctx.font = uiFont(13, 900); ctx.fillStyle = lit ? INK : acidHue(st.idx * 50, 72); ctx.fillText(LACED[st.idx], st.x, y + 1);
  }
  for (const r of A.rocks) {
    if (r.got) continue;
    const x = r.x, y = r.y + HUD, sz = 30 + 3 * Math.sin(t * 3 + r.ph);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(LIME, x, y, 22, 0.45); ctx.restore();
    if (rk) { ctx.save(); ctx.translate(x, y); ctx.rotate(t * 2 + r.ph); ctx.drawImage(rk, -sz / 2, -sz / 2, sz, sz); ctx.restore(); }
  }
  if (A.rain) {
    for (let i = 0; i < A.rain.length; i++) {
      const d = A.rain[i], x = d.x, y = d.y + HUD;
      if (y < HUD - 20 || y > HUD + TH + 20) continue;
      const tg = ctx.createLinearGradient(x, y - 34, x, y);
      tg.addColorStop(0, 'rgba(204,255,0,0)'); tg.addColorStop(1, i % 3 === 0 ? 'rgba(255,63,216,0.75)' : 'rgba(204,255,0,0.85)');
      ctx.strokeStyle = tg; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(x, y - 34); ctx.lineTo(x, y); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(i % 3 === 0 ? PINK : LIME, x, y, d.sz * 0.85, 0.48); ctx.restore();
      if (rk) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(d.rot);
        ctx.drawImage(rk, -d.sz / 2, -d.sz / 2, d.sz, d.sz);
        ctx.restore();
      } else {
        ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(x, y, d.sz * 0.35, 0, 6.2832); ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
  for (const b of G.balls) {
    b.ghosts = b.ghosts || []; b.ghosts.push([b.x, b.y]); if (b.ghosts.length > 9) b.ghosts.shift();
    b.ghosts.forEach(([gx, gy], i) => { ctx.globalAlpha = 0.07 + i * 0.03; ctx.fillStyle = acidHue(i * 36, 60); ctx.beginPath(); ctx.arc(gx + Math.sin(t * 2 + i) * 3 * R, gy + HUD, b.r * (1.6 - i * 0.05), 0, 6.2832); ctx.fill(); });
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawFlippers();
}
function drawAcidTop() {
  const A = G.acid; if (!A) return; const t = A.el, left = Math.max(0, A.t), secs = Math.ceil(left);
  ctx.save();
  for (const b of G.balls) { ctx.strokeStyle = LIME; ctx.globalAlpha = 0.9; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, b.r + 4, 0, 6.2832); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = uiFont(12, 900); ctx.fillStyle = PAPER; ctx.fillText('WARP', 552, HUD + 20);
  const big = secs <= 5 ? 50 + 5 * Math.sin(t * 3.2) : 46; ctx.font = `${big}px ${FONT}`; ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.strokeText(String(secs), 552, HUD + 84); ctx.fillStyle = secs <= 5 ? '#fff' : acidHue(0, 62); ctx.fillText(String(secs), 552, HUD + 84);
  ctx.textAlign = 'left'; ctx.font = uiFont(12, 900); ctx.fillStyle = PAPER; ctx.fillText('KROCCO WARP · FIREFLY RAIN', 14, HUD + 26);
  ctx.font = `20px ${FONT}`; ctx.fillStyle = acidHue(140, 65); ctx.fillText('+' + fmt(G.score - A.start), 14, HUD + 52);
  ctx.font = uiFont(12, 800); ctx.fillStyle = LIME; ctx.fillText(`RAIN ${A.rainCaught || 0} · ${(A.rainMult || 1).toFixed(1)}X`, 14, HUD + 72);
  const bx = 558, by0 = HUD + 330, bhMax = 720, bh = bhMax * left / ACID.dur;
  ctx.fillStyle = 'rgba(204,255,0,0.1)'; ctx.fillRect(bx, by0, 24, bhMax);
  const gr = ctx.createLinearGradient(0, by0 + bhMax - bh, 0, by0 + bhMax); gr.addColorStop(0, acidHue(0, 60)); gr.addColorStop(0.5, acidHue(120, 55)); gr.addColorStop(1, acidHue(240, 55));
  ctx.fillStyle = gr; ctx.fillRect(bx, by0 + bhMax - bh, 24, bh);
  for (let i = 0; i < 3; i++) drip(ctx, bx + 4 + i * 8, by0 + bhMax - bh, 6 + 8 * (0.5 + 0.5 * Math.sin(t * 1.5 + i * 2)), 4, acidHue(i * 40, 60));
  if (secs <= 5) { ctx.textAlign = 'center'; ctx.font = uiFont(14, 900); ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 3); ctx.fillText('WARPING BACK', 280, HUD + 1085); }
  if (t < 1.2) { ctx.globalAlpha = (1 - t / 1.2) * 0.85; ctx.fillStyle = INK; ctx.fillRect(0, HUD, LW, TH); }
  ctx.restore();
}
function drawAcidFade(dt) { // the trip's afterglow fades smoothly off the main table
  G.acidFade = Math.max(0, G.acidFade - dt); if (!AV.fb) return;
  ctx.save(); ctx.globalAlpha = (G.acidFade / 1.4) * 0.7; ctx.drawImage(AV.fb, 0, HUD, LW, TH); ctx.restore();
}

// ---------------------------------------------------------------- highscores
const HS_KEY = 'krocco_pinball_scores_v1';
// No placeholder / demo scores: the offline board only ever shows real scores (see the offline board code below).
const DEFAULT_HS = [];
// Old builds saved their built-in placeholder rows into localStorage. Those rows have no timestamp, handle or picture.
const LEGACY_DEMO_HS = new Set(['OGBE|12000000', 'KROC|8000000', 'SWMP|6000000', 'LILY|4500000', 'CHILL|3500000', 'WARP|2500000', 'HOMIE|1800000', 'SNAP|1200000', 'FROG|800000', 'GM|400000']);
function isLegacyDemoScore(e) { return Array.isArray(e) && !(typeof e[2] === 'number' && e[2] > 0) && !e[3] && !e[4] && LEGACY_DEMO_HS.has(String(e[0]).toUpperCase() + '|' + e[1]); }
function loadScores() {
  try {
    const s = JSON.parse(localStorage.getItem(HS_KEY));
    if (Array.isArray(s) && s.length) {
      const real = s.filter(e => Array.isArray(e) && typeof e[1] === 'number' && !isLegacyDemoScore(e));
      if (real.length !== s.length) { try { localStorage.setItem(HS_KEY, JSON.stringify(real.slice(0, 10))); } catch (e) {} }
      return real.slice(0, 10).map(e => [cleanName(e[0], 15) || 'KROCCO', e[1], typeof e[2] === 'number' ? e[2] : 0, cleanHandle(e[3]), typeof e[4] === 'string' && e[4].length <= 9000 && e[4].startsWith('data:image/') ? e[4] : '']);
    }
  } catch (e) {}
  return [];
}
function saveScores(list) { try { localStorage.setItem(HS_KEY, JSON.stringify(list.slice(0, 10))); } catch (e) {} }
const NAME_BAD = /[^A-Z0-9$!\-_ ]/g;
function cleanName(s, max) { return String(s == null ? '' : s).toUpperCase().replace(NAME_BAD, '').trim().slice(0, max || 3); }
// X handles: validated to ^[A-Za-z0-9_]{1,15}$ (leading @ stripped). Online they ride in the guest name as "ABC @handle".
const HANDLE_KEY = 'krocco_pinball_xhandle_v1', HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
function cleanHandle(h) { if (typeof h !== 'string') return ''; h = h.trim().replace(/^@+/, ''); return HANDLE_RE.test(h) ? h : ''; }
function splitName(raw) { const t = String(raw == null ? '' : raw).trim(), m = t.match(/^(.*?)\s*@([A-Za-z0-9_]{1,15})$/); return m ? [cleanName(m[1], 10) || '???', m[2]] : [cleanName(t, 10) || '???', '']; }
function joinName(name, handle) { const h = cleanHandle(handle); return h ? name + ' @' + h : name; }
function xUrl(h) { h = cleanHandle(h); return h ? 'https://x.com/' + h : null; }
function storedHandle() { try { return cleanHandle(localStorage.getItem(HANDLE_KEY) || ''); } catch (e) { return ''; } }
let HS = [];
function qualifies(score) { return score > 0; } // every finished game can be saved to the global board (week / today boards include scores outside the all-time top 10)
// ---------------------------------------------------------------- online high scores (LootLocker guest leaderboards)
// Everything here is async, time-limited and failure-tolerant: the game never waits on the network.
// Without js/config.js (or offline, or on file://) the game just uses the localStorage list above.
const PEND_KEY = 'krocco_pinball_pending_v1', PID_KEY = 'krocco_pinball_pid_v1';
const BOARD_KEYS = ['alltime', 'weekly', 'daily'], TAB_NAMES = ['ALL TIME', 'WEEK', 'TODAY'];
const NET = { sess: null, sessP: null, ok: null, fetching: false, boards: {}, tab: 0, lastFetch: 0, flushing: false, retryT: null, retryN: 0, lastName: null, pend: 0, pidMem: null, submitted: 0 };
function netCfg() { const c = window.KP_CONFIG; return c && c.lootlockerDomain && c.gameKey && c.boards ? c : null; }
function netOn() { return !headless && !!netCfg() && /^https?:$/.test(location.protocol) && !/[?&]nonet\b/.test(location.search); }
function netBase() { return netCfg().lootlockerDomain.replace(/\/*$/, '/'); }
function netMs() { return (netCfg() && netCfg().timeoutMs) || 8000; }
function rndHex(n) { let o = ''; try { const a = new Uint8Array(n); crypto.getRandomValues(a); for (const v of a) o += (v & 255).toString(16).padStart(2, '0'); } catch (e) { while (o.length < n * 2) o += Math.floor(Math.random() * 16).toString(16); } return o; }
function getPid() {
  try { let p = localStorage.getItem(PID_KEY); if (!p || !/^[A-Za-z0-9_-]{8,64}$/.test(p)) { p = 'hj-' + rndHex(12); localStorage.setItem(PID_KEY, p); } return p; }
  catch (e) { return NET.pidMem || (NET.pidMem = 'hj-' + rndHex(12)); }
}
function loadPending() { try { const q = JSON.parse(localStorage.getItem(PEND_KEY)); if (Array.isArray(q)) return q.filter(e => e && typeof e.score === 'number' && typeof e.name === 'string' && Array.isArray(e.boards)).map(e => Object.assign(e, { name: cleanName(e.name) || 'JNK', handle: cleanHandle(e.handle) })); } catch (e) {} return []; }
function savePending(q) { NET.pend = q.length; try { localStorage.setItem(PEND_KEY, JSON.stringify(q.slice(0, 20))); } catch (e) {} }
// fetch with a hard timeout; resolves {status, ok, json}, rejects on network error/timeout
function lootFetch(url, opts, ms) {
  return new Promise((resolve, reject) => {
    let done = false; const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = setTimeout(() => { if (done) return; done = true; try { if (ctl) ctl.abort(); } catch (e) {} reject(Object.assign(new Error('timeout'), { timeout: true })); }, ms);
    fetch(url, Object.assign({}, opts, ctl ? { signal: ctl.signal } : {}))
      .then(r => r.text().then(t => { let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {} return { status: r.status, ok: r.ok, json: j }; }))
      .then(res => { if (done) return; done = true; clearTimeout(to); resolve(res); })
      .catch(err => { if (done) return; done = true; clearTimeout(to); reject(err); });
  });
}
function netSession(force) {
  if (!force && NET.sess) return Promise.resolve(NET.sess);
  if (NET.sessP) return NET.sessP;
  const c = netCfg();
  NET.sessP = lootFetch(netBase() + 'game/v2/session/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ game_key: c.gameKey, game_version: c.gameVersion || '1.0', player_identifier: getPid() }) }, netMs())
    .then(r => {
      if (!r.ok || !r.json || !r.json.session_token) throw Object.assign(new Error('session ' + r.status), { status: r.status });
      NET.sess = { token: r.json.session_token, pid: String(r.json.player_id) }; NET.lastName = typeof r.json.player_name === 'string' ? r.json.player_name : null;
      return NET.sess;
    })
    .then(v => { NET.sessP = null; return v; }, e => { NET.sessP = null; throw e; });
  return NET.sessP;
}
// authenticated call; refreshes the session once on 401/403 and retries
function netApi(method, path, body, retried) {
  let used = null;
  return netSession(false).then(s => { used = s.token; return lootFetch(netBase() + path, { method, headers: { 'Content-Type': 'application/json', 'x-session-token': s.token }, body: body ? JSON.stringify(body) : undefined }, netMs()); })
    .then(r => {
      if ((r.status === 401 || r.status === 403) && !retried) { if (NET.sess && NET.sess.token === used) NET.sess = null; return netSession(false).then(() => netApi(method, path, body, true)); }
      if (!r.ok) { if (r.status >= 500 || r.status === 401 || r.status === 403 || r.status === 429) NET.ok = false; throw Object.assign(new Error('http ' + r.status), { status: r.status }); }
      NET.ok = true; return r.json;
    }, e => { NET.ok = false; throw e; });
}
function permanentErr(e) { const s = e && e.status; return s >= 400 && s < 500 && s !== 401 && s !== 403 && s !== 429 && s !== 408; }
function normItems(j) {
  const a = j && Array.isArray(j.items) ? j.items : [], pid = NET.sess ? NET.sess.pid : null, out = [];
  for (const it of a) {
    const sc = Number(it && it.score); if (!isFinite(sc) || sc < 0) continue;
    const pl = it.player || {}, [nm, hd] = splitName(typeof it.metadata === 'string' && it.metadata.trim() ? it.metadata : pl.name);
    out.push([nm, Math.floor(sc), pid != null && (String(it.member_id) === pid || String(pl.id) === pid), hd]);
  }
  return out.sort((x, y) => y[1] - x[1]).slice(0, 10);
}
function refreshBoards(force) {
  if (!netOn()) return;
  const now = Date.now(), c = netCfg();
  if (NET.fetching || now - NET.lastFetch < (force ? 4000 : 60000)) return;
  NET.fetching = true; NET.lastFetch = now;
  Promise.all(BOARD_KEYS.map(b => netApi('GET', 'game/leaderboards/' + c.boards[b].key + '/list?count=10').then(j => [b, normItems(j)])))
    .then(rs => { for (const [b, rows] of rs) NET.boards[b] = { t: Date.now(), rows }; NET.fetching = false; }, () => { NET.fetching = false; });
}
function scheduleRetry() {
  clearTimeout(NET.retryT); NET.retryN = Math.min(NET.retryN + 1, 5);
  NET.retryT = setTimeout(() => { NET.retryT = null; flushPending(); }, Math.min(300000, 10000 * Math.pow(2, NET.retryN)));
}
function queueSubmit(name, score, handle) {
  if (!netOn() || !(score > 0)) return;
  const q = loadPending(); q.push({ name, score, handle: cleanHandle(handle), ts: Date.now(), boards: BOARD_KEYS.slice(), tries: 0 }); savePending(q.slice(-20));
  NET.retryN = 0; flushPending();
}
function flushPending() {
  if (!netOn() || NET.flushing) return Promise.resolve();
  const q = loadPending(); NET.pend = q.length; if (!q.length) return Promise.resolve();
  const c = netCfg(); NET.flushing = true; clearTimeout(NET.retryT); NET.retryT = null;
  const step = () => {
    const e = q[0]; if (!e) return Promise.resolve();
    const full = joinName(e.name, e.handle);
    const patch = n => netApi('PATCH', 'game/player/name', { name: n }).then(() => { NET.lastName = n; });
    const setName = NET.lastName === full ? Promise.resolve() : patch(full).catch(err => { if (!permanentErr(err)) throw err; if (full !== e.name) return patch(e.name).catch(er2 => { if (!permanentErr(er2)) throw er2; }); });
    return setName.then(() => {
      const next = () => {
        const b = e.boards[0]; if (!b) return Promise.resolve();
        return netApi('POST', 'game/leaderboards/' + c.boards[b].key + '/submit', { score: e.score, member_id: NET.sess.pid, metadata: full })
          .then(() => { e.boards.shift(); savePending(q); return next(); }, err => { if (permanentErr(err)) { e.boards.shift(); savePending(q); return next(); } throw err; });
      };
      return next();
    }).then(() => { q.shift(); NET.submitted++; savePending(q); return step(); });
  };
  return step().then(() => { NET.flushing = false; NET.retryN = 0; refreshBoards(true); setTimeout(() => refreshBoards(true), 4500); /* board reads lag submits by a few seconds */ }, () => {
    NET.flushing = false; if (q[0] && ++q[0].tries > 40) q.shift(); savePending(q); scheduleRetry();
  });
}
function netKick() { if (!netOn()) return; if (!NET.retryT) flushPending(); refreshBoards(false); }
window.addEventListener('online', () => { NET.retryN = 0; NET.lastFetch = 0; if (netOn()) { flushPending(); refreshBoards(true); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && netOn() && NET.pend) flushPending(); });
function weekStartUTC() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * 864e5; }
function dayStartUTC() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
// rows for a tab: online list when reachable, otherwise this device's saved scores
function cloudRows(tab) {
  const me = cloudId(), from = tab === 1 ? weekStartUTC() : tab === 2 ? dayStartUTC() : 0;
  const all = mergeEntries(CLOUD.entries || [], loadCloudPending()).filter(e => tab === 0 || e.t >= from);
  return all.sort((a, b) => b.s - a.s).slice(0, 10).map(e => [e.h ? e.h.toUpperCase().slice(0, 15) : e.n, e.s, e.id.split('-')[0] === me, e.h, e.img]);
}
function boardRows(tab) {
  if (cloudOn()) {
    if (CLOUD.entries) return { src: 'online', rows: cloudRows(tab) };
    if (CLOUD.fetching || CLOUD.ok === null) return { src: 'loading', rows: [] };
  }
  const b = BOARD_KEYS[tab];
  if (netOn() && NET.ok !== false) {
    if (NET.boards[b]) return { src: 'online', rows: NET.boards[b].rows };
    if (NET.fetching || NET.sessP) return { src: 'loading', rows: [] };
  }
  const loc = e => [e[3] ? String(e[3]).toUpperCase() : e[0], e[1], false, e[3] || '', e[4] || ''];
  if (tab === 0) return { src: 'local', rows: HS.map(loc) };
  const from = tab === 1 ? weekStartUTC() : dayStartUTC();
  return { src: 'local', rows: HS.filter(e => e[2] >= from).map(loc) };
}
function qualifiesOnline(score) {
  if (cloudOn()) {
    if (CLOUD.ok === false) return false;
    const rows = cloudRows(0);
    return !CLOUD.entries || rows.length < 10 || score > rows[rows.length - 1][1];
  }
  if (!netOn() || NET.ok === false) return false;
  return BOARD_KEYS.some(b => { const r = NET.boards[b] && NET.boards[b].rows; return r && (r.length < 10 || score > r[r.length - 1][1]); });
}
function bestScore() {
  if (cloudOn() && CLOUD.ok !== false && CLOUD.entries) { const r = cloudRows(0); if (r.length) return r[0][1]; }
  const a = NET.boards.alltime; return netOn() && NET.ok !== false && a && a.rows.length ? a.rows[0][1] : (HS[0] ? HS[0][1] : 0); }
function switchTab(d) { NET.tab = (NET.tab + d + 3) % 3; G.modeT = Math.min(G.modeT, 1); Audio.S.tick(); }
const TAB_X = 65, TAB_W = 150, TAB_GAP = 10;
function tabHit(x, y) { if (y < HUD + 180 || y > HUD + 232 || x < TAB_X - 6 || x > TAB_X + 3 * TAB_W + 2 * TAB_GAP + 6) return -1; return Math.max(0, Math.min(2, Math.floor((x - TAB_X + TAB_GAP / 2) / (TAB_W + TAB_GAP)))); }
const INIT = { letters: [0, 0, 0], pos: 0, newIdx: -1 };
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$!-_ ';
function commitInitials() {
  INIT.name = cleanName(INIT.letters.map(i => ALPHA[i]).join('')) || 'JNK'; INIT.score = Math.floor(G.score);
  if (headless || !document.body) { finishEntry(''); return; }
  G.mode = 'handle'; G.modeT = 0; showHandleUI(); // optional X handle step (real <input>, so phone keyboards open)
}
function finishEntry(handle) {
  const h = cleanHandle(handle);
  const name = h ? h.toUpperCase().slice(0, 15) : (INIT.name || 'KROCCO'), sc = INIT.score || 0;
  HS.push([name, sc, Date.now(), h, PIC.data || '']); HS.sort((a, b) => b[1] - a[1]); HS = HS.slice(0, 10);
  INIT.newIdx = HS.findIndex(e => e[0] === name && e[1] === sc);
  saveScores(HS); G.stats.saved++;
  queueSubmit(name, sc, h);
  cloudSubmit({ id: cloudId() + '-' + rndHex(4), n: name, h, s: sc, t: Date.now(), img: PIC.data || '' });
  PIC.data = '';
  goScores();
}
// ---- X handle entry overlay (DOM built with createElement/textContent only)
const HUI = { el: null, input: null, err: null };
function handleUI() {
  if (HUI.el) return HUI;
  const css = document.createElement('style');
  css.textContent = `#hjHandle{position:fixed;z-index:20;display:none;flex-direction:column;align-items:stretch;gap:.7em;box-sizing:border-box;font-family:"Krocco Round","Arial Black",Impact,sans-serif;color:#ccff00}
#hjHandle .hjh-row{display:flex;align-items:center;border:3px solid #ccff00;background:#050605;padding:.15em .6em;box-shadow:0 0 14px rgba(204,255,0,.35)}
#hjHandle .hjh-at{font-size:1.7em;margin-right:.15em}
#hjHandle input{flex:1;min-width:0;background:transparent;border:0;outline:0;color:#ccff00;font-family:"Krocco Round","Space Grotesk",system-ui,sans-serif;caret-color:#ccff00;padding:.45em 0;letter-spacing:0}
#hjHandle input::placeholder{color:#55642f}
#hjHandle .hjh-btns{display:flex;gap:.8em}
#hjHandle button{flex:1;font:inherit;font-size:1.3em;padding:.55em 0;cursor:pointer;background:#050605;color:#ccff00;border:3px solid #ccff00;touch-action:manipulation}
#hjHandle button.hjh-save{background:#ccff00;color:#050605}
#hjHandle .hjh-err{min-height:1.1em;font-size:.85em;color:#ff4d3d;text-align:center}
#hjHandle button:focus-visible,#hjHandle input:focus-visible{outline:2px dashed #fff;outline-offset:3px}
#hjHandle .hjh-pic{display:flex;align-items:center;gap:.7em;border:2px dashed rgba(185,242,106,.6);background:rgba(4,18,15,.92);padding:.45em .6em}
#hjHandle .hjh-thumb{width:3.2em;height:3.2em;flex:none;border-radius:50%;border:2px solid #b9f26a;background:#0b2a22 center/cover no-repeat;display:flex;align-items:center;justify-content:center;color:#6fae3c;font-size:1em;overflow:hidden}
#hjHandle .hjh-picbtns{display:flex;flex-direction:column;gap:.35em;flex:1;min-width:0}
#hjHandle .hjh-picbtns button{font-size:.95em;padding:.4em 0}
#hjHandle .hjh-note{font-size:.72em;color:#9fc7a8;text-align:center;font-family:system-ui,sans-serif}
#hjHandle button.hjh-clear{border-color:#9fc7a8;color:#9fc7a8}`;

  document.head.appendChild(css);
  const el = document.createElement('div'); el.id = 'hjHandle'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Add your X handle (optional)');
  const row = document.createElement('label'); row.className = 'hjh-row';
  const at = document.createElement('span'); at.className = 'hjh-at'; at.textContent = '@';
  const input = document.createElement('input');
  input.type = 'text'; input.maxLength = 16; input.placeholder = 'yourhandle'; input.autocomplete = 'off'; input.spellcheck = false; input.name = 'xhandle';
  input.setAttribute('autocapitalize', 'none'); input.setAttribute('autocorrect', 'off'); input.setAttribute('enterkeyhint', 'done'); input.setAttribute('aria-label', 'X handle (optional)');
  const err = document.createElement('div'); err.className = 'hjh-err'; err.setAttribute('aria-live', 'polite');
  const btns = document.createElement('div'); btns.className = 'hjh-btns';
  const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'hjh-skip'; skip.textContent = 'SKIP';
  const save = document.createElement('button'); save.type = 'button'; save.className = 'hjh-save'; save.textContent = 'SAVE';
  // Krocco picture picker (optional): resized on this device to a tiny thumbnail
  const pic = document.createElement('div'); pic.className = 'hjh-pic';
  const thumb = document.createElement('div'); thumb.className = 'hjh-thumb'; thumb.textContent = '🐊'; thumb.setAttribute('aria-hidden', 'true');
  const picBtns = document.createElement('div'); picBtns.className = 'hjh-picbtns';
  const pick = document.createElement('button'); pick.type = 'button'; pick.className = 'hjh-pick'; pick.textContent = 'ADD YOUR KROCCO PIC';
  const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'hjh-clear'; clear.textContent = 'REMOVE PIC'; clear.style.display = 'none';
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*'; file.style.display = 'none'; file.setAttribute('aria-label', 'Choose a picture of your Krocco');
  picBtns.append(pick, clear); pic.append(thumb, picBtns, file);
  const note = document.createElement('div'); note.className = 'hjh-note'; note.textContent = 'Your picture is shrunk to a tiny thumbnail and shown next to your handle.';
  row.append(at, input); btns.append(skip, save); el.append(row, pic, note, err, btns); document.body.appendChild(el);
  const paintThumb = () => { if (PIC.data) { thumb.style.backgroundImage = `url("${PIC.data}")`; thumb.textContent = ''; clear.style.display = ''; pick.textContent = 'CHANGE KROCCO PIC'; } else { thumb.style.backgroundImage = ''; thumb.textContent = '🐊'; clear.style.display = 'none'; pick.textContent = 'ADD YOUR KROCCO PIC'; } };
  pick.addEventListener('click', () => { try { file.value = ''; } catch (e) {} file.click(); });
  clear.addEventListener('click', () => { PIC.data = ''; paintThumb(); });
  file.addEventListener('change', () => {
    const f = file.files && file.files[0]; if (!f) return;
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name || '')) { err.textContent = 'PLEASE PICK AN IMAGE'; return; }
    if (f.size > 25 * 1024 * 1024) { err.textContent = 'IMAGE TOO LARGE (MAX 25 MB)'; return; }
    PIC.busy = true; note.textContent = 'Shrinking your Krocco…';
    makeThumb(f).then(d => { PIC.data = d; PIC.busy = false; err.textContent = ''; note.textContent = 'Your picture is shrunk to a tiny thumbnail and shown next to your handle.'; paintThumb(); },
      () => { PIC.busy = false; err.textContent = 'COULD NOT READ THAT IMAGE'; note.textContent = 'Try a JPG, PNG or WEBP picture.'; });
  });
  [pick, clear].forEach(b => b.addEventListener('keydown', e => e.stopPropagation()));
  input.addEventListener('input', () => { const c = input.value.replace(/^@+/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 15); if (c !== input.value) input.value = c; err.textContent = ''; G.modeT = 0; });
  input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); submitHandle(true); } else if (e.key === 'Escape') { e.preventDefault(); submitHandle(false); } });
  save.addEventListener('click', () => submitHandle(true)); skip.addEventListener('click', () => submitHandle(false));
  [save, skip].forEach(b => b.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') submitHandle(false); }));
  Object.assign(HUI, { el, input, err, save, skip, paintThumb }); return HUI;
}
function placeHandleUI() {
  if (!HUI.el || HUI.el.style.display === 'none') return;
  const r = canvas.getBoundingClientRect();
  Object.assign(HUI.el.style, { left: (r.left + 80 * VS) + 'px', top: (r.top + (HUD + 410) * VS) + 'px', width: ((LW - 160) * VS) + 'px', fontSize: Math.max(11, 17 * VS) + 'px' });
  HUI.input.style.fontSize = Math.max(16, 24 * VS) + 'px'; // >=16px so iOS does not zoom
}
function showHandleUI() {
  const ui = handleUI(); ui.input.value = storedHandle(); ui.err.textContent = ''; PIC.data = ''; PIC.busy = false; if (ui.paintThumb) ui.paintThumb(); ui.el.style.display = 'flex'; placeHandleUI();
  try { ui.input.focus({ preventScroll: true }); if (ui.input.value) ui.input.select(); } catch (e) {}
}
function hideHandleUI() { if (HUI.el) { HUI.el.style.display = 'none'; try { HUI.input.blur(); } catch (e) {} } try { canvas.focus({ preventScroll: true }); } catch (e) {} }
function submitHandle(save) {
  if (G.mode !== 'handle') return;
  if (PIC.busy) { setTimeout(() => submitHandle(save), 150); return; }
  let h = '';
  if (save && HUI.input) {
    const raw = HUI.input.value.trim().replace(/^@+/, '');
    if (raw && !HANDLE_RE.test(raw)) { HUI.err.textContent = 'LETTERS, NUMBERS AND _ ONLY · MAX 15'; return; }
    h = raw; if (h) try { localStorage.setItem(HANDLE_KEY, h); } catch (e) {}
  }
  hideHandleUI(); Audio.S.tick(); finishEntry(h);
}
function drawHandle() {
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.82)'; ctx.fillRect(0, HUD, LW, TH); panel(HUD + 180, 560);
  ctx.textAlign = 'center'; graffiti(ctx, 'NEW HIGH SCORE', LW / 2, HUD + 250, 44, -0.04, LIME, 1, 5, seeded(3), 500);
  ctx.font = `30px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(fmt(INIT.score || 0), LW / 2, HUD + 305);
  fitFont(ctx, 'ADD YOUR X HANDLE + KROCCO', 24, 480); ctx.fillStyle = LIME; ctx.fillText('ADD YOUR X HANDLE + KROCCO', LW / 2, HUD + 355);
  fitFont(ctx, 'OPTIONAL · SHOW YOUR KROCCO TOO', 13, 480); ctx.fillStyle = '#8a9678'; ctx.fillText('OPTIONAL · SHOW YOUR KROCCO TOO', LW / 2, HUD + 382);
  ctx.font = `12px ${FONT}`; ctx.fillStyle = '#5f6955'; ctx.fillText(isTouch ? 'TAP SAVE OR SKIP' : 'ENTER = SAVE · ESC = SKIP', LW / 2, HUD + 700);
  ctx.restore();
}
// clickable @handles on the boards (rects in logical coords, rebuilt every frame the board is drawn)
const HANDLE_HITS = []; let pendingLink = null;
function handleHit(x, y) { if (G.mode !== 'scores' && G.mode !== 'attract') return null; for (const r of HANDLE_HITS) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.handle; return null; }
function openX(h) { const u = xUrl(h); if (!u) return; try { window.open(u, '_blank', 'noopener,noreferrer'); } catch (e) {} }
function goScores() { G.menuBoard = false; G.mode = 'scores'; G.modeT = 0; NET.tab = 0; refreshBoards(true); }

// ---------------------------------------------------------------- game flow
function startGame() {
  Audio.init(); Audio.S.start(); netKick();
  nudgeResetBall(); rivalReset(); FX.lights = []; FX.cut = null; HITSTOP.left = 0;
  newGameState(); G.mode = 'play'; G.modeT = 0; G.stats.games++;
  FX.callouts = []; FX.pops = [];
  v3StartGame();
  v4StartGame();
  startBall(true);
  callout('THE SWAMP IS OPEN', CHARS[CREW.sel].nick + ' · ' + PERKS[CREW.sel].short, CHARS[CREW.sel].color, 1.05);
}
function startBall(first) {
  G.balls = []; serveBall(); G.ballSave = 10; G.ballStartScore = G.score; G.ballJrok = 0;
  G.level = 1; G.levelJrok = 0; G.bonusX = 1; G.storm = 0;
  G.skill.lane = Math.floor(Math.random() * 4); G.skill.t = 0;
  plunge = { held: false, p: 0, auto: 0 }; G.stats.ballsPlayed++; nudgeResetBall(); v3StartBall();
  if (!first) callout(`BALL ${G.ballNum}`, 'TAKE IT EASY, HOMIE', LIME, 1.6);
}
function drainBall(b) {
  b.state = 'gone'; G.stats.drains++;
  const live = G.balls.filter(x => x.state !== 'gone').length;
  if (G.ballSave > 0) {
    G.serveQueue++; G.serveT = 0.6; callout('BALL SAVED', 'SWAMP CALM', LIME, 1.4); Audio.S.save(); return;
  }
  if (live + G.serveQueue >= 2) { return; }
  if (live + G.serveQueue === 1) { endMultiball(); return; }
  // ball over
  endMultiball(); if (G.md) { G.md = null; }
  Audio.S.drain(); shake(8); flash(DANGER, 0.3);
  const raw = (G.ballJrok * 2500 + G.clockIns * 25000 + G.hoodDone * 50000) * G.bonusX;
  const fee = Math.round(raw * 0.02);
  G.bonus = { raw, fee, t: 0, dur: 3.2, given: false, x: G.bonusX };
  G.mode = 'bonus'; G.modeT = 0;
  G.pipes = { gold: false, diamond: false }; G.rocks = [];
}
function finishBonus() {
  if (!G.bonus.given) { G.score += G.bonus.raw - G.bonus.fee; G.bonus.given = true; }
  if (G.extra > 0) { G.extra--; G.mode = 'play'; startBall(); callout('SHOOT AGAIN', 'ONE MORE, HOMIE', GOLD); return; }
  if (G.ballNum < G.ballsPerGame) { G.ballNum++; G.mode = 'play'; startBall(); return; }
  gameOver();
}
function gameOver() {
  Audio.S.gameover(); G.balls = []; (G.stats.scores = G.stats.scores || []).push(Math.floor(G.score));
  G.lastScore = G.score; RUN.score = Math.max(RUN.score, Math.floor(G.score)); RUN.jrok = Math.max(RUN.jrok, G.jrok); dailyCheck(); CARD.preview = false;
  if (qualifies(G.score)) { INIT.name = 'KROCCO'; INIT.score = Math.floor(G.score); INIT.letters = [0, 0, 0]; INIT.pos = 0; if (headless || !document.body) { finishEntry(''); } else { G.mode = 'handle'; G.modeT = 0; showHandleUI(); } }
  else goScores();
}


// ---------------------------------------------------------------- Krocco global board with Krocco pictures (MantleDB public JSON store)
// Scores + X handles + tiny Krocco thumbnails live in one public JSON document that any browser can read and
// update without signing in. Entries are merged (read -> merge -> write -> verify), queued locally when offline,
// and the game always falls back to this device's own list if the network is down.
const PIC = { data: '', busy: false };
function makeThumb(file) {
  const SIZE = 64;
  const draw = (src, w, h) => {
    const c = document.createElement('canvas'); c.width = SIZE; c.height = SIZE; const g = c.getContext('2d');
    const side = Math.min(w, h), sx = (w - side) / 2, sy = Math.max(0, (h - side) * 0.3); // slight top bias keeps faces in frame
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.fillStyle = '#0b2a22'; g.fillRect(0, 0, SIZE, SIZE);
    g.drawImage(src, sx, sy, side, side, 0, 0, SIZE, SIZE);
    let d = '';
    for (const q of [0.72, 0.6, 0.5, 0.4, 0.3]) { d = c.toDataURL('image/jpeg', q); if (d.length <= 6000) break; }
    if (!IMG_RE.test(d)) throw new Error('thumb');
    return d;
  };
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file)).then(bm => { try { return draw(bm, bm.width, bm.height); } finally { if (bm.close) bm.close(); } }).catch(() => viaImg(file, draw));
  }
  return viaImg(file, draw);
}
function viaImg(file, draw) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { try { res(draw(im, im.naturalWidth, im.naturalHeight)); } catch (e) { rej(e); } URL.revokeObjectURL(u); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); };
    im.src = u;
  });
}
const CLOUD_KEY = 'krocco_pinball_cloud_pending_v1', CLOUD_ID_KEY = 'krocco_pinball_cloud_id_v1';
const CLOUD = { entries: null, t: 0, fetching: false, ok: null, flushing: false, retryT: null, retryN: 0, pend: 0, lastErr: '' };
function cloudCfg() { const c = window.KP_CONFIG; return c && typeof c.cloudUrl === 'string' && /^https:\/\//.test(c.cloudUrl) ? c : null; }
function cloudOn() { return !headless && !!cloudCfg() && /^https?:$/.test(location.protocol) && !/[?&]nonet\b/.test(location.search); }
function cloudId() { try { let p = localStorage.getItem(CLOUD_ID_KEY); if (!p || !/^[a-z0-9]{8,32}$/.test(p)) { p = rndHex(8); localStorage.setItem(CLOUD_ID_KEY, p); } return p; } catch (e) { return NET.pidMem || (NET.pidMem = rndHex(8)); } }
const IMG_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/=]+$/;
function cleanImg(s) { return typeof s === 'string' && s.length <= 9000 && IMG_RE.test(s) ? s : ''; }
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const s = Math.floor(Number(e.s)); if (!isFinite(s) || s <= 0 || s > 1e12) return null;
  const id = typeof e.id === 'string' && /^[a-z0-9-]{4,40}$/.test(e.id) ? e.id : '';
  if (!id) return null;
  const t = Number(e.t); 
  return { id, n: cleanName(e.n, 15) || 'KROCCO', h: cleanHandle(e.h), s, t: isFinite(t) && t > 0 ? t : 0, img: cleanImg(e.img) };
}
function mergeEntries(a, b) {
  const m = new Map();
  for (const e of [...(a || []), ...(b || [])]) { const c = cleanEntry(e); if (!c) continue; const p = m.get(c.id); if (!p || c.s > p.s) m.set(c.id, c); }
  const all = [...m.values()].sort((x, y) => y.s - x.s);
  // keep the top 60 all-time plus anything from the last 8 days, capped at 120 entries
  const recent = Date.now() - 8 * 864e5, keep = [];
  all.forEach((e, i) => { if (i < 60 || e.t >= recent) keep.push(e); });
  return keep.slice(0, 120);
}
function cloudFetch(method, body) {
  const c = cloudCfg();
  return lootFetch(c.cloudUrl, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }, c.timeoutMs || 9000)
    .then(r => { if (r.status === 404) return { entries: [] }; if (!r.ok) throw Object.assign(new Error('cloud ' + r.status), { status: r.status }); return r.json || { entries: [] }; });
}
function cloudRefresh(force) {
  if (!cloudOn()) return Promise.resolve();
  const now = Date.now();
  if (CLOUD.fetching || now - CLOUD.t < (force ? 3000 : 45000)) return Promise.resolve();
  CLOUD.fetching = true; CLOUD.t = now;
  return cloudFetch('GET').then(j => { CLOUD.entries = mergeEntries(j && j.entries, loadCloudPending()); CLOUD.ok = true; CLOUD.fetching = false; kpSaveBoardCache(j && j.entries); }, e => { CLOUD.ok = false; CLOUD.fetching = false; CLOUD.lastErr = String(e && e.message || e); });
}
function loadCloudPending() { try { const q = JSON.parse(localStorage.getItem(CLOUD_KEY)); return Array.isArray(q) ? q.map(cleanEntry).filter(Boolean) : []; } catch (e) { return []; } }
function saveCloudPending(q) { CLOUD.pend = q.length; try { localStorage.setItem(CLOUD_KEY, JSON.stringify(q.slice(0, 20))); } catch (e) {} }
function cloudScheduleRetry() {
  clearTimeout(CLOUD.retryT); CLOUD.retryN = Math.min(CLOUD.retryN + 1, 5);
  CLOUD.retryT = setTimeout(() => { CLOUD.retryT = null; cloudFlush(); }, Math.min(300000, 8000 * Math.pow(2, CLOUD.retryN)));
}
function cloudFlush() {
  if (!cloudOn() || CLOUD.flushing) return Promise.resolve();
  let q = loadCloudPending(); CLOUD.pend = q.length; if (!q.length) return Promise.resolve();
  CLOUD.flushing = true;
  CLOUD.saveState = 'saving';
  const attempt = (n) => cloudFetch('GET').then(j => {
    if (!j || (j.entries != null && !Array.isArray(j.entries))) throw new Error('bad board');
    const remote = (j && Array.isArray(j.entries)) ? j.entries : [];
    const merged = kp6UnionForWrite(remote, q);
    const remoteIds = new Set(remote.map(e => e && e.id));
    const already = q.every(e => remoteIds.has(e.id));
    const write = already ? Promise.resolve() : cloudFetch('POST', { v: 1, entries: merged });
    return write.then(() => new Promise(res => setTimeout(res, 600 + Math.random() * 500))).then(() => cloudFetch('GET')).then(j2 => {
      const ids = new Set(((j2 && j2.entries) || []).map(e => e && e.id));
      const missing = q.filter(e => !ids.has(e.id));
      CLOUD.entries = mergeEntries(j2 && j2.entries, []); CLOUD.ok = true;
      if (missing.length) {
        if (n < 6) return new Promise(res => setTimeout(res, Math.min(8000, 500 * Math.pow(2, n)) + Math.random() * 700)).then(() => attempt(n + 1));
        throw new Error('not verified');
      }
      const done = new Set(q.map(e => e.id));
      saveCloudPending(loadCloudPending().filter(e => !done.has(e.id)));
      CLOUD.saveState = 'saved'; CLOUD.savedAt = Date.now();
      CLOUD.lastVerified = [...done];
      setTimeout(() => kpCloudRecheck(q), 4000 + Math.random() * 2000);
    });
  });
  return attempt(0).then(() => { CLOUD.flushing = false; CLOUD.retryN = 0; if (loadCloudPending().length) cloudScheduleRetry(); }, e => { CLOUD.flushing = false; CLOUD.ok = false; CLOUD.saveState = 'retry'; CLOUD.lastErr = String(e && e.message || e); cloudScheduleRetry(); });
}
// late-overwrite guard: another player's simultaneous write can land after our verification; if our entry vanished, queue it again
function kpCloudRecheck(q) {
  if (!cloudOn() || !q || !q.length) return;
  cloudFetch('GET').then(j => {
    const ids = new Set(((j && j.entries) || []).map(e => e && e.id));
    const lost = q.filter(e => !ids.has(e.id));
    if (!lost.length) return;
    const pend = loadCloudPending();
    for (const e of lost) if (!pend.some(p => p.id === e.id)) pend.push(e);
    saveCloudPending(pend);
    CLOUD.saveState = 'retry';
    cloudFlush();
  }).catch(() => {});
}
function cloudSubmit(entry) {
  const c = cleanEntry(entry); if (!c || !cloudOn()) return;
  const q = loadCloudPending(); q.push(c); saveCloudPending(q);
  CLOUD.entries = mergeEntries(CLOUD.entries, [c]);
  CLOUD.retryN = 0; CLOUD.saveState = 'saving'; CLOUD.myLastId = c.id; cloudFlush();
}
window.addEventListener('pagehide', () => { if (cloudOn() && loadCloudPending().length) { CLOUD.flushing = false; cloudFlush(); } });
function cloudKick() { if (!cloudOn()) return; if (!CLOUD.retryT) cloudFlush(); cloudRefresh(false); }
window.addEventListener('online', () => { CLOUD.retryN = 0; CLOUD.t = 0; if (cloudOn()) { cloudFlush(); cloudRefresh(true); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && cloudOn()) { if (CLOUD.pend) cloudFlush(); cloudRefresh(false); } });
// thumbnail cache for drawing
const THUMBS = new Map();
function thumbImage(src) {
  if (!src) return null;
  let im = THUMBS.get(src);
  if (im === undefined) { im = new Image(); im.src = src; THUMBS.set(src, im); if (THUMBS.size > 200) THUMBS.delete(THUMBS.keys().next().value); }
  return im && im.complete && im.naturalWidth ? im : null;
}


// ---------------------------------------------------------------- anti-stuck watchdog
function watchdog(b, dt) {
  if (b.state !== 'play') { b.hist.length = 0; b.longHist.length = 0; b.stuckT = 0; return; }
  // never-escape safety net
  if (!isFinite(b.x) || !isFinite(b.y) || !isFinite(b.vx) || !isFinite(b.vy)) { G.stats.nan++; teleport(b); return; }
  if (b.y > TH + 10 && b.x < 541) { if (G.acid) acidRespawn(b); else drainBall(b); return; }
  if (b.x < 0 || b.x > LW || b.y < -40 || b.y > TH + 60) { G.stats.oob++; teleport(b); return; }
  if (inShooter(b) && b.y > 990) { // resting on the plunger is legit; auto-plunge after a while
    b.waitT += dt; b.stuckT = 0; b.hist.length = 0;
    const limit = (G.multiball || G.serveQueue || b.autoServe) ? 0.7 : 9;
    if (b.waitT > limit && !plunge.held) { if (launch(rand(0.75, 1))) { if (limit > 1) callout('TAKE IT EASY, HOMIE', 'AUTO PLUNGE', LIME, 1.1); } }
    return;
  }
  b.waitT = 0;
  b.histT += dt;
  if (b.histT >= 0.1) {
    b.histT = 0; b.hist.push([b.x, b.y]); if (b.hist.length > 30) b.hist.shift();
    b.longHist.push([b.x, b.y]); if (b.longHist.length > 100) b.longHist.shift();
  }
  // cradled on a held flipper is a player choice, not a stuck ball (but cap it at 12s)
  // ball being worked by a held/moving flipper (cradle, post pass, juggling) is player control, not stuck
  const cradled = G.time - b.lastFlip < 0.6 || T.flippers.some(f => G.time - (f.lastHeld || -99) < 0.6 && Math.hypot(b.x - f.px, b.y - f.py) < 90);
  const box = h => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of h) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return Math.max(x1 - x0, y1 - y0); };
  let stuck = '';
  if (b.hist.length >= 28 && box(b.hist) < 28 && !cradled) stuck = 'still';            // ~3 s in a tiny area
  b.cradleT = cradled && b.hist.length >= 10 && box(b.hist.slice(-10)) < 40 ? (b.cradleT || 0) + dt : 0;
  if (b.cradleT > 15) stuck = 'afk-cradle';                                                  // AFK cradle cap
  if (b.longHist.length >= 100 && box(b.longHist) < 90 && !cradled) stuck = 'circling';   // ~10 s circling a small zone
  // measure (for tests): continuous time in small area
  if (b.hist.length >= 5) { const bx = box(b.hist.slice(-5)); b.stuckT = (bx < 6 && !cradled) ? b.stuckT + dt : 0; G.stats.maxStuck = Math.max(G.stats.maxStuck, b.stuckT); }
  if (stuck) unstick(b, stuck);
}
function unstick(b, why = '') {
  G.stats.kicks++; (G.stats.kickAt = G.stats.kickAt || []).push([Math.round(b.x), Math.round(b.y), why, T.flippers.map(f => (f.held ? 'H' : 'r') + f.a.toFixed(2)).join('|'), +(G.time - b.lastFlip).toFixed(2)]);
  if (G.time - b.lastKick < 8) b.kicks++; else b.kicks = 1;
  b.lastKick = G.time; b.hist.length = 0; b.longHist.length = 0; b.stuckT = 0;
  if (b.kicks >= 3) { teleport(b); return; }
  b.vx = rand(-420, 420) + (b.x < 280 ? 200 : -200); b.vy = -rand(900, 1300);
  shake(8); burst(b.x, b.y, LIME, 16); callout('MOON RISE. SWAMP CALM.', 'BALL KICKED LOOSE', LIME, 1.2);
}
function teleport(b) {
  G.stats.teleports++;
  b.x = SAFE_SPOT.x + rand(-30, 30); b.y = SAFE_SPOT.y; b.vx = rand(-150, 150); b.vy = -rand(200, 500);
  b.state = 'play'; b.kicks = 0; b.hist.length = 0; b.longHist.length = 0; b.ramp = null;
  burst(b.x, b.y, CYAN, 20);
}

// ---------------------------------------------------------------- per-tick update
function update(dt) {
  G.time += dt;
  if (G.mode !== 'play') return;
  // input → flippers
  const prevHeld = T.flippers.map(f => f.held);
  T.flippers[0].held = !NUDGE.tilt && (keys.left || touch.left || (bot && botState.flip[0]));
  T.flippers[1].held = !NUDGE.tilt && (keys.right || touch.right || (bot && botState.flip[1]));
  if (T.mini) { const mh = !G.acid && T.flippers[T.mini.upperLeft ? 0 : 1].held; if (mh && !T.mini.held) Audio.S.miniflip(); T.mini.held = mh; }
  T.flippers.forEach(f => { if (f.held) f.lastHeld = G.time; });
  T.flippers.forEach((f, i) => { if (f.held && !prevHeld[i]) { Audio.S.flipper(i); if (!G.acid) { G.laneSpin++; rotateLanes(i === 0 ? -1 : 1); } } });
  nudgeUpdate(dt);
  if (G.acid) { acidUpdate(dt); if (bot) botThink(dt); rivalUpdate(); challengeUpdate(); return; } // main table state is frozen while tripping
  // plunger
  const pHeld = keys.plunge || touch.plunge || (bot && botState.plunge);
  if (pHeld) {
    if (!plunge.held) { PLUNGE.downT = 0; if (shooterBall()) Audio.S.pull(0); }
    plunge.held = true; PLUNGE.downT += dt;
    const before = plunge.p;
    plunge.p = Math.min(1, plunge.p + dt * 1.1);
    if (PLUNGE.dragId !== null && PLUNGE.dragged) plunge.p = Math.max(plunge.p, PLUNGE.dragP);
    if (shooterBall()) { Audio.S.spring(plunge.p); if (Math.floor(before * 4) !== Math.floor(plunge.p * 4)) Audio.S.pull(plunge.p); }
  } else if (plunge.held) {
    plunge.held = false;
    const tap = PLUNGE.downT < 0.18 && !(PLUNGE.dragged);
    if (shooterBall()) plungerRelease(plunge.p, tap); else launch(plunge.p);
    plunge.p = 0; PLUNGE.dragged = false; PLUNGE.dragId = null;
  }
  // serve queued balls (multiball / ball save) one at a time
  if (G.serveQueue > 0) { G.serveT -= dt; if (G.serveT <= 0 && !laneBusy()) { serveBall(); G.balls[G.balls.length - 1].autoServe = true; G.serveQueue--; G.serveT = 0.9; } }
  physicsTick();
  // ramps (scripted wireform ride) and saucer holds
  for (const b of G.balls) {
    if (b.state === 'ramp') {
      const r = b.ramp; r.t += dt / r.dur;
      const p = pathPoint(r.path, Math.min(1, r.t)); b.x = p[0]; b.y = p[1];
      if (!headless && Math.random() < 0.5) burst(b.x, b.y, LIME, 1, 60);
      if (r.t >= 1) { const e = r.path[r.path.length - 1]; b.x = e[0]; b.y = e[1]; b.vx = 0; b.vy = 380; b.state = 'play'; b.ramp = null; b.hist.length = 0; }
    } else if (b.state === 'held') {
      b.held += dt;
      if (b.held >= (b.holdFor || 1.1)) {
        b.state = 'play'; b.x = SAUCER.x; b.y = SAUCER.y - 4;
        const side = Math.random() < 0.5 ? -1 : 1; b.vx = side * rand(300, 420); b.vy = -rand(250, 480);
        Audio.S.thump(); shake(5); b.hist.length = 0; b.ejectT = G.time;
      }
    }
    watchdog(b, dt);
  }
  G.balls = G.balls.filter(b => b.state !== 'gone');
  // timers
  if (G.ballSave > 0) G.ballSave = Math.max(0, G.ballSave - dt);
  if (G.skill.t > 0) G.skill.t -= dt;
  if (G.combo.t > 0 && !(typeof OD !== 'undefined' && OD.active && CREW.sel === 1)) G.combo.t -= dt;
  for (const c of T.circs) { c.cool = Math.max(0, c.cool - dt); c.flash = Math.max(0, c.flash - dt * 4); }
  for (const s of T.segs) if (s.cool) s.cool = Math.max(0, s.cool - dt);
  T.slings.forEach(s => s.flash = Math.max(0, s.flash - dt * 5));
  if (G.dropReset > 0) { G.dropReset -= dt; if (G.dropReset <= 0) { G.drops = [false, false, false, false]; T.drops.forEach(d => d.on = true); } }
  if (G.storm > 0) { G.storm -= dt; }
  G.rockT -= dt; if (G.rockT <= 0) { spawnRock(); G.rockT = G.storm > 0 ? 0.35 : (G.md && G.md.id === 2 ? 0.8 : rand(2.5, 4.5)); }
  for (const r of G.rocks) { r.t += dt; if (r.t > r.life) r.got = true; }
  G.rocks = G.rocks.filter(r => !r.got);
  if (G.md) {
    G.md.t -= dt;
    if (G.md.id === 1) { G.ghost.t += dt; if (G.ghost.t > 3.5) { G.ghost.t = 0; pickGhost(); } }
    if (G.md && G.md.t <= 0) { callout('TIME UP', `${CHARS[G.md.id].mode} — RE-LIGHT IT`, DANGER, 1.6); const wasSmoke = G.md.id === 4; G.md = null; endMode(); if (wasSmoke && G.multiball && G.mbKind === 'smoke') G.mbKind = 'smoke-done'; }
  }
  if (G.wizard) { G.wizT -= dt; if (G.wizT <= 0) { G.wizard = false; G.mbKind = 'assemble'; callout('CROWN NAMED', 'IT LASTS UNTIL THE NEXT DAWN', GOLD); } }
  // safety: multiball flag but only one ball and nothing queued → end it cleanly
  if (G.multiball && G.serveQueue === 0 && G.balls.filter(b => b.state !== 'gone').length <= 1 && G.time - (G.mbStartT || 0) > 3) endMultiball();
  if (G.balls.length === 0 && G.serveQueue === 0 && G.mode === 'play') { // should never happen; recover
    serveBall();
  }
  if (G.score >= G.acidNext) tryAcid();
  rivalUpdate(); challengeUpdate();
  v3Update(dt);
  if (typeof v4Update === 'function') v4Update(dt);
  if (bot) botThink(dt);
}
function rotateLanes(dir) { // lane change: flippers rotate lit H-O-O-D lanes
  const l = G.lanes; if (dir > 0) l.unshift(l.pop()); else l.push(l.shift());
  G.skill.lane = (G.skill.lane + (dir > 0 ? 1 : 3)) % 4;
}
function pathPoint(path, t) {
  // arc-length param
  if (!path.cum) { let s = 0; path.cum = [0]; for (let i = 1; i < path.length; i++) { s += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); path.cum.push(s); } path.total = s; }
  const d = t * path.total; let i = 1; while (i < path.length - 1 && path.cum[i] < d) i++;
  const s0 = path.cum[i - 1], s1 = path.cum[i], k = (d - s0) / (s1 - s0 || 1);
  return [lerp(path[i - 1][0], path[i][0], k), lerp(path[i - 1][1], path[i][1], k)];
}

// ---------------------------------------------------------------- autoplay bot (attract mode + soak tests)
function botThink(dt) {
  for (let s = 0; s < 2 && !botState.noflip; s++) {
    if (botState.flipT[s] > 0) { botState.flipT[s] -= dt; if (botState.flipT[s] <= 0) botState.flip[s] = false; continue; }
    const f = T.flippers[s];
    const want = G.balls.some(b => b.state === 'play' && b.y > 905 && b.y < 1010 && b.vy > -50 &&
      (s === 0 ? (b.x > 150 && b.x < 280) : (b.x > 280 && b.x < 410)) && Math.hypot(b.x - f.px, b.y - f.py) < 95);
    if (want && Math.random() < (botState.skill || 0.55)) { botState.flip[s] = true; botState.flipT[s] = rand(0.12, 0.3); }
    else if (Math.random() < 0.004) { botState.flip[s] = true; botState.flipT[s] = rand(0.05, 0.4); }
  }
  if (shooterBall() && !botState.plunge) { botState.plungeT += dt; if (botState.plungeT > 0.5) { botState.plunge = true; botState.plungeHold = rand(0.1, 1.0); } }
  if (botState.plunge) { botState.plungeHold -= dt; if (botState.plungeHold <= 0) { botState.plunge = false; botState.plungeT = 0; } }
}
botState.flip = [false, false];

// ---------------------------------------------------------------- rendering
const canvas = document.getElementById('game');
let ctx = canvas.getContext('2d');
let VS = 1, VX = 0, VY = 0, DPR = 1; // view scale / offset (css px) for logical coords
let staticLayer = null, hudLayer = null, dotLayer = null, bgLayer = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, (typeof KP4 !== 'undefined' && KP4.lowPower) ? 1 : 2);
  const w = window.innerWidth, h = window.innerHeight;
  VS = Math.min(w / LW, h / LH); const cw = Math.floor(LW * VS), ch = Math.floor(LH * VS);
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  canvas.width = Math.floor(cw * DPR); canvas.height = Math.floor(ch * DPR);
  const r = canvas.getBoundingClientRect(); VX = r.left; VY = r.top;
  if (IMG.logo !== undefined) buildStatic();
}
function mkLayer(w, h, scale) { const c = document.createElement('canvas'); c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale); const x = c.getContext('2d'); x.scale(scale, scale); return [c, x]; }
function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

function drip(x2, x, y, len, w, color) {
  x2.fillStyle = color; x2.beginPath(); x2.moveTo(x - w / 2, y); x2.lineTo(x - w / 2, y + len); x2.arc(x, y + len, w / 2, Math.PI, 0, true); x2.lineTo(x + w / 2, y); x2.fill();
}
function graffiti(x2, text, x, y, size, rot, color, alpha, drips, R, maxW = 540) {
  x2.save(); x2.translate(x, y); x2.rotate(rot); x2.globalAlpha = alpha;
  x2.font = `${size}px ${FONT}`; const mw = x2.measureText(text).width; if (mw > maxW) { size = Math.floor(size * maxW / mw); x2.font = `${size}px ${FONT}`; } x2.textAlign = 'center'; x2.textBaseline = 'middle';
  x2.lineJoin = 'round'; x2.lineWidth = size * 0.16; x2.strokeStyle = 'rgba(0,0,0,0.9)'; x2.strokeText(text, 0, 0);
  x2.fillStyle = color; x2.fillText(text, 0, 0);
  if (drips) { const w = x2.measureText(text).width; for (let i = 0; i < drips; i++) drip(x2, 0, -w / 2 + R() * w, size * 0.25, size * (0.2 + R() * 0.8), size * 0.06 + R() * size * 0.05, color); }
  x2.restore();
}
function splat(x2, x, y, r, color, R) {
  x2.fillStyle = color; x2.beginPath(); x2.arc(x, y, r, 0, Math.PI * 2); x2.fill();
  for (let i = 0; i < 14; i++) { const a = R() * Math.PI * 2, d = r * (0.9 + R() * 1.4), rr = r * (0.06 + R() * 0.22); x2.beginPath(); x2.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, rr, 0, Math.PI * 2); x2.fill(); }
}
function neonStroke(x2, draw, color, w, glow = 14) {
  x2.save(); x2.lineCap = 'round'; x2.lineJoin = 'round';
  x2.strokeStyle = '#000'; x2.lineWidth = w + 6; draw(); x2.stroke();
  x2.shadowColor = color; x2.shadowBlur = glow; x2.strokeStyle = color; x2.lineWidth = w; draw(); x2.stroke();
  x2.shadowBlur = 0; x2.strokeStyle = 'rgba(255,255,255,0.55)'; x2.lineWidth = Math.max(1, w * 0.3); draw(); x2.stroke();
  x2.restore();
}
function buildStatic() {
  const sc = VS * DPR;
  let x2; [staticLayer, x2] = mkLayer(LW, TH, sc);
  const R = seeded(1337);
  // v5: custom illustrated playfield deck art (street-art / graffiti mural), with the old brick wall as fallback
  if (IMG.playfield) {
    x2.save();
    try { x2.filter = 'saturate(0.28) brightness(0.46)'; } catch (e) {}
    x2.drawImage(IMG.playfield, 0, 0, LW, TH);
    x2.restore();
    // dim & desaturate background art so ball, flippers and lit shots pop cleanly
    x2.fillStyle = 'rgba(4,16,13,0.48)'; x2.fillRect(0, 0, LW, TH);
    // darker, moodier lower playfield (flipper zone) so the silver ball and flippers pop
    const lz = x2.createLinearGradient(0, 560, 0, 1000); lz.addColorStop(0, 'rgba(4,1,10,0)'); lz.addColorStop(0.55, 'rgba(4,1,10,0.42)'); lz.addColorStop(1, 'rgba(4,1,10,0.62)');
    x2.fillStyle = lz; x2.fillRect(0, 560, LW, TH - 560);
    // spotlight pools
    for (const [sx, sy, sr, col] of [[280, 250, 260, 'rgba(204,255,0,0.10)'], [120, 520, 200, 'rgba(255,63,216,0.08)'], [450, 520, 200, 'rgba(167,77,255,0.10)']]) {
      const sp = x2.createRadialGradient(sx, sy, 10, sx, sy, sr); sp.addColorStop(0, col); sp.addColorStop(1, 'rgba(0,0,0,0)'); x2.fillStyle = sp; x2.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    }
  } else {
    const g = x2.createLinearGradient(0, 0, 0, TH); g.addColorStop(0, '#0e130a'); g.addColorStop(0.5, '#0a0d08'); g.addColorStop(1, '#050605');
    x2.fillStyle = g; x2.fillRect(0, 0, LW, TH);
  }
  // lineup frame (5 junkies) — painted plates
  for (let i = 0; i < 5; i++) { const x = 196 + i * 42, y = 790; x2.fillStyle = 'rgba(0,0,0,0.6)'; x2.beginPath(); x2.arc(x, y, 19, 0, Math.PI * 2); x2.fill(); }
  graffiti(x2, 'THE KROCCOS', 280, 760, 13, 0, PAPER, 0.5, 0, R);
  // shooter lane floor (v5: brushed dark metal channel with neon edge strips)
  { const slg = x2.createLinearGradient(541, 0, 580, 0); slg.addColorStop(0, '#1b1d22'); slg.addColorStop(0.5, '#0a0b0e'); slg.addColorStop(1, '#23262c'); x2.fillStyle = slg; x2.fillRect(541, 300, 39, 800);
    x2.fillStyle = 'rgba(204,255,0,0.35)'; x2.fillRect(542, 300, 1.5, 800); x2.fillStyle = 'rgba(255,63,216,0.35)'; x2.fillRect(577, 300, 1.5, 800); }
  for (let y = 360; y < 1040; y += 40) { x2.fillStyle = 'rgba(204,255,0,0.25)'; x2.beginPath(); x2.moveTo(560, y); x2.lineTo(553, y + 12); x2.lineTo(567, y + 12); x2.fill(); }
  // orbit corridor floors
  x2.fillStyle = 'rgba(8,3,18,0.42)'; x2.fillRect(22, 282, 52, 290); x2.fillRect(486, 340, 52, 230);
  // apron: v5 sculpted metallic lower apron (drawn by v5StaticApron)
  v5StaticApron(x2, R);
  bakeDepth(x2);
  // walls
  for (const s of T.segs) {
    if (s.draw === 'none' || s.draw === 'drop' || s.draw === 'punch' || s.draw === 'slingface') continue;
    if (s.draw === 'gate') { neonStroke(x2, () => { x2.beginPath(); x2.moveTo(s.ax, s.ay); x2.lineTo(s.bx, s.by); }, CYAN, Math.max(2, s.r * 0.9), 10); continue; }
    v5ChromeRail(x2, s);
  }
  // sling bodies: v5 solid painted comic-graffiti slingshot plastics
  v5StaticSlings(x2);
  // $JROK coin lanes (inlanes)
  [[80, 840], [480, 840]].forEach(([x, y]) => { if (IMG.rock) { x2.globalAlpha = 0.85; x2.drawImage(IMG.rock, x - 11, y - 11, 22, 22); x2.globalAlpha = 1; } });
  // saucer hole
  const sh = x2.createRadialGradient(SAUCER.x, SAUCER.y, 2, SAUCER.x, SAUCER.y, 24); sh.addColorStop(0, '#000'); sh.addColorStop(0.7, '#050605'); sh.addColorStop(1, 'rgba(204,255,0,0.4)');
  x2.fillStyle = sh; x2.beginPath(); x2.arc(SAUCER.x, SAUCER.y, 24, 0, Math.PI * 2); x2.fill();
  // lane letters plates
  LANES.forEach((x, i) => { x2.fillStyle = 'rgba(0,0,0,0.5)'; x2.beginPath(); x2.arc(x, 165, 13, 0, Math.PI * 2); x2.fill(); });
  // labels
  const label = (t, x, y, rot = 0, c = PAPER, s = 11) => { x2.save(); x2.translate(x, y); x2.rotate(rot); x2.font = uiFont(s + 1, 900); x2.textAlign = 'center'; x2.textBaseline = 'middle'; const tw = x2.measureText(t).width; x2.globalAlpha = 0.78; x2.fillStyle = '#07040e'; x2.beginPath(); x2.roundRect ? x2.roundRect(-tw / 2 - 7, -s * 0.8, tw + 14, s * 1.6, 5) : x2.rect(-tw / 2 - 7, -s * 0.8, tw + 14, s * 1.6); x2.fill(); x2.strokeStyle = c; x2.globalAlpha = 0.45; x2.lineWidth = 1; x2.stroke(); x2.globalAlpha = 0.98; x2.fillStyle = c; x2.fillText(t, 0, 0.5); x2.restore(); };
  // static playfield labels removed during cleanup

  // background beside the table (desktop letterbox handled by body bg) — DMD dot pattern
  let d2; [dotLayer, d2] = mkLayer(LW, HUD, sc);
  d2.fillStyle = 'rgba(0,0,0,0.28)'; for (let y = 0; y < HUD; y += 3) for (let x = 0; x < LW; x += 3) d2.fillRect(x + 2, y + 2, 1, 1);
}

// ---------------------------------------------------------------- sprite cache (cheap glows instead of per-frame gradients/shadowBlur)
const SPR = {};
function glow(key, inner, outer = 'rgba(0,0,0,0)') {
  if (SPR[key]) return SPR[key];
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (SPR[key] = c);
}
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function glowAt(color, x, y, r, a = 1) { const sp = glow(color, hexA(color, 0.9), hexA(color, 0)); ctx.globalAlpha = a; ctx.drawImage(sp, x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; }

// ---------------------------------------------------------------- dynamic draw
function insert(x, y, color, on, blink, size = 10, dir = -Math.PI / 2) {
  const a = on ? (blink ? 0.45 + 0.55 * (Math.sin(G.time * 12) > 0 ? 1 : 0.15) : 1) : 0.13;
  ctx.save(); ctx.translate(x, y + HUD); ctx.rotate(dir + Math.PI / 2);
  if (on) { ctx.globalCompositeOperation = 'lighter'; glowAt(color, 0, 0, size * 2.6, a * 0.6); ctx.globalCompositeOperation = 'source-over'; }
  ctx.globalAlpha = a; ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, -size * 1.4); ctx.lineTo(size, size * 0.6); ctx.lineTo(-size, size * 0.6); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawTable(dt) {
  ctx.drawImage(staticLayer, 0, HUD, LW, TH);
  const t = G.time;
  drawRailSheen(); drawLights(dt || 0);
  // shot arrows: lit by modes / multiball / ghost
  for (const s of SHOTS) {
    const [x, y] = SHOT_POS[s]; let on = false, blink = false, col = LIME;
    if (G.multiball && s !== 'saucer') { on = true; blink = true; col = G.wizard ? GOLD : LIME; }
    if (s.includes('ramp') && G.lockLit && !G.multiball) { on = true; blink = true; col = LIME; }
    if (s === 'saucer' && (G.lockLit || G.modeLit || G.superLit)) { on = true; blink = true; col = G.superLit ? GOLD : G.lockLit ? LIME : CHARS[G.litChar].color; }
    if (G.md) {
      const c = CHARS[G.md.id].color;
      if (G.md.id === 1 && G.ghost.shot === s) { on = true; blink = true; col = c; }
      if ((G.md.id === 2 || G.md.id === 4) && s !== 'saucer') { on = true; col = c; }
      if (G.md.id === 3 && !G.md.hit[s]) { on = true; blink = true; col = c; }
    }
    if (G.combo.t > 0 && G.combo.last !== s && !on) { on = true; col = CYAN; }
    const dir = s === 'lorbit' ? -Math.PI / 2 - 0.15 : s === 'rorbit' ? -Math.PI / 2 + 0.15 : -Math.PI / 2;
    // v4 draws recessed arrow inserts instead
  }
  // v6: Illuminated H-O-O-D circular arcade rollover bulbs with dark metallic bezels
  LANES.forEach((x, i) => {
    const lit = G.lanes[i], skill = G.skill.t > 0 && G.skill.lane === i, cy = (KP_LAYOUT.lanes ? (KP_LAYOUT.lanes[i].top + KP_LAYOUT.lanes[i].bot) / 2 + 8 : 166) + HUD, r = 15;
    const blinkOn = skill && Math.sin(t * 14) > 0;
    const activeCol = lit ? LIME : skill ? GOLD : '#4e5a44';
    ctx.save();
    if (lit || blinkOn) {
      ctx.globalCompositeOperation = 'lighter';
      glowAt(lit ? LIME : GOLD, x, cy, 30, lit ? 0.65 : 0.55);
      ctx.globalCompositeOperation = 'source-over';
    }
    const bz = ctx.createLinearGradient(x - r, cy - r, x + r, cy + r);
    bz.addColorStop(0, '#cfd6df'); bz.addColorStop(0.5, '#3b414a'); bz.addColorStop(1, '#111318');
    ctx.fillStyle = bz; ctx.beginPath(); ctx.arc(x, cy, r + 2.5, 0, Math.PI * 2); ctx.fill();
    const dg = ctx.createRadialGradient(x - 3, cy - 4, 2, x, cy, r);
    if (lit) { dg.addColorStop(0, '#f8ffc2'); dg.addColorStop(0.55, LIME); dg.addColorStop(1, '#486600'); }
    else if (blinkOn) { dg.addColorStop(0, '#fff4b8'); dg.addColorStop(0.55, GOLD); dg.addColorStop(1, '#6a4500'); }
    else { dg.addColorStop(0, '#2a2238'); dg.addColorStop(1, '#0c0814'); }
    ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = activeCol; ctx.lineWidth = lit || blinkOn ? 2 : 1.2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.38)'; ctx.beginPath(); ctx.ellipse(x - 3, cy - 6, 5.5, 2.5, -0.35, 0, Math.PI * 2); ctx.fill();
    ctx.font = uiFont(15, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = (lit || blinkOn) ? '#080c02' : 'rgba(232,240,220,0.75)';
    ctx.fillText(LANE_LETTERS[i], x, cy + 1);
    ctx.restore();
  });
  // v6: Dark-backed neon bevel plates for GOLD PIPE & DIAMOND PIPE
  [[352, 'GOLD LILY', GOLD, G.pipes.gold], [452, 'DIAMOND LILY', DIAMOND, G.pipes.diamond]].forEach(([px, txt, col, on]) => {
    ctx.save();
    const py = (px === 352 ? 262 : 282) + HUD, pw = 86, ph = 18;
    ctx.fillStyle = on ? 'rgba(18,14,6,0.92)' : 'rgba(8,6,14,0.82)';
    v5RR(ctx, px - pw / 2, py - ph / 2, pw, ph, 5); ctx.fill();
    ctx.strokeStyle = col; ctx.globalAlpha = on ? 0.95 : 0.42; ctx.lineWidth = on ? 1.8 : 1;
    if (on && !headless) { ctx.shadowColor = col; ctx.shadowBlur = 0; }
    v5RR(ctx, px - pw / 2, py - ph / 2, pw, ph, 5); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.font = uiFont(10, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = col; ctx.globalAlpha = on ? 1 : 0.58;
    ctx.fillText(txt, px, py + 0.5);
    ctx.restore();
  });
  // drop targets
  T.drops.forEach((d, i) => {
    ctx.save(); const y0 = d.ay + HUD, y1 = d.by + HUD;
    if (d.on) { ctx.fillStyle = '#111'; ctx.fillRect(d.ax - 7, y0 - 4, 14, y1 - y0 + 8); ctx.fillStyle = LIME; ctx.fillRect(d.ax - 5, y0 - 2, 10, y1 - y0 + 4);
      ctx.fillStyle = INK; ctx.font = `11px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('KROC'[i], d.ax, (y0 + y1) / 2); }
    else { ctx.fillStyle = 'rgba(204,255,0,0.15)'; ctx.fillRect(d.ax - 5, y0 - 2, 10, y1 - y0 + 4); }
    ctx.restore();
    insert(62, (d.ay + d.by) / 2, LIME, G.drops[i], false, 4, 0);
  });
  // lock lights
  for (let i = 0; i < 2; i++) insert(255 + i * 50, 520, LIME, G.locks > i, false, 6, Math.PI / 2);
  // punch standups
  T.punches.forEach((p, i) => {
    ctx.save(); const y0 = p.ay + HUD, y1 = p.by + HUD; ctx.fillStyle = '#111'; ctx.fillRect(p.ax - 7, y0 - 4, 14, y1 - y0 + 8);
    ctx.fillStyle = G.punches[i] ? PINK : '#5a1b4f'; if (G.punches[i]) { ctx.globalCompositeOperation = 'lighter'; glowAt(PINK, p.ax, (y0 + y1) / 2, 26, 0.7); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = PINK; }
    ctx.fillRect(p.ax - 5, y0 - 2, 10, y1 - y0 + 4); ctx.restore();
  });
  // slingshot faces
  T.slings.forEach(s => {
    ctx.save(); ctx.lineCap = 'round';
    ctx.strokeStyle = hexA(PINK, 0.25 + s.flash * 0.4); ctx.lineWidth = 16 + s.flash * 10; ctx.beginPath(); ctx.moveTo(s.ax, s.ay + HUD); ctx.lineTo(s.bx, s.by + HUD); ctx.stroke();
    ctx.strokeStyle = s.flash > 0 ? '#fff' : PINK; ctx.lineWidth = 7 + s.flash * 4;
    ctx.beginPath(); ctx.moveTo(s.ax, s.ay + HUD); ctx.lineTo(s.bx, s.by + HUD); ctx.stroke(); ctx.restore();
  });
  // lineup of the five junkies (lit = completed, blinking = next mode)
  for (let i = 0; i < 5; i++) {
    const x = 196 + i * 42, y = 790 + HUD, img = IMG['face' + i];
    const cur = G.mode === 'play' && G.litChar === i, done = G.done && G.done[i];
    ctx.save(); ctx.globalAlpha = done ? 1 : cur ? (0.55 + 0.45 * Math.abs(Math.sin(t * 5))) : 0.3;
    if (img) ctx.drawImage(img, x - 17, y - 17, 34, 34);
    ctx.globalAlpha = 1; ctx.strokeStyle = done ? LIME : cur ? CHARS[i].color : '#333'; ctx.lineWidth = cur || done ? 3 : 2;
    ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  // saucer glow + held ball pulse
  const sl = G.lockLit || G.modeLit || G.superLit;
  if (sl) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(G.superLit ? GOLD : LIME, SAUCER.x, SAUCER.y + HUD, 46 + Math.sin(t * 8) * 6, 0.6); ctx.restore(); }
  ctx.save(); const slTxt = G.superLit ? 'SUPER JACKPOT' : G.lockLit ? 'LOCK' : G.modeLit ? 'START MODE' : 'THE WARP HOLE';
  ctx.font = uiFont(11, 900); const slW = ctx.measureText(slTxt).width + 14;
  ctx.fillStyle = 'rgba(7,4,14,0.82)'; v5RR(ctx, SAUCER.x - slW / 2, SAUCER.y + HUD + 25, slW, 18, 5); ctx.fill();
  ctx.strokeStyle = sl ? LIME : 'rgba(204,255,0,0.4)'; ctx.lineWidth = 1.2; v5RR(ctx, SAUCER.x - slW / 2, SAUCER.y + HUD + 25, slW, 18, 5); ctx.stroke();
  ctx.fillStyle = sl ? LIME : PAPER; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(slTxt, SAUCER.x, SAUCER.y + HUD + 34.5); ctx.restore();
  // $JROK rocks
  for (const r of G.rocks) {
    const bob = Math.sin(t * 3 + r.ph) * 3, fade = Math.min(1, r.t * 4, (r.life - r.t) * 2), s = 26 + Math.sin(t * 6 + r.ph) * 1.5;
    ctx.save(); ctx.globalAlpha = clamp(fade, 0, 1);
    ctx.globalCompositeOperation = 'lighter'; glowAt(LIME, r.x, r.y + HUD + bob, 26, 0.55 * clamp(fade, 0, 1));
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = clamp(fade, 0, 1); if (IMG.rock) ctx.drawImage(IMG.rock, r.x - s / 2, r.y + HUD + bob - s / 2, s, s);
    ctx.restore();
  }
  // bumpers (stoves) with junkie faces
  T.bumpers.forEach((c, i) => {
    const x = c.x, y = c.y + HUD, fl = c.flash, rr = c.r + fl * 4, face = IMG['face' + ((G.litChar || 0) + i) % 5];
    ctx.save();
    // burner ring
    ctx.globalCompositeOperation = 'lighter';
    glowAt(LIME, x, y, rr + 22 + fl * 14, 0.4 + fl * 0.6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0b0b0b'; ctx.beginPath(); ctx.arc(x, y, rr + 4, 0, Math.PI * 2); ctx.fill();
    // burner flames (little blue/green teeth)
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2 + t * 0.6, fx = x + Math.cos(a) * (rr + 1), fy = y + Math.sin(a) * (rr + 1);
      ctx.fillStyle = k % 2 ? LIME : CYAN; ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t * 20 + k); ctx.beginPath(); ctx.arc(fx, fy, 2.4 + fl * 1.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x, y, rr - 2, 0, Math.PI * 2); ctx.clip();
    if (face) ctx.drawImage(face, x - rr, y - rr, rr * 2, rr * 2);
    if (fl > 0) { ctx.fillStyle = `rgba(255,255,255,${fl * 0.5})`; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    ctx.restore();
    ctx.save(); ctx.strokeStyle = fl > 0.2 ? '#fff' : LIME; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, rr - 1, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  });
  // plunger
  const pb = shooterBall(); const pull = plunge.held ? plunge.p : 0;
  ctx.save(); ctx.fillStyle = '#222'; ctx.fillRect(548, 1056 + HUD + pull * 28, 24, 44);
  const pg = ctx.createLinearGradient(546, 0, 574, 0); pg.addColorStop(0, '#666'); pg.addColorStop(0.5, '#eee'); pg.addColorStop(1, '#555');
  ctx.fillStyle = pg; ctx.fillRect(544, 1050 + HUD + pull * 28, 32, 7);
  ctx.fillStyle = LIME; for (let k = 0; k < 6; k++) { ctx.globalAlpha = pull > k / 6 ? 1 : 0.15; ctx.fillRect(546 + k * 5, 1088 + HUD, 4, 8); }
  ctx.restore();
  if (pb && G.mode === 'play' && !headless) { ctx.save(); ctx.font = `11px ${FONT}`; ctx.fillStyle = LIME; ctx.textAlign = 'center'; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 6);
    ctx.translate(561, 930 + HUD); ctx.rotate(-Math.PI / 2); ctx.fillText('HOLD SPACE · LAUNCH', 0, 4); ctx.restore(); }
  drawHeatHaze();
  v5DrawSlingFaces();
  v5DrawBumpers();
  drawFlippers();
  // ball save lamp (v3: pulsing countdown in the last 3 s)
  drawBallSaveLamp();
  drawV3Table();
  drawV4Playfield();
  // ramps (elevated neon wireforms, drawn above playfield)
  drawV4Glass();
}
function drawFlippers() {
  T.flippers.forEach(f => {
    if (f.mini) return;
    const ca = Math.cos(f.a), sa = Math.sin(f.a), x0 = f.px, y0 = f.py + HUD, x1 = x0 + ca * f.len, y1 = y0 + sa * f.len;
    const nx = -sa, ny = ca;
    const shape = (pad) => { ctx.beginPath(); ctx.arc(x0, y0, f.r0 + pad, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.arc(x1, y1, f.r1 + pad, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); ctx.closePath(); };
    ctx.save();
    ctx.save(); ctx.translate(4, 6); shape(1); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill(); ctx.translate(2, 3); shape(4); ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fill(); ctx.restore();
    shape(f.held ? 7 : 4); ctx.fillStyle = hexA(LIME, f.held ? 0.35 : 0.15); ctx.fill();
    shape(2); ctx.fillStyle = INK; ctx.fill();
    shape(0); const fg = ctx.createLinearGradient(x0, y0 - 10, x0, y0 + 10); fg.addColorStop(0, '#e9ff8a'); fg.addColorStop(1, LIME_DIM); ctx.fillStyle = fg; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x0 + ca * 10 - sa * -3, y0 + sa * 10 + ca * -3); ctx.lineTo(x1 - ca * 6 - sa * -2, y1 - sa * 6 + ca * -2); ctx.stroke();
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x0, y0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.font = `9px ${FONT}`; ctx.save(); ctx.translate((x0 + x1) / 2, (y0 + y1) / 2); ctx.rotate(f.side ? f.a - Math.PI : f.a); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK; ctx.fillText('KROCCO', 0, 1); ctx.restore();
    ctx.restore();
  });
}
function drawRamp(path, col) {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const tr = () => { ctx.beginPath(); path.forEach(([x, y], i) => { const yy = y + HUD; i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); }); };
  ctx.globalAlpha = 0.22; ctx.strokeStyle = '#000'; ctx.lineWidth = 30; ctx.translate(6, 8); tr(); ctx.stroke(); ctx.translate(-6, -8);
  ctx.globalAlpha = 0.3; ctx.strokeStyle = '#000'; ctx.lineWidth = 34; ctx.translate(9, 13); tr(); ctx.stroke(); ctx.translate(-9, -13);
  ctx.globalAlpha = 0.18; ctx.strokeStyle = col; ctx.lineWidth = 24; tr(); ctx.stroke();
  ctx.globalAlpha = 0.85; ctx.lineWidth = 2.5; if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 0; }
  ctx.setLineDash([]); ctx.save(); ctx.translate(-9, 0); tr(); ctx.stroke(); ctx.restore(); ctx.save(); ctx.translate(9, 0); tr(); ctx.stroke(); ctx.restore();
  ctx.globalAlpha = 0.6; ctx.lineWidth = 2; ctx.setLineDash([3, 14]); ctx.lineDashOffset = -G.time * 60; tr(); ctx.stroke();
  ctx.restore();
}
function drawMotionTrail(b, x, y, r) {
  if (headless || b.state === 'held' || b.state === 'acidhold') return;
  const mt = b.mtrail || (b.mtrail = []);
  const last = mt[mt.length - 1];
  if (!last || Math.hypot(last[0] - x, last[1] - y) > 1.5) mt.push([x, y]);
  const sp = b.state === 'ramp' ? 1400 : Math.hypot(b.vx, b.vy);
  const maxN = Math.round(clamp(4 + sp / 160, 4, VQ.q >= 1 ? 22 : 12)) + (G.multiball ? 4 : 0) + (G.acid ? 6 : 0);
  while (mt.length > maxN) mt.shift();
  if (mt.length < 2 || sp < 60) return;
  const vivid = G.acid ? 1.35 : G.multiball ? 1.2 : 1;
  const speedK = clamp(sp / 1800, 0.25, 1);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < mt.length; i++) {
    const k = i / (mt.length - 1); // 0 tail → 1 head
    ctx.strokeStyle = G.acid ? acidHue(i * 20, 65) : (G.multiball ? '#e6ff66' : crewTint());
    ctx.globalAlpha = Math.min(0.6, 0.42 * k * speedK * vivid);
    ctx.lineWidth = r * (0.35 + 1.25 * k);
    ctx.beginPath(); ctx.moveTo(mt[i - 1][0], mt[i - 1][1]); ctx.lineTo(mt[i][0], mt[i][1]); ctx.stroke();
  }
  ctx.restore();
}
function drawBall(b) {
  const x = b.x, y = b.y + HUD; const lift = b.state === 'ramp' ? 1.25 : 1; const r = b.r * lift;
  drawMotionTrail(b, x, y, r);
  // aura trail by level (CCFF00 Power, Rasta, $JROK Storm)
  b.trail.push([x, y]); if (b.trail.length > 14) b.trail.shift();
  const lvl = G.level || 1;
  if (lvl > 1 && !headless) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    b.trail.forEach(([tx, ty], i) => {
      const k = i / b.trail.length; let c;
      if (lvl === 2) c = `rgba(204,255,0,${k * 0.5})`;
      else if (lvl === 3) c = [`rgba(255,40,40,${k * 0.5})`, `rgba(255,210,0,${k * 0.5})`, `rgba(40,200,60,${k * 0.5})`][i % 3];
      else c = `rgba(204,255,0,${k * 0.7})`;
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(tx, ty, r * (0.4 + k * 0.9), 0, Math.PI * 2); ctx.fill();
    });
    if (lvl === 4 && Math.random() < 0.5) burst(x, y - HUD, LIME, 1, 80);
    ctx.restore();
  }
  ctx.save();
  if (b.state === 'ramp') { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(x + 7, y + 10, r, 0, Math.PI * 2); ctx.fill(); }
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, '#d8dde0'); g.addColorStop(0.75, '#6d7377'); g.addColorStop(1, '#2a2d2f');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(204,255,0,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  // metallic specular: crisp highlight + soft reflected rim + directional shading on the lower-right
  const sh = ctx.createRadialGradient(x + r * 0.35, y + r * 0.4, r * 0.1, x + r * 0.35, y + r * 0.4, r * 0.95);
  sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = sh; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.ellipse(x - r * 0.36, y - r * 0.4, r * 0.26, r * 0.17, -0.7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(204,255,0,0.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0.35, 1.35); ctx.stroke();
  ctx.restore();
}

function drawFX(dt) {
  // smoke
  ctx.save();
  for (const s of FX.smoke) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.s += dt * 14; const a = Math.max(0, 1 - s.t / s.dur) * 0.22;
    ctx.globalAlpha = a; ctx.drawImage(glow('smoke' + s.c, s.c + '1)', s.c + '0)'), s.x - s.s, s.y - s.s, s.s * 2, s.s * 2); }
  ctx.globalAlpha = 1;
  FX.smoke = FX.smoke.filter(s => s.t < s.dur);
  // particles
  ctx.globalCompositeOperation = 'lighter';
  for (const p of FX.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; const a = Math.max(0, 1 - p.t / p.dur);
    ctx.globalAlpha = a; ctx.fillStyle = p.c; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  FX.parts = FX.parts.filter(p => p.t < p.dur);
  ctx.restore();
  // score pops
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const p of FX.pops) { p.t += dt; const a = Math.max(0, 1 - p.t / p.dur); ctx.globalAlpha = a; ctx.font = `13px ${FONT}`;
    ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(p.text, p.x, p.y - p.t * 40); ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y - p.t * 40); }
  FX.pops = FX.pops.filter(p => p.t < p.dur); ctx.restore();
  // smoke-it-all haze / storm rain
  if (G.md && G.md.id === 4 && !headless && !G.acid) { ctx.save(); ctx.globalAlpha = 0.12 + 0.05 * Math.sin(G.time * 2); ctx.fillStyle = '#c9a6ff'; ctx.fillRect(0, HUD, LW, TH); ctx.restore(); if (Math.random() < 0.3) puff(rand(40, 520), rand(300, 950), 'rgba(200,160,255,', 1); }
  // character pop-in (mode start)
  for (const c of FX.chars) {
    c.t += dt; const k = c.t / c.dur, img = IMG['cut' + c.i]; if (!img) continue;
    const ease = k < 0.15 ? 1 - Math.pow(1 - k / 0.15, 3) : k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1;
    const s = 380, x = c.side ? LW - s * 0.85 * ease : -s * 0.15 + (s * 0.15) * ease - s + s * ease, y = HUD + TH - s - 120;
    ctx.save(); ctx.globalAlpha = clamp(ease * 1.2, 0, 1);
    ctx.shadowColor = CHARS[c.i].color; if (!headless) ctx.shadowBlur = 0;
    ctx.drawImage(img, c.side ? x : x, y, s, s); ctx.restore();
  }
  FX.chars = FX.chars.filter(c => c.t < c.dur);
  // callouts (one at a time, big graffiti text)
  const co = FX.callouts[0];
  if (co) {
    co.t += dt; const k = co.t / co.dur;
    const sc = k < 0.12 ? 0.4 + 0.6 * (k / 0.12) * 1.15 : k < 0.2 ? 1.15 - (k - 0.12) / 0.08 * 0.15 : 1;
    const a = k > 0.82 ? 1 - (k - 0.82) / 0.18 : 1;
    const bannerTop = co.title === 'THE SWAMP IS OPEN';
    ctx.save(); ctx.translate(LW / 2 - 20, HUD + (bannerTop ? 86 : 455)); ctx.scale(bannerTop ? sc * 0.58 : sc, bannerTop ? sc * 0.58 : sc); ctx.rotate(bannerTop ? 0 : -0.05); ctx.globalAlpha = clamp(a, 0, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let fs = 52; ctx.font = `${fs}px ${FONT}`; const w = ctx.measureText(co.title).width; if (w > 520) { fs = Math.floor(fs * 520 / w); ctx.font = `${fs}px ${FONT}`; }
    // backdrop slab
    ctx.fillStyle = 'rgba(5,6,5,0.78)'; ctx.fillRect(-275, -fs * 0.75, 550, fs * 1.5 + (co.sub ? 30 : 0));
    ctx.fillStyle = co.color; ctx.fillRect(-275, -fs * 0.75, 550, 4); ctx.fillRect(-275, fs * 0.75 + (co.sub ? 30 : 0) - 4, 550, 4);
    // drips from slab
    for (let i = 0; i < 6; i++) { const dx = -250 + i * 97 + ((i * 37) % 23); drip(ctx, dx, fs * 0.75 + (co.sub ? 30 : 0) - 2, 10 + ((i * 53) % 30) * Math.min(1, k * 4), 5, co.color); }
    ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = '#000'; ctx.strokeText(co.title, 0, 0);
    if (!headless) { ctx.shadowColor = co.color; ctx.shadowBlur = 0; }
    ctx.fillStyle = co.color; ctx.fillText(co.title, 0, 0); ctx.shadowBlur = 0;
    if (co.sub) { let ss = 17; ctx.font = `${ss}px ${FONT}`; const w2 = ctx.measureText(co.sub).width; if (w2 > 520) ctx.font = `${Math.floor(ss * 520 / w2)}px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(co.sub, 0, fs * 0.55 + 12); }
    ctx.restore();
    if (co.t >= co.dur) FX.callouts.shift();
  }
}
function drawHUD() {
  // panel
  const g = ctx.createLinearGradient(0, 0, 0, HUD); g.addColorStop(0, '#0d0f0c'); g.addColorStop(1, '#050605');
  ctx.fillStyle = g; ctx.fillRect(0, 0, LW, HUD);
  ctx.fillStyle = LIME; ctx.fillRect(0, HUD - 4, LW, 4);
  for (let i = 0; i < 9; i++) drip(ctx, 20 + i * 70 + (i * 29) % 30, HUD - 2, 6 + (i * 41) % 18, 5, LIME);
  // portrait of the lit junkie
  const ci = hudPortrait(), pimg = IMG['p' + ci];
  ctx.save(); ctx.fillStyle = '#000'; ctx.fillRect(12, 12, 140, 140);
  if (pimg) ctx.drawImage(pimg, 14, 14, 136, 136);
  ctx.strokeStyle = CHARS[ci].color; ctx.lineWidth = 3; ctx.strokeRect(13, 13, 138, 138);
  ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(14, 126, 136, 24); ctx.font = uiFont(13, 900); ctx.fillStyle = CHARS[ci].color; ctx.textAlign = 'center'; ctx.fillText(CHARS[ci].nick, 82, 143);
  ctx.restore();
  // DMD area
  const X = 164, Wd = LW - X - 12;
  ctx.save(); ctx.fillStyle = '#060805'; ctx.fillRect(X, 12, Wd, 140); ctx.strokeStyle = '#30382b'; ctx.lineWidth = 2; ctx.strokeRect(X, 12, Wd, 140);
  ctx.beginPath(); ctx.rect(X, 12, Wd, 140); ctx.clip();
  ctx.textBaseline = 'alphabetic';
  if (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') {
    fitFont(ctx, fmt(G.score), 46, Wd - 110); ctx.textAlign = 'right'; ctx.fillStyle = LIME; if (!headless && (G.time * 2 | 0) % 2 === 0 || true) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
    ctx.fillText(fmt(G.score), X + Wd - 12, 62); ctx.shadowBlur = 0;
    ctx.font = uiFont(13, 900); ctx.textAlign = 'left'; ctx.fillStyle = PAPER;
    ctx.fillText(`BALL ${G.ballNum}/${G.ballsPerGame}${G.extra ? ' +' + G.extra : ''}`, X + 10, 30);
    // $JROK stash
    if (IMG.rock) ctx.drawImage(IMG.rock, X + 8, 72, 22, 22);
    ctx.font = `17px ${FONT}`; ctx.fillStyle = LIME; ctx.fillText(`${fmt(G.jrok)} FLIES`, X + 34, 90);
    ctx.textAlign = 'right'; ctx.fillStyle = G.level === 3 ? '#ffd31a' : G.level > 1 ? LIME : PAPER; ctx.font = uiFont(13, 900);
    ctx.fillText(`L${G.level} ${AURA[G.level]} · ${mult().toFixed(mult() % 1 ? 3 : 0).replace(/\.?0+$/, '')}X`, X + Wd - 10, 90);
    // status line
    let line = '', col = PAPER, bar = -1;
    if (G.md) { line = `${CHARS[G.md.id].mode}  ${G.md.prog}/${G.md.goal}`; col = CHARS[G.md.id].color; bar = G.md.t / MODE_TIME[G.md.id]; }
    else if (G.wizard) { line = `CROWN OF THE LAGOON ${Math.ceil(G.wizT)}`; col = GOLD; bar = G.wizT / 60; }
    else if (G.multiball) { line = `JACKPOT ${fmt(G.jackpot * mult())}`; col = LIME; }
    else if (G.lockLit) { line = 'LOCK LIT — SHOOT THE WARP HOLE'; col = LIME; }
    else if (G.modeLit) { line = `${CHARS[G.litChar].mode} LIT AT THE WARP HOLE`; col = CHARS[G.litChar].color; }
    else line = `JACKPOT POT ${fmt(G.jackpot)} · LOCKS ${G.locks}/2`;
    ctx.textAlign = 'left'; fitFont(ctx, line, 13, Wd - 20, UI_FONT); ctx.font = '800 ' + ctx.font; ctx.fillStyle = col; ctx.fillText(line, X + 10, 116);
    if (bar >= 0) { ctx.fillStyle = '#1a1d17'; ctx.fillRect(X + 10, 124, Wd - 20, 8); ctx.fillStyle = col; ctx.fillRect(X + 10, 124, (Wd - 20) * clamp(bar, 0, 1), 8); }
    else if (RIVAL.target || RIVAL.top) { /* rival pill occupies bottom-left; SOUND button occupies bottom-right */ }
    else { ctx.font = `11px ${BODY}`; ctx.fillStyle = '#8a9678'; ctx.fillText(G.pipes.gold || G.pipes.diamond ? `LILIES: ${G.pipes.gold ? 'GOLD 1.75×' : ''} ${G.pipes.diamond ? 'DIAMOND 2.5×' : ''}` : 'MOON RISE. SWAMP CALM.', X + 10, 140); }
  } else {
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = LIME; ctx.fillText('KROCCO PINBALL', X + Wd / 2, 58);
    { const t2 = G.mode === 'initials' ? 'PUT YOUR NAME IN THE SWAMP' : 'THE SWAMP IS OPEN'; fitFont(ctx, t2, 15, Wd - 20); ctx.fillStyle = PAPER; ctx.fillText(t2, X + Wd / 2, 88); }
    ctx.font = `12px ${FONT}`; ctx.fillStyle = '#8a9678'; ctx.fillText(G.lastScore ? `LAST SCORE ${fmt(G.lastScore)}` : `HIGH SCORE ${fmt(bestScore())}`, X + Wd / 2, 118);
  }
  ctx.restore();
  ctx.drawImage(dotLayer, 0, 0, LW, HUD);
  // mute button
  ctx.save(); ctx.font = uiFont(11, 900); ctx.textAlign = 'center';
  { const lbl = Audio.muted ? 'MUTED' : (Audio.stats().state === 'running' || Audio.stats().state === 'none' ? 'SOUND' : 'TAP FOR SOUND');
    const w = Math.max(58, ctx.measureText(lbl).width + 18), x0 = LW - 12 - w;
    ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(x0, 132, w, 20); ctx.strokeStyle = Audio.muted ? DANGER : (lbl === 'TAP FOR SOUND' ? LIME : '#3a4433'); ctx.lineWidth = 1.5; ctx.strokeRect(x0, 132, w, 20);
    ctx.fillStyle = Audio.muted ? DANGER : (lbl === 'TAP FOR SOUND' ? LIME : '#9aaa86'); ctx.fillText(lbl, x0 + w / 2, 146); }
  ctx.restore();
}
function panel(y, h) { ctx.fillStyle = 'rgba(5,6,5,0.88)'; ctx.fillRect(30, y, LW - 60, h); ctx.strokeStyle = LIME; ctx.lineWidth = 3; ctx.strokeRect(30, y, LW - 60, h); }
function drawTitle() {
  // v4: opaque backdrop + wordmark only. Legacy prompt, tagline, controls and duplicate HIGH SCORES
  // are intentionally not drawn — they used to bleed through the crew selector.
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(0, HUD, LW, TH);
  const t = G.time;
  if (IMG.wordmark) { const w = 520, h = w * IMG.wordmark.height / IMG.wordmark.width; ctx.save(); ctx.translate(LW / 2, HUD + 168); ctx.rotate(-0.04 + Math.sin(t * 1.3) * 0.01); ctx.drawImage(IMG.wordmark, -w / 2, -h / 2, w, h); ctx.restore(); }
  ctx.restore();
  drawTitleV3();
}
// title-screen layout offsets (logical px) that make room for the HIGH SCORES button
const TITLE_SHIFT = { prompt: 474, lineup: 26, box: 8 };
// menu buttons: HIGH SCORES on the title screen, BACK on the board opened from the menu
const MENU_HS_BTN = { x: 150, y: HUD + 512, w: 300, h: 60 };
const MENU_BACK_BTN = { x: 170, y: HUD + 890, w: 260, h: 58 };
function inRect(r, x, y) { const p = 6; return x >= r.x - p && x <= r.x + r.w + p && y >= r.y - p && y <= r.y + r.h + p; }
function drawMenuBtn(r, label, primary) {
  ctx.save();
  ctx.fillStyle = primary ? 'rgba(204,255,0,0.14)' : '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 3; if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
  ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
  ctx.font = `30px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = LIME; ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 11);
  ctx.restore();
}
function openMenuScores() { G.menuBoard = true; G.mode = 'scores'; G.modeT = 0; NET.tab = 0; INIT.newIdx = -1; Audio.S.tick(); if (netOn()) { flushPending(); NET.lastFetch = 0; refreshBoards(true); } }
function closeMenuScores() { G.menuBoard = false; G.mode = 'title'; G.modeT = 0; INIT.newIdx = -1; Audio.S.tick(); }
function drawScores(title = 'LILY LAGOON — TOP 10') {
  const attract = G.mode === 'attract', tab = attract ? Math.floor(G.modeT / 2.3) % 3 : NET.tab, br = boardRows(tab), rows = br.rows;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.72)'; ctx.fillRect(0, HUD, LW, TH);
  panel(HUD + 120, 760);
  if (IMG.logo) { const w = 110, h = w * IMG.logo.height / IMG.logo.width; ctx.drawImage(IMG.logo, LW / 2 - w / 2, HUD + 10, w, h * 0.68 > 110 ? 150 : h); }
  ctx.textAlign = 'center'; graffiti(ctx, title, LW / 2, HUD + 170, 34, -0.03, LIME, 1, 4, seeded(9), 500);
  // quiet online/offline indicator
  if (cloudCfg()) {
    const on = cloudOn() && CLOUD.ok === true, txt = (on ? 'ONLINE' : cloudOn() && CLOUD.ok === null ? 'CONNECTING' : 'OFFLINE · THIS DEVICE') + (CLOUD.pend ? ` · ${CLOUD.pend} QUEUED` : '');
    ctx.font = `11px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = on ? LIME_DIM : '#5f6955'; ctx.fillText(txt, LW - 70, HUD + 250);
    const tw = ctx.measureText(txt).width; ctx.beginPath(); ctx.arc(LW - 70 - tw - 9, HUD + 246, 3, 0, 6.2832); ctx.fill();
  } else if (netCfg()) {
    const on = netOn() && NET.ok === true, txt = (on ? 'ONLINE' : netOn() && NET.ok === null && (NET.fetching || NET.sessP) ? 'CONNECTING' : 'OFFLINE') + (NET.pend ? ` · ${NET.pend} QUEUED` : '');
    ctx.font = `11px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = on ? LIME_DIM : '#5f6955'; ctx.fillText(txt, LW - 70, HUD + 250);
    const tw = ctx.measureText(txt).width; ctx.beginPath(); ctx.arc(LW - 70 - tw - 9, HUD + 246, 3, 0, 6.2832); ctx.fill();
  }
  // tabs
  for (let t = 0; t < 3; t++) {
    const x = TAB_X + t * (TAB_W + TAB_GAP), y = HUD + 190, on = t === tab;
    ctx.fillStyle = on ? 'rgba(204,255,0,0.15)' : 'rgba(255,255,255,0.04)'; ctx.fillRect(x, y, TAB_W, 32);
    ctx.strokeStyle = on ? LIME : '#30382b'; ctx.lineWidth = on ? 2.5 : 1.5; ctx.strokeRect(x, y, TAB_W, 32);
    ctx.font = `15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = on ? LIME : '#8a9678'; ctx.fillText(TAB_NAMES[t], x + TAB_W / 2, y + 22);
  }
  HANDLE_HITS.length = 0;
  rows.forEach(([n, s, mine, hd, pic], i) => {
    const y = HUD + 290 + i * 54, me = (i === INIT.newIdx && G.mode === 'scores' && br.src === 'local') || (mine === true && G.mode === 'scores' && G.lastScore);
    ctx.globalAlpha = me ? (0.6 + 0.4 * Math.sin(G.time * 8)) : 1;
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = i === 0 ? GOLD : me ? LIME : PAPER; ctx.fillText(`${i + 1}.`, 70, y);
    const th = thumbImage(pic);
    if (th) {
      ctx.save(); ctx.beginPath(); ctx.arc(139, y - 11, 19, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(th, 120, y - 30, 38, 38); ctx.restore();
      ctx.save(); ctx.strokeStyle = i === 0 ? GOLD : LIME; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(139, y - 11, 19, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    } else { const face = IMG['face' + (i % 5)]; if (face) { ctx.save(); ctx.beginPath(); ctx.arc(139, y - 11, 19, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(face, 120, y - 30, 38, 38); ctx.restore(); } }
    const h = cleanHandle(hd);
    fitFont(ctx, n, h ? 22 : 26, 150); ctx.fillText(n, 175, h ? y - 4 : y); const nw = ctx.measureText(n).width;
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = i === 0 ? GOLD : me ? LIME : '#fff'; ctx.fillText(fmt(s), LW - 70, y);
    if (h) {
      const t = '@' + h; fitFont(ctx, t, 14, 165); ctx.textAlign = 'left'; ctx.fillStyle = LIME; ctx.fillText(t, 175, y + 15);
      const tw = ctx.measureText(t).width; ctx.globalAlpha *= 0.5; ctx.fillRect(175, y + 18, tw, 1.5);
      HANDLE_HITS.push({ x: 168, y: y - 30, w: Math.max(nw, tw) + 16, h: 52, handle: h });
    }
    if (i === 0 && tab === 0) { ctx.globalAlpha = me ? ctx.globalAlpha : 1; ctx.font = `10px ${FONT}`; ctx.fillStyle = GOLD; ctx.textAlign = 'right'; ctx.fillText('CROWN OF THE LAGOON', LW - 70, y + 16); }
    ctx.globalAlpha = 1;
  });
  if (!rows.length) {
    const msg = br.src === 'loading' ? 'LOADING THE SWAMP…' : br.src === 'online' ? 'NO SCORES YET. BE THE FIRST.' : tab === 1 ? 'NO SCORES THIS WEEK YET' : 'NO SCORES TODAY YET';
    ctx.textAlign = 'center'; ctx.fillStyle = '#8a9678'; fitFont(ctx, msg, 20, 480); ctx.fillText(msg, LW / 2, HUD + 480);
  }
  ctx.font = `15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#8a9678';
  if (G.mode === 'scores' && G.lastScore && rows.length) {
    let riv = null; for (let i = rows.length - 1; i >= 0; i--) if (rows[i][1] > G.lastScore) { riv = rows[i]; break; }
    const t = riv ? `NEXT RIVAL: ${riv[0]}  ${fmt(riv[1])}` : 'NOBODY ABOVE YOU. CROWN OF THE LAGOON.';
    ctx.fillStyle = PAPER; fitFont(ctx, t, 15, 500); ctx.fillText(t, LW / 2, HUD + 852);
  }
  if (G.mode === 'scores') { ctx.font = `11px ${FONT}`; ctx.fillStyle = '#5f6955'; const ht = (isTouch ? 'TAP A TAB TO SWITCH BOARDS' : 'LEFT / RIGHT SWITCHES BOARDS') + (HANDLE_HITS.length ? ' · TAP AN @HANDLE TO OPEN X' : ''); fitFont(ctx, ht, 11, 520); ctx.fillText(ht, LW / 2, HUD + 872); }
  ctx.font = `15px ${FONT}`; ctx.fillStyle = '#8a9678';
  if (G.mode === 'scores' && G.lastScore && !G.menuBoard) { fitFont(ctx, 'THE SWAMP NEVER WASHES AWAY A GOOD SCORE.', 15, 520); ctx.fillText('THE SWAMP NEVER WASHES AWAY A GOOD SCORE.', LW / 2, HUD + 908); }
  else if (G.mode === 'scores' && G.lastScore) { fitFont(ctx, 'THE SWAMP NEVER WASHES AWAY A GOOD SCORE.', 15, 520); ctx.fillText('THE SWAMP NEVER WASHES AWAY A GOOD SCORE.', LW / 2, HUD + 920); }
  if (CHAL.on && G.mode === 'scores' && !G.menuBoard && G.lastScore) {
    const won = G.lastScore > CHAL.score; ctx.font = `15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = won ? LIME : PINK;
    const ct = won ? `CHALLENGE BEATEN · YOU PASSED ${challengeBy()} (${fmt(CHAL.score)})` : `CHALLENGE NOT BEATEN · ${challengeBy()} SET ${fmt(CHAL.score)}`;
    fitFont(ctx, ct, 15, 520); ctx.fillText(ct, LW / 2, HUD + 896);
  }
  if (shareVisible()) {
    const r = SHARE_BTN; ctx.fillStyle = '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.font = `20px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = LIME; ctx.fillText('SHARE ON X', r.x + r.w / 2, r.y + 27);
  }
  if (G.mode === 'scores' && G.menuBoard) {
    drawMenuBtn(MENU_BACK_BTN, '◀ BACK', false);
    ctx.font = `11px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#5f6955'; ctx.fillText(isTouch ? 'BACK TO THE MAIN MENU' : 'ESC / BACKSPACE = BACK TO THE MAIN MENU', LW / 2, MENU_BACK_BTN.y + MENU_BACK_BTN.h + 18);
  } else { ctx.fillStyle = LIME; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(G.time * 4); ctx.fillText(isTouch ? 'TAP TO PLAY AGAIN' : 'PRESS SPACE TO PLAY', LW / 2, HUD + (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 ? 962 : 960)); }
  ctx.restore();
}
function drawInitials() {
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(0, HUD, LW, TH); panel(HUD + 180, 620);
  ctx.textAlign = 'center'; graffiti(ctx, 'NEW HIGH SCORE', LW / 2, HUD + 250, 44, -0.04, LIME, 1, 5, seeded(3), 500);
  ctx.font = `36px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(fmt(G.score), LW / 2, HUD + 320);
  fitFont(ctx, 'PUT YOUR NAME IN THE SWAMP', 15, 500); ctx.fillStyle = PAPER; ctx.fillText('PUT YOUR NAME IN THE SWAMP', LW / 2, HUD + 360);
  for (let i = 0; i < 3; i++) {
    const x = LW / 2 + (i - 1) * 100, y = HUD + 480, on = i === INIT.pos;
    ctx.fillStyle = on ? 'rgba(204,255,0,0.15)' : 'rgba(255,255,255,0.05)'; ctx.fillRect(x - 40, y - 70, 80, 100);
    ctx.strokeStyle = on ? LIME : '#30382b'; ctx.lineWidth = 3; ctx.strokeRect(x - 40, y - 70, 80, 100);
    ctx.font = `72px ${FONT}`; ctx.fillStyle = on ? LIME : '#fff'; ctx.globalAlpha = on ? 0.7 + 0.3 * Math.sin(G.time * 10) : 1; ctx.fillText(ALPHA[INIT.letters[i]] === ' ' ? '_' : ALPHA[INIT.letters[i]], x, y + 8); ctx.globalAlpha = 1;
  }
  // touch buttons
  const btn = (x, label) => { ctx.fillStyle = 'rgba(204,255,0,0.12)'; ctx.fillRect(x - 70, HUD + 580, 140, 70); ctx.strokeStyle = LIME; ctx.strokeRect(x - 70, HUD + 580, 140, 70); ctx.font = `26px ${FONT}`; ctx.fillStyle = LIME; ctx.fillText(label, x, HUD + 626); };
  btn(130, '◀'); btn(300, 'OK'); btn(470, '▶');
  ctx.font = `13px ${BODY}`; ctx.fillStyle = '#8a9678'; ctx.fillText('← → change letter · SPACE / ENTER confirm · BACKSPACE back', LW / 2, HUD + 700);
  ctx.restore();
}
function drawBonus() {
  const b = G.bonus; if (!b) return; const k = b.t;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.6)'; ctx.fillRect(0, HUD, LW, TH); panel(HUD + 300, 360);
  ctx.textAlign = 'center'; graffiti(ctx, 'BACK TO THE LAGOON', LW / 2, HUD + 360, 46, -0.04, DANGER, 1, 4, seeded(11));
  ctx.font = `14px ${FONT}`; ctx.fillStyle = PAPER; ctx.fillText('LEVEL & GLOW RESET · LILIES RESET', LW / 2, HUD + 400);
  const rows = [[`FLIES CAUGHT THIS BALL`, G.ballJrok], [`CLOCK-INS × 25,000`, G.clockIns], [`BONUS MULTIPLIER`, b.x + 'X'], [`SWAMP FEE 2%`, '-' + fmt(b.fee)], [`TOTAL`, fmt(b.raw - b.fee)]];
  rows.forEach(([l, v], i) => { if (k < 0.3 + i * 0.35) return; const y = HUD + 450 + i * 40; ctx.font = `17px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = i === 4 ? LIME : i === 3 ? DANGER : '#fff'; ctx.fillText(l, 70, y); ctx.textAlign = 'right'; ctx.fillText(String(typeof v === 'number' ? fmt(v) : v), LW - 70, y); });
  ctx.restore();
}

// ---------------------------------------------------------------- main loop
let last = 0, acc = 0, frameDt = 0; const PROF = { u: 0, r: 0, n: 0 };
function frame(ts) {
  const now = ts / 1000; let dt = last ? now - last : 0; last = now; dt = Math.min(dt, 0.1);
  if (document.hidden) dt = 0;
  frameDt = dt;
  const p0 = performance.now();
  vqFrame(dt);
  if (HITSTOP.cool > 0) HITSTOP.cool -= dt;
  let simDt = dt;
  if (HITSTOP.left > 0) { HITSTOP.left -= dt; simDt = 0; } // micro hit-stop: simulation (and the balls) pause for ~20 ms
  if (G.mode === 'play') { acc += simDt; let n = 0; const maxT = (typeof KP4 !== 'undefined' && KP4.lowPower) ? 4 : 6; while (acc >= TICK && n < maxT) { update(TICK); acc -= TICK; n++; } if (n >= maxT) acc = 0; }
  else { G.time += dt; acc = 0; tickScreens(dt); }
  const p1 = performance.now();
  render(dt);
  const p2 = performance.now(); PROF.u += p1 - p0; PROF.r += p2 - p1; PROF.n++;
  requestAnimationFrame(frame);
}
function tickScreens(dt) {
  G.modeT = (G.modeT || 0) + dt;
  if ((G.mode === 'title' || G.mode === 'attract' || G.mode === 'scores') && performance.now() - (tickScreens.k || 0) > 5000) { tickScreens.k = performance.now(); netKick(); cloudKick(); }
  if (G.mode === 'bonus') { G.bonus.t += dt; if (G.bonus.t >= G.bonus.dur) finishBonus(); }
  if (G.mode === 'handle' && G.modeT > 120) submitHandle(false);
  if (G.mode === 'scores' && !G.menuBoard && G.modeT > 14) { G.mode = 'title'; G.modeT = 0; INIT.newIdx = -1; }
  if (RULES.open && (G.mode === 'title' || G.mode === 'attract')) G.modeT = 0;
  if (G.mode === 'title' && G.modeT > 12) { G.mode = 'attract'; G.modeT = 0; }
  if (G.mode === 'attract' && G.modeT > 7) { G.mode = 'title'; G.modeT = 0; }
}
function render(dt) {
  if (!staticLayer) return;
  const sc = VS * DPR;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = INK; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(sc, 0, 0, sc, 0, 0);
  // screen shake (playfield only)
  FX.shake = Math.max(0, FX.shake - dt * 40);
  let sx = FX.shake > 0.3 ? rand(-1, 1) * FX.shake * 0.5 : 0, sy = FX.shake > 0.3 ? rand(-1, 1) * FX.shake * 0.5 : 0;
  if (NUDGE.bump > 0) { sx += NUDGE.dir * -4 * NUDGE.bump; sy += (NUDGE.dir === 0 ? 4 : 2) * NUDGE.bump; }
  ctx.save(); ctx.translate(sx, sy); applyCamera();
  if (G.acid) drawAcid(dt); else { drawTable(dt); if (G.acidFade > 0) drawAcidFade(dt); }
  if (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') for (const b of G.balls) if (b.state !== 'gone') drawBall(b);
  if (G.acid) drawAcidTop(dt);
  if (G.mode === 'play' && !G.acid && Math.random() < 0.25) { const c = T.bumpers[Math.floor(Math.random() * 3)]; puff(c.x, c.y - 20, 'rgba(160,255,60,', 1); }
  drawFX(dt);
  drawCut(dt); drawNudgeFX(); drawComboMeter();
  ctx.restore();
  if (FX.flash > 0) { ctx.save(); ctx.globalAlpha = FX.flash; ctx.fillStyle = FX.flashColor; ctx.globalCompositeOperation = 'lighter'; ctx.fillRect(0, HUD, LW, TH); ctx.restore(); FX.flash = Math.max(0, FX.flash - dt * 1.6); }
  // vignette
  // vignette baked into static layer for smoothness
  if (G.mode === 'title') drawTitle();
  if (G.mode === 'attract') drawScores();
  if (G.mode === 'scores') drawScores();
  if (G.mode === 'initials') drawInitials();
  if (G.mode === 'handle') drawHandle();
  if (G.mode === 'bonus') drawBonus();
  if (G.mode === 'paused') { ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.7)'; ctx.fillRect(0, HUD, LW, TH); ctx.textAlign = 'center'; graffiti(ctx, 'PAUSED', LW / 2, HUD + 480, 70, -0.05, LIME, 1, 4, seeded(2)); ctx.font = `16px ${FONT}`; ctx.fillStyle = PAPER; ctx.fillText('STILL CHILL — PRESS P', LW / 2, HUD + 540); ctx.restore(); }
  if (G.mode === 'loading') { ctx.fillStyle = LIME; ctx.font = `24px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('WAKING THE SWAMP…', LW / 2, LH / 2); }
  if (G.mode === 'paused' && !RULES.open) { drawMenuBtn(PAUSE_RULES_BTN, 'HOW TO PLAY', false); ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.85)'; ctx.fillRect(30, HUD + 660, LW - 60, 130); drawDailyPanel(HUD + 684, true); ctx.restore(); }
  if (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0) { ctx.save(); drawDailyPanel(HUD + 1022, 'tiny'); ctx.restore(); }
  drawCardButton();
  drawHUD();
  drawDMD();
  drawRivalHud(); drawChallengeHud();
  drawBanner(dt);
  drawRules();
  drawCardPreview();
}

// ---------------------------------------------------------------- input
const keys = { left: false, right: false, plunge: false };
const touch = { left: false, right: false, plunge: false };
let isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
function anyStart() {
  Audio.init();
  if (G.mode === 'title' || G.mode === 'attract' || (G.mode === 'scores' && !G.menuBoard && G.modeT > 0.8)) { INIT.newIdx = -1; startGame(); return true; }
  return false;
}
function initialsInput(a) {
  if (G.modeT < 0.4) return;
  if (a === 'left') INIT.letters[INIT.pos] = (INIT.letters[INIT.pos] + ALPHA.length - 1) % ALPHA.length;
  if (a === 'right') INIT.letters[INIT.pos] = (INIT.letters[INIT.pos] + 1) % ALPHA.length;
  if (a === 'ok') { Audio.S.tick(); if (INIT.pos < 2) INIT.pos++; else commitInitials(); }
  if (a === 'back' && INIT.pos > 0) INIT.pos--;
  if (a !== 'ok') Audio.S.tick();
}
const KEYMAP = { ArrowLeft: 'left', KeyZ: 'left', ShiftLeft: 'left', ArrowRight: 'right', Slash: 'right', ShiftRight: 'right', Space: 'plunge', ArrowDown: 'plunge', Enter: 'plunge' };
window.addEventListener('keydown', e => {
  if (G.mode === 'handle') { // the input handles its own keys; keys landing elsewhere still work
    if (e.key === 'Enter') { e.preventDefault(); submitHandle(true); } else if (e.key === 'Escape') { e.preventDefault(); submitHandle(false); } else if (HUI.input && document.activeElement !== HUI.input && e.key.length === 1) HUI.input.focus();
    return;
  }
  const k = KEYMAP[e.code];
  if (k || e.code === 'ArrowUp') e.preventDefault();
  if (e.repeat) return;
  Audio.init();
  if (e.code === 'KeyM') { Audio.toggleMute(); return; }
  if (G.mode === 'play' && (e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && OD.meter >= 100 && !OD.active) { activateOverdrive(); }
  if (G.mode === 'play' && (e.code === 'ArrowUp' || e.code === 'KeyN')) { doNudge(0); return; }
  if (G.mode === 'play' && (e.code === 'Comma' || e.code === 'Period')) { doNudge(e.code === 'Comma' ? -1 : 1); return; }
  if (G.mode === 'initials') {
    if (k === 'left') initialsInput('left'); else if (k === 'right') initialsInput('right');
    else if (k === 'plunge') initialsInput('ok'); else if (e.code === 'Backspace') initialsInput('back');
    else if (/^Key[A-Z]$/.test(e.code) && e.code !== 'KeyZ' || /^Digit\d$/.test(e.code)) { e.preventDefault(); const ch = e.code.slice(-1); INIT.letters[INIT.pos] = ALPHA.indexOf(ch); initialsInput('ok'); }
    return;
  }
  if (RULES.open) { if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyP') { e.preventDefault(); closeRules(); } return; }
  if (CARD.preview) { if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); CARD.preview = false; } return; }
  if ((G.mode === 'title' || G.mode === 'attract') && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { if (G.mode === 'attract') { G.mode = 'title'; } crewSelect(CREW.sel + (e.code === 'ArrowLeft' ? -1 : 1)); return; }
  if (e.code === 'KeyR' && (G.mode === 'title' || G.mode === 'attract' || G.mode === 'paused')) { openRules(); return; }
  if (e.code === 'KeyH' && (G.mode === 'title' || G.mode === 'attract')) { openMenuScores(); return; }
  if (G.mode === 'scores' && G.menuBoard && (e.code === 'Escape' || e.code === 'Backspace')) { e.preventDefault(); closeMenuScores(); return; }
  if ((e.code === 'KeyP' || e.code === 'Escape') && (G.mode === 'play' || G.mode === 'paused')) { G.mode = G.mode === 'play' ? 'paused' : 'play'; keys.left = keys.right = keys.plunge = false; return; }
  if (G.mode === 'scores' && (k === 'left' || k === 'right')) { switchTab(k === 'left' ? -1 : 1); return; }
  if (k === 'plunge' && anyStart()) return;
  if (k) keys[k] = true;
});
window.addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
// iOS/Safari unlock: run synchronously inside every kind of gesture (capture phase, so it runs even if a handler stops the event).
// touchstart alone is not always enough on iOS, so touchend/pointerup/click/keydown all unlock and re-resume too.
['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'keydown'].forEach(t => window.addEventListener(t, () => Audio.gesture(true), { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => Audio.back());
window.addEventListener('pageshow', () => Audio.back());
window.addEventListener('focus', () => Audio.back());
window.addEventListener('blur', () => { keys.left = keys.right = keys.plunge = false; if (G.mode === 'play') G.mode = 'paused'; });
function toLogical(t) { const r = canvas.getBoundingClientRect(); return [(t.clientX - r.left) / VS, (t.clientY - r.top) / VS]; }
const activeTouches = new Map();
function refreshTouch() {
  touch.left = touch.right = touch.plunge = false;
  for (const z of activeTouches.values()) touch[z] = true;
}
function zoneFor(x, y) {
  if (x > 520 && y > HUD + 700 && shooterBall()) return 'plunge';
  if (shooterBall() && y > HUD + 350 && x > 300) return 'plunge';
  return x < LW / 2 ? 'left' : 'right';
}
function onPointerDown(x, y, id) {
  Audio.init();
  if (y < 162 && y > 124 && x > 330 && x < 440) { Audio.toggleMute(); return; }
  if (G.mode === 'handle') { if (HUI.input) try { HUI.input.focus({ preventScroll: true }); } catch (e) {} return; }
  { const hh = handleHit(x, y); if (hh) { pendingLink = { h: hh, id }; return; } }
  if (G.mode === 'initials') { if (y > HUD + 570 && y < HUD + 660) { if (x < 215) initialsInput('left'); else if (x < 385) initialsInput('ok'); else initialsInput('right'); } return; }
  if (RULES.open) { closeRules(); return; }
  if (CARD.preview) { CARD.preview = false; return; }
  if (G.mode === 'paused') { if (inRect(PAUSE_RULES_BTN, x, y)) { openRules('paused'); return; } G.mode = 'play'; return; }
  if (G.mode === 'play' && !G.acid && inRect({ x: OD_BTN.x, y: OD_BTN.y + HUD, w: OD_BTN.w, h: OD_BTN.h }, x, y) && OD.meter >= 100 && !OD.active) { activateOverdrive(); return; }
  if (G.mode === 'title' || G.mode === 'attract') {
    if (inRect(PLAY_BTN, x, y)) { anyStart(); return; }
    if (inRect(TITLE_HS_BTN, x, y)) { openMenuScores(); return; }
    if (inRect(TITLE_RULES_BTN, x, y)) { openRules('title'); return; }
    for (let i = 0; i < 5; i++) if (inRect(crewSlot(i), x, y)) { G.mode = 'title'; crewSelect(i); return; }
  }
  if (G.mode === 'scores' && G.menuBoard && inRect(MENU_BACK_BTN, x, y)) { closeMenuScores(); return; }
  if (shareVisible() && inRect(SHARE_BTN_L, x, y)) { openShare(); return; } // never restarts the game
  if (cardVisible() && inRect(CARD_BTN, x, y)) { saveScoreCard(); return; }
  if (G.mode === 'scores') { const t = tabHit(x, y); if (t >= 0) { if (t !== NET.tab) { NET.tab = t; G.modeT = Math.min(G.modeT, 1); Audio.S.tick(); } return; } }
  if (anyStart()) return;
  if (G.mode === 'play') { const nz = nudgeZone(x, y); if (nz !== null && !inShooter({ x })) { doNudge(nz); return; } activeTouches.set(id, zoneFor(x, y)); refreshTouch(); }
}
canvas.addEventListener('touchstart', e => { Audio.gesture(true); e.preventDefault(); isTouch = true; for (const t of e.changedTouches) { const [x, y] = toLogical(t); onPointerDown(x, y, t.identifier); } }, { passive: false });
const endT = e => { if (e.type === 'touchend') Audio.gesture(true); e.preventDefault(); for (const t of e.changedTouches) { activeTouches.delete(t.identifier); if (pendingLink && pendingLink.id === t.identifier) { const [x, y] = toLogical(t), h = pendingLink.h; pendingLink = null; if (e.type === 'touchend' && handleHit(x, y) === h) openX(h); } } refreshTouch(); };
canvas.addEventListener('touchend', endT, { passive: false }); canvas.addEventListener('touchcancel', endT, { passive: false });
function plungeDragStart(x, y, id) {
  if (G.mode !== 'play' || !shooterBall()) return;
  if (zoneFor(x, y) !== 'plunge') return;
  PLUNGE.dragId = id; PLUNGE.dragY0 = y; PLUNGE.dragP = 0; PLUNGE.dragged = false;
}
function plungeDragMove(x, y, id) {
  if (PLUNGE.dragId !== id) return;
  const dy = y - PLUNGE.dragY0;
  if (dy > 10) { PLUNGE.dragged = true; PLUNGE.dragP = clamp(dy / 170, 0, 1); }
}
canvas.addEventListener('touchstart', e => { for (const t of e.changedTouches) { const [x, y] = toLogical(t); plungeDragStart(x, y, t.identifier); } }, { passive: true });
canvas.addEventListener('touchmove', e => { for (const t of e.changedTouches) { const [x, y] = toLogical(t); plungeDragMove(x, y, t.identifier); } }, { passive: true });
canvas.addEventListener('mousedown', e => { const [x, y] = toLogical(e); plungeDragStart(x, y, 'mouse'); });
window.addEventListener('mousemove', e => { if (PLUNGE.dragId === 'mouse') { const [x, y] = toLogical(e); plungeDragMove(x, y, 'mouse'); } });
canvas.addEventListener('mousedown', e => { if (isTouch && e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return; const [x, y] = toLogical(e); onPointerDown(x, y, 'mouse'); });
window.addEventListener('mouseup', e => { activeTouches.delete('mouse'); refreshTouch(); if (pendingLink && pendingLink.id === 'mouse') { const h = pendingLink.h; pendingLink = null; const [x, y] = toLogical(e); if (handleHit(x, y) === h) openX(h); } });
canvas.addEventListener('mousemove', e => { const [x, y] = toLogical(e); const c = handleHit(x, y) || (G.mode === 'title' && inRect(MENU_HS_BTN, x, y)) || (G.mode === 'scores' && G.menuBoard && inRect(MENU_BACK_BTN, x, y)) || (shareVisible() && inRect(SHARE_BTN, x, y)) ? 'pointer' : ''; if (canvas.style.cursor !== c) canvas.style.cursor = c; });
window.addEventListener('resize', () => { resize(); placeHandleUI(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'play') G.mode = 'paused'; });

// ---------------------------------------------------------------- boot + debug/test API

window.KP = {
  G, T, FX, CHARS, PROF, IMG, Audio,
  start() { startGame(); }, gameOver() { gameOver(); },
  keys, setBot(on, skill = 0.55, noflip = false) { bot = on; botState.skill = skill; botState.noflip = noflip; botState.flip = [false, false]; botState.plunge = false; },
  setHeadless(h) { headless = h; },
  // run the simulation synchronously (no rendering) — used by the soak tests
  simulate(seconds, opts = {}) {
    const steps = Math.round(seconds / TICK); let gameOvers = 0;
    for (let i = 0; i < steps; i++) {
      if (G.mode === 'play') update(TICK);
      else if (G.mode === 'bonus') { G.time += TICK; G.bonus.t += TICK; if (G.bonus.t >= G.bonus.dur) finishBonus(); }
      else if (G.mode === 'initials') { G.modeT = 1; INIT.letters = [9, 13, 10]; INIT.pos = 2; commitInitials(); gameOvers++; if (!opts.restart) return { gameOvers, i }; startGame(); }
      else if (G.mode === 'scores' || G.mode === 'title' || G.mode === 'attract') { if (G.mode === 'scores') gameOvers++; if (!opts.restart) return { gameOvers, i }; startGame(); }
      if (opts.check) { const bad = opts.check(); if (bad) return { error: bad, i, gameOvers }; }
    }
    return { gameOvers, steps };
  },
  net: NET, boardRows, flushPending, refreshBoards, queueSubmit, submitHandle, splitName, cleanHandle, xUrl, handleHits: HANDLE_HITS, TA, ACID, AV, tryAcid, acidExit, openX,
  scores: () => HS.slice(), resetScores() { HS = []; saveScores(HS); },
  launch, serveBall, makeBall, startMode, startMultiball, startWizard, unstick, modeProgress,
  openMenuScores, closeMenuScores, menuButtons: { hs: MENU_HS_BTN, back: MENU_BACK_BTN },
  beginInitials() { G.mode = 'initials'; G.modeT = 1; INIT.letters = [0, 0, 0]; INIT.pos = 0; },
  get mode() { return G.mode; }, set mode(m) { G.mode = m; },
  get V3() { return { CREW, PERKS, crewSelect, RUN, PLUNGE, KICK, SPIN, RAID, raidStart, DMD, dmdShow, RULES, openRules, closeRules, dailyGoals, utcDay, DAILY, badges, dailyCheck,
    renderScoreCard, scoreCardDataURL, saveScoreCard, CARD, CARD_BTN, SHARE_BTN_L, TITLE_HS_BTN, TITLE_RULES_BTN, PAUSE_RULES_BTN, crewSlot, kickbackFire, spinnerPass, plungeDragStart, plungeDragMove, plungerRelease, comboWindow }; },
  get V4() { return { PLAY_BTN, OD_BTN, OD, CAM, GI, CROSS, MINI, hudPortrait, arrowInsertState, activateOverdrive, odCharge, camPunch, giStart, crossShot }; },
  get V2() { return { NUDGE, RIVAL, CHAL, VQ, HITSTOP, FX, doNudge, nudgeZone, parseChallenge, shareUrl, shareLink, rivalNext, rivalLabel, stickerCut, comboMult, SHARE_BTN, shareVisible, lightPool }; },
};

// ==================================================================== V2 UPGRADES
// 1 dynamic lighting / trails / hit juice · 2 cabinet depth & materials · 3 cradle, tip control, nudge & tilt
// 4 next-rival HUD + ?beat= challenges + Share on X · 5 character cut-ins + combo meter.  Render/FX never change the rules.

// ---- quality tier for the new effects (2 desktop, 1 touch, drops to 0 if frames run slow; reduced-motion → calmer)
const VQ = { q: 2, reduce: false, slowT: 0, inited: false };
function vqInit() { if (VQ.inited) return; VQ.inited = true; VQ.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); VQ.q = isTouch ? 1 : 2; }
function vqFrame(dt) { vqInit(); if (dt > 0.034) VQ.slowT += dt; else VQ.slowT = Math.max(0, VQ.slowT - dt * 0.5); if (VQ.slowT > 1.5 && VQ.q > 0) { VQ.q--; VQ.slowT = 0; } }

// ---- 1. light pools (local, smoothly decaying; never full-screen, never faster than 3 Hz)
FX.lights = [];
function lightPool(x, y, color, r, a, dur) {
  if (headless) return;
  for (const l of FX.lights) if (Math.abs(l.x - x) < 4 && Math.abs(l.y - y) < 4 && l.c === color) { l.a = Math.min(1, Math.max(l.a * (1 - l.t / l.dur), a)); l.t = 0; l.r = Math.max(l.r, r); return; }
  FX.lights.push({ x, y, c: color, r, a, t: 0, dur }); if (FX.lights.length > 14) FX.lights.shift();
}
function drawLights(dt) {
  if (!FX.lights.length) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const l of FX.lights) { l.t += dt; const k = 1 - l.t / l.dur; if (k <= 0) continue; const e = k * k; glowAt(l.c, l.x, l.y + HUD, l.r * (1 + (1 - k) * 0.35), l.a * e); }
  ctx.restore();
  FX.lights = FX.lights.filter(l => l.t < l.dur);
}
const AMBER = '#ff9a1f';

// ---- 1. hit-stop: a ~20 ms freeze of the simulation (visuals + physics) on big hits. Never during the acid trip.
const HITSTOP = { left: 0, cool: 0, count: 0 };
function hitStop(ms) { if (headless || G.acid || VQ.reduce) return; if (HITSTOP.cool > 0) return; HITSTOP.left = Math.max(HITSTOP.left, clamp(ms, 18, 25) / 1000); HITSTOP.cool = 0.35; HITSTOP.count++; }

// ---- 2. cabinet depth: baked drop shadows under rails/guides/ramps/slings (static layer) + brushed-metal sheen on rails
function bakeDepth(x2) {
  x2.save();
  for (const s of T.segs) {
    if (s.draw === 'none' || s.draw === 'slingface') continue;
    x2.save(); x2.lineCap = 'round';
    x2.strokeStyle = 'rgba(0,0,0,0.42)'; x2.lineWidth = s.r * 2 + 5;
    x2.beginPath(); x2.moveTo(s.ax + 4, s.ay + 6); x2.lineTo(s.bx + 4, s.by + 6); x2.stroke();
    x2.strokeStyle = 'rgba(0,0,0,0.22)'; x2.lineWidth = s.r * 2 + 12;
    x2.beginPath(); x2.moveTo(s.ax + 6, s.ay + 9); x2.lineTo(s.bx + 6, s.by + 9); x2.stroke();
    x2.restore();
  }
  // slingshot bodies + drop/punch plastics
  [[[100, 792], [100, 876], [164, 922]], [[460, 792], [460, 876], [396, 922]]].forEach(p => {
    x2.save(); x2.translate(5, 7); x2.beginPath(); x2.moveTo(...p[0]); x2.lineTo(...p[1]); x2.lineTo(...p[2]); x2.closePath();
    x2.fillStyle = 'rgba(0,0,0,0.45)'; x2.fill(); x2.restore();
  });
  x2.restore();
}
function drawRailSheen() {
  ctx.save(); ctx.lineCap = 'round';
  for (const s of T.segs) {
    if (!(s.draw === 'rail' || s.draw === 'guide' || s.draw === 'arc')) continue;
    // brushed sheen: a thin bright line offset toward the light (upper-left), plus sparse fine grain ticks
    ctx.strokeStyle = 'rgba(235,245,220,0.42)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(s.ax - 1.2, s.ay + HUD - 1.4); ctx.lineTo(s.bx - 1.2, s.by + HUD - 1.4); ctx.stroke();
    if (VQ.q >= 1 && s.len > 40) {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 0.8;
      const n = Math.floor(s.len / 22);
      for (let i = 1; i < n; i++) { const t = i / n, x = lerp(s.ax, s.bx, t), y = lerp(s.ay, s.by, t) + HUD; ctx.beginPath(); ctx.moveTo(x - s.ty * s.r * 0.6, y + s.tx * s.r * 0.6); ctx.lineTo(x + s.ty * s.r * 0.6, y - s.tx * s.r * 0.6); ctx.stroke(); }
    }
  }
  ctx.restore();
}
// heat haze over the stove burners while cooking (lit mode / level 2+ / recent hits): slow rising translucent wisps
function drawHeatHaze() {
  if (VQ.q < 1 || VQ.reduce || headless) return;
  const t = G.time;
  ctx.save();
  T.bumpers.forEach((c, i) => {
    const heat = (G.md ? 1 : 0) + (G.level >= 2 ? 0.6 : 0) + (G.storm > 0 ? 0.6 : 0) + c.flash * 0.8 + 0.35;
    const a = Math.min(0.16, 0.05 * heat);
    for (let k = 0; k < 3; k++) {
      const ph = (t * 0.55 + k / 3 + i * 0.21) % 1, y = c.y + HUD - 10 - ph * 62, x = c.x + Math.sin(t * 2.2 + k * 2.1 + i) * 7;
      const w = 16 + ph * 18, h = 7 + ph * 6;
      ctx.globalAlpha = a * Math.sin(ph * Math.PI);
      ctx.drawImage(glow('haze', 'rgba(220,255,170,0.9)', 'rgba(220,255,170,0)'), x - w, y - h, w * 2, h * 2);
    }
  });
  ctx.restore();
}

// ---- 3. nudge + tilt
const NUDGE = { cd: 0, warn: 0, warnT: 0, tilt: false, bump: 0, dir: 0, count: 0, tiltCount: 0 };
function nudgeFlippersOff() { return NUDGE.tilt; }
function doNudge(dir) { // dir -1 = from the left (ball pushed right), +1 = from the right, 0 = up
  if (G.mode !== 'play' || G.acid || NUDGE.tilt) return false;
  if (NUDGE.cd > 0) return false;
  NUDGE.cd = 0.45; NUDGE.count++;
  NUDGE.bump = 1; NUDGE.dir = dir;
  NUDGE.warn++; NUDGE.warnT = 3.5;
  if (NUDGE.warn >= 3) {
    NUDGE.tilt = true; NUDGE.tiltCount++; G.stats.tilts = (G.stats.tilts || 0) + 1;
    G.ballSave = 0; // tilted ball drains cleanly to end the current ball
    callout('TILT!', 'TOO ROUGH · FLIPPERS DEAD UNTIL THE BALL DRAINS', DANGER, 2.2); Audio.S.drain(); shake(10);
  } else {
    callout('WARNING ' + NUDGE.warn + '/2', 'EASY ON THE TABLE', GOLD, 1.0); Audio.S.tick(); shake(5);
    for (const b of G.balls) {
      if (b.state !== 'play' || (inShooter(b) && b.y > 330)) continue;
      const ix = dir === 0 ? rand(-60, 60) : -dir * 230, iy = dir === 0 ? -170 : -90;
      b.vx += ix; b.vy += iy;
      const sp = Math.hypot(b.vx, b.vy); if (sp > MAX_SPEED) { b.vx *= MAX_SPEED / sp; b.vy *= MAX_SPEED / sp; }
    }
  }
  G.stats.nudges = (G.stats.nudges || 0) + 1;
  return true;
}
function nudgeUpdate(dt) {
  if (NUDGE.cd > 0) NUDGE.cd -= dt;
  if (NUDGE.bump > 0) NUDGE.bump = Math.max(0, NUDGE.bump - dt * 5);
  if (NUDGE.warnT > 0) { NUDGE.warnT -= dt; if (NUDGE.warnT <= 0 && !NUDGE.tilt) NUDGE.warn = 0; }
}
function nudgeResetBall() { NUDGE.tilt = false; NUDGE.warn = 0; NUDGE.warnT = 0; NUDGE.cd = 0; }
function drawNudgeFX() {
  if (G.mode !== 'play' && G.mode !== 'paused') return;
  if (NUDGE.bump > 0 && !G.acid) { // table bump: a quick edge flash on the nudged side
    ctx.save(); ctx.globalAlpha = NUDGE.bump * 0.35; ctx.globalCompositeOperation = 'lighter';
    const x = NUDGE.dir < 0 ? 20 : NUDGE.dir > 0 ? LW - 20 : LW / 2;
    glowAt(GOLD, x, HUD + 520, 120, NUDGE.bump * 0.5); ctx.restore();
  }
  if (isTouch && G.mode === 'play' && !NUDGE.tilt) {
    ctx.save(); ctx.font = `10px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#8a9678'; ctx.globalAlpha = 0.45;
    ctx.fillText('NUDGE', 60, HUD + 372); ctx.fillText('NUDGE', 512, HUD + 372); ctx.restore();
  }
  if (NUDGE.tilt) {
    ctx.save(); ctx.font = `30px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = DANGER; ctx.globalAlpha = 0.75 + 0.25 * Math.sin(G.time * 6);
    if (!headless) { ctx.shadowColor = DANGER; ctx.shadowBlur = 0; } ctx.fillText('TILT', 280, HUD + 880); ctx.restore();
  } else if (NUDGE.warn > 0 && G.mode === 'play') {
    ctx.save(); ctx.font = `12px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.fillText('TILT WARNING ' + NUDGE.warn + '/2', 280, HUD + 880); ctx.restore();
  }
}
// mobile nudge zones: upper-left / upper-right of the playfield (below the HUD, above the flipper halves, clear of the shooter lane)
function nudgeZone(x, y) {
  if (y < HUD + 190 || y > HUD + 560) return null;
  if (x >= 22 && x <= 100) return -1;
  if (x >= 484 && x <= 538) return 1;
  return null;
}

// ---- 3. flipper cradle damping + tip control
function flipperFeel(b, f, t, nx, ny) {
  const sp = Math.hypot(b.vx, b.vy);
  const up = Math.abs(f.a - f.up) < 0.03;
  // cradle: held up, ball resting on the upper face in the inner (crotch) part of the flipper, slow/medium speed
  if (f.held && up && ny < -0.3 && t < 0.62 && sp < 520) {
    const k = 0.90; b.vx *= k; b.vy *= k;
    if (Math.hypot(b.vx, b.vy) < 14) { b.vx = 0; b.vy = 0; }
    b.cradleHold = G.time;
  }
  // tip control: a moving flipper striking with its outer third sends the ball up toward the lanes/ramps on that side
  const movingUp = f.held && Math.abs(f.w) > 2;
  if (movingUp && t > 0.66 && ny < 0.2 && sp > 300) {
    const tipx = f.side === 0 ? 0.20 : -0.20; // slight outward lean toward the same-side ramp/orbit
    const want = Math.atan2(-1, tipx), cur = Math.atan2(b.vy, b.vx);
    let d = want - cur; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < 0.9 && b.vy < 0) { const na = cur + d * 0.22; b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp; }
  }
}

// ---- 4. next-rival HUD + challenges + share
function shortScore(n) { n = Math.floor(n); if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M'; if (n >= 1e4) return (n / 1e3).toFixed(0) + 'K'; return fmt(n); }
function rivalRows() {
  if (cloudOn() && CLOUD.entries) return { src: 'online', rows: cloudRows(0) };
  const a = NET.boards.alltime;
  if (netOn() && NET.ok !== false && a && a.rows.length) return { src: 'online', rows: a.rows };
  return { src: 'local', rows: HS };
}
const RIVAL = { target: null, top: false, passed: 0 };
function rivalLabel(r) { const h = cleanHandle(r[3]); return h ? '@' + h.toUpperCase() : (cleanName(r[0], 10) || '???'); }
function rivalNext(score) { // lowest-ranked row strictly above score
  const rows = rivalRows().rows.filter(r => Array.isArray(r) && typeof r[1] === 'number');
  let best = null; for (const r of rows) if (r[1] > score && (!best || r[1] < best[1])) best = r;
  return best;
}
function rivalUpdate() {
  if (G.mode !== 'play' && G.mode !== 'bonus') return;
  const rows = rivalRows().rows;
  if (!rows.length) { RIVAL.target = null; return; }
  if (RIVAL.target && G.score > RIVAL.target[1]) {
    const passed = RIVAL.target; RIVAL.passed++;
    const nx = rivalNext(G.score);
    callout('PASSED ' + rivalLabel(passed) + '!', nx ? 'NEXT: ' + rivalLabel(nx) + ' · ' + shortScore(nx[1]) : '#1 HIGH SCORE!', GOLD, 1.8);
    Audio.S.levelup(); burst(300, 40, GOLD, 14, 200);
    RIVAL.target = nx; RIVAL.top = !nx;
    if (!nx) callout('#1 HIGH SCORE!', 'CROWN OF THE LAGOON', GOLD, 2.2);
    return;
  }
  if (!RIVAL.target && !RIVAL.top) { RIVAL.target = rivalNext(G.score); RIVAL.top = !RIVAL.target && rows.some(r => r[1] <= G.score); }
  else if (RIVAL.target && !rows.includes(RIVAL.target)) { RIVAL.target = rivalNext(G.score); }
}
function rivalReset() { RIVAL.target = null; RIVAL.top = false; RIVAL.passed = 0; CHAL.beaten = false; CHAL.announced = false; }
// ?beat=<score>&by=<NAME_OR_HANDLE>
const CHAL = { on: false, score: 0, by: '', beaten: false, announced: false };
function parseChallenge(search) {
  try {
    const q = new URLSearchParams(search || '');
    if (!q.has('beat')) return null;
    const beat = q.get('beat') || '';
    if (!/^[0-9]{1,9}$/.test(beat)) return null;
    const score = parseInt(beat, 10); if (!(score > 0)) return null;
    let by = q.has('by') ? (q.get('by') || '') : '';
    by = by.trim().replace(/^@+/, '').toUpperCase();
    if (by && !/^[A-Z0-9_]{1,15}$/.test(by)) by = '';
    return { score, by: by || 'A KROCCO' };
  } catch (e) { return null; }
}
function loadChallenge() { const c = parseChallenge(location.search); if (c) { CHAL.on = true; CHAL.score = c.score; CHAL.by = c.by; } }
function challengeBy() { return /^[A-Z0-9_]{1,15}$/.test(CHAL.by) && CHAL.by !== 'A KROCCO' ? '@' + CHAL.by : CHAL.by; }
function challengeUpdate() {
  if (!CHAL.on || CHAL.beaten || (G.mode !== 'play' && G.mode !== 'bonus')) return;
  if (G.score > CHAL.score) { CHAL.beaten = true; callout('CHALLENGE BEATEN!', 'YOU PASSED ' + challengeBy() + ' · ' + shortScore(CHAL.score), LIME, 2.2); Audio.S.jackpot(); }
}
function challengeText() { return 'BEAT ' + challengeBy() + ' · ' + shortScore(CHAL.score); }
const GAME_URL = 'https://0gbe.github.io/krocco-pinball/';
function shareWho() { const h = storedHandle(); if (h) return h.toUpperCase(); return (INIT.name && Math.floor(G.lastScore || 0) === INIT.score ? cleanName(INIT.name, 10) : '') || 'A_KROCCO'; }
function shareLink(score, who) {
  score = Math.floor(score); who = String(who || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 15) || 'A_KROCCO';
  return GAME_URL + '?beat=' + score + '&by=' + who;
}
function shareUrl() {
  const score = Math.floor(G.lastScore || 0), who = shareWho();
  const text = 'I scored ' + fmt(score) + ' on Krocco Pinball by Ogbe. Rough day. Still chill. Beat my score:';
  return 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(shareLink(score, who));
}
const SHARE_BTN = { x: 68, y: HUD + 976, w: 220, h: 42 }; // v3: left half, beside SAVE SCORE CARD
function shareVisible() { return G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 && G.modeT > 0.3; }
function openShare() { const u = shareUrl(); try { const w = window.open(u, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; } catch (e) {} }
function drawPill(text, cx, y, color, maxW) {
  ctx.save(); ctx.font = `12px ${FONT}`; let fs = 12; const w0 = ctx.measureText(text).width; if (w0 > maxW - 20) { fs = Math.max(8, Math.floor(12 * (maxW - 20) / w0)); ctx.font = `${fs}px ${FONT}`; }
  const w = ctx.measureText(text).width + 20, x = cx - w / 2;
  ctx.fillStyle = 'rgba(5,6,5,0.82)'; ctx.fillRect(x, y, w, 20); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, 20);
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, cx, y + 10.5); ctx.restore();
}
function drawRivalHud() {
  if (!(G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused')) return;
  let txt, col = GOLD;
  if (RIVAL.target) txt = 'NEXT: ' + rivalLabel(RIVAL.target) + ' · ' + shortScore(RIVAL.target[1]);
  else if (RIVAL.top) txt = '#1 HIGH SCORE!';
  else return;
  // slim pill along the bottom edge of the HUD panel (clear of the score, ball count and SOUND button)
  ctx.save(); ctx.font = `11px ${FONT}`; const w = Math.min(250, ctx.measureText(txt).width + 16);
  const x = 262, y = 133;
  ctx.fillStyle = 'rgba(20,10,4,0.9)'; ctx.beginPath(); ctx.roundRect(x, y, w, 16, 6); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.strokeRect(x, y, w, 16);
  ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; fitFont(ctx, txt, 11, w - 8); ctx.fillText(txt, x + w / 2, y + 8.5); ctx.restore();
}
function drawChallengeHud() {
  if (!CHAL.on) return;
  if (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') drawPill((CHAL.beaten ? 'BEATEN: ' : 'CHALLENGE: ') + challengeText(), 300, HUD + 8, CHAL.beaten ? LIME : PINK, 330);
}

// ---- 5. combo meter + sticker cut-ins
FX.cut = null;
function stickerCut(i, label) {
  if (headless) return;
  FX.cut = { i, label, t: 0, dur: 1.8, side: i % 2 };
}
function drawCut(dt) {
  const c = FX.cut; if (!c) return;
  c.t += dt; if (c.t >= c.dur) { FX.cut = null; return; }
  const img = IMG['cut' + c.i] || IMG['p' + c.i]; if (!img) return;
  const k = c.t / c.dur, col = CHARS[c.i].color;
  const ease = k < 0.12 ? 1 - Math.pow(1 - k / 0.12, 3) : k > 0.86 ? 1 - (k - 0.86) / 0.14 : 1;
  const s = 150, y = HUD + 560;
  const xEnd = c.side ? LW - s - 26 : 26, x = c.side ? lerp(LW + 10, xEnd, ease) : lerp(-s - 10, xEnd, ease);
  ctx.save(); ctx.globalAlpha = clamp(ease * 1.1, 0, 1); ctx.translate(x + s / 2, y + s / 2); ctx.rotate(c.side ? 0.06 : -0.06);
  // sticker: white border slab + drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(-s / 2 + 6, -s / 2 + 8, s + 8, s + 30);
  ctx.fillStyle = '#f1ecd8'; ctx.fillRect(-s / 2 - 6, -s / 2 - 6, s + 12, s + 36);
  ctx.fillStyle = '#0b0d09'; ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
  ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.font = `14px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0b0d09';
  fitFont(ctx, c.label, 14, s + 4, FONT); ctx.fillText(c.label, 0, s / 2 + 15);
  ctx.restore();
}
function comboMult() { return G.combo && G.combo.t > 0 ? G.combo.n + 1 : 1; }
function drawComboMeter() {
  if (!(G.mode === 'play' || G.mode === 'paused') || G.acid) return;
  const m = comboMult(); if (m < 2) return;
  const w = 150, h = 10, x = 300 - w / 2, y = HUD + 905;
  const frac = clamp(G.combo.t / (G.combo.max || 3), 0, 1), col = m >= 4 ? PINK : m >= 3 ? GOLD : CYAN;
  ctx.save();
  ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(x - 4, y - 24, w + 8, 40);
  ctx.font = `18px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = col; if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 0; }
  ctx.fillText(m + 'X COMBO', 300, y - 6); ctx.shadowBlur = 0;
  ctx.fillStyle = '#1a1d17'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = col; if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 0; } ctx.fillRect(x, y, w * frac, h);
  ctx.restore();
}


// ---------------------------------------------------------------- v6 Visual Overhaul: $JROK centerpiece, live atmosphere, hit bursts, spotlight cones, reactive portrait border
const V6 = { wisps: [], embers: [], bursts: [], bumperChain: 0, bumperChainT: 0 };
for (let i = 0; i < 15; i++) {
  V6.wisps.push({ bi: i % 3, x: 0, y: 0, vy: 18 + (i % 5) * 6, vx: ((i % 3) - 1) * 5, r: 9 + (i % 4) * 5, age: (i / 15) * 2.4, life: 2.2 + (i % 3) * 0.4 });
}
for (let i = 0; i < 14; i++) {
  V6.embers.push({ a: i * 0.45, rad: 16 + (i % 5) * 10, vy: 14 + (i % 4) * 6, age: (i / 14) * 1.8, life: 1.6 + (i % 3) * 0.35, col: i % 2 ? LIME : GOLD });
}
const BURST_WORDS = ['LIT!', 'CHOMP!', 'ZAP!', 'RIP!', 'BOOM!'];
function v6SpawnHitBurst(x, y, color) {
  V6.bumperChainT = 1.1; V6.bumperChain++;
  const word = V6.bumperChain >= 2 ? BURST_WORDS[(V6.bumperChain - 2) % BURST_WORDS.length] : '';
  V6.bursts.push({ x, y, color: color || LIME, word, t: 0, dur: 0.45, rot: (Math.random() - 0.5) * 0.35 });
  if (V6.bursts.length > 10) V6.bursts.shift();
}
const _onContactV5 = onContact;
onContact = function (b, o, imp, nx, ny) {
  _onContactV5(b, o, imp, nx, ny);
  if (!G.acid && o && o.kind === 'bumper' && o.flash > 0.9) {
    v6SpawnHitBurst(o.x, o.y, o.idx % 2 ? PINK : LIME);
  }
};
if (typeof activateOverdrive === 'function') {
  const _actOdV5 = activateOverdrive;
  activateOverdrive = function () {
    const was = OD.active;
    const res = _actOdV5();
    if (!was && OD.active) Audio.S.bong();
    return res;
  };
}
const _launchV5 = launch;
launch = function (power, manual) {
  _launchV5(power, manual);
  if (manual && power > 0.45) Audio.S.lighter();
};

function drawV6Centerpiece(t) {
  if (KP_LAYOUT.lanes) return; // old center saucer art removed in the Krocco redesign
  const cx = 280, cy = 536 + HUD;
  const charge = clamp((G.jackpot - 250000) / 1500000, 0, 1);
  const pulse = 0.5 + 0.5 * Math.sin(t * (3.2 + charge * 4));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glowAt(LIME, cx, cy, 46 + charge * 26 + pulse * 10, 0.28 + charge * 0.32 + pulse * 0.12);
  if (charge > 0.35) glowAt(PINK, cx, cy, 34 + pulse * 8, 0.16 * charge);
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8, rx = cx + Math.cos(a) * 32, ry = cy + Math.sin(a) * 25;
    i ? ctx.lineTo(rx, ry) : ctx.moveTo(rx, ry);
  }
  ctx.closePath();
  const bg = ctx.createRadialGradient(cx, cy - 6, 4, cx, cy, 34);
  bg.addColorStop(0, '#1e320c'); bg.addColorStop(0.65, '#0c1208'); bg.addColorStop(1, '#05040a');
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = charge > 0.5 ? GOLD : LIME; ctx.lineWidth = 2 + charge * 1.2;
  if (!headless) { ctx.shadowColor = charge > 0.5 ? GOLD : LIME; ctx.shadowBlur = 0; }
  ctx.stroke(); ctx.shadowBlur = 0;
  if (IMG.rock) {
    const sz = 28 + pulse * 3 + charge * 4;
    ctx.drawImage(IMG.rock, cx - sz / 2, cy - sz / 2 - 4, sz, sz);
  }
  ctx.font = uiFont(12, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3; ctx.strokeStyle = '#050605'; ctx.strokeText('FLY', cx, cy + 13);
  ctx.fillStyle = charge > 0.5 ? '#fff6a8' : '#e6ff80'; ctx.fillText('FLY', cx, cy + 13);
  const nSparks = 3 + Math.floor(charge * 4);
  for (let i = 0; i < nSparks; i++) {
    const a = t * (1.4 + charge * 1.6) + i * (Math.PI * 2 / nSparks);
    const sx = cx + Math.cos(a) * (30 + pulse * 3), sy = cy + Math.sin(a) * (22 + pulse * 2);
    ctx.fillStyle = i % 2 ? LIME : GOLD; ctx.globalAlpha = 0.55 + 0.4 * pulse;
    ctx.beginPath(); ctx.arc(sx, sy, 1.8 + charge, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawV6Atmosphere(dt) {
  const t = G.time;
  if (V6.bumperChainT > 0) { V6.bumperChainT -= dt; if (V6.bumperChainT <= 0) V6.bumperChain = 0; }
  ctx.save();
  for (const w of V6.wisps) {
    w.age += dt;
    const bm = T.bumpers[w.bi]; if (!bm) continue;
    if (w.age >= w.life) w.age = 0;
    const u = w.age / w.life;
    const wx = bm.x + Math.sin(t * 2.2 + w.bi * 2 + u * 4) * 14 + w.vx * u;
    const wy = bm.y + HUD - bm.r * 0.4 - u * 64;
    const rad = w.r * (0.7 + u * 1.3);
    const alpha = Math.sin(u * Math.PI) * (0.14 + bm.flash * 0.18);
    if (alpha > 0.01) {
      const wg = ctx.createRadialGradient(wx, wy, 1, wx, wy, rad);
      wg.addColorStop(0, w.bi === 1 ? `rgba(255,63,216,${alpha})` : `rgba(204,255,0,${alpha})`);
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wg; ctx.beginPath(); ctx.arc(wx, wy, rad, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (const e of V6.embers) {
    e.age += dt; if (e.age >= e.life) e.age = 0;
    const u = e.age / e.life;
    const ex = SAUCER.x + Math.cos(e.a + t * 0.9) * e.rad;
    const ey = SAUCER.y + HUD - u * 48;
    ctx.globalAlpha = Math.sin(u * Math.PI) * 0.55;
    ctx.fillStyle = e.col; ctx.beginPath(); ctx.arc(ex, ey, 1.8 * (1 - u * 0.4), 0, Math.PI * 2); ctx.fill();
  }
  T.slings.forEach((s, si) => {
    const cx = si === 0 ? 122 : 438, cy = 864 + HUD;
    if (s.flash > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      glowAt(si === 0 ? LIME : PINK, cx, cy, 52 + s.flash * 26, s.flash * 0.72);
      ctx.restore();
    }
    ctx.save(); ctx.translate(cx, cy); ctx.globalAlpha = 0.55 + s.flash * 0.45;
    ctx.strokeStyle = si === 0 ? LIME : PINK; ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (si === 0) { ctx.moveTo(-10, -18); ctx.lineTo(4, -2); ctx.lineTo(-4, 2); ctx.lineTo(12, 18); }
    else { ctx.moveTo(10, -18); ctx.lineTo(-4, -2); ctx.lineTo(4, 2); ctx.lineTo(-12, 18); }
    ctx.stroke(); ctx.restore();
  });
  for (let i = V6.bursts.length - 1; i >= 0; i--) {
    const b = V6.bursts[i]; b.t += dt;
    if (b.t >= b.dur) { V6.bursts.splice(i, 1); continue; }
    const u = b.t / b.dur, a = 1 - u;
    ctx.save(); ctx.translate(b.x, b.y + HUD); ctx.rotate(b.rot);
    ctx.strokeStyle = b.color; ctx.globalAlpha = a * 0.85; ctx.lineWidth = 3 * (1 - u * 0.5);
    ctx.beginPath(); ctx.arc(0, 0, 22 + u * 34, 0, Math.PI * 2); ctx.stroke();
    if (b.word) {
      ctx.font = `${Math.round(16 + u * 5)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = '#05040a'; ctx.strokeText(b.word, 0, -24 - u * 18);
      ctx.fillStyle = b.color; ctx.fillText(b.word, 0, -24 - u * 18);
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawV6CabinetLighting() {
  const t = G.time;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sway = Math.sin(t * 0.8) * 18;
  const g1 = ctx.createLinearGradient(150, HUD, 190 + sway, HUD + 560);
  g1.addColorStop(0, 'rgba(204,255,0,0.11)'); g1.addColorStop(0.55, 'rgba(204,255,0,0.035)'); g1.addColorStop(1, 'rgba(204,255,0,0)');
  ctx.fillStyle = g1;
  ctx.beginPath(); ctx.moveTo(95, HUD); ctx.lineTo(205, HUD); ctx.lineTo(310 + sway, HUD + 560); ctx.lineTo(50 + sway, HUD + 560); ctx.closePath(); ctx.fill();
  const g2 = ctx.createLinearGradient(430, HUD, 390 - sway, HUD + 560);
  g2.addColorStop(0, 'rgba(255,63,216,0.10)'); g2.addColorStop(0.55, 'rgba(255,63,216,0.03)'); g2.addColorStop(1, 'rgba(255,63,216,0)');
  ctx.fillStyle = g2;
  ctx.beginPath(); ctx.moveTo(375, HUD); ctx.lineTo(485, HUD); ctx.lineTo(530 - sway, HUD + 560); ctx.lineTo(270 - sway, HUD + 560); ctx.closePath(); ctx.fill();
  const railCol = OD.active ? PINK : (G.combo.count >= 3 ? CYAN : LIME);
  const pulse = 0.22 + 0.1 * Math.sin(t * 3.5);
  const rl = ctx.createLinearGradient(0, HUD, 22, HUD); rl.addColorStop(0, hexA(railCol, pulse)); rl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rl; ctx.fillRect(0, HUD, 22, TH);
  const rr = ctx.createLinearGradient(LW, HUD, LW - 22, HUD); rr.addColorStop(0, hexA(OD.active ? LIME : PINK, pulse)); rr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rr; ctx.fillRect(LW - 22, HUD, 22, TH);
  ctx.restore();
}

const _drawTableV5 = drawTable;
drawTable = function (dt) {
  _drawTableV5(dt);
  drawV6Centerpiece(G.time);
  drawV6Atmosphere(dt || 1 / 60);
  drawV6CabinetLighting();
  kpDrawFeatures();
};

const _drawHUDV5 = drawHUD;
drawHUD = function () {
  _drawHUDV5();
  const t = G.time;
  const isOD = OD.active, isRaid = RAID && RAID.on, isCombo = G.combo && G.combo.t > 0 && G.combo.count >= 2;
  if (!isOD && !isRaid && !isCombo) return;
  const col = isOD ? (Math.sin(t * 14) > 0 ? PINK : LIME) : isRaid ? GOLD : CYAN;
  const pulse = 0.6 + 0.4 * Math.sin(t * (isOD ? 16 : 9));
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = isOD ? 4.5 : 3.5;
  if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 0; }
  ctx.strokeRect(11, 11, 142, 142);
  ctx.shadowBlur = 0;
  ctx.fillStyle = col; ctx.globalAlpha = 0.75 + 0.25 * pulse;
  const len = 18;
  [[10, 10, 1, 1], [154, 10, -1, 1], [10, 154, 1, -1], [154, 154, -1, -1]].forEach(([x, y, dx, dy]) => {
    ctx.fillRect(x, y, dx * len, dy * 3); ctx.fillRect(x, y, dx * 3, dy * len);
  });
  ctx.restore();
};

if (window.KP) { window.KP.v6 = { V6, TA, spawnAcidRainBurst }; }

// boot (after all feature blocks are initialised)

// ==================================================================== V3 UPGRADES
// 1 playable Junkie crew + perks · 2 spring plunger + skill / super skill shot · 3 left-outlane kickback + $JROK spinner
// 4 Block Raid hurry-up · 5 X score card PNG · 6 animated DMD + ball-save warning · 7 How To Play + Daily Challenge + Crew Badges
// New geometry is sensor-only or a kicker that always pushes the ball UP and out, so nothing new can trap a ball.

// ---- 1. playable crew
const CREW_KEY = 'krocco_pinball_crew_v3';
const PERKS = [
  { short: '+25% FIREFLIES & LILY POPS', long: 'Bigger firefly payouts from flies and lily pops (+25%)' },
  { short: '+45% COMBO WINDOW', long: 'Combo timer lasts 45% longer' },
  { short: 'KICKBACK LIT + 2s BALL SAVE', long: 'Every ball starts with Kickback lit and a 2s longer ball save' },
  { short: 'WARP 20% SOONER', long: 'Reaches the Krocco Warp bonus 20% sooner' },
  { short: '+35% HURRY-UP & SPINNER', long: 'Bigger Swamp Raid hurry-up and Firefly Spinner payouts (+35%)' },
];
const CREW = { sel: 0 };
try { const v = parseInt(localStorage.getItem(CREW_KEY) || '0', 10); if (v >= 0 && v < 5) CREW.sel = v; } catch (e) {}
function crewSelect(i, quiet) {
  i = ((i % 5) + 5) % 5; CREW.sel = i;
  try { localStorage.setItem(CREW_KEY, String(i)); } catch (e) {}
  if (!quiet) Audio.S.tick();
  G.modeT = 0; // browsing the crew keeps the title screen up
}
function perkIs(i) { return CREW.sel === i; }
function comboWindow() { return perkIs(1) ? 3 * 1.45 : 3; }
function acidScale() { return perkIs(3) ? 0.8 : 1; }
function leanBoost() { return perkIs(4) ? 1.35 : 1; }
function crewTint() { return CHARS[CREW.sel].color; }

// run stats for the score card + daily goals (reset every game)
const RUN = { maxCombo: 0, acid: 0, modes: 0, jrok: 0, raids: 0, raidsHit: 0, kickbacks: 0, spins: 0, skill: 0, superSkill: 0, score: 0, crew: 0, name: '', handle: '' };
function runReset() { Object.assign(RUN, { maxCombo: 0, acid: 0, modes: 0, jrok: 0, raids: 0, raidsHit: 0, kickbacks: 0, spins: 0, skill: 0, superSkill: 0, score: 0, crew: CREW.sel, name: '', handle: '' }); }

// ---- 2. spring plunger state
const PLUNGE = { downT: 0, tap: false, dragId: null, dragY0: 0, dragP: 0, dragged: false, spring: 0, release: 0 };
const SWEET = [0.56, 0.72];
function plungerRelease(p, tap) {
  if (tap && p < 0.2) p = 0.62; // quick tap = medium launch, so casual players never dribble the ball
  PLUNGE.release = 1;
  return launch(p, true);
}

// ---- 3. kickback + spinner
const KICK = { lit: true, flash: 0, cool: 0, saves: 0 };
const SPIN = { ang: 0, vel: 0, flash: 0, total: 0, x: 48, y: 420 };
function kickbackFire(b) {
  KICK.lit = false; KICK.flash = 1; KICK.cool = 0.6; KICK.saves++; RUN.kickbacks++;
  b.vy = -Math.max(1500, Math.abs(b.vy) * 0.6 + 1200); b.vx = 60 + Math.abs(b.vx) * 0.2;
  b.hist.length = 0; b.longHist.length = 0; b.stuckT = 0;
  G.stats.kickbackSaves = (G.stats.kickbackSaves || 0) + 1;
  callout('KICKBACK SAVED', 'BACK IN THE SWAMP', LIME, 1.4); Audio.S.kickback(); shake(7); burst(b.x, b.y, LIME, 22, 320);
  lightPool(40, 960, LIME, 90, 0.9, 0.6); dmdShow('KICKBACK', 'SAVED', LIME, 1.4);
  dailyCheck();
}
function spinnerPass(b) {
  const sp = Math.hypot(b.vx, b.vy);
  const n = clamp(Math.round(sp / 230), 2, 12);
  SPIN.vel = Math.min(60, 14 + sp / 45) * (b.vy < 0 ? 1 : -1); SPIN.flash = 1;
  const per = Math.round(3000 * leanBoost() * odBoost());
  let pts = 0;
  for (let k = 0; k < n; k++) { pts += addScore(per); SPINQ.push(0.035 * k); }
  SPIN.total += n; RUN.spins += n; odCharge(4); G.stats.spins = (G.stats.spins || 0) + n;
  const jr = Math.max(1, Math.round(n / 3 * leanBoost()));
  addJrok(jr, SPIN.x + 40, SPIN.y);
  pop(SPIN.x + 70, SPIN.y - 30, 'SPINNER x' + n + ' +' + fmt(Math.round(pts * mult() / 10) * 10), DIAMOND);
  burst(SPIN.x, SPIN.y, DIAMOND, 6 + n, 180);
  dailyCheck();
}
const SPINQ = []; // pending click sounds, one per spin, spaced in time
function spinnerUpdate(dt) {
  SPIN.ang += SPIN.vel * dt; SPIN.vel *= Math.pow(0.25, dt); if (Math.abs(SPIN.vel) < 0.05) SPIN.vel = 0;
  SPIN.flash = Math.max(0, SPIN.flash - dt * 3);
  for (let i = SPINQ.length - 1; i >= 0; i--) { SPINQ[i] -= dt; if (SPINQ[i] <= 0) { Audio.S.spin(SPIN.total + i); SPINQ.splice(i, 1); } }
  if (SPINQ.length > 24) SPINQ.length = 24;
}

// ---- 4. Block Raid hurry-up
const RAID = { on: false, shot: '', t: 0, dur: 15, value: 0, start: 1000000, floor: 150000, shots: 0, cool: 0, sirenT: 0, flash: 0, last: null };
function raidCanStart() {
  return G.mode === 'play' && !G.acid && !G.md && !G.wizard && !G.multiball && !RAID.on && RAID.cool <= 0 && G.serveQueue === 0 &&
    !G.balls.some(b => b.state === 'held' || b.state === 'acidhold') && !shooterBall();
}
function raidStart(shot) {
  if (RAID.on) return false;
  RAID.on = true; RAID.t = RAID.dur; RAID.shot = SHOTS.includes(shot) ? shot : SHOTS[Math.floor(Math.random() * SHOTS.length)];
  RAID.value = RAID.start; RAID.sirenT = 0; RAID.flash = 1; RAID.shots = 0;
  RUN.raids++; G.stats.raids = (G.stats.raids || 0) + 1;
  callout('HERON HUNT HURRY-UP', 'SHOOT ' + SHOT_NAME[RAID.shot] + ' · ' + fmt(RAID.value), DANGER, 2.0);
  Audio.S.siren(); dmdShow('HERON HUNT', SHOT_NAME[RAID.shot], DANGER, 1.6);
  dailyCheck();
  return true;
}
function raidValue() { return Math.round(lerp(RAID.start, RAID.floor, clamp(1 - RAID.t / RAID.dur, 0, 1)) * leanBoost() * (OD.active ? 2 : 1) * odBoost() / 10) * 10; }
function raidEnd(cashed, v) {
  RAID.on = false; RAID.cool = 28; RAID.shots = 0;
  RAID.last = { cashed, v: v || 0 };
}
function raidShot(shot) {
  if (!RAID.on || shot !== RAID.shot) return;
  const v = raidValue();
  G.score += v; RUN.raidsHit++; G.stats.raidsHit = (G.stats.raidsHit || 0) + 1;
  const [x, y] = SHOT_POS[shot];
  pop(x, y - 60, 'RAID +' + fmt(v), GOLD);
  callout('HERON HUNT CASHED', '+' + fmt(v), GOLD, 2.2); Audio.S.raidcash(); flash(GOLD, 0.45); shake(12); hitStop(24);
  burst(x, y, GOLD, 30, 360); dmdShow('HERON HUNT CASHED', fmt(v), GOLD, 2.0);
  raidEnd(true, v);
  dailyCheck();
}
function raidUpdate(dt) {
  if (RAID.cool > 0) RAID.cool -= dt;
  if (RAID.flash > 0) RAID.flash = Math.max(0, RAID.flash - dt * 2);
  if (!RAID.on) return;
  if (G.md || G.wizard || G.multiball) { raidEnd(false); return; } // a mode started: the raid quietly steps aside
  RAID.t -= dt;
  RAID.value = raidValue();
  RAID.sirenT -= dt; if (RAID.sirenT <= 0) { Audio.S.siren(); RAID.sirenT = RAID.t < 5 ? 0.8 : 1.6; }
  if (RAID.t <= 0) { raidEnd(false); callout('HUNT OVER', 'THE SWAMP WENT QUIET', '#8a9678', 1.2); Audio.S.raidfail(); }
}

// ---- 6. DMD
const DMD = { ev: null, q: [] };
function dmdShow(title, sub, color, dur, kind) {
  const e = { title: String(title || ''), sub: String(sub || ''), color: color || LIME, t: 0, dur: dur || 1.6, kind: kind || '' };
  if (DMD.ev && DMD.ev.t < DMD.ev.dur * 0.5 && DMD.q.length < 3) DMD.q.push(e); else DMD.ev = e;
}
function dmdUpdate(dt) {
  if (DMD.ev) { DMD.ev.t += dt; if (DMD.ev.t >= DMD.ev.dur) DMD.ev = DMD.q.shift() || null; }
  else if (DMD.q.length) DMD.ev = DMD.q.shift();
}
// watch callouts so every big event gets its dot-matrix moment without touching each call site
let dmdSeen = null;
function dmdWatch() {
  const c = FX.callouts.length ? FX.callouts[FX.callouts.length - 1] : null;
  if (!c || c === dmdSeen) return;
  dmdSeen = c;
  const t = c.title || '';
  if (/^SUPER JACKPOT$/.test(t)) dmdShow('SUPER JACKPOT', c.sub, GOLD, 2.0);
  else if (/JACKPOT|CROWN SHOT/.test(c.sub || '') || /JACKPOT/.test(t)) dmdShow(t, c.sub, LIME, 1.6);
  else if (/LILY LAGOON MULTIBALL/.test(t)) dmdShow('MULTIBALL', 'LILY LAGOON MULTIBALL', LIME, 2.0);
  else if (/^SKILL SHOT$/.test(t)) dmdShow('SKILL SHOT', c.sub, CYAN, 1.6);
  else if (/^SUPER SKILL SHOT$/.test(t)) dmdShow('SUPER SKILL', c.sub, GOLD, 2.0);
  else if (/^TILT!$/.test(t)) dmdShow('TILT', 'FLIPPERS DEAD', DANGER, 2.2);
  else if (/^WARNING \d/.test(t)) dmdShow('TILT ' + t.replace('WARNING ', ''), 'EASY ON THE TABLE', GOLD, 1.2);
  else if (/KROCCOVERSE/.test(t)) dmdShow('KROCCO WARP', 'WARPED INTO THE KROCCOVERSE', PINK, 2.2);
  else if (/^BALL SAVED$/.test(t)) dmdShow('BALL SAVED', '', LIME, 1.2);
  else if (/^MODE COMPLETE$/.test(t)) dmdShow('MODE COMPLETE', c.sub, c.color, 1.8);
}
let dmdLayer = null, dmdCtx = null;
function dmdDots(text, sub, color, ox, t) {
  if (!dmdLayer) { dmdLayer = document.createElement('canvas'); dmdLayer.width = 106; dmdLayer.height = 35; dmdCtx = dmdLayer.getContext('2d', { willReadFrequently: true }); }
  const d = dmdCtx; d.clearRect(0, 0, 106, 35);
  d.fillStyle = '#fff'; d.textAlign = 'center'; d.textBaseline = 'middle';
  let fs = sub ? 13 : 17; d.font = 'bold ' + fs + 'px ' + FONT;
  while (d.measureText(text).width > 102 && fs > 6) { fs--; d.font = 'bold ' + fs + 'px ' + FONT; }
  d.fillText(text, 53, sub ? 11 : 18);
  if (sub) { let s2 = 9; d.font = 'bold ' + s2 + 'px ' + BODY; while (d.measureText(sub).width > 102 && s2 > 5) { s2--; d.font = 'bold ' + s2 + 'px ' + BODY; } d.fillText(sub, 53, 26); }
  let data; try { data = d.getImageData(0, 0, 106, 35).data; } catch (e) { return; }
  const px = 4, X = ox, Y = 12;
  ctx.save();
  for (let y = 0; y < 35; y++) for (let x = 0; x < 106; x++) { ctx.globalAlpha = 1; ctx.fillStyle = '#1a0d06'; ctx.fillRect(X + x * px + 0.6, Y + y * px + 0.6, px - 1.2, px - 1.2); }
  for (let y = 0; y < 35; y++) for (let x = 0; x < 106; x++) {
    const a = data[(y * 106 + x) * 4 + 3]; if (a < 90) continue;
    const flick = 0.85 + 0.15 * Math.sin(t * 20 + x * 0.7 + y);
    ctx.globalAlpha = (a / 255) * flick; ctx.fillStyle = color;
    ctx.fillRect(X + x * px + 0.5, Y + y * px + 0.5, px - 1, px - 1);
  }
  ctx.restore();
}
function drawDMD() { return; // KROCCO REDESIGN: events show on the wooden score sign instead
  if (!(G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused')) return;
  const X = 164, Wd = LW - X - 12;
  let title = '', sub = '', col = LIME;
  if (DMD.ev) { title = DMD.ev.title; sub = DMD.ev.sub; col = DMD.ev.color; }
  else if (RAID.on && !G.acid) { title = 'HERON HUNT ' + Math.ceil(RAID.t); sub = SHOT_NAME[RAID.shot] + ' ' + fmt(RAID.value); col = (Math.sin(G.time * 10) > 0) ? DANGER : GOLD; }
  else if (G.acid) { title = 'KROCCO WARP ' + Math.ceil(G.acid.t); sub = 'HOLD ON'; col = acidHue(0, 65); }
  else if (NUDGE.tilt) { title = 'TILT'; sub = ''; col = DANGER; }
  if (!title) return;
  ctx.save(); ctx.beginPath(); ctx.rect(X + 2, 14, Wd - 4, 136); ctx.clip();
  ctx.fillStyle = 'rgba(8,4,2,0.94)'; ctx.fillRect(X + 2, 14, Wd - 4, 136);
  if (!headless) dmdDots(title, sub, col, X + (Wd - 106 * 4) / 2, G.time);
  else { ctx.fillStyle = col; ctx.font = '20px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(title, X + Wd / 2, 80); }
  ctx.restore();
}

// ---- 6b. ball save warning
const SAVEW = { lastSec: -1 };
function ballSaveWarnUpdate() {
  if (G.mode !== 'play' || G.acid) { SAVEW.lastSec = -1; return; }
  if (G.ballSave > 0 && G.ballSave <= 3) {
    const s = Math.ceil(G.ballSave);
    if (s !== SAVEW.lastSec) { SAVEW.lastSec = s; Audio.S.savetick(3 - s); }
  } else SAVEW.lastSec = -1;
}
function drawBallSaveLamp() {
  if (!(G.mode === 'play' || G.mode === 'paused') || G.acid || G.ballSave <= 0) return;
  const warn = G.ballSave <= 3, t = G.time;
  const blink = warn ? (Math.sin(t * (G.ballSave < 1.5 ? 30 : 20)) > 0 ? 1 : 0.15) : 0.95;
  const x = 280, y = 936 + HUD;
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.fillStyle = 'rgba(5,6,5,0.85)'; ctx.fillRect(x - 62, y - 16, 124, 30);
  ctx.strokeStyle = warn ? DANGER : LIME; ctx.lineWidth = 2; ctx.strokeRect(x - 62, y - 16, 124, 30);
  if (!headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(warn ? DANGER : LIME, x, y, warn ? 60 : 44, 0.55 * blink); ctx.globalCompositeOperation = 'source-over'; }
  ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = warn ? '#fff' : LIME;
  ctx.fillText(warn ? 'BALL SAVE ' + Math.ceil(G.ballSave) : 'BALL SAVE', x, y);
  ctx.restore();
}

// ---- 7. How To Play + Daily Challenge + Crew Badges
const RULES = { open: false, from: '' };
function openRules(from) { RULES.open = true; RULES.from = from || G.mode; G.modeT = 0; Audio.S.tick(); keys.left = keys.right = keys.plunge = false; }
function closeRules() { RULES.open = false; G.modeT = 0; Audio.S.tick(); }
const RULE_LINES = [
  ['FLIPPERS', 'Left / Z left flipper, Right / "/" right flipper. On touch, tap the left or right half.'],
  ['PLUNGER', 'Hold SPACE / Down (or drag down on the right) to pull the spring, then release. A quick tap gives a medium launch. Roll through the lit K-R-O-C lane for a SKILL SHOT; hit THE WARP HOLE right after a plunge for a SUPER SKILL SHOT.'],
  ['NUDGE / TILT', 'Up / N / comma / period, or tap the upper sides. 2 warnings, then TILT kills the flippers.'],
  ['LOCKS & MULTIBALL', 'Knock down K-R-O-C to light the lock. Lock at THE WARP HOLE or a ramp; 2 locks = LILY LAGOON MULTIBALL. Ramps and orbits score jackpots.'],
  ['MODES', 'KROC KROC x3 lights a Krocco mode at THE WARP HOLE. Finish all 5 for CROWN OF THE LAGOON.'],
  ['KICKBACK', 'Lit on ball 1 and re-lit by completing K-R-O-C. Saves a ball from the left outlane once.'],
  ['SPINNER', 'The FIREFLY SPINNER sits in the left orbit. Faster shots spin it more for rapid points.'],
  ['HURRY-UP', 'HERON HUNT: a flashing shot holds a decaying jackpot for 15 seconds. Hit it before time runs out.'],
  ['KROCCO WARP', 'Reach the score threshold to get WARPED to the 30-second trippy Krocco bonus world. Draining there never costs a ball.'],
  ['HOMIES', 'Pick your Krocco on the title screen (Left / Right). Each one has a perk.'],
  ['UPPER FLIPPER', 'The upper-right mini-flipper follows the right flipper. Smack the ball into the CROSS target on the upper left.'],
  ['FULL MOON', 'Shots, combos, spinners, bumpers and cross-shots charge FULL MOON. At 100%, press Shift or E, or tap the meter, for 10s of 2x scoring plus your Krocco boost.'],
];
const RULES_CLOSE = { x: 200, y: HUD + 800, w: 200, h: 52 };
const TITLE_RULES_BTN = { x: 312, y: HUD + 546, w: 200, h: 50 };
const PAUSE_RULES_BTN = { x: 180, y: HUD + 580, w: 240, h: 54 };
const TITLE_HS_BTN = { x: 88, y: HUD + 546, w: 210, h: 50 };
function drawRules() {
  if (!RULES.open) return;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.92)'; ctx.fillRect(0, 0, LW, LH);
  panel(HUD - 120, 1000);
  ctx.textAlign = 'center'; graffiti(ctx, 'HOW TO PLAY', LW / 2, HUD - 60, 40, -0.03, LIME, 1, 3, seeded(4), 480);
  let y = HUD - 8;
  for (const [h, txt] of RULE_LINES) {
    ctx.textAlign = 'left'; ctx.font = '16px ' + FONT; ctx.fillStyle = GOLD; ctx.fillText(h, 56, y);
    ctx.font = '13px ' + BODY; ctx.fillStyle = PAPER;
    const words = txt.split(' '); let line = '';
    for (const w of words) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > 488) { ctx.fillText(line, 56, y + 20); y += 18; line = w; } else line = test; }
    if (line) ctx.fillText(line, 56, y + 20);
    y += 50;
  }
  drawMenuBtn(RULES_CLOSE, 'CLOSE', false);
  ctx.restore();
}

// daily challenge
const DAILY_KEY = 'krocco_pinball_daily_v3', BADGE_KEY = 'krocco_pinball_badges_v3';
const GOALS = [
  { id: 'acid2', text: 'REACH 2 KROCCO WARPS', goal: 2, get: () => RUN.acid },
  { id: 'combo4', text: 'HIT A 4X COMBO', goal: 4, get: () => RUN.maxCombo },
  { id: 'jrok150', text: 'COLLECT 150 FIREFLIES', goal: 150, get: () => Math.floor(RUN.jrok) },
  { id: 'raid', text: 'CASH A HERON HUNT', goal: 1, get: () => RUN.raidsHit },
  { id: 'score15', text: 'SCORE 1,500,000+', goal: 1500000, get: () => RUN.score },
  { id: 'skill', text: 'LAND A SKILL SHOT', goal: 1, get: () => RUN.skill + RUN.superSkill },
  { id: 'kick', text: 'GET A KICKBACK SAVE', goal: 1, get: () => RUN.kickbacks },
  { id: 'modes2', text: 'COMPLETE 2 MODES', goal: 2, get: () => RUN.modes },
  { id: 'spin40', text: 'SPIN THE FIREFLY SPINNER 40X', goal: 40, get: () => RUN.spins },
];
function utcDay(d) { d = d || new Date(); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
function daySeed(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function dailyGoals(day) {
  day = day || utcDay();
  let s = daySeed('krocco-' + day) || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const idx = GOALS.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, 3).map(i => GOALS[i]);
}
const DAILY = { day: '', best: {}, done: {} };
function dailyLoad() {
  const day = utcDay();
  if (DAILY.day === day) return;
  DAILY.day = day; DAILY.best = {}; DAILY.done = {};
  try { const o = JSON.parse(localStorage.getItem(DAILY_KEY) || 'null'); if (o && o.day === day) { DAILY.best = o.best && typeof o.best === 'object' ? o.best : {}; DAILY.done = o.done && typeof o.done === 'object' ? o.done : {}; } } catch (e) {}
}
function dailySave() { try { localStorage.setItem(DAILY_KEY, JSON.stringify({ day: DAILY.day, best: DAILY.best, done: DAILY.done })); } catch (e) {} }
function badges() { try { const a = JSON.parse(localStorage.getItem(BADGE_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string' && GOALS.some(g => g.id === x)) : []; } catch (e) { return []; } }
function awardBadge(id) { const b = badges(); if (b.includes(id)) return false; b.push(id); try { localStorage.setItem(BADGE_KEY, JSON.stringify(b)); } catch (e) {} return true; }
const BANNER = { text: '', sub: '', t: 0 };
function dailyCheck() {
  if (G.mode !== 'play' && G.mode !== 'bonus') return;
  dailyLoad();
  RUN.score = Math.max(RUN.score, Math.floor(G.score));
  RUN.jrok = Math.max(RUN.jrok, G.jrok);
  RUN.acid = Math.max(RUN.acid, G.acidVisits || 0);
  RUN.modes = Math.max(RUN.modes, G.stats.modesDone || 0);
  let changed = false;
  for (const g of dailyGoals(DAILY.day)) {
    const v = Math.max(0, g.get() || 0);
    if (v > (DAILY.best[g.id] || 0)) { DAILY.best[g.id] = v; changed = true; }
    if (!DAILY.done[g.id] && v >= g.goal) {
      DAILY.done[g.id] = true; changed = true;
      const fresh = awardBadge(g.id);
      BANNER.text = 'DAILY GOAL COMPLETE'; BANNER.sub = g.text + (fresh ? ' · SWAMP BADGE UNLOCKED' : ''); BANNER.t = 3.2;
      Audio.S.badge();
    }
  }
  if (changed) dailySave();
}
function dailyProgress(g) { dailyLoad(); const live = (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') ? (g.get() || 0) : 0; return Math.min(g.goal, Math.max(DAILY.best[g.id] || 0, live)); }
function drawDailyPanel(y, compact) {
  dailyLoad();
  const goals = dailyGoals(DAILY.day);
  ctx.save(); ctx.textAlign = 'center';
  ctx.font = '14px ' + FONT; ctx.fillStyle = GOLD; ctx.fillText('DAILY CHALLENGE · ' + DAILY.day, LW / 2, y);
  const step = compact === 'tiny' ? 15 : compact ? 20 : 24;
  goals.forEach((g, i) => {
    const yy = y + 22 + i * step, p = dailyProgress(g), done = !!DAILY.done[g.id] || p >= g.goal;
    ctx.font = uiFont(13, 700); ctx.textAlign = 'left'; ctx.fillStyle = done ? LIME : PAPER;
    ctx.fillText((done ? '[x] ' : '[ ] ') + g.text, 70, yy);
    ctx.textAlign = 'right'; ctx.fillStyle = done ? LIME : '#8a9678';
    ctx.fillText(done ? 'DONE' : fmt(p) + ' / ' + fmt(g.goal), LW - 70, yy);
  });
  const nb = badges().length;
  ctx.textAlign = 'center'; ctx.font = '12px ' + FONT; ctx.fillStyle = nb ? LIME : '#8a9678';
  ctx.fillText('SWAMP BADGES ' + nb + '/' + GOALS.length, LW / 2, y + 22 + 3 * step + 2);
  ctx.restore();
}
function drawBanner(dt) {
  if (BANNER.t <= 0) return;
  BANNER.t -= dt;
  const a = clamp(Math.min(BANNER.t / 0.4, (3.2 - BANNER.t) / 0.25), 0, 1);
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(5,6,5,0.9)'; ctx.fillRect(60, HUD + 40, LW - 120, 52);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(60, HUD + 40, LW - 120, 52);
  ctx.textAlign = 'center'; ctx.font = '16px ' + FONT; ctx.fillStyle = GOLD; ctx.fillText(BANNER.text, LW / 2, HUD + 62);
  ctx.font = '12px ' + BODY; ctx.fillStyle = PAPER; fitFont(ctx, BANNER.sub, 12, LW - 140, BODY); ctx.fillText(BANNER.sub, LW / 2, HUD + 82);
  ctx.restore();
}

// ---- title crew selector
const CREW_Y = HUD + 318;
function crewSlot(i) { return { x: 40 + i * 104, y: CREW_Y, w: 96, h: 118 }; }
function drawCrewSelector() {
  ctx.save(); ctx.textAlign = 'center';
  ctx.font = '14px ' + FONT; ctx.fillStyle = PAPER; ctx.fillText(isTouch ? 'PICK YOUR KROCCO' : 'PICK YOUR KROCCO  ·  LEFT / RIGHT', LW / 2, CREW_Y - 10);
  for (let i = 0; i < 5; i++) {
    const r = crewSlot(i), on = i === CREW.sel, img = IMG['face' + i] || IMG['p' + i];
    ctx.fillStyle = on ? 'rgba(204,255,0,0.16)' : 'rgba(255,255,255,0.04)'; ctx.fillRect(r.x, r.y, r.w, r.h);
    if (img) { ctx.save(); ctx.beginPath(); ctx.rect(r.x + 8, r.y + 6, r.w - 16, 74); ctx.clip(); ctx.globalAlpha = on ? 1 : 0.6; ctx.drawImage(img, r.x + 8, r.y + 6, r.w - 16, 74); ctx.restore(); }
    ctx.strokeStyle = on ? CHARS[i].color : '#30382b'; ctx.lineWidth = on ? 3.5 : 1.5;
    if (on && !headless) { ctx.shadowColor = CHARS[i].color; ctx.shadowBlur = 0; }
    ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
    ctx.font = '12px ' + FONT; ctx.fillStyle = on ? CHARS[i].color : '#8a9678'; fitFont(ctx, CHARS[i].nick, 12, r.w - 6); ctx.fillText(CHARS[i].nick, r.x + r.w / 2, r.y + 98);
  }
  const c = CHARS[CREW.sel];
  const label = c.nick + ' PERK: ' + PERKS[CREW.sel].short;
  ctx.font = uiFont(14, 900); ctx.fillStyle = c.color; fitFont(ctx, label, 14, 530, UI_FONT); ctx.font = '800 ' + ctx.font; ctx.fillText(label, LW / 2, CREW_Y + 140);
  ctx.restore();
}
function drawSmallBtn(r, label, primary) {
  ctx.save();
  ctx.fillStyle = primary ? 'rgba(204,255,0,0.14)' : '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 3; if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
  ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = LIME; fitFont(ctx, label, 22, r.w - 18); ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}
function drawTitleV3() {
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(0, HUD + 300, LW, TH - 300);
  drawCrewSelector();
  drawPlayBtn();
  drawSmallBtn(TITLE_HS_BTN, 'HIGH SCORES', true);
  drawSmallBtn(TITLE_RULES_BTN, 'HOW TO PLAY', false);
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.85)'; ctx.fillRect(30, HUD + 610, LW - 60, 146); ctx.strokeStyle = '#30382b'; ctx.lineWidth = 2; ctx.strokeRect(30, HUD + 610, LW - 60, 146);
  drawDailyPanel(HUD + 632, false);
  ctx.restore();
  for (let k = 0; k < 5; k++) { const img = IMG['cut' + k]; if (!img) continue; ctx.save(); ctx.globalAlpha = k === CREW.sel ? 0.95 : 0.45; ctx.drawImage(img, 10 + k * 116, HUD + 778 + (k % 2) * 12, 146, 146); ctx.restore(); }
  if (CHAL.on) drawPill('CHALLENGE FROM ' + challengeBy() + ' · BEAT ' + fmt(CHAL.score), LW / 2, HUD + 436, PINK, 520);
  ctx.restore();
}

// ---- 5. score card
const CARD_BTN = { x: 312, y: HUD + 976, w: 220, h: 42 };
const SHARE_BTN_L = { x: 68, y: HUD + 976, w: 220, h: 42 };
const CARD = { canvas: null, url: '', status: '', preview: false };
function cardVisible() { return shareVisible(); }
function cardWho() {
  const h = storedHandle();
  const nm = (INIT.name && Math.floor(G.lastScore || 0) === INIT.score ? cleanName(INIT.name, 10) : '') || '';
  return { name: nm, handle: h };
}
function renderScoreCard() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675;
  const x = c.getContext('2d');
  const crew = RUN.crew >= 0 && RUN.crew < 5 ? RUN.crew : CREW.sel;
  const col = CHARS[crew].color;
  const bg = x.createLinearGradient(0, 0, 1200, 675); bg.addColorStop(0, '#141a0c'); bg.addColorStop(0.6, '#0a0d07'); bg.addColorStop(1, '#050605');
  x.fillStyle = bg; x.fillRect(0, 0, 1200, 675);
  x.save(); x.globalAlpha = 0.08; x.fillStyle = LIME; for (let i = -675; i < 1200; i += 48) { x.beginPath(); x.moveTo(i, 675); x.lineTo(i + 675, 0); x.lineTo(i + 689, 0); x.lineTo(i + 14, 675); x.fill(); } x.restore();
  const R = seeded(17); x.save(); for (let i = 0; i < 40; i++) { x.globalAlpha = 0.05 + R() * 0.08; x.fillStyle = i % 3 ? LIME : col; x.beginPath(); x.arc(R() * 1200, R() * 675, 4 + R() * 26, 0, 7); x.fill(); } x.restore();
  x.strokeStyle = LIME; x.lineWidth = 10; x.strokeRect(18, 18, 1164, 639);
  x.strokeStyle = col; x.lineWidth = 3; x.strokeRect(34, 34, 1132, 607);
  if (IMG.wordmark) { const w = 520, h = w * IMG.wordmark.height / IMG.wordmark.width; x.drawImage(IMG.wordmark, 60, 44, w, Math.min(h, 150)); }
  x.fillStyle = LIME; x.font = '64px ' + FONT; x.textAlign = 'left'; x.fillText('PINBALL', 600, 140);
  x.fillStyle = PAPER; x.font = '26px ' + BODY; x.fillText('MOON RISE. SWAMP CALM.', 604, 180);
  const art = IMG['cut' + crew] || IMG['p' + crew];
  x.save(); x.fillStyle = '#000'; x.fillRect(70, 220, 360, 360);
  if (art) x.drawImage(art, 70, 220, 360, 360);
  x.strokeStyle = col; x.lineWidth = 6; x.strokeRect(70, 220, 360, 360); x.restore();
  x.fillStyle = 'rgba(0,0,0,0.75)'; x.fillRect(70, 526, 360, 54);
  x.fillStyle = col; x.font = '34px ' + FONT; x.textAlign = 'center'; x.fillText(CHARS[crew].nick, 250, 564);
  const score = Math.floor(G.lastScore || RUN.score || 0);
  x.textAlign = 'left'; x.fillStyle = '#8a9678'; x.font = '28px ' + FONT; x.fillText('FINAL SCORE', 480, 260);
  x.fillStyle = LIME; let sz = 92; x.font = sz + 'px ' + FONT; const sTxt = fmt(score); while (x.measureText(sTxt).width > 660 && sz > 40) { sz -= 4; x.font = sz + 'px ' + FONT; } x.fillText(sTxt, 480, 350);
  const who = cardWho();
  x.font = '34px ' + FONT; x.fillStyle = '#fff';
  x.fillText((who.name ? who.name : 'KROCCO') + (who.handle ? '   @' + who.handle.toUpperCase() : ''), 480, 400);
  const stats = [
    ['MAX COMBO', RUN.maxCombo > 1 ? RUN.maxCombo + 'X' : '-'],
    ['KROCCO WARPS', String(RUN.acid)],
    ['MODES DONE', String(RUN.modes)],
    ['FLY', fmt(RUN.jrok)],
  ];
  stats.forEach(([l, v], i) => {
    const sx = 480 + (i % 2) * 340, sy = 460 + Math.floor(i / 2) * 80;
    x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(sx, sy - 30, 320, 68);
    x.strokeStyle = '#30382b'; x.lineWidth = 2; x.strokeRect(sx, sy - 30, 320, 68);
    x.fillStyle = '#8a9678'; x.font = '20px ' + FONT; x.textAlign = 'left'; x.fillText(l, sx + 14, sy - 4);
    x.fillStyle = GOLD; x.font = '32px ' + FONT; x.textAlign = 'right'; x.fillText(v, sx + 306, sy + 26);
  });
  x.textAlign = 'left'; x.fillStyle = PAPER; x.font = '22px ' + BODY; x.fillText('SWAMP BADGES ' + badges().length + '/' + GOALS.length, 480, 624);
  x.textAlign = 'right'; x.fillStyle = LIME; x.font = '24px ' + FONT; x.font = '22px ' + BODY; x.fillText('0gbe.github.io/krocco-pinball/', 1130, 624);
  return c;
}
function scoreCardDataURL() { const c = renderScoreCard(); CARD.canvas = c; CARD.url = c.toDataURL('image/png'); return CARD.url; }
function downloadBlob(blob) {
  const a = document.createElement('a'); const u = URL.createObjectURL(blob);
  a.href = u; a.download = 'krocco-pinball-score.png'; a.rel = 'noopener'; document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 4000);
}
async function saveScoreCard() {
  const c = renderScoreCard(); CARD.canvas = c; CARD.preview = true; CARD.status = '';
  Audio.S.tick();
  const blob = await new Promise(res => { try { c.toBlob(res, 'image/png'); } catch (e) { res(null); } });
  if (!blob) { CARD.status = 'PREVIEW'; return 'preview'; }
  try {
    const file = new File([blob], 'krocco-pinball-score.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] }) && isTouch) {
      try { await navigator.share({ files: [file], title: 'Krocco Pinball by Ogbe' }); CARD.status = 'SHARED'; return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') { CARD.status = 'PREVIEW'; return 'cancel'; } }
    }
  } catch (e) {}
  try { downloadBlob(blob); CARD.status = 'SAVED'; return 'download'; } catch (e) { CARD.status = 'PREVIEW'; return 'preview'; }
}
function drawCardButton() {
  if (!cardVisible()) return;
  const s = SHARE_BTN_L;
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(40, s.y - 4, LW - 80, s.h + 8);
  for (const [r, label] of [[s, 'SHARE ON X'], [CARD_BTN, 'SAVE SCORE CARD']]) {
    ctx.fillStyle = '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.font = '20px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = LIME; fitFont(ctx, label, 20, r.w - 12); ctx.fillText(label, r.x + r.w / 2, r.y + 27);
  }
  ctx.restore();
}
const CARD_CLOSE = { x: 200, y: HUD + 720, w: 200, h: 54 };
function drawCardPreview() {
  if (!CARD.preview || !CARD.canvas) return;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.92)'; ctx.fillRect(0, 0, LW, LH);
  const w = 560, h = w * 675 / 1200, y = HUD + 250;
  ctx.drawImage(CARD.canvas, 20, y, w, h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 3; ctx.strokeRect(20, y, w, h);
  ctx.textAlign = 'center'; ctx.font = '26px ' + FONT; ctx.fillStyle = LIME; ctx.fillText('YOUR X SCORE CARD', LW / 2, y - 30);
  ctx.font = '15px ' + BODY; ctx.fillStyle = PAPER;
  ctx.fillText(CARD.status === 'SAVED' ? 'Saved as krocco-pinball-score.png' : CARD.status === 'SHARED' ? 'Shared' : 'Long-press or right-click the card to save it', LW / 2, y + h + 40);
  drawMenuBtn(CARD_CLOSE, 'CLOSE', false);
  ctx.restore();
}

// ---- v3 table drawing: kickback, spinner, plunger spring + gauge, hurry-up shot
function drawV3Table() {
  if (G.acid) return;
  const t = G.time;
  ctx.save();
  const lit = KICK.lit, fl = KICK.flash;
  ctx.lineCap = 'round';
  ctx.strokeStyle = lit || fl > 0 ? LIME : '#2a3024'; ctx.lineWidth = 7 + fl * 6;
  if ((lit || fl > 0) && !headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
  ctx.beginPath(); ctx.moveTo(26, 985 + HUD - 10 * fl); ctx.lineTo(56, 985 + HUD - 10 * fl); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.translate(40, 930 + HUD); ctx.rotate(-Math.PI / 2);
  ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = lit ? LIME : '#4d5645'; ctx.globalAlpha = lit ? 0.75 + 0.25 * Math.sin(t * 6) : 0.8;
  ctx.fillText('KICKBACK', 0, 3);
  ctx.restore();
  insert(40, 890, LIME, lit, lit, 6, Math.PI / 2);
  ctx.save();
  const sx = SPIN.x, sy = SPIN.y + HUD;
  ctx.translate(sx, sy);
  ctx.strokeStyle = '#8a9678'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.stroke();
  const w = Math.abs(Math.cos(SPIN.ang));
  ctx.fillStyle = SPIN.flash > 0 ? '#fff' : DIAMOND; ctx.globalAlpha = 0.55 + 0.45 * w;
  ctx.beginPath(); ctx.ellipse(0, 0, 20, 3 + 9 * w, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, 7); ctx.fill();
  if (SPIN.flash > 0 && !headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(DIAMOND, 0, 0, 40, SPIN.flash * 0.7); }
  ctx.restore();
  ctx.save(); ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = DIAMOND; ctx.globalAlpha = 0.8; ctx.fillText('FLY', sx, sy + 24); ctx.restore();
  if (RAID.on) {
    const [x, y] = SHOT_POS[RAID.shot];
    const on = Math.sin(t * 12) > 0;
    ctx.save(); ctx.globalAlpha = on ? 1 : 0.35;
    if (!headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(DANGER, x, y + HUD, 54, 0.8); ctx.globalCompositeOperation = 'source-over'; }
    ctx.strokeStyle = DANGER; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y + HUD, 26 + 4 * Math.sin(t * 12), 0, 7); ctx.stroke();
    ctx.font = '12px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.fillText(fmt(RAID.value), x, y + HUD - 36);
    ctx.restore();
  }
  const pb = shooterBall();
  const pull = plunge.held ? plunge.p : 0;
  ctx.save();
  const top = 1057 + HUD + pull * 28, bot = 1100 + HUD;
  ctx.strokeStyle = '#b9c0b0'; ctx.lineWidth = 2.2; ctx.beginPath();
  const coils = 7;
  for (let k = 0; k <= coils * 2; k++) { const yy = top + 7 + (bot - top - 7) * k / (coils * 2); const xx = 560 + (k % 2 ? 9 : -9) * (k === 0 || k === coils * 2 ? 0 : 1); if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy); }
  ctx.stroke();
  if (pb && G.mode === 'play') {
    const gx = 526, gy0 = 800 + HUD, gh = 200;
    ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(gx - 4, gy0 - 4, 14, gh + 8);
    ctx.strokeStyle = '#30382b'; ctx.lineWidth = 1.5; ctx.strokeRect(gx - 4, gy0 - 4, 14, gh + 8);
    const sy1 = gy0 + gh * (1 - SWEET[1]), sy0 = gy0 + gh * (1 - SWEET[0]);
    ctx.fillStyle = 'rgba(255,197,49,0.55)'; ctx.fillRect(gx - 2, sy1, 10, sy0 - sy1);
    const inSweet = pull >= SWEET[0] && pull <= SWEET[1];
    ctx.fillStyle = inSweet ? GOLD : LIME; ctx.fillRect(gx, gy0 + gh * (1 - pull), 6, gh * pull);
    ctx.save(); ctx.translate(gx - 8, (sy0 + sy1) / 2); ctx.rotate(-Math.PI / 2); ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.fillText('SWEET SPOT', 0, 0); ctx.restore();
  }
  ctx.restore();
}

// ---- v3 per-tick hooks
function v3StartGame() {
  runReset();
  G.acidNext = Math.round(ACID.first * acidScale());
  KICK.saves = 0; SPIN.total = 0; RAID.on = false; RAID.cool = 12; RAID.shots = 0; DMD.ev = null; DMD.q = []; BANNER.t = 0;
  dailyLoad();
}
function v3StartBall() {
  KICK.lit = G.ballNum === 1 || perkIs(2);
  KICK.flash = 0; KICK.cool = 0;
  if (perkIs(2)) G.ballSave += 2;
  PLUNGE.downT = 0;
}
function v3Update(dt) {
  spinnerUpdate(dt); kpLogUpdate(dt);
  if (KICK.flash > 0) KICK.flash = Math.max(0, KICK.flash - dt * 2.5);
  if (KICK.cool > 0) KICK.cool -= dt;
  if (PLUNGE.release > 0) PLUNGE.release = Math.max(0, PLUNGE.release - dt * 6);
  raidUpdate(dt);
  if (!RAID.on && RAID.shots >= 6 && raidCanStart()) raidStart();
  dmdUpdate(dt); dmdWatch(); ballSaveWarnUpdate();
  dailyCheck();
}
function v3Sensors(b, px, py) {
  if (b.state !== 'play') return;
  if (b.x > 22 && b.x < 74 && ((py > SPIN.y && b.y <= SPIN.y) || (py < SPIN.y && b.y >= SPIN.y)) && Math.abs(b.vy) > 120) spinnerPass(b);
  if (KICK.lit && KICK.cool <= 0 && b.x < 58 && b.x > 20 && b.y > 940 && b.vy > 0 && !G.acid) kickbackFire(b);
}


// ==================================================================== V4 UPGRADES
// Full arcade visual overhaul + upper mini-flipper / cross-shot + crew Overdrive + camera punch + GI lightshow.

const PLAY_BTN = { x: 175, y: HUD + 470, w: 250, h: 58 };
const OD_BTN = { x: 214, y: 918, w: 172, h: 28 };
function drawPlayBtn() {
  const r = PLAY_BTN, pulse = 0.55 + 0.45 * Math.sin(G.time * 3.2);
  ctx.save();
  ctx.fillStyle = 'rgba(204,255,0,0.18)';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 4;
  if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
  ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = LIME; ctx.font = '36px ' + FONT;
  ctx.fillText('PLAY', r.x + r.w / 2, r.y + r.h / 2 + 2);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}
Object.assign(MENU_HS_BTN, TITLE_HS_BTN);

function hudPortrait() {
  if (G.mode === 'play' || G.mode === 'paused' || G.mode === 'bonus') {
    if (G.md) return G.md.id;
    if (FX.cut && FX.cut.t < FX.cut.dur) return FX.cut.i;
    if (FX.chars && FX.chars.length) return FX.chars[0].i;
  }
  return CREW.sel;
}

function installMiniFlipper() {
  if (T.mini && T.flippers.includes(T.mini)) return;
  const f = { side: 1, mini: true, px: 508, py: 236, len: 32, r0: 8, r1: 5,
    rest: Math.PI - 0.42, up: Math.PI + 0.55, a: 0, w: 0, held: false };
  f.a = f.rest;
  T.mini = f;
  T.flippers.push(f);
}
installMiniFlipper();

const CROSS = { x: 108, y: 198, r: 26, cool: 0, flash: 0, hits: 0 };
const MINI = { hitT: -99 };

const OD = { meter: 0, active: false, t: 0, dur: 10, readyAnnounced: false, acidBoost: 0, activations: 0, charges: 0 };
const CAM = { z: 1, t: 0, dur: 0.45, cx: LW / 2, cy: HUD + 520, peak: 1.04, count: 0 };
const GI = { kind: 'idle', t: 0, dur: 0, color: LIME, color2: '#7a3cff', sweep: 0 };

function odCharge(n) {
  if (OD.active || G.mode !== 'play' || G.acid) return;
  const before = OD.meter;
  OD.meter = clamp(OD.meter + n, 0, 100);
  OD.charges++;
  if (before < 100 && OD.meter >= 100 && !OD.readyAnnounced) {
    OD.readyAnnounced = true;
    Audio.S.odcharge();
    dmdShow('FULL MOON READY', 'SHIFT / E / TAP', GOLD, 1.4);
  }
}
function odBoost() { return OD.active && CREW.sel === 4 ? 2 : 1; }

function giStart(kind, color, color2, dur) {
  if (G.acid) return;
  GI.kind = kind; GI.color = color; GI.color2 = color2 || color; GI.t = 0; GI.dur = dur || 1.6; GI.sweep = 0;
}
function camPunch(x, y, peak) {
  CAM.count++;
  if (headless || VQ.reduce) { CAM.z = 1; return; }
  CAM.t = 0; CAM.dur = 0.45; CAM.peak = peak || 1.042;
  CAM.cx = x == null ? LW / 2 : x;
  CAM.cy = y == null ? HUD + 480 : y + HUD;
}
function camUpdate(dt) {
  if (CAM.t >= CAM.dur) { CAM.z = 1; return; }
  CAM.t += dt;
  const k = clamp(CAM.t / CAM.dur, 0, 1);
  const env = k < 0.18 ? (k / 0.18) : Math.pow(1 - (k - 0.18) / 0.82, 1.6);
  CAM.z = 1 + (CAM.peak - 1) * Math.max(0, env);
  if (k >= 1) CAM.z = 1;
}

function activateOverdrive() {
  if (G.mode !== 'play' || G.acid || OD.active || OD.meter < 100) return false;
  OD.active = true; OD.t = OD.dur; OD.meter = 0; OD.readyAnnounced = false; OD.activations++;
  const who = CREW.sel;
  const boosts = [
    '2X SCORING + FIREFLY FRENZY',
    '2X SCORING + COMBO TIMER FROZEN',
    '2X SCORING + KICKBACK + BALL SAVE',
    '2X SCORING + WARP CHARGING',
    '2X SCORING + DOUBLE SPINNER & RAID',
  ];
  callout('FULL MOON', CHARS[who].nick + ' · ' + boosts[who], CHARS[who].color, 1.8);
  charPop(who, 'FULL MOON');
  stickerCut(who, 'FULL MOON');
  dmdShow('FULL MOON', CHARS[who].nick, CHARS[who].color, 2.0);
  Audio.S.overdrive();
  giStart('overdrive', '#b44cff', LIME, 10);
  camPunch(280, 420, 1.048);
  hitStop(22); shake(8);
  if (who === 2) { KICK.lit = true; G.ballSave = Math.max(G.ballSave, 10); }
  if (who === 1 && G.combo.t > 0) G.combo.t = G.combo.max || comboWindow();
  return true;
}
function endOverdrive() {
  if (!OD.active) return;
  OD.active = false; OD.t = 0;
  Audio.S.odend();
  dmdShow('FULL MOON END', 'METER RESET', '#8a9678', 1.1);
  if (GI.kind === 'overdrive') { GI.kind = 'idle'; GI.dur = 0; }
}

function v4StartGame() {
  OD.meter = 0; OD.active = false; OD.t = 0; OD.readyAnnounced = false; OD.acidBoost = 0;
  CROSS.cool = 0; CROSS.flash = 0; MINI.hitT = -99;
  CAM.z = 1; CAM.t = CAM.dur;
  GI.kind = 'idle'; GI.dur = 0;
}
function v4Update(dt) {
  camUpdate(dt);
  if (CROSS.cool > 0) CROSS.cool -= dt;
  if (CROSS.flash > 0) CROSS.flash = Math.max(0, CROSS.flash - dt * 2);
  if (OD.active) {
    OD.t -= dt;
    if (CREW.sel === 3) OD.acidBoost += dt * 220000;
    if (CREW.sel === 0 && Math.random() < dt * 1.6) spawnRock(true);
    if (CREW.sel === 1 && G.combo.t > 0) G.combo.t = G.combo.max || comboWindow();
    if (OD.t <= 0) endOverdrive();
  }
  if (OD.acidBoost > 0 && G.score + OD.acidBoost >= G.acidNext && !G.acid && G.mode === 'play') tryAcid();
  const c = FX.callouts.length ? FX.callouts[FX.callouts.length - 1] : null;
  if (c && c !== v4Update.seen) {
    v4Update.seen = c;
    const t = c.title || '';
    if (t === 'SUPER SKILL SHOT') { camPunch(280, 520, 1.05); giStart('jackpot', GOLD, CYAN, 1.4); }
    else if (t === 'FIREFLY JACKPOT' || t === 'CROWN SHOT') { camPunch(280, 500, 1.04); giStart('jackpot', CYAN, GOLD, 1.3); }
    else if (t === 'SUPER JACKPOT') { camPunch(SAUCER.x, SAUCER.y, 1.05); giStart('super', GOLD, CYAN, 1.6); }
    else if (t === 'WARPED INTO THE KROCCOVERSE') { camPunch(280, 480, 1.038); }
    else if (t === 'LILY LAGOON MULTIBALL' || t === 'CROWN OF THE LAGOON') giStart('multiball', LIME, CYAN, 2.2);
    else if (t.indexOf('MODE') === 0 || t === 'SNAP!') giStart('mode', AMBER, LIME, 1.6);
    else if (t.indexOf('HERON HUNT') === 0) giStart('raid', DANGER, AMBER, 1.8);
  }
  if (GI.kind !== 'overdrive' && GI.dur > 0) { GI.t += dt; if (GI.t >= GI.dur) { GI.kind = 'idle'; GI.dur = 0; } }
  else if (GI.kind === 'overdrive') GI.t += dt;
  GI.sweep += dt;
}
function v4Sensors(b, px, py) {
  if (b.state !== 'play' || G.acid) return;
  if (T.mini) {
    const f = T.mini;
    const ca = Math.cos(f.a), sa = Math.sin(f.a);
    const tx = f.px + ca * f.len, ty = f.py + sa * f.len;
    const abx = tx - f.px, aby = ty - f.py;
    let t = ((b.x - f.px) * abx + (b.y - f.py) * aby) / (f.len * f.len); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = f.px + abx * t, qy = f.py + aby * t;
    if (Math.hypot(b.x - qx, b.y - qy) < b.r + 16) MINI.hitT = G.time;
  }
  if (CROSS.cool <= 0 && Math.hypot(b.x - CROSS.x, b.y - CROSS.y) < CROSS.r + b.r && G.time - MINI.hitT < 1.6) crossShot(b);
}
function crossShot(b) {
  CROSS.cool = 0.8; CROSS.flash = 1; CROSS.hits++;
  const v = addScore(250000, CROSS.x, CROSS.y - 28, 'CROSS-SHOT');
  addJrok(8, CROSS.x, CROSS.y);
  odCharge(18);
  if (G.combo.t > 0) { G.combo.n++; } else { G.combo.n = 0; }
  G.combo.t = comboWindow(); G.combo.max = comboWindow(); G.combo.last = 'cross';
  callout('CROSS-SHOT', '+' + fmt(v) + ' · +8 FLIES', CYAN, 1.5);
  dmdShow('CROSS-SHOT', fmt(v), CYAN, 1.5);
  Audio.S.crossshot(); shake(7); hitStop(22);
  camPunch(CROSS.x, CROSS.y, 1.045);
  burst(CROSS.x, CROSS.y, CYAN, 22, 300);
  lightPool(CROSS.x, CROSS.y, CYAN, 80, 0.9, 0.6);
  giStart('jackpot', CYAN, LIME, 1.1);
  return v;
}

function arrowInsertState(shot) {
  const pulse = 0.5 + 0.5 * Math.sin(G.time * 8);
  if (OD.active) {
    const wave = 0.5 + 0.5 * Math.sin(G.time * 6 + SHOTS.indexOf(shot) * 0.9);
    return { state: 'overdrive', col: wave > 0.5 ? '#b44cff' : LIME, on: true, blink: false, a: 0.55 + 0.45 * wave };
  }
  if (RAID.on && RAID.shot === shot) {
    const strobe = Math.sin(G.time * 14) > 0;
    return { state: 'raid', col: strobe ? DANGER : AMBER, on: true, blink: true, a: strobe ? 1 : 0.35 };
  }
  if (G.superLit && shot === 'saucer') return { state: 'super', col: GOLD, on: true, blink: true, a: 0.6 + 0.4 * pulse };
  if (G.multiball && shot !== 'saucer') return { state: 'jackpot', col: G.wizard ? GOLD : CYAN, on: true, blink: true, a: 0.55 + 0.45 * pulse };
  if (G.lockLit && (shot === 'saucer' || shot.includes('ramp'))) return { state: 'lock', col: shot === 'saucer' ? GOLD : CYAN, on: true, blink: true, a: 0.55 + 0.45 * pulse };
  if (G.md) {
    let hit = false;
    if (G.md.id === 1 && G.ghost.shot === shot) hit = true;
    if ((G.md.id === 2 || G.md.id === 4) && shot !== 'saucer') hit = true;
    if (G.md.id === 3 && G.md.hit && !G.md.hit[shot]) hit = true;
    if (G.md.id === 0) hit = true;
    if (hit) return { state: 'mode', col: G.md.id % 2 ? AMBER : LIME, on: true, blink: true, a: 0.55 + 0.45 * pulse };
  }
  if (G.modeLit && shot === 'saucer') return { state: 'mode', col: AMBER, on: true, blink: true, a: 0.6 + 0.4 * pulse };
  return { state: 'idle', col: '#6d7a48', on: false, blink: false, a: 0.55 };
}

function drawArrowInserts() {
  for (const s of SHOTS) {
    const [x, y] = SHOT_POS[s];
    const st = arrowInsertState(s);
    const dir = s === 'lorbit' ? -Math.PI / 2 - 0.18 : s === 'rorbit' ? -Math.PI / 2 + 0.18 : -Math.PI / 2;
    const size = 13;
    ctx.save();
    ctx.translate(x, y + HUD + 28);
    ctx.rotate(dir + Math.PI / 2);
    ctx.fillStyle = '#070806';
    ctx.beginPath(); ctx.moveTo(0, -size * 1.55); ctx.lineTo(size * 1.15, size * 0.85); ctx.lineTo(-size * 1.15, size * 0.85); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#1c2118'; ctx.lineWidth = 3; ctx.stroke();
    ctx.globalAlpha = st.on ? st.a : 0.28;
    ctx.fillStyle = st.col;
    ctx.beginPath(); ctx.moveTo(0, -size * 1.15); ctx.lineTo(size * 0.78, size * 0.55); ctx.lineTo(-size * 0.78, size * 0.55); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = st.on ? 0.85 : 0.25;
    ctx.strokeStyle = st.on ? '#fff' : '#6a735c'; ctx.lineWidth = 1.2; ctx.stroke();
    if (st.on && !headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(st.col, 0, 0, size * 2.8, 0.45 * st.a); }
    ctx.restore();
  }
}

function drawMiniFlipper() {
  if (!T.mini || G.acid) return;
  const f = T.mini;
  const ca = Math.cos(f.a), sa = Math.sin(f.a), x0 = f.px, y0 = f.py + HUD, x1 = x0 + ca * f.len, y1 = y0 + sa * f.len;
  const nx = -sa, ny = ca;
  const shape = (pad) => { ctx.beginPath(); ctx.arc(x0, y0, f.r0 + pad, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.arc(x1, y1, f.r1 + pad, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); ctx.closePath(); };
  ctx.save();
  ctx.save(); ctx.translate(3, 5); shape(1); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill(); ctx.restore();
  shape(2); ctx.fillStyle = '#10120e'; ctx.fill();
  shape(0); ctx.fillStyle = f.held ? '#e9ff8a' : '#b6d84a'; ctx.fill();
  ctx.strokeStyle = CYAN; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(x0, y0, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawCrossTarget() {
  if (G.acid) return;
  const x = CROSS.x, y = CROSS.y + HUD;
  ctx.save();
  ctx.fillStyle = '#0a0c08'; ctx.beginPath(); ctx.arc(x, y, 16, 0, 7); ctx.fill();
  ctx.strokeStyle = CROSS.flash > 0 ? '#fff' : CYAN; ctx.lineWidth = 3;
  if (CROSS.flash > 0 && !headless) { ctx.shadowColor = CYAN; ctx.shadowBlur = 0; }
  ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.font = '8px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = CYAN; ctx.fillText('CROSS', x, y + 28);
  ctx.restore();
}

function drawAcrylicRamps() {
  const ramp = (path, col) => {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const tr = (ox, oy) => { ctx.beginPath(); path.forEach(([x, y], i) => { const yy = y + HUD + (oy || 0); const xx = x + (ox || 0); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }); };
    ctx.globalAlpha = 0.38; ctx.strokeStyle = '#000'; ctx.lineWidth = 36; tr(7, 10); ctx.stroke();
    ctx.globalAlpha = 0.28; ctx.strokeStyle = col; ctx.lineWidth = 26; tr(0, 0); ctx.stroke();
    ctx.globalAlpha = 0.16; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 10; tr(-2, -2); ctx.stroke();
    ctx.globalAlpha = 0.95;
    for (const off of [-11, 11]) {
      ctx.strokeStyle = '#8d9488'; ctx.lineWidth = 4.2; tr(off, 0); ctx.stroke();
      ctx.strokeStyle = '#f2f6ea'; ctx.lineWidth = 1.3; tr(off - 1.1, -1.2); ctx.stroke();
      ctx.strokeStyle = '#3a4036'; ctx.lineWidth = 1; tr(off + 1.2, 1.3); ctx.stroke();
    }
    ctx.restore();
  };
  ramp(RAMP_L, LIME); ramp(RAMP_R, PINK);
}

function drawBumperSkirts() {
  if (G.acid) return;
  const t = G.time;
  T.bumpers.forEach((c, i) => {
    const x = c.x, y = c.y + HUD, fl = c.flash;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    glowAt(i === 2 ? AMBER : LIME, x, y + 16, 54 + fl * 16, 0.22 + fl * 0.35);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.28 + fl * 0.25;
    ctx.fillStyle = i === 2 ? 'rgba(255,180,60,0.55)' : 'rgba(204,255,0,0.45)';
    ctx.beginPath(); ctx.arc(x, y, c.r + 7, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = fl > 0.2 ? '#fff' : (i === 2 ? AMBER : LIME); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, c.r + 5, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 + t * 0.4;
      ctx.fillStyle = k % 2 ? '#fff' : LIME; ctx.globalAlpha = 0.45 + 0.35 * Math.sin(t * 5 + k);
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * (c.r + 5), y + Math.sin(a) * (c.r + 5), 1.6, 0, 7); ctx.fill();
    }
    ctx.restore();
  });
}

function drawChromePosts() {
  if (G.acid) return;
  const posts = [];
  [292, 345, 399, 452, 500].forEach((x, i) => { const top = 146 + i * 13; posts.push([x, top]); posts.push([x, top + 52]); });
  [[100, 792], [100, 876], [164, 922], [460, 792], [460, 876], [396, 922]].forEach(p => posts.push(p));
  for (const [x, y] of posts) {
    const yy = y + HUD;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + 2, yy + 3, 8, 6, 0, 0, 7); ctx.fill();
    const g = ctx.createRadialGradient(x - 2, yy - 2, 1, x, yy, 7);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#c5ccc0'); g.addColorStop(1, '#4a5048');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, yy, 6.2, 0, 7); ctx.fill();
    ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(x, yy, 8.2, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,30,30,0.9)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, yy, 9.4, 0, 7); ctx.stroke();
    ctx.restore();
  }
}

function drawGlassAndRails() {
  if (G.acid) return;
  ctx.save();
  const lg = ctx.createLinearGradient(0, 0, 18, 0); lg.addColorStop(0, 'rgba(0,0,0,0.55)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lg; ctx.fillRect(0, HUD, 18, TH);
  const rg = ctx.createLinearGradient(LW, 0, LW - 18, 0); rg.addColorStop(0, 'rgba(0,0,0,0.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg; ctx.fillRect(LW - 18, HUD, 18, TH);
  ctx.fillStyle = 'rgba(180,190,170,0.18)'; ctx.fillRect(2, HUD, 2, TH); ctx.fillRect(LW - 4, HUD, 2, TH);
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(40, HUD); ctx.lineTo(150, HUD); ctx.lineTo(520, HUD + TH); ctx.lineTo(400, HUD + TH); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 0.035;
  ctx.beginPath(); ctx.moveTo(200, HUD); ctx.lineTo(250, HUD); ctx.lineTo(600, HUD + TH); ctx.lineTo(540, HUD + TH); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawGI() {
  if (G.acid || GI.kind === 'idle') return;
  const life = GI.kind === 'overdrive' ? 1 : clamp(1 - GI.t / GI.dur, 0, 1);
  if (life <= 0) return;
  const sweep = (Math.sin(GI.sweep * 1.6) * 0.5 + 0.5);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  const gx = lerp(40, LW - 40, sweep);
  const g = ctx.createRadialGradient(gx, HUD + 280, 30, gx, HUD + 420, 520);
  g.addColorStop(0, hexA(GI.color, 0.16 * life));
  g.addColorStop(0.55, hexA(GI.color2, 0.07 * life));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, HUD, LW, TH);
  ctx.restore();
}

function drawOverdriveMeter() {
  if (G.acid || !(G.mode === 'play' || G.mode === 'paused')) return;
  const r = OD_BTN;
  const ready = !OD.active && OD.meter >= 100;
  const frac = OD.active ? clamp(OD.t / OD.dur, 0, 1) : OD.meter / 100;
  ctx.save();
  ctx.fillStyle = 'rgba(5,6,5,0.82)'; ctx.fillRect(r.x, r.y + HUD, r.w, r.h);
  ctx.fillStyle = OD.active ? '#b44cff' : ready ? GOLD : LIME;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(r.x + 2, r.y + HUD + 2, (r.w - 4) * frac, r.h - 4);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ready ? GOLD : OD.active ? '#d7a6ff' : '#3a4433';
  ctx.lineWidth = ready ? 2.5 : 1.5;
  if (ready && !headless) { ctx.shadowColor = GOLD; ctx.shadowBlur = 0; }
  ctx.strokeRect(r.x, r.y + HUD, r.w, r.h); ctx.shadowBlur = 0;
  ctx.font = '11px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = ready || OD.active ? '#050605' : PAPER;
  const label = OD.active ? 'FULL MOON ' + Math.ceil(OD.t) : ready ? 'FULL MOON READY' : 'FULL MOON ' + Math.floor(OD.meter) + '%';
  ctx.fillText(label, r.x + r.w / 2, r.y + HUD + r.h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

function drawV4Playfield() {
  if (G.acid) return;
  drawGI();
  drawBumperSkirts();
  drawChromePosts();
  drawArrowInserts();
  drawCrossTarget();
  drawMiniFlipper();
  drawOverdriveMeter();
}
function drawV4Glass() { drawGlassAndRails(); if (!G.acid) drawAcrylicRamps(); }

function applyCamera() {
  if (CAM.z <= 1.001 || G.acid) return;
  const cx = CAM.cx, cy = CAM.cy;
  ctx.translate(cx, cy); ctx.scale(CAM.z, CAM.z); ctx.translate(-cx, -cy);
}


// =====================================================================
// v5 — unmistakable visual overhaul: illustrated deck art, arcade cabinet
// hardware, painted slingshot plastics, 3D flippers/bumpers/ball, backglass
// title screen and backbox HUD. Rendering only: no physics or geometry changes.
// =====================================================================
const V5 = { bolt: null };

function v5RR(c, x, y, w, h, r) {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
}
function v5Bolt(c, x, y, r) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#c9d0d6'); g.addColorStop(0.75, '#6b727a'); g.addColorStop(1, '#23262b');
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.arc(x + 1.2, y + 1.8, r + 1, 0, 7); c.fill();
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.strokeStyle = 'rgba(10,10,12,0.9)'; c.lineWidth = 1; c.stroke();
  c.strokeStyle = 'rgba(20,20,24,0.85)'; c.lineWidth = Math.max(1, r * 0.28); c.beginPath(); c.moveTo(x - r * 0.55, y + r * 0.2); c.lineTo(x + r * 0.55, y - r * 0.2); c.stroke();
  c.restore();
}
function v5MetalGrad(c, x0, y0, x1, y1, stops) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([k, col]) => g.addColorStop(k, col));
  return g;
}
const V5_GUNMETAL = [[0, '#15171b'], [0.12, '#4a4f57'], [0.3, '#aeb5bd'], [0.42, '#e8edf1'], [0.52, '#8b929a'], [0.7, '#3c4047'], [0.86, '#6d747c'], [1, '#111317']];
const V5_CHROME = [[0, '#2b2f35'], [0.15, '#7d858e'], [0.32, '#f4f7fa'], [0.45, '#b9c1c9'], [0.6, '#5a616a'], [0.8, '#cfd6dc'], [1, '#1d2025']];

// ---- static: chrome rails / guides / posts
function v5ChromeRail(x2, s) {
  const w = Math.max(2, s.r * 0.9);
  x2.save(); x2.lineCap = 'round';
  const line = (ox, oy) => { x2.beginPath(); x2.moveTo(s.ax + ox, s.ay + oy); x2.lineTo(s.bx + ox, s.by + oy); x2.stroke(); };
  // dark outline + body
  x2.strokeStyle = '#07080a'; x2.lineWidth = w * 2 + 4.5; line(0, 0);
  if (s.draw === 'post') {
    x2.strokeStyle = '#e9edf0'; x2.lineWidth = w * 2 + 1; line(0, 0);
  } else {
    const g = x2.createLinearGradient(s.ax - s.ty * w, s.ay + s.tx * w, s.ax + s.ty * w, s.ay - s.tx * w);
    V5_CHROME.forEach(([k, col]) => g.addColorStop(k, col));
    x2.strokeStyle = g; x2.lineWidth = w * 2 + 1.2; line(0, 0);
    // neon under-glow tint on the lower edge (lime left side, magenta right side) for arcade colour
    const mid = (s.ax + s.bx) / 2;
    x2.strokeStyle = s.draw === 'sling' ? 'rgba(255,63,216,0.0)' : mid < 300 ? 'rgba(204,255,0,0.55)' : 'rgba(255,63,216,0.5)';
    x2.lineWidth = 1.4; line(s.ty * w * 0.55, -s.tx * w * 0.55);
  }
  // specular highlight toward upper-left
  x2.strokeStyle = 'rgba(255,255,255,0.85)'; x2.lineWidth = Math.max(0.9, w * 0.32); line(-0.9, -1.1);
  x2.restore();
}

// ---- static: sculpted lower apron + cabinet side rails
function v5StaticApron(x2, R) {
  // carbon-fibre lower deck across the whole bottom (under the corner aprons)
  x2.save();
  x2.beginPath(); x2.rect(16, 1000, 524, 100); x2.clip();
  const cg = x2.createLinearGradient(0, 1000, 0, 1100); cg.addColorStop(0, 'rgba(18,18,22,0)'); cg.addColorStop(0.25, 'rgba(20,20,25,0.92)'); cg.addColorStop(1, '#0b0b0e');
  x2.fillStyle = cg; x2.fillRect(16, 1000, 524, 100);
  x2.globalAlpha = 0.16;
  for (let y = 1010; y < 1100; y += 6) for (let x = 16 + ((y / 6) % 2) * 6; x < 540; x += 12) { x2.fillStyle = ((x + y) / 6) % 2 ? '#9aa0a8' : '#3a3d44'; x2.fillRect(x, y, 6, 3); }
  x2.restore();

  const apron = (pts, txt, tx, ty, mirror) => {
    x2.save();
    // drop shadow onto the deck
    x2.save(); x2.translate(mirror ? -4 : 4, 5); x2.beginPath(); pts.forEach(([x, y], i) => i ? x2.lineTo(x, y) : x2.moveTo(x, y)); x2.closePath(); x2.fillStyle = 'rgba(0,0,0,0.55)'; x2.fill(); x2.restore();
    x2.beginPath(); pts.forEach(([x, y], i) => i ? x2.lineTo(x, y) : x2.moveTo(x, y)); x2.closePath();
    const ag = x2.createLinearGradient(0, 905, 0, 1100); ag.addColorStop(0, '#34373f'); ag.addColorStop(0.18, '#1d1f25'); ag.addColorStop(0.7, '#141519'); ag.addColorStop(1, '#0a0a0d');
    x2.fillStyle = ag; x2.fill();
    x2.save(); x2.clip();
    // carbon weave
    x2.globalAlpha = 0.22;
    for (let y = 905; y < 1100; y += 7) for (let x = ((y / 7) % 2) * 7; x < 600; x += 14) { x2.fillStyle = ((x + y) / 7) % 2 ? '#a4abb3' : '#2c2f35'; x2.fillRect(x, y, 7, 3.5); }
    x2.globalAlpha = 1;
    // glossy sheen sweep
    const sh = x2.createLinearGradient(mirror ? 500 : 60, 920, mirror ? 380 : 190, 1060); sh.addColorStop(0, 'rgba(255,255,255,0.16)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.02)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    x2.fillStyle = sh; x2.fillRect(0, 900, 600, 200);
    x2.restore();
    // neon pinstripes along the diagonal top edge
    const [p0, p1] = [pts[0], pts[1]];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    const sgn = mirror ? -1 : 1;
    [[5, LIME, 2.4], [10, PINK, 1.6], [14, PURPLE, 1.2]].forEach(([off, col, lw]) => {
      x2.save(); x2.strokeStyle = col; x2.lineWidth = lw; x2.globalAlpha = 0.9;
      x2.shadowColor = col; x2.shadowBlur = 6;
      x2.beginPath(); x2.moveTo(p0[0] + nx * off * sgn + (mirror ? 0 : 0), p0[1] + ny * off); x2.lineTo(p1[0] + nx * off * sgn, p1[1] + ny * off); x2.stroke();
      x2.restore();
    });
    // chrome bevel on the diagonal edge
    x2.save(); x2.lineCap = 'round';
    x2.strokeStyle = '#0a0a0c'; x2.lineWidth = 6; x2.beginPath(); x2.moveTo(p0[0], p0[1]); x2.lineTo(p1[0], p1[1]); x2.stroke();
    x2.strokeStyle = v5MetalGrad(x2, p0[0], p0[1] - 3, p0[0], p0[1] + 3, V5_CHROME); x2.lineWidth = 3.4; x2.beginPath(); x2.moveTo(p0[0], p0[1]); x2.lineTo(p1[0], p1[1]); x2.stroke();
    x2.restore();
    // engraved badge plate
    x2.save();
    const bw = 104, bh = 44, bx = tx - bw / 2, by = ty - 24;
    x2.fillStyle = 'rgba(0,0,0,0.55)'; v5RR(x2, bx + 2, by + 3, bw, bh, 6); x2.fill();
    x2.fillStyle = v5MetalGrad(x2, bx, by, bx, by + bh, [[0, '#3a3e46'], [0.5, '#1c1e23'], [1, '#2a2d33']]); v5RR(x2, bx, by, bw, bh, 6); x2.fill();
    x2.strokeStyle = mirror ? PINK : LIME; x2.lineWidth = 1.6; x2.globalAlpha = 0.85; v5RR(x2, bx + 1, by + 1, bw - 2, bh - 2, 5); x2.stroke(); x2.globalAlpha = 1;
    [[bx + 6, by + 6], [bx + bw - 6, by + 6], [bx + 6, by + bh - 6], [bx + bw - 6, by + bh - 6]].forEach(([x, y]) => v5Bolt(x2, x, y, 2.4));
    x2.restore();
    graffiti(x2, txt, tx, ty - 7, 13, 0, mirror ? '#ffd6f6' : '#eaff8a', 1, 0, R, 90);
    x2.restore();
  };
  apron([[64, 912], [188, 984], [188, 1100], [64, 1100]], 'MOON RISE', 124, 1030, false);
  apron([[496, 912], [372, 984], [372, 1100], [496, 1100]], 'SWAMP CALM', 436, 1030, true);
  x2.save(); x2.font = '9px ' + BODY; x2.fillStyle = 'rgba(217,210,182,0.6)'; x2.textAlign = 'center'; x2.fillText('@KEEPITKROCCO', 124, 1044); x2.fillText('@KEEPITKROCCO', 436, 1044); x2.restore();

  // cabinet side rails: brushed gunmetal with inner recessed wall + corner bolts
  const rail = (x, w) => {
    x2.fillStyle = v5MetalGrad(x2, x, 0, x + w, 0, V5_GUNMETAL); x2.fillRect(x, 0, w, TH);
    x2.save(); x2.globalAlpha = 0.18; x2.strokeStyle = '#ffffff'; x2.lineWidth = 0.6;
    for (let y = 0; y < TH; y += 5) { x2.beginPath(); x2.moveTo(x + 1, y); x2.lineTo(x + w - 1, y + 2); x2.stroke(); }
    x2.restore();
    x2.fillStyle = 'rgba(0,0,0,0.7)'; x2.fillRect(x === 0 ? w - 2 : x, 0, 2, TH);
  };
  rail(0, 16); rail(584, 16);
  // recessed inner cabinet walls just inside the rails
  const iw = (x, dir) => {
    const g = x2.createLinearGradient(x, 0, x + 10 * dir, 0); g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x2.fillStyle = g; x2.fillRect(dir > 0 ? x : x - 10, 0, 10, TH);
  };
  iw(16, 1); iw(584, -1);
  // neon rim accent on the rails
  x2.fillStyle = 'rgba(204,255,0,0.75)'; x2.fillRect(7, 0, 1.6, TH);
  x2.fillStyle = 'rgba(255,63,216,0.75)'; x2.fillRect(591, 0, 1.6, TH);
  for (let y = 40; y < TH; y += 170) { v5Bolt(x2, 8, y, 4.2); v5Bolt(x2, 592, y, 4.2); }

  // glossy chrome lockdown bar edge at the very bottom
  x2.fillStyle = 'rgba(0,0,0,0.6)'; x2.fillRect(0, 1084, LW, 3);
  x2.fillStyle = v5MetalGrad(x2, 0, 1087, 0, 1100, V5_CHROME); x2.fillRect(0, 1087, LW, 13);
  x2.fillStyle = 'rgba(255,255,255,0.75)'; x2.fillRect(0, 1089, LW, 1.2);
  x2.fillStyle = '#050507'; x2.fillRect(0, 1098, LW, 2);
  for (let x = 30; x < LW; x += 90) v5Bolt(x2, x, 1093, 3.2);
}

// ---- static: solid painted slingshot plastics
function v5StaticSlings(x2) {
  const slings = [{ p: [[100, 792], [100, 876], [164, 922]], left: true }, { p: [[460, 792], [460, 876], [396, 922]], left: false }];
  slings.forEach(({ p, left }) => {
    const path = (pts) => { x2.beginPath(); pts.forEach(([x, y], i) => i ? x2.lineTo(x, y) : x2.moveTo(x, y)); x2.closePath(); };
    const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cy = (p[0][1] + p[1][1] + p[2][1]) / 3;
    const shrink = (k) => p.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
    x2.save();
    // under-plastic LED glow
    x2.save(); x2.globalCompositeOperation = 'lighter';
    const ug = x2.createRadialGradient(cx, cy, 4, cx, cy, 80); ug.addColorStop(0, left ? 'rgba(255,63,216,0.42)' : 'rgba(204,255,0,0.36)'); ug.addColorStop(1, 'rgba(0,0,0,0)');
    x2.fillStyle = ug; x2.fillRect(cx - 80, cy - 80, 160, 160); x2.restore();
    // cast shadow
    x2.save(); x2.translate(5, 8); path(p); x2.fillStyle = 'rgba(0,0,0,0.55)'; x2.fill(); x2.restore();
    // rubber bounce band around the perimeter (dark rubber with coloured edge)
    x2.lineJoin = 'round';
    path(p); x2.strokeStyle = '#0b0b0d'; x2.lineWidth = 11; x2.stroke();
    path(p); x2.strokeStyle = '#26262b'; x2.lineWidth = 7; x2.stroke();
    path(p); x2.strokeStyle = 'rgba(255,255,255,0.18)'; x2.lineWidth = 2; x2.stroke();
    // plastic body: layered comic colours
    const body = shrink(1);
    path(body);
    const bg = x2.createLinearGradient(cx - 30, 790, cx + 30, 925);
    if (left) { bg.addColorStop(0, '#b832d6'); bg.addColorStop(0.5, '#ff3fd8'); bg.addColorStop(1, '#7a1a8f'); }
    else { bg.addColorStop(0, '#8a3ff0'); bg.addColorStop(0.5, '#c04dff'); bg.addColorStop(1, '#4d1a99'); }
    x2.fillStyle = bg; x2.fill();
    x2.save(); path(body); x2.clip();
    // halftone dots
    x2.fillStyle = 'rgba(20,0,30,0.22)';
    for (let y = 785; y < 930; y += 7) for (let x = 80; x < 480; x += 7) { x2.beginPath(); x2.arc(x + ((y / 7) % 2) * 3.5, y, 1.5, 0, 7); x2.fill(); }
    // diagonal comic stripe
    x2.fillStyle = left ? 'rgba(204,255,0,0.85)' : 'rgba(255,63,216,0.8)';
    x2.beginPath(); x2.moveTo(cx - 60, cy + 14); x2.lineTo(cx + 60, cy - 26); x2.lineTo(cx + 60, cy - 14); x2.lineTo(cx - 60, cy + 26); x2.closePath(); x2.fill();
    x2.fillStyle = 'rgba(255,255,255,0.75)';
    x2.beginPath(); x2.moveTo(cx - 60, cy + 28); x2.lineTo(cx + 60, cy - 12); x2.lineTo(cx + 60, cy - 9); x2.lineTo(cx - 60, cy + 31); x2.closePath(); x2.fill();
    // starburst behind the rock
    x2.fillStyle = 'rgba(255,197,49,0.55)';
    x2.beginPath();
    for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2, rr = k % 2 ? 11 : 24; const px = cx + Math.cos(a) * rr, py = cy + 2 + Math.sin(a) * rr; k ? x2.lineTo(px, py) : x2.moveTo(px, py); }
    x2.closePath(); x2.fill();
    if (IMG.rock) { x2.globalAlpha = 0.95; x2.drawImage(IMG.rock, cx - 15, cy - 13, 30, 30); x2.globalAlpha = 1; }
    // bevel: light top edge, dark bottom edge
    path(shrink(0.9)); x2.strokeStyle = 'rgba(255,255,255,0.35)'; x2.lineWidth = 2; x2.stroke();
    // glossy specular strip
    const gl = x2.createLinearGradient(cx - 30, cy - 40, cx + 10, cy + 10); gl.addColorStop(0, 'rgba(255,255,255,0.42)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    x2.fillStyle = gl; x2.fillRect(cx - 60, cy - 80, 120, 90);
    x2.restore();
    // ink outline
    path(body); x2.strokeStyle = '#08060c'; x2.lineWidth = 2.4; x2.stroke();
    // chrome mounting posts + nuts at the three corners
    p.forEach(([x, y]) => {
      x2.save();
      x2.fillStyle = 'rgba(0,0,0,0.5)'; x2.beginPath(); x2.arc(x + 2, y + 3, 9, 0, 7); x2.fill();
      x2.fillStyle = '#111'; x2.beginPath(); x2.arc(x, y, 9, 0, 7); x2.fill();
      const g = x2.createRadialGradient(x - 2.5, y - 3, 1, x, y, 7.5);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#cfd6dc'); g.addColorStop(0.8, '#6c737b'); g.addColorStop(1, '#2a2d33');
      x2.fillStyle = g; x2.beginPath(); x2.arc(x, y, 7.2, 0, 7); x2.fill();
      x2.strokeStyle = '#15171b'; x2.lineWidth = 1.2; x2.stroke();
      x2.fillStyle = '#3a3e45'; x2.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.3; const px = x + Math.cos(a) * 3.4, py = y + Math.sin(a) * 3.4; k ? x2.lineTo(px, py) : x2.moveTo(px, py); } x2.closePath(); x2.fill();
      x2.restore();
    });
    x2.restore();
  });
}

// ---- dynamic: slingshot rubber faces (redrawn over the old neon band)
function v5DrawSlingFaces() {
  if (G.acid) return;
  T.slings.forEach(s => {
    const y0 = s.ay + HUD, y1 = s.by + HUD, fl = s.flash;
    ctx.save(); ctx.lineCap = 'round';
    if (fl > 0) { ctx.globalCompositeOperation = 'lighter'; glowAt(PINK, (s.ax + s.bx) / 2, (y0 + y1) / 2, 50, fl * 0.8); ctx.globalCompositeOperation = 'source-over'; }
    ctx.strokeStyle = '#08080a'; ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(s.ax, y0); ctx.lineTo(s.bx, y1); ctx.stroke();
    ctx.strokeStyle = fl > 0.05 ? '#ffd2f4' : '#2a1a28'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(s.ax, y0); ctx.lineTo(s.bx, y1); ctx.stroke();
    ctx.strokeStyle = fl > 0.05 ? '#ffffff' : PINK; ctx.lineWidth = 3.2; ctx.globalAlpha = fl > 0.05 ? 1 : 0.9;
    if (fl <= 0.05 && !headless) { ctx.shadowColor = PINK; ctx.shadowBlur = 0; }
    ctx.beginPath(); ctx.moveTo(s.ax - 1, y0 - 1.5); ctx.lineTo(s.bx - 1, y1 - 1.5); ctx.stroke();
    ctx.restore();
  });
}

// ---- dynamic: sculpted 3D flippers
function v5FlipperShape(f, pad, ox, oy) {
  const ca = Math.cos(f.a), sa = Math.sin(f.a), x0 = f.px + (ox || 0), y0 = f.py + HUD + (oy || 0), x1 = x0 + ca * f.len, y1 = y0 + sa * f.len;
  const nx = -sa, ny = ca;
  ctx.beginPath(); ctx.arc(x0, y0, f.r0 + pad, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.arc(x1, y1, f.r1 + pad, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); ctx.closePath();
  return { x0, y0, x1, y1, ca, sa, nx, ny };
}
function v5DrawFlipper(f, mini) {
  const held = f.held;
  ctx.save();
  // cast shadow on the playfield
  v5FlipperShape(f, 3, 6, 9); ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
  v5FlipperShape(f, 1, 3.5, 5.5); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill();
  // thick rubber ring
  const g0 = v5FlipperShape(f, mini ? 3 : 4.5);
  ctx.fillStyle = '#07070a'; ctx.fill();
  v5FlipperShape(f, mini ? 2 : 3.2);
  const rg = ctx.createLinearGradient(g0.x0, g0.y0 - 14, g0.x0, g0.y0 + 14);
  rg.addColorStop(0, '#4a4a52'); rg.addColorStop(0.45, '#1c1c21'); rg.addColorStop(1, '#0a0a0d');
  ctx.fillStyle = rg; ctx.fill();
  // neon rubber trim line
  v5FlipperShape(f, mini ? 1.6 : 2.4);
  ctx.strokeStyle = held ? '#f4ffb0' : mini ? CYAN : LIME; ctx.lineWidth = mini ? 1.2 : 1.6;
  if (!headless) { ctx.shadowColor = mini ? CYAN : LIME; ctx.shadowBlur = 0; }
  ctx.stroke(); ctx.shadowBlur = 0;
  // molded body (ivory with lime tint), bevel shading across the width
  const g1 = v5FlipperShape(f, 0);
  const bx = -g1.ny, by = g1.nx; // across
  const bg = ctx.createLinearGradient(g1.x0 + bx * 12, g1.y0 + by * 12, g1.x0 - bx * 12, g1.y0 - by * 12);
  if (mini) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.35, '#d8fffb'); bg.addColorStop(0.7, '#5fe0d6'); bg.addColorStop(1, '#1d7f86'); }
  else { bg.addColorStop(0, '#fefff0'); bg.addColorStop(0.3, '#ecff9a'); bg.addColorStop(0.62, LIME); bg.addColorStop(1, '#5f7d00'); }
  ctx.fillStyle = bg; ctx.fill();
  // lower bevel shadow band
  ctx.save(); v5FlipperShape(f, 0); ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = mini ? 3 : 5;
  ctx.beginPath(); ctx.moveTo(g1.x0 - bx * (mini ? 6 : 9), g1.y0 - by * (mini ? 6 : 9)); ctx.lineTo(g1.x1 - bx * (mini ? 4 : 5), g1.y1 - by * (mini ? 4 : 5)); ctx.stroke();
  // glossy top highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = mini ? 1.4 : 2.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(g1.x0 + g1.ca * 12 + bx * (mini ? 3 : 5), g1.y0 + g1.sa * 12 + by * (mini ? 3 : 5)); ctx.lineTo(g1.x1 - g1.ca * 6 + bx * (mini ? 2 : 3), g1.y1 - g1.sa * 6 + by * (mini ? 2 : 3)); ctx.stroke();
  if (!mini) {
    ctx.font = '9px ' + FONT; ctx.save(); ctx.translate((g1.x0 + g1.x1) / 2, (g1.y0 + g1.y1) / 2); ctx.rotate(f.side ? f.a - Math.PI : f.a); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(10,14,4,0.9)'; ctx.fillText('KROCCO', 0, 1); ctx.restore();
  }
  ctx.restore();
  // ink edge
  v5FlipperShape(f, 0); ctx.strokeStyle = 'rgba(8,10,4,0.85)'; ctx.lineWidth = 1.2; ctx.stroke();
  // chrome pivot bolt
  const px = f.px, py = f.py + HUD, pr = mini ? 4.2 : 6.2;
  ctx.fillStyle = '#0b0b0d'; ctx.beginPath(); ctx.arc(px, py, pr + 1.6, 0, 7); ctx.fill();
  const pg = ctx.createRadialGradient(px - pr * 0.35, py - pr * 0.4, 0.5, px, py, pr);
  pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.4, '#d3d9de'); pg.addColorStop(0.8, '#6d747c'); pg.addColorStop(1, '#2b2e34');
  ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,24,0.9)'; ctx.lineWidth = Math.max(1, pr * 0.3); ctx.beginPath(); ctx.moveTo(px - pr * 0.55, py); ctx.lineTo(px + pr * 0.55, py); ctx.stroke();
  ctx.restore();
}
drawFlippers = function () { T.flippers.forEach(f => { if (!f.mini) v5DrawFlipper(f, false); }); };
drawMiniFlipper = function () { if (!T.mini || G.acid) return; v5DrawFlipper(T.mini, true); };

// ---- dynamic: glossy 3D pop bumpers ("stoves")
function v5DrawBumpers() {
  if (G.acid) return;
  const t = G.time;
  T.bumpers.forEach((c, i) => {
    const x = c.x, y = c.y + HUD, fl = c.flash, rr = c.r;
    const col = i === 2 ? AMBER : i === 1 ? PINK : LIME;
    const face = IMG['face' + ((G.litChar || 0) + i) % 5];
    ctx.save();
    // radial light pool cast onto the deck art
    ctx.globalCompositeOperation = 'lighter';
    glowAt(col, x, y + 6, rr + 46 + fl * 22, 0.32 + fl * 0.5);
    ctx.globalCompositeOperation = 'source-over';
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(x + 5, y + 8, rr + 12, rr + 9, 0, 0, 7); ctx.fill();
    // chrome skirt ring
    const sk = ctx.createRadialGradient(x - 8, y - 10, rr * 0.6, x, y, rr + 12);
    sk.addColorStop(0, '#f6f8fa'); sk.addColorStop(0.35, '#9aa2aa'); sk.addColorStop(0.6, '#3d424a'); sk.addColorStop(0.8, '#c5ccd3'); sk.addColorStop(1, '#1c1f24');
    ctx.fillStyle = sk; ctx.beginPath(); ctx.arc(x, y, rr + 11, 0, 7); ctx.fill();
    ctx.strokeStyle = '#07080a'; ctx.lineWidth = 2; ctx.stroke();
    // neon ring inset in the skirt
    ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.globalAlpha = 0.9;
    if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 0; }
    ctx.beginPath(); ctx.arc(x, y, rr + 6.5, 0, 7); ctx.stroke(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    // skirt rivets
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.5; v5Bolt(ctx, x + Math.cos(a) * (rr + 9), y + Math.sin(a) * (rr + 9), 1.7); }
    // translucent neon dome cap with portrait inside
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, rr + 1, 0, 7); ctx.clip();
    ctx.fillStyle = '#0a0a0c'; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    if (face) { ctx.globalAlpha = 0.98; ctx.drawImage(face, x - rr, y - rr, rr * 2, rr * 2); ctx.globalAlpha = 1; }
    const tint = ctx.createRadialGradient(x, y, rr * 0.3, x, y, rr + 1);
    tint.addColorStop(0, hexA(col, 0.05)); tint.addColorStop(0.75, hexA(col, 0.22)); tint.addColorStop(1, hexA(col, 0.6));
    ctx.fillStyle = tint; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    if (fl > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (fl * 0.6) + ')'; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    // glass highlight
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(x - rr * 0.38, y - rr * 0.48, rr * 0.42, rr * 0.2, -0.6, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rr - 3, 0.4, 2.2); ctx.stroke();
    ctx.restore();
    // dome rim
    ctx.strokeStyle = fl > 0.2 ? '#ffffff' : '#e6ebef'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(x, y, rr + 1, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#0a0a0c'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, rr + 2.6, 0, 7); ctx.stroke();
    // hit shockwave ring
    if (fl > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = hexA(col, fl * 0.9); ctx.lineWidth = 2 + fl * 3;
      ctx.beginPath(); ctx.arc(x, y, rr + 12 + (1 - fl) * 34, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,' + (fl * 0.6) + ')'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x, y, rr + 8 + (1 - fl) * 22, 0, 7); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  });
}
drawBumperSkirts = function () {};

// ---- dynamic: mirror-bright chrome pinball
const _drawBallV4 = drawBall;
drawBall = function (b) {
  const x = b.x, y = b.y + HUD, lift = b.state === 'ramp' ? 1.25 : 1, r = b.r * lift;
  if (!G.acid && b.state !== 'held' && b.state !== 'acidhold') {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.32)'; ctx.beginPath(); ctx.ellipse(x + 6, y + 9, r * 1.15, r * 0.9, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(x + 3.5, y + 5.5, r * 0.95, r * 0.8, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  _drawBallV4(b);
  if (G.acid) return;
  ctx.save();
  // neon rim reflections from the table lights: lime upper-left, magenta lower-right
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(204,255,0,0.75)'; ctx.beginPath(); ctx.arc(x, y, r - 1, Math.PI * 0.95, Math.PI * 1.5); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,63,216,0.7)'; ctx.beginPath(); ctx.arc(x, y, r - 1, Math.PI * 0.05, Math.PI * 0.55); ctx.stroke();
  // crisp mirror highlight + tiny secondary sparkle
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(x - r * 0.34, y - r * 0.38, r * 0.24, r * 0.15, -0.7, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(x + r * 0.3, y + r * 0.32, r * 0.09, 0, 7); ctx.fill();
  ctx.restore();
};

// ---- dynamic: recessed acrylic arrow inserts
drawArrowInserts = function () {
  if (G.acid) return;
  for (const s of SHOTS) {
    const [x, y] = SHOT_POS[s];
    const st = arrowInsertState(s);
    const dir = s === 'lorbit' ? -0.18 : s === 'rorbit' ? 0.18 : 0;
    const size = 14;
    const idleCol = s === 'saucer' ? GOLD : s.includes('ramp') ? LIME : PINK;
    const col = st.on ? st.col : idleCol;
    const a = st.on ? st.a : 0.72 + 0.12 * Math.sin(G.time * 2 + x);
    ctx.save();
    ctx.translate(x, y + HUD + 30);
    ctx.rotate(dir);
    const tri = (k, oy) => { ctx.beginPath(); ctx.moveTo(0, -size * 1.5 * k + (oy || 0)); ctx.lineTo(size * 1.2 * k, size * 0.9 * k + (oy || 0)); ctx.lineTo(-size * 1.2 * k, size * 0.9 * k + (oy || 0)); ctx.closePath(); };
    // light spill on the deck
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(col, 0, 0, size * 3.2, (st.on ? 0.55 : 0.28) * a); ctx.restore();
    // recessed shadow + bezel
    tri(1.25, 3); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
    tri(1.22); ctx.fillStyle = v5MetalGrad(ctx, 0, -size * 1.8, 0, size * 1.2, V5_CHROME); ctx.fill();
    tri(1.08); ctx.fillStyle = '#060608'; ctx.fill();
    // acrylic lens
    tri(0.92);
    const lg = ctx.createLinearGradient(0, -size * 1.4, 0, size * 0.9);
    lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.25, col); lg.addColorStop(1, col);
    ctx.globalAlpha = a; ctx.fillStyle = lg; ctx.fill();
    ctx.globalAlpha = 1;
    // inner glow core
    tri(0.55, size * 0.15); ctx.fillStyle = st.on ? 'rgba(255,255,255,0.85)' : hexA(col, 0.55); ctx.fill();
    // glass gloss
    ctx.save(); tri(0.92); ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.moveTo(-size, -size * 0.2); ctx.lineTo(size * 0.2, -size * 1.4); ctx.lineTo(size * 0.55, -size * 1.4); ctx.lineTo(-size * 0.6, size * 0.2); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; tri(0.92); ctx.stroke();
    ctx.restore();
  }
};

// ---- dynamic: tinted acrylic ramp channels with twin chrome rails and entrance gates
drawAcrylicRamps = function () {
  const ramp = (path, col) => {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const tr = (ox, oy) => { ctx.beginPath(); path.forEach(([x, y], i) => { const yy = y + HUD + (oy || 0); const xx = x + (ox || 0); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }); };
    // cast shadow
    ctx.globalAlpha = 0.45; ctx.strokeStyle = '#000'; ctx.lineWidth = 38; tr(8, 12); ctx.stroke();
    // dark channel base
    ctx.globalAlpha = 0.55; ctx.strokeStyle = '#05040a'; ctx.lineWidth = 30; tr(0, 0); ctx.stroke();
    // tinted glass
    ctx.globalAlpha = 0.42; ctx.strokeStyle = col; ctx.lineWidth = 26; tr(0, 0); ctx.stroke();
    ctx.globalAlpha = 0.22; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 12; tr(-3, -2); ctx.stroke();
    ctx.globalAlpha = 0.35; ctx.strokeStyle = col; ctx.lineWidth = 3; tr(0, 0); ctx.stroke();
    // twin chrome rails
    ctx.globalAlpha = 1;
    for (const off of [-12, 12]) {
      ctx.strokeStyle = '#0a0b0d'; ctx.lineWidth = 6.4; tr(off, 0); ctx.stroke();
      ctx.strokeStyle = '#7c848d'; ctx.lineWidth = 4.6; tr(off, 0); ctx.stroke();
      ctx.strokeStyle = '#f7fafc'; ctx.lineWidth = 1.6; tr(off - 1.2, -1.2); ctx.stroke();
      ctx.strokeStyle = hexA(col, 0.55); ctx.lineWidth = 1; tr(off + 1.4, 1.4); ctx.stroke();
    }
    // entrance gate at the bottom of the ramp
    const [ex, ey] = path[path.length - 1];
    ctx.save(); ctx.translate(ex, ey + HUD);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(-17, 1, 34, 7);
    ctx.fillStyle = v5MetalGrad(ctx, 0, -4, 0, 4, V5_CHROME); v5RR(ctx, -17, -4, 34, 7, 3); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    ctx.restore();
  };
  ramp(RAMP_L, '#3fd0c9'); // right ramp removed: the lazy river is the only ramp
};

// ---- dynamic: ball save insert (kept between the flippers, clear of Overdrive)
drawBallSaveLamp = function () {
  if (!(G.mode === 'play' || G.mode === 'paused') || G.acid || G.ballSave <= 0) return;
  const warn = G.ballSave <= 3, t = G.time;
  const blink = warn ? (Math.sin(t * (G.ballSave < 1.5 ? 30 : 20)) > 0 ? 1 : 0.15) : 0.95;
  const x = 280, y = 936 + HUD, col = warn ? DANGER : LIME;
  ctx.save();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(col, x, y, warn ? 64 : 48, 0.5 * blink); ctx.restore();
  // bezel
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; v5RR(ctx, x - 66, y - 15, 132, 32, 15); ctx.fill();
  ctx.fillStyle = v5MetalGrad(ctx, x, y - 18, x, y + 18, V5_CHROME); v5RR(ctx, x - 66, y - 17, 132, 32, 16); ctx.fill();
  ctx.globalAlpha = blink;
  const lg = ctx.createLinearGradient(0, y - 14, 0, y + 12);
  lg.addColorStop(0, warn ? '#ffd2cc' : '#f4ffb8'); lg.addColorStop(0.4, col); lg.addColorStop(1, warn ? '#8a1a10' : '#5f7a00');
  ctx.fillStyle = lg; v5RR(ctx, x - 62, y - 13, 124, 24, 12); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; v5RR(ctx, x - 56, y - 11, 112, 6, 3); ctx.fill();
  ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0a0c04';
  ctx.fillText(warn ? 'BALL SAVE ' + Math.ceil(G.ballSave) : 'BALL SAVE', x, y);
  ctx.restore();
};

// ---- dynamic: Overdrive meter on the lower centre apron, below the flippers
OD_BTN.x = 196; OD_BTN.y = 1046; OD_BTN.w = 168; OD_BTN.h = 30;
drawOverdriveMeter = function () {
  if (G.acid || !(G.mode === 'play' || G.mode === 'paused')) return;
  const r = OD_BTN, x = r.x, y = r.y + HUD, w = r.w, h = r.h;
  const ready = !OD.active && OD.meter >= 100;
  const frac = OD.active ? clamp(OD.t / OD.dur, 0, 1) : OD.meter / 100;
  const col = OD.active ? '#c77dff' : ready ? GOLD : LIME;
  ctx.save();
  if (ready || OD.active) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(col, x + w / 2, y + h / 2, 90, 0.35 + 0.2 * Math.abs(Math.sin(G.time * 6))); ctx.restore(); }
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; v5RR(ctx, x - 3, y - 1, w + 8, h + 7, 8); ctx.fill();
  ctx.fillStyle = v5MetalGrad(ctx, x, y - 4, x, y + h + 4, V5_CHROME); v5RR(ctx, x - 4, y - 4, w + 8, h + 8, 8); ctx.fill();
  ctx.fillStyle = '#07070a'; v5RR(ctx, x, y, w, h, 5); ctx.fill();
  // segmented fill
  ctx.save(); v5RR(ctx, x, y, w, h, 5); ctx.clip();
  const fg = ctx.createLinearGradient(x, y, x, y + h);
  fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.25, col); fg.addColorStop(1, OD.active ? '#5a1f8a' : ready ? '#9a6a00' : '#5f7a00');
  ctx.fillStyle = fg; ctx.globalAlpha = 0.92; ctx.fillRect(x + 2, y + 2, (w - 4) * frac, h - 4);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (let k = 1; k < 10; k++) ctx.fillRect(x + (w * k) / 10 - 1, y, 2, h);
  ctx.restore();
  ctx.strokeStyle = ready ? GOLD : OD.active ? '#e2c2ff' : 'rgba(204,255,0,0.6)'; ctx.lineWidth = 1.4; v5RR(ctx, x, y, w, h, 5); ctx.stroke();
  ctx.font = '12px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const label = OD.active ? 'FULL MOON ' + Math.ceil(OD.t) : ready ? 'FULL MOON READY' : 'FULL MOON ' + Math.floor(OD.meter) + '%';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(label, x + w / 2, y + h / 2 + 1);
  ctx.fillStyle = '#ffffff'; ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
};

// ---- top HUD: arcade backbox bezel
const _drawHUDV4 = drawHUD;
drawHUD = function () {
  _drawHUDV4();
  const ci = hudPortrait();
  ctx.save();
  // brushed dark metal backbox frame around the whole HUD
  ctx.fillStyle = v5MetalGrad(ctx, 0, 0, 0, 10, V5_GUNMETAL); ctx.fillRect(0, 0, LW, 8);
  ctx.fillStyle = v5MetalGrad(ctx, 0, 0, 10, 0, V5_GUNMETAL); ctx.fillRect(0, 0, 8, HUD);
  ctx.fillStyle = v5MetalGrad(ctx, LW - 10, 0, LW, 0, V5_GUNMETAL); ctx.fillRect(LW - 8, 0, 8, HUD);
  [[6, 6], [LW - 6, 6], [6, HUD - 12], [LW - 6, HUD - 12]].forEach(([x, y]) => v5Bolt(ctx, x, y, 3.2));
  // portrait frame: chrome + glowing crew colour border
  const pc = CHARS[ci].color;
  ctx.strokeStyle = v5MetalGrad(ctx, 8, 8, 156, 156, V5_CHROME); ctx.lineWidth = 5; ctx.strokeRect(9, 9, 146, 146);
  ctx.strokeStyle = pc; ctx.lineWidth = 2.5;
  if (!headless) { ctx.shadowColor = pc; ctx.shadowBlur = 0; }
  ctx.strokeRect(13, 13, 138, 138); ctx.shadowBlur = 0;
  // DMD glass: dark bezel + diagonal reflection
  ctx.strokeStyle = v5MetalGrad(ctx, 160, 8, 160, 156, V5_CHROME); ctx.lineWidth = 4; ctx.strokeRect(162, 10, LW - 164 - 10, 144);
  ctx.save();
  ctx.beginPath(); ctx.rect(164, 12, LW - 176, 140); ctx.clip();
  ctx.globalAlpha = 0.07; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(200, 12); ctx.lineTo(270, 12); ctx.lineTo(200, 152); ctx.lineTo(150, 152); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(290, 12); ctx.lineTo(312, 12); ctx.lineTo(242, 152); ctx.lineTo(226, 152); ctx.closePath(); ctx.fill();
  ctx.restore();
  // neon rim accent along the bottom edge of the backbox
  const rim = ctx.createLinearGradient(0, 0, LW, 0); rim.addColorStop(0, LIME); rim.addColorStop(0.5, '#f4ffb0'); rim.addColorStop(1, PINK);
  ctx.fillStyle = rim; ctx.fillRect(0, HUD - 5, LW, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(0, HUD - 5, LW, 1);
  ctx.restore();
};

// ---- title screen: arcade backglass
function v5GlassPanel(x, y, w, h, r, accent) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; v5RR(ctx, x + 3, y + 5, w, h, r); ctx.fill();
  const g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, 'rgba(16,10,28,0.82)'); g.addColorStop(1, 'rgba(5,3,10,0.88)');
  ctx.fillStyle = g; v5RR(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = accent || 'rgba(204,255,0,0.55)'; ctx.lineWidth = 1.6; v5RR(ctx, x, y, w, h, r); ctx.stroke();
  ctx.save(); v5RR(ctx, x, y, w, h, r); ctx.clip();
  const sh = ctx.createLinearGradient(x, y, x + w * 0.4, y + h); sh.addColorStop(0, 'rgba(255,255,255,0.08)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sh; ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.restore();
}
function drawKroccoTitleArt(g) {
  // Title lockup + Ogbe's own blue Krocco, drawn over the rainy-swamp backglass.
  const t = G.time;
  g.save();
  const vg = g.createLinearGradient(0, HUD, 0, HUD + 330);
  vg.addColorStop(0, 'rgba(2,12,12,0.55)'); vg.addColorStop(1, 'rgba(2,12,12,0.15)');
  g.fillStyle = vg; g.fillRect(0, HUD, LW, 330);
  // soft glow behind the character
  const og = IMG.ogbe;
  const bob = Math.sin(t * 1.6) * 4;
  if (og) {
    const h = 250, w = h * og.width / og.height;
    const cx = LW / 2 + 150, cy = HUD + 200 + bob;
    g.save(); g.globalCompositeOperation = 'lighter'; glowAt(CYAN, cx, cy - 10, 190, 0.28 + 0.05 * Math.sin(t * 2)); glowAt(PINK, cx + 30, cy - 30, 90, 0.18); g.restore();
    g.save(); g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowBlur = 26; g.shadowOffsetY = 10;
    g.drawImage(og, cx - w / 2, cy - h / 2, w, h); g.restore();
  }
  // wordmark
  g.save();
  g.translate(172, HUD + 118 + bob * 0.3); g.rotate(-0.05);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '78px ' + FONT;
  g.lineJoin = 'round';
  g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 18; g.shadowOffsetY = 6;
  g.lineWidth = 14; g.strokeStyle = '#06231c'; g.strokeText('KROCCO', 0, 0);
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  const tg = g.createLinearGradient(0, -46, 0, 46); tg.addColorStop(0, '#f4ffd0'); tg.addColorStop(0.5, LIME); tg.addColorStop(1, '#4fae3a');
  g.fillStyle = tg; g.fillText('KROCCO', 0, 0);
  g.font = '44px ' + FONT;
  g.lineWidth = 10; g.strokeStyle = '#06231c'; g.strokeText('PINBALL', 0, 62);
  g.fillStyle = '#ffe08a'; g.fillText('PINBALL', 0, 62);
  g.font = '26px ' + FONT;
  g.lineWidth = 7; g.strokeStyle = '#06231c'; g.strokeText('by Ogbe', 0, 108);
  g.fillStyle = '#ffffff'; g.fillText('by Ogbe', 0, 108);
  g.restore();
  g.restore();
}
drawTitle = function () {
  ctx.save();
  if (IMG.backglass) ctx.drawImage(IMG.backglass, 0, HUD, LW, TH);
  else { ctx.fillStyle = '#04120f'; ctx.fillRect(0, HUD, LW, TH); }
  const vg = ctx.createRadialGradient(LW / 2, HUD + 420, 80, LW / 2, HUD + 520, 760);
  vg.addColorStop(0, 'rgba(2,10,10,0.30)'); vg.addColorStop(0.6, 'rgba(2,10,10,0.55)'); vg.addColorStop(1, 'rgba(1,6,6,0.86)');
  ctx.fillStyle = vg; ctx.fillRect(0, HUD, LW, TH);
  drawKroccoTitleArt(ctx);
  ctx.restore();
  drawTitleV3();
  ctx.save();
  ctx.fillStyle = v5MetalGrad(ctx, 0, 0, 12, 0, V5_GUNMETAL); ctx.fillRect(0, HUD, 10, TH);
  ctx.fillStyle = v5MetalGrad(ctx, LW - 12, 0, LW, 0, V5_GUNMETAL); ctx.fillRect(LW - 10, HUD, 10, TH);
  ctx.fillStyle = 'rgba(185,242,106,0.7)'; ctx.fillRect(4, HUD, 1.4, TH);
  ctx.fillStyle = 'rgba(255,138,61,0.7)'; ctx.fillRect(LW - 6, HUD, 1.4, TH);
  ctx.fillStyle = v5MetalGrad(ctx, 0, LH - 12, 0, LH, V5_CHROME); ctx.fillRect(0, LH - 10, LW, 10);
  ctx.restore();
};
drawTitleV3 = function () {
  ctx.save();
  v5GlassPanel(26, CREW_Y - 30, LW - 52, 184, 12, 'rgba(204,255,0,0.45)');
  drawCrewSelector();
  drawPlayBtn();
  drawSmallBtn(TITLE_HS_BTN, 'HIGH SCORES', true);
  drawSmallBtn(TITLE_RULES_BTN, 'HOW TO PLAY', false);
  v5GlassPanel(30, HUD + 610, LW - 60, 146, 10, 'rgba(255,197,49,0.55)');
  drawDailyPanel(HUD + 632, false);
  // crew lineup on a lit stage strip
  const sg = ctx.createLinearGradient(0, HUD + 770, 0, HUD + 940); sg.addColorStop(0, 'rgba(4,2,10,0)'); sg.addColorStop(0.4, 'rgba(4,2,10,0.55)'); sg.addColorStop(1, 'rgba(4,2,10,0.2)');
  ctx.fillStyle = sg; ctx.fillRect(10, HUD + 770, LW - 20, 180);
  for (let k = 0; k < 5; k++) {
    const img = IMG['cut' + k]; if (!img) continue;
    const on = k === CREW.sel;
    if (on) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(CHARS[k].color, 10 + k * 116 + 73, HUD + 850 + (k % 2) * 12, 90, 0.45); ctx.restore(); }
    ctx.save(); ctx.globalAlpha = on ? 1 : 0.62; ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 4; ctx.drawImage(img, 10 + k * 116, HUD + 778 + (k % 2) * 12, 146, 146); ctx.restore();
  }
  if (CHAL.on) drawPill('CHALLENGE FROM ' + challengeBy() + ' · BEAT ' + fmt(CHAL.score), LW / 2, HUD + 436, PINK, 520);
  ctx.restore();
};
drawPlayBtn = function () {
  const r = PLAY_BTN, pulse = 0.55 + 0.45 * Math.sin(G.time * 3.2);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; v5RR(ctx, r.x + 3, r.y + 6, r.w, r.h, 10); ctx.fill();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, '#f2ff9a'); g.addColorStop(0.45, LIME); g.addColorStop(1, '#6f9400');
  ctx.fillStyle = g; v5RR(ctx, r.x, r.y, r.w, r.h, 10); ctx.fill();
  ctx.strokeStyle = '#f7ffd0'; ctx.lineWidth = 3;
  if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
  v5RR(ctx, r.x, r.y, r.w, r.h, 10); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; v5RR(ctx, r.x + 8, r.y + 5, r.w - 16, r.h * 0.32, 6); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0a0e02'; ctx.font = '38px ' + FONT;
  ctx.fillText('PLAY', r.x + r.w / 2, r.y + r.h / 2 + 2);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
};
drawSmallBtn = function (r, label, primary) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; v5RR(ctx, r.x + 2, r.y + 4, r.w, r.h, 8); ctx.fill();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, 'rgba(30,22,46,0.95)'); g.addColorStop(1, 'rgba(8,5,14,0.95)');
  ctx.fillStyle = g; v5RR(ctx, r.x, r.y, r.w, r.h, 8); ctx.fill();
  ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 0; }
  v5RR(ctx, r.x, r.y, r.w, r.h, 8); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = LIME; fitFont(ctx, label, 22, r.w - 18); ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
};

// ====================================================================
// KROCCO REDESIGN: its own swamp machine layout
// ====================================================================
const KP_LAYOUT = { river: null, log: { x: 292, y: 560, ang: 0, vel: 0, flash: 0, spins: 0, cool: 0 }, mouth: { open: 0, chomp: 0 }, upper: null };
function kpSeg(ax, ay, bx, by, o = {}) {
  const s = Object.assign({ type: 'seg', ax, ay, bx, by, r: 3, e: 0.45, f: 0.06, kind: 'wall', draw: 'rail', on: true, cool: 0 }, o);
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); s.len = L; s.tx = dx / L; s.ty = dy / L;
  if (o.blockSide) { let nx = -s.ty, ny = s.tx; const [px, py] = o.blockSide; if ((px - ax) * nx + (py - ay) * ny < 0) { nx = -nx; ny = -ny; } s.nx = nx; s.ny = ny; s.oneWay = true; }
  T.segs.push(s); return s;
}
function kpPoly(pts, o) { const out = []; for (let i = 0; i < pts.length - 1; i++) out.push(kpSeg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], o)); return out; }
function kpNear(s, ax, ay, bx, by) { const e = 1.5; return (Math.abs(s.ax - ax) < e && Math.abs(s.ay - ay) < e && Math.abs(s.bx - bx) < e && Math.abs(s.by - by) < e) || (Math.abs(s.ax - bx) < e && Math.abs(s.ay - by) < e && Math.abs(s.bx - ax) < e && Math.abs(s.by - ay) < e); }
function reshapeKrocco() {
  // --- remove the mirrored right ramp (entrance funnel) : the right side becomes the croc mouth
  for (const s of T.segs) {
    if (kpNear(s, 392, 548, 392, 492) || kpNear(s, 442, 548, 442, 492) || kpNear(s, 392, 492, 417, 466) || kpNear(s, 417, 466, 442, 492)) s.on = false, s.draw = 'none', s.gone = true;
    // top lane dividers move to a staggered KROCCO lane bank on the upper right
    if (s.draw === 'post' && Math.abs(s.ay - 96) < 1 && Math.abs(s.by - 140) < 1) s.on = false, s.draw = 'none', s.gone = true;
  }
  T.segs = T.segs.filter(s => !s.gone);
  // staggered lane bank: dividers between lanes, lanes step down to the right
  KP_LAYOUT.lanes = [
    { x: 318, top: 150, bot: 196 },
    { x: 372, top: 162, bot: 208 },
    { x: 426, top: 176, bot: 222 },
    { x: 478, top: 192, bot: 238 },
  ];
  const dv = [292, 345, 399, 452, 500];
  dv.forEach((x, i) => { const top = 146 + i * 13, bot = top + 52; kpSeg(x, top, x, bot, { r: 4, draw: 'reed' }); });
  LANES.length = 0; KP_LAYOUT.lanes.forEach(l => LANES.push(l.x));

  // --- lily-pad bumper cluster: four pads on the upper LEFT
  const pads = [[150, 214], [236, 206], [146, 306], [234, 300]];
  pads.forEach(([x, y], i) => { const b = T.bumpers[i]; if (b) { b.x = x; b.y = y; b.r = 25; } else T.bumpers.push(Object.assign({}, T.bumpers[0], { x, y, r: 25, idx: i })); });
  T.bumpers.forEach((b, i) => b.idx = i);

  // --- lazy river ramp: enters at the left ramp, floats up, drifts across the top and spills out by the right inlane
  const river = [[143, 505], [138, 440], [122, 372], [104, 300], [100, 226], [118, 160], [164, 118], [236, 92], [320, 84], [404, 92], [470, 122], [508, 176], [520, 250], [516, 340], [508, 440], [500, 540], [494, 640], [488, 740], [484, 800]];
  RAMP_L.length = 0; river.forEach(p => RAMP_L.push(p));
  KP_LAYOUT.river = river;

  // --- croc-mouth saucer on the right, mouth opens toward the lower left
  SAUCER.x = 414; SAUCER.y = 470; SAUCER.r = 18;
  SHOT_POS.saucer = [414, 520]; SHOT_POS.lramp = [143, 585]; SHOT_POS.rramp = [292, 610];
  SHOT_NAME.lorbit = 'REED RUN'; SHOT_NAME.rorbit = 'MANGROVE RUN'; SHOT_NAME.lramp = 'LAZY RIVER'; SHOT_NAME.rramp = 'LOG ROLL'; SHOT_NAME.saucer = 'CROC MOUTH';

  // --- KROC drop targets: a diagonal bank on the right wall facing the left flipper
  T.drops.forEach((d, i) => { d.ax = d.bx = 522; });
  // snap standups move to the left wall
  T.punches.forEach(p => { p.ax = p.bx = 36; });

  // --- upper flipper moves to the LEFT side, fires across at the lily pads and the river entrance
  if (T.mini) {
    const f = T.mini; f.side = 0; f.px = 92; f.py = 470; f.len = 46; f.r0 = 9; f.r1 = 5.5;
    f.rest = 0.62; f.up = -0.5; f.a = f.rest; f.upperLeft = true;
  }
  KP_LAYOUT.upper = T.mini;
  KP_LAYOUT.logSeg = kpSeg(252, 548, 334, 572, { r: 9, e: 0.55, kind: 'log', draw: 'none' });
}

function kpLogSensor(b, px, py) {
  const L = KP_LAYOUT.log; if (!L || !KP_LAYOUT.lanes) return;
  const d = Math.hypot(b.x - L.x, b.y - L.y);
  if (d < 40 && L.cool <= 0 && Math.hypot(b.vx, b.vy) > 150) {
    L.cool = 0.35; L.flash = 1; L.vel = Math.min(30, L.vel + 9 + Math.hypot(b.vx, b.vy) / 250); L.spins++;
    Audio.S.spin(L.spins % 4);
    addScore(15000 + Math.min(L.spins, 20) * 1000, L.x, L.y - 30, 'LOG ROLL');
    shotMade('rramp', b);
  }
}
function kpLogUpdate(dt) {
  const L = KP_LAYOUT.log; if (!L) return;
  L.ang += L.vel * dt; L.vel *= Math.pow(0.35, dt); if (L.cool > 0) L.cool -= dt; if (L.flash > 0) L.flash = Math.max(0, L.flash - dt * 3);
}

function kpCover(x, y, rx, ry) { // repaint the playfield art over leftovers of the old layout
  if (!staticLayer) return;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(x, y + HUD, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
  ctx.drawImage(staticLayer, 0, HUD, LW, TH);
  ctx.restore();
  // the static layer already contains the old art, so paint from the source image instead
  if (IMG.playfield) {
    ctx.save(); ctx.beginPath(); ctx.ellipse(x, y + HUD, rx * 0.82, ry * 0.82, 0, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(IMG.playfield, 0, HUD, LW, TH);
    ctx.fillStyle = 'rgba(6,2,14,0.16)'; ctx.fillRect(x - rx, y + HUD - ry, rx * 2, ry * 2);
    ctx.restore();
  }
}
function kpLabel(t, x, y, rot = 0, c = '#d9f7c8', s = 11) { if (G.mode === 'play' && !G.acid && t !== 'SUPER JACKPOT' && t !== 'LOCK' && t !== 'START MODE' && t !== 'BALL SAVE') return;
  ctx.save(); ctx.translate(x, y + HUD); ctx.rotate(rot);
  ctx.font = `${s + 1}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(t).width;
  ctx.fillStyle = 'rgba(6,22,18,0.86)'; ctx.beginPath(); ctx.roundRect(-tw / 2 - 7, -s * 0.85, tw + 14, s * 1.7, 6); ctx.fill();
  ctx.strokeStyle = c; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1;
  ctx.fillStyle = c; ctx.fillText(t, 0, 0.5); ctx.restore();
}
function kpDrawMouth(t) {
  const M = KP_LAYOUT.mouth, x = SAUCER.x, y = SAUCER.y + HUD;
  const held = G.balls.some(b => b.state === 'held');
  const lit = G.lockLit || G.modeLit || G.superLit;
  const open = held ? 0.05 : 0.55 + 0.12 * Math.sin(t * 2.2) + (lit ? 0.2 : 0);
  ctx.save(); ctx.translate(x, y); ctx.rotate(2.35); // mouth faces down-left toward the flippers
  if (lit && !headless) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(G.superLit ? GOLD : LIME, 0, 0, 70, 0.45 + 0.15 * Math.sin(t * 8)); ctx.restore(); }
  // head
  const hg = ctx.createRadialGradient(-8, -6, 4, 0, 0, 52);
  hg.addColorStop(0, '#7fb35a'); hg.addColorStop(0.7, '#4d7f3c'); hg.addColorStop(1, '#2b4f28');
  ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(-6, 0, 50, 38, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1b3318'; ctx.lineWidth = 3; ctx.stroke();
  // snout
  ctx.fillStyle = '#5d9447'; ctx.beginPath(); ctx.ellipse(26, 0, 34, 24, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // jaws
  for (const sgn of [-1, 1]) {
    ctx.save(); ctx.rotate(sgn * open * 0.55);
    ctx.fillStyle = '#6aa650'; ctx.beginPath(); ctx.moveTo(4, 0); ctx.quadraticCurveTo(40, sgn * 4, 66, sgn * 9); ctx.quadraticCurveTo(40, sgn * 22, 2, sgn * 17); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#1b3318'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#f4f1dc';
    for (let k = 0; k < 5; k++) { const tx = 14 + k * 10; ctx.beginPath(); ctx.moveTo(tx, sgn * 3); ctx.lineTo(tx + 4, sgn * 10); ctx.lineTo(tx + 8, sgn * 3); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  // dark throat
  ctx.fillStyle = held ? '#050202' : '#1a0708'; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(62, -open * 16); ctx.lineTo(62, open * 16); ctx.closePath(); ctx.fill();
  // eyes on top of the head
  for (const ey of [-20, 20]) { ctx.fillStyle = '#d8e88a'; ctx.beginPath(); ctx.arc(-22, ey, 9, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.beginPath(); ctx.ellipse(-20, ey, 2.5, 6, 0, 0, 7); ctx.fill(); }
  ctx.restore();
  const txt = G.superLit ? 'SUPER JACKPOT' : G.lockLit ? 'LOCK' : G.modeLit ? 'START MODE' : 'CROC MOUTH';
  kpLabel(txt, x + 8, SAUCER.y + 58, 0, lit ? LIME : '#d9f7c8', 11);
}
function kpDrawLog(t) {
  const L = KP_LAYOUT.log, x = L.x, y = L.y + HUD;
  ctx.save(); ctx.translate(x, y); ctx.rotate(0.28);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.roundRect(-50, -12, 104, 32, 14); ctx.fill();
  const g = ctx.createLinearGradient(0, -16, 0, 16);
  g.addColorStop(0, '#a8743f'); g.addColorStop(0.5, '#7a4e26'); g.addColorStop(1, '#4a2c14');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-52, -16, 104, 32, 15); ctx.fill();
  ctx.strokeStyle = '#2e1a0b'; ctx.lineWidth = 2.5; ctx.stroke();
  // rolling stripes
  ctx.save(); ctx.beginPath(); ctx.roundRect(-52, -16, 104, 32, 15); ctx.clip();
  ctx.strokeStyle = 'rgba(40,22,8,0.55)'; ctx.lineWidth = 3;
  for (let k = -3; k <= 3; k++) { const sx = ((k * 26 + (L.ang * 14) % 26) ); ctx.beginPath(); ctx.moveTo(sx, -16); ctx.lineTo(sx + 8, 16); ctx.stroke(); }
  ctx.restore();
  // end rings
  ctx.fillStyle = '#c9965a'; ctx.beginPath(); ctx.ellipse(50, 0, 6, 15, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#5a3518'; ctx.lineWidth = 1.5; ctx.stroke();
  if (L.flash > 0 && !headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(GOLD, 0, 0, 60, L.flash * 0.6); }
  ctx.restore();
  kpLabel('LOG ROLL', x, L.y + 34, 0, '#ffd98a', 10);
}
function kpDrawFeatures() {
  if (G.acid || !KP_LAYOUT.lanes) return;
  const t = G.time;
  // hide leftovers of the old layout: center saucer + hex, old labels, old lane plates
  kpCover(280, 556, 62, 50);
  kpCover(470, 512, 30, 14);
  kpCover(143, 566, 46, 16); kpCover(417, 566, 50, 16); kpCover(280, 385, 44, 15);
  kpCover(55, 700, 16, 46); kpCover(505, 750, 16, 50);
  [182, 247, 312, 377].forEach(x => kpCover(x, 165, 17, 17));
  kpCover(452, 500, 34, 16);
  kpCover(372, 512, 40, 14);
  kpDrawLog(t);
  kpDrawMouth(t);
  kpLabel('LAZY RIVER', 150, 566, 0, '#8ff0ea', 11);
  kpLabel('LILY PADS', 192, 372, 0, '#d9f7c8', 10);
  kpLabel('SNAP', 58, 690, -Math.PI / 2, '#ffd0a8', 10);
  kpLabel('K R O C', 500, 740, -Math.PI / 2, '#d9f7c8', 10);
}

// ====================================================================
// KROCCO REDESIGN: HUD as a carved swamp-wood sign, portrait on the right
// ====================================================================
function kpWoodPanel(x, y, w, h, r) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(x + 2, y + 5, w, h, r); ctx.fill();
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#8a5a30'); g.addColorStop(0.12, '#6e4524'); g.addColorStop(0.5, '#5a371b'); g.addColorStop(1, '#3d2410');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.clip();
  ctx.strokeStyle = 'rgba(40,20,8,0.35)'; ctx.lineWidth = 1.5;
  for (let k = 0; k < 7; k++) { const yy = y + 8 + k * (h / 7); ctx.beginPath(); ctx.moveTo(x, yy); for (let xx = x; xx < x + w; xx += 24) ctx.lineTo(xx + 24, yy + Math.sin(xx * 0.05 + k) * 2.2); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, r); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,170,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x + 5, y + 5, w - 10, h - 10, r - 3); ctx.stroke();
  // pegs
  ctx.fillStyle = '#e8c98a';
  [[x + 12, y + 12], [x + w - 12, y + 12], [x + 12, y + h - 12], [x + w - 12, y + h - 12]].forEach(([px, py]) => { ctx.beginPath(); ctx.arc(px, py, 3, 0, 7); ctx.fill(); });
  ctx.restore();
}
drawHUD = function () {
  const t = G.time;
  const bgKey = (IMG.backglass && IMG.backglass.src) ? IMG.backglass.src.slice(-24) : 'def';
  if (typeof KP6 !== 'undefined' && (!KP6.hudCache || KP6.hudCacheKey !== bgKey)) {
    const hc = document.createElement('canvas'); hc.width = LW; hc.height = HUD;
    const hx = hc.getContext('2d');
    const bg = hx.createLinearGradient(0, 0, 0, HUD);
    bg.addColorStop(0, '#06201f'); bg.addColorStop(1, '#03110f');
    hx.fillStyle = bg; hx.fillRect(0, 0, LW, HUD);
    if (IMG.backglass) { hx.save(); hx.globalAlpha = 0.28; hx.drawImage(IMG.backglass, 0, 0, LW, HUD); hx.restore(); }
    const g = hx.createLinearGradient(10, 10, 10, 160);
    g.addColorStop(0, '#8a5a30'); g.addColorStop(0.12, '#6e4524'); g.addColorStop(0.5, '#5a371b'); g.addColorStop(1, '#3d2410');
    hx.fillStyle = g; hx.beginPath(); hx.roundRect(10, 10, 424, 150, 16); hx.fill();
    hx.strokeStyle = '#c9a15a'; hx.lineWidth = 3; hx.beginPath(); hx.roundRect(11.5, 11.5, 421, 147, 16); hx.stroke();
    hx.fillStyle = '#e8c98a';
    [[22, 22], [422, 22], [22, 148], [422, 148]].forEach(([px, py]) => { hx.beginPath(); hx.arc(px, py, 3, 0, 7); hx.fill(); });
    KP6.hudCache = hc; KP6.hudCacheKey = bgKey;
  }
  if (typeof KP6 !== 'undefined' && KP6.hudCache) ctx.drawImage(KP6.hudCache, 0, 0, LW, HUD);
  else kpWoodPanel(10, 10, 424, 150, 16);
  ctx.textBaseline = 'alphabetic';
  const playing = G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused';
  if (playing) {
    ctx.textAlign = 'center';
    const sc = fmt(G.score);
    fitFont(ctx, sc, 62, 390); ctx.lineJoin = 'round';
    ctx.lineWidth = 8; ctx.strokeStyle = '#1d0f05'; ctx.strokeText(sc, 222, 80);
    const sg = ctx.createLinearGradient(0, 30, 0, 84); sg.addColorStop(0, '#fff7d6'); sg.addColorStop(0.55, '#ffd36b'); sg.addColorStop(1, '#f09a2a');
    ctx.fillStyle = sg; ctx.fillText(sc, 222, 80);
    // ball lily pads
    for (let i = 0; i < G.ballsPerGame; i++) {
      const px = 34 + i * 26, py = 32, on = i >= G.ballNum - 1;
      ctx.fillStyle = on ? '#7ccf5a' : '#2d4a2a'; ctx.beginPath(); ctx.arc(px, py, 9, 0.45, Math.PI * 2 + 0.1); ctx.lineTo(px, py); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1d0f05'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.textAlign = 'left'; ctx.font = `16px ${FONT}`; ctx.fillStyle = '#f6e7bf';
    ctx.fillText(`BALL ${G.ballNum}/${G.ballsPerGame}${G.extra ? ' +' + G.extra : ''}`, 34 + G.ballsPerGame * 26 + 4, 38);
    ctx.textAlign = 'right'; ctx.font = `16px ${FONT}`; ctx.fillStyle = G.level > 1 ? '#ffe08a' : '#f6e7bf';
    ctx.fillText(`LEVEL ${G.level} · ${mult().toFixed(mult() % 1 ? 2 : 0).replace(/\.?0+$/, '')}X`, 414, 38);
    // flies + status
    ctx.textAlign = 'left';
    if (IMG.rock) ctx.drawImage(IMG.rock, 26, 96, 22, 22);
    ctx.font = `18px ${FONT}`; ctx.fillStyle = '#b9f26a'; ctx.fillText(`${fmt(G.jrok)} FLIES`, 52, 114);
    let line = '', col = '#f6e7bf', bar = -1;
    if (G.md) { line = `${CHARS[G.md.id].mode}  ${G.md.prog}/${G.md.goal}`; col = CHARS[G.md.id].color; bar = G.md.t / MODE_TIME[G.md.id]; }
    else if (G.wizard) { line = `CROWN OF THE LAGOON ${Math.ceil(G.wizT)}`; col = GOLD; bar = G.wizT / 60; }
    else if (G.multiball) { line = `FIREFLY JACKPOT ${fmt(G.jackpot * mult())}`; col = '#b9f26a'; }
    else if (G.lockLit) { line = 'LOCK LIT: FEED THE CROC MOUTH'; col = '#b9f26a'; }
    else if (G.modeLit) { line = `${CHARS[G.litChar].mode} LIT AT THE CROC MOUTH`; col = CHARS[G.litChar].color; }
    else line = `JACKPOT POT ${fmt(G.jackpot)} · LOCKS ${G.locks}/2`;
    ctx.textAlign = 'right'; fitFont(ctx, line, 15, 250); ctx.fillStyle = col; ctx.fillText(line, 414, 114);
    if (bar >= 0) { ctx.fillStyle = 'rgba(20,10,4,0.7)'; ctx.fillRect(26, 124, 388, 7); ctx.fillStyle = col; ctx.fillRect(26, 124, 388 * clamp(bar, 0, 1), 7); }
    else { ctx.textAlign = 'left'; ctx.font = `13px ${FONT}`; ctx.fillStyle = '#d8c59a'; ctx.fillText(G.pipes.gold || G.pipes.diamond ? `LILIES: ${G.pipes.gold ? 'GOLD 1.75X' : ''} ${G.pipes.diamond ? 'DIAMOND 2.5X' : ''}` : 'MOON RISE. SWAMP CALM.', 26, 140); }
  } else {
    ctx.textAlign = 'center';
    ctx.font = `40px ${FONT}`; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1d0f05'; ctx.strokeText('KROCCO PINBALL', 222, 70);
    ctx.fillStyle = '#ffd36b'; ctx.fillText('KROCCO PINBALL', 222, 70);
    ctx.font = `20px ${FONT}`; ctx.fillStyle = '#f6e7bf'; ctx.fillText('BY OGBE', 222, 98);
    ctx.font = `15px ${FONT}`; ctx.fillStyle = '#d8c59a'; ctx.fillText(G.lastScore ? `LAST SCORE ${fmt(G.lastScore)}` : `HIGH SCORE ${fmt(bestScore())}`, 222, 128);
  }
  // event overlay on the sign (replaces the dot-matrix panel)
  let title = '', sub = '', col = LIME;
  if (DMD.ev && playing) { title = DMD.ev.title; sub = DMD.ev.sub; col = DMD.ev.color; }
  else if (RAID.on && !G.acid && playing) { title = 'HERON HUNT ' + Math.ceil(RAID.t); sub = SHOT_NAME[RAID.shot] + ' ' + fmt(RAID.value); col = GOLD; }
  else if (G.acid && playing) { title = 'KROCCO WARP ' + Math.ceil(G.acid.t); sub = 'SWIRL WITH THE FIREFLIES'; col = '#ff9cf0'; }
  else if (NUDGE.tilt && playing) { title = 'TILT'; col = DANGER; }
  if (title) {
    ctx.save(); ctx.fillStyle = 'rgba(6,20,16,0.92)'; ctx.beginPath(); ctx.roundRect(18, 92, 408, 42, 10); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const bannerTxt = sub ? (title + ' · ' + sub) : title;
    fitFont(ctx, bannerTxt, 18, 390); ctx.fillStyle = col; ctx.fillText(bannerTxt, 222, 113);
    ctx.restore(); ctx.textBaseline = 'alphabetic';
  }
  // round lily-pad portrait on the right, with Ogbe's blue Krocco
  const ci = hudPortrait();
  const pcx = 516, pcy = 80, pr = 64;
  ctx.save();
  ctx.fillStyle = '#3f7f3a'; ctx.beginPath(); ctx.arc(pcx, pcy, pr + 6, 0.5, Math.PI * 2 + 0.15); ctx.lineTo(pcx, pcy); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(pcx, pcy, pr, 0, Math.PI * 2); ctx.clip();
  const pg = ctx.createRadialGradient(pcx, pcy - 10, 5, pcx, pcy, pr); pg.addColorStop(0, '#1d4a44'); pg.addColorStop(1, '#071d1a');
  ctx.fillStyle = pg; ctx.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
  const og = IMG.ogbe;
  if (og) { const h = 118, w = h * og.width / og.height; ctx.drawImage(og, pcx - w / 2 + 4, pcy - h / 2 + 2 + Math.sin(t * 1.6) * 2, w, h); }
  ctx.restore();
  ctx.save(); ctx.font = `13px ${FONT}`; ctx.textAlign = 'center';
  const nick = CHARS[ci].nick; const nw = ctx.measureText(nick).width + 16;
  ctx.fillStyle = 'rgba(20,10,4,0.85)'; ctx.beginPath(); ctx.roundRect(pcx - nw / 2, 140, nw, 20, 8); ctx.fill();
  ctx.strokeStyle = CHARS[ci].color; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = CHARS[ci].color; ctx.fillText(nick, pcx, 155);
  ctx.restore();
  // water line under the backbox
  ctx.fillStyle = '#1f6f6a'; ctx.fillRect(0, HUD - 5, LW, 5);
  ctx.fillStyle = 'rgba(160,240,230,0.5)'; ctx.fillRect(0, HUD - 5, LW, 1.5);
  // sound toggle: small reed tag at the bottom of the sign
  ctx.save(); ctx.font = `13px ${FONT}`; ctx.textAlign = 'center';
  const lbl = Audio.muted ? 'MUTED' : (Audio.stats().state === 'running' || Audio.stats().state === 'none' ? 'SOUND' : 'TAP FOR SOUND');
  const w = Math.max(58, ctx.measureText(lbl).width + 18), x0 = 434 - w;
  ctx.fillStyle = 'rgba(20,10,4,0.85)'; ctx.beginPath(); ctx.roundRect(x0, 134, w, 20, 8); ctx.fill();
  ctx.strokeStyle = Audio.muted ? DANGER : '#c9a15a'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = Audio.muted ? DANGER : '#f6e7bf'; ctx.fillText(lbl, x0 + w / 2, 149);
  ctx.restore();
};

// ====================================================================
// KROCCO REDESIGN: menu built around Ogbe's blue Krocco on a lily pad
// ====================================================================
Object.assign(PLAY_BTN, { x: 150, y: HUD + 690, w: 300, h: 70 });
Object.assign(TITLE_HS_BTN, { x: 60, y: HUD + 778, w: 230, h: 54 });
Object.assign(TITLE_RULES_BTN, { x: 310, y: HUD + 778, w: 230, h: 54 });
const KP_CREW_Y = HUD + 548;
crewSlot = function (i) { return { x: 36 + i * 107, y: KP_CREW_Y - 46, w: 100, h: 104 }; };
function kpLilyPad(cx, cy, r, col, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#6fb85a'); g.addColorStop(0.7, '#3f8a42'); g.addColorStop(1, '#235c30');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0.42, Math.PI * 2 + 0.08); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.strokeStyle = 'rgba(220,255,200,0.25)'; ctx.lineWidth = 1;
  for (let k = 0; k < 7; k++) { const a = 0.7 + k * 0.8; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92); ctx.stroke(); }
  ctx.restore();
}
drawTitle = function () {
  const t = G.time;
  ctx.save();
  if (IMG.backglass) ctx.drawImage(IMG.backglass, 0, HUD, LW, TH);
  else { ctx.fillStyle = '#04120f'; ctx.fillRect(0, HUD, LW, TH); }
  const vg = ctx.createLinearGradient(0, HUD, 0, HUD + TH);
  vg.addColorStop(0, 'rgba(2,14,14,0.35)'); vg.addColorStop(0.5, 'rgba(2,12,12,0.55)'); vg.addColorStop(1, 'rgba(1,6,6,0.85)');
  ctx.fillStyle = vg; ctx.fillRect(0, HUD, LW, TH);
  // moon glow + big lily pad with Ogbe's Krocco
  const bob = Math.sin(t * 1.5) * 5;
  const cx = LW / 2, cy = HUD + 196 + bob;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt('#bfe9ff', cx, cy - 20, 230, 0.22); glowAt(CYAN, cx, cy, 170, 0.16); ctx.restore();
  kpLilyPad(cx, cy + 92, 190, '#c9a15a', 0.95);
  const og = IMG.ogbe;
  if (og) {
    const h = 290, w = h * og.width / og.height;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 12;
    ctx.drawImage(og, cx - w / 2, cy - h / 2, w, h); ctx.restore();
  }
  // title carved on a wooden sign under the pad
  kpWoodPanel(50, HUD + 318, LW - 100, 150, 18);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.font = '84px ' + FONT; ctx.lineWidth = 12; ctx.strokeStyle = '#1d0f05'; ctx.strokeText('KROCCO', cx, HUD + 372);
  const tg = ctx.createLinearGradient(0, HUD + 330, 0, HUD + 414); tg.addColorStop(0, '#fff7d6'); tg.addColorStop(0.55, '#ffd36b'); tg.addColorStop(1, '#f09a2a');
  ctx.fillStyle = tg; ctx.fillText('KROCCO', cx, HUD + 372);
  ctx.font = '40px ' + FONT; ctx.lineWidth = 8; ctx.strokeStyle = '#1d0f05'; ctx.strokeText('PINBALL   ·   BY OGBE', cx, HUD + 436);
  ctx.fillStyle = '#b9f26a'; ctx.fillText('PINBALL   ·   BY OGBE', cx, HUD + 436);
  ctx.textBaseline = 'alphabetic';
  // crew picker: five lily pads
  ctx.font = '18px ' + FONT; ctx.fillStyle = '#f6e7bf'; ctx.textAlign = 'center';
  ctx.fillText(isTouch ? 'PICK YOUR KROCCO' : 'PICK YOUR KROCCO  ·  LEFT / RIGHT', cx, KP_CREW_Y - 58);
  for (let i = 0; i < 5; i++) {
    const s = crewSlot(i), px = s.x + s.w / 2, py = KP_CREW_Y, on = i === CREW.sel;
    kpLilyPad(px, py, on ? 46 : 40, on ? '#ffe08a' : '#2f6b3a', on ? 1 : 0.8);
    const img = IMG['cut' + i];
    if (img) { const sz = on ? 84 : 70; ctx.save(); ctx.globalAlpha = on ? 1 : 0.75; ctx.drawImage(img, px - sz / 2, py - sz / 2 - 6 + (on ? Math.sin(t * 3) * 2 : 0), sz, sz); ctx.restore(); }
    ctx.font = '15px ' + FONT; ctx.fillStyle = on ? '#ffe08a' : '#cfe3c0'; ctx.fillText(CHARS[i].nick, px, py + 62);
  }
  ctx.font = '15px ' + FONT; ctx.fillStyle = CHARS[CREW.sel].color;
  ctx.fillText(CHARS[CREW.sel].nick + ' PERK: ' + PERKS[CREW.sel].short, cx, KP_CREW_Y + 92);
  // play: big lily-green pebble
  {
    const r = PLAY_BTN, pulse = 0.55 + 0.45 * Math.sin(t * 3.2);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.roundRect(r.x + 3, r.y + 7, r.w, r.h, r.h / 2); ctx.fill();
    const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, '#b8f08a'); g.addColorStop(0.5, '#6cc24a'); g.addColorStop(1, '#2f7d36');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, r.h / 2); ctx.fill();
    ctx.strokeStyle = '#f3e2b0'; ctx.lineWidth = 4; if (!headless) { ctx.shadowColor = '#9be36a'; ctx.shadowBlur = 0; }
    ctx.stroke(); ctx.shadowBlur = 0;
    ctx.font = '46px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 7; ctx.strokeStyle = '#14300f'; ctx.strokeText('PLAY', cx, r.y + r.h / 2 + 2);
    ctx.fillStyle = '#fffbe6'; ctx.fillText('PLAY', cx, r.y + r.h / 2 + 2); ctx.textBaseline = 'alphabetic';
  }
  for (const [r, label] of [[TITLE_HS_BTN, 'HIGH SCORES'], [TITLE_RULES_BTN, 'HOW TO PLAY']]) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(r.x + 2, r.y + 5, r.w, r.h, 14); ctx.fill();
    const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, '#1d4a44'); g.addColorStop(1, '#0a2422');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 14); ctx.fill();
    ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.font = '24px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffe6a8'; ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1); ctx.textBaseline = 'alphabetic';
  }
  // daily challenge on a small wooden board
  kpWoodPanel(30, HUD + 850, LW - 60, 150, 14);
  ctx.save();
  drawDailyPanel(HUD + 872, false);
  ctx.restore();
  if (CHAL.on) drawPill('CHALLENGE FROM ' + challengeBy() + ' · BEAT ' + fmt(CHAL.score), cx, HUD + 486, PINK, 480);
  ctx.restore();
};



// ====================================================================
// KROCCO REDESIGN: wooden panels, carved lettering, lane letters, lower-table labels, lagoon warp
// ====================================================================
panel = function (y, h) {
  kpWoodPanel(30, y, LW - 60, h, 22);
  ctx.save(); ctx.strokeStyle = 'rgba(63,208,201,0.55)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(40, y + 10, LW - 80, h - 20, 16); ctx.stroke(); ctx.restore();
};
graffiti = function (x2, text, x, y, size, rot, color, alpha, drips, R, maxW = 540) {
  x2.save(); x2.translate(x, y); x2.rotate(rot * 0.3); x2.globalAlpha = alpha;
  x2.font = size + 'px ' + FONT; const mw = x2.measureText(text).width; if (mw > maxW) { size = Math.floor(size * maxW / mw); x2.font = size + 'px ' + FONT; }
  x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.lineJoin = 'round';
  x2.lineWidth = size * 0.2; x2.strokeStyle = '#1d0f05'; x2.strokeText(text, 0, size * 0.06);
  x2.lineWidth = size * 0.1; x2.strokeStyle = '#c9a15a'; x2.strokeText(text, 0, 0);
  x2.fillStyle = color === LIME ? '#ffe08a' : color; x2.fillText(text, 0, 0);
  x2.restore();
};
// lane letters K R O C: keep them bright even when unlit, and redraw on top of any later art
const kpDrawFeaturesBase = kpDrawFeatures;
kpDrawFeatures = function () {
  kpDrawFeaturesBase();
  if (G.acid || !KP_LAYOUT.lanes) return;
  LANES.forEach((x, i) => {
    const cy = (KP_LAYOUT.lanes[i].top + KP_LAYOUT.lanes[i].bot) / 2 + 8 + HUD;
    const lit = G.lanes[i];
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '17px ' + FONT;
    ctx.lineWidth = 3; ctx.strokeStyle = '#1d0f05'; ctx.strokeText(LANE_LETTERS[i], x, cy + 1);
    ctx.fillStyle = lit ? '#0c1a04' : '#fff3c4'; ctx.fillText(LANE_LETTERS[i], x, cy + 1);
    ctx.restore();
  });
  // lower table: lagoon labels instead of the old lineup text
  kpLabel('THE KROCCOS', 280, 760, 0, '#f6e7bf', 12);
};
// lagoon warp: a swirling moonlit vortex with orbiting lily pads, drawn under the warp hardware
function kpWarpBackdrop() {
  if (!kpWarpBackdrop.c) {
    const c = document.createElement('canvas'); c.width = LW; c.height = TH; const g = c.getContext('2d');
    const bg = g.createRadialGradient(300, 520, 20, 300, 520, 700);
    bg.addColorStop(0, '#f4fbff'); bg.addColorStop(0.08, '#7fe3ff'); bg.addColorStop(0.25, '#3a4fd8'); bg.addColorStop(0.5, '#5b1f9e'); bg.addColorStop(0.78, '#1a0b3a'); bg.addColorStop(1, '#05030f');
    g.fillStyle = bg; g.fillRect(0, 0, LW, TH);
    // spiral arms
    for (let arm = 0; arm < 6; arm++) {
      g.beginPath();
      for (let k = 0; k <= 160; k++) {
        const a = arm * Math.PI / 3 + k * 0.045, r = 14 + k * 4.2;
        const x = 300 + Math.cos(a) * r, y = 520 + Math.sin(a) * r * 1.15;
        if (k) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.strokeStyle = ['rgba(255,140,230,0.55)', 'rgba(120,255,220,0.5)', 'rgba(255,220,120,0.5)'][arm % 3];
      g.lineWidth = 10 - arm * 0.6; g.lineCap = 'round'; g.stroke();
    }
    // concentric ripple rings
    for (let r = 60; r < 760; r += 70) { g.beginPath(); g.ellipse(300, 520, r, r * 1.15, 0, 0, Math.PI * 2); g.strokeStyle = 'rgba(200,240,255,' + (0.22 - r / 5000) + ')'; g.lineWidth = 2; g.stroke(); }
    kpWarpBackdrop.c = c;
  }
  return kpWarpBackdrop.c;
}
const kpDrawAcidBase = drawAcid;
drawAcid = function (dt) {
  kpDrawAcidBase(dt);
  // repaint the warp floor as a rotating lagoon vortex, keeping the hardware drawn above it
  const A = G.acid; if (!A) return; const t = A.el;
  ctx.save(); ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  ctx.globalCompositeOperation = 'source-over';
  // darken the old mural, then lay the vortex over it with a slow spin
  ctx.fillStyle = 'rgba(4,2,16,0.55)'; ctx.fillRect(0, HUD, LW, TH);
  ctx.save(); ctx.translate(LW / 2, HUD + 520); ctx.rotate(t * 0.22); const z = 1.35 + 0.05 * Math.sin(t * 0.8); ctx.scale(z, z);
  ctx.globalAlpha = 0.78; ctx.drawImage(kpWarpBackdrop(), -LW / 2, -520, LW, TH); ctx.restore();
  // orbiting lily pads and fireflies
  for (let i = 0; i < 7; i++) {
    const a = t * (0.35 + i * 0.04) + i * 0.9, r = 150 + i * 42;
    const x = LW / 2 + Math.cos(a) * r, y = HUD + 520 + Math.sin(a) * r * 1.1;
    ctx.save(); ctx.globalAlpha = 0.55; ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = i % 2 ? '#3f9a55' : '#2f7f6a'; ctx.beginPath(); ctx.arc(0, 0, 22 + (i % 3) * 5, 0.5, Math.PI * 2 + 0.1); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
    const fx = LW / 2 + Math.cos(-a * 1.3 + i) * (r - 30), fy = HUD + 520 + Math.sin(-a * 1.3 + i) * (r - 30);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(i % 2 ? '#ffe680' : '#9fffe8', fx, fy, 16, 0.5 + 0.3 * Math.sin(t * 5 + i)); ctx.restore();
  }
  ctx.restore();
  // redraw warp hardware so it stays readable above the vortex
  kpRedrawWarpHardware(t);
  drawFlippers();
};
function kpRedrawWarpHardware(t) {
  ctx.save(); ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip(); ctx.lineCap = 'round';
  for (const df of TA.deflectors) { ctx.strokeStyle = df.flash > 0.1 ? '#fff' : '#7fffe8'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(df.ax, df.ay + HUD); ctx.lineTo(df.bx, df.by + HUD); ctx.stroke(); }
  for (const kk of TA.kickers) { ctx.strokeStyle = kk.flash > 0.1 ? '#fff' : '#ffb3f0'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(kk.ax, kk.ay + HUD); ctx.lineTo(kk.bx, kk.by + HUD); ctx.stroke(); }
  for (const p of TA.posts) { ctx.fillStyle = p.flash > 0.1 ? '#fff' : '#d8ff8a'; ctx.beginPath(); ctx.arc(p.x, p.y + HUD, p.r, 0, 6.2832); ctx.fill(); ctx.fillStyle = '#0c0814'; ctx.beginPath(); ctx.arc(p.x, p.y + HUD, p.r * 0.45, 0, 6.2832); ctx.fill(); }
  for (const b of TA.bumpers) {
    const br = b.r + b.flash * 6;
    ctx.save(); ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.clip(); ctx.fillStyle = '#0a1a14'; ctx.fill();
    const img = b.face < 0 ? IMG.ogbe : IMG['face' + (Math.floor(t / 3 + b.face) % 5)];
    if (img) { const ar = img.height / img.width; ctx.drawImage(img, b.x - br, b.y + HUD - br * ar, br * 2, br * 2 * ar); }
    ctx.restore();
    ctx.strokeStyle = b.flash > 0.1 ? '#fff' : '#ffe08a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.stroke();
  }
  ctx.restore();
}


// ====================================================================
// KROCCO UPDATE 3: collection-art Krocco mouth, goal-driven vortex bonus, warp cooldown, global board status
// ====================================================================
assetList.mouthClosed = 'assets/mouth_closed.webp';
assetList.mouthOpen = 'assets/mouth_open.webp';
(function kpLoadMouthArt() {
  for (const k of ['mouthClosed', 'mouthOpen']) {
    const data = window.KP_ASSETS && window.KP_ASSETS[k];
    const im = new Image(); im.onload = () => { IMG[k] = im; };
    im.onerror = () => { IMG[k] = null; };
    im.src = data || assetList[k];
  }
})();
kpDrawMouth = function (t) {
  const x = SAUCER.x, y = SAUCER.y + HUD;
  const held = G.balls.some(b => b.state === 'held');
  const lit = G.lockLit || G.modeLit || G.superLit;
  // chomp cycle: slow breathing open/close, snaps shut while holding the ball, then spits it out
  let open = 0.5 + 0.5 * Math.sin(t * 2.4);
  if (lit) open = 0.65 + 0.35 * Math.sin(t * 7);
  if (held) { const hb = G.balls.find(b => b.state === 'held'); const k = hb ? hb.held / (hb.holdFor || 1) : 0; open = k < 0.55 ? 0.05 : Math.min(1, (k - 0.55) / 0.3); }
  const closed = IMG.mouthClosed, opened = IMG.mouthOpen;
  ctx.save();
  if (lit && !headless) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(G.superLit ? GOLD : LIME, x, y, 78, 0.45 + 0.15 * Math.sin(t * 8)); ctx.restore(); }
  if (closed && opened) {
    const w = 128, h = w * closed.height / closed.width;
    ctx.save();
    ctx.translate(x + 4, y - 2);
    ctx.rotate(-0.35); // upright head, snout tilted slightly down toward the flippers
    ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 4;
    ctx.drawImage(closed, -w * 0.5, -h * 0.5, w, h);
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (open > 0.02) { ctx.globalAlpha = Math.min(1, open * 1.6); ctx.drawImage(opened, -w * 0.5, -h * 0.5, w, h); }
    ctx.restore();
  }
  ctx.restore();
  const txt = G.superLit ? 'SUPER JACKPOT' : G.lockLit ? 'LOCK' : G.modeLit ? 'START MODE' : 'CROC MOUTH';
  kpLabel(txt, x + 6, SAUCER.y + 66, 0, lit ? LIME : '#d9f7c8', 11);
};

// ---- warp cooldown: after warping back, the next warp needs fresh points AND a short cooldown
const KP_WARP = { coolUntil: 0, floor: 0 };
const kpTryAcidBase = tryAcid;
tryAcid = function () {
  if (!G.acid && (G.time < KP_WARP.coolUntil || G.score < KP_WARP.floor)) return;
  return kpTryAcidBase();
};
const kpAcidExitBase = acidExit;
acidExit = function () {
  const A = G.acid;
  if (A && !A.finaleDone) { A.finaleDone = true; A.finale = 2.6; A.t = 0; kpWarpFinale(A); return; }
  const before = G.score;
  kpAcidExitBase();
  KP_WARP.coolUntil = G.time + 15;
  KP_WARP.floor = Math.max(G.acidNext || 0, before + 250000);
  if (G.acidNext < KP_WARP.floor) G.acidNext = KP_WARP.floor;
};
function kpWarpFinale(A) {
  const total = Math.floor(G.score - A.start);
  const goals = (A.goalFlies ? 1 : 0) + (A.goalWarp ? 1 : 0) + (A.goalLilies ? 1 : 0);
  const bonus = goals * 750000 + (goals === 3 ? 2500000 : 0);
  if (bonus) addScore(bonus);
  A.finaleBonus = bonus; A.finaleGoals = goals; A.finaleTotal = Math.floor(G.score - A.start);
  Audio.S.jackpot(); shake(14);
  for (const b of G.balls) { b.vx *= 0.2; b.vy *= 0.2; }
}

// ---- bonus goals + vortex multiball
const kpTryAcidStart = tryAcid;
// wrap start by patching after creation in acidUpdate
const kpAcidUpdateBase = acidUpdate;
acidUpdate = function (dt) {
  const A = G.acid;
  if (A && A.finale != null) {
    A.finale -= dt; A.el += dt;
    if (A.finale <= 0) { A.finale = null; acidExit(); }
    return;
  }
  if (A && !A.kpInit) {
    A.kpInit = true; A.goalFlies = false; A.goalWarp = false; A.goalLilies = false;
    A.lilySeq = 0; A.lilyFlash = 0; A.multiDone = false; A.combo = 0; A.comboT = 0;
    A.flyGoal = 18;
  }
  kpAcidUpdateBase(dt);
  const B = G.acid; if (!B) return;
  // vortex multiball: two extra balls swirl in after 7 seconds
  if (!B.multiDone && B.el > 7) {
    B.multiDone = true;
    for (let i = 0; i < 2; i++) {
      const nb = makeBall(280 + (i ? 40 : -40), 640, (i ? 1 : -1) * 300, -1100);
      nb.state = 'play'; G.balls.push(nb);
    }
    callout('VORTEX MULTIBALL', '3 BALLS IN THE KROCCOVERSE', '#ff9cf0', 2.0);
    Audio.S.horn(); shake(10);
  }
  if (B.comboT > 0) { B.comboT -= dt; if (B.comboT <= 0) B.combo = 0; }
  if (!B.goalFlies && (B.rainCaught || 0) >= B.flyGoal) { B.goalFlies = true; kpGoalDone('FIREFLIES COLLECTED'); }
  if (!B.goalWarp && B.fully > 0) { B.goalWarp = true; kpGoalDone('WARP SPELLED'); }
  if (!B.goalLilies && B.lilySeq >= 4) { B.goalLilies = true; kpGoalDone('LILY PADS IN ORDER'); }
};
function kpGoalDone(txt) {
  const A = G.acid; if (!A) return;
  const v = addScore(400000); callout('GOAL! ' + txt, '+' + fmt(v), LIME, 1.8); Audio.S.levelup(1); shake(8); flash(LIME, 0.25);
}
// lily sequence: bumpers in order 0,1,2,3 (the four side lilies), center eye resets nothing but scores
const kpAcidContactBase = acidContact;
acidContact = function (b, o, imp, nx, ny) {
  const A = G.acid;
  kpAcidContactBase(b, o, imp, nx, ny);
  if (!A || o.kind !== 'acidbumper') return;
  A.combo = (A.combo || 0) + 1; A.comboT = 2.2;
  if (A.combo >= 3 && A.combo % 3 === 0) { const v = addScore(20000 * A.combo); pop(b.x, b.y - 30, 'COMBO x' + A.combo + ' +' + fmt(v), GOLD); if (A.combo % 6 === 0) Audio.S.bumper(2); }
  const order = [0, 1, 2, 3];
  if (o.face >= 0 && o.face === order[A.lilySeq || 0]) { A.lilySeq = (A.lilySeq || 0) + 1; A.lilyFlash = 1; }
  // a rebound onto a different lily does not wipe the sequence; only the next numbered pad advances it
};
// remove extra vortex balls when leaving
const kpExitCleanup = acidExit;
acidExit = function () {
  const wasFinale = G.acid && G.acid.finaleDone && G.acid.finale == null;
  kpExitCleanup();
  if (!G.acid && G.balls.length > 1) {
    const keep = G.balls.find(b => b.state !== 'gone') || G.balls[0];
    G.balls = [keep];
  }
};

// goal panel + finale tally on top of the warp
const kpDrawAcidTopBase = drawAcidTop;
drawAcidTop = function (dt) {
  kpDrawAcidTopBase(dt);
  const A = G.acid; if (!A) return;
  ctx.save();
  const x = 14, y = HUD + 92, w = 250, h = 92;
  ctx.fillStyle = 'rgba(8,4,24,0.72)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,224,138,0.7)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '13px ' + FONT;
  const rows = [
    ['FIREFLIES ' + Math.min(A.rainCaught || 0, A.flyGoal || 18) + '/' + (A.flyGoal || 18), A.goalFlies],
    ['SPELL W A R P', A.goalWarp],
    ['LILY PADS IN ORDER ' + Math.min(A.lilySeq || 0, 4) + '/4', A.goalLilies],
  ];
  rows.forEach(([txt, done], i) => {
    const yy = y + 18 + i * 24;
    ctx.fillStyle = done ? '#b9f26a' : '#f6e7bf';
    ctx.fillText((done ? '✓ ' : '○ ') + txt, x + 12, yy);
  });
  ctx.textAlign = 'center';
  ctx.font = '16px ' + FONT; ctx.fillStyle = '#ffe08a';
  ctx.fillText('MULTIPLIER ' + (A.rainMult || 1).toFixed(1) + 'X', LW / 2, HUD + 100);
  if (A.combo >= 3) { ctx.font = (22 + Math.min(10, A.combo)) + 'px ' + FONT; ctx.fillStyle = '#ff9cf0'; ctx.fillText('COMBO x' + A.combo, LW / 2, HUD + 128); }
  if (A.finale != null) {
    ctx.fillStyle = 'rgba(4,2,16,0.78)'; ctx.fillRect(0, HUD + 380, LW, 300);
    ctx.font = '54px ' + FONT; ctx.fillStyle = '#ffe08a'; ctx.fillText(A.finaleGoals === 3 ? 'PERFECT VORTEX!' : 'VORTEX FINALE', LW / 2, HUD + 450);
    ctx.font = '26px ' + FONT; ctx.fillStyle = '#f6e7bf'; ctx.fillText('GOALS ' + (A.finaleGoals || 0) + '/3' + (A.finaleBonus ? '   BONUS +' + fmt(A.finaleBonus) : ''), LW / 2, HUD + 505);
    ctx.font = '44px ' + FONT; ctx.fillStyle = '#b9f26a'; ctx.fillText('+' + fmt(A.finaleTotal || 0), LW / 2, HUD + 565);
    ctx.font = '20px ' + FONT; ctx.fillStyle = '#f6e7bf'; ctx.fillText('WARPING BACK TO THE SWAMP', LW / 2, HUD + 620);
  }
  ctx.restore();
};

// ---- global board: refresh from the shared store whenever the board opens; clear status text
const kpOpenMenuScores = openMenuScores;
openMenuScores = function () { kpOpenMenuScores(); if (cloudOn()) { CLOUD.t = 0; cloudFlush(); cloudRefresh(true); } };
const kpGoScores = goScores;
goScores = function () { kpGoScores(); if (cloudOn()) { CLOUD.t = 0; cloudFlush(); cloudRefresh(true); } };


// ---- offline board: last successfully fetched online board (cached on this device) + this device's own real scores
const BOARD_CACHE_KEY = 'krocco_pinball_board_cache_v1';
let BOARD_CACHE = null;
function kpSaveBoardCache(entries) {
  if (!Array.isArray(entries)) return;
  const clean = mergeEntries(entries, []);
  BOARD_CACHE = clean;
  try { localStorage.setItem(BOARD_CACHE_KEY, JSON.stringify({ t: Date.now(), entries: clean })); } catch (e) {}
}
function kpLoadBoardCache() {
  if (BOARD_CACHE) return BOARD_CACHE;
  try { const j = JSON.parse(localStorage.getItem(BOARD_CACHE_KEY)); if (j && Array.isArray(j.entries)) BOARD_CACHE = mergeEntries(j.entries, []); } catch (e) {}
  return BOARD_CACHE || (BOARD_CACHE = []);
}
// rows: [label, score, mine, handle, pic, ownDeviceScore]
function kpOfflineRows(tab) {
  const me = cloudId(), from = tab === 1 ? weekStartUTC() : tab === 2 ? dayStartUTC() : 0;
  const cached = mergeEntries(kpLoadBoardCache(), loadCloudPending()).filter(e => (tab === 0 || e.t >= from) && (typeof kp6IsPlausible !== 'function' || kp6IsPlausible(e)));
  const rows = cached.map(e => [e.h ? e.h.toUpperCase().slice(0, 15) : e.n, e.s, e.id.split('-')[0] === me, e.h, e.img, false]);
  const seen = new Set(cached.map(e => (e.h || e.n || '').toUpperCase() + '|' + e.s));
  for (const e of HS) {
    if (!Array.isArray(e) || !(e[1] > 0) || isLegacyDemoScore(e)) continue;
    if (tab !== 0 && !(e[2] >= from)) continue;
    const label = e[3] ? String(e[3]).toUpperCase() : e[0];
    const key = String(label).toUpperCase() + '|' + e[1];
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push([label, e[1], true, e[3] || '', e[4] || '', true]);
  }
  rows.sort((a, b) => b[1] - a[1]);
  return { src: 'offline', rows: rows.slice(0, 10), cached: cached.length > 0 };
}

// ---- update 3b: the board is the shared global board; cached online scores + this device's scores when offline
boardRows = function (tab) {
  const localRows = () => kpOfflineRows(tab);
  if (cloudOn()) {
    if (CLOUD.entries) return { src: 'online', rows: cloudRows(tab) };
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline || CLOUD.ok === false) return localRows();
    return { src: 'loading', rows: [] };
  }
  return localRows();
};
const kpDrawScoresBase = drawScores;
drawScores = function (title) {
  kpDrawScoresBase(title);
  if (!cloudCfg()) return;
  const tab = G.mode === 'attract' ? Math.floor(G.modeT / 2.3) % 3 : NET.tab;
  const br = boardRows(tab);
  ctx.save();
  ctx.fillStyle = '#0c140e'; ctx.fillRect(LW - 360, HUD + 232, 310, 24);
  let txt, col;
  if (br.src === 'online') { txt = 'GLOBAL BOARD · SHARED ONLINE'; col = LIME; }
  else if (br.src === 'loading') { txt = 'LOADING GLOBAL SCORES…'; col = '#ffe08a'; }
  else if (br.src === 'error') { txt = 'GLOBAL BOARD UNREACHABLE · RETRYING'; col = '#ffb36b'; }
  else if (br.src === 'offline') { txt = br.cached ? 'OFFLINE · LAST ONLINE BOARD + THIS DEVICE' : 'OFFLINE · SCORES FROM THIS DEVICE'; col = '#c9b48a'; }
  else { txt = 'OFFLINE · SCORES FROM THIS DEVICE'; col = '#c9b48a'; }
  if (CLOUD.pend) txt += ' · ' + CLOUD.pend + ' WAITING TO UPLOAD';
  if (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 && CLOUD.myLastId && cloudOn()) {
    let st = '', sc = '#ffe08a';
    if (CLOUD.saveState === 'saved' && !CLOUD.pend) { st = 'SAVED TO THE GLOBAL BOARD!'; sc = LIME; }
    else if (CLOUD.saveState === 'retry') { st = "COULDN'T SAVE YET · RETRYING…"; sc = '#ffb36b'; }
    else if (CLOUD.saveState === 'saving' || CLOUD.pend) { st = 'SAVING TO THE GLOBAL BOARD…'; }
    if (st) {
      ctx.textAlign = 'center'; ctx.font = '13px ' + FONT; ctx.fillStyle = sc;
      ctx.fillStyle = 'rgba(4,12,9,0.85)'; ctx.fillRect(LW / 2 - 190, HUD + 916, 380, 20); ctx.fillStyle = sc; ctx.fillText(st, LW / 2, HUD + 926);
    }
  }
  ctx.font = '13px ' + FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = col;
  ctx.fillText(txt, LW - 62, HUD + 250);
  if (br.src === 'offline' && !br.rows.length) {
    ctx.fillStyle = 'rgba(5,6,5,0.55)'; ctx.fillRect(40, HUD + 430, LW - 80, 90);
    ctx.textAlign = 'center'; ctx.font = '20px ' + FONT; ctx.fillStyle = '#c9b48a';
    ctx.fillText('OFFLINE · NO SAVED SCORES YET', LW / 2, HUD + 470);
    ctx.font = '15px ' + FONT; ctx.fillStyle = '#f6e7bf'; ctx.fillText('REAL SCORES APPEAR HERE ONCE THE BOARD LOADS', LW / 2, HUD + 500);
  }
  if ((br.src === 'error' || br.src === 'loading') && !br.rows.length) {
    ctx.fillStyle = 'rgba(5,6,5,0.55)'; ctx.fillRect(40, HUD + 430, LW - 80, 90);
    ctx.textAlign = 'center'; ctx.font = '20px ' + FONT; ctx.fillStyle = br.src === 'error' ? '#ffb36b' : '#ffe08a';
    ctx.fillText(br.src === 'error' ? "COULDN'T REACH THE GLOBAL BOARD" : 'LOADING GLOBAL SCORES…', LW / 2, HUD + 470);
    if (br.src === 'error') { ctx.font = '15px ' + FONT; ctx.fillStyle = '#f6e7bf'; ctx.fillText('RETRYING AUTOMATICALLY', LW / 2, HUD + 500); }
  }
  ctx.restore();
};
setInterval(() => { if (cloudOn() && CLOUD.ok === false && !CLOUD.fetching) { CLOUD.t = 0; cloudRefresh(true); } }, 6000);

const kpDrawAcidTop3b = drawAcidTop;
drawAcidTop = function (dt) {
  kpDrawAcidTop3b(dt);
  const A = G.acid; if (!A || !window.KP || !KP.TA) return;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const o of KP.TA.bumpers) {
    if (o.face == null || o.face < 0) continue;
    const next = (A.lilySeq || 0) === o.face;
    ctx.beginPath(); ctx.arc(o.x, o.y, 15, 0, 6.2832);
    ctx.fillStyle = next ? 'rgba(255,224,138,0.92)' : 'rgba(8,4,24,0.62)'; ctx.fill();
    ctx.font = '18px ' + FONT; ctx.fillStyle = next ? '#1a0d2e' : '#f6e7bf';
    ctx.fillText(String(o.face + 1), o.x, o.y + 1);
  }
  ctx.restore();
};


const kpStartGame3b = startGame;
startGame = function () { KP_WARP.coolUntil = 0; KP_WARP.floor = 0; return kpStartGame3b(); };

// ====================================================================
// KROCCO UPDATE 4: reactive mouth, day-to-night table, three warp worlds,
// flipper feel, voice callouts, shareable score card.
// Daily Swamp Challenge and Holder Wizard Mode are intentionally not added.
// ====================================================================

const KP4 = {
  lowPower: false,
  voiceOn: true,
  worlds: [],
  lastWorld: -1,
  world: 0,
  grinUntil: 0,
  sleepyUntil: 0,
  idleT: 0,
  blink: 0,
  yawn: 0,
  lastBallX: 280,
  lastBallY: 600,
  flipPress: [0, 0],
  flipWas: [false, false],
  catchUntil: [0, 0],
  voiceBusyUntil: 0,
  voiceBuf: {},
  voiceCtx: null,
  voiceSrc: null,
  layerCtx: null,
  layers: null,
  fpsSlow: 0,
  cardPic: '',
};

(function kp4DetectPower() {
  try {
    const cores = navigator.hardwareConcurrency || 8;
    const mem = navigator.deviceMemory || 8;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    KP4.lowPower = cores <= 4 || mem <= 2 || !!reduce;
  } catch (e) { KP4.lowPower = false; }
  try { KP4.voiceOn = localStorage.getItem('krocco_pinball_voice_v1') !== '0'; } catch (e) {}
  try { KP4.cardPic = localStorage.getItem('krocco_pinball_pic_v1') || ''; } catch (e) {}
})();

function kp4Haptic(ms) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {}
}

// ---- F. voice callouts -------------------------------------------------
function kp4VoiceCtx() {
  if (KP4.voiceCtx) return KP4.voiceCtx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  KP4.voiceCtx = new AC();
  return KP4.voiceCtx;
}
function kp4UnlockVoice() {
  const c = kp4VoiceCtx();
  if (c && c.state !== 'running') { try { c.resume(); } catch (e) {} }
  if (KP4.layerCtx && KP4.layerCtx.state !== 'running') { try { KP4.layerCtx.resume(); } catch (e) {} }
  kp4DecodeVoices();
  kp4StartLayers();
}
['touchstart', 'touchend', 'pointerdown', 'mousedown', 'keydown'].forEach(t => window.addEventListener(t, kp4UnlockVoice, { passive: true, capture: true }));

function kp4DecodeVoices() {
  const c = KP4.voiceCtx, bank = window.KP_VOICE;
  if (!c || !bank || KP4.decoding) return;
  KP4.decoding = true;
  Object.keys(bank).forEach(k => {
    if (KP4.voiceBuf[k]) return;
    fetch(bank[k]).then(r => r.arrayBuffer()).then(ab => c.decodeAudioData(ab)).then(buf => { KP4.voiceBuf[k] = buf; }).catch(() => {});
  });
}
function kp4Say(key) {
  if (!KP4.voiceOn || headless) return;
  const now = performance.now();
  if (now < KP4.voiceBusyUntil) return;
  const c = kp4VoiceCtx();
  const buf = KP4.voiceBuf[key];
  if (!c || !buf) return;
  if (c.state !== 'running') { try { c.resume(); } catch (e) {} }
  try {
    if (KP4.voiceSrc) { try { KP4.voiceSrc.stop(); } catch (e) {} }
    const src = c.createBufferSource(); src.buffer = buf;
    const g = c.createGain(); g.gain.value = 0.9;
    src.connect(g); g.connect(c.destination);
    src.start();
    KP4.voiceSrc = src;
    KP4.voiceBusyUntil = now + buf.duration * 1000 + 180;
  } catch (e) {}
}
const kp4CalloutBase = callout;
callout = function (title, sub, color, dur) {
  kp4CalloutBase(title, sub, color, dur);
  const t = String(title || '').toUpperCase();
  if (t.indexOf('BALL SAVED') >= 0) kp4Say('saved');
  else if (t.indexOf('FULL MOON') >= 0) kp4Say('moon');
  else if (t.indexOf('WIZARD') >= 0 || t.indexOf('CROWN OF THE LAGOON') >= 0) kp4Say('wizard');
  else if (t.indexOf('JACKPOT') >= 0) { kp4Say('jackpot'); KP4.grinUntil = G.time + 1.6; kp4Haptic(18); }
  else if (t.indexOf('WARP') >= 0 || t.indexOf('KROCCOVERSE') >= 0) kp4Say('warp');
  else if (t.indexOf('KING') >= 0 || t.indexOf('#1 HIGH SCORE') >= 0) kp4Say('king');
};
const kp4SaucerBase = saucerHit;
saucerHit = function (b) {
  KP4.grinUntil = G.time + 1.3;
  kp4Say('chomp');
  kp4Haptic(12);
  return kp4SaucerBase(b);
};
const kp4DrainBase = drainBall;
drainBall = function (b) {
  const saved = G.ballSave > 0;
  const r = kp4DrainBase(b);
  if (!saved) KP4.sleepyUntil = G.time + 2.4;
  return r;
};

// voice toggle, drawn near the sound tag
const KP4_VOICE_BTN = { x: 446, y: 124, w: 62, h: 38 };
function kp4DrawVoiceToggle() {
  if (G.mode === 'loading') return;
  ctx.save();
  ctx.font = '11px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = KP4.voiceOn ? 'rgba(185,242,106,0.9)' : 'rgba(120,130,110,0.8)';
  ctx.fillText(KP4.voiceOn ? 'VOICE' : 'VOICE OFF', 78, 152);
  ctx.restore();
}

// ---- B. reactive mouth -------------------------------------------------
const kp4MouthBase = kpDrawMouth;
kpDrawMouth = function (t) {
  kp4MouthBase(t);
  const closed = IMG.mouthClosed;
  if (!closed) return;
  const x = SAUCER.x, y = SAUCER.y + HUD;
  const w = 128, h = w * closed.height / closed.width;
  // eyes in sprite pixels (240x168), estimated from the collection crop
  const eyes = [[78, 80], [126, 74]];
  let bx = KP4.lastBallX, by = KP4.lastBallY;
  const ball = G.balls.find(b => b.state === 'play' || b.state === 'held');
  if (ball) { bx = ball.x; by = ball.y; KP4.lastBallX = bx; KP4.lastBallY = by; }
  const sleepy = G.time < KP4.sleepyUntil;
  const grin = G.time < KP4.grinUntil || G.balls.some(b => b.state === 'held');
  const idle = KP4.idleT > 3.2;
  ctx.save();
  ctx.translate(x + 4, y - 2);
  ctx.rotate(-0.35);
  for (const [ex, ey] of eyes) {
    const lx = (ex / 240 - 0.5) * w, ly = (ey / 168 - 0.5) * h;
    // pupil follows the ball, in mouth-local space
    const dx = bx - x, dy = by - (y - HUD);
    const ang = Math.atan2(dy, dx) + 0.35;
    const look = sleepy ? 0 : Math.min(3.2, Math.hypot(dx, dy) / 80);
    const px = lx + Math.cos(ang) * look, py = ly + Math.sin(ang) * look * 0.7;
    if (!sleepy && KP4.blink < 0.55) {
      ctx.fillStyle = '#1a120c';
      ctx.beginPath(); ctx.ellipse(px, py, 2.4, 3.1, 0, 0, 6.2832); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.arc(px - 0.8, py - 1.1, 0.8, 0, 6.2832); ctx.fill();
    }
    const lid = sleepy ? 0.82 : (KP4.blink > 0 ? KP4.blink : (idle && KP4.yawn > 0.4 ? 0.45 : 0));
    if (lid > 0.05) {
      ctx.fillStyle = 'rgba(92, 140, 62, 0.92)';
      ctx.beginPath();
      ctx.ellipse(lx, ly - 1, 11, 7.5, -0.15, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(70, 112, 48, 0.95)';
      ctx.beginPath();
      ctx.ellipse(lx, ly - 4 + lid * 7, 11.5, 2.2 + lid * 5.2, -0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (grin) {
    ctx.strokeStyle = 'rgba(255, 236, 180, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-8, 18); ctx.quadraticCurveTo(22, 28, 48, 16);
    ctx.stroke();
  }
  ctx.restore();
};
function kp4MouthMood(dt) {
  const moving = T.flippers.some(f => f.held) || G.balls.some(b => b.state === 'play' && Math.hypot(b.vx, b.vy) > 80);
  if (moving || G.acid) KP4.idleT = 0; else KP4.idleT += dt;
  KP4.blink = Math.max(0, KP4.blink - dt * 3.2);
  if (KP4.idleT > 3.2 && Math.random() < dt * 0.7) KP4.blink = 1;
  KP4.yawn = KP4.idleT > 4.5 ? Math.min(1, KP4.yawn + dt) : Math.max(0, KP4.yawn - dt * 2);
}

// ---- C. day to night ---------------------------------------------------
function kp4NightAmount() {
  const byBall = clamp((G.ballNum - 1) / Math.max(1, G.ballsPerGame - 1), 0, 1);
  const byScore = clamp(G.score / 6000000, 0, 1);
  return clamp(byBall * 0.45 + byScore * 0.7, 0, 1);
}
const KP4_FLIES = [];
function kp4DrawNight() {
  if (G.acid || (G.mode !== 'play' && G.mode !== 'paused' && G.mode !== 'bonus')) return;
  const n = kp4NightAmount();
  if (n < 0.02) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  // sunset -> dusk -> moon color grade
  const sunset = Math.max(0, 1 - Math.abs(n - 0.28) / 0.28);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(' + Math.round(255 - n * 90) + ',' + Math.round(210 - n * 70) + ',' + Math.round(170 - n * 40) + ',' + (0.18 + n * 0.28) + ')';
  ctx.fillRect(0, HUD, LW, TH);
  ctx.globalCompositeOperation = 'source-over';
  if (sunset > 0) {
    const g = ctx.createLinearGradient(0, HUD, 0, HUD + TH);
    g.addColorStop(0, 'rgba(255,140,60,' + (0.16 * sunset) + ')');
    g.addColorStop(1, 'rgba(80,30,40,' + (0.08 * sunset) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, HUD, LW, TH);
  }
  if (n > 0.45) {
    const moon = (n - 0.45) / 0.55;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    glowAt('#dce8ff', 470, HUD + 150, 90 + moon * 40, 0.18 + moon * 0.28);
    ctx.restore();
    ctx.fillStyle = 'rgba(226,236,255,' + (0.55 * moon) + ')';
    ctx.beginPath(); ctx.arc(486, HUD + 128, 22, 0, 6.2832); ctx.fill();
    ctx.fillStyle = 'rgba(8,16,28,' + (0.35 * moon) + ')';
    ctx.beginPath(); ctx.arc(496, HUD + 122, 18, 0, 6.2832); ctx.fill();
  }
  if (!KP4.lowPower) {
    const fogN = n > 0.35 ? 3 : 1;
    for (let i = 0; i < fogN; i++) {
      const fx = 80 + ((G.time * (8 + i * 3) + i * 180) % 520);
      const fy = HUD + 280 + i * 220;
      ctx.fillStyle = 'rgba(190,210,200,' + (0.035 + n * 0.05) + ')';
      ctx.beginPath(); ctx.ellipse(fx, fy, 150, 36, 0, 0, 6.2832); ctx.fill();
    }
    const flies = Math.round(4 + n * 10);
    while (KP4_FLIES.length < flies) KP4_FLIES.push({ x: rand(40, 560), y: rand(80, 1000), p: rand(0, 6.28), s: rand(0.4, 1.1) });
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < flies; i++) {
      const f = KP4_FLIES[i];
      const x = f.x + Math.sin(G.time * f.s + f.p) * 18;
      const y = f.y + Math.cos(G.time * f.s * 0.7 + f.p) * 12;
      glowAt('#ffe680', x, y + HUD, 8, 0.25 + n * 0.45);
    }
  }
  ctx.restore();
}

// music layers: extra percussion and bass, faded in with night intensity
function kp4StartLayers() {
  if (KP4.layers || headless) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    const c = KP4.layerCtx || new AC();
    KP4.layerCtx = c;
    if (c.state !== 'running') return;
    const sr = c.sampleRate, bpm = 86, beat = 60 / bpm, bars = 8, len = Math.round(bars * 4 * beat * sr);
    function make(kind) {
      const buf = c.createBuffer(1, len, sr), d = buf.getChannelData(0);
      for (let bar = 0; bar < bars; bar++) {
        const t0 = bar * 4 * beat;
        if (kind === 'perc') {
          for (let e = 0; e < 16; e++) {
            const o = Math.round((t0 + e * beat / 4) * sr);
            const n = Math.round(0.05 * sr);
            for (let i = 0; i < n && o + i < len; i++) d[o + i] += (Math.random() * 2 - 1) * 0.18 * Math.exp(-i / (sr * 0.012)) * (e % 2 ? 0.5 : 1);
          }
        } else {
          const roots = [55, 49, 41.2, 43.65];
          const f = roots[Math.floor(bar / 2) % 4];
          for (const b of [0, 1.5, 2.5]) {
            const o = Math.round((t0 + b * beat) * sr), n = Math.round(beat * 0.7 * sr);
            for (let i = 0; i < n; i++) {
              const t = i / sr, env = Math.exp(-2.4 * t);
              const j = (o + i) % len;
              d[j] += Math.sin(2 * Math.PI * f * t) * 0.28 * env;
            }
          }
        }
      }
      return buf;
    }
    const mk = (buf) => {
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = c.createGain(); g.gain.value = 0.0001;
      src.connect(g); g.connect(c.destination); src.start();
      return g;
    };
    KP4.layers = { perc: mk(make('perc')), bass: mk(make('bass')), ctx: c };
  } catch (e) { KP4.layers = null; }
}
function kp4UpdateLayers() {
  if (!KP4.layers || KP4.lowPower) {
    if (KP4.layers) { try { KP4.layers.perc.gain.value = 0; KP4.layers.bass.gain.value = 0; } catch (e) {} }
    return;
  }
  const n = G.mode === 'play' ? kp4NightAmount() : 0;
  const muted = Audio.stats && Audio.stats().masterGain === 0;
  const perc = muted ? 0 : (n > 0.28 ? (n - 0.28) * 0.16 : 0);
  const bass = muted ? 0 : (n > 0.55 ? (n - 0.55) * 0.22 : 0);
  const twist = G.acid ? (KP4.world === 1 ? 1.35 : KP4.world === 2 ? 0.8 : 1.1) : 1;
  try {
    KP4.layers.perc.gain.setTargetAtTime(perc * twist, KP4.layers.ctx.currentTime, 0.4);
    KP4.layers.bass.gain.setTargetAtTime(bass * twist, KP4.layers.ctx.currentTime, 0.6);
    if (G.acid) KP4.layers.ctx && KP4.layers.bass; 
  } catch (e) {}
}

// ---- D. warp worlds ----------------------------------------------------
const KP4_WORLDS = [
  { id: 0, name: 'MOONLIT VORTEX', sub: 'CATCH THE FIREFLIES' },
  { id: 1, name: 'GOLD MONEY RAIN', sub: 'GRAB THE KROCCO STACKS' },
  { id: 2, name: 'UNDERWATER LILY MAZE', sub: 'SWIM THE LILY PATH' },
];
function kp4PickWorld() {
  // rotate in order, never repeating the previous world
  let next = (KP4.lastWorld + 1) % KP4_WORLDS.length;
  KP4.lastWorld = next;
  KP4.world = next;
  return next;
}
const kp4TryAcidBase = tryAcid;
tryAcid = function () {
  const before = G.acid;
  const r = kp4TryAcidBase();
  if (!before && G.acid) {
    G.acid.world = kp4PickWorld();
    G.acid.worldSplash = 2.2;
    KP4.worlds.push(KP4_WORLDS[G.acid.world].name);
    kp4Say('warp');
  }
  return r;
};
function kp4DrawWorldBackdrop(A) {
  const t = A.el, world = A.world || 0;
  if (world === 0) return false;
  ctx.save(); ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  if (world === 1) {
    const g = ctx.createLinearGradient(0, HUD, 0, HUD + TH);
    g.addColorStop(0, '#3a2406'); g.addColorStop(0.5, '#7a4e0c'); g.addColorStop(1, '#2a1604');
    ctx.fillStyle = g; ctx.fillRect(0, HUD, LW, TH);
    ctx.save(); ctx.translate(LW / 2, HUD + 520); ctx.rotate(t * 0.08);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = i % 2 ? 'rgba(255, 208, 80, 0.16)' : 'rgba(255, 170, 40, 0.10)';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 520, -0.18, 0.18); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    const coins = KP4.lowPower ? 10 : 22;
    for (let i = 0; i < coins; i++) {
      const x = 30 + (i * 97) % 540;
      const y = HUD + ((t * (70 + (i % 5) * 18) + i * 80) % (TH + 40)) - 20;
      ctx.fillStyle = '#ffd45a';
      ctx.beginPath(); ctx.ellipse(x, y, 9, 12, 0.2, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#fff1b0'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#8a5a10'; ctx.font = '10px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('$', x, y + 3);
    }
    // money stacks
    for (let i = 0; i < 3; i++) {
      const x = 120 + i * 170, y = HUD + 250 + Math.sin(t + i) * 8;
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = k % 2 ? '#3f8f46' : '#2f7438';
        ctx.fillRect(x, y + k * 8, 54, 7);
        ctx.strokeStyle = '#d8f0a8'; ctx.strokeRect(x, y + k * 8, 54, 7);
      }
    }
  } else {
    const g = ctx.createLinearGradient(0, HUD, 0, HUD + TH);
    g.addColorStop(0, '#063044'); g.addColorStop(0.55, '#0a4d62'); g.addColorStop(1, '#04202c');
    ctx.fillStyle = g; ctx.fillRect(0, HUD, LW, TH);
    ctx.strokeStyle = 'rgba(150, 230, 255, 0.18)'; ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      for (let x = 0; x <= LW; x += 16) {
        const y = HUD + 140 + i * 150 + Math.sin(x * 0.02 + t * 1.4 + i) * 16;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const a = t * 0.25 + i;
      const x = LW / 2 + Math.cos(a) * (90 + i * 36);
      const y = HUD + 520 + Math.sin(a * 1.2) * (120 + i * 28);
      ctx.fillStyle = i % 2 ? 'rgba(70, 170, 110, 0.75)' : 'rgba(40, 130, 120, 0.75)';
      ctx.beginPath(); ctx.arc(x, y, 26, 0.4, Math.PI * 2); ctx.lineTo(x, y); ctx.fill();
    }
    if (!KP4.lowPower) {
      for (let i = 0; i < 12; i++) {
        const x = 40 + (i * 47) % 520;
        const y = HUD + TH - ((t * 40 + i * 70) % TH);
        ctx.strokeStyle = 'rgba(190,240,255,0.45)';
        ctx.beginPath(); ctx.arc(x, y, 4 + (i % 3), 0, 6.2832); ctx.stroke();
      }
    }
  }
  ctx.restore();
  kpRedrawWarpHardware(t);
  drawFlippers();
  return true;
}
const kp4DrawAcidBase = drawAcid;
drawAcid = function (dt) {
  const A = G.acid;
  if (A && A.world) {
    kp4DrawAcidBase(dt);
    kp4DrawWorldBackdrop(A);
  } else kp4DrawAcidBase(dt);
};
const kp4AcidTopBase = drawAcidTop;
drawAcidTop = function (dt) {
  kp4AcidTopBase(dt);
  const A = G.acid; if (!A) return;
  const world = KP4_WORLDS[A.world || 0];
  ctx.save();
  ctx.textAlign = 'center'; ctx.font = '14px ' + FONT; ctx.fillStyle = '#ffe08a';
  ctx.fillText(world.name, LW / 2, HUD + 78);
  if (A.worldSplash > 0) {
    A.worldSplash -= dt;
    ctx.fillStyle = 'rgba(4, 8, 12, 0.62)'; ctx.fillRect(0, HUD + 300, LW, 180);
    ctx.font = '42px ' + FONT; ctx.fillStyle = A.world === 1 ? '#ffd45a' : A.world === 2 ? '#9fffe8' : '#d7c6ff';
    ctx.fillText(world.name, LW / 2, HUD + 380);
    ctx.font = '20px ' + FONT; ctx.fillStyle = '#f6e7bf';
    ctx.fillText(world.sub, LW / 2, HUD + 420);
  }
  // world-flavored goal labels
  if (A.world === 1 || A.world === 2) {
    const x = 14, y = HUD + 92, w = 250, h = 92;
    ctx.fillStyle = 'rgba(8,4,24,0.82)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '13px ' + FONT;
    const rows = A.world === 1 ? [
      ['CATCH STACKS ' + Math.min(A.moneyCaught || 0, 12) + '/12', !!A.moneyGoal],
      ['MONEY STREAK x' + (A.moneyStreak || 0), (A.moneyStreak || 0) >= 4],
      ['SPELL W A R P', A.goalWarp],
    ] : [
      ['BUBBLES IN ORDER ' + (A.bubbleSeq || 0) + '/' + ((A.bubbles && A.bubbles.length) || 6), !!A.bubbleGoal],
      ['NEXT BUBBLE ' + ((A.bubbleSeq || 0) + 1), !!A.bubbleGoal],
      ['SPELL W A R P', A.goalWarp],
    ];
    rows.forEach(([txt, done], i) => {
      ctx.fillStyle = done ? '#b9f26a' : '#f6e7bf';
      ctx.fillText((done ? '✓ ' : '○ ') + txt, x + 12, y + 18 + i * 24);
    });
  }
  ctx.restore();
};
const kp4FinaleBase = kpWarpFinale;
kpWarpFinale = function (A) {
  kp4FinaleBase(A);
  if (A) A.worldName = KP4_WORLDS[A.world || 0].name;
};

// ---- E. flipper feel ---------------------------------------------------
function kp4FlipperInput(dt) {
  for (let i = 0; i < 2; i++) {
    const f = T.flippers[i];
    if (!f) continue;
    if (f.held && !KP4.flipWas[i]) {
      KP4.flipPress[i] = G.time;
      KP4.catchUntil[i] = G.time + 0.14; // live catch window
      kp4Haptic(8);
    }
    if (!f.held && KP4.flipWas[i]) {
      const heldFor = G.time - KP4.flipPress[i];
      if (heldFor < 0.16) kp4TapPass(f);
    }
    KP4.flipWas[i] = !!f.held;
  }
}
function kp4TapPass(f) {
  for (const b of G.balls) {
    if (b.state !== 'play') continue;
    const dx = b.x - f.px, dy = b.y - f.py;
    if (Math.hypot(dx, dy) > f.len + 28) continue;
    if (b.cradleHold && G.time - b.cradleHold < 0.35 || Math.hypot(b.vx, b.vy) < 260) {
      // tap-pass: short tap sends a cradled ball across to the other flipper
      b.vx = f.side === 0 ? 420 : -420;
      b.vy = -180;
      b.cradleHold = 0;
    }
  }
}
const kp4FeelBase = flipperFeel;
flipperFeel = function (b, f, t, nx, ny) {
  kp4FeelBase(b, f, t, nx, ny);
  const idx = f.side === 0 ? 0 : 1;
  const sp = Math.hypot(b.vx, b.vy);
  // live catch: flipper pressed just before contact deadens the bounce
  if (f.held && G.time < KP4.catchUntil[idx] && ny < -0.15) {
    b.vx *= 0.45; b.vy *= 0.35;
    b.cradleHold = G.time;
  }
  // stronger cradle damping while held up
  if (f.held && Math.abs(f.a - f.up) < 0.05 && ny < -0.25 && t < 0.7 && sp < 640) {
    b.vx *= 0.82; b.vy *= 0.82;
    if (Math.hypot(b.vx, b.vy) < 18) { b.vx = 0; b.vy = 0; }
    b.cradleHold = G.time;
  }
  // post-pass: releasing a cradle lets the ball roll down toward the tip instead of popping up
  if (!f.held && b.cradleHold && G.time - b.cradleHold < 0.22 && t > 0.35) {
    const dir = f.side === 0 ? 1 : -1;
    b.vx += dir * 40;
    b.vy = Math.min(b.vy, 80);
  }
};
const kp4StepBase = stepFlippers;
stepFlippers = function (h) {
  kp4StepBase(h);
  // slightly snappier rise, softer return
  for (const f of T.flippers) {
    if (!f.held && Math.abs(f.w) > 0 && Math.abs(f.a - f.rest) < 0.08) f.w *= 0.6;
  }
};

// optional nudge gesture: swipe up on the lower half
const KP4_SWIPE = new Map();
canvas.addEventListener('touchstart', e => {
  for (const t of e.changedTouches) {
    const [x, y] = toLogical(t);
    KP4_SWIPE.set(t.identifier, { x, y, t: performance.now() });
  }
}, { passive: true });
canvas.addEventListener('touchmove', e => {
  if (G.mode !== 'play') return;
  for (const t of e.changedTouches) {
    const s = KP4_SWIPE.get(t.identifier); if (!s) continue;
    const [x, y] = toLogical(t);
    if (s.y > HUD + 620 && s.y - y > 70 && Math.abs(x - s.x) < 80 && performance.now() - s.t < 420) {
      doNudge(0);
      KP4_SWIPE.delete(t.identifier);
    }
  }
}, { passive: true });

// ---- G. score card -----------------------------------------------------
const kp4FinishBase = finishEntry;
finishEntry = function (handle) {
  try { if (PIC.data) { KP4.cardPic = PIC.data; localStorage.setItem('krocco_pinball_pic_v1', PIC.data); } } catch (e) {}
  return kp4FinishBase(handle);
};
renderScoreCard = function () {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675;
  const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 1200, 675);
  bg.addColorStop(0, '#12352c'); bg.addColorStop(0.55, '#0a1c18'); bg.addColorStop(1, '#06110e');
  x.fillStyle = bg; x.fillRect(0, 0, 1200, 675);
  x.strokeStyle = '#d8b56a'; x.lineWidth = 10; x.strokeRect(18, 18, 1164, 639);
  x.strokeStyle = '#b9f26a'; x.lineWidth = 3; x.strokeRect(34, 34, 1132, 607);
  x.fillStyle = '#ffe08a'; x.font = '54px ' + FONT; x.textAlign = 'left';
  x.fillText('Krocco Pinball by Ogbe', 70, 100);
  const crew = RUN.crew >= 0 && RUN.crew < 5 ? RUN.crew : CREW.sel;
  const pic = KP4.cardPic;
  const art = IMG['cut' + crew] || IMG.ogbe;
  x.save();
  x.beginPath(); x.arc(230, 340, 150, 0, 6.2832); x.clip();
  x.fillStyle = '#082018'; x.fillRect(70, 180, 320, 320);
  if (pic) {
    const im = thumbImage(pic);
    if (im) x.drawImage(im, 80, 190, 300, 300);
    else if (art) x.drawImage(art, 80, 190, 300, 300);
  } else if (art) x.drawImage(art, 70, 180, 320, 340);
  x.restore();
  x.strokeStyle = '#d8b56a'; x.lineWidth = 6; x.beginPath(); x.arc(230, 340, 150, 0, 6.2832); x.stroke();
  const score = Math.floor(G.lastScore || RUN.score || 0);
  x.fillStyle = '#9fc7a8'; x.font = '28px ' + FONT; x.fillText('FINAL SCORE', 450, 180);
  x.fillStyle = '#b9f26a'; x.font = '84px ' + FONT; x.fillText(fmt(score), 450, 270);
  const who = cardWho();
  x.fillStyle = '#fff'; x.font = '36px ' + FONT;
  x.fillText(who.handle ? '@' + who.handle.toUpperCase() : (who.name || 'KROCCO'), 450, 325);
  dailyLoad();
  const goals = dailyGoals(DAILY.day);
  const doneN = goals.filter(g => DAILY.done[g.id] || dailyProgress(g) >= g.goal).length;
  const worlds = KP4.worlds.length ? Array.from(new Set(KP4.worlds)).join(' · ') : 'NONE';
  const stats = [
    ['BEST COMBO', RUN.maxCombo > 1 ? RUN.maxCombo + 'X' : '—'],
    ['WARP WORLDS', worlds],
    ['DAILY GOALS', doneN + '/' + goals.length],
    ['WARPS', String(RUN.acid || 0)],
  ];
  stats.forEach(([l, v], i) => {
    const sx = 450, sy = 380 + i * 52;
    x.fillStyle = '#9fc7a8'; x.font = '22px ' + FONT; x.textAlign = 'left'; x.fillText(l, sx, sy);
    x.fillStyle = '#ffe08a'; x.font = '26px ' + FONT; x.textAlign = 'right';
    const txt = String(v); fitFont(x, txt, 26, 420); x.fillText(txt, 1120, sy);
  });
  x.textAlign = 'left'; x.fillStyle = '#b9f26a'; x.font = '24px ' + FONT;
  x.fillText('0gbe.github.io/krocco-pinball/', 70, 620);
  return c;
};

const KP4_SHARE = { x: 30, y: HUD + 976, w: 172, h: 50 };
const KP4_DL = { x: 214, y: HUD + 976, w: 172, h: 50 };
const KP4_X = { x: 398, y: HUD + 976, w: 172, h: 50 };
drawCardButton = function () {
  if (!cardVisible()) return;
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(24, KP4_SHARE.y - 6, LW - 48, KP4_SHARE.h + 12);
  for (const [r, label] of [[KP4_SHARE, 'SHARE'], [KP4_DL, 'DOWNLOAD'], [KP4_X, 'POST ON X']]) {
    ctx.fillStyle = '#0c140e'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.font = '18px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = LIME;
    ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
  }
  ctx.restore();
};
async function kp4CardBlob() {
  const c = renderScoreCard(); CARD.canvas = c; CARD.preview = true;
  return new Promise(res => { try { c.toBlob(res, 'image/png'); } catch (e) { res(null); } });
}
async function kp4ShareCard() {
  const blob = await kp4CardBlob();
  if (!blob) { CARD.status = 'PREVIEW'; return; }
  try {
    const file = new File([blob], 'krocco-pinball-score.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Krocco Pinball by Ogbe', text: 'Krocco Pinball by Ogbe' });
      CARD.status = 'SHARED'; return;
    }
  } catch (e) { if (e && e.name === 'AbortError') { CARD.status = 'PREVIEW'; return; } }
  try { downloadBlob(blob); CARD.status = 'SAVED'; } catch (e) { CARD.status = 'PREVIEW'; }
}
async function kp4DownloadCard() {
  const blob = await kp4CardBlob();
  if (!blob) { CARD.status = 'PREVIEW'; return; }
  try { downloadBlob(blob); CARD.status = 'SAVED'; } catch (e) { CARD.status = 'PREVIEW'; }
}
function kp4PostX() {
  renderScoreCard(); CARD.preview = true;
  const score = fmt(Math.floor(G.lastScore || 0));
  const who = cardWho();
  const text = 'I scored ' + score + ' on Krocco Pinball by Ogbe' + (who.handle ? ' as @' + who.handle : '') + '. Attach the downloaded score card.';
  const u = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent('https://0gbe.github.io/krocco-pinball/');
  try { const w = window.open(u, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; } catch (e) {}
  CARD.status = 'POST';
}
function kp4CardPointer(x, y) {
  if (y < 162 && y > 124 && x > 446 && x < 520) {
    KP4.voiceOn = !KP4.voiceOn;
    try { localStorage.setItem('krocco_pinball_voice_v1', KP4.voiceOn ? '1' : '0'); } catch (e) {}
    return true;
  }
  if (!cardVisible()) return false;
  if (inRect(KP4_SHARE, x, y)) { kp4ShareCard(); return true; }
  if (inRect(KP4_DL, x, y)) { kp4DownloadCard(); return true; }
  if (inRect(KP4_X, x, y)) { kp4PostX(); return true; }
  // swallow old share/card buttons so they don't double-fire
  if (inRect(SHARE_BTN_L, x, y) || inRect(CARD_BTN, x, y)) return true;
  return false;
}
canvas.addEventListener('touchstart', e => {
  for (const t of e.changedTouches) {
    const [x, y] = toLogical(t);
    if (kp4CardPointer(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
}, { passive: false, capture: true });
canvas.addEventListener('mousedown', e => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / VS, y = (e.clientY - r.top) / VS;
  if (kp4CardPointer(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

const kp4PreviewBase = drawCardPreview;
drawCardPreview = function () {
  kp4PreviewBase();
  if (!CARD.preview) return;
  if (CARD.status === 'POST') {
    ctx.save(); ctx.textAlign = 'center'; ctx.font = '15px ' + BODY; ctx.fillStyle = PAPER;
    ctx.fillText('Download the card, then attach it to your X post.', LW / 2, HUD + 690);
    ctx.restore();
  }
};

// frame hooks
const kp4RenderBase = render;
render = function (dt) {
  kp4MouthMood(dt);
  kp4FlipperInput(dt);
  kp4RenderBase(dt);
  kp4DrawNight();
  kp4DrawVoiceToggle();
  if (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0) drawCardButton();
  kp4UpdateLayers();
  if (dt > 1 / 28) KP4.fpsSlow += dt; else KP4.fpsSlow = Math.max(0, KP4.fpsSlow - dt);
  if (KP4.fpsSlow > 1.5) KP4.lowPower = true;
};

if (window.KP) {
  window.KP.kp4 = KP4;
  window.KP.kp4Worlds = KP4_WORLDS;
  window.KP.renderScoreCard = () => renderScoreCard();
}


const kp4DailyPanelBase = drawDailyPanel;
drawDailyPanel = function (y, compact) {
  if (compact === 'tiny' && G.mode === 'scores' && !G.menuBoard && G.lastScore > 0) return;
  return kp4DailyPanelBase(y, compact);
};

// ====================================================================
// KROCCO UPDATE 5: Daily Swamp Challenge + online daily board,
// distinct warp-world rules and music, stronger day-to-night,
// Holder Wizard Mode (player Krocco ball).
// Daily reset uses America/Puerto_Rico, which is UTC-4 all year.
// ====================================================================

const KP5 = {
  day: '',
  challenge: null,
  progress: 0,
  done: false,
  ballMouth: 0,
  warpGoals: 0,
  board: [],
  boardOk: null,
  boardOpen: false,
  fetching: false,
  badgeT: 0,
  money: [],
  moneyStreak: 0,
  moneyCaught: 0,
  bubbles: [],
  bubbleSeq: 0,
  wiz: false,
  wizT: 0,
  wizLadder: 0,
  wizPic: null,
  lastWorldMusic: -1,
};

function kp5Day(now) {
  const t = (now || Date.now()) - 4 * 3600 * 1000; // Puerto Rico = UTC-4, no DST
  const d = new Date(t);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
function kp5ResetIn() {
  const t = Date.now() - 4 * 3600 * 1000;
  const d = new Date(t);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) ;
  const ms = next - t;
  const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000);
  return h + 'H ' + String(m).padStart(2, '0') + 'M';
}
const KP5_CHALLENGES = [
  { id: 'mouth5', text: 'HIT CROC MOUTH 5X IN ONE BALL', goal: 5 },
  { id: 'logjam', text: 'FINISH LOG JAM', goal: 1 },
  { id: 'warp3', text: 'COLLECT 3 WARP GOALS', goal: 3 },
  { id: 'mouth3', text: 'HIT CROC MOUTH 3X IN ONE BALL', goal: 3 },
];
function kp5Pick(day) {
  let h = 2166136261;
  const s = 'swamp-' + day;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return KP5_CHALLENGES[(h >>> 0) % KP5_CHALLENGES.length];
}
function kp5Load() {
  const day = kp5Day();
  if (KP5.day === day && KP5.challenge) return;
  KP5.day = day;
  KP5.challenge = kp5Pick(day);
  KP5.progress = 0;
  KP5.done = false;
  KP5.ballMouth = 0;
  try {
    const o = JSON.parse(localStorage.getItem('krocco_daily_swamp_v1') || 'null');
    if (o && o.day === day) { KP5.progress = o.progress || 0; KP5.done = !!o.done; }
  } catch (e) {}
}
function kp5Save() {
  try { localStorage.setItem('krocco_daily_swamp_v1', JSON.stringify({ day: KP5.day, progress: KP5.progress, done: KP5.done })); } catch (e) {}
}
function kp5Complete() {
  if (KP5.done) return;
  KP5.done = true;
  KP5.progress = KP5.challenge.goal;
  KP5.badgeT = 3.4;
  kp5Save();
  callout('DAILY SWAMP CHALLENGE', KP5.challenge.text, GOLD, 2.6);
  kp5Submit();
}
function kp5NoteMouth() {
  kp5Load();
  if (KP5.challenge.id !== 'mouth5' && KP5.challenge.id !== 'mouth3') return;
  KP5.ballMouth++;
  KP5.progress = Math.max(KP5.progress, KP5.ballMouth);
  kp5Save();
  if (KP5.ballMouth >= KP5.challenge.goal) kp5Complete();
}
function kp5NoteMode(id) {
  kp5Load();
  if (KP5.challenge.id === 'logjam' && id === 2) { KP5.progress = 1; kp5Complete(); }
}
function kp5NoteWarpGoals(A) {
  kp5Load();
  if (!A || KP5.challenge.id !== 'warp3') return;
  const n = (A.goalFlies ? 1 : 0) + (A.goalWarp ? 1 : 0) + (A.goalLilies ? 1 : 0) + (A.moneyGoal ? 1 : 0) + (A.bubbleGoal ? 1 : 0);
  KP5.warpGoals = Math.max(KP5.warpGoals, n);
  KP5.progress = Math.max(KP5.progress, Math.min(3, n));
  kp5Save();
  if (KP5.progress >= 3) kp5Complete();
}

const KP5_DAILY_URL = 'https://mantledb.sh/v2/ogbe-krocco-pinball-7f3a/daily';
function kp5CleanDaily(e) {
  if (!e || typeof e !== 'object') return null;
  const s = Math.floor(Number(e.s));
  if (!isFinite(s) || s <= 0 || s > 1e12) return null;
  const id = typeof e.id === 'string' && /^[a-z0-9-]{4,40}$/.test(e.id) ? e.id : '';
  if (!id) return null;
  const day = typeof e.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.day) ? e.day : '';
  if (!day) return null;
  return { id, day, n: cleanName(e.n, 15) || 'KROCCO', h: cleanHandle(e.h), s, t: Number(e.t) || Date.now(), img: cleanImg(e.img) };
}
function kp5MergeDaily(a, b) {
  const m = new Map();
  for (const e of [...(a || []), ...(b || [])]) {
    const c = kp5CleanDaily(e); if (!c) continue;
    const p = m.get(c.id); if (!p || c.s > p.s) m.set(c.id, c);
  }
  return [...m.values()].sort((x, y) => y.s - x.s).slice(0, 80);
}
function kp5FetchDaily() {
  if (headless || KP5.fetching) return Promise.resolve();
  KP5.fetching = true;
  return fetch(KP5_DAILY_URL, { cache: 'no-store' }).then(r => r.status === 404 ? { entries: [] } : r.json()).then(j => {
    KP5.board = kp5MergeDaily(j && j.entries, KP5.board);
    KP5.boardOk = true; KP5.fetching = false;
  }).catch(() => { KP5.boardOk = false; KP5.fetching = false; });
}
function kp5Submit() {
  if (headless || !KP5.done) return;
  kp5Load();
  const h = storedHandle();
  const img = KP4.cardPic || '';
  const entry = { id: (cloudId() + '-' + KP5.day.replace(/-/g, '')).slice(0, 40), day: KP5.day, n: h ? h.toUpperCase().slice(0, 15) : 'KROCCO', h, s: Math.max(1, Math.floor(G.score || G.lastScore || 1)), t: Date.now(), img };
  KP5.board = kp5MergeDaily(KP5.board, [entry]);
  fetch(KP5_DAILY_URL, { cache: 'no-store' }).then(r => r.status === 404 ? { entries: [] } : r.json()).catch(() => ({ entries: [] })).then(j => {
    const merged = kp5MergeDaily(j && j.entries, [entry]);
    return fetch(KP5_DAILY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 1, entries: merged }) });
  }).then(() => kp5FetchDaily()).catch(() => { KP5.boardOk = false; });
}

const kp5DailyPanelBase = drawDailyPanel;
drawDailyPanel = function (y, compact) {
  if (compact === 'tiny' && G.mode === 'scores' && !G.menuBoard && G.lastScore > 0) return;
  if (G.mode === 'title' || G.mode === 'attract' || compact === true) {
    kp5Load();
    const c = KP5.challenge;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '15px ' + FONT; ctx.fillStyle = GOLD;
    ctx.fillText('DAILY SWAMP CHALLENGE · ' + KP5.day, LW / 2, y);
    ctx.font = '16px ' + FONT; ctx.fillStyle = KP5.done ? LIME : PAPER;
    fitFont(ctx, (KP5.done ? 'DONE · ' : '') + c.text, 16, 500);
    ctx.fillText((KP5.done ? 'DONE · ' : '') + c.text, LW / 2, y + 28);
    ctx.font = '13px ' + FONT; ctx.fillStyle = '#d9f7c8';
    ctx.fillText('PROGRESS ' + Math.min(KP5.progress, c.goal) + '/' + c.goal + '   ·   RESETS IN ' + kp5ResetIn() + '  (PUERTO RICO)', LW / 2, y + 52);
    ctx.fillStyle = LIME; ctx.font = '13px ' + FONT;
    ctx.fillText(KP5.done ? 'BADGE EARNED · TAP FOR DAILY BOARD' : 'TAP FOR TODAY\'S DAILY BOARD', LW / 2, y + 76);
    ctx.restore();
    return;
  }
  return kp5DailyPanelBase(y, compact);
};

function kp5DrawBoard() {
  if (!KP5.boardOpen) return;
  kp5Load();
  ctx.save();
  ctx.fillStyle = 'rgba(4,10,8,0.88)'; ctx.fillRect(0, 0, LW, LH);
  kpWoodPanel(36, HUD + 80, LW - 72, 860, 18);
  ctx.textAlign = 'center';
  ctx.font = '28px ' + FONT; ctx.fillStyle = '#ffe08a';
  ctx.fillText('DAILY SWAMP BOARD', LW / 2, HUD + 140);
  ctx.font = '15px ' + FONT; ctx.fillStyle = PAPER;
  fitFont(ctx, KP5.challenge.text, 15, 500);
  ctx.fillText(KP5.challenge.text, LW / 2, HUD + 172);
  ctx.fillStyle = '#d9f7c8'; ctx.font = '13px ' + FONT;
  ctx.fillText(KP5.day + ' · RESETS IN ' + kp5ResetIn() + ' · PUERTO RICO DAY', LW / 2, HUD + 198);
  const rows = KP5.board.filter(e => e.day === KP5.day).sort((a, b) => b.s - a.s).slice(0, 10);
  if (KP5.boardOk === null || (KP5.fetching && !rows.length)) {
    ctx.fillStyle = '#ffe08a'; ctx.font = '20px ' + FONT; ctx.fillText('LOADING DAILY BOARD…', LW / 2, HUD + 420);
  } else if (KP5.boardOk === false && !rows.length) {
    ctx.fillStyle = '#ffb36b'; ctx.font = '20px ' + FONT; ctx.fillText('DAILY BOARD UNREACHABLE', LW / 2, HUD + 420);
  } else if (!rows.length) {
    ctx.fillStyle = '#d9f7c8'; ctx.font = '18px ' + FONT; ctx.fillText('NO DAILY SCORES YET. BE THE FIRST.', LW / 2, HUD + 420);
  }
  rows.forEach((e, i) => {
    const y = HUD + 250 + i * 54;
    ctx.textAlign = 'left'; ctx.font = '24px ' + FONT; ctx.fillStyle = i === 0 ? GOLD : PAPER;
    ctx.fillText((i + 1) + '.', 70, y);
    const th = thumbImage(e.img);
    if (th) { ctx.save(); ctx.beginPath(); ctx.arc(139, y - 8, 18, 0, 6.2832); ctx.clip(); ctx.drawImage(th, 121, y - 26, 36, 36); ctx.restore(); }
    const label = e.h ? e.h.toUpperCase() : e.n;
    ctx.fillText(label, 172, y);
    if (e.h) { ctx.font = '13px ' + FONT; ctx.fillStyle = LIME; ctx.fillText('@' + e.h, 172, y + 16); }
    ctx.textAlign = 'right'; ctx.font = '24px ' + FONT; ctx.fillStyle = '#fff'; ctx.fillText(fmt(e.s), LW - 70, y);
  });
  ctx.textAlign = 'center'; ctx.font = '16px ' + FONT; ctx.fillStyle = LIME;
  ctx.fillText('TAP TO CLOSE', LW / 2, HUD + 900);
  ctx.restore();
}

function kp5MenuTap(x, y) {
  if (KP5.boardOpen) { KP5.boardOpen = false; return true; }
  if ((G.mode === 'title' || G.mode === 'attract') && y > HUD + 850 && y < HUD + 1000 && x > 30 && x < LW - 30) {
    KP5.boardOpen = true; KP5.boardOk = KP5.board.length ? KP5.boardOk : null; kp5FetchDaily(); return true;
  }
  return false;
}
canvas.addEventListener('touchstart', e => {
  for (const t of e.changedTouches) {
    const [x, y] = toLogical(t);
    if (kp5MenuTap(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
}, { passive: false, capture: true });
canvas.addEventListener('mousedown', e => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / VS, y = (e.clientY - r.top) / VS;
  if (kp5MenuTap(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

const kp5Saucer = saucerHit;
saucerHit = function (b) {
  const r = kp5Saucer(b);
  kp5NoteMouth();
  return r;
};
const kp5ModeProgress = modeProgress;
modeProgress = function (n, x, y) {
  const md = G.md;
  const before = md ? md.prog : 0;
  const r = kp5ModeProgress(n, x, y);
  if (md && md.id === 2 && before < md.goal && G.done[2]) kp5NoteMode(2);
  return r;
};
const kp5StartBall = startBall;
startBall = function () {
  KP5.ballMouth = 0;
  return kp5StartBall();
};

// ---- D upgrades: world rules ----
function kp5InitWorld(A) {
  if (!A || A.kp5) return;
  A.kp5 = true;
  if (A.world === 1) {
    A.money = [];
    A.moneyStreak = 0;
    A.moneyCaught = 0;
    A.moneyGoal = false;
    for (let i = 0; i < 8; i++) A.money.push({ x: rand(60, 500), y: rand(-200, 200), vy: rand(90, 160), kind: i % 2, got: false });
  }
  if (A.world === 2) {
    A.bubbles = [];
    A.bubbleSeq = 0;
    A.bubbleGoal = false;
    const spots = [[140, 280], [300, 240], [430, 320], [180, 470], [360, 500], [250, 680]];
    spots.forEach((p, i) => A.bubbles.push({ x: p[0], y: p[1], n: i + 1, got: false, ph: i }));
  }
}
function kp5WorldUpdate(dt) {
  const A = G.acid; if (!A) return;
  kp5InitWorld(A);
  if (A.world === 1) {
    for (const m of A.money) {
      if (m.got) { m.resp = (m.resp || 0) - dt; if (m.resp <= 0) { m.got = false; m.y = -20; m.x = rand(60, 500); } continue; }
      m.y += m.vy * dt;
      if (m.y > 1040) { m.y = -30; m.x = rand(60, 500); A.moneyStreak = 0; }
      for (const b of G.balls) {
        if (b.state !== 'play' && b.state !== 'acidhold') continue;
        if (Math.hypot(b.x - m.x, b.y - m.y) < 28) {
          m.got = true; m.resp = 0.8;
          A.moneyCaught++; A.moneyStreak++;
          const v = addScore(40000 * Math.min(8, A.moneyStreak));
          pop(m.x, m.y, 'STACK x' + A.moneyStreak + ' +' + fmt(v), GOLD);
          if (A.moneyCaught >= 12 && !A.moneyGoal) { A.moneyGoal = true; kpGoalDone('MONEY STACKS CAUGHT'); }
        }
      }
      for (const f of T.flippers) {
        if (!f) continue;
        const fx = f.px + Math.cos(f.a) * f.len * 0.6, fy = f.py + Math.sin(f.a) * f.len * 0.6;
        if (!m.got && Math.hypot(fx - m.x, fy - m.y) < 36) {
          m.got = true; m.resp = 0.8;
          A.moneyCaught++; A.moneyStreak++;
          addScore(40000 * Math.min(8, A.moneyStreak));
          if (A.moneyCaught >= 12 && !A.moneyGoal) { A.moneyGoal = true; kpGoalDone('MONEY STACKS CAUGHT'); }
        }
      }
    }
  }
  if (A.world === 2) {
    for (const b of G.balls) {
      if (b.state !== 'play') continue;
      // buoyancy: float upward a little and damp speed
      b.vy -= 1250 * dt;
      b.vx *= Math.pow(0.55, dt);
      b.vy *= Math.pow(0.72, dt);
    }
    for (const bub of A.bubbles) {
      if (bub.got) continue;
      for (const b of G.balls) {
        if (b.state !== 'play') continue;
        if (Math.hypot(b.x - bub.x, b.y - bub.y) < 26) {
          if (bub.n === A.bubbleSeq + 1) {
            bub.got = true; A.bubbleSeq++;
            addScore(120000 * A.bubbleSeq, bub.x, bub.y, 'BUBBLE ' + bub.n);
            if (A.bubbleSeq >= A.bubbles.length) { A.bubbleGoal = true; kpGoalDone('LILY MAZE CLEARED'); }
          } else {
            pop(bub.x, bub.y, 'NEXT BUBBLE ' + (A.bubbleSeq + 1), '#9fffe8');
          }
        }
      }
    }
  }
  kp5NoteWarpGoals(A);
}

function kp5DrawWorldBits() {
  const A = G.acid; if (!A) return;
  ctx.save();
  if (A.world === 1 && A.money) {
    for (const m of A.money) {
      if (m.got) continue;
      const y = m.y + HUD;
      if (m.kind) {
        ctx.fillStyle = '#ffd45a'; ctx.beginPath(); ctx.ellipse(m.x, y, 12, 15, 0.2, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#7a4e0c'; ctx.font = '12px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('$', m.x, y + 4);
      } else {
        for (let k = 0; k < 3; k++) { ctx.fillStyle = k % 2 ? '#3f8f46' : '#2f7438'; ctx.fillRect(m.x - 16, y - 10 + k * 7, 32, 6); }
      }
    }
    ctx.textAlign = 'left'; ctx.font = '14px ' + FONT; ctx.fillStyle = '#ffe08a';
    ctx.fillText('MONEY STREAK x' + (A.moneyStreak || 0) + '  ·  ' + (A.moneyCaught || 0) + '/12', 16, HUD + 210);
  }
  if (A.world === 2 && A.bubbles) {
    for (const bub of A.bubbles) {
      const y = bub.y + HUD;
      const next = !bub.got && bub.n === (A.bubbleSeq || 0) + 1;
      ctx.beginPath(); ctx.arc(bub.x, y, next ? 18 : 14, 0, 6.2832);
      ctx.fillStyle = bub.got ? 'rgba(180,255,220,0.15)' : next ? 'rgba(190,245,255,0.55)' : 'rgba(160,220,240,0.28)';
      ctx.fill();
      ctx.strokeStyle = next ? '#fff' : '#b8f0ff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#083040'; ctx.font = '14px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(bub.n), bub.x, y + 1);
    }
  }
  ctx.restore();
}

// distinct music layers per world
const KP5_MUSIC = { nodes: null };
function kp5EnsureWorldMusic() {
  if (KP5_MUSIC.nodes || headless || !KP4.layerCtx) return;
  const c = KP4.layerCtx;
  if (c.state !== 'running') return;
  try {
    const mk = (freq, type, gain) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
      const g = c.createGain(); g.gain.value = 0;
      o.connect(g); g.connect(c.destination); o.start();
      return { o, g };
    };
    KP5_MUSIC.nodes = {
      gold: mk(196, 'triangle', 0),
      gold2: mk(247, 'sine', 0),
      water: mk(110, 'sine', 0),
      water2: mk(164.8, 'triangle', 0),
      vortex: mk(146.8, 'sawtooth', 0),
    };
  } catch (e) {}
}
function kp5WorldMusic() {
  kp5EnsureWorldMusic();
  const n = KP5_MUSIC.nodes; if (!n) return;
  const c = KP4.layerCtx;
  const w = G.acid ? (G.acid.world || 0) : -1;
  const set = (node, v) => { try { node.g.gain.setTargetAtTime(v, c.currentTime, 0.3); } catch (e) {} };
  set(n.vortex, w === 0 ? 0.035 : 0);
  set(n.gold, w === 1 ? 0.05 : 0);
  set(n.gold2, w === 1 ? 0.03 : 0);
  set(n.water, w === 2 ? 0.045 : 0);
  set(n.water2, w === 2 ? 0.025 : 0);
  if (w === 1) { try { n.gold.o.frequency.setTargetAtTime(196 * (1 + 0.02 * Math.sin(G.time * 6)), c.currentTime, 0.1); } catch (e) {} }
  if (w === 2) { try { n.water.o.frequency.setTargetAtTime(98, c.currentTime, 0.4); } catch (e) {} }
}

// stronger night
kp4NightAmount = function () {
  const byBall = clamp((G.ballNum - 1) / Math.max(1, G.ballsPerGame - 1), 0, 1);
  const byScore = clamp(G.score / 3500000, 0, 1);
  return clamp(byBall * 0.4 + byScore * 0.85, 0, 1);
};
const kp5NightBase = kp4DrawNight;
kp4DrawNight = function () {
  if (G.acid || (G.mode !== 'play' && G.mode !== 'paused' && G.mode !== 'bonus')) return;
  const n = kp4NightAmount();
  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  // stronger grade
  ctx.globalCompositeOperation = 'multiply';
  const r = Math.round(255 - n * 150), g = Math.round(220 - n * 120), b = Math.round(180 - n * 40);
  ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + (0.22 + n * 0.42) + ')';
  ctx.fillRect(0, HUD, LW, TH);
  ctx.globalCompositeOperation = 'source-over';
  if (n < 0.55) {
    ctx.fillStyle = 'rgba(255,120,40,' + (0.16 * (1 - n)) + ')';
    ctx.fillRect(0, HUD, LW, TH);
  } else {
    ctx.fillStyle = 'rgba(10,18,48,' + (0.18 + (n - 0.55) * 0.35) + ')';
    ctx.fillRect(0, HUD, LW, TH);
  }
  // moon rises from below the top edge
  const rise = clamp((n - 0.15) / 0.75, 0, 1);
  const mx = 455, my = HUD + 250 - rise * 150;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  glowAt('#e7f0ff', mx, my, 70 + rise * 50, 0.25 + rise * 0.45);
  ctx.restore();
  ctx.fillStyle = 'rgba(236,242,255,' + (0.55 + rise * 0.4) + ')';
  ctx.beginPath(); ctx.arc(mx, my, 26 + rise * 8, 0, 6.2832); ctx.fill();
  ctx.fillStyle = 'rgba(12,22,40,0.55)';
  ctx.beginPath(); ctx.arc(mx + 12, my - 6, 22 + rise * 6, 0, 6.2832); ctx.fill();
  const flies = KP4.lowPower ? Math.round(3 + n * 4) : Math.round(6 + n * 22);
  while (KP4_FLIES.length < flies) KP4_FLIES.push({ x: rand(40, 560), y: rand(80, 1000), p: rand(0, 6.28), s: rand(0.4, 1.1) });
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < flies; i++) {
    const f = KP4_FLIES[i];
    const x = f.x + Math.sin(G.time * f.s + f.p) * 18;
    const y = f.y + Math.cos(G.time * f.s * 0.7 + f.p) * 12;
    glowAt('#ffe680', x, y + HUD, 10, 0.35 + n * 0.55);
  }
  ctx.restore();
};

// ---- H. holder wizard ----
function kp5PlayerArt() {
  const pic = KP4.cardPic;
  if (pic) { const im = thumbImage(pic); if (im) return im; }
  const crew = CREW.sel >= 0 ? CREW.sel : 0;
  return IMG['face' + crew] || IMG['cut' + crew] || IMG.ogbe;
}
function kp5StartHolderWizard() {
  if (!G.wizard) startWizard();
  KP5.wiz = true;
  KP5.wizT = 45;
  KP5.wizLadder = 0;
  G.wizT = Math.max(G.wizT || 0, 45);
  callout('KROCCO WIZARD', 'YOUR KROCCO IS THE BALL', GOLD, 2.8);
  kp4Say('wizard');
}
const kp5WizardBase = startWizard;
startWizard = function () {
  const r = kp5WizardBase();
  KP5.wiz = true;
  KP5.wizT = 45;
  KP5.wizLadder = 0;
  return r;
};
function kp5WizardUpdate(dt) {
  if (!KP5.wiz) return;
  if (!G.wizard && G.mode === 'play') { KP5.wiz = false; return; }
  KP5.wizT -= dt;
  if (KP5.wizT <= 0) {
    const v = addScore(2000000 + KP5.wizLadder * 500000);
    callout('WIZARD FINISH', 'LADDER ' + KP5.wizLadder + ' · +' + fmt(v), GOLD, 2.4);
    KP5.wiz = false;
  }
}
const kp5DrawBallBase = drawBall;
drawBall = function (b) {
  if (!KP5.wiz || G.acid) return kp5DrawBallBase(b);
  const x = b.x, y = b.y + HUD, r = Math.max(32, b.r * 2.9);
  const art = kp5PlayerArt();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glowAt('#ffe08a', x, y, 34, 0.55);
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(G.time * 3.2);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.clip();
  if (art) ctx.drawImage(art, -r, -r, r * 2, r * 2);
  else { ctx.fillStyle = '#6fbf62'; ctx.fill(); }
  ctx.restore();
  ctx.save(); ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke(); ctx.restore();
};
function kp5WizardLights() {
  if (!KP5.wiz || G.acid) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  const hue = (G.time * 80) % 360;
  ctx.fillStyle = 'hsla(' + hue + ',90%,55%,0.08)';
  ctx.fillRect(0, HUD, LW, TH);
  for (let i = 0; i < 5; i++) {
    const a = G.time * 1.4 + i * 1.2;
    glowAt('hsl(' + ((hue + i * 50) % 360) + ',100%,60%)', 300 + Math.cos(a) * 180, HUD + 520 + Math.sin(a) * 260, 80, 0.18);
  }
  ctx.restore();
  ctx.save();
  ctx.textAlign = 'center'; ctx.font = '16px ' + FONT; ctx.fillStyle = '#ffe08a';
  ctx.fillText('KROCCO WIZARD  ' + Math.ceil(Math.max(0, KP5.wizT)) + 'S   LADDER ' + KP5.wizLadder, LW / 2, HUD + 78);
  ctx.restore();
}
const kp5Shot = shotMade;
shotMade = function (shot, b) {
  const r = kp5Shot(shot, b);
  if (KP5.wiz && G.wizard) {
    KP5.wizLadder++;
    const v = addScore(500000 * KP5.wizLadder);
    pop(b ? b.x : 280, b ? b.y : 500, 'LADDER ' + KP5.wizLadder + ' +' + fmt(v), GOLD);
  }
  return r;
};

// score card daily status
const kp5CardBase = renderScoreCard;
renderScoreCard = function () {
  const c = kp5CardBase();
  kp5Load();
  const x = c.getContext('2d');
  x.fillStyle = '#0a1c18'; x.fillRect(430, 470, 700, 36);
  x.fillStyle = '#9fc7a8'; x.font = '22px ' + FONT; x.textAlign = 'left';
  x.fillText('DAILY CHALLENGE', 450, 496);
  x.fillStyle = '#ffe08a'; x.font = '24px ' + FONT; x.textAlign = 'right';
  const status = KP5.done ? 'COMPLETE' : (Math.min(KP5.progress, KP5.challenge.goal) + '/' + KP5.challenge.goal);
  x.fillText(status, 1120, 496);
  return c;
};

const kp5RenderBase = render;
render = function (dt) {
  kp5WorldUpdate(dt);
  kp5WizardUpdate(dt);
  kp5RenderBase(dt);
  kp5DrawWorldBits();
  kp5WizardLights();
  if (KP5.badgeT > 0) {
    KP5.badgeT -= dt;
    ctx.save(); ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(20,12,4,0.78)'; ctx.fillRect(80, HUD + 200, LW - 160, 70);
    ctx.font = '22px ' + FONT; ctx.fillStyle = GOLD;
    ctx.fillText('DAILY BADGE', LW / 2, HUD + 230);
    ctx.font = '14px ' + FONT; ctx.fillStyle = PAPER;
    ctx.fillText(KP5.challenge ? KP5.challenge.text : '', LW / 2, HUD + 254);
    ctx.restore();
  }
  kp5DrawBoard();
  kp5WorldMusic();
};

if (window.KP) {
  window.KP.kp5 = KP5;
  window.KP.startHolderWizard = kp5StartHolderWizard;
  window.KP.kp5Complete = kp5Complete;
  window.KP.kp5Submit = kp5Submit;
  window.KP.kp5Day = kp5Day;
  window.KP.kp5FetchDaily = kp5FetchDaily;
}
kp5Load();
kp5FetchDaily();


// ====================================================================
// KROCCO UPDATE 6:
// 1. Tuned Table (musical key/scale quantized to groove + Export My Song)
// 2. Table That Follows The Collection (weekly-art.json + menu credit)
// 3. Protected Highscore Board (sanity checks, run summary hash, write-protected hide list)
// 4. Smoothness Pass (offscreen HUD/night caches, particle pooling, zero per-frame shadowBlur)
// 5. Clean Playfield (dimmed deck, glowing animated shot arrows, non-overlapping HUD banner)
// ====================================================================

const KP6 = {
  // 1. Tuned Table & Song Export
  tuneBus: null,
  voices: [],
  noteLog: [],
  stepIdx: 0,
  bpm: 108,
  rec: null,
  recChunks: [],
  recMime: '',
  recBlob: null,
  recUrl: '',
  recExt: 'wav',
  songOpen: false,
  songStatus: '',
  // 2. Weekly Collection Art
  weeklyData: null,
  weeklyActive: null,
  weeklyBgImg: null,
  weeklyCapImg: null,
  fakeDate: '',
  // 3. Board Protection & Moderation
  modUrl: 'https://mantledb.sh/v2/ogbe-krocco-pinball-mod-9c2e/hidden',
  hiddenIds: new Set(),
  hiddenHandles: new Set(),
  modLoaded: false,
  run: { startTs: 0, dur: 0, balls: 1, modes: 0, warps: 0, hits: 0 },
  // 4. Offscreen caches
  hudCache: null,
  hudCacheKey: '',
  nightCache: null,
  nightCacheStep: -1,
  // 5. Lit shot feedback
  shotPop: { text: '', col: '#b9f26a', t: 0, x: 300, y: 500 },
};

// Existing real legacy scores preserved intact
const KP6_LEGACY_IDS = new Set([
  '81504989887593ce-2ea96300', '81504989887593ce-6da903ae', '207b89f2f6396833-00019d49',
  '81504989887593ce-041f0481', 'a9cc07fff02f260a-42cedc2b', '207b89f2f6396833-a3d24324',
  'd5297bcf0e51d0b1-5d503572', '5d694cac7691a9de-21b280f5', '99d1a1c9827b4c29-ec0ad808',
  '207b89f2f6396833-54de8e3a', '4c5f874688ba3e37-a9e62a3f', '4c5f874688ba3e37-2e0d5cc6',
  '207b89f2f6396833-7b9a0265', '81504989887593ce-22d0fcdd'
]);

// ====================================================================
// 1. TUNED TABLE + EXPORT MY SONG
// ====================================================================
const KP6_SCALES = {
  day:    { name: 'C MAJOR PENTATONIC', root: 60, notes: [0, 2, 4, 7, 9, 12, 14, 16, 19] },
  night:  { name: 'D DORIAN',           root: 62, notes: [0, 2, 3, 5, 7, 9, 10, 12, 14] },
  vortex: { name: 'F# MINOR PENTATONIC',root: 66, notes: [0, 3, 5, 7, 10, 12, 15, 17] },
  gold:   { name: 'G MIXOLYDIAN',       root: 67, notes: [0, 2, 4, 7, 9, 10, 12, 14] },
  water:  { name: 'E LYDIAN',           root: 64, notes: [0, 2, 4, 6, 7, 11, 12, 14] },
  wizard: { name: 'A MAJOR FANFARE',    root: 69, notes: [0, 2, 4, 7, 9, 11, 12, 16] },
};

function kp6CurrentScale() {
  if (KP5 && KP5.wiz) return KP6_SCALES.wizard;
  if (G.acid) {
    const w = G.acid.world || 0;
    return w === 1 ? KP6_SCALES.gold : w === 2 ? KP6_SCALES.water : KP6_SCALES.vortex;
  }
  return kp4NightAmount() >= 0.45 ? KP6_SCALES.night : KP6_SCALES.day;
}
function kp6MidiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

function kp6EnsureTuneBus() {
  const ac = Audio.ctx && Audio.ctx();
  const bus = Audio.bus && Audio.bus();
  if (!ac || !bus || ac.state === 'closed') return null;
  if (!KP6.tuneBus || KP6.tuneBus.context !== ac) {
    const g = ac.createGain();
    g.gain.value = 0.24;
    g.connect(bus);
    KP6.tuneBus = g;
  }
  return { ac, out: KP6.tuneBus };
}

function kp6DuckTune(dur) {
  if (!KP6.tuneBus) return;
  const ac = KP6.tuneBus.context;
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime;
  try {
    KP6.tuneBus.gain.cancelScheduledValues(t);
    KP6.tuneBus.gain.setTargetAtTime(0.06, t, 0.03);
    KP6.tuneBus.gain.setTargetAtTime(0.24, t + (dur || 0.9), 0.14);
  } catch (e) {}
}

function kp6PlayNote(kind, degreeHint) {
  KP6.run.hits++;
  const sc = kp6CurrentScale();
  const deg = ((degreeHint != null ? degreeHint : KP6.stepIdx++) % sc.notes.length + sc.notes.length) % sc.notes.length;
  let midi = sc.root + sc.notes[deg];
  let wave = 'triangle', dur = 0.22, vol = 0.34;
  if (kind === 'flip')    { midi -= 12; wave = 'sine'; dur = 0.14; vol = 0.24; }
  else if (kind === 'bumper') { wave = 'triangle'; dur = 0.24; vol = 0.38; }
  else if (kind === 'sling')  { midi += 2; wave = 'sine'; dur = 0.18; vol = 0.30; }
  else if (kind === 'spin')   { midi += 12; wave = 'sine'; dur = 0.12; vol = 0.22; }
  else if (kind === 'lane')   { midi += 12; wave = 'triangle'; dur = 0.28; vol = 0.30; }
  else if (kind === 'drop')   { wave = 'sawtooth'; dur = 0.20; vol = 0.20; }
  else if (kind === 'saucer') { wave = 'triangle'; dur = 0.42; vol = 0.42; }
  else if (kind === 'jackpot'){ midi += 12; wave = 'triangle'; dur = 0.55; vol = 0.46; }
  const freq = kp6MidiHz(midi);

  // Always log note for offline WAV fallback (rolling 35s window)
  const nowMs = Date.now();
  KP6.noteLog.push({ t: nowMs, freq, dur, wave, vol, kind, root: kp6MidiHz(sc.root - 24) });
  const cutoff = nowMs - 35000;
  while (KP6.noteLog.length > 260 || (KP6.noteLog.length && KP6.noteLog[0].t < cutoff)) KP6.noteLog.shift();

  if (headless || Audio.muted) return;
  const tb = kp6EnsureTuneBus();
  if (!tb || tb.ac.state !== 'running') return;
  const { ac, out } = tb;

  // Quantize to 16th-note grid (108 BPM), capped at 90ms so it stays snappy
  const step = 60 / KP6.bpm / 4;
  const now = ac.currentTime;
  const nextGrid = Math.ceil(now / step) * step;
  const start = (nextGrid - now) <= 0.09 ? nextGrid : now + 0.004;

  // Voice limit: max 6 concurrent tonal voices
  while (KP6.voices.length >= 6) {
    const old = KP6.voices.shift();
    try { old.g.gain.setTargetAtTime(0.0001, now, 0.015); old.o.stop(now + 0.05); } catch (e) {}
  }
  try {
    const o = ac.createOscillator();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(freq, start);
    f.type = 'lowpass';
    f.frequency.setValueAtTime(kind === 'drop' ? 1400 : 2800, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(f); f.connect(g); g.connect(out);
    o.start(start);
    o.stop(start + dur + 0.03);
    const v = { o, g };
    KP6.voices.push(v);
    o.onended = () => {
      const idx = KP6.voices.indexOf(v);
      if (idx >= 0) KP6.voices.splice(idx, 1);
      try { o.disconnect(); f.disconnect(); g.disconnect(); } catch (e) {}
    };
  } catch (e) {}
}

// Hook Audio.S hit sounds to layer musical notes
(function kp6HookAudioS() {
  const wrap = (name, kind, degFn) => {
    const orig = Audio.S[name];
    if (typeof orig !== 'function') return;
    Audio.S[name] = function (...args) {
      const r = orig.apply(this, args);
      kp6PlayNote(kind, degFn ? degFn(...args) : undefined);
      return r;
    };
  };
  wrap('bumper',  'bumper',  (i) => (i || 0) * 2 + (KP6.stepIdx++ % 3));
  wrap('sling',   'sling',   () => 2 + (KP6.stepIdx++ % 4));
  wrap('drop',    'drop',    (n) => (n || 0) % 5);
  wrap('punch',   'drop',    (n) => 1 + ((n || 0) % 4));
  wrap('spin',    'spin',    (v) => KP6.stepIdx++);
  wrap('lane',    'lane',    (i) => 3 + ((i || 0) % 5));
  wrap('flipper', 'flip',    (side) => side ? 4 : 0);
  wrap('saucer',  'saucer',  () => 4);
  wrap('ramp',    'lane',    () => 5 + (KP6.stepIdx++ % 3));
  wrap('jackpot', 'jackpot', () => 7);
})();

// Duck tuned notes whenever a Krocco voice callout plays
if (typeof kp4Say === 'function') {
  const kp6SayBase = kp4Say;
  kp4Say = function (key) {
    kp6DuckTune(1.1);
    return kp6SayBase(key);
  };
}

// ---- Rolling 30-second audio recorder + offline WAV fallback ----
function kp6PickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const isSafari = /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);
  const prefs = isSafari
    ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const m of prefs) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {}
  }
  return '';
}

function kp6StartRecording() {
  KP6.recChunks = [];
  KP6.recBlob = null;
  KP6.songStatus = '';
  if (KP6.recUrl) { try { URL.revokeObjectURL(KP6.recUrl); } catch (e) {} KP6.recUrl = ''; }
  const dest = Audio.recDest && Audio.recDest();
  if (!dest || typeof MediaRecorder === 'undefined') return;
  try {
    if (KP6.rec && KP6.rec.state !== 'inactive') KP6.rec.stop();
    const mime = kp6PickMime();
    KP6.recMime = mime;
    const rec = mime ? new MediaRecorder(dest.stream, { mimeType: mime }) : new MediaRecorder(dest.stream);
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        KP6.recChunks.push(e.data);
        // Keep ~30 seconds (1s timeslice -> 30 chunks)
        const keep = (typeof KP7 !== 'undefined' && KP7.flow) ? KP7_FLOW_EXPORT_CAP + 1 : 31;
        while (KP6.recChunks.length > keep) KP6.recChunks.shift();
      }
    };
    rec.start(1000);
    KP6.rec = rec;
  } catch (e) { KP6.rec = null; }
}

function kp6StopRecording() {
  return new Promise((resolve) => {
    const rec = KP6.rec;
    if (!rec || rec.state === 'inactive') { resolve(null); return; }
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      if (KP6.recChunks.length) {
        const type = KP6.recMime || (KP6.recChunks[0].type) || 'audio/webm';
        const blob = new Blob(KP6.recChunks, { type });
        if (blob.size > 1024) {
          KP6.recBlob = blob;
          KP6.recExt = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          resolve(blob); return;
        }
      }
      resolve(null);
    };
    rec.onstop = finish;
    try { rec.stop(); } catch (e) { finish(); }
    setTimeout(finish, 400);
  });
}

// Offline 16-bit PCM WAV synthesizer from the player's last 30s note log (guaranteed fallback!)
function kp6RenderWavFromLog() {
  const sr = 22050;
  const now = Date.now();
  const spanMs = (typeof kp7ExportSpan === 'function' && KP7.flowLog) ? KP7_FLOW_EXPORT_CAP * 1000 : 30000;
  const endMs = KP6.songEndWall || now; // frozen at game over, same moment the MIDI/stems span ends
  const recent = KP6.noteLog.filter(n => n.t >= endMs - spanMs && n.t <= endMs + 50);
  // If few notes were logged, generate a short 4-second swamp motif in the current scale
  let durSec = (typeof kp7ExportSpan === 'function') ? kp7ExportSpan().dur : 30;
  let notes = [];
  if (recent.length >= 1) {
    // same span as MIDI/stems: window ends at game over, starts durSec earlier
    const w0 = endMs - durSec * 1000;
    notes = recent.map(n => ({ ...n, off: clamp((n.t - w0) / 1000, 0, durSec) }));
  } else {
    const sc = kp6CurrentScale();
    const step = 60 / KP6.bpm / 2;
    for (let i = 0; i < 12; i++) {
      notes.push({ off: i * step, freq: kp6MidiHz(sc.root + sc.notes[i % sc.notes.length]), dur: 0.25, wave: 'triangle', vol: 0.35, root: kp6MidiHz(sc.root - 24) });
    }
    durSec = 4.2;
  }
  const len = Math.floor(sr * durSec);
  const buf = new Float32Array(len);
  // Subtle swamp bass pulse on the beat
  const beatSec = 60 / KP6.bpm;
  const bassHz = (notes[0] && notes[0].root) || 65.41;
  for (let b = 0; b * beatSec < durSec; b++) {
    const s0 = Math.floor(b * beatSec * sr);
    const blen = Math.min(len - s0, Math.floor(0.28 * sr));
    const hz = (b % 4 === 3) ? bassHz * 1.122 : bassHz;
    for (let i = 0; i < blen; i++) {
      const env = Math.exp(-i / (sr * 0.11));
      buf[s0 + i] += Math.sin(2 * Math.PI * hz * i / sr) * 0.16 * env;
    }
  }
  // Render player's logged notes
  for (const n of notes) {
    const s0 = Math.floor(n.off * sr);
    const nlen = Math.min(len - s0, Math.floor(n.dur * sr));
    if (nlen <= 0) continue;
    for (let i = 0; i < nlen; i++) {
      const t = i / sr;
      const att = Math.min(1, t / 0.012);
      const dec = Math.exp(-t / Math.max(0.06, n.dur * 0.45));
      const ph = (n.freq * t) % 1;
      let s = 0;
      if (n.wave === 'triangle') s = 4 * Math.abs(ph - 0.5) - 1;
      else if (n.wave === 'sawtooth') s = 2 * ph - 1;
      else s = Math.sin(2 * Math.PI * ph);
      buf[s0 + i] += s * (n.vol || 0.3) * 0.55 * att * dec;
    }
  }
  // Encode 16-bit mono PCM WAV
  const ab = new ArrayBuffer(44 + len * 2);
  const dv = new DataView(ab);
  const wStr = (off, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i)); };
  wStr(0, 'RIFF'); dv.setUint32(4, 36 + len * 2, true); wStr(8, 'WAVE');
  wStr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  wStr(36, 'data'); dv.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) {
    const v = Math.max(-0.98, Math.min(0.98, Math.tanh(buf[i])));
    dv.setInt16(44 + i * 2, Math.floor(v * 32767), true);
  }
  return new Blob([ab], { type: 'audio/wav' });
}

async function kp6BuildSongBlob() {
  if (KP6.recBlob && KP6.recBlob.size > 1024) return { blob: KP6.recBlob, ext: KP6.recExt };
  const live = await kp6StopRecording();
  if (live && live.size > 1024) return { blob: live, ext: KP6.recExt };
  const wav = kp6RenderWavFromLog();
  KP6.recBlob = wav;
  KP6.recExt = 'wav';
  return { blob: wav, ext: 'wav' };
}

async function kp6DownloadSong() {
  KP6.songStatus = 'RENDERING SONG…';
  const { blob, ext } = await kp6BuildSongBlob();
  const fn = 'krocco-pinball-song.' + ext;
  try {
    if (KP6.recUrl) URL.revokeObjectURL(KP6.recUrl);
    KP6.recUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = KP6.recUrl; a.download = fn;
    document.body.appendChild(a); a.click(); a.remove();
    KP6.songStatus = 'DOWNLOADED ' + fn.toUpperCase() + ' (' + Math.round(blob.size / 1024) + ' KB)';
  } catch (e) { KP6.songStatus = 'EXPORT READY'; }
}

async function kp6ShareSong() {
  KP6.songStatus = 'PREPARING SHARE…';
  const { blob, ext } = await kp6BuildSongBlob();
  const fn = 'krocco-pinball-song.' + ext;
  try {
    const file = new File([blob], fn, { type: blob.type || 'audio/wav' });
    if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      await navigator.share({ title: 'My Krocco Pinball Song', text: 'Played on Krocco Pinball by Ogbe', files: [file] });
      KP6.songStatus = 'SHARED!';
      return;
    }
  } catch (e) {}
  await kp6DownloadSong();
}

// Game-over "EXPORT MY SONG" button & modal
const KP6_SONG_BTN = { x: 30, y: HUD + 1034, w: 172, h: 50 };
const KP6_SONG_DL  = { x: 96,  y: HUD + 540, w: 190, h: 52 };
const KP6_SONG_SH  = { x: 314, y: HUD + 540, w: 190, h: 52 };
const KP6_SONG_CL  = { x: 210, y: HUD + 622, w: 180, h: 40 };

function kp6DrawSongUI() {
  if (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 && !CARD.preview && !KP6.songOpen) {
    const r = KP6_SONG_BTN;
    ctx.save();
    ctx.fillStyle = '#14382e';
    ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 10); ctx.fill();
    ctx.strokeStyle = '#b9f26a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '16px ' + FONT; ctx.fillStyle = '#ffe08a';
    fitFont(ctx, '♪ EXPORT SONG', 16, r.w - 14);
    ctx.fillText('♪ EXPORT SONG', r.x + r.w / 2, r.y + r.h / 2 + 1);
    ctx.restore();
  }
  if (!KP6.songOpen) return;
  ctx.save();
  ctx.fillStyle = 'rgba(3,10,8,0.88)'; ctx.fillRect(0, 0, LW, LH);
  kpWoodPanel(54, HUD + 310, LW - 108, 380, 18);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '28px ' + FONT; ctx.fillStyle = '#ffe08a';
  ctx.fillText('EXPORT MY SONG', LW / 2, HUD + 368);
  ctx.font = '14px ' + FONT; ctx.fillStyle = '#d9f7c8';
  ctx.fillText('LAST ~30S OF YOUR TUNED TABLE GROOVE', LW / 2, HUD + 408);
  const sc = kp6CurrentScale();
  ctx.font = '13px ' + FONT; ctx.fillStyle = '#b9f26a';
  ctx.fillText('KEY: ' + sc.name + '  ·  ' + KP6.noteLog.length + ' NOTES LOGGED', LW / 2, HUD + 440);
  if (KP6.songStatus) {
    ctx.font = '14px ' + FONT; ctx.fillStyle = '#ffe08a';
    fitFont(ctx, KP6.songStatus, 14, 420);
    ctx.fillText(KP6.songStatus, LW / 2, HUD + 492);
  }
  for (const [b, lbl, bg, col] of [
    [KP6_SONG_DL, 'DOWNLOAD', '#3f8a42', '#fffbe6'],
    [KP6_SONG_SH, 'SHARE SONG', '#1d4a44', '#ffe08a'],
    [KP6_SONG_CL, 'CLOSE', '#2c1b0e', '#f6e7bf'],
  ]) {
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 12); ctx.fill();
    ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = '18px ' + FONT; ctx.fillStyle = col;
    ctx.fillText(lbl, b.x + b.w / 2, b.y + b.h / 2 + 1);
  }
  ctx.restore();
}

// ====================================================================
// 2. TABLE THAT FOLLOWS THE COLLECTION (weekly-art.json)
// ====================================================================
function kp6TodayPR() {
  return KP6.fakeDate || kp5Day();
}

function kp6PickWeeklyDrop(drops, day) {
  if (!Array.isArray(drops) || !drops.length) return null;
  const sorted = drops.slice().sort((a, b) => String(a.weekStart).localeCompare(String(b.weekStart)));
  let picked = sorted[0];
  for (const d of sorted) {
    if (String(d.weekStart) <= day) picked = d;
  }
  return picked;
}

function kp6ApplyWeekly() {
  const data = KP6.weeklyData;
  if (!data || !Array.isArray(data.drops)) return;
  const drop = kp6PickWeeklyDrop(data.drops, kp6TodayPR());
  KP6.weeklyActive = drop;
  if (!drop) return;
  const loadImg = (url, cb) => {
    if (!url) return;
    const im = new Image();
    im.onload = () => cb(im);
    im.onerror = () => {};
    im.src = url;
  };
  loadImg(drop.backglass, (im) => {
    KP6.weeklyBgImg = im;
    IMG.backglass = im;
    KP6.hudCache = null; // refresh HUD backbox
  });
  loadImg(drop.bumperCap, (im) => {
    KP6.weeklyCapImg = im;
  });
}

function kp6LoadWeekly() {
  if (window.KP_WEEKLY && window.KP_WEEKLY.drops) {
    KP6.weeklyData = window.KP_WEEKLY;
    kp6ApplyWeekly();
    return Promise.resolve();
  }
  return fetch('weekly-art.json', { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(j => { if (j && j.drops) { KP6.weeklyData = j; kp6ApplyWeekly(); } })
    .catch(() => {});
}

// Menu "This week's drop" credit pill (tappable -> opens source post)
const KP6_WEEKLY_CREDIT = { x: 110, y: HUD + 1012, w: 380, h: 30 };

function kp6DrawWeeklyCredit() {
  if (G.mode !== 'title' && G.mode !== 'attract') return;
  const d = KP6.weeklyActive;
  if (!d) return;
  const r = KP6_WEEKLY_CREDIT;
  ctx.save();
  ctx.fillStyle = 'rgba(8,26,22,0.86)';
  ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 15); ctx.fill();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '12px ' + FONT; ctx.fillStyle = '#ffe08a';
  const txt = "THIS WEEK'S DROP: " + (d.credit || d.themeName) + ' · @keepitKrocco ↗';
  fitFont(ctx, txt, 12, r.w - 20);
  ctx.fillText(txt, r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.restore();
}

// Apply weekly bumper cap on bumper 0 during play
function kp6DrawWeeklyBumperCap() {
  if (G.acid || !KP6.weeklyCapImg || !T.bumpers || !T.bumpers[0]) return;
  if (!(G.mode === 'play' || G.mode === 'paused' || G.mode === 'bonus')) return; // never paint table art over menus / score boards
  const b = T.bumpers[0];
  const x = b.x, y = b.y + HUD, r = b.r - 3;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.clip();
  ctx.drawImage(KP6.weeklyCapImg, x - r, y - r, r * 2, r * 2);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke();
  ctx.restore();
}

// Show weekly theme flavor line on the Daily Swamp Challenge panel
const kp6DailyPanelBase = drawDailyPanel;
drawDailyPanel = function (y, compact) {
  kp6DailyPanelBase(y, compact);
  if ((G.mode === 'title' || G.mode === 'attract' || compact === true) && KP6.weeklyActive) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.font = '11px ' + FONT; ctx.fillStyle = '#ffe08a';
    const line = KP6.weeklyActive.themeName + ' · ' + KP6.weeklyActive.flavorLine;
    fitFont(ctx, line, 11, 500);
    ctx.fillText(line, LW / 2, y + 98);
    ctx.restore();
  }
};

// ====================================================================
// 3. PROTECT THE HIGHSCORE BOARD
// ====================================================================
function kp6RunHash(id, s, d, b, m, w, k) {
  const raw = 'kp6:' + id + ':' + s + ':' + d + ':' + b + ':' + m + ':' + w + ':' + k;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

function kp6BuildRunSummary(id, score) {
  const dur = Math.max(3, Math.round((Date.now() - (KP6.run.startTs || Date.now())) / 1000));
  const b = Math.max(1, Math.min(10, G.ballsPerGame || 3));
  const m = Math.max(0, (G.done || []).filter(Boolean).length);
  const w = Math.max(0, G.acidVisits || 0);
  const k = Math.max(1, KP6.run.hits || 1);
  return { d: dur, b, m, w, k, h: kp6RunHash(id, score, dur, b, m, w, k) };
}

function kp6IsPlausible(e) {
  if (!e || typeof e !== 'object') return false;
  if (KP6.hiddenIds.has(e.id)) return false;
  if (e.h && KP6.hiddenHandles.has(String(e.h).toLowerCase())) return false;
  // Preserve all existing legacy real scores
  if (KP6_LEGACY_IDS.has(e.id)) return true;
  const r = e.r;
  if (!r || typeof r !== 'object') return false;
  const d = Math.floor(Number(r.d)), b = Math.floor(Number(r.b)), m = Math.floor(Number(r.m)),
        w = Math.floor(Number(r.w)), k = Math.floor(Number(r.k));
  if (!isFinite(d) || d < 3 || d > 86400) return false;
  if (!isFinite(b) || b < 1 || b > 10) return false;
  if (!isFinite(k) || k < 1) return false;
  if (r.h !== kp6RunHash(e.id, e.s, d, b, m, w, k)) return false;
  // Max plausible points per second + cap per game length. Soak runs with warp trips, wizard and multiball
  // reached ~16M points/second, so the cap is ~30x that: it only catches impossible values.
  const maxAllowed = Math.max(250000000, d * 500000000);
  if (e.s > maxAllowed) return false;
  return true;
}

// Wrap cleanEntry to preserve run summary 'r' and enforce plausibility + hide list
const kp6CleanEntryBase = cleanEntry;
cleanEntry = function (e) {
  const c = kp6CleanEntryBase(e);
  if (!c) return null;
  if (e && e.r && typeof e.r === 'object') {
    c.r = { d: +e.r.d | 0, b: +e.r.b | 0, m: +e.r.m | 0, w: +e.r.w | 0, k: +e.r.k | 0, h: String(e.r.h || '') };
  }
  return c;
};
// display filter: only the owner's moderation hide list hides an entry; validation never hides a stored score
function kp6VisibleEntry(e) {
  if (!e) return false;
  if (KP6.hiddenIds.has(e.id)) return false;
  if (e.h && KP6.hiddenHandles.has(String(e.h).toLowerCase())) return false;
  return true;
}
const kp6MergeEntriesBase = mergeEntries;
mergeEntries = function (a, b) { return kp6MergeEntriesBase(a, b).filter(kp6VisibleEntry); };
// write merge: union by id, keep the higher score, keep everything structurally valid (including entries other clients wrote)
function kp6UnionForWrite(a, b) {
  const m = new Map();
  for (const e of [...(a || []), ...(b || [])]) { const c = cleanEntry(e); if (!c) continue; const p = m.get(c.id); if (!p || c.s > p.s) m.set(c.id, c); }
  return [...m.values()].sort((x, y) => y.s - x.s).slice(0, 400);
}

// Wrap cloudSubmit to attach verified run summary + client sanity checks
const kp6CloudSubmitBase = cloudSubmit;
cloudSubmit = function (entry) {
  if (!entry || typeof entry !== 'object') return;
  const s = Math.floor(Number(entry.s));
  if (!isFinite(s) || s <= 0) return;
  const id = entry.id || (cloudId() + '-' + rndHex(4));
  const r = entry.r || kp6BuildRunSummary(id, s);
  let patched = { ...entry, id, s, r };
  if (!kp6IsPlausible(patched)) { const r2 = kp6BuildRunSummary(id, s); patched = { ...entry, id, s, r: r2 }; }
  return kp6CloudSubmitBase(patched);
};

// Wrap daily clean & submit similarly
const kp6CleanDailyBase = kp5CleanDaily;
kp5CleanDaily = function (e) {
  const c = kp6CleanDailyBase(e);
  if (!c) return null;
  if (e && e.r && typeof e.r === 'object') {
    c.r = { d: +e.r.d | 0, b: +e.r.b | 0, m: +e.r.m | 0, w: +e.r.w | 0, k: +e.r.k | 0, h: String(e.r.h || '') };
  }
  if (!kp6VisibleEntry(c)) return null; // only the moderation hide list removes a daily score
  return c;
};

kp5Submit = function () {
  if (headless || !KP5.done) return;
  kp5Load();
  const h = storedHandle();
  const img = KP4.cardPic || '';
  const id = (cloudId() + '-' + KP5.day.replace(/-/g, '')).slice(0, 40);
  const s = Math.max(1, Math.floor(G.score || G.lastScore || 1));
  const r = kp6BuildRunSummary(id, s);
  const entry = { id, day: KP5.day, n: h ? h.toUpperCase().slice(0, 15) : 'KROCCO', h, s, t: Date.now(), img, r };
  if (!kp6IsPlausible(entry)) return;
  KP5.board = kp5MergeDaily(KP5.board, [entry]);
  kpSafeBoardWrite(KP5_DAILY_URL, [entry], (a, b) => kp5UnionDaily(a, b), 0).then(() => kp5FetchDaily()).catch(() => { KP5.boardOk = false; });
};
// union that keeps every stored daily entry (write-back must never drop other players)
function kp5UnionDaily(a, b) {
  const m = new Map();
  for (const e of [...(a || []), ...(b || [])]) { const c = kp6CleanDailyBase(e); if (!c) continue; if (e && e.r && typeof e.r === 'object') c.r = e.r; const p = m.get(c.id); if (!p || c.s > p.s) m.set(c.id, c); }
  return [...m.values()].sort((x, y) => y.s - x.s).slice(0, 400);
}
// read -> union -> write -> verify, retrying with backoff. Never writes if the read failed (that would erase the board).
function kpSafeBoardWrite(url, entries, union, n) {
  return fetch(url, { cache: 'no-store' }).then(r => { if (r.status === 404) return { entries: [] }; if (!r.ok) throw new Error('read ' + r.status); return r.json(); }).then(j => {
    const remote = (j && Array.isArray(j.entries)) ? j.entries : [];
    const ids = new Set(remote.map(e => e && e.id));
    if (entries.every(e => ids.has(e.id))) return true;
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 1, entries: union(remote, entries) }) })
      .then(() => new Promise(r => setTimeout(r, 700 + Math.random() * 500)))
      .then(() => fetch(url, { cache: 'no-store' })).then(r => r.json()).then(j2 => {
        const ids2 = new Set(((j2 && j2.entries) || []).map(e => e && e.id));
        if (entries.every(e => ids2.has(e.id))) return true;
        throw new Error('not verified');
      });
  }).catch(err => {
    if (n >= 5) throw err;
    return new Promise(r => setTimeout(r, Math.min(8000, 600 * Math.pow(2, n)) + Math.random() * 600)).then(() => kpSafeBoardWrite(url, entries, union, n + 1));
  });
}

// Fetch write-protected moderation hide list (public_read: true, writes need X-Mantle-Key)
function kp6FetchModList() {
  if (headless || /[?&]nonet/.test(location.search)) return Promise.resolve();
  return fetch(KP6.modUrl, { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(j => {
      if (!j) return;
      KP6.hiddenIds = new Set(Array.isArray(j.ids) ? j.ids : []);
      KP6.hiddenHandles = new Set((Array.isArray(j.handles) ? j.handles : []).map(x => String(x).toLowerCase()));
      KP6.modLoaded = true;
      if (CLOUD.entries) CLOUD.entries = CLOUD.entries.filter(kp6IsPlausible);
      if (KP5.board) KP5.board = KP5.board.filter(kp6IsPlausible);
    }).catch(() => {});
}

// ====================================================================
// 4. SMOOTHNESS PASS: cached night color grade (no full-screen multiply)
// ====================================================================
kp4DrawNight = function () {
  if (G.acid || (G.mode !== 'play' && G.mode !== 'paused' && G.mode !== 'bonus')) return;
  const n = kp4NightAmount();
  const step = Math.round(n * 16);
  if (!KP6.nightCache || KP6.nightCacheStep !== step) {
    if (!KP6.nightCache) {
      KP6.nightCache = document.createElement('canvas');
      KP6.nightCache.width = 60;
      KP6.nightCache.height = 110;
    }
    const g = KP6.nightCache.getContext('2d');
    g.clearRect(0, 0, 60, 110);
    if (n < 0.5) {
      g.fillStyle = 'rgba(255,115,38,' + (0.14 * (1 - n * 1.5)) + ')';
      g.fillRect(0, 0, 60, 110);
    } else {
      const k = (n - 0.5) * 2;
      g.fillStyle = 'rgba(6,16,44,' + (0.18 + k * 0.34) + ')';
      g.fillRect(0, 0, 60, 110);
    }
    KP6.nightCacheStep = step;
  }
  ctx.save();
  ctx.drawImage(KP6.nightCache, 0, HUD, LW, TH);
  // Visible rising moon
  const rise = clamp((n - 0.15) / 0.75, 0, 1);
  const mx = 455, my = HUD + 250 - rise * 150;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  glowAt('#e7f0ff', mx, my, 68 + rise * 44, 0.24 + rise * 0.42);
  ctx.restore();
  ctx.fillStyle = 'rgba(236,242,255,' + (0.55 + rise * 0.4) + ')';
  ctx.beginPath(); ctx.arc(mx, my, 24 + rise * 8, 0, 6.2832); ctx.fill();
  ctx.fillStyle = 'rgba(12,22,40,0.55)';
  ctx.beginPath(); ctx.arc(mx + 11, my - 5, 20 + rise * 6, 0, 6.2832); ctx.fill();
  // Fireflies (capped & lightweight)
  const flies = KP4.lowPower ? Math.round(3 + n * 4) : Math.round(6 + n * 16);
  while (KP4_FLIES.length < flies) KP4_FLIES.push({ x: rand(40, 560), y: rand(80, 1000), p: rand(0, 6.28), s: rand(0.4, 1.1) });
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < flies; i++) {
    const f = KP4_FLIES[i];
    const x = f.x + Math.sin(G.time * f.s + f.p) * 16;
    const y = f.y + Math.cos(G.time * f.s * 0.7 + f.p) * 10;
    glowAt('#ffe680', x, y + HUD, 9, 0.35 + n * 0.5);
  }
  ctx.restore();
};

// ====================================================================
// 5. CLEAN PLAYFIELD: glowing animated shot arrows & brief lit shot name
// ====================================================================
function kp6DrawShotArrows() {
  if (G.acid || G.mode !== 'play') return;
  const t = G.time;
  const litShots = [];
  if (G.lockLit || G.modeLit || G.superLit) litShots.push({ id: 'saucer', col: G.superLit ? GOLD : LIME, label: G.superLit ? 'SUPER JACKPOT' : G.lockLit ? 'LOCK' : 'START MODE' });
  if (G.md && G.md.shots) {
    for (const s of SHOTS) if (G.md.shots[s]) litShots.push({ id: s, col: CHARS[G.md.id].color, label: SHOT_NAME[s] });
  }
  if (G.wizard || G.multiball) {
    for (const s of SHOTS) litShots.push({ id: s, col: GOLD, label: 'JACKPOT' });
  }
  if (!litShots.length) {
    // Always highlight the two main flow shots (Lazy River & Croc Mouth) gently so player knows where to aim
    litShots.push({ id: 'lramp', col: '#7fe0c0', label: '' });
    litShots.push({ id: 'saucer', col: LIME, label: '' });
  }
  ctx.save();
  for (const item of litShots) {
    const pos = SHOT_POS[item.id];
    if (!pos) continue;
    const x = pos[0], y = pos[1] + HUD;
    const pulse = 0.55 + 0.45 * Math.sin(t * 7);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glowAt(item.col, x, y, 36, 0.35 * pulse);
    ctx.restore();
    // 2 animated chevrons pointing up toward the shot
    for (let k = 0; k < 2; k++) {
      const cy = y + 10 - k * 14 - ((t * 28) % 14);
      ctx.strokeStyle = item.col;
      ctx.globalAlpha = (0.45 + 0.55 * pulse) * (1 - k * 0.25);
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 10, cy + 7); ctx.lineTo(x, cy - 3); ctx.lineTo(x + 10, cy + 7);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // Brief lit shot name when hit
  if (KP6.shotPop.t > 0) {
    KP6.shotPop.t = Math.max(0, KP6.shotPop.t - frameDt);
    const a = Math.min(1, KP6.shotPop.t * 1.5);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center'; ctx.font = '15px ' + FONT;
    ctx.lineWidth = 4; ctx.strokeStyle = '#071410';
    ctx.strokeText(KP6.shotPop.text, KP6.shotPop.x, KP6.shotPop.y + HUD);
    ctx.fillStyle = KP6.shotPop.col;
    ctx.fillText(KP6.shotPop.text, KP6.shotPop.x, KP6.shotPop.y + HUD);
  }
  ctx.restore();
}

const kp6ShotMadeBase = shotMade;
shotMade = function (shot, b) {
  const r = kp6ShotMadeBase(shot, b);
  const pos = SHOT_POS[shot];
  if (pos && SHOT_NAME[shot]) {
    KP6.shotPop = { text: SHOT_NAME[shot], col: '#ffe08a', t: 1.1, x: pos[0], y: pos[1] - 24 };
  }
  return r;
};

// Lifecycle hooks: startGame, gameOver, pointer, render
const kp6StartGameBase = startGame;
startGame = function () {
  KP6.run = { startTs: Date.now(), dur: 0, balls: G.ballsPerGame || 3, modes: 0, warps: 0, hits: 0 };
  KP6.noteLog = [];
  KP6.songEndWall = 0;
  KP6.songOpen = false;
  kp6StartRecording();
  return kp6StartGameBase();
};

const kp6GameOverBase = gameOver;
gameOver = function () {
  kp6StopRecording();
  if (KP7.logEnd == null) KP7.logEnd = kp7NowT();
  KP6.songEndWall = Date.now();
  return kp6GameOverBase();
};

function kp6Pointer(x, y) {
  // Song export modal
  if (KP6.songOpen) {
    if (inRect(KP6_SONG_DL, x, y)) { kp6DownloadSong(); return true; }
    if (inRect(KP6_SONG_SH, x, y)) { kp6ShareSong(); return true; }
    if (inRect(KP6_SONG_CL, x, y) || y < HUD + 310 || y > HUD + 690) { KP6.songOpen = false; return true; }
    return true;
  }
  // Export My Song button on game-over scores screen
  if (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 && !CARD.preview && inRect(KP6_SONG_BTN, x, y)) {
    KP6.songOpen = true; KP6.songStatus = ''; return true;
  }
  // Weekly drop menu credit -> open source post
  if ((G.mode === 'title' || G.mode === 'attract') && KP6.weeklyActive && !KP5.boardOpen && inRect(KP6_WEEKLY_CREDIT, x, y)) {
    try { const w = window.open(KP6.weeklyActive.postUrl, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; } catch (e) {}
    return true;
  }
  return false;
}

canvas.addEventListener('touchstart', e => {
  for (const t of e.changedTouches) {
    const [x, y] = toLogical(t);
    if (kp6Pointer(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
}, { passive: false, capture: true });
canvas.addEventListener('mousedown', e => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / VS, y = (e.clientY - r.top) / VS;
  if (kp6Pointer(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

const kp6RenderBase = render;
render = function (dt) {
  kp6RenderBase(dt);
  kp6DrawWeeklyBumperCap();
  kp6DrawShotArrows();
  kp6DrawWeeklyCredit();
  kp6DrawSongUI();
};

if (window.KP) {
  window.KP.kp6 = KP6;
  window.KP.exportSongBlob = kp6BuildSongBlob;
  window.KP.openSongExport = () => { KP6.songOpen = true; };
  window.KP.setFakeDate = (d) => { KP6.fakeDate = d || ''; kp6ApplyWeekly(); };
  window.KP.kp6IsPlausible = kp6IsPlausible;
  window.KP.kp6BuildRunSummary = kp6BuildRunSummary;
}

kp6LoadWeekly();
kp6FetchModList();


// Pre-render static glass, rails, and acrylic ramps once to offscreen canvas
let kp6GlassC = null, kp6GlassSc = 0;
const kp6DrawV4GlassBase = drawV4Glass;
drawV4Glass = function () {
  if (G.acid) return kp6DrawV4GlassBase();
  const sc = VS * DPR;
  if (!kp6GlassC || Math.abs(kp6GlassSc - sc) > 0.01) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(LW * sc); c.height = Math.ceil(TH * sc);
    const g = c.getContext('2d');
    g.scale(sc, sc);
    g.translate(0, -HUD);
    const prev = ctx;
    ctx = g;
    try { kp6DrawV4GlassBase(); } finally { ctx = prev; }
    kp6GlassC = c; kp6GlassSc = sc;
  }
  ctx.drawImage(kp6GlassC, 0, HUD, LW, TH);
};

// Dynamic DPR drop when lowPower triggers (e.g. 4x CPU throttle / slow mobile)
let kp6LowDpr = false;
const kp6RenderDprBase = render;
render = function (dt) {
  if (KP4.lowPower && !kp6LowDpr && DPR > 1.05) {
    kp6LowDpr = true;
    kp6GlassC = null;
    resize();
  }
  kp6RenderDprBase(dt);
};

// boot (after all feature blocks are initialised)
buildTable(); buildAcid(); installMiniFlipper(); reshapeKrocco();
HS = loadScores(); NET.pend = loadPending().length; CLOUD.pend = loadCloudPending().length; cloudKick();
newGameState();
Audio.startSynth();

// ====================================================================
// KROCCO UPDATE 7:
// 1. Flow Mode (sound-healing zen mode + separate Flow board)
// 2. MIDI + stems export
// 3. Aimable skill shot (plunger power meter + 3 rotating lit targets)
// 4. Krocco Video Mode mini-game
// 5. Lily Pond upper table
// 6. Progression + cosmetic unlocks (Locker)
// ====================================================================

const KP7 = {
  flow: false, flowPending: false, flowOn: false,
  harmony: 40, peak: 0, flowT: 0, flowPaused: false, rallyT: 0, lastShot: '', shotVariety: new Set(),
  catches: 0, nudges: 0, gentle: 0, lastHitT: 0, lastFlipT: 0,
  headphones: false, softVoice: false,
  drones: null, binaural: null, flowBus: null, rev: null,
  board: [], boardOk: null, boardStatus: '', submitted: false, myFlowId: '',
  // skill shot
  ss: { lit: 0, rotT: 0, result: '', resultT: 0, hits: 0, supers: 0, misses: 0, lastPower: 0, armed: false, armT: 0, armLit: 0 },
  // video mode
  vm: { lit: false, active: false, t: 0, x: 300, vx: 0, items: [], spawnT: 0, flies: 0, hits: 0, payout: 0, ball: null, speed: 1, done: false, endT: 0, flash: 0 },
  // pond
  pond: { pads: [false, false, false], jackpots: 0, visits: 0, exit: null, flash: 0 },
  pondFlip: null,
  // progression
  xp: 0, level: 1, equip: { ball: 'chrome', flip: 'classic', light: 'swamp', menu: 'ogbe' }, unlockedNow: [], lastXpGain: 0, milestones: 0,
  lockerOpen: false, lockerTab: 0,
  exportStatus: '', midiBlob: null, stemsBlob: null,
  log: [], logT0: 0, grooveT0: 0, flowLog: false,
};
const KP7_FLOW_URL = 'https://mantledb.sh/v2/ogbe-krocco-pinball-7f3a/flow';
const KP7_FLOW_BPM = 60;

// ---------------------------------------------------------------- helpers
function kp7Btn(r, label, bg1, bg2, col, size) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(r.x + 2, r.y + 4, r.w, r.h, Math.min(14, r.h / 2)); ctx.fill();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, bg1); g.addColorStop(1, bg2);
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(14, r.h / 2)); ctx.fill();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = col || '#ffe6a8';
  fitFont(ctx, label, size || 18, r.w - 14); ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.restore();
}
function kp7PRDate() {
  const d = new Date(Date.now() - 4 * 3600e3);
  return d.toISOString().slice(0, 10);
}
function kp7FileBase() {
  let h = '';
  try { h = storedHandle() || ''; } catch (e) {}
  h = (h || 'krocco').replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'krocco';
  return 'krocco-pinball-' + h + '-' + kp7PRDate();
}
function kp7Download(blob, name) {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 4000);
    return true;
  } catch (e) { return false; }
}
async function kp7ShareOrDownload(blob, name, title) {
  try {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title: title || name, files: [file] });
      return 'shared';
    }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  return kp7Download(blob, name) ? 'downloaded' : 'failed';
}

// ====================================================================
// 6. PROGRESSION + COSMETIC UNLOCKS (looks only, never scoring)
// ====================================================================
const KP7_UNLOCKS = [
  { lvl: 1, cat: 'ball', id: 'chrome', name: 'CHROME' },
  { lvl: 1, cat: 'flip', id: 'classic', name: 'CLASSIC LIME' },
  { lvl: 1, cat: 'light', id: 'swamp', name: 'SWAMP' },
  { lvl: 1, cat: 'menu', id: 'ogbe', name: 'OGBE KROCCO' },
  { lvl: 2, cat: 'ball', id: 'gold', name: 'GOLDEN PEARL' },
  { lvl: 2, cat: 'menu', id: 'cut0', name: 'CLASSIC KROCCO' },
  { lvl: 3, cat: 'flip', id: 'lagoon', name: 'LAGOON BLUE' },
  { lvl: 3, cat: 'light', id: 'sunset', name: 'SUNSET GLOW' },
  { lvl: 4, cat: 'ball', id: 'firefly', name: 'FIREFLY' },
  { lvl: 4, cat: 'menu', id: 'cut2', name: 'KING KROCCO' },
  { lvl: 5, cat: 'flip', id: 'rose', name: 'ROSE GOLD' },
  { lvl: 5, cat: 'light', id: 'moon', name: 'MOONLIT BLUE' },
  { lvl: 6, cat: 'ball', id: 'amethyst', name: 'AMETHYST' },
  { lvl: 6, cat: 'menu', id: 'weekly', name: 'WEEKLY DROP' },
  { lvl: 7, cat: 'flip', id: 'violet', name: 'VIOLET' },
  { lvl: 7, cat: 'light', id: 'aurora', name: 'AURORA' },
  { lvl: 8, cat: 'ball', id: 'obsidian', name: 'OBSIDIAN' },
  { lvl: 8, cat: 'menu', id: 'cut4', name: 'PINK KROCCO' },
];
const KP7_CATS = [['ball', 'BALL'], ['flip', 'FLIPPERS'], ['light', 'LIGHTING'], ['menu', 'MENU KROCCO']];
const KP7_PROG_KEY = 'krocco_pinball_progress_v7';
function kp7XpForLevel(l) { return 150 * (l - 1) * l / 2 + (l - 1) * 100; } // cumulative XP to reach level l
function kp7LevelFor(xp) { let l = 1; while (l < 60 && xp >= kp7XpForLevel(l + 1)) l++; return l; }
function kp7LoadProgress() {
  try {
    const j = JSON.parse(localStorage.getItem(KP7_PROG_KEY) || 'null');
    if (j && typeof j === 'object') {
      KP7.xp = Math.max(0, Math.floor(+j.xp || 0));
      if (j.equip && typeof j.equip === 'object') for (const [c] of KP7_CATS) if (typeof j.equip[c] === 'string') KP7.equip[c] = j.equip[c];
      KP7.progHandle = typeof j.handle === 'string' ? j.handle : '';
    }
  } catch (e) {}
  KP7.level = kp7LevelFor(KP7.xp);
  for (const [c] of KP7_CATS) if (!kp7Unlocked(c, KP7.equip[c])) KP7.equip[c] = KP7_UNLOCKS.find(u => u.cat === c && u.lvl === 1).id;
}
function kp7SaveProgress() {
  try { let h = ''; try { h = storedHandle() || ''; } catch (e) {} localStorage.setItem(KP7_PROG_KEY, JSON.stringify({ v: 1, xp: KP7.xp, equip: KP7.equip, handle: h })); } catch (e) {}
}
function kp7Unlocked(cat, id) { const u = KP7_UNLOCKS.find(u => u.cat === cat && u.id === id); return !!u && KP7.level >= u.lvl; }
function kp7AwardXP(flow) {
  let gain;
  if (flow) gain = Math.round(Math.min(KP7.flowT, 900) / 6 + KP7.peak * 0.6);
  else {
    const sc = Math.floor(G.lastScore || G.score || 0);
    gain = Math.round(Math.min(400, Math.sqrt(Math.max(0, sc)) / 40) + (G.acidVisits || 0) * 15 + (G.done || []).filter(Boolean).length * 20 + (RUN.modes || 0) * 5);
  }
  gain = Math.max(5, gain);
  const before = KP7.level;
  KP7.xp += gain; KP7.lastXpGain = gain;
  KP7.level = kp7LevelFor(KP7.xp);
  KP7.unlockedNow = KP7_UNLOCKS.filter(u => u.lvl > before && u.lvl <= KP7.level);
  kp7SaveProgress();
  return gain;
}
kp7LoadProgress();

// mission milestones inside a game award extra balls (independent of XP)
const kp7AddScoreBase = addScore;
addScore = function (base, x, y, label) {
  const before = G.score;
  const v = kp7AddScoreBase(base, x, y, label);
  if (G.mode === 'play' && !KP7.flow) {
    const M = 25000000;
    const mb = Math.floor(before / M), ma = Math.floor(G.score / M);
    if (ma > mb && ma <= 6) {
      G.extra++; KP7.milestones++;
      callout('MISSION MILESTONE', fmt(ma * M) + ' · EXTRA BALL', GOLD, 2.2); Audio.S.jackpot();
    }
  }
  return v;
};

// cosmetic rendering: ball skin, flipper tint, lighting theme, menu Krocco
const KP7_BALL = { gold: ['#fff6c8', '#ffd24a', '#9a6a00'], firefly: ['#f6ffd0', '#c8ff4a', '#4f7a00'], amethyst: ['#f3e4ff', '#b57bff', '#4a1d80'], obsidian: ['#9aa0b0', '#3a3d4a', '#0b0c12'] };
const KP7_FLIP = { lagoon: '#3fd0ff', rose: '#ff9ab8', violet: '#b98cff' };
const KP7_LIGHT = { sunset: 'rgba(255,120,40,0.16)', moon: 'rgba(60,90,200,0.18)', aurora: 'rgba(60,230,170,0.14)' };
const kp7DrawBallBase = drawBall;
drawBall = function (b) {
  kp7DrawBallBase(b);
  const skin = KP7.equip.ball;
  if (skin === 'chrome' || !KP7_BALL[skin] || G.acid) return;
  const x = b.x, y = b.y + HUD, r = b.r * (b.state === 'ramp' ? 1.25 : 1);
  const [hi, mid, lo] = KP7_BALL[skin];
  ctx.save();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, hi); g.addColorStop(0.45, mid); g.addColorStop(1, lo);
  ctx.globalAlpha = skin === 'obsidian' ? 0.92 : 0.82;
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  ctx.globalAlpha = 0.9; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(x - r * 0.34, y - r * 0.38, r * 0.24, r * 0.15, -0.7, 0, 7); ctx.fill();
  ctx.restore();
};
const kp7DrawFlipBase = drawFlippers;
drawFlippers = function () {
  kp7DrawFlipBase();
  const col = KP7_FLIP[KP7.equip.flip];
  if (!col || G.acid) return;
  for (const f of T.flippers) {
    if (f.mini) continue;
    ctx.save(); v5FlipperShape(f, 0); ctx.clip();
    ctx.globalAlpha = 0.42; ctx.fillStyle = col; ctx.fillRect(0, 0, LW, LH); ctx.restore();
  }
};
function kp7DrawLighting() {
  const col = KP7_LIGHT[KP7.equip.light];
  if (!col || G.acid || (G.mode !== 'play' && G.mode !== 'paused' && G.mode !== 'bonus')) return;
  ctx.save(); ctx.fillStyle = col; ctx.fillRect(0, HUD, LW, TH); ctx.restore();
}
function kp7MenuImg() {
  const m = KP7.equip.menu;
  if (m === 'ogbe') return null;
  if (m === 'weekly') return KP6.weeklyCapImg || null;
  return IMG[m] || null;
}

// ====================================================================
// 1. FLOW MODE
// ====================================================================
function kp7FlowActive() { return KP7.flow && (G.mode === 'play' || G.mode === 'paused' || G.mode === 'bonus'); }
function kp7MusicLevel(v) { try { if (Audio.musicLevel) Audio.musicLevel(v); } catch (e) {} }
function kp7BusLevel(v) { try { const b = Audio.bus && Audio.bus(); const ac = Audio.ctx && Audio.ctx(); if (b && ac) b.gain.setTargetAtTime(v, ac.currentTime, 0.3); } catch (e) {} }

function kp7MakeReverb(ac, seconds, decay) {
  const len = Math.floor(ac.sampleRate * seconds);
  const ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  const c = ac.createConvolver(); c.buffer = ir; return c;
}
function kp7StartDrones() {
  const ac = Audio.ctx && Audio.ctx();
  if (!ac || ac.state === 'closed') return;
  kp7StopDrones(true);
  const master = Audio.master() || ac.destination;
  const out = ac.createGain(); out.gain.value = 0.0001; out.connect(master);
  const rev = kp7MakeReverb(ac, 3.6, 2.2);
  const wet = ac.createGain(); wet.gain.value = 0.55; rev.connect(wet); wet.connect(out);
  const dry = ac.createGain(); dry.gain.value = 0.8; dry.connect(out);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.5;
  lp.connect(dry); lp.connect(rev);
  const nodes = [];
  // 432 Hz-based tuning: A=432 → C4 = 256.87, plus 528 Hz (solfeggio "love") and 396 Hz drones
  const C4 = 432 * Math.pow(2, -9 / 12);
  const voices = [
    { f: C4 / 2, type: 'sine', g: 0.16 },       // 128.4 Hz root
    { f: C4 * 1.5, type: 'sine', g: 0.07 },     // fifth
    { f: 396, type: 'sine', g: 0.045 },
    { f: 528, type: 'sine', g: 0.035 },
    { f: C4 * 2, type: 'triangle', g: 0.025 },
    { f: C4 * 2 * 1.0035, type: 'sine', g: 0.03 },
  ];
  voices.forEach((v, i) => {
    const o = ac.createOscillator(); o.type = v.type; o.frequency.value = v.f;
    const g = ac.createGain(); g.gain.value = v.g;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.03 + i * 0.017;
    const lg = ac.createGain(); lg.gain.value = v.g * 0.6;
    lfo.connect(lg); lg.connect(g.gain);
    o.connect(g); g.connect(lp); o.start(); lfo.start();
    nodes.push(o, lfo);
  });
  // slow evolving pad filter sweep
  const flfo = ac.createOscillator(); flfo.frequency.value = 0.05; const flg = ac.createGain(); flg.gain.value = 600;
  flfo.connect(flg); flg.connect(lp.frequency); flfo.start(); nodes.push(flfo);
  // water / rain texture: looped filtered noise with slow swell
  const nb = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate); const nd = nb.getChannelData(0);
  let lpv = 0; for (let i = 0; i < nd.length; i++) { lpv += 0.12 * ((Math.random() * 2 - 1) - lpv); nd[i] = lpv; }
  const ns = ac.createBufferSource(); ns.buffer = nb; ns.loop = true;
  const nf = ac.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1800; nf.Q.value = 0.6;
  const ng = ac.createGain(); ng.gain.value = 0.35;
  const nlfo = ac.createOscillator(); nlfo.frequency.value = 0.08; const nlg = ac.createGain(); nlg.gain.value = 0.18;
  nlfo.connect(nlg); nlg.connect(ng.gain);
  ns.connect(nf); nf.connect(ng); ng.connect(dry); ng.connect(rev); ns.start(); nlfo.start(); nodes.push(ns, nlfo);
  out.gain.setTargetAtTime(0.9, ac.currentTime, 1.5);
  KP7.drones = { out, nodes };
  KP7.rev = rev;
  kp7SetBinaural(KP7.headphones);
}
function kp7SetBinaural(on) {
  const ac = Audio.ctx && Audio.ctx();
  if (KP7.binaural) { try { KP7.binaural.nodes.forEach(n => n.stop()); KP7.binaural.out.disconnect(); } catch (e) {} KP7.binaural = null; }
  if (!on || !ac || !KP7.drones) return;
  try {
    const out = ac.createGain(); out.gain.value = 0.05; out.connect(KP7.drones.out);
    const mk = (f, pan) => { const o = ac.createOscillator(); o.frequency.value = f; const p = ac.createStereoPanner ? ac.createStereoPanner() : null; o.connect(p || out); if (p) { p.pan.value = pan; p.connect(out); } o.start(); return o; };
    // theta beat ~6 Hz on a 216 Hz carrier (432/2)
    const a = mk(216, -1), b = mk(222, 1);
    KP7.binaural = { out, nodes: [a, b] };
  } catch (e) {}
}
function kp7StopDrones(immediate) {
  const d = KP7.drones; if (!d) return;
  KP7.drones = null;
  if (KP7.binaural) { try { KP7.binaural.nodes.forEach(n => n.stop()); } catch (e) {} KP7.binaural = null; }
  try {
    const ac = d.out.context;
    d.out.gain.setTargetAtTime(0.0001, ac.currentTime, immediate ? 0.05 : 0.8);
    setTimeout(() => { try { d.nodes.forEach(n => n.stop()); d.out.disconnect(); } catch (e) {} }, immediate ? 200 : 3000);
  } catch (e) {}
}
function kp7FlowChime(f) {
  const ac = Audio.ctx && Audio.ctx();
  if (!ac || !KP7.drones || Audio.muted) return;
  try {
    const t = ac.currentTime;
    [1, 2.01, 3.0].forEach((h, i) => {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = (f || 528) * h;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12 / (i + 1), t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      o.connect(g); g.connect(KP7.drones.out); o.start(t); o.stop(t + 2.5);
    });
  } catch (e) {}
}

// gentle flow notes: reuse tuned-table scale logic, softer + longer, logged for export
function kp7FlowNote(kind, midi, vel) {
  const ac = Audio.ctx && Audio.ctx();
  const t = KP7.logT0 ? (performance.now() - KP7.logT0) / 1000 : 0;
  kp7LogNote(kind, midi, vel, t, true);
  if (!ac || !KP7.drones || Audio.muted || headless) return;
  try {
    const now = ac.currentTime;
    const step = 60 / KP7_FLOW_BPM / 2; // 8th-note grid at the slow flow tempo
    const ng = Math.ceil(now / step) * step;
    const st = (ng - now) <= 0.16 ? ng : now + 0.005;
    const f = 432 * Math.pow(2, (midi - 69) / 12);
    const dur = kind === 'flip' ? 1.2 : 2.0;
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.0;
    const g = ac.createGain(); const v = 0.05 + 0.08 * (vel || 0.6);
    g.gain.setValueAtTime(0.0001, st); g.gain.linearRampToValueAtTime(v, st + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
    const g2 = ac.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(KP7.drones.out);
    if (KP7.rev) g.connect(KP7.rev);
    o.start(st); o2.start(st); o.stop(st + dur + 0.05); o2.stop(st + dur + 0.05);
  } catch (e) {}
}
const KP7_FLOW_SCALE = [0, 2, 4, 7, 9, 12, 14, 16]; // C 432-based major pentatonic
function kp7FlowMidi(deg, oct) { const n = KP7_FLOW_SCALE.length; const d = ((deg % n) + n) % n; return 60 + KP7_FLOW_SCALE[d] + 12 * (oct || 0); }

// harmony meter
function kp7Harmony(delta, why) {
  if (!KP7.flow) return;
  KP7.harmony = clamp(KP7.harmony + delta, 0, 100);
  KP7.peak = Math.max(KP7.peak, KP7.harmony);
}
function kp7FlowCatch(b) {
  KP7.catches++;
  b.state = 'flowcatch'; b.vx = 0; b.vy = 0; b.catchT = 0;
  b.cx0 = b.x; b.cy0 = Math.min(b.y, TH - 20);
  kp7Harmony(-6, 'drain');
  KP7.rallyT = 0;
  kp7FlowChime(528);
  kp7LogNote('catch', 84, 0.5, KP7.logT0 ? (performance.now() - KP7.logT0) / 1000 : 0, true);
}
function kp7FlowUpdate(dt) {
  if (!KP7.flow || G.mode !== 'play') return;
  KP7.flowT += dt;
  KP7.rallyT += dt;
  // sustained rally reward
  if (KP7.rallyT > 0 && Math.floor(KP7.rallyT / 4) !== Math.floor((KP7.rallyT - dt) / 4)) kp7Harmony(3, 'rally');
  // slow decay toward calm baseline
  KP7.harmony = clamp(KP7.harmony - dt * 0.35, 0, 100);
  // cradles + gentle passes
  for (const b of G.balls) {
    if (b.state === 'flowcatch') {
      b.catchT += dt;
      const k = clamp(b.catchT / 1.4, 0, 1), e = k * k * (3 - 2 * k);
      const tx = 246, ty = 962;
      b.x = lerp(b.cx0, tx, e); b.y = lerp(b.cy0, ty, e) - Math.sin(k * Math.PI) * 60;
      if (k >= 1) { b.state = 'play'; b.x = tx; b.y = ty; b.vx = 40; b.vy = 60; b.hist.length = 0; b.longHist.length = 0; }
      continue;
    }
    if (b.state !== 'play') continue;
    const held = T.flippers[0].held || T.flippers[1].held;
    const near = T.flippers.some(f => !f.mini && Math.hypot(b.x - f.px, b.y - f.py) < 100);
    if (held && near && b.y > 900 && Math.hypot(b.vx, b.vy) < 140) {
      b.cradleFlow = (b.cradleFlow || 0) + dt;
      if (b.cradleFlow > 1.2) { b.cradleFlow = 0; kp7Harmony(2.5, 'cradle'); KP7.gentle++; }
    } else b.cradleFlow = 0;
    if (b.y > TH + 10 && b.x < 541) kp7FlowCatch(b);
  }
  // keep flow endless: never end balls
  if (G.ballSave < 5) G.ballSave = 5;
  KP7.peak = Math.max(KP7.peak, KP7.harmony);
}
const kp7DrainBase = drainBall;
drainBall = function (b) {
  if (KP7.flow) { kp7FlowCatch(b); return; }
  return kp7DrainBase(b);
};
const kp7NudgeBase = doNudge;
doNudge = function (dir) {
  const r = kp7NudgeBase(dir);
  if (KP7.flow && r !== false) { KP7.nudges++; kp7Harmony(-7, 'nudge'); }
  return r;
};
const kp7ShotBase = shotMade;
shotMade = function (shot, b) {
  const r = kp7ShotBase(shot, b);
  if (KP7.flow) {
    if (shot !== KP7.lastShot) kp7Harmony(2.5, 'variety');
    KP7.lastShot = shot; KP7.shotVariety.add(shot);
  }
  return r;
};
// flow: suppress harsh callouts / voice
const kp7CalloutBase = callout;
callout = function (title, sub, color, dur) {
  if (KP7.flow && G.mode !== 'flowend') {
    if (/TILT|WARNING|OUTLANE|DRAIN/.test(String(title))) return;
    FX.callouts.length = 0;
    return kp7CalloutBase(title, sub, '#bfe9d8', Math.min(dur || 1.8, 1.6));
  }
  return kp7CalloutBase(title, sub, color, dur);
};

function kp7StartFlow() {
  KP7.flowPending = true;
  startGame();
}
function kp7EndFlow() {
  if (!KP7.flow) return;
  KP7.flowOn = false;
  kp7StopRecordingSafe();
  if (KP7.logEnd == null) KP7.logEnd = kp7NowT();
  KP6.songEndWall = Date.now();
  kp7AwardXP(true);
  G.mode = 'flowend'; G.modeT = 0; G.balls = [];
  keys.left = keys.right = keys.plunge = false;
  KP7.exportStatus = ''; KP7.submitted = false; KP7.boardStatus = '';
  kp7FetchFlow();
  const h = (() => { try { return storedHandle(); } catch (e) { return ''; } })();
  kp7SubmitFlow(h || '');
}
function kp7LeaveFlow() {
  KP7.flow = false; KP7.flowOn = false;
  kp7StopDrones(false);
  kp7MusicLevel(0.32); kp7BusLevel(1);
  G.mode = 'title'; G.modeT = 0;
}
function kp7StopRecordingSafe() { try { kp6StopRecording(); } catch (e) {} }

// Flow board (separate doc, same store + protections)
function kp7FlowHash(id, s, d, c, v) {
  const raw = 'kp7f:' + id + ':' + s + ':' + d + ':' + c + ':' + v;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
function kp7FlowPlausible(e) {
  if (!e || typeof e !== 'object') return false;
  if (KP6.hiddenIds && KP6.hiddenIds.has(e.id)) return false;
  if (e.h && KP6.hiddenHandles && KP6.hiddenHandles.has(String(e.h).toLowerCase())) return false;
  if (typeof e.id !== 'string' || !/^[a-z0-9-]{4,40}$/.test(e.id)) return false;
  const s = Math.floor(+e.s); if (!isFinite(s) || s < 1 || s > 100) return false;
  const r = e.r; if (!r || typeof r !== 'object') return false;
  const d = Math.floor(+r.d), c = Math.floor(+r.c), v = Math.floor(+r.v);
  if (!isFinite(d) || d < 5 || d > 14400) return false;
  if (!isFinite(c) || c < 0 || c > 2000) return false;
  if (r.h !== kp7FlowHash(e.id, s, d, c, v)) return false;
  if (typeof e.img === 'string' && e.img.length > 9000) return false;
  return true;
}
function kp7CleanFlow(e) {
  if (!kp7FlowPlausible(e)) return null;
  return { id: e.id, n: String(e.n || 'KROCCO').slice(0, 15), h: String(e.h || '').slice(0, 15), s: Math.floor(+e.s), t: +e.t || 0, img: typeof e.img === 'string' ? e.img : '', d: Math.floor(+e.r.d), r: { d: +e.r.d | 0, c: +e.r.c | 0, v: +e.r.v | 0, h: String(e.r.h) } };
}
function kp7UnionFlow(a, b) {
  const m = new Map();
  for (const e of [...(a || []), ...(b || [])]) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string') continue;
    const p = m.get(e.id); if (!p || (+e.s || 0) > (+p.s || 0)) m.set(e.id, e);
  }
  return [...m.values()].sort((x, y) => (+y.s || 0) - (+x.s || 0) || (+y.d || 0) - (+x.d || 0)).slice(0, 400);
}
function kp7MergeFlow(a, b) {
  const m = new Map();
  for (const e of [...(a || []), ...(b || [])]) { const c = kp7CleanFlow(e); if (!c) continue; const p = m.get(c.id); if (!p || c.s > p.s) m.set(c.id, c); }
  return [...m.values()].sort((x, y) => y.s - x.s || y.d - x.d).slice(0, 60);
}
function kp7NetOn() { return !headless && /^https?:$/.test(location.protocol) && !/[?&]nonet\b/.test(location.search); }
function kp7FetchFlow() {
  if (!kp7NetOn()) return Promise.resolve();
  return fetch(KP7_FLOW_URL, { cache: 'no-store' }).then(r => r.status === 404 ? { entries: [] } : r.json()).then(j => { KP7.board = kp7MergeFlow(j && j.entries, []); KP7.boardOk = true; }).catch(() => { KP7.boardOk = false; });
}
function kp7SubmitFlow(handle) {
  if (KP7.submitted) return;
  KP7.submitted = true;
  const id = (cloudId() + '-' + rndHex(4)).slice(0, 40);
  const s = Math.max(1, Math.round(KP7.peak));
  const d = Math.max(5, Math.round(KP7.flowT));
  const c = KP7.catches | 0, v = KP7.shotVariety.size | 0;
  const h = String(handle || '').replace(/^@+/, '').slice(0, 15);
  let img = ''; try { img = KP4.cardPic || ''; } catch (e) {}
  const entry = { id, n: h ? h.toUpperCase() : 'KROCCO', h, s, t: Date.now(), img, r: { d, c, v, h: kp7FlowHash(id, s, d, c, v) } };
  KP7.myFlowId = id;
  if (!kp7FlowPlausible(entry)) { KP7.boardStatus = 'SESSION TOO SHORT FOR THE FLOW BOARD'; return; }
  KP7.board = kp7MergeFlow(KP7.board, [entry]);
  if (!kp7NetOn()) { KP7.boardStatus = 'SAVED ON THIS DEVICE (OFFLINE)'; return; }
  KP7.boardStatus = 'SENDING TO THE FLOW BOARD…';
  kpSafeBoardWrite(KP7_FLOW_URL, [entry], (a, b) => kp7UnionFlow(a, b), 0)
    .then(() => kp7FetchFlow()).then(() => { KP7.boardStatus = 'SAVED! ON THE FLOW BOARD'; }).catch(() => { KP7.boardStatus = 'COULDN\'T SAVE YET · FLOW BOARD OFFLINE'; });
}

// flow visuals
function kp7DrawFlow() {
  if (!kp7FlowActive()) return;
  const t = KP7.flowT, H = KP7.harmony / 100;
  ctx.save();
  // slow color breathing
  const br = 0.5 + 0.5 * Math.sin(t * 0.45);
  ctx.fillStyle = 'rgba(' + Math.round(40 + 30 * br) + ',' + Math.round(120 + 60 * H) + ',' + Math.round(140 + 40 * br) + ',' + (0.08 + 0.06 * br) + ')';
  ctx.fillRect(0, HUD, LW, TH);
  // ripples around the ball
  ctx.globalCompositeOperation = 'lighter';
  for (const b of G.balls) {
    if (b.state === 'gone') continue;
    for (let k = 0; k < 3; k++) {
      const rr = ((t * 28 + k * 30) % 90) + 12;
      ctx.strokeStyle = 'rgba(160,240,220,' + (0.35 * (1 - rr / 110) * (0.4 + H)) + ')'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(b.x, b.y + HUD, rr, 0, 6.2832); ctx.stroke();
    }
  }
  // fireflies
  const n = 14;
  for (let i = 0; i < n; i++) {
    const x = 60 + ((i * 97) % 480) + Math.sin(t * 0.3 + i) * 30;
    const y = HUD + 120 + ((i * 173) % 860) + Math.cos(t * 0.25 + i * 1.7) * 24;
    const a = (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 0.9 + i * 2.1))) * (0.35 + 0.65 * H);
    glowAt('#ffe680', x, y, 10, 0.5 * a);
  }
  ctx.restore();
  // lily pads catching the ball
  for (const b of G.balls) if (b.state === 'flowcatch') {
    ctx.save(); const k = clamp(b.catchT / 1.4, 0, 1);
    kpLilyPad(b.x, b.y + HUD + 8, 30 + 6 * Math.sin(k * Math.PI), '#bfffe8', 0.95);
    ctx.restore();
  }
  // HARMONY meter replaces the score in the HUD
  ctx.save();
  ctx.fillStyle = '#060805'; ctx.fillRect(166, 14, LW - 166 - 14, 136);
  const X = 176, W = LW - X - 26;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = '16px ' + FONT; ctx.fillStyle = '#bfe9d8'; ctx.fillText('FLOW MODE', X, 38);
  const mm = Math.floor(KP7.flowT / 60), ss = Math.floor(KP7.flowT % 60);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffe08a'; ctx.fillText(mm + ':' + String(ss).padStart(2, '0'), X + W, 38);
  ctx.textAlign = 'left'; ctx.font = '13px ' + FONT; ctx.fillStyle = '#9fd8c4'; ctx.fillText('HARMONY', X, 66);
  ctx.textAlign = 'right'; ctx.font = '30px ' + FONT; ctx.fillStyle = '#e8fff4'; ctx.fillText(Math.round(KP7.harmony) + '%', X + W, 72);
  ctx.fillStyle = '#0e2a24'; ctx.beginPath(); ctx.roundRect(X, 82, W, 16, 8); ctx.fill();
  const g = ctx.createLinearGradient(X, 0, X + W, 0); g.addColorStop(0, '#3aa0a8'); g.addColorStop(1, '#bfffa0');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(X, 82, Math.max(8, W * H), 16, 8); ctx.fill();
  ctx.textAlign = 'left'; ctx.font = '11px ' + FONT; ctx.fillStyle = '#9fd8c4';
  ctx.fillText('PEAK ' + Math.round(KP7.peak) + '%  ·  LILY CATCHES ' + KP7.catches, X, 118);
  ctx.restore();
  // control pills
  kp7Btn(KP7_FLOW_PAUSE, G.mode === 'paused' ? 'RESUME' : 'PAUSE', '#1d4a44', '#0a2422', '#ffe6a8', 14);
  kp7Btn(KP7_FLOW_END, 'END FLOW', '#4a2a1d', '#24100a', '#ffe6a8', 14);
  kp7Btn(KP7_FLOW_HP, KP7.headphones ? '🎧 BINAURAL ON' : '🎧 HEADPHONES', KP7.headphones ? '#2f6b5a' : '#14382e', '#0a2422', '#dfffee', 12);
  kp7Btn(KP7_FLOW_VOICE, KP7.softVoice ? 'SOFT VOICE ON' : 'VOICE OFF', '#14382e', '#0a2422', '#dfffee', 12);
}
const KP7_FLOW_PAUSE = { x: 40, y: HUD + 1040, w: 110, h: 36 };
const KP7_FLOW_END = { x: 160, y: HUD + 1040, w: 120, h: 36 };
const KP7_FLOW_HP = { x: 290, y: HUD + 1040, w: 150, h: 36 };
const KP7_FLOW_VOICE = { x: 450, y: HUD + 1040, w: 120, h: 36 };

// flow end screen
const KP7_FE_AGAIN = { x: 40, y: HUD + 1010, w: 160, h: 48 };
const KP7_FE_MENU = { x: 220, y: HUD + 1010, w: 160, h: 48 };
const KP7_FE_MIDI = { x: 400, y: HUD + 1010, w: 76, h: 48 };
const KP7_FE_STEMS = { x: 484, y: HUD + 1010, w: 80, h: 48 };
const KP7_FE_SONG = { x: 400, y: HUD + 950, w: 164, h: 48 };
function kp7DrawFlowEnd() {
  if (G.mode !== 'flowend') return;
  ctx.save();
  ctx.fillStyle = 'rgba(3,14,14,0.9)'; ctx.fillRect(0, HUD, LW, TH);
  kpWoodPanel(36, HUD + 60, LW - 72, 300, 18);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '40px ' + FONT; ctx.fillStyle = '#bfffe8'; ctx.fillText('FLOW SESSION', LW / 2, HUD + 112);
  const mm = Math.floor(KP7.flowT / 60), ss = Math.floor(KP7.flowT % 60);
  ctx.font = '20px ' + FONT; ctx.fillStyle = '#ffe08a'; ctx.fillText('TIME IN FLOW', LW / 2 - 130, HUD + 170);
  ctx.fillText('HARMONY PEAK', LW / 2 + 130, HUD + 170);
  ctx.font = '48px ' + FONT; ctx.fillStyle = '#fffbe6';
  ctx.fillText(mm + ':' + String(ss).padStart(2, '0'), LW / 2 - 130, HUD + 222);
  ctx.fillText(Math.round(KP7.peak) + '%', LW / 2 + 130, HUD + 222);
  ctx.font = '15px ' + FONT; ctx.fillStyle = '#bfe9d8';
  ctx.fillText('LILY CATCHES ' + KP7.catches + '  ·  GENTLE CRADLES ' + KP7.gentle + '  ·  VARIED SHOTS ' + KP7.shotVariety.size, LW / 2, HUD + 290);
  ctx.font = '14px ' + FONT; ctx.fillStyle = '#ffe08a'; ctx.fillText('SWAMP XP +' + KP7.lastXpGain + '  ·  LEVEL ' + KP7.level, LW / 2, HUD + 326);
  // flow board
  kpWoodPanel(36, HUD + 380, LW - 72, 540, 18);
  ctx.font = '26px ' + FONT; ctx.fillStyle = '#bfffe8'; ctx.fillText('FLOW BOARD', LW / 2, HUD + 420);
  ctx.font = '13px ' + FONT; ctx.fillStyle = '#9fd8c4'; ctx.fillText(KP7.boardStatus || (KP7.boardOk === false ? 'FLOW BOARD OFFLINE' : 'HARMONY PEAK · TIME IN FLOW'), LW / 2, HUD + 450);
  const rows = KP7.board.slice(0, 8);
  if (!rows.length) { ctx.font = '16px ' + FONT; ctx.fillStyle = '#cfe3c0'; ctx.fillText('BE THE FIRST TO FLOW', LW / 2, HUD + 520); }
  rows.forEach((e, i) => {
    const y = HUD + 490 + i * 50;
    if (e.id === KP7.myFlowId) { ctx.fillStyle = 'rgba(185,242,106,0.16)'; ctx.fillRect(56, y - 22, LW - 112, 44); }
    ctx.textAlign = 'left'; ctx.font = '18px ' + FONT; ctx.fillStyle = '#ffe08a'; ctx.fillText((i + 1) + '.', 66, y);
    const im = e.img ? thumbImage(e.img) : null;
    if (im) ctx.drawImage(im, 100, y - 18, 36, 36);
    else { const f = IMG['face' + (i % 5)]; if (f) ctx.drawImage(f, 100, y - 18, 36, 36); }
    ctx.fillStyle = '#fffbe6'; ctx.fillText(e.h ? '@' + e.h : e.n, 146, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#bfffe8'; ctx.fillText(e.s + '%', LW - 130, y);
    ctx.fillStyle = '#cfe3c0'; ctx.font = '14px ' + FONT; ctx.fillText(Math.floor(e.d / 60) + ':' + String(e.d % 60).padStart(2, '0'), LW - 66, y);
  });
  ctx.restore();
  kp7Btn(KP7_FE_SONG, '♪ EXPORT MY SONG', '#14382e', '#0a2422', '#ffe08a', 15);
  kp7Btn(KP7_FE_AGAIN, 'FLOW AGAIN', '#3f8a42', '#235c30', '#fffbe6', 18);
  kp7Btn(KP7_FE_MENU, 'MENU', '#1d4a44', '#0a2422', '#ffe6a8', 18);
  kp7Btn(KP7_FE_MIDI, 'MIDI', '#2c1b0e', '#1a0f06', '#ffe08a', 15);
  kp7Btn(KP7_FE_STEMS, 'STEMS', '#2c1b0e', '#1a0f06', '#ffe08a', 15);
  ctx.save(); ctx.textAlign = 'center'; ctx.font = '11px ' + FONT; ctx.fillStyle = '#cfe3c0';
  ctx.fillText('DROP INTO YOUR MPC OR DAW', 482, HUD + 1074); ctx.restore();
  if (KP7.exportStatus) { ctx.save(); ctx.textAlign = 'center'; ctx.font = '13px ' + FONT; ctx.fillStyle = '#ffe08a'; fitFont(ctx, KP7.exportStatus, 13, 560); ctx.fillText(KP7.exportStatus, LW / 2, HUD + 940); ctx.restore(); }
}


// ====================================================================
// 3. AIMABLE SKILL SHOT
// ====================================================================
const KP7_SS_TARGETS = [{ x: 150, y: 176, p: 0.30 }, { x: 206, y: 150, p: 0.58 }, { x: 262, y: 172, p: 0.86 }];
const kp7PlungerReleaseBase = plungerRelease;
plungerRelease = function (p, tap) {
  let pw = p;
  if (tap && p < 0.2) pw = 0.62;
  const had = !!shooterBall();
  const r = kp7PlungerReleaseBase(p, tap);
  if (had && G.mode === 'play' && !bot) {
    const s = KP7.ss;
    s.lastPower = pw; s.armed = true; s.armT = 5; s.armLit = s.lit;
    const tg = KP7_SS_TARGETS[s.lit];
    const d = Math.abs(pw - tg.p);
    if (d <= 0.035) {
      s.supers++; s.result = 'SUPER'; s.resultT = 2.6;
      if (!KP7.flow) { const v = addScore(2000000); callout('SUPER SKILL SHOT', 'PERFECT POWER · ' + fmt(v), GOLD, 2.2); }
      else kp7Harmony(10, 'skill');
      Audio.S.skillshot(true); flash(GOLD, 0.45); shake(8);
      RUN.superSkill++;
    } else if (d <= 0.10) {
      s.hits++; s.result = 'HIT'; s.resultT = 2.2;
      if (!KP7.flow) { const v = addScore(750000); callout('SKILL SHOT', 'LIT TARGET · ' + fmt(v), LIME, 2.0); }
      else kp7Harmony(6, 'skill');
      Audio.S.skillshot(false); flash(LIME, 0.3);
      RUN.skill++;
    } else {
      s.misses++; s.result = 'MISS'; s.resultT = 1.2;
    }
    s.lit = (s.lit + 1) % 3;
  }
  return r;
};
function kp7DrawSkillShot() {
  if (G.mode !== 'play' || G.acid) return;
  const s = KP7.ss;
  const sb = shooterBall();
  const show = !!sb || s.armed;
  if (!show && s.resultT <= 0) return;
  ctx.save();
  KP7_SS_TARGETS.forEach((t, i) => {
    const lit = i === s.lit && !!sb && plunge.held || (i === s.armLit && s.armed);
    const x = t.x, y = t.y + HUD;
    const pulse = 0.6 + 0.4 * Math.sin(G.time * 8);
    ctx.save();
    if (lit) { ctx.globalCompositeOperation = 'lighter'; glowAt(GOLD, x, y, 30, 0.55 * pulse); ctx.globalCompositeOperation = 'source-over'; }
    ctx.fillStyle = lit ? '#ffe08a' : 'rgba(20,40,34,0.85)';
    ctx.beginPath(); ctx.arc(x, y, 15, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = lit ? '#fff6c8' : '#6f8a70'; ctx.lineWidth = 2.5; ctx.stroke();
    kpLilyPad(x, y, 9, lit ? '#3f8a42' : '#2f6b3a', 0.9);
    ctx.restore();
  });
  if (sb && plunge.held) {
    // big power meter beside the plunger lane
    const x = 470, y0 = HUD + 560, h = 300, w = 26;
    ctx.fillStyle = 'rgba(5,10,8,0.82)'; ctx.beginPath(); ctx.roundRect(x - 6, y0 - 26, w + 12, h + 36, 10); ctx.fill();
    ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#10241e'; ctx.fillRect(x, y0, w, h);
    KP7_SS_TARGETS.forEach((t, i) => {
      const yc = y0 + h * (1 - t.p);
      ctx.fillStyle = i === s.lit ? 'rgba(255,208,80,0.85)' : 'rgba(120,150,130,0.35)';
      ctx.fillRect(x, yc - h * 0.10, w, h * 0.20);
      if (i === s.lit) { ctx.fillStyle = '#fff6c8'; ctx.fillRect(x, yc - h * 0.035, w, h * 0.07); }
    });
    const p = plunge.p;
    const yy = y0 + h * (1 - p);
    ctx.fillStyle = '#b9f26a'; ctx.fillRect(x - 8, yy - 3, w + 16, 6);
    ctx.textAlign = 'center'; ctx.font = '12px ' + FONT; ctx.fillStyle = '#ffe08a';
    ctx.fillText('POWER', x + w / 2, y0 - 10);
    ctx.font = '11px ' + FONT; ctx.fillStyle = '#dfffee';
    ctx.fillText('RELEASE ON THE LIT TARGET', 300, HUD + 262);
  }
  if (s.resultT > 0 && s.result !== 'MISS') {
    ctx.globalAlpha = Math.min(1, s.resultT);
    ctx.textAlign = 'center'; ctx.font = '26px ' + FONT;
    ctx.lineWidth = 5; ctx.strokeStyle = '#071410';
    const txt = s.result === 'SUPER' ? 'SUPER SKILL SHOT!' : 'SKILL SHOT!';
    ctx.strokeText(txt, 300, HUD + 330); ctx.fillStyle = s.result === 'SUPER' ? GOLD : LIME; ctx.fillText(txt, 300, HUD + 330);
  }
  ctx.restore();
}

// ====================================================================
// 4. KROCCO VIDEO MODE
// ====================================================================
const kp7LaneBase = laneHit;
laneHit = function (i, b) {
  const before = G.hoodDone;
  const r = kp7LaneBase(i, b);
  if (G.hoodDone > before && !KP7.flow && !KP7.vm.active) {
    KP7.vm.lit = true;
    callout('VIDEO MODE LIT', 'SHOOT THE CROC MOUTH', '#ff9ad8', 2.0);
  }
  return r;
};
const kp7SaucerBase = saucerHit;
saucerHit = function (b) {
  if (KP7.vm.lit && !KP7.vm.active && !G.acid && !KP7.flow) {
    KP7.vm.lit = false;
    kp7SaucerBase(b);
    kp7StartVideo(b);
    return;
  }
  return kp7SaucerBase(b);
};
function kp7StartVideo(b) {
  const v = KP7.vm;
  v.active = true; v.t = 0; v.x = 300; v.vx = 0; v.items = []; v.spawnT = 0.6; v.flies = 0; v.hits = 0; v.payout = 0; v.speed = 1; v.done = false; v.endT = 0; v.flash = 0;
  v.ball = b;
  b.state = 'video'; b.vx = 0; b.vy = 0; b.x = SAUCER.x; b.y = SAUCER.y;
  callout('KROCCO VIDEO MODE', 'STEER WITH THE FLIPPER BUTTONS', '#ff9ad8', 1.6);
  Audio.S.mode();
}
function kp7VideoUpdate(dt) {
  const v = KP7.vm;
  if (!v.active) return;
  if (G.mode !== 'play') return;
  const b = v.ball;
  if (b) { b.state = 'video'; b.x = SAUCER.x; b.y = SAUCER.y; b.vx = 0; b.vy = 0; }
  if (v.done) {
    v.endT -= dt;
    if (v.endT <= 0) kp7EndVideo();
    return;
  }
  v.t += dt;
  v.speed = 1 + v.t / 8;
  const left = keys.left || touch.left, right = keys.right || touch.right;
  const target = (right ? 1 : 0) - (left ? 1 : 0);
  v.vx = lerp(v.vx, target * 330, Math.min(1, dt * 10));
  if (bot) { // bot steers toward nearest firefly
    const f = v.items.find(it => it.kind === 'fly');
    if (f) v.vx = clamp((f.x - v.x) * 4, -330, 330);
  }
  v.x = clamp(v.x + v.vx * dt, 150, 450);
  v.spawnT -= dt;
  if (v.spawnT <= 0) {
    v.spawnT = Math.max(0.28, 0.75 - v.t * 0.025);
    const heron = Math.random() < 0.38;
    v.items.push({ kind: heron ? 'heron' : 'fly', x: rand(160, 440), y: -30, vy: (heron ? 190 : 150) * v.speed, ph: rand(0, 6.28), spr: Math.floor(Math.random() * 5) });
  }
  const ky = 560;
  for (const it of v.items) {
    it.y += it.vy * dt;
    it.x += Math.sin(v.t * 2 + it.ph) * 30 * dt;
    if (!it.hit && Math.abs(it.y - ky) < 34 && Math.abs(it.x - v.x) < 40) {
      it.hit = true;
      if (it.kind === 'fly') { v.flies++; v.payout += 150000; Audio.S.rock(); }
      else { v.hits++; v.payout = Math.max(0, v.payout - 100000); v.flash = 1; Audio.S.thump(); }
    }
  }
  v.items = v.items.filter(it => it.y < 760 && !it.hit);
  v.flash = Math.max(0, v.flash - dt * 3);
  if (v.t >= 15) {
    v.done = true; v.endT = 2.2;
    v.payout += 250000;
  }
}
function kp7EndVideo() {
  const v = KP7.vm;
  v.active = false;
  const b = v.ball; v.ball = null;
  const pay = Math.round(v.payout);
  if (pay > 0) { G.score += pay; }
  if (b) {
    b.state = 'play'; b.x = SAUCER.x; b.y = SAUCER.y + 40; b.vx = rand(-200, 200); b.vy = 300; b.ejectT = G.time; b.hist.length = 0; b.longHist.length = 0;
  }
  G.ballSave = Math.max(G.ballSave, 8);
  callout('VIDEO MODE ' + fmt(pay), v.flies + ' FIREFLIES · BACK TO THE SWAMP', '#ff9ad8', 2.2);
  Audio.S.jackpot();
}
function kp7DrawVideo() {
  const v = KP7.vm;
  if (G.mode === 'play' && !G.acid && KP7.vm.lit && !v.active) {
    const pulse = 0.5 + 0.5 * Math.sin(G.time * 6);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt('#ff9ad8', SAUCER.x, SAUCER.y + HUD, 40, 0.35 * pulse); ctx.restore();
    ctx.save(); ctx.textAlign = 'center'; ctx.font = '12px ' + FONT; ctx.fillStyle = '#ffd0ee'; ctx.fillText('VIDEO MODE', SAUCER.x, SAUCER.y + HUD + 52); ctx.restore();
  }
  if (!v.active) return;
  ctx.save();
  const X = 110, Y = HUD + 250, W = 380, H = 440;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.roundRect(X + 6, Y + 10, W, H, 22); ctx.fill();
  const g = ctx.createLinearGradient(0, Y, 0, Y + H); g.addColorStop(0, '#1d4f5a'); g.addColorStop(0.6, '#1b5a48'); g.addColorStop(1, '#0d2e26');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(X, Y, W, H, 22); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.roundRect(X, Y, W, H, 22); ctx.clip();
  // river flow lines
  ctx.strokeStyle = 'rgba(180,240,220,0.18)'; ctx.lineWidth = 2;
  for (let k = 0; k < 7; k++) {
    const yy = Y + ((v.t * 120 * v.speed + k * 70) % H);
    ctx.beginPath(); ctx.moveTo(X + 30 + (k % 3) * 110, yy); ctx.lineTo(X + 60 + (k % 3) * 110, yy + 26); ctx.stroke();
  }
  // banks
  ctx.fillStyle = '#1f4a22'; ctx.fillRect(X, Y, 34, H); ctx.fillRect(X + W - 34, Y, 34, H);
  for (const it of v.items) {
    const x = it.x, y = Y + 40 + it.y * 0.62;
    if (it.kind === 'fly') {
      glowAt('#ffe680', x, y, 16, 0.8);
      ctx.fillStyle = '#fff6a8'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.2832); ctx.fill();
    } else {
      const img = IMG['cut' + (it.spr % 5)];
      ctx.save(); ctx.translate(x, y);
      // heron: collection sprite tinted pale with a beak
      if (img) { ctx.globalAlpha = 0.95; ctx.drawImage(img, -24, -24, 48, 48); }
      ctx.fillStyle = 'rgba(220,230,240,0.35)'; ctx.beginPath(); ctx.arc(0, 0, 26, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#ffb13d'; ctx.beginPath(); ctx.moveTo(8, 10); ctx.lineTo(26, 22); ctx.lineTo(6, 18); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  // Krocco on a lily pad
  const ky = Y + 40 + 470 * 0.62;
  kpLilyPad(v.x, ky + 22, 46, '#c9a15a', 0.95);
  const ki = IMG['cut' + CREW.sel] || IMG.ogbe;
  if (ki) ctx.drawImage(ki, v.x - 34, ky - 58, 68, 68);
  if (v.flash > 0) { ctx.fillStyle = 'rgba(255,60,60,' + v.flash * 0.35 + ')'; ctx.fillRect(X, Y, W, H); }
  ctx.restore();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(X, Y, W, H, 22); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '24px ' + FONT; ctx.fillStyle = '#ffe08a'; ctx.fillText('KROCCO VIDEO MODE', LW / 2, Y + 28);
  ctx.font = '15px ' + FONT; ctx.fillStyle = '#dfffee';
  ctx.fillText('FIREFLIES ' + v.flies + '   HERONS ' + v.hits + '   ' + fmt(v.payout), LW / 2, Y + 56);
  const left = Math.max(0, 15 - v.t);
  ctx.fillStyle = '#0e2a24'; ctx.fillRect(X + 50, Y + H - 26, W - 100, 10);
  ctx.fillStyle = '#b9f26a'; ctx.fillRect(X + 50, Y + H - 26, (W - 100) * left / 15, 10);
  if (v.done) { ctx.font = '30px ' + FONT; ctx.fillStyle = '#fff6c8'; ctx.fillText('PAYOUT ' + fmt(v.payout), LW / 2, Y + H / 2); }
  else { ctx.font = '12px ' + FONT; ctx.fillStyle = '#cfe3c0'; ctx.fillText(isTouch ? 'TAP LEFT / RIGHT TO STEER' : 'LEFT / RIGHT TO STEER', LW / 2, Y + 80); }
  ctx.restore();
}

// ====================================================================
// 5. LILY POND UPPER TABLE
// ====================================================================
const POND = { cx: 300, cy: 262, rx: 112, ry: 84, pads: [{ x: 252, y: 232 }, { x: 300, y: 212 }, { x: 348, y: 232 }], exitX: 392 };
KP7.pondFlip = { side: 0, mini: true, pond: true, px: 214, py: 312, len: 50, r0: 8, r1: 5, rest: 0.5, up: -0.5, a: 0.5, w: 0, held: false };
const POND_RAIL = [[404, 300], [470, 330], [512, 420], [514, 560], [500, 720], [482, 850]];
const kp7CaptureBase = captureRamp;
captureRamp = function (b, shot) {
  kp7CaptureBase(b, shot);
  if (shot === 'lramp' && !G.acid && b.ramp) b.ramp.toPond = true;
};
function kp7EnterPond(b) {
  b.state = 'pond'; b.pond = true; b.ramp = null;
  b.x = 300; b.y = 196; b.vx = -40; b.vy = 120;
  b.pondT = 0; b.hist.length = 0; b.longHist.length = 0;
  KP7.pond.visits++;
  Audio.S.lane(1);
}
function kp7PondEllipse(b) {
  const dx = (b.x - POND.cx) / POND.rx, dy = (b.y - POND.cy) / POND.ry;
  const q = dx * dx + dy * dy;
  if (q <= 1) return;
  // exit gap on the right side
  if (b.x > POND.cx + 60 && b.y > POND.cy + 10) { kp7PondExit(b); return; }
  const s = Math.sqrt(q);
  let nx = dx / (POND.rx * s), ny = dy / (POND.ry * s);
  const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
  b.x = POND.cx + dx / s * POND.rx * 0.995; b.y = POND.cy + dy / s * POND.ry * 0.995;
  const vn = b.vx * nx + b.vy * ny;
  if (vn > 0) { b.vx -= 1.55 * vn * nx; b.vy -= 1.55 * vn * ny; }
}
function kp7PondExit(b) {
  b.state = 'pondrail'; b.pond = false;
  b.rail = { t: 0, dur: 1.1 };
  b.vx = 0; b.vy = 0;
  Audio.S.ramp();
}
function kp7StepPondFlipper(h) {
  const f = KP7.pondFlip;
  f.held = !!(keys.left || touch.left || keys.right || touch.right || (bot && (botState.flip[0] || botState.flip[1])));
  const target = f.held ? f.up : f.rest, dir = Math.sign(target - f.a);
  if (Math.abs(target - f.a) < 1e-4) { f.w = 0; return; }
  let na = f.a + dir * (f.held ? 26 : 17) * h;
  if ((dir > 0 && na > target) || (dir < 0 && na < target)) na = target;
  f.w = (na - f.a) / h; f.a = na;
}
function kp7PondPhysics() {
  const balls = G.balls;
  if (!balls.some(b => b.state === 'pond')) return;
  const h = TICK / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    kp7StepPondFlipper(h);
    for (const b of balls) {
      if (b.state !== 'pond') continue;
      b.vy += GRAV * 0.55 * h;
      b.x += b.vx * h; b.y += b.vy * h;
      for (let it = 0; it < 2; it++) {
        kp7PondEllipse(b);
        if (b.state !== 'pond') break;
        FLIP_PASS = it;
        hitFlipper(b, KP7.pondFlip);
        for (let i = 0; i < 3; i++) {
          const p = POND.pads[i];
          const dx = b.x - p.x, dy = b.y - p.y, R = b.r + 13, d2 = dx * dx + dy * dy;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d;
            b.x = p.x + nx * R; b.y = p.y + ny * R;
            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) { b.vx -= 1.6 * vn * nx; b.vy -= 1.6 * vn * ny; }
            if (it === 0 && G.time - (p.cool || -9) > 0.25) { p.cool = G.time; kp7PadHit(i, b); }
          }
        }
      }
      const sp = Math.hypot(b.vx, b.vy); if (sp > 1800) { b.vx *= 1800 / sp; b.vy *= 1800 / sp; }
      if (b.y > POND.cy + POND.ry + 30) kp7PondExit(b);
    }
  }
}
function kp7PadHit(i, b) {
  const P = KP7.pond;
  Audio.S.bumper(i);
  if (!P.pads[i]) {
    P.pads[i] = true;
    addScore(100000, POND.pads[i].x, POND.pads[i].y - 20, 'LILY');
  } else addScore(25000);
  burst(POND.pads[i].x, POND.pads[i].y, LIME, 8, 160);
  if (P.pads.every(Boolean)) {
    P.pads = [false, false, false]; P.jackpots++;
    const v = addScore(1500000, POND.cx, POND.cy + 30, 'POND JACKPOT');
    G.acidNext = Math.max(G.score + 200000, Math.round(G.acidNext - 300000));
    callout('POND JACKPOT', fmt(v) + ' · WARP LIT SOONER', CYAN, 2.2);
    Audio.S.jackpot(); flash(CYAN, 0.35);
    if (KP7.flow) kp7Harmony(8, 'pond');
  }
}
const kp7PhysicsBase = physicsTick;
physicsTick = function () {
  kp7PhysicsBase();
  kp7PondPhysics();
};
const kp7WatchBase = watchdog;
watchdog = function (b, dt) {
  if (b.state === 'pond') {
    b.pondT = (b.pondT || 0) + dt;
    if (!isFinite(b.x) || !isFinite(b.y)) { b.x = 300; b.y = 262; b.vx = 0; b.vy = 0; }
    if (b.pondT > 14) kp7PondExit(b);
    return;
  }
  if (b.state === 'pondrail' || b.state === 'video' || b.state === 'flowcatch') return;
  if (KP7.flow && b.y > TH + 10 && b.x < 541) { kp7FlowCatch(b); return; }
  return kp7WatchBase(b, dt);
};
function kp7PondUpdate(dt) {
  // left ramp finishes → pond
  for (const b of G.balls) {
    if (b.toPondPending && b.state === 'play') { b.toPondPending = false; kp7EnterPond(b); }
    if (b.state === 'ramp' && b.ramp && b.ramp.toPond) b.toPondPending = true;
    if (b.state === 'pondrail') {
      const r = b.rail; r.t += dt / r.dur;
      const p = pathPoint(POND_RAIL, Math.min(1, r.t)); b.x = p[0]; b.y = p[1];
      if (r.t >= 1) { b.state = 'play'; b.rail = null; b.vx = -60; b.vy = 420; b.hist.length = 0; b.longHist.length = 0; }
    }
  }
}
let KP7_POND_LAYER = null;
function kp7PondLayer() {
  if (KP7_POND_LAYER) return KP7_POND_LAYER;
  const c = document.createElement('canvas'); c.width = 600; c.height = 640;
  const prev = ctx; ctx = c.getContext('2d');
  try { kp7DrawPondStatic(); } finally { ctx = prev; }
  KP7_POND_LAYER = c; return c;
}
function kp7DrawPond() {
  if (G.acid) return;
  const onPond = G.balls.some(b => b.state === 'pond');
  ctx.drawImage(kp7PondLayer(), 150, 330, 400, 720, 150, 330, 400, 720);
  if (onPond) { ctx.save(); ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(POND.cx, POND.cy + HUD, POND.rx + 6, POND.ry + 6, 0, 0, 6.2832); ctx.stroke(); ctx.restore(); }
  POND.pads.forEach((p, i) => { if (KP7.pond.pads[i]) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt('#ffe680', p.x, p.y + HUD, 26, 0.6); ctx.restore(); } });
  v5DrawFlipper(KP7.pondFlip, true);
  for (const b of G.balls) if (b.state === 'pond' || b.state === 'pondrail') drawBall(b);
}
function kp7DrawPondStatic() {
  if (G.acid) return;
  const onPond = false;
  ctx.save();
  const cx = POND.cx, cy = POND.cy + HUD;
  ctx.globalAlpha = onPond ? 0.96 : 0.62;
  // raised pond deck
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(cx + 5, cy + 9, POND.rx + 8, POND.ry + 8, 0, 0, 6.2832); ctx.fill();
  const g = ctx.createRadialGradient(cx, cy - 20, 10, cx, cy, POND.rx);
  g.addColorStop(0, '#2f8f86'); g.addColorStop(0.7, '#1d5f5a'); g.addColorStop(1, '#0f3533');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, POND.rx + 6, POND.ry + 6, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = onPond ? '#ffe08a' : '#8fb8a0'; ctx.lineWidth = 3; ctx.stroke();
  // exit gap marker
  ctx.strokeStyle = '#bfffe8'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(cx, cy, POND.rx + 6, POND.ry + 6, 0, 0.15, 0.75); ctx.stroke();
  POND.pads.forEach((p, i) => {
    const lit = KP7.pond.pads[i];
    if (lit) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt('#ffe680', p.x, p.y + HUD, 26, 0.6); ctx.restore(); }
    kpLilyPad(p.x, p.y + HUD, 15, lit ? '#ffe08a' : '#2f6b3a', 1);
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.font = '11px ' + FONT; ctx.fillStyle = 'rgba(230,255,240,0.85)';
  ctx.fillText('LILY POND', cx - 30, cy + POND.ry - 6);
  ctx.restore();
  // habitrail
  ctx.save(); ctx.strokeStyle = 'rgba(200,220,230,0.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); POND_RAIL.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y + HUD); else ctx.moveTo(x, y + HUD); }); ctx.stroke();
  ctx.restore();
}


// ====================================================================
// 2. MIDI + STEMS EXPORT (+ note event log)
// ====================================================================
const KP7_SRC = { bumper: 'bumpers', drop: 'targets', punch: 'targets', flip: 'flippers', sling: 'slings', spin: 'spinner', lane: 'lanes', saucer: 'warp', jackpot: 'warp', catch: 'lanes' };
function kp7LogNote(kind, midi, vel, t, flow) {
  KP7.log.push({ t: Math.max(0, t), midi: Math.round(midi), vel: clamp(vel || 0.6, 0.05, 1), src: KP7_SRC[kind] || 'lanes', kind, flow: !!flow });
  if (KP7.log.length > 6000) KP7.log.splice(0, 1000);
}
// record every tuned-table note with its MIDI pitch
const kp7PlayNoteBase = kp6PlayNote;
kp6PlayNote = function (kind, degreeHint) {
  const before = KP6.noteLog.length;
  const lastT = before ? KP6.noteLog[before - 1].t : -1;
  const r = kp7PlayNoteBase(kind, degreeHint);
  const n = KP6.noteLog[KP6.noteLog.length - 1];
  if (!n || (KP6.noteLog.length === before && n.t === lastT)) return r;
  const midi = Math.round(69 + 12 * Math.log2(n.freq / 440));
  const t = KP7.logT0 ? (performance.now() - KP7.logT0) / 1000 : 0;
  if (KP7.flow) {
    // replace harsh character: flow uses gentle notes in the 432-based scale
    kp7FlowNote(kind, kp7FlowMidi(degreeHint != null ? degreeHint : KP6.stepIdx, kind === 'flip' ? -1 : 0), n.vol);
  } else {
    kp7LogNote(kind, midi, n.vol, t, false);
  }
  return r;
};

function kp7Bpm() { return KP7.flowLog ? KP7_FLOW_BPM : 108; }
// Export span shared by the song, MIDI and stems:
//  - normal game: the last ~30 s of play (the same rolling window the song recorder keeps)
//  - Flow session: the whole session, capped at the last 10 minutes
// Times in the exported notes are relative to the start of that span, so MIDI and stems line up with the song.
const KP7_EXPORT_SPAN = 30, KP7_FLOW_EXPORT_CAP = 600;
function kp7NowT() { return KP7.logT0 ? (performance.now() - KP7.logT0) / 1000 : 0; }
function kp7ExportSpan() {
  const end = KP7.logEnd != null ? KP7.logEnd : kp7NowT();
  const span = KP7.flowLog ? KP7_FLOW_EXPORT_CAP : KP7_EXPORT_SPAN;
  const start = Math.max(0, end - span);
  return { start, end, dur: Math.max(1, end - start) };
}
function kp7SessionNotes() {
  const w = kp7ExportSpan();
  return KP7.log.filter(n => n.t >= w.start && n.t <= w.end + 0.001).map(n => Object.assign({}, n, { t: Math.max(0, n.t - w.start) }));
}
// groove events (bass + drums) reconstructed from the swamp groove pattern, placed on absolute time
function kp7GrooveEvents(dur) {
  const bass = [], drums = [];
  if (KP7.flowLog) return { bass, drums };
  const bpm = 86, beat = 60 / bpm;
  const roots = [38, 34, 31, 33];
  const off = kp7ExportSpan().start; // keep the groove in phase with the session, shifted into the export span
  for (let bar = 0; (bar * 4 * beat - off) < dur; bar++) {
    const t0 = bar * 4 * beat - off, rf = roots[Math.floor(bar / 2) % 4];
    [[0, 1, 0], [1.5, 0.5, 0], [2, 1, 0], [2.75, 0.5, 0], [3.5, 0.5, 1]].forEach(([b, d, fifth]) => {
      const t = t0 + b * beat; if (t >= 0 && t < dur) bass.push({ t, midi: rf + (fifth ? 7 : 0), dur: d * beat * 0.95, vel: 0.8 });
    });
    [0, 2.5].forEach(b => { const t = t0 + b * beat; if (t >= 0 && t < dur) drums.push({ t, midi: 36, dur: 0.2, vel: 0.9 }); });
    [1, 3].forEach(b => { const t = t0 + b * beat; if (t >= 0 && t < dur) drums.push({ t, midi: 37, dur: 0.1, vel: 0.6 }); });
    for (let e8 = 0; e8 < 8; e8++) { const t = t0 + e8 * beat / 2; if (t >= 0 && t < dur) drums.push({ t, midi: 42, dur: 0.05, vel: e8 % 2 ? 0.35 : 0.5 }); }
  }
  return { bass, drums };
}
function kp7VLQ(n) { const out = [n & 0x7f]; n >>= 7; while (n > 0) { out.unshift((n & 0x7f) | 0x80); n >>= 7; } return out; }
function kp7MidiTrack(events, name) {
  // events: {tick, data:[...]} ; sorted
  const bytes = [];
  const meta = (type, data) => { bytes.push(0x00, 0xff, type, ...kp7VLQ(data.length), ...data); };
  if (name) meta(0x03, [...name].map(c => c.charCodeAt(0)));
  events.sort((a, b) => a.tick - b.tick || (a.order || 0) - (b.order || 0));
  let last = 0;
  for (const e of events) { bytes.push(...kp7VLQ(Math.max(0, e.tick - last)), ...e.data); last = e.tick; }
  bytes.push(0x00, 0xff, 0x2f, 0x00);
  const head = [0x4d, 0x54, 0x72, 0x6b, (bytes.length >>> 24) & 255, (bytes.length >>> 16) & 255, (bytes.length >>> 8) & 255, bytes.length & 255];
  return [...head, ...bytes];
}
function kp7BuildMidi() {
  const PPQ = 480, bpm = kp7Bpm();
  const notes = kp7SessionNotes();
  const grid = (60 / bpm) / (KP7.flowLog ? 2 : 4); // same grid used live: 16ths at 108, 8ths in flow
  const toTick = (sec) => Math.round(sec * bpm / 60 * PPQ);
  const q = (sec) => Math.round(sec / grid) * grid;
  const dur = kp7ExportSpan().dur;
  const tempo = Math.round(60e6 / bpm);
  const tempoTrack = kp7MidiTrack([{ tick: 0, data: [0xff, 0x51, 0x03, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255] }, { tick: 0, data: [0xff, 0x58, 0x04, 4, 2, 24, 8] }, { tick: toTick(dur), order: 2, data: [0xff, 0x01, 0x00] }], 'Krocco Pinball'); // end marker = export span length
  const tracks = [tempoTrack];
  const order = [['bumpers', 0], ['targets', 1], ['flippers', 2], ['slings', 3], ['spinner', 4], ['lanes', 5], ['warp', 6]];
  for (const [src, ch] of order) {
    const ev = [];
    for (const n of notes) if (n.src === src) {
      const t = q(n.t), on = toTick(t), off = Math.min(toTick(dur), toTick(t + Math.max(grid, 0.12)));
      const vel = Math.max(1, Math.min(127, Math.round(n.vel * 127)));
      ev.push({ tick: on, order: 1, data: [0x90 | ch, n.midi & 127, vel] });
      ev.push({ tick: off, order: 0, data: [0x80 | ch, n.midi & 127, 0] });
    }
    tracks.push(kp7MidiTrack(ev, src));
  }
  const gv = kp7GrooveEvents(dur);
  const bassEv = [];
  for (const b of gv.bass) { bassEv.push({ tick: toTick(b.t), order: 1, data: [0x97, b.midi, Math.round(b.vel * 127)] }); bassEv.push({ tick: Math.min(toTick(dur), toTick(b.t + b.dur)), order: 0, data: [0x87, b.midi, 0] }); }
  tracks.push(kp7MidiTrack(bassEv, 'groove bass'));
  const drumEv = [];
  for (const d of gv.drums) { drumEv.push({ tick: toTick(d.t), order: 1, data: [0x99, d.midi, Math.round(d.vel * 127)] }); drumEv.push({ tick: Math.min(toTick(dur), toTick(d.t + d.dur)), order: 0, data: [0x89, d.midi, 0] }); }
  tracks.push(kp7MidiTrack(drumEv, 'groove drums'));
  const n = tracks.length;
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (n >> 8) & 255, n & 255, (PPQ >> 8) & 255, PPQ & 255];
  const all = [...head]; for (const t of tracks) all.push(...t);
  return new Blob([new Uint8Array(all)], { type: 'audio/midi' });
}

// ---- offline stem rendering
function kp7Wav(buf, sr) {
  const len = buf.length;
  const ab = new ArrayBuffer(44 + len * 2), dv = new DataView(ab);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) { const v = Math.max(-0.98, Math.min(0.98, Math.tanh(buf[i]))); dv.setInt16(44 + i * 2, Math.floor(v * 32767), true); }
  return new Blob([ab], { type: 'audio/wav' });
}
function kp7RenderStems() {
  const sr = 22050, bpm = kp7Bpm();
  const notes = kp7SessionNotes();
  const dur = kp7ExportSpan().dur;
  const len = Math.floor(sr * dur);
  const table = new Float32Array(len), groove = new Float32Array(len), amb = new Float32Array(len);
  const grid = (60 / bpm) / (KP7.flowLog ? 2 : 4);
  const hz = (m) => (KP7.flowLog ? 432 : 440) * Math.pow(2, (m - 69) / 12);
  for (const n of notes) {
    const t = Math.round(n.t / grid) * grid;
    const s0 = Math.floor(t * sr);
    const nd = KP7.flowLog ? 1.8 : 0.24;
    const nl = Math.min(len - s0, Math.floor(nd * sr));
    const f = hz(n.midi);
    for (let i = 0; i < nl; i++) {
      const tt = i / sr, att = Math.min(1, tt / (KP7.flowLog ? 0.04 : 0.012)), dec = Math.exp(-tt / (nd * 0.45));
      const ph = (f * tt) % 1;
      const s = n.kind === 'flip' || n.kind === 'spin' || KP7.flowLog ? Math.sin(2 * Math.PI * ph) : 4 * Math.abs(ph - 0.5) - 1;
      table[s0 + i] += s * n.vel * 0.5 * att * dec;
    }
  }
  const gv = kp7GrooveEvents(dur);
  for (const b of gv.bass) {
    const s0 = Math.floor(b.t * sr), nl = Math.min(len - s0, Math.floor(b.dur * sr)), f = 440 * Math.pow(2, (b.midi - 69) / 12);
    for (let i = 0; i < nl; i++) { const tt = i / sr; groove[s0 + i] += Math.tanh(1.6 * Math.sin(2 * Math.PI * f * tt)) * 0.28 * Math.exp(-3.2 * tt); }
  }
  let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  for (const d of gv.drums) {
    const s0 = Math.floor(d.t * sr), nl = Math.min(len - s0, Math.floor(0.3 * sr));
    for (let i = 0; i < nl; i++) {
      const tt = i / sr;
      if (d.midi === 36) groove[s0 + i] += Math.sin(2 * Math.PI * (48 + 70 * Math.exp(-28 * tt)) * tt) * 0.5 * Math.exp(-9 * tt) * d.vel;
      else if (d.midi === 37) groove[s0 + i] += (R() * 0.5 + Math.sin(2 * Math.PI * 1750 * tt) * 0.5) * 0.25 * Math.exp(-45 * tt) * d.vel;
      else groove[s0 + i] += R() * 0.12 * Math.exp(-60 * tt) * d.vel;
    }
  }
  // ambience: flow drones or night-swamp air
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const tt = i / sr;
    lp += 0.05 * (R() - lp);
    if (KP7.flowLog) {
      const C4 = 432 * Math.pow(2, -9 / 12);
      amb[i] = (Math.sin(2 * Math.PI * C4 / 2 * tt) * 0.18 + Math.sin(2 * Math.PI * 396 * tt) * 0.05 + Math.sin(2 * Math.PI * 528 * tt) * 0.04) * (0.7 + 0.3 * Math.sin(tt * 0.3)) + lp * 0.25;
    } else amb[i] = lp * 0.35;
  }
  return { table: kp7Wav(table, sr), groove: kp7Wav(groove, sr), ambience: kp7Wav(amb, sr) };
}
// minimal ZIP (stored)
function kp7Crc32(u8) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < u8.length; i++) { c = (crc ^ u8[i]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
async function kp7Zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = enc.encode(f.name);
    const crc = kp7Crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0, true); lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0, true); ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  let cdSize = 0; for (const c of central) cdSize += c.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
async function kp7BuildStems() {
  const base = kp7FileBase();
  const s = kp7RenderStems();
  return kp7Zip([
    { name: base + '-table-notes.wav', blob: s.table },
    { name: base + '-groove.wav', blob: s.groove },
    { name: base + '-ambience.wav', blob: s.ambience },
    { name: base + '.mid', blob: kp7BuildMidi() },
  ]);
}
async function kp7ExportMidi(share) {
  KP7.exportStatus = 'WRITING MIDI…';
  const blob = kp7BuildMidi(); KP7.midiBlob = blob;
  const name = kp7FileBase() + '.mid';
  const r = share ? await kp7ShareOrDownload(blob, name, 'Krocco Pinball MIDI') : (kp7Download(blob, name) ? 'downloaded' : 'failed');
  KP7.exportStatus = (r === 'shared' ? 'SHARED ' : 'SAVED ') + name.toUpperCase() + ' · DROP INTO YOUR MPC OR DAW';
  return blob;
}
async function kp7ExportStems(share) {
  KP7.exportStatus = 'RENDERING STEMS…';
  await new Promise(r => setTimeout(r, 30));
  const blob = await kp7BuildStems(); KP7.stemsBlob = blob;
  const name = kp7FileBase() + '-stems.zip';
  const r = share ? await kp7ShareOrDownload(blob, name, 'Krocco Pinball Stems') : (kp7Download(blob, name) ? 'downloaded' : 'failed');
  KP7.exportStatus = (r === 'shared' ? 'SHARED ' : 'SAVED ') + name.toUpperCase() + ' · DROP INTO YOUR MPC OR DAW';
  return blob;
}

// game over export buttons (under the song button)
const KP7_MIDI_BTN = { x: 214, y: HUD + 1034, w: 172, h: 50 };
const KP7_STEMS_BTN = { x: 398, y: HUD + 1034, w: 172, h: 50 };
function kp7GameOverVisible() { return G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 && !CARD.preview && !KP6.songOpen && !KP7.lockerOpen; }
function kp7DrawExportButtons() {
  if (!kp7GameOverVisible()) return;
  kp7Btn(KP7_MIDI_BTN, 'EXPORT MIDI', '#2c1b0e', '#1a0f06', '#ffe08a', 15);
  kp7Btn(KP7_STEMS_BTN, 'EXPORT STEMS', '#2c1b0e', '#1a0f06', '#ffe08a', 15);
  ctx.save(); ctx.textAlign = 'center'; ctx.font = '11px ' + FONT; ctx.fillStyle = '#cfe3c0';
  ctx.fillText(KP7.exportStatus || 'DROP INTO YOUR MPC OR DAW', LW / 2, HUD + 1095); ctx.restore();
}


// ====================================================================
// MENU: Flow Mode + Locker buttons, XP bar, locker screen
// ====================================================================
Object.assign(PLAY_BTN, { x: 40, y: HUD + 690, w: 250, h: 70 });
const KP7_FLOW_BTN = { x: 310, y: HUD + 690, w: 250, h: 70 };
const KP7_LOCKER_BTN = { x: 16, y: HUD + 1006, w: 92, h: 32 };
Object.assign(KP6_WEEKLY_CREDIT, { x: 118, y: HUD + 1007, w: 466, h: 30 });
const KP7_LOCK_CLOSE = { x: 200, y: HUD + 1000, w: 200, h: 50 };

function kp7DrawMenuExtras() {
  if (G.mode !== 'title' && G.mode !== 'attract') return;
  if (KP7.lockerOpen) return;
  // menu Krocco cosmetic
  const mi = kp7MenuImg();
  if (mi && (G.mode === 'title')) {
    const bob = Math.sin(G.time * 1.5) * 5, cx = LW / 2, cy = HUD + 196 + bob;
    const h = 270, w = h * mi.width / mi.height;
    ctx.save(); ctx.drawImage(mi, cx - w / 2, cy - h / 2, w, h); ctx.restore();
  }
  const r = KP7_FLOW_BTN, t = G.time;
  // redraw the narrowed PLAY button so its label fits
  {
    const q = PLAY_BTN;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.roundRect(q.x + 3, q.y + 7, q.w, q.h, q.h / 2); ctx.fill();
    const pg = ctx.createLinearGradient(q.x, q.y, q.x, q.y + q.h); pg.addColorStop(0, '#b8f08a'); pg.addColorStop(0.5, '#6cc24a'); pg.addColorStop(1, '#2f7d36');
    ctx.fillStyle = pg; ctx.beginPath(); ctx.roundRect(q.x, q.y, q.w, q.h, q.h / 2); ctx.fill();
    ctx.strokeStyle = '#f3e2b0'; ctx.lineWidth = 4; ctx.stroke();
    ctx.font = '44px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 7; ctx.strokeStyle = '#14300f';
    ctx.strokeText('PLAY', q.x + q.w / 2, q.y + q.h / 2 + 2); ctx.fillStyle = '#fffbe6'; ctx.fillText('PLAY', q.x + q.w / 2, q.y + q.h / 2 + 2);
    ctx.restore();
  }
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.roundRect(r.x + 3, r.y + 7, r.w, r.h, r.h / 2); ctx.fill();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, '#9fe8dc'); g.addColorStop(0.5, '#3fb0a8'); g.addColorStop(1, '#1d5f6a');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, r.h / 2); ctx.fill();
  ctx.strokeStyle = '#f3e2b0'; ctx.lineWidth = 4; ctx.stroke();
  ctx.font = '34px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 6; ctx.strokeStyle = '#0a2a2a';
  ctx.strokeText('FLOW MODE', r.x + r.w / 2, r.y + r.h / 2 + 2); ctx.fillStyle = '#fffbe6'; ctx.fillText('FLOW MODE', r.x + r.w / 2, r.y + r.h / 2 + 2);
  ctx.restore();
  kp7Btn(KP7_LOCKER_BTN, 'LOCKER', '#2c1b0e', '#1a0f06', '#ffe08a', 14);
  // XP progress bar
  const y = HUD + 1050;
  const cur = kp7XpForLevel(KP7.level), nxt = kp7XpForLevel(KP7.level + 1);
  const k = clamp((KP7.xp - cur) / Math.max(1, nxt - cur), 0, 1);
  ctx.save();
  ctx.fillStyle = 'rgba(8,26,22,0.86)'; ctx.beginPath(); ctx.roundRect(110, y, 380, 26, 13); ctx.fill();
  ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#b9f26a'; ctx.beginPath(); ctx.roundRect(114, y + 4, Math.max(10, 372 * k), 18, 9); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '13px ' + FONT; ctx.fillStyle = '#0b2010';
  ctx.fillText('SWAMP LEVEL ' + KP7.level + '  ·  ' + Math.floor(KP7.xp - cur) + ' / ' + (nxt - cur) + ' XP', 300, y + 14);
  ctx.restore();
}

function kp7LockerItems(cat) { return KP7_UNLOCKS.filter(u => u.cat === cat); }
function kp7LockerRect(i) { const col = i % 3, row = Math.floor(i / 3); return { x: 50 + col * 170, y: HUD + 330 + row * 150, w: 160, h: 136 }; }
function kp7DrawLocker() {
  if (!KP7.lockerOpen) return;
  ctx.save();
  ctx.fillStyle = 'rgba(3,10,8,0.94)'; ctx.fillRect(0, 0, LW, LH);
  kpWoodPanel(30, HUD + 60, LW - 60, 920, 18);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '40px ' + FONT; ctx.fillStyle = '#ffe08a'; ctx.fillText('LOCKER', LW / 2, HUD + 110);
  ctx.font = '14px ' + FONT; ctx.fillStyle = '#d9f7c8';
  ctx.fillText('SWAMP LEVEL ' + KP7.level + ' · ' + KP7.xp + ' XP · LOOKS ONLY, NO GAMEPLAY PERKS', LW / 2, HUD + 146);
  KP7_CATS.forEach(([c, label], i) => {
    const r = { x: 40 + i * 132, y: HUD + 170, w: 124, h: 40 };
    kp7Btn(r, label, KP7.lockerTab === i ? '#3f8a42' : '#1d4a44', '#0a2422', '#ffe6a8', 14);
  });
  const cat = KP7_CATS[KP7.lockerTab][0];
  kp7LockerItems(cat).forEach((u, i) => {
    const r = kp7LockerRect(i);
    const un = KP7.level >= u.lvl, eq = KP7.equip[cat] === u.id;
    ctx.fillStyle = eq ? 'rgba(185,242,106,0.22)' : 'rgba(8,26,22,0.9)';
    ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 12); ctx.fill();
    ctx.strokeStyle = eq ? '#b9f26a' : '#c9a15a'; ctx.lineWidth = eq ? 3 : 1.5; ctx.stroke();
    const cx = r.x + r.w / 2, cy = r.y + 52;
    ctx.save(); if (!un) ctx.globalAlpha = 0.35;
    if (cat === 'ball') {
      const cols = KP7_BALL[u.id] || ['#ffffff', '#c8ccd4', '#6a7080'];
      const g = ctx.createRadialGradient(cx - 10, cy - 12, 3, cx, cy, 30); g.addColorStop(0, cols[0]); g.addColorStop(0.5, cols[1]); g.addColorStop(1, cols[2]);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 30, 0, 6.2832); ctx.fill();
    } else if (cat === 'flip') {
      ctx.fillStyle = KP7_FLIP[u.id] || LIME; ctx.beginPath(); ctx.roundRect(cx - 44, cy - 12, 88, 24, 12); ctx.fill();
    } else if (cat === 'light') {
      ctx.fillStyle = KP7_LIGHT[u.id] ? KP7_LIGHT[u.id].replace(/[\d.]+\)$/, '0.95)') : '#3f8a42';
      ctx.beginPath(); ctx.arc(cx, cy, 30, 0, 6.2832); ctx.fill();
    } else {
      const im = u.id === 'ogbe' ? IMG.ogbe : u.id === 'weekly' ? KP6.weeklyCapImg : IMG[u.id];
      if (im) ctx.drawImage(im, cx - 34, cy - 36, 68, 68);
    }
    ctx.restore();
    ctx.font = '13px ' + FONT; ctx.fillStyle = un ? '#fffbe6' : '#8a9678';
    fitFont(ctx, u.name, 13, r.w - 10); ctx.fillText(u.name, cx, r.y + 104);
    ctx.font = '11px ' + FONT; ctx.fillStyle = eq ? '#b9f26a' : un ? '#cfe3c0' : '#ffb13d';
    ctx.fillText(eq ? 'EQUIPPED' : un ? 'TAP TO EQUIP' : 'LEVEL ' + u.lvl, cx, r.y + 122);
  });
  ctx.restore();
  kp7Btn(KP7_LOCK_CLOSE, 'CLOSE', '#2c1b0e', '#1a0f06', '#f6e7bf', 18);
}
function kp7LockerPointer(x, y) {
  if (inRect(KP7_LOCK_CLOSE, x, y)) { KP7.lockerOpen = false; return true; }
  for (let i = 0; i < 4; i++) { const r = { x: 40 + i * 132, y: HUD + 170, w: 124, h: 40 }; if (inRect(r, x, y)) { KP7.lockerTab = i; Audio.S.tick(); return true; } }
  const cat = KP7_CATS[KP7.lockerTab][0];
  const items = kp7LockerItems(cat);
  for (let i = 0; i < items.length; i++) if (inRect(kp7LockerRect(i), x, y)) {
    const u = items[i];
    if (KP7.level >= u.lvl) { KP7.equip[cat] = u.id; kp7SaveProgress(); Audio.S.tick(); }
    return true;
  }
  return true;
}

// ====================================================================
// lifecycle hooks
// ====================================================================
const kp7StartGameBase = startGame;
startGame = function () {
  const flow = KP7.flowPending; KP7.flowPending = false;
  KP7.flow = flow; KP7.lockerOpen = false; KP7.exportStatus = '';
  KP7.log = []; KP7.logT0 = performance.now(); KP7.logEnd = null; KP7.flowLog = flow;
  KP7.milestones = 0;
  KP7.vm.active = false; KP7.vm.lit = false; KP7.vm.ball = null;
  KP7.pond.pads = [false, false, false];
  KP7.ss.result = ''; KP7.ss.resultT = 0; KP7.ss.armed = false;
  const r = kp7StartGameBase();
  if (flow) {
    KP7.flowOn = true; KP7.harmony = 40; KP7.peak = 40; KP7.flowT = 0; KP7.rallyT = 0; KP7.catches = 0; KP7.nudges = 0; KP7.gentle = 0; KP7.lastShot = ''; KP7.shotVariety = new Set();
    KP7.submitted = false;
    G.ballsPerGame = 99;
    kp7MusicLevel(0.0001); kp7BusLevel(0.0);
    kp7StartDrones();
    FX.callouts.length = 0;
    kp7FetchFlow();
  } else {
    kp7MusicLevel(0.32); kp7BusLevel(1);
  }
  return r;
};
const kp7GameOverBase = gameOver;
gameOver = function () {
  if (KP7.flow) { kp7EndFlow(); return; }
  const r = kp7GameOverBase();
  kp7AwardXP(false);
  return r;
};
// voice: flow is silent unless soft voice option is on
if (typeof kp4Say === 'function') {
  const kp7SayBase = kp4Say;
  kp4Say = function (key) {
    if (KP7.flow && !KP7.softVoice) return;
    return kp7SayBase(key);
  };
}

const kp7UpdateBase = update;
update = function (dt) {
  // video mode freezes the table
  kp7UpdateBase(dt);
  if (KP7.vm.active && G.mode === 'play') kp7VideoUpdate(dt);
  kp7PondUpdate(dt);
  kp7FlowUpdate(dt);
  const s = KP7.ss;
  if (s.resultT > 0) s.resultT -= dt;
  if (s.armed) { s.armT -= dt; if (s.armT <= 0) s.armed = false; }
  if (shooterBall() && plunge.held) { s.rotT += dt; if (s.rotT > 0.8) { s.rotT = 0; s.lit = (s.lit + 1) % 3; } }
  // video ball safety
  if (KP7.vm.active && KP7.vm.ball) { KP7.vm.ball.state = 'video'; }
};

// pause toggle helper for flow
function kp7TogglePause() { if (G.mode === 'play') G.mode = 'paused'; else if (G.mode === 'paused') G.mode = 'play'; keys.left = keys.right = keys.plunge = false; }

function kp7Pointer(x, y) {
  if (KP7.lockerOpen) return kp7LockerPointer(x, y);
  if (G.mode === 'flowend') {
    if (KP6.songOpen) return false;
    if (inRect(KP7_FE_AGAIN, x, y)) { kp7StartFlow(); return true; }
    if (inRect(KP7_FE_MENU, x, y)) { kp7LeaveFlow(); return true; }
    if (inRect(KP7_FE_MIDI, x, y)) { kp7ExportMidi(true); return true; }
    if (inRect(KP7_FE_STEMS, x, y)) { kp7ExportStems(true); return true; }
    if (inRect(KP7_FE_SONG, x, y)) { KP6.songOpen = true; KP6.songStatus = ''; return true; }
    return true;
  }
  if (kp7FlowActive()) {
    if (inRect(KP7_FLOW_PAUSE, x, y)) { kp7TogglePause(); return true; }
    if (inRect(KP7_FLOW_END, x, y)) { kp7EndFlow(); return true; }
    if (inRect(KP7_FLOW_HP, x, y)) { KP7.headphones = !KP7.headphones; kp7SetBinaural(KP7.headphones); return true; }
    if (inRect(KP7_FLOW_VOICE, x, y)) { KP7.softVoice = !KP7.softVoice; return true; }
    return false;
  }
  if ((G.mode === 'title' || G.mode === 'attract') && !KP5.boardOpen && !RULES.open) {
    if (inRect(KP7_FLOW_BTN, x, y)) { Audio.init(); kp7StartFlow(); return true; }
    if (inRect(KP7_LOCKER_BTN, x, y)) { KP7.lockerOpen = true; Audio.S.tick(); return true; }
  }
  if (kp7GameOverVisible()) {
    if (inRect(KP7_MIDI_BTN, x, y)) { kp7ExportMidi(true); return true; }
    if (inRect(KP7_STEMS_BTN, x, y)) { kp7ExportStems(true); return true; }
  }
  return false;
}
canvas.addEventListener('touchstart', e => {
  for (const t of e.changedTouches) { const [x, y] = toLogical(t); if (kp7Pointer(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); } }
}, { passive: false, capture: true });
canvas.addEventListener('mousedown', e => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / VS, y = (e.clientY - r.top) / VS;
  if (kp7Pointer(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
window.addEventListener('keydown', e => {
  if (KP7.lockerOpen && (e.code === 'Escape' || e.code === 'Enter')) { KP7.lockerOpen = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (G.mode === 'flowend' && (e.code === 'Escape')) { kp7LeaveFlow(); e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

const kp7RenderBase = render;
render = function (dt) {
  kp7RenderBase(dt);
  kp7DrawLighting();
  if (!G.acid && (G.mode === 'play' || G.mode === 'paused' || G.mode === 'bonus')) {
    kp7DrawPond();
    kp7DrawSkillShot();
    kp7DrawVideo();
  }
  kp7DrawFlow();
  kp7DrawMenuExtras();
  kp7DrawExportButtons();
  kp7DrawFlowEnd();
  kp7DrawLocker();
  // progression summary on game over
  if (kp7GameOverVisible()) {
    ctx.save(); ctx.textAlign = 'center'; ctx.font = '12px ' + FONT; ctx.fillStyle = '#ffe08a';
    const un = KP7.unlockedNow.length ? ' · UNLOCKED ' + KP7.unlockedNow.map(u => u.name).join(', ') : '';
    fitFont(ctx, 'SWAMP LEVEL ' + KP7.level + ' · +' + KP7.lastXpGain + ' XP' + un, 12, 560);
    ctx.fillText('SWAMP LEVEL ' + KP7.level + ' · +' + KP7.lastXpGain + ' XP' + un, LW / 2, HUD + 940);
    ctx.restore();
  }
};
// flow end shouldn't auto-return; tickScreens only handles known modes.

if (window.KP) {
  window.KP.kp7 = KP7;
  window.KP.startFlow = kp7StartFlow;
  window.KP.endFlow = kp7EndFlow;
  window.KP.buildMidi = kp7BuildMidi;
  window.KP.buildStems = kp7BuildStems;
  window.KP.renderStems = kp7RenderStems;
  window.KP.flowPlausible = kp7FlowPlausible;
  window.KP.startVideo = () => { const b = G.balls.find(b => b.state === 'play' || b.state === 'held'); if (b) kp7StartVideo(b); };
  window.KP.plungerRelease = (p, tap) => plungerRelease(p, tap);
  window.KP.enterPond = () => { const b = G.balls.find(b => b.state === 'play'); if (b) kp7EnterPond(b); };
  window.KP.POND = POND;
  window.KP.progress = () => ({ xp: KP7.xp, level: KP7.level, equip: { ...KP7.equip } });
}

loadChallenge();
loadAssets().then(() => { resize(); G.mode = 'title'; G.modeT = 0; });

// Krocco Pinball by Ogbe — UPDATES panel on the main menu, driven by updates.json (newest first).
(function kpUpdatesPanel() {
  const U = { list: [], open: false, scroll: 0, max: 0, seen: '', loaded: false, drag: null, vel: 0 };
  const SEEN_KEY = 'krocco_pinball_updates_seen_v1';
  try { U.seen = localStorage.getItem(SEEN_KEY) || ''; } catch (e) {}
  const BTN = { x: 14, y: HUD + 12, w: 112, h: 36 };
  const PANEL = { x: 26, y: HUD + 70, w: LW - 52, h: 960 };
  const CLOSE = { x: LW / 2 - 90, y: HUD + 1046, w: 180, h: 48 };
  const VIEW = { top: PANEL.y + 78, bottom: PANEL.y + PANEL.h - 16 };

  if (!headless) fetch('updates.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
    if (j && Array.isArray(j.updates)) U.list = j.updates.filter(u => u && u.title);
    U.loaded = true;
  }).catch(() => { U.loaded = true; });

  function fmtDate(d) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    if (!m) return String(d || '');
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return months[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1];
  }
  function hasNew() { return U.list.length > 0 && U.list[0].id !== U.seen; }
  function menuVisible() {
    if (!(G.mode === 'title' || G.mode === 'attract')) return false;
    try { if (KP5.boardOpen) return false; } catch (e) {}
    try { if (RULES.open) return false; } catch (e) {}
    try { if (KP7.lockerOpen) return false; } catch (e) {}
    return true;
  }
  function wrap(text, size, maxW) {
    ctx.font = size + 'px ' + FONT;
    const words = String(text).split(/\s+/), lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function layout() {
    const items = [];
    let y = 0;
    for (const u of U.list) {
      items.push({ type: 'head', u, y, h: 58 }); y += 58;
      for (const b of (u.bullets || [])) {
        const lines = wrap(b, 15, PANEL.w - 92);
        items.push({ type: 'bullet', lines, y, h: lines.length * 21 + 8 }); y += lines.length * 21 + 8;
      }
      y += 18;
    }
    if (!U.list.length) { items.push({ type: 'empty', y: 20, h: 30 }); y = 60; }
    U.max = Math.max(0, y - (VIEW.bottom - VIEW.top));
    return items;
  }
  function drawButton() {
    if (!menuVisible() || U.open) return;
    ctx.save();
    ctx.fillStyle = 'rgba(8,26,22,0.88)'; ctx.beginPath(); ctx.roundRect(BTN.x, BTN.y, BTN.w, BTN.h, 12); ctx.fill();
    ctx.strokeStyle = '#c9a15a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '16px ' + FONT; ctx.fillStyle = '#ffe08a';
    ctx.fillText('UPDATES', BTN.x + BTN.w / 2, BTN.y + BTN.h / 2 + 1);
    if (hasNew()) { ctx.fillStyle = '#ff4fd8'; ctx.beginPath(); ctx.arc(BTN.x + BTN.w - 6, BTN.y + 6, 7, 0, 6.2832); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.restore();
  }
  function drawPanel() {
    if (!U.open) return;
    const items = layout();
    U.scroll = Math.max(0, Math.min(U.max, U.scroll));
    ctx.save();
    ctx.fillStyle = 'rgba(3,10,8,0.9)'; ctx.fillRect(0, 0, LW, LH);
    kpWoodPanel(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 20);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '38px ' + FONT; ctx.fillStyle = '#ffe08a';
    ctx.fillText('UPDATES', LW / 2, PANEL.y + 42);
    ctx.save();
    ctx.beginPath(); ctx.rect(PANEL.x + 8, VIEW.top, PANEL.w - 16, VIEW.bottom - VIEW.top); ctx.clip();
    for (const it of items) {
      const y = VIEW.top + it.y - U.scroll;
      if (y + it.h < VIEW.top - 10 || y > VIEW.bottom + 10) continue;
      if (it.type === 'head') {
        ctx.fillStyle = 'rgba(185,242,106,0.10)'; ctx.fillRect(PANEL.x + 18, y, PANEL.w - 36, 50);
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = '13px ' + FONT; ctx.fillStyle = '#b9f26a'; ctx.fillText(fmtDate(it.u.date), PANEL.x + 30, y + 15);
        ctx.font = '19px ' + FONT; ctx.fillStyle = '#ffe08a';
        fitFont(ctx, it.u.title, 19, PANEL.w - 60); ctx.fillText(it.u.title, PANEL.x + 30, y + 36);
      } else if (it.type === 'bullet') {
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '15px ' + FONT;
        ctx.fillStyle = '#b9f26a'; ctx.fillText('•', PANEL.x + 34, y + 11);
        ctx.fillStyle = '#f3ecd6';
        it.lines.forEach((ln, i) => ctx.fillText(ln, PANEL.x + 50, y + 11 + i * 21));
      } else {
        ctx.textAlign = 'center'; ctx.font = '16px ' + FONT; ctx.fillStyle = '#cfe3c0'; ctx.fillText('NO UPDATES LOADED', LW / 2, y + 15);
      }
    }
    ctx.restore();
    if (U.max > 0) {
      const vh = VIEW.bottom - VIEW.top, th = Math.max(40, vh * vh / (vh + U.max));
      const ty = VIEW.top + (vh - th) * (U.scroll / U.max);
      ctx.fillStyle = 'rgba(255,224,138,0.55)'; ctx.fillRect(PANEL.x + PANEL.w - 12, ty, 4, th);
    }
    // close button
    ctx.fillStyle = '#14382e'; ctx.beginPath(); ctx.roundRect(CLOSE.x, CLOSE.y, CLOSE.w, CLOSE.h, 14); ctx.fill();
    ctx.strokeStyle = '#b9f26a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '20px ' + FONT; ctx.fillStyle = '#ffe08a';
    ctx.fillText('CLOSE', CLOSE.x + CLOSE.w / 2, CLOSE.y + CLOSE.h / 2 + 1);
    ctx.restore();
  }
  function openPanel() {
    U.open = true; U.scroll = 0;
    if (U.list.length) { U.seen = U.list[0].id; try { localStorage.setItem(SEEN_KEY, U.seen); } catch (e) {} }
    try { Audio.S.tick(); } catch (e) {}
  }
  function closePanel() { U.open = false; }

  const prevRender = render;
  render = function (dt) {
    prevRender(dt);
    if (U.open && U.drag == null && Math.abs(U.vel) > 0.2) { U.scroll += U.vel; U.vel *= 0.92; }
    drawButton();
    drawPanel();
  };

  function pt(e) { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / VS, (e.clientY - r.top) / VS]; }
  function down(x, y) {
    if (U.open) { U.drag = { y, scroll: U.scroll, moved: false }; U.vel = 0; return true; }
    if (menuVisible() && inRect(BTN, x, y)) { openPanel(); return true; }
    return false;
  }
  function move(x, y) {
    if (!U.open || !U.drag) return false;
    const dy = y - U.drag.y;
    if (Math.abs(dy) > 4) U.drag.moved = true;
    U.vel = (U.drag.scroll - dy) - U.scroll;
    U.scroll = U.drag.scroll - dy;
    return true;
  }
  function up(x, y) {
    if (!U.open) return false;
    const d = U.drag; U.drag = null;
    if (d && !d.moved && inRect(CLOSE, x, y)) closePanel();
    return true;
  }
  canvas.addEventListener('touchstart', e => { const t = e.changedTouches[0]; const [x, y] = toLogical(t); if (down(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); } }, { passive: false, capture: true });
  canvas.addEventListener('touchmove', e => { const t = e.changedTouches[0]; const [x, y] = toLogical(t); if (move(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); } }, { passive: false, capture: true });
  canvas.addEventListener('touchend', e => { const t = e.changedTouches[0]; const [x, y] = toLogical(t); if (up(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); } }, { passive: false, capture: true });
  canvas.addEventListener('mousedown', e => { const [x, y] = pt(e); if (down(x, y)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener('mousemove', e => { if (U.open && U.drag) { const [x, y] = pt(e); move(x, y); } }, true);
  window.addEventListener('mouseup', e => { if (U.open) { const [x, y] = pt(e); up(x, y); e.stopImmediatePropagation(); } }, true);
  canvas.addEventListener('wheel', e => { if (!U.open) return; U.scroll += e.deltaY * 0.6; e.preventDefault(); e.stopImmediatePropagation(); }, { passive: false, capture: true });
  window.addEventListener('keydown', e => {
    if (!U.open) return;
    if (e.code === 'Escape' || e.code === 'Enter') closePanel();
    else if (e.code === 'ArrowDown') U.scroll += 60;
    else if (e.code === 'ArrowUp') U.scroll -= 60;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  if (window.KP) window.KP.updates = U;
  else setTimeout(() => { if (window.KP) window.KP.updates = U; }, 0);
})();

requestAnimationFrame(frame);
})();

