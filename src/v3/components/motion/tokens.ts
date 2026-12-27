import "../../styles/motion.css";

/** Pediu menos movimento no sistema. */
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Lê um token de motion.css, para o que só anima por script. */
export const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** Duração de um token, em ms. No pacote de produção "240ms" vira ".24s". */
export const ms = (name: string) => msOf(token(name));
export const msOf = (time: string) => (parseFloat(time) || 0) * (time.endsWith("ms") ? 1 : 1000);
