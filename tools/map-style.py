#!/usr/bin/env python3
"""OpenFreeMap "liberty" üslubundan Apple Maps-ə bənzər açıq və tünd xəritə üslubu düzəldir.
İşlət: python3 tools/map-style.py  →  backend/public/vendor/map-light.json, map-dark.json"""
import json, re, urllib.request, pathlib

SRC = 'https://tiles.openfreemap.org/styles/liberty'
OUT = pathlib.Path(__file__).resolve().parent.parent / 'backend/public/vendor'
P = {
    'light': dict(bg='#f5f3ee', park='#cde8bd', green='#d6edc7', wood='#c3e2ae', resid='rgba(238,235,228,.5)', civic='#ebe8e0',
                  water='#a6d4f2', sand='#f3ebd3', casing='#e3dfd6', casing_major='#e6d6a8', minor='#ffffff', mid='#ffffff',
                  primary='#fbe8a6', motorway='#f8d477', rail='#cfccc6', building='#dfdacf', building_line='#cbc5b8',
                  place='#1c1c1e', road_text='#63636a', poi='#7c7c83', water_text='#3f7fb3', halo='#ffffff', border='#b9b9bf'),
    'dark': dict(bg='#1b1c1f', park='#1d3023', green='#1c2c21', wood='#1a2a1f', resid='rgba(0,0,0,0)', civic='#212327',
                 water='#0e2a45', sand='#2a281f', casing='#141518', casing_major='#141518', minor='#35363b', mid='#414248',
                 primary='#5b5341', motorway='#6c5b36', rail='#3b3b3e', building='#2a2b30', building_line='#383940',
                 place='#e8e8ed', road_text='#9c9ca4', poi='#8e8e93', water_text='#5b90c2', halo='#1b1c1f', border='#4b4b51'),
}
DROP = {'natural_earth', 'building-3d', 'poi_r20', 'poi_r7', 'road_area_pattern', 'highway-shield-us-interstate', 'road_shield_us'}


def colour(lid, typ, c):
    """Lay adına görə rəng. None → toxunma."""
    if lid == 'background': return {'background-color': c['bg']}
    if typ == 'fill':
        if lid.startswith('park'): return {'fill-color': c['park'], 'fill-outline-color': c['park']}
        if 'wood' in lid: return {'fill-color': c['wood']}
        if 'grass' in lid or 'pitch' in lid or 'track' in lid or 'cemetery' in lid: return {'fill-color': c['green']}
        if 'residential' in lid: return {'fill-color': c['resid']}
        if lid == 'water': return {'fill-color': c['water']}
        if 'sand' in lid: return {'fill-color': c['sand']}
        if lid == 'building': return {'fill-color': c['building'], 'fill-outline-color': c['building_line']}
        return {'fill-color': c['civic']}
    if typ == 'line':
        if lid.startswith('park'): return {'line-color': c['park']}
        if lid.startswith('waterway'): return {'line-color': c['water']}
        if lid.startswith('boundary'): return {'line-color': c['border']}
        if 'rail' in lid: return {'line-color': c['rail']}
        if lid.startswith('aeroway'): return {'line-color': c['minor']}
        if lid.endswith('_casing'):
            return {'line-color': c['casing_major'] if re.search('motorway|trunk|primary', lid) else c['casing']}
        if 'motorway' in lid: return {'line-color': c['motorway']}
        if 'trunk_primary' in lid: return {'line-color': c['primary']}
        if 'secondary' in lid or lid.endswith('_link'): return {'line-color': c['mid']}
        return {'line-color': c['minor']}
    if typ == 'symbol':
        if 'water' in lid: t = c['water_text']
        elif lid.startswith('label_'): t = c['place']
        elif lid.startswith('poi') or lid == 'airport': t = c['poi']
        else: t = c['road_text']
        return {'text-color': t, 'text-halo-color': c['halo']}


base = json.load(urllib.request.urlopen(urllib.request.Request(SRC, headers={'User-Agent': 'curl/8'})))
for name, c in P.items():
    s = json.loads(json.dumps(base))
    s['sources'].pop('ne2_shaded', None)
    s['layers'] = [l for l in s['layers'] if l['id'] not in DROP]
    for l in s['layers']:
        if 'name_en' in json.dumps(l.get('layout', {}).get('text-field', '')):
            l['layout']['text-field'] = ['coalesce', ['get', 'name'], ['get', 'name:latin']]   # yerli adlar (Azərbaycanca)
        new = colour(l['id'], l['type'], c)
        if new:
            # yalnız layda artıq olan (və ya fon/mətn üçün lazım olan) xassələr dəyişir
            paint = l.setdefault('paint', {})
            for k, v in new.items():
                if k in paint or l['type'] in ('background', 'symbol') or k == 'fill-color':
                    paint[k] = v
    (OUT / f'map-{name}.json').write_text(json.dumps(s, ensure_ascii=False, separators=(',', ':')))
    print(name, len(s['layers']), 'lay')
