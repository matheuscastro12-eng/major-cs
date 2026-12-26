// Retratos de estúdio com fundo transparente, da coleção que o dono do projeto escolheu em 26/12/2026 (ver CREDITS.md).
// Nick em minúsculas; o arquivo é o nick só com letras e números.
const NICKS = [
  '1nsert2', '2high', '74lor', '8juho8', '910', 'abr', 'adamb', 'adams', 'adex', 'adron', 'alistair', 'anber', 'aquars', 'aragornn', 'ariucle',
  'arrozdoce', 'asap', 'askan', 'b4rtin', 'balencyy', 'bart4k', 'bekker', 'bnox', 'bodyy', 'bones', 'botpa1', 'brain47', 'bsd', 'bsover', 'bukhavez',
  'cacan', 'cadnyx', 'cerolzin', 'ceruttera', 'chucker', 'chucky', 'cizzx', 'clax', 'clouden', 'cmrn', 'consti', 'controlez', 'd1maje', 'dan9armatura',
  'danistzz', 'danoco', 'darendeli', 'darkmeister', 'dav1deus', 'demente', 'demqq', 'diozera', 'divine', 'doivo', 'draken', 'drop', 'due1yant',
  'dukefissura', 'dwushka', 'edv', 'eem3l1', 'esor', 'ewjerkz', 'f1ku', 'fakerealityy', 'fejtz', 'felps', 'fks', 'fl1t', 'fl4sh', 'flayy', 'fnk',
  'forkyz', 'forsyy', 'fruitcupx', 'fury5k', 'gehji', 'ghost1', 'gleb86rus', 'grizz', 'gxx-', 'h0kz', 'hallzerk', 'hampus', 'happ', 'hen1', 'henu',
  'her1tage', 'history', 'hobbit', 'holy', 'hoolig4n', 'icarus', 'imbaemba', 'infinite', 'jayy2s', 'jboen', 'jelo', 'jeorge', 'jerr1', 'jimpphat',
  'joeski', 'joey', 'jorko', 'jresy', 'k9izer', 'kade0', 'kaiori', 'kaiser', 'kaiserzy', 'kermi', 'kimarr', 'kirxttu', 'krazy', 'krimz', 'kunai',
  'kursy', 'kusme', 'kwertzz', 'kwezz', 'kyuubii', 'kyxsan', 'l1hang', 'lacerda', 'lipshawty', 'ltz', 'lucaozy', 'lugsen', 'lux', 'm1key', 'macke',
  'maggent', 'magisk', 'martinez', 'matheos', 'matios', 'menddel', 'meowpop', 'mertowsk1', 'mikone', 'millert', 'mir', 'misfit', 'mistem',
  'mithputtini', 'motm', 'muciek', 'muk0s', 'mutiris', 'n1ssim', 'n4xx1s', 'naginat', 'nardes', 'ne1xxx', 'nealan', 'neight', 'neolife', 'neqy', 'neuz',
  'newt', 'nexius', 'nin9', 'nitzie', 'nolen', 'noni', 'nopzy', 'norwi', 'nqz', 'nut nut', 'ogwizard', 'omichella', 'oopee', 'oyesil', 'p1ke',
  'peeping', 'pleynnn', 'plopski', 'podi', 'poiii', 'polbandana', 'ponter', 'premium', 'protado', 'psycho', 'puni', 'puuha', 'quality', 'queenix',
  'r1nkle', 'rack', 'ray5ive', 'reck', 'redzed', 'reix', 'rentu', 'reyoz', 'rezst', 'righi', 'rim3', 's0und', 's1lent', 's1mple', 's1zzi',
  's4ltovsk1yy', 'santuriano', 'schwarz', 'scorchyy', 'senzu', 'shane', 'shield', 'shr', 'skejs', 'sl1m3', 'slexa', 'sliimey', 'smash', 'sn0w',
  'souz4h', 'space', 'spinnie', 'spooke', 'ssen', 'stadodo', 'stanislaw', 'starplajerz', 'stormzyn', 'svedjehed', 'swetsi', 'swiz', 'tein', 'teme',
  'terran', 'tikuak', 'tineu', 'topo', 'tr0uble', 'trindade', 'tripex17', 'turbo', 'tw1sterzaza', 'tyr1k', 'urban0', 'valter0k', 'vej', 'vision',
  'wazz', 'whisper', 'wonder', 'xenji', 'xeternalxx', 'xm1nd', 'yeda', 'zanto', 'zede', 'zemix', 'zer0uky', 'zmb', 'zock', 'zock9', 'zuedsta',
  'aw', 'tronic', 'cool4st', 'dare', 'erkast', 'accuracytg', 'zesta', 'miq', 'heckbnk', 'lack1', 'andu', 'keen', 'polo', 'scrunk',
  'adai', 'aldikon', 'dan4o', 'aidkit', 'tak', 'porya', 'laxiee', 'pokemon', 'shadiy', 'zogen', 'kurama', 'forester', 'ayano', 'guty',
  'cozen', 'saizius', 'z3nder', 'awi4', 'edixenn', 'shallthing', 'thirtythird', 'vacancy', 'artist', 'extinct', 'girafffe', 'seabraez', 'rafaxf', 'p3r3iira',
  'sh1geo', 'bl4sez', 'ciocardau', 'apocdud', 'adrien', 'intra', 'emstar', 'aelor', 'rzk', 'tqezo', 'zs0lt1', 'botman', 'kralle', 'heke',
  'snx', 'keoz', 'robo', 'anlelele', 'shalfey', 'ckzao', 'ksloks', 'delboni', 's1ren', 'krimbo', 'prism', 'demho', 'djon8', 'tmb',
  'nicoodoz', 'kylar', 'kei', 'xerolte', 'yumsan', 'nbqq', 'k4nfuz', '1nvisiblee', 'brooxsy', 'djoko',
];
export const plainNick = (nick: string) => nick.toLowerCase().replace(/[^a-z0-9]+/g, '');
const driveLocal: Record<string, string> = Object.fromEntries(NICKS.map((nick) => [nick, `/players/drv-${plainNick(nick)}.webp`]));
export default driveLocal;
