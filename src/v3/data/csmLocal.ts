// Retratos de estúdio dos titulares que nem o bo3.gg nem a Liquipedia tinham. Vieram do CS Manager, que cedeu a arte ao
// projeto (ver CREDITS.md). O crédito aparece na entrada do jogo e fica enquanto as fotos ficarem.
const csmLocal: Record<string, string> = Object.fromEntries([
  '1nvisiblee', 'adamb', 'adams', 'alxc', 'aragornn', 'arrozdoce', 'bart4k', 'bekker', 'bnox', 'brooxsy', 'chucky', 'clax', 'controlez', 'cryptic', 'danistzz',
  'demente', 'demho', 'detr0ittj', 'diozera', 'djoko', 'djon8', 'dragon', 'draken', 'dukefissura', 'ewjerkz', 'expsasiki', 'f1ku', 'flayy', 'forsyy',
  'grizz', 'h0kz', 'h1te', 'h4san4tor', 'hallzerk', 'infinite', 'interz', 'jeorge', 'joey', 'junior', 'k4nfuz', 'kaiser', 'kalash', 'kei', 'kraghen',
  'krazy', 'krimbo', 'krimz', 'kunai', 'kusme', 'kwezz', 'kylar', 'kyuubii', 'marke', 'meowpop', 'motm', 'mutiris', 'nardes', 'nbqq', 'neqy',
  'nicoodoz', 'nosrac', 'ottob', 'p3kko', 'peeping', 'pesadelo', 'plopski', 'podi', 'prism', 'puuha', 'raalz', 'rage', 'ray5ive', 's1ren',
  's4ltovsk1yy', 'senzu', 'sh1nejezzz', 'shane', 'shield', 'shr', 'sk0r', 'smash', 'snav', 'something', 'spine', 'sstinix', 'stanislaw', 'suki',
  'tmb', 'uli', 'xerolte', 'yumsan', 'zanto', 'zock',
].map((nick) => [nick, `/players/csm-${nick}.webp`]));

export default csmLocal;
