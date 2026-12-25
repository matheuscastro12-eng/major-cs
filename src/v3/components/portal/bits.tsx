// Peças do portal: a linha da partida, o fato desenhado, a foto da notícia e o movimento do ranking.
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { formatNumber, t, td, useI18n } from "../../i18n";
import { isEventPhoto, playerPhoto } from "../../data/playerPhotos";
import type { RealClub } from "../../data/realTeams";
import { talkNow } from "../../engine/hltv/desk";
import type { MatchGroup, PortalMatch, PortalSide, Star, Today } from "../../engine/hltv/desk";
import type { HltvArticle, HltvFact } from "../../engine/hltv/hltvEngine";
import type { HltvTrust } from "../../engine/hltv/tale";
import { roundName } from "../career/bracket";
import { moneyK } from "../career/fmWeek";
import { FormMark } from "../career/FormMark";
import AcademyPortraitSvg from "../AcademyPortraitSvg";
import { Icon } from "../CsIcons";
import { useOwn } from "../ownFace";
import { Logo } from "../PlayerJerseyPortrait";
import { pageHref, stageText, whenText } from "./text";
import type { PortalWorld } from "./worlds";

/** Link quando há para onde ir; o mesmo bloco, sem clique, quando não há. */
export const Go = ({ href, className, children, ...rest }: { href?: string; className?: string; children: ReactNode } & Record<`data-${string}`, string | boolean | undefined>) =>
  href ? <a href={href} className={className} {...rest}>{children}</a> : <div className={className} {...rest}>{children}</div>;

/** Endereço de algo que o save já não guarda. */
export const Gone = ({ base }: { base: string }) => (
  <div className="hl-gone">
    <p>{t("hltv.gone")}</p>
    <a className="action" href={base + "noticias"}>{t("hltv.toFront")}</a>
  </div>
);

export function Move({ by }: { by: number }) {
  const { t } = useI18n();
  if (!by) return <span className="hl-move" title={t("hltv.mesmaPosicao")}>–</span>;
  return (
    <span className="hl-move" data-dir={by > 0 ? "up" : "down"} title={`${t(by > 0 ? "hltv.subiu" : "hltv.caiu")} ${Math.abs(by)}`}>
      {by > 0 ? "▲" : "▼"}{Math.abs(by)}
    </span>
  );
}

const Side = ({ side, clubs, flip }: { side: PortalSide; clubs: RealClub[]; flip?: boolean }) => (
  <span className="hl-side" data-flip={flip || undefined}>
    <span aria-hidden="true"><Logo id={side.clubId} clubs={clubs} /></span>
    <span className="hl-name">{side.name}</span>
  </span>
);

/** Placar com quem perdeu apagado. Sem placar, o formato da série. */
export const Score = ({ m }: { m: Pick<PortalMatch, "score" | "won" | "bestOf"> }) => (
  <b className="hl-score">
    {m.score ? (
      <><span data-lost={m.won === 1 || undefined}>{m.score[0]}</span>–<span data-lost={m.won === 0 || undefined}>{m.score[1]}</span></>
    ) : `BO${m.bestOf}`}
  </b>
);

export function MatchRow({ m, clubs, base, label }: { m: PortalMatch; clubs: RealClub[]; base: string; label?: string }) {
  return (
    <Go className="hl-match" href={m.loose ? undefined : pageHref(base, "partida", m.id)} data-mine={m.mine || undefined} data-won={m.won === null ? undefined : String(m.won)}>
      {label !== undefined && <span className="hl-round">{label}</span>}
      <Side side={m.sides[0]} clubs={clubs} flip />
      <Score m={m} />
      <Side side={m.sides[1]} clubs={clubs} />
    </Go>
  );
}

/** O jogo na página de um dos dois: o resultado dele, contra quem, quando e onde. */
export function RivalRow({ m, world, base, note = td(m.event.name) }: { m: PortalMatch; world: PortalWorld; base: string; note?: string }) {
  return (
    <Go className="hl-rival" href={m.loose ? undefined : pageHref(base, "partida", m.id)}>
      <span className="hl-forms">{m.won !== null && <FormMark r={m.won ? "D" : "V"} />}</span>
      <span aria-hidden="true"><Logo id={m.sides[1].clubId} clubs={world.clubs} /></span>
      <span className="hl-deal"><b>{m.sides[1].name}</b><span>{[whenText(m.absWeek, world.absWeek, m.day), note].filter(Boolean).join(" · ")}</span></span>
      <Score m={m} />
    </Go>
  );
}

/** Um campeonato e os jogos dele, por rodada. Quando é a mesma em todos, ela sobe para o título. */
export function MatchGroups({ groups, clubs, base, eventHref }: { groups: MatchGroup[]; clubs: RealClub[]; base: string; eventHref?: (m: MatchGroup) => string | undefined }) {
  return groups.map((g) => {
    const rounds = [...new Set(g.matches.map(stageText))],
      stages = new Set(g.matches.map((m) => m.stage?.key)),
      /** O que a linha da rodada diz: a fase só entra quando há mais de uma. */
      roundOf = (m: PortalMatch) => (m.stage && stages.size === 1 ? roundName(m.stage.round) : stageText(m));
    return (
      <div className="hl-group" key={g.event.name}>
        <Go className="hl-event" href={eventHref?.(g)}>
          <b>{td(g.event.name)}</b>
          {rounds.length === 1 && <span>{rounds[0]}</span>}
        </Go>
        {rounds.map((round) => {
          const list = g.matches.filter((m) => stageText(m) === round);
          return (
            <Fragment key={round}>
              {rounds.length > 1 && round && <span className="hl-round">{roundOf(list[0])}</span>}
              {list.map((m) => <MatchRow key={m.id} m={m} clubs={clubs} base={base} />)}
            </Fragment>
          );
        })}
      </div>
    );
  });
}

