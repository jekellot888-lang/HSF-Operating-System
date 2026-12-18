"""Extracts the design system (CSS) and map geometry from the reference prototype.
Run: python3 -I tools/extract-prototype.py  (from the repo root)"""
import json, re, sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.')
src = next((root / 'reference').glob('*.html')).read_text(encoding='utf-8')
css = re.search(r'<style>(.*?)</style>', src, re.S).group(1).strip()
(root / 'src/web/styles/prototype.css').write_text(
    '/* Carried over verbatim from the reference prototype (reference/*.html).\n'
    '   This file is the design-system reference: change it deliberately, not casually. */\n' + css + '\n', encoding='utf-8')
dec = json.JSONDecoder()
i = src.index('const MAP=') + len('const MAP=')
MAP, end = dec.raw_decode(src[i:])
j = src.index('const LAND=', i) + len('const LAND=')
LAND, _ = dec.raw_decode(src[j:])
(root / 'src/web/data/uganda-map.json').write_text(json.dumps(MAP, separators=(',', ':')), encoding='utf-8')
(root / 'src/web/data/land-110m.json').write_text(json.dumps(LAND, separators=(',', ':')), encoding='utf-8')
print('css', len(css), 'map', list(MAP.keys()), 'towns', list(MAP['T'].keys()))
