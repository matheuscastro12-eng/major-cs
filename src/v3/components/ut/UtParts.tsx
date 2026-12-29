import { formatDate, formatPercent, td, tk, useI18n } from "../../i18n";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as U from "../../engine/ut/utEngine";
import { getUtTemplate } from "../../engine/ut/cards";
import Portrait from "../PlayerJerseyPortrait";
import NumberShift from "../motion/NumberShift";
import { num, pct, photoFirst, roleName, signed, type Run } from "./adapters";
import Foil from "./Foil";
import { useNow } from "./useNow";
import { Bar } from "../ui";
import "../../styles/utV2.css";

/** Frase do catálogo com pedaços de tela no lugar das variáveis: cada língua põe o destaque onde a frase dela pede. */
export function Phrase({ text, parts }: { text: string; parts: Record<string, ReactNode> }) {
  return text.split(/(\{\w+\})/).map((p, i) => <Fragment key={i}>{p[0] === "{" ? parts[p.slice(1, -1)] : p}</Fragment>);
}

/** A lista de prêmios é traduzida à parte: junto da frase, cada pedaço entre vírgulas casaria sozinho. */
function tdSentence(text: string): string {
  const lists: string[] = [],
    bare = text.replace(/: ([^:]*?, [^:]*?)\.(?= |$)/g, (all, list: string) => {
      const done = td(list);
      return done === list ? all : `: ⟦${lists.push(done) - 1}⟧.`;
    });
  return lists.reduce((out, list, i) => out.replace(`⟦${i}⟧`, () => list), td(bare));
}

/** Mensagem do motor: frase a frase se todas têm tradução, inteira se alguma só existe junto de outra. */
function tdMessage(message: string): string {
  const parts = message.split(/(?<=[.!?]) /),
    done = parts.map(tdSentence);
  return done.every((d, i) => d !== parts[i]) ? done.join(" ").replace(/(?<=[。！？]) /g, "") : tdSentence(message);
}
export function Message({ text }: { text: string }) {
  useI18n();
  return tdMessage(text);
}

