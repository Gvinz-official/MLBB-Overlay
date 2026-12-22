'use strict';
/* EXOTIC Draft Pick PRO — оверлей. Один источник «Браузер» в OBS, сцены переключаются из панели.
   URL-параметры: ?scene=draft (зафиксировать сцену), ?bg=1 (тестовый фон), ?sound=off (выключить звук). Также /overlay/draft. */
const W = 1920, H = 1080;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
const BASE = (location.pathname.match(/^\/r\/[a-z0-9_-]+/) || [''])[0];       // /r/<комната> или пусто (основная)
const lockScene = (location.pathname.match(/\/overlay\/(\w+)/) || [])[1] || params.get('scene') || '';
const soundOff = params.get('sound') === 'off';
if (params.get('bg')) document.body.classList.add('bg');
const stage = $('#stage');
const decorOff = params.get('decor') === 'off';   // ?decor=off — убрать гирлянду и снег
const snowOff = decorOff || params.get('snow') === 'off';
const urlTheme = params.get('theme') || '';                // ?theme=esports — принудительно (перекрывает выбор в панели)
function applyTheme(t) {
  t = urlTheme || t || 'xmas';
  if (document.body.dataset.theme !== t) document.body.dataset.theme = t;
  document.body.classList.toggle('xmas', t === 'xmas' && !decorOff);
}
applyTheme('');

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
const goldPill = side => `<span class="pill ${side} gold"><i>GOLD</i><b data-bind="gold.${side}"></b><em class="lead" data-bind="lead.${side}"></em></span>`;
const sbStats = side => `<div class="sbst ${side}">${stat(side, 'TOWERS', `stats.${side}.towers`)}${stat(side, 'LORD', `stats.${side}.lords`)}${goldPill(side)}</div>`;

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
    <div class="sbstats">${sbStats('blue')}<div class="sbpips">${pips('blue')}${pips('red')}</div>${sbStats('red')}</div>
    <div class="gbar" data-gbar><u class="gb"></u><u class="gr"></u></div></div>`,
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

/* ---------- Новогодний декор: лес, гирлянда, снег ---------- */
function forestSvg() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const layer = (base, minH, maxH, step, fill, snow) => {
    let d = '', x = -40;
    while (x < W + 60) {
      const h = minH + rnd() * (maxH - minH), w = h * 0.46;
      d += `<polygon points="${x - w},${base} ${x},${base - h} ${x + w},${base}" fill="${fill}"/>`;
      d += `<polygon points="${x - w * .72},${base - h * .36} ${x},${base - h * 1.02} ${x + w * .72},${base - h * .36}" fill="${fill}"/>`;
      if (snow) d += `<polygon points="${x - w * .26},${base - h * .84} ${x},${base - h * 1.02} ${x + w * .26},${base - h * .84}" fill="rgba(235,245,255,.55)"/>`;
      x += step * (0.7 + rnd() * 0.7);
    }
    return d;
  };
  return `<svg class="forest" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="fg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c3b33"/><stop offset="1" stop-color="#061a1c"/></linearGradient></defs>
    <rect x="0" y="${H - 70}" width="${W}" height="70" fill="#dfeefa" opacity=".9"/>
    ${layer(H - 52, 150, 300, 96, '#0a2e2c', false)}
    ${layer(H - 36, 110, 220, 74, 'url(#fg)', true)}
    <rect x="0" y="${H - 44}" width="${W}" height="44" fill="#eaf4fc"/>
  </svg>`;
}
$$('.fullbg').forEach(el => el.insertAdjacentHTML('beforeend', forestSvg() + '<i class="moon"></i>'));

function garlandSvg() {
  const cols = ['#ff4a63', '#ffd36b', '#58e0a0', '#4cc3ff'];
  const SW = 240, SAG = 50;
  let wire = '', bulbs = '', n = 0;
  for (let x0 = -40; x0 < W + SW; x0 += SW) {
    wire += `<path d="M${x0},2 Q${x0 + SW / 2},${SAG} ${x0 + SW},2" fill="none" stroke="#10241f" stroke-width="3"/>`;
    for (let i = 1; i <= 6; i++) {
      const t = i / 7, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      const x = a * x0 + b * (x0 + SW / 2) + c * (x0 + SW), y = a * 2 + b * SAG + c * 2;
      const col = cols[n % 4], g = n % 3; n++;
      bulbs += `<g class="bulb g${g}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><rect x="-3" y="0" width="6" height="6" fill="#10241f"/><circle cx="0" cy="13" r="15" fill="${col}" opacity=".22"/><ellipse cx="0" cy="13" rx="5.5" ry="8" fill="${col}"/><ellipse cx="-1.8" cy="10" rx="1.5" ry="2.6" fill="#fff" opacity=".55"/></g>`;
    }
  }
  return `<svg class="garland" viewBox="0 0 ${W} 80" aria-hidden="true">${wire}${bulbs}</svg>`;
}
if (!decorOff) {
  stage.insertAdjacentHTML('beforeend', garlandSvg() + (snowOff ? '' : '<canvas id="snow" width="1920" height="1080"></canvas>'));
}

