'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const BASE = (location.pathname.match(/^\/r\/[a-z0-9_-]+/) || [''])[0];       // /r/<комната> или пусто (основная)
const TOKEN_KEY = 'exoticToken' + BASE;                                       // у каждой комнаты свой токен
const urlToken = new URLSearchParams(location.search).get('token');
if (urlToken) sessionStorage.setItem(TOKEN_KEY, urlToken);
const token = sessionStorage.getItem(TOKEN_KEY) || '';

let state = null, heroes = [], manualSlot = null, toastTimer = null, logosCache = { logos: [], brand: [] };
const BLUE_PICKS = [1, 2, 3, 4, 5], RED_PICKS = [9, 10, 11, 12, 13], BLUE_BANS = [6, 7, 8, 17, 18], RED_BANS = [14, 15, 16, 19, 20];
const isBan = s => BLUE_BANS.includes(s) || RED_BANS.includes(s);
const sideOfSlot = s => (BLUE_PICKS.includes(s) || BLUE_BANS.includes(s)) ? 'blue' : 'red';
const SCENES = [['none', 'Скрыть'], ['starting', 'Скоро начало'], ['draft', 'Драфт'], ['lineup', 'Составы'], ['ingame', 'В игре'], ['break', 'Перерыв'], ['result', 'Итог']];
const STATS = [['kills', 'Киллы'], ['towers', 'Башни'], ['lords', 'Лорды'], ['turtles', 'Черепахи'], ['gold', 'Золото, K']];

/* ---------- API ---------- */
async function post(path, body) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Token': token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Ошибка ${r.status}`);
  if (j.state) render(j.state);
  return j;
}
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400); }
async function run(fn, ok) { try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.message); } }
const act = (a, ok) => run(() => post('/api/action', a), ok);
const patch = (p, ok) => run(() => post('/api/state', p), ok);
const slotLabel = s => `${sideOfSlot(s) === 'blue' ? 'Синий' : 'Красный'} ${isBan(s) ? 'бан' : 'пик'} ${isBan(s) ? (sideOfSlot(s) === 'blue' ? BLUE_BANS : RED_BANS).indexOf(s) + 1 : (s <= 5 ? s : s - 8)}`;
const fmt = n => { n = Math.max(0, Math.floor(Number(n) || 0)); return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };
const nested = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const toPatch = (path, value) => path.split('.').reduceRight((acc, k) => ({ [k]: acc }), value);

/* ---------- Статическая разметка ---------- */
$('#scenes').innerHTML = SCENES.map(([id, label], i) => `<button data-scene="${id}"><kbd>${i + 1}</kbd>${label}</button>`).join('');
$('#scenes').addEventListener('click', e => { const b = e.target.closest('[data-scene]'); if (b) act({ type: 'scene', name: b.dataset.scene }); });

const slotMarkup = id => `<button type="button" class="slot ${isBan(id) ? 'ban ' : ''}empty" data-slot="${id}" title="${slotLabel(id)}"><span class="slotnum">${id}</span><span class="order"></span><img alt=""><span class="slotlabel">${isBan(id) ? 'БАН' : 'ПИК'}</span></button>`;
$('#blueSlots').innerHTML = [...BLUE_PICKS, ...BLUE_BANS].map(slotMarkup).join('');
$('#redSlots').innerHTML = [...RED_PICKS, ...RED_BANS].map(slotMarkup).join('');
$$('[data-slot]').forEach(b => b.addEventListener('click', () => { const id = Number(b.dataset.slot); manualSlot = manualSlot === id ? null : id; render(state); }));

const teamCard = id => `<div class="team" data-teamcard="${id}">
  <div class="thead"><b>КОМАНДА ${id}</b><span class="sidechip"></span></div>
  <div class="fields f2"><label>Название<input data-team="${id}" data-field="name" maxlength="28"></label><label>Тег (до 5)<input data-team="${id}" data-field="tag" maxlength="5"></label></div>
  <label>Логотип<span class="row"><select data-team="${id}" data-field="logo"></select><label class="btn upl">Загрузить<input type="file" data-upload="${id}" accept=".png,.jpg,.jpeg,.webp,.svg" hidden></label></span></label>
  <div class="players">${[0, 1, 2, 3, 4].map(i => `<input data-team="${id}" data-player="${i}" maxlength="24" placeholder="Игрок ${i + 1}">`).join('')}</div>
  <div class="scorebox"><span>СЧЁТ СЕРИИ</span><div class="score"><button class="btn" data-score="${id}" data-d="-1">−</button><b data-scorev="${id}">0</b><button class="btn" data-score="${id}" data-d="1">+</button></div></div>
</div>`;
$('#teams').innerHTML = teamCard('A') + teamCard('B');

