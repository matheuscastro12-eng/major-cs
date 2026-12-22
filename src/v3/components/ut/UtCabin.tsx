import { useRef, useEffect, type ReactNode } from "react";
import type { UtState } from "../../engine/ut/types";
import { Icon } from "../CsIcons";
import "../../styles/utCabin.css";

const groups = [
  [
    "Clube",
    [
      ["elenco", "Elenco e química", "Equipe"],
      ["evolucoes", "EVO e Lendas", "Tática"],
      ["totw", "Seleção da Semana", "Calendário"],
    ],
  ],
  [
    "Competição",
    [
      ["online", "Rivals ao vivo", "Rede"],
      ["competitivo", "Competitivo", "MAJOR"],
      ["suico", "Suíço", "RMR"],
      ["arena", "Arena PvP", "AWP"],
      ["passe", "Passe e Battles", "VRS"],
    ],
  ],
  [
    "Mercado e itens",
    [
      ["packs", "Packs", "Cartas"],
      ["capsulas", "Cápsulas", "Caixa"],
      ["dmes", "DME", "Folha"],
      ["mercado", "Mercado", "Mercado"],
    ],
  ],
] as const;

export default function UtCabin({
  s,
  tab,
  tools,
  children,
}: {
  s: UtState;
  tab: string;
  tools: ReactNode;
  children: ReactNode;
}) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    drawer.current?.close();
  }, [tab]);
  const counts: Record<string, number> = {
    packs: Object.values(s.unopenedPacks).reduce((a, b) => a + b, 0),
    capsulas: Object.values(s.unopenedCapsules ?? {}).reduce(
      (a, b) => a + b,
      0,
    ),
  };
  const current =
    groups.flatMap(([, items]) => [...items]).find(([id]) => id === tab) ??
    groups[0][1][0];
  const menu = (
    <>
      <a className="utcab-home" href="#hub">
        <Icon name="Voltar" size={17} /> Central
      </a>
      <div className="utcab-club">
        <b>{s.clubTag}</b>
        <div>
          <small>Ultimate Team</small>
          {s.clubName}
        </div>
      </div>
      <nav aria-label="Ultimate Team">
        {groups.map(([name, items]) => (
          <div key={name}>
            <small>{name}</small>
            {items.map(([id, label, icon]) => (
              <a
                key={id}
                href={"#ut/" + id}
                aria-current={current[0] === id ? "page" : undefined}
                onClick={() => drawer.current?.close()}
              >
                <span aria-hidden="true">
                  <Icon name={icon} size={18} />
                </span>
                {label}
                {counts[id] > 0 && <b>{counts[id]}</b>}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <div className="utcab-tools">{tools}</div>
    </>
  );
  return (
    <div className="utcab">
      <aside>{menu}</aside>
      <dialog
        ref={drawer}
        aria-label="Menu Ultimate Team"
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <div>
          <button
            aria-label="Fechar menu"
            onClick={() => drawer.current?.close()}
          >
            <Icon name="Fechar" />
          </button>
          {menu}
        </div>
      </dialog>
      <div className="utcab-body">
        <div className="utcab-top" data-mode={current[0]}>
          <button
            aria-label="Abrir menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Icon name="Menu" />
          </button>
          <h1>{current[1]}</h1>
          <div className="utcab-stats">
            <div>
              <small>Moedas</small>
              {s.utCoins.toLocaleString("pt-BR")}
            </div>
            <div>
              <small>Divisão</small>
              {s.division.replace("DIV_", "").replace("ELITE", "Elite")}
            </div>
            <div>
              <small>Elo Rivals</small>
              {s.elo}
            </div>
          </div>
        </div>
        <main className="utShell">{children}</main>
      </div>
    </div>
  );
}
