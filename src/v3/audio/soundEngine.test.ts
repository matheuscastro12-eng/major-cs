import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Engine = typeof import('./soundEngine.ts');

/** Gravação de mentira: guarda de que arquivo veio. */
interface Started { id: string; gain: number; rate: number; at: number; loop: boolean; category: string }

const store = new Map<string, string>();
let started: Started[] = [];
let oscillators = 0;
let gains: { gain: { value: number } }[] = [];
let contexts: Context[] = [];
/** Gravações que começaram e ainda não terminaram. Com `endAtOnce`, cada uma termina logo depois de começar. */
let playing: Node[] = [];
let endAtOnce = true;
let disconnects = 0;
/** Formatos que o navegador de mentira não abre. */
let unreadable: string[] = [];

/** O relógio do som anda um segundo: a mesma gravação pode tocar de novo. */
const tick = () => contexts.forEach((c) => { c.currentTime += 1; });

class Param {
  value = 1;
  setValueAtTime = () => undefined;
  linearRampToValueAtTime = () => undefined;
  exponentialRampToValueAtTime = () => undefined;
  cancelScheduledValues = () => undefined;
  setTargetAtTime = (v: number) => { this.value = v; };
}

class Node {
  gain = new Param(); frequency = new Param(); Q = new Param(); playbackRate = new Param();
  buffer: { id?: string } | null = null;
  loop = false;
  next: Node[] = [];
  onended: (() => void) | null = null;
  loopStart = 0; loopEnd = 0;
  connect(to: Node) { this.next.push(to); return to; }
  disconnect = () => { disconnects++; };
  stop = () => undefined;
  end() { playing = playing.filter((n) => n !== this); this.onended?.(); }
  start(at: number) {
    // Do som até a saída: o ganho dele é o primeiro nó de ganho depois do filtro, e a categoria é a entrada no volume geral.
    const env = this.next[0]?.next[0];
    const path: Node[] = [];
    for (let n: Node | undefined = env; n; n = n.next[0]) path.push(n);
    const bus = path.find((n) => n.next[0] === gains[0]);
    started.push({ id: this.buffer?.id ?? 'ruído', gain: env?.gain.value ?? 0, rate: this.playbackRate.value, at, loop: this.loop, category: bus === gains[1] ? 'interface' : bus === gains[2] ? 'match' : '?' });
    playing.push(this);
    if (endAtOnce && !this.loop) this.end();
  }
}

class Context {
  constructor() { contexts.push(this); }
  currentTime = 1; sampleRate = 100; state = 'running'; destination = new Node();
  createGain = () => { const n = new Node(); gains.push(n); return n; };
  createBiquadFilter = () => new Node();
  createConvolver = () => new Node();
  createBufferSource = () => new Node();
  createOscillator = () => { oscillators++; return new Node(); };
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  decodeAudioData = async (data: ArrayBuffer) => {
    const [id, ext] = new TextDecoder().decode(data).split('.');
    if (unreadable.includes(ext)) throw new Error(`não abre ${ext}`);
    return { id, duration: 13 };
  };
}

/** Motor novo a cada teste: ele guarda contexto e gravações no módulo. */
async function engine(serve?: (id: string) => boolean): Promise<Engine> {
  vi.resetModules();
  vi.stubGlobal('AudioContext', Context);
  vi.stubGlobal('window', { location: { protocol: 'https:' } });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const [, id, ext] = /audio\/sfx\/(\w+)\.(ogg|mp3)/.exec(url)!;
    return { ok: serve?.(id) ?? true, headers: new Headers({ 'content-type': `audio/${ext}` }), arrayBuffer: async () => new TextEncoder().encode(`${id}.${ext}`).buffer };
  }));
  return import('./soundEngine.ts');
}

const settle = () => new Promise((done) => setTimeout(done, 0));

/** Motor com as gravações já carregadas: um clique e a partida aberta. */
async function loaded(serve?: (id: string) => boolean): Promise<Engine> {
  const audio = await engine(serve);
  audio.playUiTick();
  audio.preloadMatchAudio();
  await settle();
  tick();
  started = [];
  return audio;
}