function startSnow() {
  const cv = $('#snow'); if (!cv) return;
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const flakes = Array.from({ length: 150 }, () => { const z = Math.random(); return { x: Math.random() * W, y: Math.random() * H, z, r: 1.2 + z * 3.4, vy: 22 + z * 70, ph: Math.random() * 6.28, sw: 12 + Math.random() * 26 }; });
  let last = performance.now();
  const frame = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ctx.clearRect(0, 0, W, H);
    if (!document.body.classList.contains('xmas')) { requestAnimationFrame(frame); return; }   // снег только в новогоднем стиле
    for (const f of flakes) {
      if (!reduce) { f.y += f.vy * dt; f.ph += dt * (0.6 + f.z); f.x += Math.sin(f.ph) * f.sw * dt + 8 * dt; }
      if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
      if (f.x > W + 6) f.x = -6;
      ctx.globalAlpha = 0.35 + f.z * 0.6; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
startSnow();

/* ---------- Индексы элементов ---------- */
const binds = $$('[data-bind]').map(el => [el, el.dataset.bind.split('.')]);
const logos = $$('[data-logo]');
const pipEls = $$('[data-pips]');
const cards = $$('.card');
const timerEls = $$('[data-timer]');
const gbarEls = $$('[data-gbar]');
const tbars = $$('[data-tbar]');
const brandImgs = $$('[data-brandlogo]');
const sceneEls = $$('.scene');
const teamEls = $$('.team[data-side]');
cards.forEach(el => el.addEventListener('animationend', e => { if (e.animationName === 'reveal' || e.animationName === 'pickSlam') el.classList.remove('reveal'); }));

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
  const gb = Number(v.stats.blue.gold) || 0, gr = Number(v.stats.red.gold) || 0, gd = Math.round((gb - gr) * 10) / 10;
  v.lead = { blue: gd >= 0.1 ? '+' + gd.toFixed(1) + 'K' : '', red: gd <= -0.1 ? '+' + (-gd).toFixed(1) + 'K' : '' };
  v.goldShare = gb + gr > 0 ? Math.min(0.8, Math.max(0.2, gb / (gb + gr))) : 0.5;   // доля синих на шкале; не уже 20%, чтобы шкала не пропадала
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
/* Предзагрузка: все картинки героев грузятся и декодируются заранее, поэтому на экране они появляются сразу и целиком */
const imgCache = new Map();
function preload(src) {
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.decoding = 'async'; im.src = src; imgCache.set(src, im); }
  return im;
}
async function preloadHeroes() {
  try {
    const hs = await (await fetch(BASE + '/api/heroes', { cache: 'force-cache' })).json();
    const srcs = [];
    for (const h of hs) { if (h.ban) srcs.push(h.ban); srcs.push(h.img); }
    let i = 0;
    const worker = async () => { while (i < srcs.length) { try { await preload(srcs[i++]).decode(); } catch { /* пропускаем битую */ } } };
    await Promise.all(Array.from({ length: 6 }, worker));
  } catch { /* сервер пока недоступен: картинки подгрузятся по требованию */ }
}

function updateCard(el, v) {
  const slot = Number(el.dataset.slot), h = v.slots[slot], isBan = el.classList.contains('ban');
  const key = h ? h.id : '';
  if (el._k !== key) {
    const first = el._k === undefined;
    el._k = key;
    const img = el.firstElementChild;
    const src = h ? (isBan && h.ban ? h.ban : h.img) : '';
    const apply = () => {
      if (el._k !== key) return;                      // за это время слот уже сменился
      if (h) { img.src = src; img.alt = h.name; img.hidden = false; } else { img.hidden = true; img.removeAttribute('src'); }
      el.classList.toggle('filled', Boolean(h));
      if (h && !first) { el.classList.remove('reveal'); void el.offsetWidth; el.classList.add('reveal'); }
    };
    if (!h) apply();
    else { const im = preload(src); if (im.complete && im.naturalWidth) apply(); else im.decode().then(apply, apply); }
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
  applyTheme(v.theme);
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
  for (const el of gbarEls) el.style.setProperty('--share', (v.goldShare * 100).toFixed(1) + '%');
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
  try { const r = await fetch(BASE + '/api/state', { cache: 'no-store' }); if (r.ok) render(await r.json()); } catch { document.body.classList.add('offline'); }
  const es = new EventSource(BASE + '/events?role=overlay');
  es.onmessage = e => { try { render(JSON.parse(e.data)); document.body.classList.remove('offline'); } catch { /* пропускаем битый пакет */ } };
  es.onerror = () => document.body.classList.add('offline');
  // Запасной канал: опрос раз в секунду. Нужен, когда SSE не работает (быстрые туннели Cloudflare, часть прокси).
  let busy = false;
  setInterval(async () => {
    if (busy) return; busy = true;
    try {
      const r = await fetch(BASE + '/api/state', { cache: 'no-store' });
      if (r.ok) { render(await r.json()); document.body.classList.remove('offline'); }
    } catch { document.body.classList.add('offline'); }
    finally { busy = false; }
  }, 1000);
}
preloadHeroes();
boot();