$('#stats').innerHTML = ['blue', 'red'].map(side => `<div class="statcol ${side}"><h4>${side === 'blue' ? 'СИНЯЯ' : 'КРАСНАЯ'} · <span data-teamname="${side}"></span></h4>${STATS.map(([k, l]) =>
  `<div class="statrow"><span>${l}</span><button class="btn" data-stat="${side}:${k}" data-d="${k === 'gold' ? -1 : -1}">−</button><input type="number" step="${k === 'gold' ? '0.1' : '1'}" min="0" data-statv="${side}:${k}"><button class="btn" data-stat="${side}:${k}" data-d="1">+</button></div>`).join('')}</div>`).join('');

$('#links').innerHTML = ['', 'draft', 'lineup', 'ingame', 'starting', 'break', 'result'].map(s => {
  const u = location.origin + BASE + '/overlay' + (s ? '/' + s : '');
  return `<div class="linkrow"><code>${u}</code><button class="btn" data-copy="${u}">Копировать</button></div>`;
}).join('');
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); toast('Адрес скопирован'); } catch { toast(b.dataset.copy); }
});

/* ---------- Герои ---------- */
function buildHeroes() {
  $('#heroGrid').innerHTML = heroes.map(h => `<button type="button" class="hero" data-id="${h.id}" data-search="${(h.name + ' ' + (h.alias || '')).replace(/"/g, '')}" title="${h.name}"><img src="${h.img}" loading="lazy" alt=""><span>${h.name}</span></button>`).join('');
}
$('#heroGrid').addEventListener('click', e => {
  const b = e.target.closest('.hero'); if (!b || !state) return;
  if (b.classList.contains('used')) return toast('Этот герой уже выбран или забанен');
  if (b.classList.contains('locked')) return toast('Герой заблокирован правилом Fearless');
  const slot = manualSlot ?? (state.active && state.active.slot);
  if (!slot) return toast('Выберите слот на доске');
  const a = { type: 'pick', hero: b.dataset.id, slot };
  manualSlot = null;
  act(a);
});
const normSearch = s => String(s || '').toLowerCase().replace(/ё/g, 'е');
function filterHeroes() {
  const q = normSearch($('#heroSearch').value.trim());
  $$('#heroGrid .hero').forEach(b => { b.hidden = q && !normSearch(b.dataset.search).includes(q); });
}
$('#heroSearch').addEventListener('input', filterHeroes);
$('#heroSearch').addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.target.value = ''; filterHeroes(); e.target.blur(); }
  if (e.key === 'Enter') { const first = $$('#heroGrid .hero').find(b => !b.hidden && !b.classList.contains('used') && !b.classList.contains('locked')); if (first) first.click(); e.target.value = ''; filterHeroes(); }
});

/* ---------- Рендер ---------- */
function setVal(el, value) {
  if (document.activeElement === el) return;
  if (el.type === 'checkbox') el.checked = Boolean(value);
  else { const s = value == null ? '' : String(value); if (el.value !== s) el.value = s; }
}
function fillLogoSelect(sel, list, current) {
  const key = list.map(l => l.path).join('|') + '#' + current;
  if (sel._k === key) return; sel._k = key;
  sel.innerHTML = `<option value="">— без логотипа —</option>` + list.map(l => `<option value="${l.path}">${l.name}</option>`).join('');
  sel.value = current || '';
}

