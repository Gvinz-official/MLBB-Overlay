#!/usr/bin/env python3
"""
EXOTIC MLBB — считыватель статистики с экрана игры.

Раз в секунду берёт кадр с телефона (adb), читает верхнюю полосу
(время, киллы, башни/лорды, золото) и отправляет значения на ваш сервер.

Установка (один раз):
  Linux:   sudo apt install tesseract-ocr adb
           pip install opencv-python-headless numpy pytesseract
  Windows: поставьте Tesseract (UB-Mannheim build) и Android platform-tools,
           затем: pip install opencv-python-headless numpy pytesseract

Запуск:
  python3 mlbb_reader.py --token <ВАШ_ТОКЕН>            # телефон по USB
  python3 mlbb_reader.py --image кадр.png --once             # проверка на скриншоте
  python3 mlbb_reader.py --token ... --dry                   # только читать и печатать
"""
import argparse, json, os, re, subprocess, sys, time, urllib.request, urllib.error
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import cv2, numpy as np, pytesseract

# ---------------------------------------------------------------- настройки
BASE_W, BASE_H = 2556, 1179          # размер кадра, под который заданы области
ICON_A = os.environ.get('ICON_A', 'lords')   # что означает ЛЕВЫЙ значок: 'lords' или 'turtles'
ICON_B = 'towers'                             # правый значок (подтверждено): башни
CONFIRM = int(os.environ.get('CONFIRM', '2'))                                   # столько кадров подряд должно совпасть
CAPS = {'towers': 11, 'lords': 12, 'turtles': 20, 'kills': 99}   # больше быть не может: значит, ошибка чтения
MAX_JUMP = 3                                  # счётчик не может вырасти больше чем на это за раз

# (x1, y1, x2, y2) в пикселях кадра BASE_W x BASE_H. Окна счётчиков шире одной цифры: влезают и «10», и «11»
FIELDS = {
    'blue_A': (868, 14, 914, 54),   'blue_B': (958, 14, 1004, 54),
    'blue_gold': (1040, 14, 1115, 54), 'blue_kills': (1150, 12, 1218, 54),
    'time': (1238, 12, 1322, 50),
    'red_kills': (1342, 12, 1410, 54), 'red_gold': (1470, 14, 1545, 54),
    'red_B': (1598, 14, 1646, 54),  'red_A': (1688, 14, 1736, 54),
}
LETTER_TO_DIGIT = str.maketrans({'O': '0', 'o': '0', 'D': '0', 'Q': '0', 'I': '1', 'l': '1', '|': '1',
                                 'i': '1', 'S': '5', 's': '5', 'B': '8', 'Z': '2', 'z': '2', 'G': '6',
                                 'g': '9', 'q': '9', 'C': '0', 'c': '0'})


# ---------------------------------------------------------------- распознавание
def prep(crop):
    c = cv2.resize(crop, None, fx=5, fy=5, interpolation=cv2.INTER_CUBIC)
    g = cv2.cvtColor(c, cv2.COLOR_BGR2LAB)[..., 0]
    g = cv2.GaussianBlur(g, (3, 3), 0)
    _, t = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    if t.mean() > 140:
        t = 255 - t
    t = 255 - t                                   # чёрный текст на белом
    n, lab, st, _ = cv2.connectedComponentsWithStats(255 - t, 8)
    out = np.full_like(t, 255)
    for i in range(1, n):                         # выкидываем мелкий мусор
        if st[i, cv2.CC_STAT_AREA] >= 0.004 * t.size and st[i, cv2.CC_STAT_HEIGHT] >= 0.35 * t.shape[0]:
            out[lab == i] = 0
    return cv2.copyMakeBorder(out, 30, 30, 30, 30, cv2.BORDER_CONSTANT, value=255)


def prep_bright(crop):
    """Запасной вариант: цифры светлые, а фон (трава, река) шумный — берём только самые яркие пиксели."""
    c = cv2.resize(crop, None, fx=5, fy=5, interpolation=cv2.INTER_CUBIC)
    L = cv2.GaussianBlur(cv2.cvtColor(c, cv2.COLOR_BGR2LAB)[..., 0], (3, 3), 0)
    thr = max(np.percentile(L, 86), 0.72 * float(L.max()))
    t = np.where(L >= thr, 0, 255).astype(np.uint8)          # чёрный текст на белом
    n, lab, st, _ = cv2.connectedComponentsWithStats(255 - t, 8)
    out = np.full_like(t, 255)
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] >= 0.004 * t.size and st[i, cv2.CC_STAT_HEIGHT] >= 0.35 * t.shape[0]:
            out[lab == i] = 0
    return cv2.copyMakeBorder(out, 30, 30, 30, 30, cv2.BORDER_CONSTANT, value=255)