const Crest = ({ id, clubs }: { id: string; clubs: RealClub[] }) => <Logo id={id} clubs={clubs} />;

/** O fato da notícia desenhado: placar entre os escudos, de onde para onde e por quanto, quem ficou de fora, posição antes e depois, sequência. */
export function Fact({ fact, clubs }: { fact: HltvFact; clubs: RealClub[] }) {
  switch (fact.kind) {
    case "PLACAR": {
      const { clubIds: [a, b], score, ranks } = fact,
        won = score[0] > score[1] ? 0 : 1;
      return (
        <span className="hl-fact" aria-hidden="true">
          {fact.trophy && <Icon name="MAJOR" size={24} />}
          {ranks && <em>#{ranks[0]}</em>}
          <Crest id={a} clubs={clubs} />
          <b><span data-lost={won === 1 || undefined}>{score[0]}</span>–<span data-lost={won === 0 || undefined}>{score[1]}</span></b>
          <Crest id={b} clubs={clubs} />
          {ranks && <em>#{ranks[1]}</em>}
        </span>
      );
    }
    case "NEGOCIO":
      return (
        <span className="hl-fact" aria-hidden="true">
          {fact.from ? <Crest id={fact.from} clubs={clubs} /> : <em>{t("solo.semClube")}</em>}
          <Icon name="Avançar" size={16} />
          <Crest id={fact.to} clubs={clubs} />
          {fact.priceK > 0 && <b>{moneyK(fact.priceK)}</b>}
        </span>
      );
    case "SAIDA":
      return (
        <span className="hl-fact" aria-hidden="true">
          <Crest id={fact.clubId} clubs={clubs} />
          <Icon name="Avançar" size={16} />
          <em>{t(fact.to === "LIVRE" ? "solo.semClube" : `hltv.out.${fact.to}`)}</em>
        </span>
      );
    case "POSICAO":
      return (
        <span className="hl-fact" aria-hidden="true">
          <Crest id={fact.clubId} clubs={clubs} />
          <b><span data-lost>#{fact.from}</span> <Icon name="Avançar" size={16} /> #{fact.to}</b>
          <Move by={fact.from - fact.to} />
        </span>
      );
    case "SEQUENCIA":
      return (
        <span className="hl-fact" aria-hidden="true">
          <Crest id={fact.clubId} clubs={clubs} />
          {[...fact.form].reverse().map((r, i) => <b key={i} className={"hl-form " + r}>{t(r === "V" ? "data.enum.v" : "data.enum.d")}</b>)}
        </span>
      );
    case "PATCH":
    case "EVENTO":
      return null;
  }
}

/** O quanto a notícia é certa: o círculo enche de boato a oficial, e a palavra diz qual é. Notícia de save antigo não tem. */
export const Trust = ({ is }: { is?: HltvTrust }) => (is ? <span className="hl-trust" data-is={is}>{t(`hltv.trust.${is}`)}</span> : null);

/** A partir daqui o assunto está quente. */
const HOT = 300;
/** Quanta gente está comentando. Notícia de save antigo não guardou. */
export function Talk({ a, today }: { a: HltvArticle; today: Today }) {
  const n = talkNow(a, today);
  return n === null ? null : <span className="hl-talk" data-hot={n >= HOT || undefined}><Icon name="Comentários" size={14} />{formatNumber(n)}</span>;
}

/** A linha de cima do título: o fato desenhado e o quanto ele é certo. */
export const Kicker = ({ fact, trust, clubs }: { fact: HltvFact | null; trust?: HltvTrust; clubs: RealClub[] }) => (
  <span className="hl-kicker">
    {fact && <Fact fact={fact} clubs={clubs} />}
    <Trust is={trust} />
  </span>
);

/** A foto inteira de quem a notícia fala, sobre a cor do clube. Sem foto, o escudo grande ou o número que é a notícia; drawn troca o escudo pelo rosto desenhado do jogo. */
export function Photo({ star, clubId, clubs, mark, art, eager, drawn }: { star: Star | null; clubId: string | null; clubs: RealClub[]; mark?: string; art?: string; eager?: boolean; drawn?: boolean }) {
  const [bad, fail] = useState<string[]>([]),
    mine = useOwn(star?.nick ?? ""),
    url = star && !mine ? playerPhoto(star.nick, false, bad) : undefined;
  if (star && mine) return <span className="hl-photo" data-kind="drawn"><AcademyPortraitSvg nick={star.nick} playerId={mine.id} club={mine.club} look={mine.look} /></span>;
  if (url)
    return (
      <span className="hl-photo" data-kind={isEventPhoto(url) ? "event" : "cut"}>
        <img src={url} alt={star!.nick} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => fail((a) => [...a, url])} />
      </span>
    );
  if (art) return <span className="hl-photo" data-kind="art"><img src={art} alt="" loading={eager ? "eager" : "lazy"} decoding="async" /></span>;
  if (mark) return <span className="hl-photo" data-kind="mark" aria-hidden="true"><b>{mark}</b></span>;
  if (drawn && star) return <span className="hl-photo" data-kind="drawn"><AcademyPortraitSvg nick={star.nick} club={clubs.find((c) => c.id === clubId)} /></span>;
  return clubId ? <span className="hl-photo" data-kind="crest"><Crest id={clubId} clubs={clubs} /></span> : null;
}