function render(v) {
  if (v.room && v.room.slug !== 'main') { const rc = $('#roomChip'); rc.hidden = false; $('span', rc).textContent = 'Комната: ' + v.room.name; rc.classList.add('ok'); document.title = v.room.name + ' · EXOTIC'; }
  if (!v) return;
  state = v;
  $$('[data-path]').forEach(el => setVal(el, nested(v, el.dataset.path)));
  fillLogoSelect($('#brandLogo'), logosCache.brand, v.brandLogo);

  $$('#scenes [data-scene]').forEach(b => b.classList.toggle('on', b.dataset.scene === v.scene));

  // Команды
  const byId = { [v.blue.id]: ['blue', v.blue], [v.red.id]: ['red', v.red] };
  for (const id of ['A', 'B']) {
    const [side, t] = byId[id], card = $(`[data-teamcard="${id}"]`);
    card.classList.toggle('blue', side === 'blue'); card.classList.toggle('red', side === 'red');
    $('.sidechip', card).textContent = side === 'blue' ? 'СИНЯЯ СТОРОНА' : 'КРАСНАЯ СТОРОНА';
    $$('[data-field]', card).forEach(el => { if (el.tagName === 'SELECT') fillLogoSelect(el, logosCache.logos, t.logo); else setVal(el, t[el.dataset.field]); });
    $$('[data-player]', card).forEach(el => setVal(el, t.players[Number(el.dataset.player)]));
    $(`[data-scorev="${id}"]`).textContent = t.score;
  }
  $$('[data-teamname]').forEach(el => { el.textContent = v[el.dataset.teamname].name; });

  // Слоты
  const target = manualSlot ?? (v.active && v.active.slot) ?? null;
  $$('[data-slot]').forEach(el => {
    const id = Number(el.dataset.slot), hero = v.slots[id];
    el.classList.toggle('active', id === target);
    el.classList.toggle('turn', Boolean(v.active && v.active.slot === id));
    el.classList.toggle('empty', !hero);
    const img = el.querySelector('img'), label = el.querySelector('.slotlabel');
    if (hero) { if (img.getAttribute('src') !== hero.img) img.src = hero.img; img.alt = hero.name; label.textContent = hero.name; }
    else { img.removeAttribute('src'); label.textContent = isBan(id) ? 'БАН' : 'ПИК'; }
    const ord = v.seq.indexOf(id) + 1;
    el.querySelector('.order').textContent = v.mode === 'auto' && ord ? ord : '';
  });
  $('#stepHint').textContent = v.mode === 'auto' ? (v.active ? `ШАГ ${v.step + 1} / 20 · ${v.phase}` : 'ДРАФТ ЗАВЕРШЁН') : 'РУЧНОЙ РЕЖИМ';

  // Цель выбора
  let tt;
  if (manualSlot) tt = `Ручной слот: ${slotLabel(manualSlot)}${v.slots[manualSlot] ? ' · ' + v.slots[manualSlot].name : ''}`;
  else if (v.active) tt = `Сейчас по порядку: ${slotLabel(v.active.slot)} — ${v.active.side === 'blue' ? v.blue.name : v.red.name}`;
  else tt = v.mode === 'auto' ? 'Драфт завершён. Кликните слот, чтобы заменить героя' : 'Ручной режим: выберите слот на доске';
  $('#target').textContent = tt;
  $('#clearSlot').disabled = !(target && v.slots[target]);
  $('#autoSlot').disabled = !manualSlot;

  const pp = $('#playerPick');
  if (target && !isBan(target)) {
    pp.hidden = false;
    const side = sideOfSlot(target), team = v[side], sel = $('#playerSel');
    const key = team.players.join('|') + '#' + target;
    if (sel._k !== key) { sel._k = key; sel.innerHTML = team.players.map((p, i) => `<option value="${i}">${p || 'Игрок ' + (i + 1)}</option>`).join(''); }
    if (document.activeElement !== sel) sel.value = String(v.slotPlayerIdx[target]);
  } else pp.hidden = true;

  // Доступность героев
  const used = new Set(Object.values(v.slots).filter(Boolean).map(h => h.id));
  const locked = target && !isBan(target) ? new Set(v.locked[sideOfSlot(target)]) : new Set();
  const mine = target && v.slots[target] ? v.slots[target].id : null;
  $$('#heroGrid .hero').forEach(b => {
    b.classList.toggle('used', used.has(b.dataset.id) && b.dataset.id !== mine);
    b.classList.toggle('locked', locked.has(b.dataset.id));
  });

  // Таймер
  $('#timer').textContent = fmt(v.timer.remaining);
  $('#timer').classList.toggle('crit', v.timer.running && v.timer.remaining <= 5);
  $('#tToggle').textContent = v.timer.running ? 'Ⅱ Пауза' : '▶ Старт';
  $('#tbarc').style.width = (v.timer.total ? Math.min(100, v.timer.remaining / v.timer.total * 100) : 0) + '%';
  $('#undo').disabled = !v.undoCount;

  // Статистика, секундомер, отсчёт
  $$('[data-statv]').forEach(el => { const [side, k] = el.dataset.statv.split(':'); setVal(el, v.stats[side][k]); });
  $('#clockText').textContent = fmt(v.clock.seconds);
  $('#cdText').textContent = fmt(v.countdown);
}

