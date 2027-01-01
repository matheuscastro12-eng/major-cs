// O endereço da página de um clube no portal de cada modo.
export const CAREER_PORTAL = "#carreira/draft5/";
export const SOLO_PORTAL = "#solo/draft5/";
export const clubHref = (id: string, base = CAREER_PORTAL) => `${base}time/${encodeURIComponent(id)}`;