def ocr(crop, psms, name):
    """Читаем двумя способами подготовки картинки. Для маленьких счётчиков результаты должны совпасть:
    если они расходятся, значение не принимаем (лучше пропустить кадр, чем показать чужую цифру)."""
    gold = name.endswith('gold')
    res = []
    for pre in (prep, prep_bright):
        got = ''
        for psm in psms:
            s = pytesseract.image_to_string(pre(crop), config=f'--psm {psm}').strip().translate(LETTER_TO_DIGIT)
            s = re.sub(r'[^0-9.]', '', s) if gold else re.sub(r'[^0-9]', '', s)
            if s.strip('.'):
                got = s.strip('.')
                break
        res.append(got)
    a, b = res
    if name.endswith(('_A', '_B', 'kills')):
        return '' if (a and b and a != b) else (a or b)
    return a or b


_cache = {}                 # имя поля -> (уменьшенный серый кусок, результат, сколько кадров подряд взяли из кэша)
SAME_DIFF = 5.0             # средняя разница яркости, ниже которой кусок считается тем же (шум травы и реки меньше, смена цифры больше)
REFRESH = 20                # раз в столько кадров всё равно перечитываем, даже если кусок не менялся


def crop_of(img, name):
    h, w = img.shape[:2]
    # интерфейс игры масштабируется по высоте экрана и центрируется по ширине
    s = h / BASE_H
    x1, y1, x2, y2 = FIELDS[name]
    cx = lambda x: int(round(w / 2 + (x - BASE_W / 2) * s))
    return img[max(0, int(y1 * s)):int(y2 * s), max(0, cx(x1)):cx(x2)]


def save_debug(img, folder='debug_crops'):
    """Кладёт в папку то, что именно читается: вырезки полей и их обработанный вид. Для проверки, что области попали в цифры."""
    os.makedirs(folder, exist_ok=True)
    for name in FIELDS:
        c = crop_of(img, name)
        if c.size:
            cv2.imwrite(os.path.join(folder, f'{name}.png'), cv2.resize(c, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC))
            cv2.imwrite(os.path.join(folder, f'{name}_ocr.png'), prep(c))
    cv2.imwrite(os.path.join(folder, 'top_strip.png'), img[:int(img.shape[0] * 0.08)])
    print(f'Вырезки полей сохранены в папку {folder}/')


def read_field(img, name):
    crop = crop_of(img, name)
    if crop.size == 0:
        return ''
    small = name.endswith(('_A', '_B', 'kills'))
    if not small:                                               # время и золото меняются почти каждый кадр, причём одной цифрой в широком поле: их кэшировать нельзя
        return ocr(crop, (7, 6), name)                          # золото: «13.9» с точкой; время: ММСС без двоеточия
    sig = cv2.resize(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), (24, 12), interpolation=cv2.INTER_AREA).astype(np.int16)
    old = _cache.get(name)
    if old and old[1] and old[2] < REFRESH and old[0].shape == sig.shape and np.abs(old[0] - sig).mean() < SAME_DIFF:
        _cache[name] = (old[0], old[1], old[2] + 1)            # цифра не менялась: берём прошлый результат без распознавания
        return old[1]
    res = ocr(crop, (10, 8, 13), name)
    _cache[name] = (sig, res, 0)
    return res


def parse_gold(g):
    """'13.9' → 13.9 (тыс.); '139' (точка потерялась) → 13.9; '13900' → 13.9; иначе None."""
    try:
        if '.' in g:
            v = float(g)
        elif g.isdigit() and len(g) == 3:
            v = int(g) / 10
        elif g.isdigit() and 4 <= len(g) <= 5:
            v = int(g) / 1000
        else:
            return None
    except ValueError:
        return None
    return round(v, 1) if 0 < v < 300 else None


def parse_frame(img):
    """Возвращает словарь значений; None = не удалось прочитать."""
    with ThreadPoolExecutor(max_workers=6) as ex:           # поля читаются параллельно: кадр обрабатывается в разы быстрее
        raw = dict(zip(FIELDS, ex.map(lambda k: read_field(img, k), FIELDS)))
    out = {}

    def small(s):
        return int(s) if s.isdigit() and 0 < len(s) <= 2 else None

    for side in ('blue', 'red'):
        out[(side, 'kills')] = small(raw[f'{side}_kills'])
        out[(side, 'towers' if ICON_B == 'towers' else ICON_B)] = small(raw[f'{side}_B'])
        out[(side, ICON_A)] = small(raw[f'{side}_A'])
        out[(side, 'gold')] = parse_gold(raw[f'{side}_gold'])
    t = raw['time']
    secs = None
    if t.isdigit() and len(t) == 4 and int(t[2:]) < 60:
        secs = int(t[:2]) * 60 + int(t[2:])
    out['time'] = secs
    return out, raw


