import { useRef, useEffect, type ReactNode } from "react";
import { dueRewards, waitingCapsules, waitingPacks } from "../../engine/ut/home";
import { claimableObjectivesCount } from "../../engine/ut/objectives";
import type { UtDue } from "../../engine/ut/home";
import type { UtState } from "../../engine/ut/types";
import { Icon } from "../CsIcons";
import WayBack from "../motion/WayBack";
import { Tabs } from "../ui";
import { useI18n, td, formatNumber } from "../../i18n";
import { doorOf, doors, utPageName, utRoute, type Door } from "./pages";
import "../../styles/utCabin.css";

const PAYS_AT: Record<UtDue["id"], string> = { RIVALS: "online", CHECKPOINT: "online", WEEKEND: "major", DRAFT: "draft", TABLE: "arena", PASS: "passe" };
/** Quanto espera um toque em cada página: prêmio ganho, pack e cápsula fechados. */
function waitingAt(s: UtState): Record<string, number> {
  const sum = (list: [string, number][]) => list.reduce((n, [, k]) => n + k, 0),
    at: Record<string, number> = { packs: sum(waitingPacks(s)), capsulas: sum(waitingCapsules(s)), objetivos: claimableObjectivesCount(s) };
  for (const { id } of dueRewards(s)) at[PAYS_AT[id]] = (at[PAYS_AT[id]] ?? 0) + 1;
  return at;
}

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
  const waiting = waitingAt(s),
    inside = (d: Door) => d.pages.reduce((n, [id]) => n + (waiting[id] ?? 0), 0),
    door = doorOf(tab),
    [first] = door.pages[0];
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
        {doors.map((d) => (
          <a
            key={d.label}
            href={"#ut/" + d.pages[0][0]}
            aria-current={d === door ? (tab === first ? "page" : "true") : undefined}
            onClick={() => drawer.current?.close()}
          >
            <span aria-hidden="true">
              <Icon name={d.icon} size={20} />
            </span>
            {t(d.label)}
            {inside(d) > 0 && <b>{inside(d)}</b>}
          </a>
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
        <div className="utcab-top" data-mode={tab} data-door={first}>
          <button
            aria-label={t("career.abrirMenu")}
            onClick={() => drawer.current?.showModal()}
          >
            <Icon name="Menu" />
          </button>
          <WayBack
            name={utPageName}
            allow={(href) => {
              const [, upTab, upSub] = href.split("/");
              const [upPage] = utRoute(upTab, upSub);
              if (tab === "objetivos") return doorOf(upPage) === door;
              return true;
            }}
          />
          <h1>{t(door.label)}</h1>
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
        {door.pages.length > 1 && !(door.front && tab === first) && (
          <Tabs
            label={t(door.label)}
            base="#ut/"
            value={tab}
            items={door.pages.map(([id, label]) => ({ id, label, badge: waiting[id] }))}
          />
        )}
        <main className="utShell" data-screen-in>{children}</main>
      </div>
    </div>
  );
}
