/**
 * Planos e recursos. Regra inegociável: o Pro vende conteúdo, conveniência e identidade,
 * nunca vantagem. Nenhuma flag daqui pode alterar resultado de partida, salário ou sorteio.
 *
 * Nesta etapa NÃO existe cobrança: `previewPlan` só liga os recursos neste navegador, para
 * demonstração. Quando houver pagamento, o plano precisa vir assinado pelo servidor.
 */
import { CLUB_MODE_IDS, SCENARIO_IDS } from './scenarioIds';
import { resolveStorage } from './storage';
import type { StorageLike } from './storage';
import type { FeatureFlags, PlanDef, PlanId, ProTierState, ScenarioId } from './types';

export const UNLIMITED_SLOTS = 999;

const FREE_FEATURES: FeatureFlags = {
  maxSaveSlots: 3,
  unlockedScenarios: ['open_qualifier', 'fallen_giant', 'br_last_dance', 'weekly_challenge'],
  advancedScouting: false, databaseEditor: false, rankedWeekly: false, cloudSaves: false, orgCosmetics: false,
};

const PRO_FEATURES: FeatureFlags = {
  maxSaveSlots: UNLIMITED_SLOTS, unlockedScenarios: [...SCENARIO_IDS],
  advancedScouting: true, databaseEditor: true, rankedWeekly: true, cloudSaves: true, orgCosmetics: true,
};

const PRO_PERKS = [
  'Saves ilimitados na nuvem', 'Cenários de Crise e Eras Históricas', 'Editor de Database',
  'Telemetria avançada de scouting (mais gráficos, mesma informação)', 'Ligas e Desafios Semanais rankeados', 'Cosméticos de organização',
];

export const PLANS: Record<PlanId, PlanDef> = {
  free: {
    id: 'free', name: 'Free', priceBRL: 0, billing: 'none', pitch: 'O jogo inteiro, sem relógio e sem energia.',
    perks: ['Carreira completa e infinita', '80 clubes para assumir e 4 histórias, incluindo o Desafio Semanal', '3 saves neste navegador', 'Todos os cards compartilháveis'],
    features: FREE_FEATURES,
  },
  pro_monthly: {
    id: 'pro_monthly', name: 'Pro Manager', priceBRL: 14.9, billing: 'monthly', pitch: 'Mais histórias para contar e nenhum save perdido.',
    perks: PRO_PERKS, features: PRO_FEATURES,
  },
  founder_lifetime: {
    id: 'founder_lifetime', name: 'Founder', priceBRL: 79.9, billing: 'one_time', pitch: 'Pague uma vez e tenha seu nome no mural dos fundadores.',
    perks: [...PRO_PERKS, 'Selo Founder no perfil e no mural'], features: PRO_FEATURES,
  },
};

export const FREE_TIER: ProTierState = { plan: 'free', source: 'default' };

export const featuresFor = (tier: ProTierState): FeatureFlags => PLANS[tier.plan].features;
export const isPro = (tier: ProTierState): boolean => tier.plan !== 'free';
export const canUse = (tier: ProTierState, feature: Exclude<keyof FeatureFlags, 'maxSaveSlots' | 'unlockedScenarios'>): boolean =>
  featuresFor(tier)[feature];
export const isScenarioUnlocked = (tier: ProTierState, id: ScenarioId): boolean => CLUB_MODE_IDS.includes(id) || featuresFor(tier).unlockedScenarios.includes(id);

/** Simula um plano localmente. Não cobra, não fala com servidor. */
export const previewPlan = (plan: PlanId): ProTierState => (plan === 'free' ? FREE_TIER : { plan, source: 'preview' });
export const togglePreview = (tier: ProTierState): ProTierState => (isPro(tier) ? FREE_TIER : previewPlan('pro_monthly'));

const TIER_KEY = 'rtm2:tier';

export function loadTier(storage?: StorageLike): ProTierState {
  const raw = resolveStorage(storage).getItem(TIER_KEY);
  return raw === 'pro_monthly' || raw === 'founder_lifetime' ? previewPlan(raw) : FREE_TIER;
}

export function saveTier(tier: ProTierState, storage?: StorageLike): void {
  resolveStorage(storage).setItem(TIER_KEY, tier.plan);
}