# ---------------------------------------------------------------- источники кадра
ADB_TARGET = ''          # например 192.168.240.112:5555 (для Waydroid), задаётся через --connect


def adb_connect():
    if ADB_TARGET:
        try:
            r = subprocess.run(['adb', 'connect', ADB_TARGET], capture_output=True, timeout=10, text=True)
            print('adb connect:', (r.stdout or r.stderr).strip())
        except subprocess.TimeoutExpired:
            print(f'adb connect {ADB_TARGET}: нет ответа. Запущен ли Waydroid (waydroid status) и тот ли IP?')


def grab_adb():
    cmd = ['adb', 'exec-out', 'screencap', '-p']
    p = subprocess.run(cmd, capture_output=True, timeout=10)
    if (p.returncode != 0 or not p.stdout) and ADB_TARGET:
        adb_connect()                                   # соединение пропало: подключаемся заново
        p = subprocess.run(cmd, capture_output=True, timeout=10)
    if p.returncode != 0 or not p.stdout:
        raise RuntimeError('adb не вернул кадр: ' + p.stderr.decode(errors='ignore')[:200])
    img = cv2.imdecode(np.frombuffer(p.stdout, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError('не удалось декодировать кадр от adb')
    return img


# ---------------------------------------------------------------- связь с сервером
class Api:
    def __init__(self, base, token):
        self.base, self.token = base.rstrip('/'), token

    def get_state(self):
        with urllib.request.urlopen(self.base + '/api/state', timeout=30) as r:
            return json.load(r)

    batch_ok = True

    def act_many(self, actions):
        """Одним запросом; если сервер старый (без batch) — по одному."""
        if len(actions) == 1 or not self.batch_ok:
            for x in actions:
                self.act(x)
            return
        try:
            self.act({'type': 'batch', 'actions': actions})
        except urllib.error.HTTPError as e:
            if e.code != 400:
                raise
            self.batch_ok = False
            print('Сервер без batch (старая версия): отправляю по одному. Обновите деплой на Render.')
            for x in actions:
                self.act(x)

    def act(self, action):
        req = urllib.request.Request(self.base + '/api/action', data=json.dumps(action).encode(),
                                     headers={'Content-Type': 'application/json', 'X-Token': self.token}, method='POST')
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)


class Stable:
    """Значение принимается, только если оно одинаково CONFIRM кадров подряд."""
    def __init__(self):
        self.cand, self.count = {}, {}

    def feed(self, key, val):
        if val is None:
            return None                         # нечитаемо: пропускаем, ничего не сбрасываем
        if self.cand.get(key) == val:
            self.count[key] += 1
        else:
            self.cand[key], self.count[key] = val, 1
        return val if self.count[key] >= CONFIRM else None


class Tracker:
    """Решает, что из прочитанного отправлять на сервер. Не знает ни про экран, ни про сеть, поэтому проверяется тестами (test_reader.py)."""
    def __init__(self, clock_val=None, clock_running=False, now=0.0):
        self.stable, self.sent, self.recent = Stable(), {}, {}   # recent: последние чтения «живых» значений (время, золото)
        self.game_t, self.game_t_changed = None, now
        self.clk = {'val': clock_val, 'at': now, 'running': clock_running}

    def follow(self, key, val, lo, hi):
        """Живое значение принимается, если оно близко к одному из двух прошлых чтений (рост в пределах lo..hi)."""
        if val is None:
            return None
        hist = self.recent.setdefault(key, deque(maxlen=2))
        ok = any(-lo <= val - p <= hi for p in hist)
        hist.append(val)
        return val if ok else None

    def new_game(self):
        """Время пошло с нуля: началась следующая игра. Счётчики снова могут быть маленькими, старые «максимумы» сбрасываем."""
        self.sent.clear()
        self.stable = Stable()
        self.recent = {k: v for k, v in self.recent.items() if k == 'time'}

    def step(self, vals, now):
        """vals — результат parse_frame. Возвращает (что отправить, подписи для лога, что запомнить после успешной отправки)."""
        updates, notes, commit = [], [], {}
        for key, val in vals.items():
            if key == 'time':
                ok = self.follow(key, val, 0, 3)
                if ok is None:
                    continue
                if self.game_t is not None and ok < 120 and self.game_t - ok > 30:
                    self.new_game()
                    notes.append('новая игра: счётчики сброшены')
                if ok != self.game_t:
                    self.game_t, self.game_t_changed = ok, now
                moving = now - self.game_t_changed < 4
                clk = self.clk
                est = None if clk['val'] is None else clk['val'] + ((now - clk['at']) if clk['running'] else 0)
                if est is None or abs(est - ok) > 2:
                    updates.append({'type': 'clock', 'op': 'set', 'value': ok})
                    notes.append(f'время → {ok // 60:02d}:{ok % 60:02d}')
                    est = ok
                if moving != clk['running']:
                    updates.append({'type': 'clock', 'op': 'start' if moving else 'pause'})
                    clk['running'] = moving
                clk.update(val=est, at=now)
                continue
            side, k = key
            ok = self.follow(key, val, 0.3, 2.0) if k == 'gold' else self.stable.feed(key, val)
            if ok is None:
                continue
            if k in CAPS and ok > CAPS[k]:
                continue
            prev = self.sent.get(key)
            if prev == ok:
                continue
            if k != 'gold' and prev is not None and not (0 <= ok - prev <= MAX_JUMP):
                continue                    # счётчик не уменьшается и не прыгает: это ошибка чтения
            updates.append({'type': 'stat', 'side': side, 'key': k, 'value': ok})
            notes.append(f'{side} {k} = {ok}')
            commit[key] = ok
        return updates, notes, commit


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--server', default=os.environ.get('SERVER', 'http://127.0.0.1:8787'))
    ap.add_argument('--token', default=os.environ.get('ADMIN_TOKEN', ''), help='токен комнаты (или ADMIN_TOKEN для основной)')
    ap.add_argument('--room', default=os.environ.get('ROOM', ''), help='комната стримера (слово из ссылки /r/<комната>/overlay); без неё — основная')
    ap.add_argument('--image', help='читать этот файл вместо телефона (для проверки)')
    ap.add_argument('--once', action='store_true', help='прочитать один раз, напечатать и выйти')
    ap.add_argument('--dry', action='store_true', help='ничего не отправлять на сервер')
    ap.add_argument('--debug', action='store_true', help='сохранить в debug_crops/ вырезки полей: проверить, что читаются именно цифры')
    ap.add_argument('--interval', type=float, default=1.0)
    ap.add_argument('--connect', default=os.environ.get('ADB_CONNECT', ''),
                    help='адрес для adb connect, например 192.168.240.112:5555 (Waydroid)')
    a = ap.parse_args()
    if a.room:
        a.server = a.server.rstrip('/') + '/r/' + a.room
    global ADB_TARGET
    ADB_TARGET = a.connect
    if not a.image:
        adb_connect()

    api = Api(a.server, a.token)
    clock = {}
    if not a.dry and not a.once:
        try:
            clock = api.get_state().get('clock', {})
        except (OSError, ValueError):
            pass
    tr = Tracker(clock.get('seconds'), bool(clock.get('running')), time.time())
    print(f'Левый значок = {ICON_A}, правый = {ICON_B}. Сервер: {a.server}. Ctrl+C — выход.')
    empty_frames, last_err, err_count = 0, '', 0

    while True:
        t0 = time.time()
        try:
            img = cv2.imread(a.image) if a.image else grab_adb()
            if img is None:
                sys.exit(f'Не удалось открыть {a.image}')
            if a.debug:
                save_debug(img)
            vals, raw = parse_frame(img)
            if a.once:
                shown = {f'{k[0]}.{k[1]}' if isinstance(k, tuple) else k: v for k, v in vals.items()}
                print(json.dumps(shown, ensure_ascii=False, indent=1))
                return
            last_err, err_count = '', 0
            # нет ни времени, ни золота, ни башен: скорее всего, не тот экран (обычный бой вместо режима зрителя) или телефон повёрнут
            if vals.get('time') is None and all(vals.get((sd, 'gold')) is None for sd in ('blue', 'red')):
                empty_frames += 1
                if empty_frames % 30 == 1:
                    print('Не вижу верхнюю панель счёта. Открыт ли матч в режиме зрителя? Проверка: python mlbb_reader.py --connect ... --once --debug')
            else:
                empty_frames = 0
            now = time.time()
            updates, notes, commit = tr.step(vals, now)
            if updates:
                if a.dry:
                    for n in notes:
                        print('[dry]', n)
                else:
                    api.act_many(updates)
                    for n in notes:
                        print(n)
                tr.sent.update(commit)
            elif notes:
                for n in notes:
                    print(n)
            if time.time() - t0 > 3:
                print(f'(кадр обрабатывается {time.time() - t0:.1f} с — медленно; сервер далеко или компьютер перегружен)')
        except KeyboardInterrupt:
            return
        except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as e:   # сеть, таймаут Render, adb
            msg = str(e)
            err_count += 1
            if msg != last_err or err_count % 10 == 0:      # одну и ту же ошибку не печатаем каждую секунду
                print('Ошибка:', msg + (f' (повторяется, {err_count} раз)' if err_count > 1 else ''))
            last_err = msg
            time.sleep(min(5.0, 0.5 * err_count))             # при проблемах не долбим сервер и adb
        time.sleep(max(0.0, a.interval - (time.time() - t0)))


if __name__ == '__main__':
    main()
