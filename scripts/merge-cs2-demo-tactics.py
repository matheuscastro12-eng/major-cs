#!/usr/bin/env python3
"""Junta as tabelas S-tier (clean_tactics.json) e as demos .dem parseadas (data/dem/*.json) num JSON compacto para a engine."""
import glob, json, sys
from collections import Counter, defaultdict

clean = json.load(open(sys.argv[1]))
dems = [json.load(open(f)) for f in sorted(glob.glob(sys.argv[2] + '/*.json'))]
out_path = sys.argv[3]

def wq(items, key, qs=('p25', 'p50', 'p75')):
    """Quantis aproximados: média ponderada dos quantis por demo (cada demo pesa pelos seus rounds)."""
    items = [i for i in items if i.get(key)]
    if not items:
        return {}
    w = sum(i['rounds'] for i in items)
    return {q: round(sum(i[key][q] * i['rounds'] for i in items) / w, 2) for q in qs}

def wavg(items, key):
    items = [i for i in items if i.get(key) is not None]
    w = sum(i['rounds'] for i in items)
    return round(sum(i[key] * i['rounds'] for i in items) / w, 3) if w else None

by_map = defaultdict(list)
for d in dems:
    by_map[d['map']].append(d)

out = {
    'sources': {
        'clean': clean['source'],
        'dem': 'Arquivos .dem de partidas profissionais do HLTV (datasets Hugging Face blanchon/opencs2_dataset_demo, CC BY 4.0, e aldigobbler/cs2demos), parseados com demoparser2 0.42.2',
    },
    'maps': {},
}
for m, v in clean['maps'].items():
    dl = by_map.get(m, [])
    pitch = defaultdict(list)
    duck = defaultdict(list)
    for d in dl:
        for k, q in d['pitchByZoneSide'].items():
            pitch[k].append((q['p50'], q['n']))
        for k, s in d['duckShareByZoneSide'].items():
            duck[k].append(s)
    tele = {
        'demFiles': len(dl), 'demRounds': sum(d['rounds'] for d in dl),
        'demList': [d['file'] for d in dl],
        'counterStrafeShare': wavg(dl, 'counterStrafeShare'),
        'stillAtShotShare': wavg(dl, 'stillShare'),
        'duckAtShotShare': wavg(dl, 'duckAtShotShare'),
        'duckAtKillShare': wavg(dl, 'duckAtKillShare'),
        'speedAtShotUps': wq(dl, 'speedAtShotUps'),
        'timeToKillSec': wq(dl, 'timeToKillSec'),
        'tradeDelaySec': wq(dl, 'tradeDelaySec'),
        'yawChangePerSecDeg': wq(dl, 'yawChangePerSecDeg'),
        'pitchAtShotDeg': wq(dl, 'pitchAtShotDeg'),
        'pitchMedianByZoneSide': {k: round(sum(p * n for p, n in xs) / sum(n for p, n in xs), 1) for k, xs in sorted(pitch.items())},
        'duckShareByZoneSide': {k: round(sum(xs) / len(xs), 3) for k, xs in sorted(duck.items())},
        'demHeadshotRate': wavg(dl, 'headshotRate'),
        'demCtSetups': dict(Counter({k: sum(d['ctSetups'].get(k, 0) for d in dl) for dd in dl for k in dd['ctSetups']}).most_common(6)),
    }
    out['maps'][m] = {**v, 'telemetry': tele}
json.dump(out, open(out_path, 'w'), ensure_ascii=False, separators=(',', ':'))
for m, v in out['maps'].items():
    t = v['telemetry']
    print(m, 'clean demos', v['demos'], 'rounds', v['rounds'], '| dem files', t['demFiles'], 'rounds', t['demRounds'], '| cs', t['counterStrafeShare'], 'duckShot', t['duckAtShotShare'], 'ttk', t['timeToKillSec'], 'trade', t['tradeDelaySec'])
