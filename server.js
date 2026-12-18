'use strict';
/* EXOTIC MLBB Draft Pick — PRO. Только встроенные модули Node.js 18+. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const TOKEN = process.env.ADMIN_TOKEN || '';
let STATE_FILE = path.join(ROOT, 'state.json');            // файл текущей комнаты (подменяется в enterRoom)
const MAIN_STATE_FILE = STATE_FILE;
const ROOMS_FILE = path.join(ROOT, 'rooms.json');
const ROOMS_DIR = path.join(ROOT, 'rooms');
const VERSION = 3;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf'
};

/* ---------- Драфт: слоты и порядок ---------- */
const THEMES = ['xmas', 'esports', 'clean', 'gold', 'crimson'];
const SCENES = ['none', 'starting', 'draft', 'lineup', 'ingame', 'break', 'result'];
const BLUE_PICKS = [1, 2, 3, 4, 5], RED_PICKS = [9, 10, 11, 12, 13];
const BLUE_BANS = [6, 7, 8, 17, 18], RED_BANS = [14, 15, 16, 19, 20];
const SLOT_INFO = {};
for (const s of BLUE_PICKS) SLOT_INFO[s] = { side: 'blue', type: 'pick', n: s };
for (const s of RED_PICKS) SLOT_INFO[s] = { side: 'red', type: 'pick', n: s - 8 };
BLUE_BANS.forEach((s, i) => SLOT_INFO[s] = { side: 'blue', type: 'ban', n: i + 1 });
RED_BANS.forEach((s, i) => SLOT_INFO[s] = { side: 'red', type: 'ban', n: i + 1 });
// Стандартный турнирный порядок: баны 3+3, пики B R R B B R, баны 2+2, пики R B B R
const SEQ = [
  [6, 'ban', 'blue'], [14, 'ban', 'red'], [7, 'ban', 'blue'], [15, 'ban', 'red'], [8, 'ban', 'blue'], [16, 'ban', 'red'],
  [1, 'pick', 'blue'], [9, 'pick', 'red'], [10, 'pick', 'red'], [2, 'pick', 'blue'], [3, 'pick', 'blue'], [11, 'pick', 'red'],
  [17, 'ban', 'blue'], [19, 'ban', 'red'], [18, 'ban', 'blue'], [20, 'ban', 'red'],
  [12, 'pick', 'red'], [4, 'pick', 'blue'], [5, 'pick', 'blue'], [13, 'pick', 'red']
];
const SWAP = {};
[[1, 9], [2, 10], [3, 11], [4, 12], [5, 13], [6, 14], [7, 15], [8, 16], [17, 19], [18, 20]].forEach(([a, b]) => { SWAP[a] = b; SWAP[b] = a; });
const defaultPlayer = slot => SLOT_INFO[slot].type === 'pick' ? (SLOT_INFO[slot].side === 'blue' ? slot - 1 : slot - 9) : 0;

/* ---------- Герои ---------- */
let HEROES = [];
const HERO_BY_ID = new Map();
function loadHeroes() {
  let names = {};
  try { names = JSON.parse(fs.readFileSync(path.join(ROOT, 'heroes.json'), 'utf8')); } catch { /* нет файла — имена из имён файлов */ }
  let files = [];
  try { files = fs.readdirSync(path.join(ROOT, 'Assets', 'HeroPick')); } catch { /* пусто */ }
  HEROES = files.filter(f => /\.(webp|png|jpe?g)$/i.test(f)).map(f => {
    const id = f.replace(/\.[^.]+$/, '');
    const n = names[id];
    const name = typeof n === 'string' ? n : (n && n.name) || id.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const ban = fs.existsSync(path.join(ROOT, 'Assets', 'HeroBan', f)) ? '/Assets/HeroBan/' + f : '';
    return { id, name, img: '/Assets/HeroPick/' + f, ban, role: (n && n.role) || '', alias: (n && Array.isArray(n.alias)) ? n.alias : [] };
  }).filter(h => h.id.toLowerCase() !== 'idle').sort((a, b) => a.name.localeCompare(b.name, 'en'));
  HERO_BY_ID.clear();
  HEROES.forEach(h => HERO_BY_ID.set(h.id, h));
}
loadHeroes();

/* ---------- Состояние ---------- */
const emptySlots = () => Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 1), null]));
const zeroStats = () => ({ kills: 0, towers: 0, lords: 0, turtles: 0, gold: 0 });
const newTeam = (name, tag) => ({ name, tag, logo: '', score: 0, players: ['', '', '', '', ''] });
const defaults = () => ({
  event: { name: 'EXOTIC TOURNAMENT', stage: 'GROUP STAGE', ticker: 'EXOTIC ESPORTS BROADCAST', brand: 'EXOTIC' },
  brandLogo: '', phaseText: 'DRAFT PICK',
  series: 'BO5', game: 1,
  teams: { A: newTeam('BLUE SIDE', 'BLU'), B: newTeam('RED SIDE', 'RED') },
  sides: { blue: 'A', red: 'B' },
  slots: emptySlots(), slotPlayers: {},
  mode: 'auto', step: 0,
  times: { ban: 30, pick: 30 },
  timer: { remaining: 30, running: false },
  fearless: 'off', locked: { A: [], B: [] },
  scene: 'draft',
  stats: { blue: zeroStats(), red: zeroStats() },
  clock: { running: false, base: 0 },
  countdownTo: 0,
  sound: false,
  theme: 'xmas'
});
let state = defaults();
let timerEnd = 0, clockStart = 0;

