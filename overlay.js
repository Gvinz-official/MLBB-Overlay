'use strict';
/* EXOTIC Draft Pick PRO — оверлей. Один источник «Браузер» в OBS, сцены переключаются из панели.
   URL-параметры: ?scene=draft (зафиксировать сцену), ?bg=1 (тестовый фон), ?sound=off (выключить звук). Также /overlay/draft. */
const W = 1920, H = 1080;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
const lockScene = (location.pathname.match(/^\/overlay\/(\w+)/) || [])[1] || params.get('scene') || '';
const soundOff = params.get('sound') === 'off';
if (params.get('bg')) document.body.classList.add('bg');
const stage = $('#stage');

const BP = [1, 2, 3, 4, 5], RP = [9, 10, 11, 12, 13], BB = [6, 7, 8, 17, 18], RB = [14, 15, 16, 19, 20];
const slotN = s => (s <= 5 ? s : s >= 9 && s <= 13 ? s - 8 : [6, 7, 8, 17, 18].includes(s) ? [6, 7, 8, 17, 18].indexOf(s) + 1 : [14, 15, 16, 19, 20].indexOf(s) + 1);

/* ---------- Шаблоны ---------- */
const logo = side => `<div class="logo ${side}" data-logo="${side}"><img alt="" hidden><b data-bind="${side}.tag"></b></div>`;
const pips = side => `<div class="pips ${side}" data-pips="${side}"></div>`;
const card = (slot, kind) => `<div class="card ${kind}" data-slot="${slot}"><img alt="" hidden><div class="ph">${slotN(slot)}</div><span class="tagx"></span><div class="plate"><b class="pl"></b><span class="hn"></span></div></div>`;
const bottombar = () => `<div class="bottombar"><div class="brand"><img data-brandlogo alt="" hidden><b data-bind="event.brand"></b></div><div class="ticker" data-bind="event.ticker"></div><div class="gm" data-bind="gameSeries"></div></div>`;

const teamBlock = side => `<div class="team ${side}" data-side="${side}">${logo(side)}<div class="tname"><small data-bind="${side}.tag"></small><b data-bind="${side}.name"></b></div>${pips(side)}<strong class="tscore" data-bind="${side}.score"></strong></div>`;
const topbar = variant => `<div class="topbar">${teamBlock('blue')}<div class="mid"><div class="midtop"><span data-bind="event.stage"></span><i></i><span data-bind="gameLabel"></span><i></i><span data-bind="seriesLabel"></span></div>${
  variant === 'draft'
    ? '<div class="timer" data-timer>00:30</div><div class="phase" data-bind="phase"></div><div class="tbar"><u data-tbar></u></div>'
    : '<div class="vs">LINEUP</div><div class="phase" data-bind="gameLabel"></div>'
}</div>${teamBlock('red')}</div>`;

const stat = (side, label, path) => `<span class="pill ${side}"><i>${label}</i><b data-bind="${path}"></b></span>`;
const sbTeam = side => `<div class="sbteam ${side}">${logo(side)}<span class="stag" data-bind="${side}.tag"></span><b class="kills" data-bind="stats.${side}.kills"></b></div>`;
const sbStats = side => `<div class="sbst ${side}">${stat(side, 'TOWERS', `stats.${side}.towers`)}${stat(side, 'LORD', `stats.${side}.lords`)}${stat(side, 'TURTLE', `stats.${side}.turtles`)}${stat(side, 'GOLD', `gold.${side}`)}</div>`;

