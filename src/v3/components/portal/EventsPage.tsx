// Eventos: o que está sendo jogado, o que vem e quem levantou a taça nos que acabaram.
import type { ReactNode } from "react";
import { td, useI18n } from "../../i18n";
import type { PortalEvent } from "../../engine/hltv/desk";
import { placeText } from "../career/fmText";
import { moneyK } from "../career/fmWeek";
import { Icon } from "../CsIcons";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { Go } from "./bits";
import { Block } from "./Front";
import { Field } from "./MatchesPage";
import { cityOf, eventLine, weeksText } from "./text";
import type { PortalWorld } from "./worlds";

export default function EventsPage({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    // O calendário tem dezenas de copas on-line: a página conta os grandes e os nossos.
    events = world.desk().events.filter((e) => e.tier < 3 || e.mine),
    now = events.filter((e) => e.status === "AGORA"),
    next = events.filter((e) => e.status === "DEPOIS"),
    done = events.filter((e) => e.status === "FIM" && e.champion).reverse(),
    me = world.clubs.find((c) => c.id === world.clubId),
    row = (e: PortalEvent, body: ReactNode) => (
      <li key={e.id} data-mine={e.mine || undefined}>
        <Go href={world.eventHref?.(e.id)}>
          <span className="hl-when">{weeksText(e)}</span>
          <b>{e.major && <Icon name="MAJOR" size={16} />}{td(e.name)}</b>
          {body}
        </Go>
      </li>
    );
  return (
    <div className="hl-page">
      {now.map((e) => (
        <Block key={e.id} title={td(e.name)} note={eventLine(e)} href={world.eventHref?.(e.id)} more={t("fm.overview.seeTournament")}>
          <Field event={e} world={world} base={base} />
        </Block>
      ))}
      <div className="hl-two">
        {next.length > 0 && (
          <Block title={t("hltv.coming")}>
            <ol className="hl-events">{next.map((e) => row(e, <><span>{cityOf(e)}</span><span>{moneyK(e.prizePoolK)}</span></>))}</ol>
          </Block>
        )}
        {done.length > 0 && (
          <Block title={t("stage.champions")}>
            <ol className="hl-events" data-done>
              {done.map((e) => row(e, (
                <>
                  <span className="hl-champion">
                    <Icon name="MAJOR" size={16} />
                    <span aria-hidden="true"><Logo id={e.champion!.clubId} clubs={world.clubs} /></span>
                    <span className="hl-name">{world.eventHref ? e.champion!.name : <ClubLink id={e.champion!.clubId} clubs={world.clubs} base={base}>{e.champion!.name}</ClubLink>}</span>
                  </span>
                  <span>{me && e.place ? `${me.tag} ${placeText(e.place)}` : ""}</span>
                </>
              )))}
            </ol>
          </Block>
        )}
      </div>
    </div>
  );
}
