#!/usr/bin/env python3
"""Проверка логики читалки без телефона и сервера: python3 test_reader.py"""
import sys
sys.argv = ['x']
import mlbb_reader as r


def frame(t=None, bk=None, rk=None, bg=None, rg=None):
    v = {'time': t, ('blue', 'kills'): bk, ('red', 'kills'): rk, ('blue', 'gold'): bg, ('red', 'gold'): rg}
    return {k: x for k, x in v.items() if x is not None}


def run(tr, frames, t0=1000.0, dt=1.0):
    out, now = [], t0
    for f in frames:
        u, notes, commit = tr.step(f, now)
        tr.sent.update(commit)
        out.append((u, notes))
        now += dt
    return out


def stats(res):
    return [x for u, _ in res for x in u if x['type'] == 'stat']


# parse_gold
assert r.parse_gold('13.9') == 13.9 and r.parse_gold('139') == 13.9 and r.parse_gold('3618') == 3.6
assert r.parse_gold('') is None and r.parse_gold('0') is None and r.parse_gold('7') is None

# киллы принимаются после двух одинаковых кадров, один раз
tr = r.Tracker()
res = run(tr, [frame(60, bk=1), frame(61, bk=1), frame(62, bk=1)])
assert [s['value'] for s in stats(res)] == [1], stats(res)

# скачок и уменьшение — ошибка чтения
res = run(tr, [frame(63, bk=7), frame(64, bk=7), frame(65, bk=0), frame(66, bk=0)])
assert stats(res) == [], stats(res)
res = run(tr, [frame(67, bk=2), frame(68, bk=2)])
assert [s['value'] for s in stats(res)] == [2]

# золото: одиночная ошибка чтения отбрасывается
tr = r.Tracker()
res = run(tr, [frame(10, bg=13.8), frame(11, bg=13.9), frame(12, bg=1.9), frame(13, bg=14.0)])
vals = [s['value'] for s in stats(res)]
assert 1.9 not in vals and 14.0 in vals, vals

# новая игра: время пошло с нуля, счётчики сбрасываются, нули отправляются
tr = r.Tracker()
run(tr, [frame(900 + i, bk=12, rk=9) for i in range(4)])
assert tr.sent[('blue', 'kills')] == 12
res = run(tr, [frame(3 + i, bk=0, rk=0) for i in range(5)])
assert any('новая игра' in n for _, ns in res for n in ns), res
s = stats(res)
assert {(x['side'], x['value']) for x in s} == {('blue', 0), ('red', 0)}, s

# одиночный сбой времени не считается новой игрой
tr = r.Tracker()
run(tr, [frame(600 + i, bk=5) for i in range(4)])
res = run(tr, [frame(30, bk=5), frame(604 + 0, bk=5), frame(605, bk=5)])
assert not any('новая игра' in n for _, ns in res for n in ns)

# часы: первый раз ставим время и запускаем; если время стоит, ставим паузу
tr = r.Tracker()
res = run(tr, [frame(100 + i) for i in range(3)] + [frame(102)] * 6)
ops = [(x.get('op'), x.get('value')) for u, _ in res for x in u if x['type'] == 'clock']
assert ops[0][0] == 'set' and ('start', None) in ops and ops[-1] == ('pause', None), ops

print('Все проверки логики пройдены')
