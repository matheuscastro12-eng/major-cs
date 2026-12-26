// O clube que leva à página dele, de onde quer que apareça. Na carreira ela abre por cima da tela; o Voltar devolve ao lugar.
import type { ReactNode } from "react";
import type { RealClub } from "../data/realTeams";
import { clubHref } from "./clubHref";
import "./clubLink.css";

/**
 * Nunca dentro de outro link ou botão. `row`: vale o clique na linha inteira; o link fica dentro do <b> do nome.
 * `crest`: só o escudo, que não fala; o nome vai no rótulo.
 */
export default function ClubLink({ id, clubs, base, row, crest, children }: { id: string; clubs?: RealClub[]; base?: string; row?: boolean; crest?: boolean; children: ReactNode }) {
  const club = clubs?.find((c) => c.id === id);
  // Clube que o save já não tem não tem página.
  if (clubs && !club) return children;
  return <a className="club-go" href={clubHref(id, base)} title={club?.name} aria-label={crest ? club?.name : undefined} data-row={row || undefined} data-crest={crest || undefined}>{children}</a>;
}
