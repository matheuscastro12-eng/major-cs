import type { CSSProperties } from "react";
import { getClubById } from "../data/realTeams";
import { Logo } from "./PlayerJerseyPortrait";

/** Cor em que os três canais são altos: branco, prata, cinza claro. */
const pale = (hex: string) => [1, 3, 5].every((at) => parseInt(hex.slice(at, at + 2), 16) > 0xb0);

/** Vinheta entre a partida e o replay: a faixa do clube cruza a tela com o escudo, e a cena troca por baixo. */
export function ClubWipe({ id }: { id: string }) {
  const club = getClubById(id),
    { primaryColor = "#14181f", secondaryColor = "#0b0e14", accentColor = "#ff6a1a" } = club ?? {},
    // Um branco de tela inteira ofusca no meio de um mapa escuro: clube claro entra com o fundo escuro e a borda clara.
    [base, edge] = pale(primaryColor) ? [secondaryColor, primaryColor] : [primaryColor, accentColor];
  return (
    <div className="gotv-wipe" aria-hidden="true" style={{ "--wipe": base, "--wipe-edge": edge } as CSSProperties}>
      <i />
      <i>{club && <Logo id={id} />}</i>
    </div>
  );
}
