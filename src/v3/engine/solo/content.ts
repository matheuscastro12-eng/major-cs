// Conteúdo da carreira solo: arquétipos, aparência, rotina, perks, patrocínios e dilemas.
import type { ClubTier } from '../../data/realTeams.ts';
import type { PlayerAttributes, PlayerRole } from '../../types.ts';
import { pick, weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { ATTR } from '../career.ts';
import type {
  FacialHair, HairColor, HairStyle, HeadsetStyle, SkinTone, SoloAction, SoloAppearance, SoloArchetype, SoloBuyId, SoloCareerState,
  SoloEffects, SoloLifeEvent, SoloMomentKind, SoloPerkId, SoloSponsor,
} from './types.ts';

/** Os países da criação, pela região em que cada um joga (regionOfNation), com sugestões de cidade: a pessoa pode escrever outra. */
export const SOLO_CITIES: Record<string, string[]> = {
  // América do Sul
  BR: ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Curitiba', 'Porto Alegre', 'Recife', 'Salvador', 'Fortaleza', 'Brasília', 'Goiânia', 'Manaus'],
  AR: ['Buenos Aires', 'Córdoba', 'Rosario', 'Mendoza'], UY: ['Montevideo', 'Salto'], CL: ['Santiago', 'Valparaíso', 'Concepción'], PE: ['Lima', 'Arequipa', 'Trujillo'],
  CO: ['Bogotá', 'Medellín', 'Cali', 'Barranquilla'], PY: ['Asunción', 'Ciudad del Este'], BO: ['La Paz', 'Santa Cruz de la Sierra', 'Cochabamba'],
  EC: ['Quito', 'Guayaquil', 'Cuenca'], VE: ['Caracas', 'Maracaibo', 'Valencia'], GT: ['Ciudad de Guatemala', 'Quetzaltenango'],
  // CIS
  RU: ['Moscow', 'Saint Petersburg', 'Novosibirsk', 'Yekaterinburg', 'Kazan'], UA: ['Kyiv', 'Kharkiv', 'Odesa', 'Lviv', 'Dnipro'], KZ: ['Almaty', 'Astana', 'Shymkent', 'Karaganda'],
  BY: ['Minsk', 'Gomel', 'Brest'], UZ: ['Tashkent', 'Samarkand'], AM: ['Yerevan', 'Gyumri'], AZ: ['Baku', 'Ganja'], KG: ['Bishkek', 'Osh'], GE: ['Tbilisi', 'Batumi', 'Kutaisi'],
  // América do Norte
  US: ['Los Angeles', 'New York', 'Dallas', 'Chicago', 'Seattle'], CA: ['Toronto', 'Montréal', 'Vancouver', 'Calgary'], MX: ['Ciudad de México', 'Guadalajara', 'Monterrey', 'Tijuana'],
  // Ásia e Oceania
  CN: ['Shanghai', 'Beijing', 'Chengdu', 'Guangzhou', 'Wuhan'], MN: ['Ulaanbaatar', 'Erdenet', 'Darkhan'], JP: ['Tokyo', 'Osaka', 'Nagoya', 'Fukuoka'], KR: ['Seoul', 'Busan', 'Incheon'],
  AU: ['Sydney', 'Melbourne', 'Brisbane', 'Perth'], NZ: ['Auckland', 'Wellington', 'Christchurch'], IN: ['Mumbai', 'New Delhi', 'Bengaluru', 'Hyderabad'], ID: ['Jakarta', 'Surabaya', 'Bandung'],
  MY: ['Kuala Lumpur', 'George Town', 'Johor Bahru'], PK: ['Karachi', 'Lahore', 'Islamabad'], JO: ['Amman', 'Irbid'], LB: ['Beirut', 'Tripoli'], SA: ['Riyadh', 'Jeddah', 'Dammam'],
  IQ: ['Baghdad', 'Erbil', 'Basra'], PS: ['Ramallah', 'Nablus', 'Gaza'],
  // Europa, e África, que joga o circuito europeu
  PT: ['Lisboa', 'Porto', 'Braga', 'Coimbra'], ES: ['Madrid', 'Barcelona', 'Valencia', 'Sevilla'], FR: ['Paris', 'Lyon', 'Marseille', 'Toulouse'], DE: ['Berlin', 'Köln', 'Hamburg', 'München'],
  GB: ['London', 'Manchester', 'Birmingham', 'Glasgow'], IE: ['Dublin', 'Cork', 'Galway'], NL: ['Amsterdam', 'Rotterdam', 'Utrecht', 'Eindhoven'], BE: ['Bruxelles', 'Antwerpen', 'Gent', 'Liège'],
  LU: ['Luxembourg', 'Esch-sur-Alzette'], CH: ['Zürich', 'Genève', 'Basel', 'Bern'], AT: ['Wien', 'Graz', 'Salzburg'], IT: ['Milano', 'Roma', 'Torino', 'Napoli'],
  DK: ['København', 'Aarhus', 'Odense', 'Aalborg'], SE: ['Stockholm', 'Göteborg', 'Malmö', 'Uppsala'], NO: ['Oslo', 'Bergen', 'Trondheim'], FI: ['Helsinki', 'Tampere', 'Turku', 'Oulu'],
  IS: ['Reykjavík', 'Akureyri'], PL: ['Warszawa', 'Kraków', 'Wrocław', 'Poznań', 'Katowice'], CZ: ['Praha', 'Brno', 'Ostrava'], SK: ['Bratislava', 'Košice', 'Žilina'],
  HU: ['Budapest', 'Debrecen', 'Szeged'], RO: ['București', 'Cluj-Napoca', 'Timișoara', 'Iași'], MD: ['Chișinău', 'Bălți'], BG: ['Sofia', 'Plovdiv', 'Varna'], GR: ['Athens', 'Thessaloniki', 'Patras'],
  TR: ['İstanbul', 'Ankara', 'İzmir', 'Antalya'], RS: ['Beograd', 'Novi Sad', 'Niš'], HR: ['Zagreb', 'Split', 'Rijeka'], SI: ['Ljubljana', 'Maribor'], BA: ['Sarajevo', 'Banja Luka', 'Mostar'],
  MK: ['Skopje', 'Bitola'], ME: ['Podgorica', 'Nikšić'], AL: ['Tiranë', 'Durrës'], XK: ['Prishtinë', 'Prizren'], LT: ['Vilnius', 'Kaunas', 'Klaipėda'], LV: ['Rīga', 'Daugavpils', 'Liepāja'],
  EE: ['Tallinn', 'Tartu'], IL: ['Tel Aviv', 'Haifa'], ZA: ['Johannesburg', 'Cape Town', 'Durban', 'Pretoria'], AO: ['Luanda', 'Huambo', 'Benguela'], MZ: ['Maputo', 'Beira', 'Nampula'],
  CV: ['Praia', 'Mindelo'], MA: ['Casablanca', 'Rabat', 'Marrakech'], DZ: ['Alger', 'Oran'], TN: ['Tunis', 'Sfax'], EG: ['Cairo', 'Alexandria', 'Giza'], NG: ['Lagos', 'Abuja'],
};

/** Do mais claro ao mais escuro. */
export const SKIN_TONES: SkinTone[] = ['CLARA', 'ROSADA', 'MEDIA', 'DOURADA', 'MORENA', 'PARDA', 'ESCURA', 'NEGRA'];
export const HAIR_STYLES: HairStyle[] = [
  'RASPADO', 'CURTO', 'DEGRADE', 'TOPETE', 'FRANJA', 'ESPETADO', 'MOICANO', 'PENTEADO', 'REPARTIDO', 'CACHEADO', 'CRESPO', 'LONGO', 'COQUE', 'BONE',
];
export const HAIR_COLORS: HairColor[] = ['PRETO', 'CASTANHO', 'CASTANHO_CLARO', 'LOIRO', 'RUIVO', 'PLATINADO', 'AZUL'];
export const FACIAL_HAIRS: FacialHair[] = ['NENHUM', 'BIGODE', 'CAVANHAQUE', 'BARBA_CURTA', 'BARBA_CHEIA'];
export const HEADSET_STYLES: HeadsetStyle[] = ['CLASSICO', 'ESTUDIO', 'NEON', 'PALCO', 'SEM_HEADSET'];
export const DEFAULT_APPEARANCE: SoloAppearance = {
  skinTone: 'PARDA', hairStyle: 'DEGRADE', hairColor: 'PRETO', facialHair: 'NENHUM', headsetStyle: 'CLASSICO',
};
/** Quantos rostos a criação oferece: formato, sobrancelha, olhos e boca. */
export const FACE_COUNT = 8;

/** O que sai mais no sorteio. Quem tem 16 anos raramente tem barba cheia, e cabelo azul é escolha, não acaso. */
const DRAW = {
  hairColor: { PRETO: 34, CASTANHO: 28, CASTANHO_CLARO: 16, LOIRO: 12, RUIVO: 5, PLATINADO: 3, AZUL: 2 },
  facialHair: { NENHUM: 66, BARBA_CURTA: 18, BIGODE: 9, CAVANHAQUE: 6, BARBA_CHEIA: 1 },
  headsetStyle: { CLASSICO: 34, PALCO: 24, ESTUDIO: 22, NEON: 14, SEM_HEADSET: 6 },
} as const;
/** Uma aparência inteira sorteada: ninguém começa com a cara do vizinho. */
export function drawAppearance(rng: Rng): SoloAppearance {
  const odds = <K extends string>(table: Readonly<Record<K, number>>) => (Object.keys(table) as K[])[weightedIndex(rng, Object.values<number>(table))];
  return {
    skinTone: pick(rng, SKIN_TONES), hairStyle: pick(rng, HAIR_STYLES), hairColor: odds<HairColor>(DRAW.hairColor),
    facialHair: odds<FacialHair>(DRAW.facialHair), headsetStyle: odds<HeadsetStyle>(DRAW.headsetStyle), face: Math.floor(rng() * FACE_COUNT),
  };
}

export interface ArchetypeInfo {
  label: string;
  description: string;
  /** Somado aos atributos de partida. */
  bonus: PlayerAttributes;
  bestRole: PlayerRole;
}

//                                Aim Ref Pos Uti Clu Com Lid Con Men
export const SOLO_ARCHETYPES: Record<SoloArchetype, ArchetypeInfo> = {
  FRIO_CLUTCH: { label: 'Frio no clutch', description: 'Quanto menos gente viva, melhor joga.', bonus: [1, 0, 2, 0, 7, 0, 0, 2, 6], bestRole: 'LURKER' },
  AGRO_ENTRY: { label: 'Entry agressivo', description: 'Primeiro a entrar, primeiro a decidir o round.', bonus: [5, 7, 0, 0, 1, 1, 0, 0, 2], bestRole: 'ENTRY' },
  AWP_IMPACTO: { label: 'AWP de impacto', description: 'Um pick muda o mapa inteiro.', bonus: [7, 5, 2, 0, 2, 0, 0, 0, 1], bestRole: 'AWP' },
  CEREBRO_IGL: { label: 'Cérebro do time', description: 'Lê o round antes de ele acontecer.', bonus: [0, 0, 3, 4, 0, 5, 7, 0, 1], bestRole: 'IGL' },
  ANCORA_MURO: { label: 'Âncora de concreto', description: 'O bomb é dele até o último segundo.', bonus: [1, 0, 6, 4, 2, 1, 0, 4, 2], bestRole: 'ANCHOR' },
};

/**
 * Quantas vezes cada momento aparece por mapa em cada função, medido em 560 mapas jogados pela engine. Na frente, o que
 * só aquela função vive ou vive muito mais que as outras; o resto, do mais comum ao mais raro.
 */
export const ROLE_MOMENTS: Record<PlayerRole, readonly (readonly [kind: SoloMomentKind, perMap: number])[]> = {
  IGL: [['CALL_IGL', 3.1], ['CLUTCH', 1.2], ['ECO_DEAGLE', 1], ['ENTRY', 0.9]],
  AWP: [['PICK_AWP', 1.4], ['ECO_DEAGLE', 1.5], ['CLUTCH', 1.2], ['ENTRY', 0.8]],
  ENTRY: [['ENTRY', 1.7], ['ECO_DEAGLE', 1.4], ['CLUTCH', 1.3], ['ANCORA', 0.5]],
  LURKER: [['LURK', 1.6], ['CLUTCH', 2], ['ECO_DEAGLE', 1.3], ['ANCORA', 0.4]],
  ANCHOR: [['ANCORA', 1.1], ['CLUTCH', 1.8], ['ECO_DEAGLE', 1.2], ['ENTRY', 1.1]],
};

// ─── Rotina ──────────────────────────────────────────────────────────────────

export interface SoloActionInfo {
  label: string;
  description: string;
  /** Atributos que evoluem, com o peso de cada um. */
  growth: [attribute: number, weight: number][];
  effects: SoloEffects;
}

export const SOLO_ACTIONS: Record<SoloAction, SoloActionInfo> = {
  DM_AIM: {
    label: 'DM e Aim Lab', description: 'Mira e reflexo sobem. O braço cobra.',
    growth: [[ATTR.AIM, 1], [ATTR.REFLEXO, 1]], effects: { fatigue: 10, xp: 30 },
  },
  ESTUDO_DEMO: {
    label: 'Estudo de demo', description: 'Posicionamento, utilitária e leitura do próximo adversário.',
    growth: [[ATTR.POSICIONAMENTO, 1], [ATTR.UTILITARIO, 0.8], [ATTR.LIDERANCA, 0.5]], effects: { fatigue: 5, xp: 40 },
  },
  TREINO_TATICO: {
    label: 'Treino tático com o time', description: 'O coach vê quem chega cedo. Entrosamento e confiança.',
    growth: [[ATTR.COMUNICACAO, 0.9], [ATTR.CONSISTENCIA, 0.8], [ATTR.UTILITARIO, 0.5]],
    effects: { fatigue: 8, coachTrust: 4, chemistry: 5, xp: 30 },
  },
  DESCANSO_MENTAL: {
    label: 'Descanso e mental', description: 'Cabeça no lugar, corpo inteiro. Mental e clutch.',
    growth: [[ATTR.MENTAL, 0.9], [ATTR.CLUTCH, 0.8]], effects: { fatigue: -28, morale: 7, xp: 10 },
  },
  STREAM: {
    label: 'Stream e marca pessoal', description: 'Seguidores, patrocínio e holofote. O coach não ama.',
    growth: [], effects: { fatigue: 6, hype: 4, coachTrust: -1, xp: 10 },
  },
};

// ─── Compras ─────────────────────────────────────────────────────────────────

export interface SoloBuyInfo {
  label: string;
  description: string;
  /** Preço de entrada, em USD. Daí para cima ele acompanha o atleta: tantas semanas do salário e dos patrocínios. */
  floor: number;
  weeks: number;
  /** Semanas até dar para comprar de novo. Ausente: uma vez na carreira. */
  every?: number;
  effects: SoloEffects;
}

/** Pontos de OVR do equipamento novo, por uma temporada. */
export const GEAR_FORM = 2.5;
/** Com a família bem, a moral não desce daqui. */
export const HOME_MORALE = 60;

export const SOLO_BUYS: Record<SoloBuyId, SoloBuyInfo> = {
  FISIO: { label: 'Sessão de fisioterapia', description: 'Braço solto para treinar e para jogar. Uma por semana.', floor: 150, weeks: 0.6, every: 1, effects: { fatigue: -26 } },
  AULA: { label: 'Aula com um ex-pro', description: 'As duas habilidades que a sua função mais usa. Uma por mês.', floor: 400, weeks: 1.5, every: 4, effects: { fatigue: 4, xp: 40 } },
  EQUIPAMENTO: { label: 'Monitor e mouse novos', description: 'Vale por uma temporada. Depois todo mundo já tem igual.', floor: 900, weeks: 4, every: 26, effects: {} },
  CASA: { label: 'Casa para a família', description: 'Uma vez na vida. Com eles bem, a sua moral não cai abaixo de 60.', floor: 250_000, weeks: 0, effects: { morale: 10, xp: 300 } },
};

/** As duas habilidades que cada função mais usa: é nelas que a aula mexe. */
export const ROLE_CORE: Record<PlayerRole, [number, number]> = {
  IGL: [ATTR.LIDERANCA, ATTR.COMUNICACAO], AWP: [ATTR.AIM, ATTR.REFLEXO], ENTRY: [ATTR.REFLEXO, ATTR.AIM],
  LURKER: [ATTR.POSICIONAMENTO, ATTR.CLUTCH], ANCHOR: [ATTR.POSICIONAMENTO, ATTR.CONSISTENCIA],
};

// ─── Perks ───────────────────────────────────────────────────────────────────

export interface SoloPerk {
  id: SoloPerkId;
  name: string;
  description: string;
  cost: number;
  requires?: SoloPerkId;
  /** Índice do atributo e pontos somados em jogo. */
  attributes: [attribute: number, bonus: number][];
  /** Pontos percentuais em cada tipo de momento. */
  moments: Partial<Record<SoloMomentKind, number>>;
}

export const SOLO_PERKS: SoloPerk[] = [
  { id: 'GELADO_1VX', name: 'Gelado no 1vX', description: 'O batimento não sobe quando sobra só você.', cost: 600, attributes: [[ATTR.CLUTCH, 4], [ATTR.MENTAL, 2]], moments: { CLUTCH: 10 } },
  { id: 'PRIMEIRO_ABATE', name: 'Primeiro Abate', description: 'A primeira bala do round é sua.', cost: 600, attributes: [[ATTR.REFLEXO, 4], [ATTR.AIM, 1]], moments: { ENTRY: 9, PICK_AWP: 9 } },
  { id: 'LEITURA_TIMING', name: 'Leitura de Timing', description: 'Sabe quando o rival vai virar as costas.', cost: 700, attributes: [[ATTR.POSICIONAMENTO, 4]], moments: { LURK: 10, RETAKE: 6, CALL_IGL: 5 } },
  { id: 'MESTRE_UTILITARIA', name: 'Mestre da Utilitária', description: 'Cada flash compra um duelo ganho.', cost: 700, attributes: [[ATTR.UTILITARIO, 5]], moments: { RETAKE: 9, ENTRY: 4, ANCORA: 5 } },
  { id: 'PULSO_PALCO', name: 'Pulso de Palco', description: 'Arena cheia deixa de pesar e passa a empurrar.', cost: 1400, requires: 'GELADO_1VX', attributes: [[ATTR.MENTAL, 5]], moments: {} },
  { id: 'ECO_LETAL', name: 'Eco Letal', description: 'Deagle na mão, rifle do outro lado: vantagem sua.', cost: 1200, requires: 'PRIMEIRO_ABATE', attributes: [[ATTR.AIM, 3]], moments: { ECO_DEAGLE: 12 } },
  { id: 'MURO_BOMB', name: 'Muro no Bomb', description: 'Cinco entram, nenhum sai.', cost: 1300, requires: 'MESTRE_UTILITARIA', attributes: [[ATTR.CONSISTENCIA, 4]], moments: { ANCORA: 11, RETAKE: 4 } },
  { id: 'VOZ_DO_TIME', name: 'Voz do Time', description: 'Quando você fala no comms, os outros quatro seguem.', cost: 1400, requires: 'LEITURA_TIMING', attributes: [[ATTR.COMUNICACAO, 4], [ATTR.LIDERANCA, 4]], moments: { CALL_IGL: 11 } },
  { id: 'ROTINA_CAMPEAO', name: 'Rotina de Campeão', description: 'Treina mais, cansa menos.', cost: 2200, requires: 'PULSO_PALCO', attributes: [[ATTR.CONSISTENCIA, 3]], moments: {} },
  { id: 'LENDA_VIVA', name: 'Lenda Viva', description: 'O adversário já entra no servidor pensando em você.', cost: 4000, requires: 'ROTINA_CAMPEAO', attributes: [[ATTR.AIM, 2], [ATTR.CLUTCH, 2], [ATTR.MENTAL, 2]], moments: { CLUTCH: 5, ENTRY: 5, RETAKE: 5, ECO_DEAGLE: 5, CALL_IGL: 5, PICK_AWP: 5, LURK: 5, ANCORA: 5 } },
];

// ─── Marca pessoal ───────────────────────────────────────────────────────────

/** Marcas fictícias. */
export const SOLO_SPONSORS: SoloSponsor[] = [
  { id: 'padaria', name: 'Padaria do Bairro', minFollowers: 5_000, weeklyIncome: 80 },
  { id: 'mousepad', name: 'Grampo Mousepads', minFollowers: 25_000, weeklyIncome: 350 },
  { id: 'energetico', name: 'Raio Energético', minFollowers: 100_000, weeklyIncome: 1_400 },
  { id: 'headset', name: 'Eco Headsets', minFollowers: 350_000, weeklyIncome: 4_500 },
  { id: 'streetwear', name: 'Quadra Streetwear', minFollowers: 1_000_000, weeklyIncome: 12_000 },
];

// ─── Dilemas ─────────────────────────────────────────────────────────────────

export const SOLO_LIFE_EVENTS: SoloLifeEvent[] = [
  {
    id: 'familia', title: 'Jantar de domingo', body: 'Seu pai pergunta, sem olhar para você, até quando vai “esse negócio de joguinho”.',
    choices: [
      { id: 'mostrar', label: 'Mostrar o contrato, os números e o plano', effects: { morale: 6, xp: 20 }, outcome: 'Ele não disse nada. Mas na segunda perguntou que horas era o jogo.' },
      { id: 'quarto', label: 'Voltar para o quarto e jogar mais uma', effects: { morale: -4, fatigue: 5, xp: 45 }, outcome: 'A mira subiu. O silêncio também.' },
    ],
  },
  {
    id: 'treta', title: 'Treta na timeline', body: 'Um jogador mais velho postou que você “só tem mira contra time sem compra”.', minFollowers: 2_000,
    choices: [
      { id: 'responder', label: 'Responder com um clipe', effects: { hype: 8, followers: 1_800, coachTrust: -3 }, outcome: 'O clipe passou de cem mil visualizações. O coach viu também.' },
      { id: 'servidor', label: 'Responder no servidor', effects: { morale: 3, coachTrust: 3 }, outcome: 'Você não postou nada. O elenco inteiro notou.' },
    ],
  },
  {
    id: 'punho', title: 'O punho reclama', body: 'Depois do último DM, o punho direito ficou dormente por uma hora.',
    choices: [
      { id: 'fisio', label: 'Pagar um fisioterapeuta', effects: { wealth: -250, fatigue: -18 }, outcome: 'Alongamento, gelo e postura. O braço agradece.' },
      { id: 'gelo', label: 'Gelo e mais uma hora de treino', effects: { fatigue: 14, xp: 50 }, outcome: 'Passou. Desta vez.' },
    ],
  },
  {
    id: 'conflito', title: 'Clima pesado no comms', body: 'O AWP do time reclamou da sua entrada na frente de todo mundo.', needsClub: true,
    choices: [
      { id: 'conversa', label: 'Chamar para conversar a sós', effects: { chemistry: 7, morale: 2 }, outcome: 'Meia hora de conversa e uma flash nova combinada.' },
      { id: 'publico', label: 'Rebater ali mesmo', effects: { chemistry: -8, hype: 2, coachTrust: -2 }, outcome: 'Você tinha razão. Isso não ajudou em nada.' },
    ],
  },
  {
    id: 'coach', title: 'O coach quer mudar sua posição', body: 'Ele pede duas semanas numa função que você odeia. Diz que é pelo time.', needsClub: true,
    choices: [
      { id: 'aceitar', label: 'Aceitar e estudar a posição', effects: { coachTrust: 9, morale: -3, xp: 30 }, outcome: 'Você sofreu nos treinos. Ele anotou isso.' },
      { id: 'recusar', label: 'Defender a sua função', effects: { coachTrust: -7, morale: 4 }, outcome: 'A conversa acabou educada e fria.' },
    ],
  },
  {
    id: 'fa', title: 'Uma carta escrita à mão', body: 'Um garoto de 12 anos mandou uma carta: “comecei a jogar por sua causa”.', minFollowers: 10_000,
    choices: [
      { id: 'responder', label: 'Responder com a sua camisa', effects: { morale: 9, followers: 900 }, outcome: 'A foto dele com a camisa virou seu papel de parede.' },
      { id: 'postar', label: 'Postar a carta', effects: { hype: 5, followers: 3_500, morale: 2 }, outcome: 'A internet chorou junto.' },
    ],
  },
  {
    id: 'madrugada', title: 'Convite para um show de madrugada', body: 'Um streamer enorme quer você na live até as 4h. Tem jogo amanhã.', minFollowers: 8_000,
    choices: [
      { id: 'ir', label: 'Ir', effects: { hype: 9, followers: 6_000, wealth: 600, fatigue: 18, coachTrust: -4 }, outcome: 'Noite histórica. A manhã, nem tanto.' },
      { id: 'dormir', label: 'Dormir', effects: { fatigue: -8, coachTrust: 3 }, outcome: 'Ele convidou outro. Você acordou inteiro.' },
    ],
  },
  {
    id: 'colega', title: 'Dinheiro para um amigo', body: 'O amigo que te levou à primeira lan house pede ajuda com o aluguel.',
    choices: [
      { id: 'ajudar', label: 'Ajudar', effects: { wealth: -400, morale: 8 }, outcome: 'Ele devolveu com um pôster do seu primeiro time.' },
      { id: 'negar', label: 'Explicar que não dá', effects: { morale: -3 }, outcome: 'Ele entendeu. Você ficou pensando nisso.' },
    ],
  },
];

// ─── Escada ──────────────────────────────────────────────────────────────────

/** Partidas que o clube quer ver antes de contratar, por nível. No Tier 3 e na própria base serve qualquer uma; dali para cima, só campeonato oficial. */
export const SCOUTED_MAPS: Record<ClubTier, number> = { 1: 24, 2: 10, 3: 5 };

export interface SoloLadderStep {
  id: string;
  label: string;
  hint: string;
  xp: number;
  done: (s: SoloCareerState) => boolean;
}

/** Nível do clube em que ele joga. A cadeira na base não conta: o clube sobe no ranking sem ele. */
const tierOf = ({ contract, clubs }: SoloCareerState) => (contract?.rolePromise === 'ACADEMIA' ? undefined : clubs.find((c) => c.id === contract?.clubId)?.tier);

export const SOLO_LADDER: SoloLadderStep[] = [
  { id: 'primeira-vitoria', label: 'Vencer a primeira partida', hint: 'Todo Major começa num mix.', xp: 80, done: (s) => s.careerStats.wins >= 1 },
  { id: 'primeiro-contrato', label: 'Assinar com um clube de verdade', hint: `Jogue ${SCOUTED_MAPS[3]} partidas e ganhe a confiança do coach da base.`, xp: 150, done: (s) => !!s.contract && s.contract.rolePromise !== 'ACADEMIA' },
  { id: 'estreia', label: 'Estrear em campeonato oficial', hint: 'Ganhe a confiança do coach para entrar nos cinco.', xp: 150, done: (s) => s.history.some((h) => h.fixture.kind === 'OFICIAL') },
  { id: 'primeiro-trofeu', label: 'Levantar o primeiro troféu', hint: 'Chegue a uma final e vença.', xp: 250, done: (s) => s.awards.some((a) => a.kind === 'TROFEU') },
  { id: 'tier-2', label: 'Jogar num clube Tier 2', hint: `Rating alto em ${SCOUTED_MAPS[2]} partidas oficiais abre a porta.`, xp: 250, done: (s) => (tierOf(s) ?? 3) <= 2 },
  { id: 'tier-1', label: 'Jogar num clube Tier 1', hint: `A elite quer ${SCOUTED_MAPS[1]} partidas oficiais e alguém que decida jogo grande.`, xp: 400, done: (s) => tierOf(s) === 1 },
  { id: 'major', label: 'Disputar um Major', hint: 'Esteja no top 32 no corte do ranking.', xp: 400, done: (s) => s.history.some((h) => h.fixture.tournamentKind === 'MAJOR') },
  { id: 'top20', label: 'Entrar no Top 20 da HLTV', hint: 'Rating, impacto e títulos em LAN até o fim da temporada.', xp: 600, done: (s) => s.awards.some((a) => a.kind === 'HLTV_TOP20') },
  { id: 'major-campeao', label: 'Ser campeão do Major', hint: 'Vença os playoffs.', xp: 800, done: (s) => s.awards.some((a) => a.kind === 'TROFEU' && a.label.startsWith('Major')) },
  { id: 'numero-1', label: 'Ser o número 1 do mundo', hint: 'Um ano inteiro acima de todos.', xp: 1500, done: (s) => s.awards.some((a) => a.kind === 'HLTV_TOP20' && a.rank === 1) },
];