function merge(base, src) {
  if (!src || typeof src !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (!(k in src)) continue;
    const b = base[k], s = src[k];
    if (b === null) { if (s === null || typeof s === 'string') base[k] = s; }
    else if (Array.isArray(b)) { if (Array.isArray(s)) base[k] = s.filter(x => typeof x === 'string').slice(0, 200); }
    else if (typeof b === 'object') merge(b, s);
    else if (typeof b === typeof s) base[k] = s;
  }
  return base;
}
function loadState() {
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    merge(state, saved);
    for (const id of ['A', 'B']) {
      const p = state.teams[id].players;
      state.teams[id].players = Array.from({ length: 5 }, (_, i) => String(p[i] || ''));
    }
    state.slotPlayers = {};
    if (saved.slotPlayers && typeof saved.slotPlayers === 'object') {
      for (const [k, v] of Object.entries(saved.slotPlayers)) if (SLOT_INFO[k] && SLOT_INFO[k].type === 'pick' && Number.isInteger(v) && v >= 0 && v < 5) state.slotPlayers[k] = v;
    }
    if (!['A', 'B'].includes(state.sides.blue) || state.sides.blue === state.sides.red) state.sides = { blue: 'A', red: 'B' };
    for (const k of Object.keys(state.slots)) if (state.slots[k] && !HERO_BY_ID.has(state.slots[k])) state.slots[k] = null;
    state.timer.running = false; state.clock.running = false;
    if (state.mode === 'auto') state.step = firstEmptyStep();
  } catch { /* первый запуск или битый файл — стартуем с нуля */ }
}
let saveTimer = null;
function snapshotState() {
  const snap = JSON.parse(JSON.stringify(state));
  snap.timer.remaining = currentRemaining();
  snap.clock.base = clockSeconds();
  return snap;
}
function scheduleSave() {
  const r = cur;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    enterRoom(r);                                   // за 300 мс могла смениться комната
    const file = STATE_FILE, data = JSON.stringify(snapshotState());
    fs.writeFile(file + '.tmp', data, err => { if (!err) fs.rename(file + '.tmp', file, () => {}); });
  }, 300);
}

/* ---------- Таймер, секундомер ---------- */
function currentRemaining() { return state.timer.running ? Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000)) : state.timer.remaining; }
function setTimer(seconds, running) {
  state.timer.remaining = Math.max(0, Math.min(599, Math.floor(seconds)));
  state.timer.running = Boolean(running) && state.timer.remaining > 0;
  timerEnd = state.timer.running ? Date.now() + state.timer.remaining * 1000 : 0;
}
function clockSeconds() { return state.clock.running ? Math.floor(state.clock.base + (Date.now() - clockStart) / 1000) : Math.floor(state.clock.base); }
function activeStep() {
  if (state.mode !== 'auto' || state.step >= SEQ.length) return null;
  const [slot, type, side] = SEQ[state.step];
  return { slot, type, side, index: state.step };
}
function stepTotal() { const a = activeStep(); return a ? state.times[a.type] : state.times.pick; }
function firstEmptyStep() { let i = 0; while (i < SEQ.length && state.slots[SEQ[i][0]]) i++; return i; }
function syncStep(force) {
  if (state.mode !== 'auto') return;
  const i = firstEmptyStep();
  if (i !== state.step || force) {
    state.step = i;
    setTimer(i < SEQ.length ? state.times[SEQ[i][1]] : 0, state.timer.running && i < SEQ.length);
  }
}

/* ---------- Блокировки героев (Fearless) ---------- */
function lockedFor(side) {
  if (state.fearless === 'off') return [];
  if (state.fearless === 'team') return state.locked[state.sides[side]].slice();
  return [...new Set([...state.locked.A, ...state.locked.B])];
}