/* ---------- События ---------- */
$$('[data-path]').forEach(el => el.addEventListener('change', () => {
  const val = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  patch(toPatch(el.dataset.path, val), 'Сохранено');
}));
$('#teams').addEventListener('change', e => {
  const el = e.target, id = el.dataset.team; if (!id) return;
  if (el.dataset.field) patch({ teams: { [id]: { [el.dataset.field]: el.value } } }, 'Сохранено');
  else if (el.dataset.player !== undefined) patch({ teams: { [id]: { players: $$(`[data-team="${id}"][data-player]`).map(i => i.value) } } }, 'Сохранено');
});
$('#teams').addEventListener('click', e => {
  const b = e.target.closest('[data-score]'); if (!b) return;
  const side = state.blue.id === b.dataset.score ? 'blue' : 'red';
  act({ type: 'score', side, delta: Number(b.dataset.d) });
});
$('#stats').addEventListener('click', e => {
  const b = e.target.closest('[data-stat]'); if (!b) return;
  const [side, key] = b.dataset.stat.split(':');
  act({ type: 'stat', side, key, delta: Number(b.dataset.d) * (key === 'gold' ? 0.5 : 1) });
});
$('#stats').addEventListener('change', e => {
  const el = e.target; if (!el.dataset.statv) return;
  const [side, key] = el.dataset.statv.split(':');
  act({ type: 'stat', side, key, value: Number(el.value) });
});

