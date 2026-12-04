'use strict';
/* Связка с ботом регистрации (Render). Только встроенные модули Node 18+.
   Переменные окружения:
     BOT_URL          адрес бота, например https://tur-xxxx.onrender.com
     BOT_ADMIN_TOKEN  ADMIN_TOKEN из .env бота
   Список команд кэшируется в teams_cache.json: если бот на Render спит или недоступен, берётся последняя копия. */
const fs = require('fs');
const path = require('path');

const BOT_URL = (process.env.BOT_URL || '').replace(/\/+$/, '');
const BOT_TOKEN = process.env.BOT_ADMIN_TOKEN || '';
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
function normalize(list) {
  return (Array.isArray(list) ? list : []).map((t, i) => {
    const { players, subs } = parsePlayers(t.players);
    const name = String(t.team_name || '').trim().slice(0, 28);
    return { id: String(i), name, tag: tagOf(name), captain: String(t.captain || '').slice(0, 24), players, subs };
  }).filter(t => t.name).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

async function fetchRemote() {
  if (!BOT_URL) throw new Error('BOT_URL не задан');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 70000);              // Render просыпается до ~60 с
  try {
    const r = await fetch(`${BOT_URL}/teams.json?token=${encodeURIComponent(BOT_TOKEN)}`, { signal: ctl.signal, cache: 'no-store' });
    if (r.status === 403) throw new Error('бот ответил 403: проверьте BOT_ADMIN_TOKEN');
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

/* Подключается в server.js: вернёт true, если запрос обработан. */
async function handle(req, res, url, send) {
  if (req.method === 'GET' && url.pathname === '/api/bot/teams') {
    const data = await getTeams(url.searchParams.get('refresh') === '1');
    send(res, 200, data);
    return true;
  }
  return false;
}
module.exports = { handle, parsePlayers, nickOf, tagOf, normalize };
