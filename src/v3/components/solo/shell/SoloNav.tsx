// O menu do Road to Pro: o jogo inteiro, o atleta e as páginas da carreira por assunto.
import { useId, useState } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import * as S from "../../../engine/solo/soloCareer";
import { formatPercent, tk, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { Icon } from "../../CsIcons";
import Flag from "../../Flag";
import NumberShift from "../../motion/NumberShift";
import { soloPageName } from "./soloPages";
import type { SoloPage } from "./soloPages";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";

const MENU: { title?: TranslationKey; items: { id: SoloPage; icon: ComponentProps<typeof Icon>["name"]; href?: string }[] }[] = [
  { items: [{ id: "hub", icon: "Início" }, { id: "celular", icon: "Celular" }] },
  { title: tk("rp.shell.you"), items: [{ id: "atleta", icon: "Equipe" }, { id: "evolucao", icon: "Tática" }, { id: "dinheiro", icon: "Caixa" }] },
  { title: tk("fm.nav.team"), items: [{ id: "vestiario", icon: "Camisa" }] },
  { title: tk("rp.shell.career"), items: [{ id: "radar", icon: "Olheiro" }, { id: "jornada", icon: "Calendário" }, { id: "trofeus", icon: "MAJOR" }] },
  { title: tk("fm.nav.world"), items: [{ id: "hltv", icon: "Rede", href: "draft5/noticias" }] },
];

const STATUS: Record<S.SoloSquadStatus, TranslationKey> = {
  SEM_CLUBE: tk("solo.semClube"), ACADEMIA: tk("roster.academia"), RESERVA: tk("solo.reserva"), TITULAR: tk("solo.titular"), ESTRELA: tk("solo.estrela"),
};

/** Quantos esperam. Chegou mais um: o número bate de leve. */
function Count({ n }: { n: number }) {
  const [was, keep] = useState({ n, up: false });
  if (was.n !== n) keep({ n, up: n > was.n });
  return n > 0 && <span key={n} className="fm-count" data-up={was.up || undefined}>{n}</span>;
}

export default function SoloNav({ s, page, counts, controls, profile, account }: {
  s: S.SoloCareerState;
  page: SoloPage;
  counts: Partial<Record<SoloPage, number>>;
  controls?: ReactNode;
  profile?: ReactNode;
  account?: ReactNode;
}) {
  const { t } = useI18n(),
    navId = useId(),
    club = S.getSoloClub(s),
    trust = Math.round(s.coachTrust);
  return (
    <>
      <details className="fm-brand" style={club ? { "--club": club.primaryColor } as CSSProperties : undefined}>
        <summary aria-label={t("career.menuGlobalDoRoadToMajor")}>
          <span className="fm-bars" aria-hidden="true" />
          <b>RTM</b> Road to Pro
        </summary>
        <div className="fm-brand-menu" data-menu>
          <a href="#hub">{t("app.central")}</a>
          <a href="#perfil">{t("career.perfil")}</a>
          {account}
          <a href="#draft5/noticias">{t("app.hltvVivo")}</a>
          <a href="#draft5/hall">{t("app.hallDaFama")}</a>
        </div>
      </details>
      <div className="fm-club pro-who" style={{ "--letters": s.player.nick.length } as CSSProperties}>
        {club && <span className="fm-club-mark" aria-hidden="true"><Logo id={club.id} /></span>}
        <a className="pro-face" href="#solo/atleta" aria-label={s.player.nick}>
          <Portrait size="sm" nick={s.player.nick} displayClubId={club?.id ?? ""} />
        </a>
        <div>
          <b className="fm-club-name" title={s.player.nick}>{s.player.nick}</b>
          <small className="pro-club">
            <span data-travel="solo-clube">{club ? <Logo id={club.id} /> : <Flag code={s.player.nationality} />}</span>
            <span>{club ? `${club.name} · ${t(STATUS[S.getSoloSquadStatus(s)])}` : t("solo.semClube")}</span>
          </small>
        </div>
        <dl>
          <div>
            <dt>OVR</dt>
            <dd><NumberShift value={S.getSoloOverall(s.player)} memory={`solo-${s.seed}:ovr`} place="above" /></dd>
          </div>
          {club ? (
            <div>
              <dt>{t("solo.confiancaDoCoach")}</dt>
              <dd className={trust < 35 ? "bad" : ""}><NumberShift value={trust} format={(n) => formatPercent(n / 100)} memory={`solo-${s.seed}:coach`} place="above" /></dd>
            </div>
          ) : (
            <div>
              <dt>ELO</dt>
              <dd><NumberShift value={s.elo} memory={`solo-${s.seed}:elo`} place="above" /></dd>
            </div>
          )}
        </dl>
        {club && <progress max={100} value={trust} aria-label={t("solo.confiancaDoCoach")} style={trust < 35 ? { "--fill": "var(--red)" } as CSSProperties : undefined} />}
      </div>
      <nav className="fm-nav" aria-label={t("rp.shell.sections")}>
        {MENU.map((group, g) => (
          <div className="fm-nav-group" key={g} role="group" aria-labelledby={group.title && `${navId}-${g}`}>
            {group.title && <h2 id={`${navId}-${g}`}>{t(group.title)}</h2>}
            {group.items.map(({ id, icon, href }) => {
              const n = counts[id] ?? 0,
                label = soloPageName(id);
              return (
                <a key={id} className="fm-nav-link" href={`#solo/${href ?? id}`} aria-current={page === id ? "page" : undefined}
                  aria-label={label + (n ? `, ${t("rp.shell.unread", { n })}` : "")}>
                  <Icon name={icon} size={18} />
                  <span>{label}</span>
                  <Count n={n} />
                </a>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="fm-tools">
        {(controls || profile) && <div className="fm-tool-row">{controls}{profile}</div>}
      </div>
    </>
  );
}