/* ---------- Представление для клиентов ---------- */
function viewBase() {
  const act = activeStep();
  const sideObj = s => {
    const id = state.sides[s], t = state.teams[id];
    return { id, name: t.name, tag: t.tag, logo: t.logo, score: t.score, players: t.players.slice() };
  };
  const slots = {}, slotPlayer = {}, slotPlayerIdx = {};
  for (let i = 1; i <= 20; i++) {
    const h = state.slots[i] ? HERO_BY_ID.get(state.slots[i]) : null;
    slots[i] = h ? { id: h.id, name: h.name, img: h.img, ban: h.ban || '' } : null;
    if (SLOT_INFO[i].type === 'pick') {
      const idx = state.slotPlayers[i] ?? defaultPlayer(i);
      slotPlayerIdx[i] = idx;
      slotPlayer[i] = state.teams[state.sides[SLOT_INFO[i].side]].players[idx] || '';
    }
  }
  let phase = state.phaseText, turn = '';
  if (state.mode === 'auto') {
    const s = state.step;
    if (s >= SEQ.length) { phase = 'DRAFT COMPLETE'; }
    else {
      const ph = s < 6 ? 'BAN PHASE 1' : s < 12 ? 'PICK PHASE 1' : s < 16 ? 'BAN PHASE 2' : 'PICK PHASE 2';
      turn = `${SEQ[s][2].toUpperCase()} ${SEQ[s][1] === 'ban' ? 'BANNING' : 'PICKING'}`;
      phase = `${turn} • ${ph}`;
    }
  }
  const countdown = state.countdownTo ? Math.max(0, Math.ceil((state.countdownTo - Date.now()) / 1000)) : 0;
  return {
    version: VERSION, now: Date.now(),
    event: state.event, brandLogo: state.brandLogo, phaseText: state.phaseText, phase, turn,
    series: state.series, winsNeeded: Math.ceil(parseInt(state.series.slice(2), 10) / 2), game: state.game,
    blue: sideObj('blue'), red: sideObj('red'), sides: state.sides,
    slots, slotPlayer, slotPlayerIdx, seq: SEQ.map(x => x[0]), step: state.step, active: act, mode: state.mode,
    times: state.times, timer: { remaining: currentRemaining(), running: state.timer.running, total: stepTotal() },
    fearless: state.fearless, locked: { blue: lockedFor('blue'), red: lockedFor('red') },
    scene: state.scene, stats: state.stats, clock: { seconds: clockSeconds(), running: state.clock.running },
    countdown, countdownTo: state.countdownTo, sound: state.sound, theme: state.theme, undoCount: undoStack.length
  };
}

/* ---------- Undo ---------- */
let undoStack = [];
function pushUndo() {
  undoStack.push(JSON.stringify({
    slots: state.slots, slotPlayers: state.slotPlayers, step: state.step, sides: state.sides, locked: state.locked, game: state.game, stats: state.stats,
    scores: { A: state.teams.A.score, B: state.teams.B.score }
  }));
  if (undoStack.length > 50) undoStack.shift();
}
function undo() {
  const raw = undoStack.pop();
  if (!raw) throw new Fail('Нечего отменять', 409);
  const o = JSON.parse(raw);
  state.slots = o.slots; state.slotPlayers = o.slotPlayers; state.sides = o.sides; state.locked = o.locked;
  state.game = o.game; state.stats = o.stats; state.teams.A.score = o.scores.A; state.teams.B.score = o.scores.B;
  state.step = o.step;
  if (state.mode === 'auto') setTimer(stepTotal(), false);
}

/* ---------- Действия ---------- */
class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const sideOf = s => { if (s !== 'blue' && s !== 'red') throw new Fail('Неверная сторона'); return s; };

function place(slot, heroId) {
  if (!SLOT_INFO[slot]) throw new Fail('Неверный слот');
  if (!HERO_BY_ID.has(heroId)) throw new Fail('Герой не найден');
  for (const [k, v] of Object.entries(state.slots)) if (v === heroId && Number(k) !== slot) throw new Fail('Этот герой уже выбран или забанен', 409);
  const info = SLOT_INFO[slot];
  if (info.type === 'pick' && lockedFor(info.side).includes(heroId)) throw new Fail('Герой заблокирован правилом Fearless', 409);
  pushUndo();
  state.slots[slot] = heroId;
  syncStep();
}
function clearSlot(slot) {
  if (!SLOT_INFO[slot]) throw new Fail('Неверный слот');
  if (!state.slots[slot]) return;
  pushUndo();
  state.slots[slot] = null;
  delete state.slotPlayers[slot];
  syncStep();
}
function nextGame() {
  pushUndo();
  for (const side of ['blue', 'red']) {
    const team = state.sides[side];
    for (const s of (side === 'blue' ? BLUE_PICKS : RED_PICKS)) {
      const id = state.slots[s];
      if (id && !state.locked[team].includes(id)) state.locked[team].push(id);
    }
  }
  state.game = Math.min(99, state.game + 1);
  state.slots = emptySlots(); state.slotPlayers = {};
  state.stats = { blue: zeroStats(), red: zeroStats() };
  state.clock = { running: false, base: 0 };
  state.step = 0;
  setTimer(state.times.ban, false);
}
function swapSides() {
  pushUndo();
  const ns = {}, np = {};
  for (let i = 1; i <= 20; i++) { ns[SWAP[i]] = state.slots[i]; if (state.slotPlayers[i] !== undefined) np[SWAP[i]] = state.slotPlayers[i]; }
  state.slots = ns; state.slotPlayers = np;
  state.sides = { blue: state.sides.red, red: state.sides.blue };
  state.stats = { blue: state.stats.red, red: state.stats.blue };
  syncStep(true);
}
function resetMatch() {
  pushUndo();
  state.slots = emptySlots(); state.slotPlayers = {}; state.game = 1; state.step = 0;
  state.teams.A.score = 0; state.teams.B.score = 0;
  state.locked = { A: [], B: [] };
  state.stats = { blue: zeroStats(), red: zeroStats() };
  state.clock = { running: false, base: 0 };
  state.countdownTo = 0;
  setTimer(state.times.ban, false);
}

