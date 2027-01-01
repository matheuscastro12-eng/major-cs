// Embaixo da campanha de quem foi campeão: o card pronto, à vista, com o link da pessoa quando ela tem um.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { shareLink, useInvite } from "../../../../state/invite";
import { stageArt, VENUE_THEMES } from "../../../data/tournaments";
import * as F from "../../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../../engine/career/fmCareer";
import { td, useI18n } from "../../../i18n";
import { useSendCard } from "../../sendCard";
import { finalGame, mapRecord } from "./campaignText";
import { drawTitleCard } from "./titleCard";
import type { TitleCard } from "./titleCard";
import "../../invite/invite.css";

/** O card sai no tema da tela, e muda com ele. */
const watchMode = (f: () => void) => {
  const eye = new MutationObserver(f);
  for (const el of document.querySelectorAll(".rtm")) eye.observe(el, { attributeFilter: ["data-color-mode"] });
  return () => eye.disconnect();
};
const modeNow = () => document.querySelector(".rtm")?.getAttribute("data-color-mode") ?? "dark";

export default function ShareTitle({ s, v }: { s: F.FmCareerState; v: FmCompetitionView }) {
  const { t, locale } = useI18n(),
    mode = useSyncExternalStore(watchMode, modeNow, () => "dark"),
    // O link nasce ou muda com esta tela aberta: o card acompanha.
    code = useInvite((i) => i.mine?.code),
    club = F.getUserClub(s),
    venue = VENUE_THEMES[v.tournament.venue],
    event = td(v.name),
    run = F.campaignOf(s, v.id, v.season),
    final = finalGame(v),
    text = t("title.post", { event, club: club.name, link: shareLink("card-campeao") }),
    card: TitleCard = {
      // Na imagem ninguém clica: sem o link da pessoa, fica só o endereço do jogo.
      club, event, link: shareLink(),
      word: t("title.did"),
      where: [t("pickem.temporada", { season: v.season }), v.tournament.lan ? td(venue.city) : t("landing.online")].join(" · "),
      facts: [
        ...(run ? [[t("balanco.series"), `${run.wins}–${run.series - run.wins}`] as const] : []),
        [t("title.maps"), mapRecord(v).join("–")],
        ...(final?.score ? [[t("title.final"), final.score.join("–")] as const] : []),
      ],
      arena: `/art/arena/${stageArt(v.tournament.venue)}.webp`,
      trophy: `/art/arena/trophy-${v.tournament.kind === "MAJOR" ? "major" : "cup"}.webp`,
      accent: venue.accent,
    },
    latest = useRef(card),
    [shot, show] = useState<string | null>(null),
    [state, send] = useSendCard({ kind: "card-campeao", name: `campeao-${club.tag}`, text, draw: () => drawTitleCard(card) });
  useEffect(() => { latest.current = card; });
  useEffect(() => {
    let url = "", gone = false;
    drawTitleCard(latest.current).then((blob) => {
      if (!gone) show((url = URL.createObjectURL(blob)));
    }, () => {});
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [mode, locale, code, v.id]);
  return (
    <section className="title-share" aria-labelledby="title-share">
      {shot ? <img src={shot} width={1600} height={900} alt={t("title.alt", { club: club.name, event })} /> : <span aria-hidden="true" />}
      <div>
        <h3 id="title-share">{t("title.show")}</h3>
        <div>
          <button type="button" disabled={state === "BUSY"} onClick={() => void send(true)}>{t("finale.toX")}</button>
          <button type="button" disabled={state === "BUSY"} onClick={() => void send(false)}>{t("finale.save")}</button>
          <a href="#convite">{t("invite.open")}</a>
          <span role="status">{state === "SAVED" ? t("finale.saved") : state === "FAILED" ? t("finale.failed") : ""}</span>
        </div>
      </div>
    </section>
  );
}
