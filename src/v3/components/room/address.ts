export const CODE = /^[A-HJ-NP-Z2-9]{6}$/;

/** O código em `/online?sala=CODIGO`. "" quando é para criar uma sala ou o código não presta; null quando o endereço não é de sala. */
export function roomCodeOf({ pathname, search }: Pick<Location, "pathname" | "search">): string | null {
  if (pathname.split("/")[1] !== "online") return null;
  const raw = new URLSearchParams(search).get("sala");
  if (raw === null) return null;
  const code = raw.trim().toUpperCase();
  return CODE.test(code) ? code : "";
}
export const roomHref = (code: string) => `/online?sala=${code}`;