function runAction(a) {
  if (!a || typeof a !== 'object') throw new Fail('Ожидался JSON-объект');
  switch (a.type) {
    case 'pick': {
      const act = activeStep();
      const slot = a.slot != null ? Number(a.slot) : act && act.slot;
      if (!slot) throw new Fail('Выберите слот');
      place(slot, String(a.hero));
      break;
    }
    case 'clear': clearSlot(Number(a.slot)); break;
    case 'batch': {   // несколько действий одним запросом (читалка экрана: меньше задержка)
      if (!Array.isArray(a.actions) || a.actions.length > 40) throw new Fail('batch: нужен массив actions (до 40)');
      for (const x of a.actions) { if (x && x.type === 'batch') throw new Fail('batch внутри batch нельзя'); runAction(x); }
      break;
    }
    case 'clearDraft': pushUndo(); state.slots = emptySlots(); state.slotPlayers = {}; state.step = 0; setTimer(state.times.ban, false); break;
    case 'undo': undo(); break;
    case 'nextGame': nextGame(); break;
    case 'swapSides': swapSides(); break;
    case 'resetMatch': resetMatch(); break;
    case 'slotPlayer': {
      const slot = Number(a.slot);
      if (!SLOT_INFO[slot] || SLOT_INFO[slot].type !== 'pick') throw new Fail('Игрока можно назначить только на пик');
      if (a.player === null || a.player === undefined) delete state.slotPlayers[slot];
      else state.slotPlayers[slot] = clampInt(a.player, 0, 4);
      break;
    }
    case 'score': {
      const team = state.teams[state.sides[sideOf(a.side)]];
      team.score = clampInt(a.value !== undefined ? a.value : team.score + Number(a.delta || 0), 0, 99);
      break;
    }
    case 'stat': {
      const side = sideOf(a.side);
      if (!(a.key in zeroStats())) throw new Fail('Неверный показатель');
      const cur = state.stats[side][a.key];
      let v = a.value !== undefined ? Number(a.value) : cur + Number(a.delta || 0);
      v = a.key === 'gold' ? Math.round(v * 10) / 10 : Math.round(v);
      state.stats[side][a.key] = Math.max(0, Math.min(a.key === 'gold' ? 999 : 99, Number.isFinite(v) ? v : 0));
      break;
    }
    case 'timer': {
      const rem = currentRemaining();
      if (a.op === 'start') setTimer(rem > 0 ? rem : stepTotal(), true);
      else if (a.op === 'pause') setTimer(rem, false);
      else if (a.op === 'toggle') setTimer(state.timer.running ? rem : (rem > 0 ? rem : stepTotal()), !state.timer.running);
      else if (a.op === 'reset') setTimer(stepTotal(), false);
      else if (a.op === 'set') setTimer(Number(a.value) || 0, state.timer.running);
      else throw new Fail('Неверная операция таймера');
      break;
    }
    case 'clock': {
      const sec = clockSeconds();
      if (a.op === 'start') { state.clock.base = sec; clockStart = Date.now(); state.clock.running = true; }
      else if (a.op === 'pause') { state.clock.base = sec; state.clock.running = false; }
      else if (a.op === 'toggle') { state.clock.base = sec; clockStart = Date.now(); state.clock.running = !state.clock.running; }
      else if (a.op === 'reset') { state.clock = { running: false, base: 0 }; }
      else if (a.op === 'set') { state.clock.base = clampInt(a.value, 0, 36000); clockStart = Date.now(); }
      else throw new Fail('Неверная операция секундомера');
      break;
    }
    case 'countdown': {
      if (a.minutes === null || a.minutes === undefined || Number(a.minutes) <= 0) state.countdownTo = 0;
      else state.countdownTo = Date.now() + Math.min(720, Number(a.minutes)) * 60000;
      break;
    }
    case 'scene':
      if (!SCENES.includes(a.name)) throw new Fail('Неизвестная сцена');
      state.scene = a.name; break;
    default: throw new Fail('Неизвестное действие');
  }
}

