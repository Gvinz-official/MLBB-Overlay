'use strict';
/* Связка с ботом регистрации (Render). Только встроенные модули Node 18+.
   Переменные окружения:
     BOT_URL          адрес бота, например https://tur-xxxx.onrender.com
     BOT_OVERLAY_KEY  значение OVERLAY_KEY из переменных бота (адрес бота: /api/overlay/teams)
   Список команд кэшируется в teams_cache.json: если бот на Render спит или недоступен, берётся последняя копия. */
const fs = require('fs');
const path = require('path');

const BOT_URL = (process.env.BOT_URL || '').replace(/\/+$/, '');
const BOT_KEY = process.env.BOT_OVERLAY_KEY || process.env.BOT_ADMIN_TOKEN || '';
const CACHE = path.join(__dirname, 'teams_cache.json');
const FRESH_MS = 20000;
let mem = null, memAt = 0, inflight = null;

function nickOf(line) {
  let s = String(line || '').trim();
  s = s.replace(/^\s*\d+\.\s*/, '').replace(/^\[[^\]]*\]\s*/, '');           // "1. " или "[Запасной 1] "
  const dash = s.search(/\s[—–-]\s/);                                         // "Игрок 1 (Капитан) — Ник (ID)"
  if (dash >= 0) s = s.slice(dash).replace(/^\s[—–-]\s/, '');
  const noId = s.replace(/\s*\(\s*\d[\d\s()]*\)\s*$/, '');
  s = noId !== s ? noId : s.replace(/\s*\([^)]*\)\s*$/, '');
  return s.replace(/[<>]/g, '').trim().slice(0, 24);
}
function parsePlayers(text) {
  const main = [], subs = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const nick = nickOf(raw);
    if (!nick) continue;
    (/^\s*\[Запасной/i.test(raw) ? subs : main).push(nick);
  }
  return { players: main.slice(0, 5), subs };
}
function tagOf(name) {
  const w = String(name).replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return 'TEAM';
  const t = w.length === 1 ? w[0].slice(0, 4) : w.map(x => x[0]).join('').slice(0, 5);
  return t.toUpperCase();
}
const nickFrom = x => typeof x === 'string' ? nickOf(x)
  : x && typeof x === 'object' ? String(x.nick || x.nickname || x.ign || x.name || x.player || '').replace(/[<>]/g, '').trim().slice(0, 24) : '';
const firstArray = o => Object.values(o).find(Array.isArray) || [];
function rosterOf(t) {
  const p = t.players ?? t.roster ?? t.main ?? [];
  if (typeof p === 'string') return parsePlayers(p);
  if (Array.isArray(p)) {
    const main = [], subs = [];
    for (const x of p) { const n = nickFrom(x); if (!n) continue; (x && typeof x === 'object' && (x.sub || x.is_sub || /sub|reserve|запас/i.test(String(x.role || x.type || '')))) ? subs.push(n) : main.push(n); }
    const extra = (t.subs || t.substitutes || t.reserve || []).map(nickFrom).filter(Boolean);
    return { players: main.slice(0, 5), subs: subs.concat(extra) };
  }
  if (p && typeof p === 'object') {
    const m = p.main || p.players || p.starters || p.team || firstArray(p);
    const sb = p.subs || p.sub || p.reserve || p.substitutes || [];
    return { players: (Array.isArray(m) ? m : []).map(nickFrom).filter(Boolean).slice(0, 5), subs: (Array.isArray(sb) ? sb : []).map(nickFrom).filter(Boolean) };
  }
  return { players: [], subs: [] };
}
function normalize(raw) {
  const list = Array.isArray(raw) ? raw : (raw && (raw.teams || raw.items || raw.data)) || [];
  return (Array.isArray(list) ? list : []).map((t, i) => {
    const { players, subs } = rosterOf(t);
    const name = String(t.team_name || t.name || t.title || '').replace(/[<>]/g, '').trim().slice(0, 28);
    return { id: String(i), name, tag: String(t.tag || '').trim().toUpperCase().slice(0, 5) || tagOf(name), captain: String(t.captain || '').slice(0, 24), players, subs };
  }).filter(t => t.name).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

async function fetchRemote(what = 'teams') {
  if (!BOT_URL) throw new Error('BOT_URL не задан');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 70000);              // Render просыпается до ~60 с
  try {
    const r = await fetch(`${BOT_URL}/api/overlay/${what}`, { signal: ctl.signal, cache: 'no-store', headers: { 'X-Overlay-Key': BOT_KEY, 'Authorization': 'Bearer ' + BOT_KEY } });
    if (r.status === 401 || r.status === 403) throw new Error('бот отказал в доступе: проверьте BOT_OVERLAY_KEY (= OVERLAY_KEY бота)');
    if (!r.ok) throw new Error('бот ответил ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function getTeams(force) {
  if (!force && mem && Date.now() - memAt < FRESH_MS) return { teams: mem, source: 'live', at: memAt };
  if (!inflight) {
    inflight = fetchRemote().then(raw => {
      mem = normalize(raw); memAt = Date.now();
      fs.writeFile(CACHE, JSON.stringify({ at: memAt, raw }), () => {});
    }).finally(() => { inflight = null; });
  }
  try { await inflight; return { teams: mem, source: 'live', at: memAt }; }
  catch (e) {
    try {
      const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
      return { teams: normalize(c.raw), source: 'cache', at: c.at, warning: e.message };
    } catch { return { teams: [], source: 'none', at: 0, warning: e.message }; }
  }
}

/* Готовые пары из закреплённой сетки бота: обе команды известны, победителя нет. Синие — первая команда. */
function normalizeMatches(raw) {
  const list = raw && Array.isArray(raw.matches) ? raw.matches : [];
  return list.map(m => {
    const [blue] = normalize([m.blue || {}]), [red] = normalize([m.red || {}]);
    if (!blue || !red) return null;
    const when = m.starts ? ` · ${String(m.starts)}` : '';
    const label = `Матч #${Number(m.no) || '?'} · ${String(m.round || '')}${when} — ${blue.name} vs ${red.name}`;
    return { id: String(m.no), label: label.replace(/[<>]/g, ''), blue, red };
  }).filter(Boolean);
}
let pairsMem = null, pairsAt = 0;
async function getPairs(force) {
  if (!force && pairsMem && Date.now() - pairsAt < FRESH_MS) return { state: pairsMem.state, matches: pairsMem.matches, source: 'live', at: pairsAt };
  try {
    const raw = await fetchRemote('matches');
    pairsMem = { state: String(raw.state || ''), matches: normalizeMatches(raw) }; pairsAt = Date.now();
    return { ...pairsMem, source: 'live', at: pairsAt };
  } catch (e) {
    if (pairsMem) return { ...pairsMem, source: 'cache', at: pairsAt, warning: e.message };
    return { state: '', matches: [], source: 'none', at: 0, warning: e.message };
  }
}

/* Подключается в server.js: вернёт true, если запрос обработан. */
async function handle(req, res, url, send) {
  if (req.method === 'GET' && url.pathname === '/api/bot/teams') {
    const data = await getTeams(url.searchParams.get('refresh') === '1');
    send(res, 200, data);
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/bot/matches') {
    send(res, 200, await getPairs(url.searchParams.get('refresh') === '1'));
    return true;
  }
  return false;
}
module.exports = { handle, parsePlayers, nickOf, tagOf, normalize, normalizeMatches };