const SCENES_HTML = {
  draft: `<div class="shade"></div>${topbar('draft')}
    <div class="bans blue"><span class="lbl">BANS</span>${BB.map(s => card(s, 'ban')).join('')}</div>
    <div class="bans red"><span class="lbl">BANS</span>${RB.map(s => card(s, 'ban')).join('')}</div>
    <div class="picks blue">${BP.map(s => card(s, 'pick')).join('')}</div>
    <div class="picks red">${RP.map(s => card(s, 'pick')).join('')}</div>${bottombar()}`,
  lineup: `<div class="shade solid"></div>${topbar('lineup')}
    <div class="lrow blue"><div class="lteam">${logo('blue')}<b data-bind="blue.name"></b><small>BLUE SIDE</small></div><div class="lcards">${BP.map(s => card(s, 'pick lg')).join('')}</div></div>
    <div class="lrow red"><div class="lteam">${logo('red')}<b data-bind="red.name"></b><small>RED SIDE</small></div><div class="lcards">${RP.map(s => card(s, 'pick lg')).join('')}</div></div>${bottombar()}`,
  ingame: `<div class="sbwrap"><div class="sb">${sbTeam('blue')}<div class="sbmid"><div class="clock" data-bind="clockText"></div><small data-bind="gameSeries"></small></div>${sbTeam('red')}</div>
    <div class="sbstats">${sbStats('blue')}<div class="sbpips">${pips('blue')}${pips('red')}</div>${sbStats('red')}</div></div>`,
  starting: `<div class="fullbg"></div><div class="center"><div class="evt" data-bind="event.name"></div><div class="stg" data-bind="event.stage"></div>
    <div class="big">STARTING SOON</div><div class="cd" data-bind="countdownText"></div>
    <div class="matchup">${logo('blue')}<b data-bind="blue.name"></b><i>VS</i><b data-bind="red.name"></b>${logo('red')}</div></div>${bottombar()}`,
  break: `<div class="fullbg"></div><div class="center"><div class="evt" data-bind="event.name"></div><div class="big">BREAK</div>
    <div class="stg" data-bind="nextGameText"></div><div class="cd" data-bind="countdownText"></div>
    <div class="scoreboard"><div class="sbx blue">${logo('blue')}<b data-bind="blue.name"></b></div><div class="sc"><span data-bind="blue.score"></span><i>:</i><span data-bind="red.score"></span></div><div class="sbx red"><b data-bind="red.name"></b>${logo('red')}</div></div></div>${bottombar()}`,
  result: `<div class="fullbg"></div><div class="center"><div class="evt" data-bind="event.name"></div><div class="stg" data-bind="event.stage"></div>
    <div class="big gold" data-bind="winnerTitle"></div><div class="winlogo">${logo('win')}</div><div class="winname" data-bind="win.name"></div>
    <div class="scoreboard"><div class="sbx blue"><b data-bind="blue.name"></b></div><div class="sc"><span data-bind="blue.score"></span><i>:</i><span data-bind="red.score"></span></div><div class="sbx red"><b data-bind="red.name"></b></div></div></div>${bottombar()}`
};
stage.innerHTML = Object.entries(SCENES_HTML).map(([k, h]) => `<section class="scene" data-scene="${k}">${h}</section>`).join('');

/* ---------- Индексы элементов ---------- */
const binds = $$('[data-bind]').map(el => [el, el.dataset.bind.split('.')]);
const logos = $$('[data-logo]');
const pipEls = $$('[data-pips]');
const cards = $$('.card');
const timerEls = $$('[data-timer]');
const tbars = $$('[data-tbar]');
const brandImgs = $$('[data-brandlogo]');
const sceneEls = $$('.scene');
const teamEls = $$('.team[data-side]');
cards.forEach(el => el.addEventListener('animationend', e => { if (e.animationName === 'reveal') el.classList.remove('reveal'); }));

const get = (o, p) => p.reduce((a, k) => (a == null ? a : a[k]), o);
const mmss = n => { n = Math.max(0, Math.floor(Number(n) || 0)); const h = Math.floor(n / 3600); const m = Math.floor((n % 3600) / 60), s = n % 60; return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); };

function derive(v) {
  v.gameLabel = 'GAME ' + v.game;
  v.seriesLabel = 'BEST OF ' + String(v.series).replace(/\D/g, '');
  v.gameSeries = `${v.gameLabel} • ${v.series}`;
  v.clockText = mmss(v.clock.seconds);
  v.countdownText = mmss(v.countdown);
  v.nextGameText = `GAME ${v.game} STARTS IN`;
  v.gold = { blue: (v.stats.blue.gold || 0).toFixed(1) + 'K', red: (v.stats.red.gold || 0).toFixed(1) + 'K' };
  const b = v.blue.score, r = v.red.score;
  const leader = b === r ? null : (b > r ? v.blue : v.red);
  v.win = leader ? { name: leader.name, tag: leader.tag, logo: leader.logo, side: leader === v.blue ? 'blue' : 'red' } : { name: '—', tag: '', logo: '', side: 'win' };
  v.winnerTitle = leader && leader.score >= v.winsNeeded ? 'SERIES WINNER' : 'SERIES SCORE';
  return v;
}

/* ---------- Звук (синтез, без файлов) ---------- */
let ac = null;
function tone(freq, dur, type = 'sine', gain = 0.12, delay = 0, freq2 = null) {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (freq2) o.frequency.exponentialRampToValueAtTime(freq2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05);
  } catch { /* звук недоступен */ }
}
const SND = {
  pick() { tone(520, 0.1, 'triangle', 0.16); tone(780, 0.16, 'triangle', 0.14, 0.09); tone(1040, 0.22, 'sine', 0.08, 0.18); },
  ban() { tone(260, 0.3, 'sawtooth', 0.1, 0, 90); },
  tick() { tone(900, 0.06, 'square', 0.04); },
  end() { tone(300, 0.6, 'square', 0.08); tone(225, 0.6, 'square', 0.08, 0.18); }
};