const DO_MAP = {
  'timer-start': { type: 'timer', op: 'start' }, 'timer-pause': { type: 'timer', op: 'pause' },
  'timer-toggle': { type: 'timer', op: 'toggle' }, 'timer-reset': { type: 'timer', op: 'reset' },
  'undo': { type: 'undo' }, 'next-game': { type: 'nextGame' }, 'swap-sides': { type: 'swapSides' }, 'clear-draft': { type: 'clearDraft' },
  'blue-plus': { type: 'score', side: 'blue', delta: 1 }, 'blue-minus': { type: 'score', side: 'blue', delta: -1 },
  'red-plus': { type: 'score', side: 'red', delta: 1 }, 'red-minus': { type: 'score', side: 'red', delta: -1 },
  'clock-toggle': { type: 'clock', op: 'toggle' }, 'clock-reset': { type: 'clock', op: 'reset' }
};

/* ---------- Настройки (PATCH-стиль) ---------- */
const cleanText = (v, max) => typeof v === 'string' ? v.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max) : null;
const validAsset = p => p === '' || (typeof p === 'string' && /^\/Assets\/(Logos|Brand)\/[A-Za-z0-9 _.-]+\.(png|jpe?g|webp|svg)$/i.test(p));
function applyPatch(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Fail('Ожидался JSON-объект');
  if (p.event && typeof p.event === 'object') {
    for (const [k, max] of [['name', 48], ['stage', 40], ['ticker', 140], ['brand', 24]]) {
      const t = cleanText(p.event[k], max);
      if (t !== null && (t || k === 'ticker')) state.event[k] = t;
    }
  }
  const pt = cleanText(p.phaseText, 30); if (pt) state.phaseText = pt;
  if (['BO1', 'BO3', 'BO5', 'BO7'].includes(p.series)) state.series = p.series;
  if (p.game !== undefined) state.game = clampInt(p.game, 1, 99);
  if (p.brandLogo !== undefined && validAsset(p.brandLogo)) state.brandLogo = p.brandLogo;
  if (p.teams && typeof p.teams === 'object') {
    for (const id of ['A', 'B']) {
      const t = p.teams[id]; if (!t || typeof t !== 'object') continue;
      const name = cleanText(t.name, 28); if (name) state.teams[id].name = name;
      const tag = cleanText(t.tag, 5); if (tag !== null && tag) state.teams[id].tag = tag.toUpperCase();
      if (t.logo !== undefined && validAsset(t.logo)) state.teams[id].logo = t.logo;
      if (Array.isArray(t.players)) state.teams[id].players = Array.from({ length: 5 }, (_, i) => cleanText(t.players[i], 24) || '');
    }
  }
  if (p.times && typeof p.times === 'object') {
    for (const k of ['ban', 'pick']) if (p.times[k] !== undefined) state.times[k] = clampInt(p.times[k], 5, 120);
  }
  if (p.fearless !== undefined && ['off', 'team', 'global'].includes(p.fearless)) state.fearless = p.fearless;
  if (p.sound !== undefined) state.sound = Boolean(p.sound);
  if (typeof p.theme === 'string' && THEMES.includes(p.theme)) state.theme = p.theme;
  if (p.mode !== undefined && ['auto', 'manual'].includes(p.mode)) {
    const was = state.mode; state.mode = p.mode;
    if (state.mode === 'auto' && was !== 'auto') syncStep(true);
  }
  if (p.times && state.mode === 'auto' && !state.timer.running) setTimer(stepTotal(), false);
}

/* ---------- HTTP ---------- */
let clients = new Map(); // res -> role (клиенты текущей комнаты)
let lastPublishedSecond = -1;
function publish() {
  const packet = `data: ${JSON.stringify(view())}\n\n`;
  for (const res of clients.keys()) { try { res.write(packet); } catch { clients.delete(res); } }
  scheduleSave();
}
/* ---------- Комнаты ----------
   У каждой комнаты свой драфт, счёт, табло, таймеры и клиенты. Основная комната (main) — это прежние /overlay и /control.
   Сервер однопоточный, а каждая операция над состоянием синхронна, поэтому достаточно «войти» в комнату:
   enterRoom подставляет её данные в рабочие переменные. Вызывать нужно после каждого await. */
