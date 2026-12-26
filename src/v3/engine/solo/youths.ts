// O quinteto da base de cada clube: cinco jovens fictícios, os mesmos a temporada inteira. Na virada saem dois ou três e entram outros.
// Nada vai para o save: o clube, a temporada e a semente da carreira dizem quem são.
import { ALL_CLUBS, buildPlayer, PLAYER_ROLES, REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import { makeRng, shuffle } from '../../../engine/rng.ts';

/** Radicais de nick, todos inventados: lugar, comida, bicho e coisa de cada região. */
const STEMS: Record<RegionId, string> = {
  'BR/SA': 'jatoba guara tapioca cuica baru pitanga umbu cajá ipe siri curio bacuri cupua quindim paçoca graviola jacuma mandaca farofa tatui sabia moqueca araca buriti jeriva caqui cambuci marola caju tainha garoa beiju coxilha xaxim mingau tucum capiba ararat urucum sagu cocar aipim jambu quilha rapadu tereré',
  EU: 'fjell tundra brolin kvist skog lumen brisa vento lugo porto norde alpen isar neckar lahn oder wisla bryza sokol jasny morava vltava zlato karst duna tisza mures brasov danub ardeal bosfor ege yildiz deniz toros kaya poyraz loire garon mistral cevenn breton ebro duero tajuña sierra cardo soren aalto suomi kaarna lumi halla revontu birk ravn strand klint bolge havn vik fjord tarn moss heath thorne wold fenn brock ashby cairn glen skerry talvi pohja lepo vardar rila pirin nida venta gauja kurzem',
  CIS: 'volga ural yamal baikal purga metel iney moroz sokolik berkut kedr sosna ryabin oblako zarya veter grom iskra kamysh saigak tulpan altyn arys ishim irtysh tobol yenis angara amur lenok kolyma onega ladoga desna dnister seversk tisa polyn kalyna vilkha bereza zhito volos zubrik nyoman pripyat osoka snegir filin rosomah barsuk manul',
  NA: 'dakota mojave ozark truckee sonora cascad alder juniper coyote bison osprey marlin cypress magnol prairie canyon butte laredo tulsa boise juneau acadia denali shasta saguaro yucca',
  ASIA: 'altai kherlen orkhon selenge tuul khangai nomad argali irbis yangtz kunlun lotus bambu jade xiang tarim murray kakadu wattle banksia quokka wallab karri bondi merapi rinjan komodo',
};
const MARKS = ['', 'z', '7', 'x', 'k', '9', 'zin', '1'];
const LOCAL_MARKS: Partial<Record<RegionId, string[]>> = { EU: ['', 's', '7', 'x', 'y', '9', 'o', '1'], CIS: ['', 'q', '7', 'x', 'ik', '9', 'o', '1'], NA: ['', 'y', '7', 'x', 's', '9', 'o', '1'], ASIA: ['', 'o', '7', 'x', 'i', '9', 'q', '1'] };

const plain = (text: string) => text.normalize('NFD').replace(/[^a-z ]/g, '');
const stemsOf = (region: RegionId) => plain(STEMS[region]).split(' ');
const marksOf = (region: RegionId) => LOCAL_MARKS[region] ?? MARKS;
/** Todos os nicks que a base pode dar. */
export const youthNicks = (): string[] => (Object.keys(STEMS) as RegionId[]).flatMap((region) => stemsOf(region).flatMap((s) => marksOf(region).map((m) => s + m)));

/** Os clubes de cada região em ordem de id, com os que saíram do jogo: a posição na lista dá a cada um os nicks dele. */
const SEATS = new Map<RegionId, string[]>();
for (const { id, region } of [...ALL_CLUBS].sort((a, b) => (a.id < b.id ? -1 : 1))) SEATS.set(region, [...(SEATS.get(region) ?? []), id]);

/** Temporadas que cada jovem passa na base. */
const STAY = 2;
const LEVEL = 66;
/** Distância, na lista, entre os radicais de quem sai e os de quem entra. */
const APART = 10;

/** O quinteto do clube na temporada, uma cadeira por função. */
export function academyFive({ id, region, country = '' }: Pick<RealClub, 'id' | 'region' | 'country'>, season: number, seed: number): RealPlayer[] {
  const seats = SEATS.get(region)!;
  const seat = seats.indexOf(id);
  const stems = shuffle(makeRng(seed), stemsOf(region));
  const marks = marksOf(region);
  // Quem entra pula a lista da região inteira, e mais um pouco se cairia nos radicais de quem acabou de sair.
  let step = seats.length * PLAYER_ROLES.length;
  while (step % stems.length < APART || step % stems.length > stems.length - APART) step++;
  return PLAYER_ROLES.map((role, i) => {
    // As cadeiras não trocam todas no mesmo ano.
    const year = season + ((i + seat) % STAY);
    const turn = Math.floor(year / STAY);
    const n = seat * PLAYER_ROLES.length + i + turn * step;
    // Vizinhos não levam a mesma marca, e um par de radical e marca só volta depois da lista inteira.
    const nick = stems[n % stems.length] + marks[(Math.floor(n / stems.length) + n % stems.length) % marks.length];
    return buildPlayer({
      id: `base-${id}-${turn}-${role}`, nick, nationality: country, age: 16 + ((seat + turn + i) % 2) + (year % STAY), role, overall: LEVEL, clubId: id, isStarter: true, academy: true,
    });
  });
}

/** A base inteira do circuito numa temporada: é o normal com que cada quinteto se compara. */
export const allYouths = (): RealPlayer[] => REAL_CLUBS.flatMap((c) => academyFive(c, 1, 1));