/* ---------- Рендер ---------- */
let prev = null;
const fillPips = (el, side, v) => {
  const key = `${v.winsNeeded}:${v[side].score}`;
  if (el._k === key) return;
  el._k = key;
  el.innerHTML = Array.from({ length: v.winsNeeded }, (_, i) => `<span class="pip${i < v[side].score ? ' on' : ''}"></span>`).join('');
};
function updateCard(el, v) {
  const slot = Number(el.dataset.slot), h = v.slots[slot], isBan = el.classList.contains('ban');
  const key = h ? h.id : '';
  if (el._k !== key) {
    const first = el._k === undefined;
    el._k = key;
    const img = el.firstElementChild;
    if (h) { img.src = h.img; img.alt = h.name; img.hidden = false; } else { img.hidden = true; img.removeAttribute('src'); }
    el.classList.toggle('filled', Boolean(h));
    if (h && !first) { el.classList.remove('reveal'); void el.offsetWidth; el.classList.add('reveal'); }
  }
  const pl = isBan ? '' : (v.slotPlayer[slot] || '');
  const hn = h ? h.name : '';
  const plEl = el.querySelector('.pl'), hnEl = el.querySelector('.hn');
  if (plEl.textContent !== pl) plEl.textContent = pl;
  if (hnEl.textContent !== hn) hnEl.textContent = hn;
  el.querySelector('.plate').hidden = !(pl || hn);
  const active = Boolean(v.active && v.active.slot === slot);
  el.classList.toggle('active', active);
  const tag = el.querySelector('.tagx'), tt = active ? (v.active.type === 'ban' ? 'BANNING' : 'PICKING') : '';
  if (tag.textContent !== tt) tag.textContent = tt;
}

function render(v) {
  derive(v);
  const scene = lockScene || v.scene;
  sceneEls.forEach(s => s.classList.toggle('on', s.dataset.scene === scene));

  for (const [el, p] of binds) { const t = String(get(v, p) ?? ''); if (el.textContent !== t) el.textContent = t; }
  for (const el of logos) {
    const side = el.dataset.logo, o = side === 'win' ? v.win : v[side];
    const img = el.firstElementChild, src = o.logo || '';
    if (img.getAttribute('src') !== src) { if (src) img.src = src; else img.removeAttribute('src'); }
    img.hidden = !src;
    el.className = `logo ${side === 'win' ? v.win.side : side}`;
  }
  for (const el of pipEls) fillPips(el, el.dataset.pips, v);
  for (const img of brandImgs) { if (img.getAttribute('src') !== (v.brandLogo || '')) { if (v.brandLogo) img.src = v.brandLogo; else img.removeAttribute('src'); } img.hidden = !v.brandLogo; }
  for (const el of cards) updateCard(el, v);
  for (const el of teamEls) el.classList.toggle('turn', Boolean(v.active && v.active.side === el.dataset.side));

  const r = v.timer.remaining, txt = mmss(r);
  for (const el of timerEls) {
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('warn', r <= 10 && r > 5);
    el.classList.toggle('crit', r <= 5 && v.timer.running);
  }
  const pct = v.timer.total > 0 ? Math.max(0, Math.min(100, (r / v.timer.total) * 100)) : 0;
  for (const el of tbars) el.style.width = pct + '%';

  // Звук: только на сцене драфта и только если включено в панели
  if (prev && v.sound && !soundOff && scene === 'draft') {
    for (let i = 1; i <= 20; i++) {
      const was = prev.slots[i] && prev.slots[i].id, now = v.slots[i] && v.slots[i].id;
      if (now && now !== was) { const ban = [6, 7, 8, 14, 15, 16, 17, 18, 19, 20].includes(i); SND[ban ? 'ban' : 'pick'](); break; }
    }
    if (v.timer.running && r !== prev.timer.remaining && r > 0 && r <= 5) SND.tick();
    if (prev.timer.running && prev.timer.remaining > 0 && r === 0 && !v.timer.running) SND.end();
  }
  prev = v;
}

/* ---------- Масштаб под размер окна ---------- */
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  stage.style.transform = `scale(${s})`;
  stage.style.left = (innerWidth - W * s) / 2 + 'px';
  stage.style.top = (innerHeight - H * s) / 2 + 'px';
}
addEventListener('resize', fit); fit();

/* ---------- Подключение ---------- */
async function boot() {
  try { const r = await fetch('/api/state', { cache: 'no-store' }); if (r.ok) render(await r.json()); } catch { document.body.classList.add('offline'); }
  const es = new EventSource('/events?role=overlay');
  es.onmessage = e => { try { render(JSON.parse(e.data)); document.body.classList.remove('offline'); } catch { /* пропускаем битый пакет */ } };
  es.onerror = () => document.body.classList.add('offline');
  // Запасной канал: опрос раз в секунду. Нужен, когда SSE не работает (быстрые туннели Cloudflare, часть прокси).
  let busy = false;
  setInterval(async () => {
    if (busy) return; busy = true;
    try {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (r.ok) { render(await r.json()); document.body.classList.remove('offline'); }
    } catch { document.body.classList.add('offline'); }
    finally { busy = false; }
  }, 1000);
}
boot();