const rooms = new Map();
const newRoomLog = new Map();   // ip -> время созданных комнат (ограничение 5 в час)
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 30;
let cur = null, MAIN = null;
function makeRoom(slug, name, token, file) {
  return { slug, name, token, file, state: defaults(), timerEnd: 0, clockStart: 0, undo: [], clients: new Map(), saveTimer: null, lastSec: -1, created: Date.now() };
}
function enterRoom(r) {
  if (cur === r) return;
  if (cur) { cur.state = state; cur.timerEnd = timerEnd; cur.clockStart = clockStart; cur.undo = undoStack; cur.saveTimer = saveTimer; cur.lastSec = lastPublishedSecond; }
  cur = r;
  state = r.state; timerEnd = r.timerEnd; clockStart = r.clockStart; undoStack = r.undo; clients = r.clients;
  saveTimer = r.saveTimer; lastPublishedSecond = r.lastSec; STATE_FILE = r.file;
}
function view() { const v = viewBase(); v.room = { slug: cur.slug, name: cur.name }; return v; }
function saveRooms() {
  const out = {};
  for (const r of rooms.values()) if (r !== MAIN) out[r.slug] = { name: r.name, token: r.token, created: r.created };
  try { fs.writeFileSync(ROOMS_FILE, JSON.stringify(out, null, 1)); } catch (e) { console.error('Не удалось сохранить rooms.json:', e.message); }
}
function addRoom(slug, name, token) {
  fs.mkdirSync(ROOMS_DIR, { recursive: true });
  const r = makeRoom(slug, name, token, path.join(ROOMS_DIR, slug + '.json'));
  rooms.set(slug, r);
  const prev = cur; enterRoom(r); loadState(); if (prev) enterRoom(prev);
  return r;
}
const TRANSLIT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya' };
function makeSlug(name, wanted) {
  let base = String(wanted || name || '').toLowerCase().replace(/[а-яё]/g, c => TRANSLIT[c] || '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  if (!base || base === 'main') base = 'room';
  let slug = base, i = 2;
  while (rooms.has(slug)) slug = base.slice(0, 28) + '-' + i++;
  return slug;
}
function roomInfo(r) {
  let overlays = 0, controls = 0;
  for (const role of r.clients.values()) role === 'overlay' ? overlays++ : controls++;
  const base = r === MAIN ? '' : '/r/' + r.slug;
  return { slug: r.slug, name: r.name, main: r === MAIN, token: r === MAIN ? '' : r.token, overlay: base + '/overlay', control: base + '/control', overlays, controls };
}

function send(res, code, data, extra = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(data));
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Fail('Слишком большой запрос', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const raw = await readRaw(req, 1024 * 1024);
  try { return JSON.parse(raw.toString('utf8') || '{}'); } catch { throw new Fail('Некорректный JSON'); }
}
const sameStr = (x, y) => { const a = Buffer.from(String(x)), b = Buffer.from(String(y)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const givenToken = (req, url) => String(req.headers['x-token'] || url.searchParams.get('token') || '');
// Админ (ADMIN_TOKEN) может всё; токен комнаты открывает только свою комнату; основная комната — как раньше
function authed(req, url, room) {
  const g = givenToken(req, url);
  if (TOKEN && sameStr(g, TOKEN)) return true;
  if (room && room !== MAIN) return Boolean(g) && sameStr(g, room.token);
  return !TOKEN;
}
const isAdmin = (req, url) => !TOKEN || sameStr(givenToken(req, url), TOKEN);
// для общих функций (команды из регистрации, загрузка логотипов): подойдёт токен админа или любой комнаты
function anyAuthed(req, url) {
  if (isAdmin(req, url)) return true;
  const g = givenToken(req, url);
  return Boolean(g) && [...rooms.values()].some(r => r !== MAIN && sameStr(g, r.token));
}
function resolveStatic(p) {
  if (p === '/control') p = '/control.html';
  else if (p === '/') p = '/home.html';
  else if (p === '/rooms') p = '/rooms.html';
  else if (p === '/overlay' || p.startsWith('/overlay/')) p = '/overlay.html';
  if (!(/^\/(control|overlay|rooms|home)\.(html|css|js)$/.test(p) || /^\/(Assets|fonts)\//.test(p))) return null;
  const full = path.resolve(ROOT, '.' + p);
  return full.startsWith(ROOT + path.sep) ? full : null;
}
function listAssets(dir) {
  try {
    return fs.readdirSync(path.join(ROOT, 'Assets', dir)).filter(f => /\.(png|jpe?g|webp|svg)$/i.test(f)).sort().map(f => ({ name: f.replace(/\.[^.]+$/, ''), path: `/Assets/${dir}/${f}` }));
  } catch { return []; }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  let pathname = url.pathname;
  try {
    let room = MAIN;
    const rm = pathname.match(/^\/r\/([a-z0-9_-]{1,32})(\/.*)?$/);
    if (rm) {
      room = rooms.get(rm[1]);
      if (!room) return send(res, 404, { error: 'Такой комнаты нет. Проверьте ссылку у администратора.' });
      pathname = (rm[2] && rm[2] !== '/') ? rm[2] : '/control'; url.pathname = pathname;
    }
    if (req.method === 'GET' && pathname === '/health') {
      let overlays = 0, controls = 0;
      for (const r of (rm ? [room] : rooms.values())) for (const role of r.clients.values()) role === 'overlay' ? overlays++ : controls++;   // в комнате — только её клиенты
      return send(res, 200, { ok: true, service: 'EXOTIC Draft Pick PRO', version: VERSION, rooms: rooms.size, overlays, controls, auth: Boolean(TOKEN) });
    }
    // ---- «Создать комнату» с главной страницы: без входа, токен выдаётся сразу ----
    if (req.method === 'POST' && pathname === '/api/rooms/new' && !rm) {
      if (process.env.PUBLIC_ROOMS === 'off') return send(res, 403, { error: 'Самостоятельное создание комнат отключено. Обратитесь к администратору.' });
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const now = Date.now(), hist = (newRoomLog.get(ip) || []).filter(t => now - t < 3600e3);
      if (hist.length >= 5) throw new Fail('Слишком много новых комнат с вашего адреса. Попробуйте через час.', 429);
      if (rooms.size >= MAX_ROOMS) throw new Fail('Свободных комнат нет. Сообщите администратору.', 429);
      const body = await readJson(req);
      const name = cleanText(body.name, 40) || 'Комната';
      const r = addRoom(makeSlug(name, ''), name, crypto.randomBytes(12).toString('hex'));
      saveRooms(); hist.push(now); newRoomLog.set(ip, hist);
      return send(res, 200, { ok: true, room: roomInfo(r) });
    }
    // ---- управление комнатами (только админ) ----
    if (pathname === '/api/rooms' || pathname.startsWith('/api/rooms/')) {
      if (!isAdmin(req, url)) return send(res, 401, { error: 'Нужен токен администратора (ADMIN_TOKEN)' });
      if (req.method === 'GET' && pathname === '/api/rooms') return send(res, 200, { rooms: [...rooms.values()].map(roomInfo), adminAuth: Boolean(TOKEN) });
      if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
      const body = await readJson(req);
      if (pathname === '/api/rooms') {
        if (rooms.size >= MAX_ROOMS) throw new Fail('Слишком много комнат (максимум ' + MAX_ROOMS + ')');
        const name = cleanText(body.name, 40) || 'Комната';
        const r = addRoom(makeSlug(name, body.slug), name, crypto.randomBytes(12).toString('hex'));
        saveRooms();
        return send(res, 200, { ok: true, room: roomInfo(r) });
      }
      const target = rooms.get(String(body.slug || ''));
      if (!target || target === MAIN) throw new Fail('Комната не найдена', 404);
      if (pathname === '/api/rooms/delete') {
        for (const c of target.clients.keys()) { try { c.end(); } catch { /* ignore */ } }
        rooms.delete(target.slug);
        if (cur === target) enterRoom(MAIN);
        try { fs.unlinkSync(target.file); } catch { /* файла могло не быть */ }
        saveRooms();
        return send(res, 200, { ok: true });
      }
      if (pathname === '/api/rooms/token') { target.token = crypto.randomBytes(12).toString('hex'); saveRooms(); return send(res, 200, { ok: true, room: roomInfo(target) }); }
      if (pathname === '/api/rooms/rename') { target.name = cleanText(body.name, 40) || target.name; saveRooms(); return send(res, 200, { ok: true, room: roomInfo(target) }); }
      return send(res, 404, { error: 'Не найдено' });
    }
    if (pathname.startsWith('/api/bot/')) { if (!anyAuthed(req, url)) return send(res, 401, { error: 'Нужен токен доступа' }); if (await require('./bot_teams').handle(req, res, url, send)) return; }
    if (req.method === 'GET' && pathname === '/api/state') { enterRoom(room); return send(res, 200, view()); }
    if (req.method === 'GET' && pathname === '/api/heroes') return send(res, 200, HEROES);
    if (req.method === 'GET' && pathname === '/api/logos') return send(res, 200, { logos: listAssets('Logos'), brand: listAssets('Brand') });
    if (req.method === 'GET' && pathname === '/events') {
      enterRoom(room);
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 1500\ndata: ${JSON.stringify(view())}\n\n`);
      room.clients.set(res, url.searchParams.get('role') === 'overlay' ? 'overlay' : 'control');
      req.on('close', () => room.clients.delete(res));
      return;
    }
    if (req.method === 'POST' && pathname.startsWith('/api/') || (req.method === 'GET' && pathname.startsWith('/api/do/'))) {
      if (!authed(req, url, room)) return send(res, 401, { error: 'Нужен токен доступа (токен комнаты или ADMIN_TOKEN)' });
      if (pathname === '/api/state' && req.method === 'POST') { const body = await readJson(req); enterRoom(room); applyPatch(body); publish(); return send(res, 200, { ok: true, state: view() }); }
      if (pathname === '/api/action' && req.method === 'POST') { const body = await readJson(req); enterRoom(room); runAction(body); publish(); return send(res, 200, { ok: true, state: view() }); }
      if (pathname.startsWith('/api/do/')) {
        const name = decodeURIComponent(pathname.slice(8));
        const act = name.startsWith('scene-') ? { type: 'scene', name: name.slice(6) } : DO_MAP[name];
        if (!act) throw new Fail('Неизвестная команда', 404);
        enterRoom(room); runAction(act); publish(); return send(res, 200, { ok: true });
      }
      if (pathname === '/api/upload' && req.method === 'POST') {
        const kind = url.searchParams.get('kind') === 'brand' ? 'Brand' : 'Logos';
        const name = String(url.searchParams.get('name') || 'logo').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'logo';
        const ext = String(url.searchParams.get('ext') || 'png').toLowerCase();
        if (!['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(ext)) throw new Fail('Допустимы PNG, JPG, WEBP, SVG');
        const data = await readRaw(req, 3 * 1024 * 1024);
        if (!data.length) throw new Fail('Пустой файл');
        fs.mkdirSync(path.join(ROOT, 'Assets', kind), { recursive: true });
        fs.writeFileSync(path.join(ROOT, 'Assets', kind, `${name}.${ext}`), data);
        return send(res, 200, { ok: true, path: `/Assets/${kind}/${name}.${ext}` });
      }
      return send(res, 404, { error: 'Не найдено' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { return send(res, 400, { error: 'Bad path' }); }
    const file = resolveStatic(decoded);
    if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Файл не найден'); }
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Файл не найден'); }
      const ext = path.extname(file).toLowerCase();
      const dynamic = ['.html', '.js', '.css'].includes(ext) || /^\/Assets\/(Logos|Brand)\//.test(decoded);
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': dynamic ? 'no-cache' : (/^\/Assets\/Hero(Pick|Ban)\//.test(decoded) ? 'public, max-age=604800, immutable' : 'public, max-age=86400'), 'X-Content-Type-Options': 'nosniff' };
      if (ext === '.svg') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  } catch (error) {
    if (error instanceof Fail) return send(res, error.status, { error: error.message });
    console.error(error);
    return send(res, 500, { error: 'Внутренняя ошибка сервера' });
  }
});

// Раз в 250 мс: публикуем при смене секунды, пока идёт таймер/секундомер/обратный отсчёт (в каждой комнате)
setInterval(() => {
  for (const r of rooms.values()) {
    enterRoom(r);
    const counting = state.timer.running || state.clock.running || (state.countdownTo && state.countdownTo > Date.now() - 1000);
    if (!counting) continue;
    if (state.timer.running) {
      const rem = currentRemaining();
      state.timer.remaining = rem;
      if (rem <= 0) { state.timer.running = false; timerEnd = 0; publish(); lastPublishedSecond = -1; continue; }
    }
    const sec = Math.floor(Date.now() / 1000);
    if (sec !== lastPublishedSecond) { lastPublishedSecond = sec; publish(); }
  }
}, 250).unref();
// Heartbeat, чтобы туннели и прокси не обрывали SSE
setInterval(() => { for (const r of rooms.values()) for (const res of r.clients.keys()) { try { res.write(': ping\n\n'); } catch { r.clients.delete(res); } } }, 15000).unref();

server.on('error', error => {
  if (error.code === 'EADDRINUSE') console.error(`Порт ${PORT} уже занят. Закрой старый экземпляр проекта или запусти с другим PORT.`);
  else console.error(error);
  process.exitCode = 1;
});
MAIN = makeRoom('main', 'Основная', '', MAIN_STATE_FILE);
rooms.set('main', MAIN);
enterRoom(MAIN); loadState();
try {
  const saved = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'));
  for (const [slug, v] of Object.entries(saved)) if (/^[a-z0-9_-]{1,32}$/.test(slug) && slug !== 'main' && v && typeof v.token === 'string' && v.token.length >= 16) addRoom(slug, cleanText(v.name, 40) || slug, v.token);
} catch { /* комнат пока нет */ }
enterRoom(MAIN);
server.listen(PORT, HOST, () => {
  const base = `http://${HOST}:${PORT}`;
  console.log(`\nEXOTIC Draft Pick PRO запущен`);
  console.log(`Панель:  ${base}/control${TOKEN ? '?token=ВАШ_ТОКЕН' : ''}`);
  console.log(`Оверлей: ${base}/overlay   (OBS: Источник «Браузер», 1920×1080)`);
  console.log(`Комнаты: ${base}/rooms${TOKEN ? '?token=ВАШ_ТОКЕН' : ''}   (создать комнату для стримера, сейчас комнат: ${rooms.size - 1})`);
  console.log(`Героев загружено: ${HEROES.length}${TOKEN ? ' · защита ADMIN_TOKEN включена' : ''}`);
  console.log('Не закрывай это окно во время трансляции. Ctrl+C — остановка.\n');
  if (process.env.OPEN_BROWSER !== '0') {
    const url = `${base}/control${TOKEN ? '?token=' + encodeURIComponent(TOKEN) : ''}`;
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    setTimeout(() => exec(cmd, () => {}), 900);
  }
});
process.on('SIGINT', () => { for (const r of rooms.values()) { try { enterRoom(r); fs.writeFileSync(STATE_FILE, JSON.stringify(snapshotState())); } catch { /* ignore */ } } process.exit(0); });