async function upload(file, kind, name) {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const r = await fetch(BASE + `/api/upload?kind=${kind}&name=${encodeURIComponent(name)}&ext=${ext}`, { method: 'POST', headers: { 'X-Token': token, 'Content-Type': 'application/octet-stream' }, body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Ошибка ${r.status}`);
  await loadLogos();
  return j.path;
}
async function loadLogos() { try { logosCache = await (await fetch(BASE + '/api/logos', { cache: 'no-store' })).json(); } catch { /* оставляем прежние */ } if (state) { $$('select').forEach(s => { s._k = null; }); render(state); } }
$('#teams').addEventListener('change', e => {
  const f = e.target.dataset.upload; if (!f || !e.target.files[0]) return;
  const team = state.blue.id === f ? state.blue : state.red;
  run(async () => { const p = await upload(e.target.files[0], 'logo', team.name || 'team-' + f); await post('/api/state', { teams: { [f]: { logo: p } } }); }, 'Логотип загружен');
  e.target.value = '';
});
$('#brandLogo').addEventListener('change', e => patch({ brandLogo: e.target.value }, 'Сохранено'));
$('#brandUpload').addEventListener('change', e => {
  if (!e.target.files[0]) return;
  run(async () => { const p = await upload(e.target.files[0], 'brand', 'brand'); await post('/api/state', { brandLogo: p }); }, 'Логотип загружен');
  e.target.value = '';
});

$('#swapSides').addEventListener('click', () => act({ type: 'swapSides' }, 'Стороны поменялись'));
$('#undo').addEventListener('click', () => act({ type: 'undo' }, 'Отменено'));
$('#clearDraft').addEventListener('click', () => { if (confirm('Очистить все пики и баны?')) act({ type: 'clearDraft' }, 'Драфт очищен'); });
$('#nextGame').addEventListener('click', () => { if (confirm(`Завершить игру ${state.game} и перейти к игре ${state.game + 1}?`)) { manualSlot = null; act({ type: 'nextGame' }, 'Новая игра'); } });
$('#resetMatch').addEventListener('click', () => { if (confirm('Сбросить матч: счёт, игры, драфт, блокировки Fearless и статистику?')) { manualSlot = null; act({ type: 'resetMatch' }, 'Матч сброшен'); } });
$('#clearSlot').addEventListener('click', () => { const s = manualSlot ?? (state.active && state.active.slot); if (s) act({ type: 'clear', slot: s }, 'Слот очищен'); });
$('#autoSlot').addEventListener('click', () => { manualSlot = null; render(state); });
$('#playerSel').addEventListener('change', e => { const s = manualSlot ?? (state.active && state.active.slot); if (s) act({ type: 'slotPlayer', slot: s, player: Number(e.target.value) }); });
$('#tToggle').addEventListener('click', () => act({ type: 'timer', op: 'toggle' }));
$('#tReset').addEventListener('click', () => act({ type: 'timer', op: 'reset' }));
$('#tPlus').addEventListener('click', () => act({ type: 'timer', op: 'set', value: state.timer.remaining + 10 }));
$('#clockToggle').addEventListener('click', () => act({ type: 'clock', op: 'toggle' }));
$('#clockReset').addEventListener('click', () => act({ type: 'clock', op: 'reset' }));
$('#cdStart').addEventListener('click', () => act({ type: 'countdown', minutes: Number($('#cdMin').value) || 5 }, 'Отсчёт запущен'));
$('#cdClear').addEventListener('click', () => act({ type: 'countdown', minutes: 0 }));

/* Горячие клавиши статистики: Q W E R — синие, U I O P — красные (Shift = −1) */
const STAT_KEYS = {
  KeyQ: ['blue', 'kills'], KeyW: ['blue', 'towers'], KeyE: ['blue', 'lords'], KeyR: ['blue', 'turtles'],
  KeyU: ['red', 'kills'], KeyI: ['red', 'towers'], KeyO: ['red', 'lords'], KeyP: ['red', 'turtles'],
};
document.addEventListener('keydown', e => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !typing) { e.preventDefault(); act({ type: 'undo' }, 'Отменено'); return; }
  if (typing) return;
  if (e.key === '/') { e.preventDefault(); $('#heroSearch').focus(); }
  else if (e.code === 'Space') { e.preventDefault(); act({ type: 'timer', op: 'toggle' }); }
  else if (/^[1-7]$/.test(e.key)) act({ type: 'scene', name: SCENES[Number(e.key) - 1][0] });
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && STAT_KEYS[e.code]) {
    // Горячие клавиши статистики (работают в любой раскладке). Shift = минус 1
    e.preventDefault();
    const [side, key] = STAT_KEYS[e.code], d = e.shiftKey ? -1 : 1;
    act({ type: 'stat', side, key, delta: d }, (side === 'blue' ? 'Синие' : 'Красные') + ' · ' + STATS.find(x => x[0] === key)[1] + ' ' + (d > 0 ? '+1' : '−1'));
  }
});

/* ---------- Игра из регистрации (бот на Render) ---------- */
let botTeams = [];
function botStatus(t) { $('#botStatus').textContent = t; }
function fillBotSelects() {
  const opts = '<option value="">— выберите команду —</option>' + botTeams.map(t => `<option value="${t.id}">${t.name.replace(/[<>&"]/g, '')} (${t.players.length}/5)</option>`).join('');
  for (const id of ['#botBlue', '#botRed']) { const el = $(id), keep = el.value; el.innerHTML = opts; if (keep) el.value = keep; }
}
async function loadBotTeams(force) {
  botStatus('Загружаю команды… если бот на Render спал, это может занять до минуты.');
  try {
    const r = await fetch(BASE + '/api/bot/teams' + (force ? '?refresh=1' : ''), { headers: { 'X-Token': token }, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Ошибка ${r.status}`);
    botTeams = j.teams || []; fillBotSelects();
    const when = j.at ? new Date(j.at).toLocaleTimeString('ru-RU') : '';
    if (j.source === 'live') botStatus(`Команд: ${botTeams.length}. Данные с бота, ${when}.`);
    else if (j.source === 'cache') botStatus(`Команд: ${botTeams.length}. Бот недоступен (${j.warning}), показана сохранённая копия от ${when}.`);
    else botStatus(`Список пуст: ${j.warning || 'нет данных'}. Проверьте BOT_URL и BOT_OVERLAY_KEY на сервере оверлея.`);
  } catch (e) { botStatus('Не удалось загрузить команды: ' + e.message); }
}
// Пары из сетки бота: выбор пары сам подставляет синюю и красную команды
let botPairs = [];
const escOpt = s => String(s).replace(/[<>&"]/g, '');
function fillPairSelect() {
  const el = $('#botPair'), keep = el.value;
  el.innerHTML = '<option value="">— выберите пару из сетки —</option>' + botPairs.map(p => `<option value="${escOpt(p.id)}">${escOpt(p.label)}</option>`).join('');
  if (keep) el.value = keep;
}
function teamIdFor(team) {
  let t = botTeams.find(x => x.name === team.name);
  if (!t) { t = { ...team, id: 'pair-' + team.name }; botTeams.push(t); fillBotSelects(); }
  return t.id;
}
async function loadBotPairs(force) {
  try {
    const r = await fetch(BASE + '/api/bot/matches' + (force ? '?refresh=1' : ''), { headers: { 'X-Token': token }, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    botPairs = j.matches || []; fillPairSelect();
    $('#pairStatus').textContent = j.state && j.state !== 'locked' ? 'Сетка в боте ещё не закреплена — пар нет.'
      : botPairs.length ? `Готовых пар: ${botPairs.length}${j.source === 'cache' ? ' (сохранённая копия: ' + j.warning + ')' : ''}.`
      : (j.warning ? 'Пары не загрузились: ' + j.warning : 'Готовых пар нет: все матчи сыграны или ждут соперника.');
  } catch (e) { $('#pairStatus').textContent = 'Не удалось загрузить пары: ' + e.message; }
}
$('#botPair').addEventListener('change', () => {
  const p = botPairs.find(x => x.id === $('#botPair').value);
  if (!p) return;
  $('#botBlue').value = teamIdFor(p.blue);
  $('#botRed').value = teamIdFor(p.red);
});
$('#botReload').addEventListener('click', () => { loadBotTeams(true); loadBotPairs(true); });
$('#botApply').addEventListener('click', () => {
  const b = botTeams.find(t => t.id === $('#botBlue').value), r = botTeams.find(t => t.id === $('#botRed').value);
  if (!b || !r) return toast('Выберите обе команды');
  if (b.id === r.id) return toast('Нужны две разные команды');
  const short = [b, r].filter(t => t.players.length < 5).map(t => t.name);
  if (!confirm(`Начать игру ${b.name} vs ${r.name}?\nДрафт, счёт и блокировки Fearless будут сброшены.` + (short.length ? `\n\nВнимание, меньше 5 игроков: ${short.join(', ')}` : ''))) return;
  run(async () => {
    await post('/api/action', { type: 'resetMatch' });
    const bi = state.blue.id, ri = state.red.id;
    const pack = t => ({ name: t.name, tag: t.tag, logo: '', players: t.players });
    await post('/api/state', { teams: { [bi]: pack(b), [ri]: pack(r) } });
  }, 'Команды и ники подставлены');
});
function winGame(side) {
  run(async () => {
    await post('/api/action', { type: 'score', side, delta: 1 });
    const t = state[side], done = t.score >= state.winsNeeded;
    await post('/api/action', { type: 'scene', name: done ? 'result' : 'break' });
    toast(done ? `Серия: победа ${t.name}` : `Игра: победа ${t.name}`);
  });
}
$('#winBlue').addEventListener('click', () => { if (confirm(`Засчитать победу: ${state.blue.name}?`)) winGame('blue'); });
$('#winRed').addEventListener('click', () => { if (confirm(`Засчитать победу: ${state.red.name}?`)) winGame('red'); });

/* ---------- Подключение ---------- */
function chip(id, ok, text) { const el = $(id); el.classList.toggle('ok', ok); el.classList.toggle('bad', !ok); el.querySelector('span').textContent = text; }
async function pollHealth() {
  try { const h = await (await fetch(BASE + '/health', { cache: 'no-store' })).json(); chip('#stObs', h.overlays > 0, h.overlays > 0 ? `OBS подключён (${h.overlays})` : 'OBS: оверлей не открыт'); }
  catch { chip('#stObs', false, 'OBS: нет связи'); }
}
async function init() {
  try {
    const [s, h] = await Promise.all([fetch(BASE + '/api/state', { cache: 'no-store' }).then(r => r.json()), fetch(BASE + '/api/heroes').then(r => r.json())]);
    heroes = h; buildHeroes(); await loadLogos(); render(s);
    const es = new EventSource(BASE + '/events?role=control');
    es.onopen = () => chip('#stServer', true, 'Сервер: ок');
    es.onmessage = e => { try { render(JSON.parse(e.data)); } catch { /* пропуск */ } };
    es.onerror = () => chip('#stServer', false, 'Переподключение…');
    chip('#stServer', true, 'Сервер: ок');
    // Запасной канал: опрос раз в секунду (для туннелей, где SSE не работает)
    let busy = false, lastKey = '';
    setInterval(async () => {
      if (busy) return; busy = true;
      try {
        const r = await fetch(BASE + '/api/state', { cache: 'no-store' });
        if (r.ok) {
          const v = await r.json(), key = JSON.stringify({ ...v, now: 0 });
          if (key !== lastKey) { lastKey = key; render(v); }
        }
      } catch { /* повторим в следующий тик */ }
      finally { busy = false; }
    }, 1000);
  } catch (e) {
    chip('#stServer', false, 'Нет соединения');
    $('#heroGrid').innerHTML = `<div class="loading">Не удалось подключиться к серверу.<br>Запусти start-windows.bat и обнови страницу.<br><small>${e.message}</small></div>`;
  }
  pollHealth(); setInterval(pollHealth, 3000); loadBotTeams(false).then(() => loadBotPairs(false));
}
init();
