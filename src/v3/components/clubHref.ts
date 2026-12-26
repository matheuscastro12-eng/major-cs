// O endereço da página de um clube no portal de cada modo.
export const CAREER_PORTAL = "#carreira/hltv/";
export const SOLO_PORTAL = "#solo/hltv/";
export const clubHref = (id: string, base = CAREER_PORTAL) => `${base}time/${encodeURIComponent(id)}`;
