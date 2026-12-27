export {default} from './v3/RoadToMajorV3'
export interface PickemState {
  picks: Record<string, string>; // `${a}|${b}` → teamId apostado
  score: number;
  total: number;
}
export interface CareerState {
  season: number;
  titles: number;
  budget: number; // caixa do clube (R$) para transferências
  lastPrize?: number; // premiação da última campanha (para exibir)
}
