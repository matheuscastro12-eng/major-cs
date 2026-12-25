import { useRef, useEffect, type ReactNode } from "react";
import type { UtState } from "../../engine/ut/types";
import { Icon } from "../CsIcons";
import WayBack from "../motion/WayBack";
import { useI18n, tk, td, formatNumber } from "../../i18n";
import "../../styles/utCabin.css";

/** Mudou a ordem? Mude também em `motion/order.ts`. */
const groups = [
  [
    tk("ut.clube"),
    [
      ["elenco", tk("ut.elencoEQuimica"), "Equipe"],
      ["evolucoes", tk("ut.evoELendas"), "Tática"],
      ["totw", tk("ut.selecaoDaSemana"), "Calendário"],
    ],
  ],
  [
    tk("ut.competicao"),
    [
      ["online", tk("ut.rivalsAoVivo"), "Rede"],
      ["competitivo", tk("ut.competitivo"), "MAJOR"],
      ["suico", tk("ut.suico"), "RMR"],
      ["arena", tk("ut.arenaPvp"), "AWP"],
      ["passe", tk("ut.passeEBattles"), "VRS"],
    ],
  ],
  [
    tk("ut.mercadoEItens"),
    [
      ["packs", tk("ut.packs"), "Cartas"],
      ["capsulas", tk("ut.capsulas"), "Caixa"],
      ["dmes", "DME", "Folha"],
      ["mercado", tk("career.mercado"), "Mercado"],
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
  const { t } = useI18n();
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
  const pageOf = (id: string) => groups.flatMap(([, items]) => [...items]).find((x) => x[0] === id) ?? groups[0][1][0],
    text = (label: ReturnType<typeof pageOf>[1]) => (label === "DME" ? label : t(label)),
    current = pageOf(tab);
  const menu = (
    <>
      <a className="utcab-home" href="#hub">
        <Icon name="Voltar" size={17} /> {t("app.central")}
      </a>
      <div className="utcab-club">
        <b>{s.clubTag}</b>
        <div>
          <small>{t("app.ultimateTeam")}</small>
          {s.clubName}
        </div>
      </div>
      <nav aria-label={t("app.ultimateTeam")}>
        {groups.map(([name, items]) => (
          <div key={name}>
            <small>{t(name)}</small>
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
                {text(label)}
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
    <div className="utcab" data-shell-in>
      <aside>{menu}</aside>
      <dialog
        ref={drawer}
        aria-label={t("app.ultimateTeam")}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <div>
          <button
            aria-label={t("career.fecharMenu")}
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
            aria-label={t("career.abrirMenu")}
            onClick={() => drawer.current?.showModal()}
          >
            <Icon name="Menu" />
          </button>
          <WayBack name={(href) => text(pageOf(href.split("/")[1])[1])} />
          <h1>{text(current[1])}</h1>
          <div className="utcab-stats">
            <div>
              <small>{t("ut.moedas2")}</small>
              {formatNumber(s.utCoins)}
            </div>
            <div>
              <small>{t("ut.divisao")}</small>
              {s.division.replace("DIV_", "").replace("ELITE", td("Elite"))}
            </div>
            <div>
              <small>{t("ut.eloRivals")}</small>
              {s.elo}
            </div>
          </div>
        </div>
        <main className="utShell" data-screen-in>{children}</main>
      </div>
    </div>
  );
}