/** Troca de visão dentro da mesma tela. */
export function ViewTabs<T extends string>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: T;
  items: { id: T; label: string; count?: number }[];
  onChange: (id: T) => void;
}) {
  useI18n();
  return (
    <div className="utv2-tabs" role="group" aria-label={label}>
      {items.map((t) => (
        <button
          key={t.id}
          className={t.id === value ? "on" : ""}
          aria-pressed={t.id === value}
          onClick={() => onChange(t.id)}
        >
          {td(t.label)}
          {!!t.count && <span className="badge">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Countdown({ to }: { to: number }) {
  const { t } = useI18n(),
    left = Math.max(0, Math.floor((to - useNow()) / 1000)),
    days = Math.floor(left / 86_400),
    two = (n: number) => String(n).padStart(2, "0"),
    clock = `${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  return (
    <time
      className="utv2-countdown"
      role="timer"
      dateTime={new Date(to).toISOString()}
    >
      {days > 0 && `${t("ut.clock.days", { n: days })} `}
      {clock}
    </time>
  );
}

/** Números lado a lado, no topo de uma tela. */
export function Stats({ items }: { items: [string, ReactNode][] }) {
  useI18n();
  return (
    <dl className="utv2-stats">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{td(label)}</dt>
          <dd>{typeof value === "number" ? num(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Tag({
  tone,
  children,
}: {
  tone?: "hot" | "good" | "bad";
  children: ReactNode;
}) {
  return <span className={"utv2-tag " + (tone ?? "")}>{children}</span>;
}

/** Os rostos de um quinteto. */
export function SquadStrip({
  cards,
}: {
  cards: Pick<
    U.UtCard,
    "id" | "nick" | "realClubId" | "overall" | "role"
  >[];
}) {
  return (
    <ul className="utv2-strip">
      {cards.map((c) => (
        <li key={c.id}>
          <Portrait ut size="sm" nick={c.nick} displayClubId={c.realClubId} />
          <b>{c.nick}</b>
          <small>
            {c.overall} {roleName(c.role)}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** Tabela de chances. */
export function Odds({
  caption,
  rows,
  head = [tk("ut.odds.perCard"), tk("ut.odds.inPack")],
}: {
  caption: string;
  head?: string[];
  rows: { label: string; values: number[] }[];
}) {
  const { t } = useI18n();
  return (
    <table className="utv2-odds">
      <caption>{td(caption)}</caption>
      <thead>
        <tr>
          <th scope="col">{t("ut.odds.band")}</th>
          {head.map((h) => (
            <th scope="col" key={h}>
              {td(h)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row">{td(r.label)}</th>
            {r.values.map((v, i) => (
              <td key={i} style={{ backgroundSize: `${100 * v}% 3px` }}>{v ? pct(v) : "—"}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const DRAW_LABEL: Record<U.UtRewardDraw, string> = {
  ICONE: tk("ut.reward.icon"),
  MAJOR_MVP: tk("ut.reward.majorMvp"),
  TOTW: tk("ut.reward.totw"),
};

/** O prêmio aberto: cada item, o que pode sair dele e as cartas possíveis com rosto. */
export function RewardDetail({ s, reward }: { s: U.UtState; reward: U.UtReward }) {
  const { t } = useI18n(),
    now = useNow(60_000),
    card = reward.templateId && getUtTemplate(reward.templateId),
    pool = reward.draw ? U.rewardPool(reward.draw, now) : [];
  return (
    <ul className="utv2-reward">
      {!!reward.coins && (
        <li>
          <Phrase text={t("ut.coins")} parts={{ n: <b>{num(reward.coins)}</b> }} />
        </li>
      )}
      {(Object.entries(reward.packs ?? {}) as [U.UtPackId, number][]).map(
        ([id, n]) => {
          const pack = U.getUtPack(id)!;
          return (
            <li key={id}><i className="ut-award" aria-hidden="true" />
              <b>{td(`${n}× ${pack.name}`)}</b>{" "}
              <small>{t("ut.reward.packOdds", { n: pack.cards, pct: pct(U.packOverallBands(U.packNow(s, pack))[0].perPack) })}</small>
            </li>
          );
        },
      )}
      {(Object.entries(reward.capsules ?? {}) as [U.UtCapsuleId, number][]).map(
        ([id, n]) => (
          <li key={id}>
            <b>{td(`${n}× ${U.getUtCapsule(id)!.name}`)}</b>
          </li>
        ),
      )}
      {!!reward.evoTickets && (
        <li>
          <b>{td(`${reward.evoTickets}× Ticket EVO`)}</b>{" "}
          <small>{t("ut.reward.ticketUse")}</small>
        </li>
      )}
      {reward.cosmeticIds?.map((id) => {
        const item = U.getUtCosmetic(id)!;
        return (
          <li key={id}>
            <b>{td(item.name)}</b> <small>{td(item.description)}</small>
          </li>
        );
      })}
      {reward.coachId && (
        <li>
          <b>{t("hltv.coach")} {U.findCoach(reward.coachId)?.nick}</b>
        </li>
      )}
      {card && (
        <li>
          <b>{td(card.editionTitle ?? card.nick)}</b>{" "}
          <small>{t("ut.ovrDetail", { ovr: card.overall, detail: roleName(card.role) })}</small>
        </li>
      )}
      {reward.draw && (
        <li>
          <b>{td(DRAW_LABEL[reward.draw])}</b>{" "}
          <small>{t("ut.reward.pool", { n: pool.length })}</small>
          <SquadStrip
            cards={photoFirst(pool)
              .slice(0, 5)
              .map((c) => ({ ...c, id: c.templateId }))}
          />
        </li>
      )}
    </ul>
  );
}

/** Quantos packs ainda se abrem hoje. No teto, diz que acabou e quando o dia vira. */
export function PackDay({ s }: { s: U.UtState }) {
  const { t } = useI18n(),
    now = useNow(60_000),
    { opened, max, left } = U.packsToday(s, now),
    odds = U.fullOddsAt(s, now);
  return (
    <section>
      <Bar label={t("ut.pace.today")} value={Math.min(opened, max)} max={max} text={t("ut.nOf", { n: opened, max })} tone={left ? undefined : "good"} />
      <p role="status">
        {left ? t(left === 1 ? "ut.pace.left.one" : "ut.pace.left.other", { n: left }) : <b>{td(U.packLimitMessage(s, now))}</b>}{" "}
        <Phrase text={t("ut.pace.turns")} parts={{ time: <Countdown to={U.nextPackDay(now)} /> }} />
      </p>
      {odds && <p>{t("ut.pace.odds", { date: shortDay(odds) })}</p>}
    </section>
  );
}

const shortDay = (at: number) => formatDate(new Date(at), { day: "2-digit", month: "2-digit" });

/** Prêmios já ganhos que ainda vão chegar, com o dia de cada um. */
export function OnTheWay({ s }: { s: U.UtState }) {
  const { t } = useI18n(),
    now = useNow(60_000),
    items = [
      ...U.packsOnTheWay(s, now).map((p) => ({ at: p.at, name: td(U.getUtPack(p.id)?.name ?? p.id) })),
      ...U.cardsOnTheWay(s, now).map(({ card, at }) => ({ at, name: `${card.nick}, ${t("ut.ovrDetail", { ovr: card.overall, detail: roleName(card.role) })}` })),
    ].sort((a, b) => a.at - b.at);
  if (!items.length) return null;
  return (
    <section>
      <h2>
        {t("ut.pace.way")} <small>{items.length}</small>
      </h2>
      <p>{t("ut.pace.wayNote")}</p>
      <ul className="utv2-reward">
        {items.map(({ at, name }, i) => (
          <li key={i}>
            <b>{name}</b> <small>{t("ut.pace.arrives", { date: shortDay(at) })}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** O que a carta nova põe na chance de um jogo parelho, e o botão que faz a troca. */
function Fit({ s, c, week, run }: { s: U.UtState; c: U.UtCard; week: string; run: Run }) {
  const { t } = useI18n();
  if (Object.values(s.activeSquad).includes(c.id)) return <Tag tone="good">{t("fm.offer.starter")}</Tag>;
  const next = U.setSquadCard(s, c.role, c.id);
  // O mesmo jogador em outra vaga, ou uma partida aberta: a carta diz por que não entra.
  if (!next.ok) return <small><Message text={next.message} /></small>;
  const out = s.clubCards.find((x) => x.id === s.activeSquad[c.role]),
    worth = U.cardPoints(s, c),
    points = Math.round((worth?.points ?? 0) * 10) / 10,
    swap = { points: signed(points), nick: out ? `${out.nick} (${U.weekOverall(out, week)})` : "" };
  // OVR maior e chance menor: quem explica é a química.
  if (out && worth && points <= 0) return <small>{t(points < 0 && U.weekOverall(c, week) > U.weekOverall(out, week) ? "ut.stage.chem" : "ut.stage.bench", swap)}</small>;
  return (
    <>
      {(!out || worth) && <small data-up>{out ? t("ut.card.swap", swap) : t("ut.stage.fills", { role: roleName(c.role) })}</small>}
      <button onClick={() => run(next)}>{t("ut.stage.play")}</button>
    </>
  );
}

/** Carta que o clube ainda não tinha anda uma página do álbum: é o motivo de querer quem não entra no quinteto. */
function AlbumStep({ s, c }: { s: U.UtState; c: U.UtCard }) {
  const { t } = useI18n(),
    page = U.albumPageOf(s, c);
  if (!page || s.clubCards.filter((x) => x.playerId === c.playerId && x.realClubId === c.realClubId).length > 1) return null;
  const { have, club } = page;
  return (
    <a className="ut-step" href={`#ut/album/${club.id}`}>
      {have === U.ALBUM_SLOTS ? t("ut.album.closed", { club: club.name }) : t("ut.album.step", { club: club.name, n: have, max: U.ALBUM_SLOTS })}
    </a>
  );
}

/** A chance contra o próximo do Rivals com o quinteto de agora: escalou, ela anda. */
function NextChance({ s }: { s: U.UtState }) {
  const { t } = useI18n(),
    { rival } = U.rivalsFixture(s),
    chance = U.utChance(U.clubFixture(s, rival));
  if (chance === null) return null;
  return (
    <p>
      {t("ut.stage.chance", { rival: rival.name })}{" "}
      <b><NumberShift value={Math.round(chance * 100)} format={(n) => formatPercent(n / 100)} formatDiff={(n) => t("ut.casa.star.adds", { points: n })} place="below" /></b>
    </p>
  );
}

/** A melhor carta primeiro, o resto ao lado, e quanto cada uma melhora o quinteto. */
function StageCards({ s, cards, run }: { s: U.UtState; cards: U.UtCard[]; run: Run }) {
  const [week] = useState(() => U.weekOf(Date.now())),
    [best, ...others] = U.withFire(cards, week).sort((a, b) => U.weekOverall(b, week) - U.weekOverall(a, week));
  return (
    <div className="utv2-stage-cards" data-alone={!others.length || undefined}>
      <div className="utv2-stage-best">
        <Foil c={best} />
        <Fit s={s} c={best} week={week} run={run} />
        <AlbumStep s={s} c={best} />
      </div>
      {others.length > 0 && (
        <ul className="utv2-stage-rest">
          {others.map((c) => (
            <li key={c.id}>
              <Foil c={c} />
              <Fit s={s} c={c} week={week} run={run} />
              <AlbumStep s={s} c={c} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Palco de abertura. */
export function RevealStage({
  title: raw,
  cards,
  s,
  run,
  onClose,
}: {
  title: string;
  cards: U.UtCard[];
  s: U.UtState;
  run: Run;
  onClose: () => void;
}) {
  const { t } = useI18n(),
    title = tdMessage(raw),
    stage = useRef<HTMLDialogElement>(null),
    head = useRef<HTMLHeadingElement>(null),
    open = cards.length > 0;
  useEffect(() => {
    if (!open) return stage.current?.close();
    stage.current?.showModal();
    // O foco cairia no link do rodapé, e a melhor carta sairia da tela por cima.
    head.current?.focus({ preventScroll: true });
    stage.current?.scrollTo(0, 0);
  }, [open]);
  return (
    <dialog
      ref={stage}
      className="utv2-stage"
      aria-label={title}
      onClose={onClose}
    >
      {open && (
        <>
          <header>
            <h2 ref={head} tabIndex={-1}>{title}</h2>
            <NextChance s={s} />
          </header>
          <StageCards key={cards[0].id} s={s} cards={cards} run={run} />
          <div className="flex">
            <button className="action" onClick={() => stage.current?.close()}>
              {t("ut.stage.keep")}
            </button>
            <a href="#ut/elenco">{t("ut.stage.squad")}</a>
          </div>
        </>
      )}
    </dialog>
  );
}
