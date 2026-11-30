// Chance de título de cada time no PGL Major Singapore, como o painel
// "Favoritos (1.000 simulações)" do Modo Major mostra: titleOdds(D, 1000),
// seed 1. A tela rodava as 1.000 simulações no primeiro render (~1 s de main
// thread travada no celular); a tabela é a mesma conta feita fora do navegador.
// scripts/test-major-odds.mts recalcula e compara: quem atualizar o JSON (lista
// oficial em 02/11) vê o teste mandar a tabela nova.
export const MAJOR_SG_TITLE_ODDS_RUNS = 1000;

export const MAJOR_SG_TITLE_ODDS: Readonly<Record<string, number>> = {
  'team-spirit': 0.234,
  'legacy': 0.021,
  'team-vitality': 0.292,
  'mouz': 0.046,
  'team-falcons': 0.171,
  'furia': 0.13,
  'aurora-gaming': 0.025,
  'betboom': 0.006,
  'g2-esports': 0.008,
  'fut-esports': 0.012,
  'astralis': 0,
  'mibr': 0,
  'nemiga': 0,
  'natus-vincere': 0.031,
  '1win': 0.001,
  'the-mongolz': 0.004,
  'heroic': 0,
  '9z': 0.001,
  'ninjas-in-pyjamas': 0.008,
  'team-liquid': 0.001,
  'm80': 0,
  'faze-clan': 0.004,
  '100-thieves': 0,
  'eternal-fire': 0,
  'parivision': 0.003,
  'dendele': 0,
  'bc-game': 0,
  'imperial': 0,
  'wildcard': 0,
  'lynn-vision': 0.002,
  'flyquest': 0,
  'chinggis-warriors': 0,
};
