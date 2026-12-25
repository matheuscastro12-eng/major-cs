// Quem é quem: acha na estatística do bo3.gg a pessoa por trás de um apelido da lista da Valve. Usado por v3-circuit.mts e
// por v3-ratings.mts, para a nota e a ficha falarem da mesma pessoa quando dois jogadores têm o mesmo apelido.
export interface Person {
  bo3: number | null; nick: string; name?: string | null; country?: string | null; born?: string | null; age?: number | null; team?: number | null; role: string;
  roles?: { awp?: number; tEntry?: number; tLurk?: number; tTrade?: number; ctAnchor?: number } | null;
  s?: { rounds: number; rating: number; kpr: number; apr: number; adr: number; fkpr: number; tkpr: number; utilpr: number; hsk: number } | null;
  t1?: { rounds: number; rating: number; kpr: number; adr: number } | null;
  smp?: { rounds: number; kast: number } | null;
}
export interface Stats {
  players: Record<string, Person>;
  teams: Record<string, { name: string; coaches?: { nick: string }[] }>;
}

const LOOKS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', $: 's', '!': 'i' };
/** "f1chper" e "fichper" são o mesmo apelido escrito de dois jeitos. */
const plain = (nick: string) => nick.toLowerCase().replace(/[0-9$!]/g, (c) => LOOKS[c] ?? c).replace(/[^a-z]/g, '').replace(/[ly]/g, 'i');

/** Chave da pessoa na estatística, com o time e os companheiros desempatando os xarás. */
export function peopleFinder({ players, teams }: Stats) {
  const byNick = new Map<string, string[]>(), byLook = new Map<string, string[]>(), idsOf = new Map<string, number[]>();
  const put = <K, V>(map: Map<K, V[]>, key: K, value: V) => void map.set(key, [...(map.get(key) ?? []), value]);
  for (const [key, p] of Object.entries(players)) { put(byNick, p.nick.toLowerCase(), key); put(byLook, plain(p.nick), key); }
  for (const [id, t] of Object.entries(teams)) put(idsOf, t.name.toLowerCase(), Number(id));
  return (nick: string, team: string, mates: string[]): string | null => {
    const own = idsOf.get(team.toLowerCase()) ?? [];
    const near = new Map<number, number>();
    for (const m of mates) for (const key of byNick.get(m.toLowerCase()) ?? []) { const t = players[key].team; if (t) near.set(t, (near.get(t) ?? 0) + 1); }
    const exact = byNick.get(nick.toLowerCase());
    const found = exact ?? (plain(nick).length >= 3 ? byLook.get(plain(nick)) ?? [] : []);
    const score = (key: string) => {
      const p = players[key], t = p.team ?? -1;
      return (own.includes(t) ? 2e6 : 0) + ((near.get(t) ?? 0) >= 2 ? 1e6 : 0) + (p.s?.rounds ?? 0);
    };
    const [best] = [...found].sort((a, b) => score(b) - score(a));
    // Apelido só parecido vale quando a pessoa joga mesmo nesse time.
    return best && (exact || score(best) >= 1e6) ? best : null;
  };
}