function playEverything(audio: Engine): void {
  const calls: (() => void)[] = [
    audio.playUiTick, audio.playWhiteboardClick, audio.playMapBan, audio.playMapDecided, audio.playWipe, audio.playPhoneRing, audio.playRadio,
    ...(['good', 'bad', 'flat', 'wait'] as const).map((turn) => () => audio.playCallTurn(turn)),
    ...['BASE', 'MAJOR FOIL', 'desconhecida'].map((rarity) => () => audio.playPackReveal(rarity)),
    audio.playRoundStart, () => audio.playRoundEnd(true), () => audio.playRoundEnd(false), () => audio.playKillDink(true), () => audio.playKillDink(false),
    () => audio.playClimax(true), audio.playSlowIn, () => audio.playC4Beep(10), () => audio.playCrowdRoar(0.3), () => audio.playCrowdRoar(1),
    audio.playReload, () => audio.playSmokePop(), () => audio.playMolotov(), () => audio.playFlashbang(1), () => audio.playHeartbeat(1), () => audio.playExplosion(),
    () => audio.playFootstep(), () => audio.playImpact(), () => audio.playImpact(0, true),
    ...(Object.keys(audio.SHOT_SOUNDS) as (keyof Engine['SHOT_SOUNDS'])[]).flatMap((gun) => [() => audio.playWeaponShot(gun), () => audio.playWeaponShot(gun, 0.8)]),
    () => audio.startArenaAmbience('rio', 15000), () => audio.reactArena('ACE', 15000), () => audio.setArenaStakes(1), () => audio.setArenaTension(1), () => audio.setArenaHush(true),
    () => audio.setMuffled(true), () => audio.setMuffled(false),
    () => audio.playCasterCue({ id: 'x', text: 'fala', hype: 'HIGH', at: 0 }),
  ];
  for (const call of calls) {
    call();
    tick();
  }
}

beforeEach(() => {
  store.clear(); started = []; gains = []; oscillators = 0; contexts = []; playing = []; endAtOnce = true; disconnects = 0; unreadable = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

describe('catálogo de gravações', () => {
  it('lista exatamente os arquivos de public/audio/sfx', async () => {
    const { SFX_FILES } = await engine();
    const disk = readdirSync('public/audio/sfx').filter((f) => !/^(README\.md|CREDITS\.txt)$/.test(f));
    // Cada som em ogg, e o mesmo em mp3 para Safari e iOS.
    expect([...SFX_FILES].flatMap((id) => [`${id}.ogg`, `${id}.mp3`]).sort()).toEqual(disk.sort());
  });

  it('pede cada arquivo uma vez só', async () => {
    const audio = await loaded();
    audio.playRadio();
    audio.preloadMatchAudio();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(audio.SFX_FILES.length);
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/audio\/sfx\/ui_tick\.ogg/));
  });
});

describe('formato do arquivo', () => {
  it('gravação que venha em gzip sem Content-Encoding toca do mesmo jeito', async () => {
    const audio = await engine();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(gzipSync(/(\w+)\.ogg/.exec(url)![1]), { headers: { 'content-type': 'audio/ogg' } })));
    audio.playUiTick();
    await vi.waitFor(() => {
      audio.playUiTick();
      expect(started[0]?.id).toBe('ui_tick');
    });
  });
});

describe('launcher', () => {
  it('no macOS e no Linux a página é tauri:, e as gravações carregam do mesmo jeito', async () => {
    const audio = await engine();
    vi.stubGlobal('window', { location: { protocol: 'tauri:' } });
    audio.playUiTick();
    await settle();
    audio.playUiTick();
    expect(started.map((s) => s.id)).toEqual(['ui_tick']);
  });
});

