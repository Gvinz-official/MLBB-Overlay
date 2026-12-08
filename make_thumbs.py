#!/usr/bin/env python3
"""Делает квадратные превью лиц для банов: Assets/HeroPick/*.webp -> Assets/HeroBan/*.webp.
Запускайте после добавления новых героев:  python3 make_thumbs.py   (нужен Pillow: pip install pillow)"""
import glob, os
from PIL import Image
SRC, DST, SIZE = 'Assets/HeroPick', 'Assets/HeroBan', 220
os.makedirs(DST, exist_ok=True)
n = 0
for f in sorted(glob.glob(SRC + '/*.webp')):
    im = Image.open(f).convert('RGB')
    w, h = im.size
    side = min(w, int(h * 0.62))                      # верхняя часть: лицо и плечи
    left = (w - side) // 2
    im.crop((left, 0, left + side, side)).resize((SIZE, SIZE), Image.LANCZOS).save(
        os.path.join(DST, os.path.basename(f)), 'WEBP', quality=84, method=6)
    n += 1
print('Готово:', n, 'превью в', DST)
