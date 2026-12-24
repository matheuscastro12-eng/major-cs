// Retratos de estúdio dos titulares que nem o bo3.gg nem a Liquipedia tinham. Vieram do CS Manager, que cedeu a arte ao
// projeto (ver CREDITS.md). O crédito aparece na entrada do jogo e fica enquanto as fotos ficarem.
const csmLocal: Record<string, string> = Object.fromEntries([
  'adamb', 'adams', 'bnox', 'clax', 'detr0ittj', 'hallzerk', 'jeorge', 'joey', 'kaiser', 'krimbo', 'puuha', 's1ren', 'zock',
].map((nick) => [nick, `/players/csm-${nick}.webp`]));

export default csmLocal;