describe('sem som sintetizado', () => {
  it('no código, oscilador e ruído só existem na parte do karaokê', () => {
    const code = readFileSync('src/v3/audio/soundEngine.ts', 'utf8');
    const from = code.indexOf('// ─── Karaokê'), to = code.indexOf('// ─── Disparos');
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    expect(code.slice(0, from) + code.slice(to)).not.toMatch(/createOscillator|\btone\(|\bburst\(|\bnoise\b|chantNote|grooveStep/);
  });

  it('enquanto carrega, tudo fica em silêncio', async () => {
    const audio = await engine();
    playEverything(audio);
    expect(started).toEqual([]);
    expect(oscillators).toBe(0);
    audio.stopBroadcastAudio();
  });

  it('se os arquivos falham, tudo fica em silêncio', async () => {
    const audio = await loaded(() => false);
    playEverything(audio);
    await settle();
    expect(started).toEqual([]);
    expect(oscillators).toBe(0);
  });

  it('com tudo carregado, só toca gravação', async () => {
    const audio = await loaded();
    playEverything(audio);
    await settle();
    expect(oscillators).toBe(0);
    expect(started.length).toBeGreaterThan(50);
    expect(started.filter((s) => !(audio.SFX_FILES as readonly string[]).includes(s.id))).toEqual([]);
    expect(started.every((s) => s.rate > 0 && Number.isFinite(s.at))).toBe(true);
  });

  it('a música do karaokê continua sintetizada', async () => {
    const audio = await loaded();
    const stop = audio.playSong({ bpm: 120, length: 4, root: 220, chords: [0, 5], chorus: [1], notes: [{ at: 0, lane: 0, pitch: 0 }] }, () => 0);
    stop();
    expect(oscillators).toBeGreaterThan(0);
  });

  it('sem AudioContext nada quebra', async () => {
    const audio = await engine();
    vi.stubGlobal('AudioContext', undefined);
    expect(() => { playEverything(audio); audio.setCategoryVolume('match', 0.5); audio.stopBroadcastAudio(); }).not.toThrow();
  });
});

describe('qual gravação toca', () => {
  it('cada arma tem a sua, de perto', async () => {
    const audio = await loaded();
    const near = (gun: keyof Engine['SHOT_SOUNDS']) => { started = []; tick(); audio.playWeaponShot(gun); return started.map((s) => s.id); };
    expect(Object.fromEntries((Object.keys(audio.SHOT_SOUNDS) as (keyof Engine['SHOT_SOUNDS'])[]).map((gun) => [gun, near(gun)]))).toEqual({
      'AK-47': ['shot_ak47'], M4A4: ['shot_rifle'], FAMAS: ['shot_rifle_b'], Galil: ['shot_rifle_b'], 'M4A1-S': ['shot_silenced_b'], 'USP-S': ['shot_silenced'],
      'Glock-18': ['shot_glock'], 'Desert Eagle': ['shot_deagle'], MP9: ['shot_smg'], 'SSG 08': ['shot_scout', 'bolt_cycle'], AWP: ['awp_fire', 'bolt_cycle'], KNIFE: ['shot_knife'],
    });
  });

  it('de longe os rifles viram a rajada distante; as silenciadas, não', async () => {
    const audio = await loaded();
    for (const gun of ['AK-47', 'M4A4', 'FAMAS', 'Galil', 'Desert Eagle', 'SSG 08', 'USP-S', 'M4A1-S', 'MP9', 'Glock-18', 'AWP', 'KNIFE'] as const) {
      audio.playWeaponShot(gun, 0.6);
      tick();
    }
    expect(started.map((s) => s.id)).toEqual([...Array(6).fill('ak47_distant_b'), 'shot_silenced', 'shot_silenced_b', 'shot_smg', 'shot_glock', 'awp_fire', 'shot_knife']);
  });

  it('o atraso do tiro vale para o ferrolho, e longe toca mais baixo', async () => {
    const audio = await loaded();
    audio.playWeaponShot('AWP', 0, 2);
    audio.playWeaponShot('AWP', 0.9);
    const [shot, bolt, far] = started;
    expect(shot.at).toBe(contexts[0].currentTime + 2);
    expect(bolt.at).toBeGreaterThan(shot.at);
    expect(far.gain).toBeLessThan(shot.gain);
  });

  it('a C4 aperta no fim, a torcida comemora no auge e só a flash em cheio zune', async () => {
    const audio = await loaded();
    audio.playC4Beep(40); tick(); audio.playC4Beep(1);
    expect(started[1].rate).toBeGreaterThan(started[0].rate);
    expect(started[1].gain).toBeGreaterThan(started[0].gain);
    started = [];
    audio.playCrowdRoar(0.3); audio.playCrowdRoar(0.9); audio.playFlashbang(0.2); tick(); audio.playFlashbang(1);
    expect(started.map((s) => s.id)).toEqual(['crowd_roar', 'crowd_cheer', 'flashbang', 'flashbang', 'flashbang_ring']);
  });
});

describe('ambiência da arena', () => {
  it('espera a gravação chegar e toca em volta contínua', async () => {
    const audio = await engine();
    audio.startArenaAmbience('rio', 15000);
    expect(started).toEqual([]);
    await settle();
    expect(started).toMatchObject([{ id: 'arena_ambience', loop: true }]);
  });

  it('quem saiu antes de carregar não ouve nada, e religar o som não toca em dobro', async () => {
    const audio = await engine();
    audio.startArenaAmbience('rio', 15000);
    audio.stopArenaAmbience();
    await settle();
    expect(started).toEqual([]);
    audio.startArenaAmbience('rio', 15000);
    audio.setMuted(true); audio.setMuted(false);
    await settle();
    expect(started).toHaveLength(1);
  });
});

describe('estúdio sem público', () => {
  it('não tem som de torcida', async () => {
    const audio = await loaded();
    const before = gains.length;
    audio.startArenaAmbience('bootcamp', 0);
    await settle();
    // O último ganho criado é o da gravação de fundo.
    expect(gains.length).toBeGreaterThan(before);
    expect(gains.at(-1)!.gain.value).toBe(0);
  });
});

describe('volume', () => {
  it('cada som sai pela sua categoria', async () => {
    const audio = await loaded();
    playEverything(audio);
    // O fundo da arena passa por mais nós; o resto liga direto na categoria.
    expect(started.filter((s) => s.category !== audio.sfxCategory(s.id as Parameters<Engine['sfxCategory']>[0]))).toEqual([]);
    expect(audio.sfxCategory('map_ban')).toBe('interface');
    expect(audio.sfxCategory('radio_click')).toBe('match');
    audio.stopBroadcastAudio();
  });

  it('por categoria, multiplica o geral, fica entre 0 e 1 e é lembrado', async () => {
    const audio = await loaded();
    const [master, ui, match] = gains;
    audio.setVolume(0.5);
    audio.setCategoryVolume('interface', 0.2);
    audio.setCategoryVolume('match', 7);
    expect([audio.getVolume(), audio.getCategoryVolume('interface'), audio.getCategoryVolume('match')]).toEqual([0.5, 0.2, 1]);
    expect([master.gain.value, ui.gain.value, match.gain.value]).toEqual([0.25, 0.2, 1]);
    const again = await engine();
    expect([again.getVolume(), again.getCategoryVolume('interface'), again.getCategoryVolume('match')]).toEqual([0.5, 0.2, 1]);
  });

  it('valor estragado no navegador volta para o máximo', async () => {
    store.set('rtm-v3-volume-match', 'abc');
    expect((await engine()).getCategoryVolume('match')).toBe(1);
  });

  it('mudo zera o geral e não toca nada novo; ligar devolve o volume', async () => {
    const audio = await loaded();
    audio.setVolume(0.6);
    audio.setMuted(true);
    expect(gains[0].gain.value).toBe(0);
    audio.playRoundStart();
    expect(started).toEqual([]);
    audio.setMuted(false);
    expect(gains[0].gain.value).toBeCloseTo(0.3);
  });
});

describe('carregamento em duas fases', () => {
  const asked = () => vi.mocked(fetch).mock.calls.map(([url]) => /sfx\/(\w+)\./.exec(String(url))![1]);
  const MENU = ['ui_tick', 'whiteboard_click', 'map_ban', 'map_decided', 'wipe', 'phone_ring', 'call_good', 'call_bad', 'call_flat', 'pack_reveal'];

  it('o primeiro clique baixa só os sons de menu; a partida baixa o resto', async () => {
    const audio = await engine();
    audio.playUiTick();
    await settle();
    expect(asked().sort()).toEqual([...MENU].sort());
    expect(asked().every((id) => audio.sfxCategory(id as Parameters<Engine['sfxCategory']>[0]) === 'interface')).toBe(true);
    audio.preloadMatchAudio();
    await settle();
    expect(asked().sort()).toEqual([...audio.SFX_FILES].sort());
  });

  it('partida aberta antes de haver som: marca, e baixa tudo no primeiro clique', async () => {
    const audio = await engine();
    audio.preloadMatchAudio();
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    audio.playUiTick();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(audio.SFX_FILES.length);
  });

  it('som da partida pedido antes do preload: fica em silêncio, baixa na hora e toca da próxima vez', async () => {
    const audio = await engine();
    audio.playUiTick();
    await settle();
    audio.playReload();
    expect(started).toEqual([]);
    expect(asked()).toContain('reload');
    await settle();
    tick();
    audio.playReload();
    expect(started.map((s) => s.id)).toEqual(['reload']);
  });

  it('nunca mais de 5 downloads ao mesmo tempo, e o pedido urgente passa na frente', async () => {
    const audio = await engine();
    let flying = 0, most = 0;
    const order: string[] = [];
    const fetchOne = vi.fn(async (url: string) => {
      const [, id, ext] = /audio\/sfx\/(\w+)\.(ogg|mp3)/.exec(url)!;
      order.push(id);
      most = Math.max(most, ++flying);
      await new Promise((done) => setTimeout(done, 2));
      flying--;
      return { ok: true, headers: new Headers(), arrayBuffer: async () => new TextEncoder().encode(`${id}.${ext}`).buffer };
    });
    vi.stubGlobal('fetch', fetchOne);
    audio.playUiTick();
    audio.preloadMatchAudio();
    audio.playWeaponShot('AWP');
    await vi.waitFor(() => expect(fetchOne).toHaveBeenCalledTimes(audio.SFX_FILES.length));
    expect(most).toBe(5);
    // Os de menu saem primeiro; o tiro pedido no meio passa na frente do resto da partida.
    expect(order.indexOf('awp_fire')).toBeLessThan(order.indexOf('round_start'));
    expect(order.slice(0, 5).every((id) => MENU.includes(id))).toBe(true);
  });
});

describe('Safari e iOS', () => {
  it('navegador que não toca Vorbis pede mp3 desde o começo', async () => {
    vi.stubGlobal('Audio', class { canPlayType = (type: string) => (type.includes('ogg') ? '' : 'maybe'); });
    const audio = await loaded();
    expect(audio.sfxFormat()).toBe('mp3');
    expect(vi.mocked(fetch).mock.calls.every(([url]) => String(url).endsWith('.mp3'))).toBe(true);
    audio.playUiTick();
    expect(started.map((s) => s.id)).toEqual(['ui_tick']);
  });

  it('Chrome e Firefox ficam no ogg', async () => {
    vi.stubGlobal('Audio', class { canPlayType = () => 'probably'; });
    const audio = await loaded();
    expect(audio.sfxFormat()).toBe('ogg');
    expect(vi.mocked(fetch).mock.calls.every(([url]) => String(url).endsWith('.ogg'))).toBe(true);
  });

  it('ogg que baixa e não abre: cai para o mp3, e o resto já vem em mp3', async () => {
    unreadable = ['ogg'];
    const audio = await loaded();
    expect(audio.sfxFormat()).toBe('mp3');
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    // Só os primeiros, que já estavam no ar, tentaram o ogg.
    expect(urls.filter((u) => u.endsWith('.ogg')).length).toBeLessThanOrEqual(5);
    expect(urls.filter((u) => u.endsWith('.mp3')).length).toBe(audio.SFX_FILES.length);
    playEverything(audio);
    expect(new Set(started.map((s) => s.id)).size).toBeGreaterThan(30);
  });

  it('Safari antigo, que só responde decodeAudioData pelo callback, também toca', async () => {
    vi.stubGlobal('AudioContext', class extends Context {
      decodeAudioData = ((data: ArrayBuffer, ok: (b: unknown) => void) => {
        ok({ id: new TextDecoder().decode(data).split('.')[0], duration: 13 });
      }) as unknown as Context['decodeAudioData'];
    });
    const audio = await import('./soundEngine.ts');
    audio.playUiTick();
    await settle();
    tick();
    audio.playUiTick();
    expect(started.map((s) => s.id)).toEqual(['ui_tick']);
  });
});

describe('vozes', () => {
  it(`no máximo 20 gravações ao mesmo tempo; quando uma acaba, a vaga volta e os nós são soltos`, async () => {
    const audio = await loaded();
    endAtOnce = false;
    // Passos em sequência rápida: cada um 50 ms depois do outro, todos ainda tocando.
    for (let i = 0; i < 30; i++) {
      audio.playFootstep();
      contexts[0].currentTime += 0.05;
    }
    expect(audio.MAX_VOICES).toBe(20);
    expect(started).toHaveLength(20);
    expect(audio.activeVoices()).toBe(20);
    const before = disconnects;
    playing[0].end();
    expect(audio.activeVoices()).toBe(19);
    // Fonte, filtro e ganho.
    expect(disconnects - before).toBe(3);
    audio.playFootstep();
    expect(started).toHaveLength(21);
    playing.slice().forEach((n) => n.end());
    expect(audio.activeVoices()).toBe(0);
  });

  it('a torcida em volta não ocupa vaga, e voz cujo fim nunca veio sai depois do tempo dela', async () => {
    const audio = await loaded();
    endAtOnce = false;
    for (let i = 0; i < 25; i++) {
      audio.playKillDink(false);
      contexts[0].currentTime += 0.05;
    }
    audio.startArenaAmbience('rio', 15000);
    await settle();
    expect(started.filter((s) => s.loop).map((s) => s.id)).toEqual(['arena_ambience']);
    expect(audio.activeVoices()).toBe(20);
    // O contexto andou bem além do fim de todas (13 s cada): a próxima entra.
    contexts[0].currentTime += 60;
    audio.playKillDink(true);
    expect(started.at(-1)!.id).toBe('kill_headshot');
    expect(audio.activeVoices()).toBe(1);
  });

  it('a mesma gravação duas vezes no mesmo instante toca uma vez só; outra gravação, ou um tiro atrasado, toca', async () => {
    const audio = await loaded();
    audio.playWeaponShot('AK-47');
    audio.playWeaponShot('AK-47');
    audio.playWeaponShot('M4A4');
    audio.playWeaponShot('AK-47', 0, 0.2);
    expect(started.map((s) => s.id)).toEqual(['shot_ak47', 'shot_rifle', 'shot_ak47']);
    contexts[0].currentTime += audio.SAME_SFX_GAP_S / 2;
    audio.playWeaponShot('M4A4');
    contexts[0].currentTime += audio.SAME_SFX_GAP_S;
    audio.playWeaponShot('M4A4');
    expect(started.map((s) => s.id)).toEqual(['shot_ak47', 'shot_rifle', 'shot_ak47', 'shot_rifle']);
  });

  it('a volta da torcida pula as pontas da gravação', async () => {
    const audio = await loaded();
    endAtOnce = false;
    audio.startArenaAmbience('rio', 15000);
    await settle();
    const loop = playing.find((n) => n.loop)!;
    expect([loop.loopStart, loop.loopEnd]).toEqual([0.05, 12.95]);
  });
});
