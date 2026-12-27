// Retratos de estúdio dos titulares que nem o bo3.gg nem a Liquipedia tinham. Vieram do CS Manager, que cedeu a arte ao
// projeto (ver CREDITS.md). O crédito aparece na entrada do jogo e fica enquanto as fotos ficarem.
const csmLocal: Record<string, string> = Object.fromEntries([
  'alxc', 'cryptic',
  'detr0ittj', 'dragon', 'expsasiki',
  'h1te', 'h4san4tor', 'interz', 'junior', 'kalash', 'kraghen',
  'marke',
  'nosrac', 'ottob', 'p3kko', 'pesadelo', 'raalz', 'rage',
  'sh1nejezzz', 'sk0r', 'snav', 'something', 'spine', 'sstinix', 'suki',
  'uli',
].map((nick) => [nick, `/players/csm-${nick}.webp`]));

export default csmLocal;
