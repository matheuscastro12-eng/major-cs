#!/usr/bin/env python3
"""Minera strats de TR, setups de CT e telemetria de combate de demos reais de CS2.

Duas fontes, ambas vindas de demos reais:

1. Tabelas limpas do dataset "CS2 S-Tier Demos (Parquet)" (weyoung-open-lab/cs2-s-tier-demos,
   espelho dos datasets Kaggle cs2-s-tier-demos-* de zhangx1ang): 5.121 mapas profissionais de
   eventos S-tier 2023-2026 baixados do HLTV e parseados com awpy 2.0.2. Dá volume por mapa:
   posições por callout em 5..70 s, kills com posição/headshot, granadas (origem/destino/tempo),
   plants e economia.
2. Arquivos .dem reais de partidas do HLTV (dataset blanchon/opencs2_dataset_demo, CC BY 4.0),
   parseados aqui com demoparser2. Dá o que as tabelas limpas não têm: ângulos de visão
   (yaw/pitch), agachado, velocidade no disparo (counter-strafe), tempo até o primeiro dano
   (reação) e dano/abates por segundo.

Uso:
  mine-cs2-demos.py clean  --clean-dir /tmp/cs2clean --out data/clean_tactics.json
  mine-cs2-demos.py dem    --dem partida.dem --out data/dem/<partida>.json   (apague o .dem depois)
  mine-cs2-demos.py merge  --clean data/clean_tactics.json --dem-dir data/dem --out src/v3/engine/tactics/demoPlaybooks.data.json
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cs2_demo_zones import ZONE_OF  # noqa: E402

MAPS = ['de_dust2', 'de_mirage', 'de_inferno', 'de_nuke', 'de_overpass', 'de_ancient', 'de_anubis', 'de_train']
SETUP_T = 20          # foto do setup de CT (s depois do fim do freeze)
EARLY = (15, 20, 30)  # janela de setup de CT pedida: 15-25 s
ROUND_SECONDS = 115


def r2(x, n=2):
    if x is None:
        return None
    try:
        if math.isnan(x):
            return None
    except TypeError:
        pass
    return round(float(x), n)


def pct(part, total, n=3):
    return r2(part / total, n) if total else 0


def quantiles(values, qs=(0.1, 0.25, 0.5, 0.75, 0.9), n=2):
    v = sorted(x for x in values if x is not None and not (isinstance(x, float) and math.isnan(x)))
    if not v:
        return {}
    out = {}
    for q in qs:
        i = min(len(v) - 1, max(0, int(round(q * (len(v) - 1)))))
        out[f'p{int(q * 100)}'] = r2(v[i], n)
    out['mean'] = r2(sum(v) / len(v), n)
    out['n'] = len(v)
    return out


def zone_fn(map_name, centers):
    """Devolve função (place, x, y) -> 'A' | 'M' | 'B'."""
    table = ZONE_OF.get(map_name, {})
    known = [(p, centers[map_name][p]) for p in table if p in centers.get(map_name, {})]

    def zone(place, x=None, y=None):
        if place in table:
            return table[place]
        if x is None or y is None or not known:
            return None
        best = min(known, key=lambda pc: (pc[1][0] - x) ** 2 + (pc[1][1] - y) ** 2)
        return table[best[0]]

    return zone


def nearest_place(map_name, centers, x, y):
    cs = centers.get(map_name, {})
    if not cs or x is None or y is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return min(cs, key=lambda p: (cs[p][0] - x) ** 2 + (cs[p][1] - y) ** 2)


def buy_type(pistol, eq):
    if pistol:
        return 'pistol'
    if eq is None or (isinstance(eq, float) and math.isnan(eq)):
        return 'gun'
    if eq < 2000:
        return 'eco'
    if eq < 3800:
        return 'force'
    return 'gun'


def setup_label(counts):
    return f"{counts.get('A', 0)}A-{counts.get('M', 0)}M-{counts.get('B', 0)}B"


def ct_style(counts):
    a, m, b = counts.get('A', 0), counts.get('M', 0), counts.get('B', 0)
    if a >= 4 or b >= 4:
        return 'stack'
    if m >= 3:
        return 'midAggro'
    return 'standard'


def tr_shape(counts, alive):
    """Forma do ataque pela distribuição dos TR vivos: default (espalhado), split (duas frentes) ou hit (agrupado)."""
    if alive < 3:
        return 'late'
    zones = [counts.get(z, 0) for z in 'AMB']
    top = max(zones)
    fronts = sum(1 for z in zones if z >= 2)
    if top >= alive - (1 if alive >= 4 else 0) and top >= 3:
        return 'grouped'
    if fronts >= 2:
        return 'split'
    return 'default'


def top_counts(counter, total, k=8):
    return [{'k': key, 'n': n, 'share': pct(n, total)} for key, n in counter.most_common(k)]


# ---------------------------------------------------------------------------
# Fonte 1: tabelas limpas S-tier
# ---------------------------------------------------------------------------
def mine_clean(clean_dir: str) -> dict:
    import pandas as pd

    rd = lambda f: pd.read_parquet(os.path.join(clean_dir, f))
    maps = rd('maps.parquet')
    rounds = rd('rounds.parquet')
    pos = rd('positions.parquet')
    events = rd('events.parquet')
    util = rd('utility.parquet')
    bomb = rd('round_bomb.parquet')
    slots = rd('round_slots.parquet')
    centers_df = rd('place_centers.parquet')

    centers = defaultdict(dict)
    for row in centers_df.itertuples():
        centers[row.map_name][row.place] = (float(row.X), float(row.Y))

    maps = maps[maps.map_name.isin(MAPS)]
    uid_map = dict(zip(maps.map_uid, maps.map_name))
    rounds = rounds[rounds.map_uid.isin(uid_map)].copy()
    rounds['map_name_'] = rounds.map_uid.map(uid_map)
    # rounds degenerados (falsos rounds de abertura de alguns eventos)
    rounds = rounds[(rounds.end - rounds.freeze_end) / 64 >= 15]

    plant_site = {(r.map_uid, r.real_round): r.site for r in bomb.itertuples() if r.site in ('A', 'B')}
    slot_side = {(r.map_uid, r.real_round, r.slot): r.side for r in slots.itertuples()}

    # kills e plants por round
    kills = events[(events.type == 'kill') & (~events.post_end.astype(bool)) & events.map_uid.isin(uid_map)].copy()
    kills['a_side'] = [slot_side.get((m, rr, s)) for m, rr, s in zip(kills.map_uid, kills.real_round, kills.a_slot)]
    kills['v_side'] = [slot_side.get((m, rr, s)) for m, rr, s in zip(kills.map_uid, kills.real_round, kills.v_slot)]
    kills_by_round = defaultdict(list)
    for r in kills.sort_values('time').itertuples():
        kills_by_round[(r.map_uid, r.real_round)].append(r)
    plants = events[(events.type == 'plant') & events.map_uid.isin(uid_map)]
    plant_time = {(r.map_uid, r.real_round): float(r.time) for r in plants.itertuples()}

    # posições por round/tempo/lado
    pos = pos[pos.map_uid.isin(uid_map) & pos.alive]
    snap = defaultdict(lambda: {'t': [], 'ct': []})
    for r in pos.itertuples():
        side = 'ct' if r.side == 'ct' else 't'
        snap[(r.map_uid, r.real_round, int(r.t))][side].append((r.place or '', float(r.X), float(r.Y), r.steamid))

    # utilitárias
    util = util[util.map_uid.isin(uid_map)].copy()
    util['side'] = [slot_side.get((m, rr, int(s))) for m, rr, s in zip(util.map_uid, util.real_round, util.slot)]
    util_by_round = defaultdict(list)
    for r in util.itertuples():
        util_by_round[(r.map_uid, r.real_round)].append(r)

    out = {'source': 'CS2 S-Tier Demos (Parquet), weyoung-open-lab/cs2-s-tier-demos (Kaggle cs2-s-tier-demos-*, zhangx1ang), HLTV S-tier 2023-2026, awpy 2.0.2', 'maps': {}}
    for map_name in MAPS:
        zone = zone_fn(map_name, centers)
        mr = rounds[rounds.map_name_ == map_name]
        if mr.empty:
            continue
        map_uids = set(mr.map_uid)
        acc = new_map_acc()
        acc['demos'] = len(map_uids)
        acc['events'] = sorted(set(maps[maps.map_name == map_name].event_name.dropna()))
        acc['years'] = sorted({int(y) for y in maps[maps.map_name == map_name].year.dropna()})
        for rr in mr.itertuples():
            key = (rr.map_uid, rr.real_round)
            analyze_round(acc, map_name, key, rr, zone, centers, snap, kills_by_round, plant_time, plant_site, util_by_round)
        out['maps'][map_name] = summarize_map(acc, map_name)
    return out


def new_map_acc():
    return {
        'demos': 0, 'rounds': 0, 'events': [], 'years': [],
        'ct_setup': Counter(), 'ct_setup_style': Counter(), 'ct_setup_by_buy': defaultdict(Counter),
        'ct_places': defaultdict(Counter), 'ct_zone_wins': defaultdict(lambda: [0, 0]),
        'ct_setup_outcome': defaultdict(lambda: [0, 0]),
        'rotation': defaultdict(list), 'first_contact': [], 'first_contact_zone': Counter(),
        'retake': defaultdict(lambda: [0, 0]), 'retake_routes': defaultdict(Counter),
        'plant_time': defaultdict(list), 'plant_site': Counter(),
        'tr_shape_early': Counter(), 'tr_shape_by_buy': defaultdict(Counter), 'tr_places_early': defaultdict(Counter),
        'tr_tempo': Counter(), 'tr_tempo_by_buy': defaultdict(Counter), 'tr_entry_routes': defaultdict(Counter),
        'tr_open_kill_time': defaultdict(list), 'round_len': [],
        'util_by_side': defaultdict(Counter), 'util_timing': defaultdict(list), 'tr_exec_util': defaultdict(Counter),
        'tr_util_combos': defaultdict(Counter), 'tr_util_pairs': Counter(), 'util_origin': defaultdict(Counter),
        'duel_dist': defaultdict(list), 'hs': defaultdict(lambda: [0, 0]), 'trade': defaultdict(lambda: [0, 0]),
        'trade_time': [], 'kill_zone': Counter(), 'opening_zone': Counter(), 'opening_winner': Counter(),
        'buy_rounds': Counter(), 'winner': Counter(), 'reasons': Counter(), 'kills_per_round': [],
    }


def analyze_round(acc, map_name, key, rr, zone, centers, snap, kills_by_round, plant_time, plant_site, util_by_round):
    acc['rounds'] += 1
    winner = rr.winner_side
    acc['winner'][winner] += 1
    acc['reasons'][rr.reason] += 1
    acc['round_len'].append((rr.end - rr.freeze_end) / 64)
    tr_buy = buy_type(bool(rr.pistol), rr.t_eq)
    ct_buy = buy_type(bool(rr.pistol), rr.ct_eq)
    acc['buy_rounds'][tr_buy] += 1
    site = plant_site.get(key)
    pt = plant_time.get(key)
    ks = kills_by_round.get(key, [])
    acc['kills_per_round'].append(len(ks))

    # ---- setup de CT (15-30 s) ----
    s20 = snap.get((*key, SETUP_T))
    ct_zone_of = {}
    if s20 and len(s20['ct']) >= 3:
        counts = Counter()
        for place, x, y, sid in s20['ct']:
            z = zone(place, x, y)
            if z:
                counts[z] += 1
                ct_zone_of[sid] = z
            if place:
                acc['ct_places'][z or '?'][place] += 1
        if sum(counts.values()) == 5:
            label = setup_label(counts)
            acc['ct_setup'][label] += 1
            acc['ct_setup_style'][ct_style(counts)] += 1
            acc['ct_setup_by_buy'][ct_buy][label] += 1
            o = acc['ct_setup_outcome'][label]
            o[0] += 1
            o[1] += 1 if winner == 'ct' else 0
    # âncoras: callouts de CT aos 15 e 20 s
    for t in EARLY:
        s = snap.get((*key, t))
        if s:
            for place, x, y, sid in s['ct']:
                if place:
                    acc['ct_places'][f't{t}'][place] += 1
    # TR cedo
    s_tr = snap.get((*key, 20)) or snap.get((*key, 15))
    if s_tr and s_tr['t']:
        counts = Counter()
        for place, x, y, sid in s_tr['t']:
            z = zone(place, x, y)
            if z:
                counts[z] += 1
            if place:
                acc['tr_places_early'][z or '?'][place] += 1
        shape = tr_shape(counts, len(s_tr['t']))
        acc['tr_shape_early'][shape] += 1
        acc['tr_shape_by_buy'][tr_buy][shape] += 1

    # ---- primeiro contato / kills ----
    if ks:
        fc = float(ks[0].time)
        acc['first_contact'].append(fc)
        z = zone(ks[0].v_place, ks[0].vx, ks[0].vy)
        if z:
            acc['first_contact_zone'][z] += 1
        acc['opening_winner'][ks[0].a_side or '?'] += 1
    for i, k in enumerate(ks):
        d = math.hypot(k.ax - k.vx, k.ay - k.vy) if k.ax == k.ax and k.vx == k.vx else None
        w = k.weapon or ''
        cls = 'awp' if w in ('awp', 'ssg08', 'scar20', 'g3sg1') else ('pistol' if w in ('glock', 'usp_silencer', 'hkp2000', 'p250', 'deagle', 'tec9', 'fiveseven', 'elite', 'cz75a', 'revolver') else 'rifle')
        if d is not None and k.a_side:
            acc['duel_dist'][f'{k.a_side}:{cls}'].append(d / 52.49 * 1.0)  # unidades -> metros (1 m = 52.49 u)
        if k.a_side:
            h = acc['hs'][k.a_side]
            h[0] += 1
            h[1] += 1 if bool(k.hs) else 0
        z = zone(k.v_place, k.vx, k.vy)
        if z:
            acc['kill_zone'][f'{k.a_side or "?"}:{z}'] += 1
        # trade: a vítima é vingada em até 5 s por um aliado que mata o assassino
        if k.a_side and k.v_side:
            traded = False
            for k2 in ks[i + 1:]:
                if k2.time - k.time > 5:
                    break
                if k2.v_side == k.a_side and k2.a_side == k.v_side and k2.v_slot == k.a_slot:
                    traded = True
                    acc['trade_time'].append(float(k2.time - k.time))
                    break
            t = acc['trade'][k.v_side]
            t[0] += 1
            t[1] += 1 if traded else 0

    # ---- plant, tempo, execute ----
    if site and pt is not None and pt >= 0:
        acc['plant_site'][site] += 1
        acc['plant_time'][site].append(pt)
        clock_left = ROUND_SECONDS - pt
        tempo = 'fast' if pt <= 45 else ('mid' if pt <= 75 else 'late')
        acc['tr_tempo'][f'{site}:{tempo}'] += 1
        acc['tr_tempo_by_buy'][tr_buy][tempo] += 1
        # rotação do CT: quem estava fora da zona do plant aos 20 s e aparece lá depois do plant
        if ct_zone_of and s20:
            after = [t for t in (30, 40, 55, 70) if t >= pt]
            others = [sid for sid, z in ct_zone_of.items() if z != site]
            arrived = None
            for t in after:
                s = snap.get((*key, t))
                if not s:
                    continue
                here = {sid for place, x, y, sid in s['ct'] if zone(place, x, y) == site}
                if any(sid in here for sid in others):
                    arrived = t
                    break
            if others:
                acc['rotation'][site].append(None if arrived is None else max(0.0, arrived - pt))
        # retake: plant e round ganho pelo CT
        rt = acc['retake'][site]
        rt[0] += 1
        rt[1] += 1 if winner == 'ct' else 0
        # rota de retake: zonas de onde os CTs vêm no snapshot após o plant
        after = [t for t in (30, 40, 55, 70) if t >= pt - 5]
        if after:
            s = snap.get((*key, after[0]))
            if s and s['ct']:
                zs = Counter(zone(place, x, y) for place, x, y, sid in s['ct'])
                acc['retake_routes'][site]['+'.join(f'{zs.get(z, 0)}{z}' for z in 'AMB')] += 1
        # rota de entrada do TR: callouts dos TR no snapshot logo antes do plant
        before = [t for t in (70, 55, 40, 30, 20, 15, 10, 5) if t <= pt]
        if before:
            s = snap.get((*key, before[0]))
            if s and s['t']:
                places = Counter(place for place, x, y, sid in s['t'] if place and zone(place, x, y) == site)
                if not places:
                    places = Counter(place for place, x, y, sid in s['t'] if place)
                route = '+'.join(p for p, _ in places.most_common(2))
                if route:
                    acc['tr_entry_routes'][site][route] += 1
        # utilitárias do execute: granadas do TR nos 15 s antes do plant
        combo = []
        for u in util_by_round.get(key, []):
            if u.side != 't':
                continue
            tt = float(u.t_start) if u.t_start == u.t_start else float(u.t_throw)
            if pt - 15 <= tt <= pt + 2:
                land = nearest_place(map_name, centers, float(u.x), float(u.y))
                org = nearest_place(map_name, centers, float(u.x0), float(u.y0))
                if land:
                    combo.append((u.type, land))
                    acc['tr_exec_util'][site][f'{u.type}:{land}'] += 1
                    if org:
                        acc['util_origin'][f'{site}:{u.type}:{land}'][org] += 1
        if combo:
            sig = ' '.join(f'{t}:{l}' for t, l in sorted(set(combo)))
            acc['tr_util_combos'][site][sig] += 1
    else:
        acc['tr_tempo']['noPlant'] += 1

    # ---- utilitárias gerais ----
    for u in util_by_round.get(key, []):
        if u.side not in ('t', 'ct'):
            continue
        acc['util_by_side'][u.side][u.type] += 1
        tt = float(u.t_throw)
        if tt == tt and 0 <= tt <= 160:
            acc['util_timing'][f'{u.side}:{u.type}'].append(tt)


def summarize_map(acc, map_name):
    n = acc['rounds']
    ct_total = sum(acc['ct_setup'].values())
    res = {
        'demos': acc['demos'], 'rounds': n, 'events': len(acc['events']), 'years': acc['years'],
        'ctWinRate': pct(acc['winner'].get('ct', 0), n),
        'endReasons': {k: pct(v, n) for k, v in acc['reasons'].most_common()},
        'roundLengthSec': quantiles(acc['round_len']),
        'trBuyMix': {k: pct(v, n) for k, v in acc['buy_rounds'].most_common()},
        'ct': {
            'setups': top_counts(acc['ct_setup'], ct_total, 10),
            'styles': {k: pct(v, ct_total) for k, v in acc['ct_setup_style'].most_common()},
            'setupsByBuy': {b: top_counts(c, sum(c.values()), 5) for b, c in acc['ct_setup_by_buy'].items()},
            'setupCtWinRate': {k: {'n': v[0], 'ctWin': pct(v[1], v[0])} for k, v in sorted(acc['ct_setup_outcome'].items(), key=lambda kv: -kv[1][0])[:10]},
            'holds': {z: top_counts(c, sum(c.values()), 6) for z, c in acc['ct_places'].items() if z in ('A', 'M', 'B')},
            'anchorsEarly': {t: top_counts(acc['ct_places'][t], sum(acc['ct_places'][t].values()), 8) for t in ('t15', 't20', 't30')},
            'rotationDelaySec': {s: quantiles([x for x in v if x is not None]) | {'arrivedShare': pct(sum(1 for x in v if x is not None), len(v))} for s, v in acc['rotation'].items()},
            'retakeWinRate': {s: {'plants': v[0], 'retakeWin': pct(v[1], v[0])} for s, v in acc['retake'].items()},
            'retakeShape': {s: top_counts(c, sum(c.values()), 4) for s, c in acc['retake_routes'].items()},
        },
        'tr': {
            'earlyShape': {k: pct(v, sum(acc['tr_shape_early'].values())) for k, v in acc['tr_shape_early'].most_common()},
            'earlyShapeByBuy': {b: {k: pct(v, sum(c.values())) for k, v in c.most_common()} for b, c in acc['tr_shape_by_buy'].items()},
            'earlyPresence': {z: top_counts(c, sum(c.values()), 6) for z, c in acc['tr_places_early'].items() if z in ('A', 'M', 'B')},
            'plantSite': {k: pct(v, sum(acc['plant_site'].values())) for k, v in acc['plant_site'].most_common()},
            'plantRate': pct(sum(acc['plant_site'].values()), n),
            'plantTimeSec': {s: quantiles(v) for s, v in acc['plant_time'].items()},
            'tempo': {k: pct(v, sum(acc['tr_tempo'].values())) for k, v in acc['tr_tempo'].most_common()},
            'tempoByBuy': {b: {k: pct(v, sum(c.values())) for k, v in c.most_common()} for b, c in acc['tr_tempo_by_buy'].items()},
            'entryRoutes': {s: top_counts(c, sum(c.values()), 6) for s, c in acc['tr_entry_routes'].items()},
            'executeUtility': {s: top_counts(c, sum(c.values()), 10) for s, c in acc['tr_exec_util'].items()},
            'utilityCombos': {s: top_counts(c, sum(c.values()), 5) for s, c in acc['tr_util_combos'].items()},
            'utilityOrigin': {k: c.most_common(1)[0][0] for k, c in acc['util_origin'].items() if sum(c.values()) >= 20},
        },
        'utility': {
            'perRound': {side: {k: r2(v / n) for k, v in c.items()} for side, c in acc['util_by_side'].items()},
            'throwTimeSec': {k: quantiles(v, (0.25, 0.5, 0.75)) for k, v in acc['util_timing'].items()},
        },
        'combat': {
            'firstContactSec': quantiles(acc['first_contact']),
            'firstContactZone': {k: pct(v, sum(acc['first_contact_zone'].values())) for k, v in acc['first_contact_zone'].most_common()},
            'openingKillWinner': {k: pct(v, sum(acc['opening_winner'].values())) for k, v in acc['opening_winner'].most_common()},
            'duelDistanceM': {k: quantiles(v, (0.25, 0.5, 0.75)) for k, v in acc['duel_dist'].items()},
            'headshotRate': {k: pct(v[1], v[0]) for k, v in acc['hs'].items()},
            'tradeRate': {k: pct(v[1], v[0]) for k, v in acc['trade'].items()},
            'tradeTimeSec': quantiles(acc['trade_time'], (0.25, 0.5, 0.75)),
            'killsByVictimZone': dict(acc['kill_zone'].most_common()),
            'killsPerRound': quantiles(acc['kills_per_round'], (0.25, 0.5, 0.75)),
        },
    }
    return res


# ---------------------------------------------------------------------------
# Fonte 2: .dem reais com demoparser2
# ---------------------------------------------------------------------------
def mine_dem(path: str) -> dict:
    import numpy as np
    from demoparser2 import DemoParser

    p = DemoParser(path)
    header = p.parse_header()
    map_name = header.get('map_name')
    tick_rate = 64
    freeze = sorted(int(t) for t in p.parse_event('round_freeze_end').tick.tolist())
    ends = p.parse_event('round_end')
    ends = ends[ends.winner.notna()]
    end_ticks = sorted(int(t) for t in ends.tick.tolist())

    rounds = []
    for f in freeze:
        later = [e for e in end_ticks if e > f]
        if not later:
            continue
        e = later[0]
        if (e - f) / tick_rate < 15:
            continue
        rounds.append((f, e))
    # dedup
    rounds = sorted(set(rounds))

    props = ['X', 'Y', 'Z', 'yaw', 'pitch', 'last_place_name', 'team_num', 'is_alive', 'ducking', 'active_weapon_name']
    deaths = p.parse_event('player_death', other=['total_rounds_played'])
    hurts = p.parse_event('player_hurt')
    fires = p.parse_event('weapon_fire')
    plants = p.parse_event('bomb_planted')

    # ticks de amostra: 1 s durante o round + ticks de morte, dano e disparo
    sample = []
    for f, e in rounds:
        sample.extend(range(f, e + 1, tick_rate))
    fire_ticks = set(int(t) for t in fires.tick.tolist())
    ev_ticks = set(int(t) for t in deaths.tick.tolist()) | fire_ticks | {t - 2 for t in fire_ticks}
    want = sorted(set(sample) | ev_ticks)
    ticks = p.parse_ticks(props, ticks=want)
    ticks = ticks[ticks.steamid.notna()]
    by_tick = {int(t): g for t, g in ticks.groupby('tick')}

    def in_round(t):
        for i, (f, e) in enumerate(rounds):
            if f <= t <= e:
                return i
        return None

    zone = zone_fn(map_name, {}) if map_name in ZONE_OF else (lambda pl, x=None, y=None: None)

    tele = {
        'file': os.path.basename(path), 'map': map_name, 'patch': header.get('patch_version'), 'server': header.get('server_name'),
        'rounds': len(rounds), 'players': sorted(set(str(n) for n in ticks.name.dropna().unique())),
    }
    # ângulos por zona e lado (amostras de 1 s, vivos)
    pitch_zone = defaultdict(list)
    yaw_rate = []
    duck_zone = defaultdict(lambda: [0, 0])
    ct_setup = Counter()
    prev = {}
    for t in sorted(sample):
        ri = in_round(t)
        g = by_tick.get(t)
        if ri is None or g is None:
            continue
        f = rounds[ri][0]
        sec = (t - f) / tick_rate
        cts = Counter()
        for r in g.itertuples():
            if not r.is_alive or r.team_num not in (2, 3):
                prev.pop(r.steamid, None)
                continue
            side = 'ct' if r.team_num == 3 else 't'
            z = zone(r.last_place_name or '', r.X, r.Y) or '?'
            if r.pitch == r.pitch:
                pitch_zone[f'{side}:{z}'].append(float(r.pitch))
            d = duck_zone[f'{side}:{z}']
            d[0] += 1
            d[1] += 1 if bool(r.ducking) else 0
            pv = prev.get(r.steamid)
            if pv and pv[0] == ri and t - pv[1] == tick_rate and r.yaw == r.yaw:
                dy = abs((float(r.yaw) - pv[2] + 180) % 360 - 180)
                yaw_rate.append(dy)
            prev[r.steamid] = (ri, t, float(r.yaw) if r.yaw == r.yaw else 0.0)
            if side == 'ct' and 15 <= sec <= 25 and z != '?':
                cts[z] += 1
        if sum(cts.values()) == 5 and 19 <= sec < 20:
            ct_setup[setup_label(cts)] += 1

    # disparos: velocidade e agachado no momento do tiro (counter-strafe)
    gun_fire = fires[~fires.weapon.str.contains('knife|grenade|flashbang|molotov|incgrenade|decoy|c4|taser', na=False)]
    fire_speed = []
    fire_duck = [0, 0]
    fire_pitch = []
    for r in gun_fire.itertuples():
        if in_round(int(r.tick)) is None:
            continue
        g = by_tick.get(int(r.tick))
        if g is None:
            continue
        row = g[g.steamid.astype(str) == str(r.user_steamid)]
        if row.empty:
            continue
        row = row.iloc[0]
        if not bool(row.is_alive):
            continue
        g0 = by_tick.get(int(r.tick) - 2)
        if g0 is not None:
            prev_row = g0[g0.steamid.astype(str) == str(r.user_steamid)]
            if not prev_row.empty:
                p0 = prev_row.iloc[0]
                fire_speed.append(math.hypot(float(row.X) - float(p0.X), float(row.Y) - float(p0.Y)) * tick_rate / 2)
        fire_duck[0] += 1
        fire_duck[1] += 1 if bool(row.ducking) else 0
        if row.pitch == row.pitch:
            fire_pitch.append(float(row.pitch))

    # reação: do primeiro dano que o assassino causa na vítima até a morte (mesmo duelo), e tempo de mira->? 
    reaction = []
    hurt_by_pair = defaultdict(list)
    for h in hurts.itertuples():
        if h.attacker_steamid and str(h.attacker_steamid) != str(h.user_steamid):
            hurt_by_pair[(str(h.attacker_steamid), str(h.user_steamid))].append(int(h.tick))
    hs = [0, 0]
    dists = []
    kill_duck = [0, 0]
    death_ticks = sorted(int(t) for t in deaths.tick.tolist())
    trade_delay = []
    kills_list = []
    for d in deaths.sort_values('tick').itertuples():
        t = int(d.tick)
        ri = in_round(t)
        if ri is None or not d.attacker_steamid or str(d.attacker_steamid) == str(d.user_steamid):
            continue
        hits = [h for h in hurt_by_pair.get((str(d.attacker_steamid), str(d.user_steamid)), []) if h <= t and t - h <= 10 * tick_rate]
        if hits:
            reaction.append((t - min(hits)) / tick_rate)
        hs[0] += 1
        hs[1] += 1 if bool(d.headshot) else 0
        if d.distance == d.distance:
            dists.append(float(d.distance))
        g = by_tick.get(t)
        if g is not None:
            row = g[g.steamid.astype(str) == str(d.attacker_steamid)]
            if not row.empty:
                kill_duck[0] += 1
                kill_duck[1] += 1 if bool(row.iloc[0].ducking) else 0
        kills_list.append((ri, t, str(d.attacker_steamid), str(d.user_steamid)))
    # trade: morte do assassino logo depois
    for i, (ri, t, att, vic) in enumerate(kills_list):
        for rj, t2, att2, vic2 in kills_list[i + 1:]:
            if t2 - t > 5 * tick_rate:
                break
            if vic2 == att:
                trade_delay.append((t2 - t) / tick_rate)
                break

    tele.update({
        'ctSetups': dict(ct_setup.most_common(8)),
        'pitchByZoneSide': {k: quantiles(v, (0.25, 0.5, 0.75), 1) for k, v in pitch_zone.items() if len(v) >= 20},
        'yawChangePerSecDeg': quantiles(yaw_rate, (0.25, 0.5, 0.75, 0.9), 1),
        'duckShareByZoneSide': {k: pct(v[1], v[0]) for k, v in duck_zone.items() if v[0] >= 20},
        'shotsFired': len(fire_speed),
        'speedAtShotUps': quantiles(fire_speed, (0.25, 0.5, 0.75, 0.9), 1),
        'counterStrafeShare': pct(sum(1 for v in fire_speed if v < 80), len(fire_speed)),
        'stillShare': pct(sum(1 for v in fire_speed if v < 15), len(fire_speed)),
        'duckAtShotShare': pct(fire_duck[1], fire_duck[0]),
        'pitchAtShotDeg': quantiles(fire_pitch, (0.25, 0.5, 0.75), 1),
        'kills': hs[0],
        'headshotRate': pct(hs[1], hs[0]),
        'killDistanceM': quantiles(dists, (0.25, 0.5, 0.75)),  # player_death.distance vem em polegadas? ver nota
        'killDistanceRaw': quantiles(dists, (0.25, 0.5, 0.75), 1),
        'duckAtKillShare': pct(kill_duck[1], kill_duck[0]),
        'timeToKillSec': quantiles(reaction, (0.25, 0.5, 0.75, 0.9), 2),
        'tradeDelaySec': quantiles(trade_delay, (0.25, 0.5, 0.75), 2),
        'plants': int(len(plants)),
    })
    return tele


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    c = sub.add_parser('clean'); c.add_argument('--clean-dir', required=True); c.add_argument('--out', required=True)
    d = sub.add_parser('dem'); d.add_argument('--dem', required=True, nargs='+'); d.add_argument('--out-dir', required=True)
    a = ap.parse_args()
    if a.cmd == 'clean':
        res = mine_clean(a.clean_dir)
        os.makedirs(os.path.dirname(a.out) or '.', exist_ok=True)
        json.dump(res, open(a.out, 'w'), ensure_ascii=False, separators=(',', ':'))
        for m, v in res['maps'].items():
            print(m, 'demos', v['demos'], 'rounds', v['rounds'])
    else:
        os.makedirs(a.out_dir, exist_ok=True)
        for f in a.dem:
            res = mine_dem(f)
            out = os.path.join(a.out_dir, os.path.basename(f).replace('.dem', '') + '.json')
            json.dump(res, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
            print(res['file'], res['map'], 'rounds', res['rounds'], 'kills', res['kills'], '->', out)


if __name__ == '__main__':
    main()
