import { td, t as i18nT } from "../../i18n";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import * as U from "../../engine/ut/utEngine";
import { getUtTemplate } from "../../engine/ut/cards";
import Portrait from "../PlayerJerseyPortrait";
import { num, pct, photoFirst } from "./adapters";
import Foil, { CardPortrait } from "./Foil";
import { useNow } from "./useNow";
import "../../styles/utV2.css";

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
  return (
    <div className="utv2-tabs" role="group" aria-label={label}>
      {items.map((t) => (
        <button
          key={t.id}
          className={t.id === value ? "on" : ""}
          aria-pressed={t.id === value}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {!!t.count && <span className="badge">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Countdown({ to }: { to: number }) {
  const left = Math.max(0, Math.floor((to - useNow()) / 1000)),
    days = Math.floor(left / 86_400),
    two = (n: number) => String(n).padStart(2, "0"),
    clock = `${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  return (
    <time
      className="utv2-countdown"
      role="timer"
      dateTime={new Date(to).toISOString()}
    >
      {days > 0 && `${days}d `}
      {clock}
    </time>
  );
}

/** Números lado a lado, no topo de uma tela. */
export function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="utv2-stats">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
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
            {c.overall} {c.role}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** Uma carta que ainda não é de ninguém: vitrine, prêmio, destaque de pack. */
export function TemplateCard({
  t,
  children,
}: {
  t: U.UtCardTemplate;
  children?: ReactNode;
}) {
  return (
    <div className={"foil " + t.rarity}>
      <CardPortrait
        nick={t.nick}
        club={t.realClubId}
        metric={t.overall}
        role={t.role}
      />
      <div className="edition">{t.editionTitle ?? t.rarity}</div>
      {children}
    </div>
  );
}

/** Tabela de chances. */
export function Odds({
  caption,
  rows,
  head = ["Por carta", "No pack"],
}: {
  caption: string;
  head?: string[];
  rows: { label: string; values: number[] }[];
}) {
  return (
    <table className="utv2-odds">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{td("Faixa")}</th>
          {head.map((h) => (
            <th scope="col" key={h}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row">{r.label}</th>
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
  ICONE: "Um Ícone",
  MAJOR_MVP: "Um Major MVP",
  TOTW: "Uma carta da Seleção da Semana",
};

/** O prêmio aberto: cada item, o que pode sair dele e as cartas possíveis com rosto. */
export function RewardDetail({ reward }: { reward: U.UtReward }) {
  const now = useNow(60_000),
    card = reward.templateId && getUtTemplate(reward.templateId),
    pool = reward.draw ? U.rewardPool(reward.draw, now) : [];
  return (
    <ul className="utv2-reward">
      {!!reward.coins && (
        <li>
          <b>{num(reward.coins)}</b> {td("moedas")}
        </li>
      )}
      {(Object.entries(reward.packs ?? {}) as [U.UtPackId, number][]).map(
        ([id, n]) => {
          const pack = U.getUtPack(id)!;
          return (
            <li key={id}><i className="ut-award" aria-hidden="true" />
              <b>
                {n}{td("×")} {pack.name}
              </b>{" "}
              <small>
                {pack.cards} {td("cartas,")} {pct(U.packOverallBands(pack)[0].perPack)}{" "}
                {td("de sair 88+")}
              </small>
            </li>
          );
        },
      )}
      {(Object.entries(reward.capsules ?? {}) as [U.UtCapsuleId, number][]).map(
        ([id, n]) => (
          <li key={id}>
            <b>
              {n}{td("×")} {U.getUtCapsule(id)!.name}
            </b>
          </li>
        ),
      )}
      {!!reward.evoTickets && (
        <li>
          <b>{reward.evoTickets}{td("× Ticket EVO")}</b>{" "}
          <small>{td("paga a entrada numa trilha")}</small>
        </li>
      )}
      {reward.cosmeticIds?.map((id) => {
        const item = U.getUtCosmetic(id)!;
        return (
          <li key={id}>
            <b>{item.name}</b> <small>{item.description}</small>
          </li>
        );
      })}
      {reward.coachId && (
        <li>
          <b>{i18nT("hltv.coach")} {U.findCoach(reward.coachId)?.nick}</b>
        </li>
      )}
      {card && (
        <li>
          <b>{card.editionTitle ?? card.nick}</b>{" "}
          <small>
            {card.overall} {td("OVR,")} {card.role}
          </small>
        </li>
      )}
      {reward.draw && (
        <li>
          <b>{DRAW_LABEL[reward.draw]}</b>{" "}
          <small>{pool.length} {td("possíveis, chances iguais")}</small>
          <SquadStrip
            cards={photoFirst(pool)
              .slice(0, 5)
              .map((t) => ({ ...t, id: t.templateId }))}
          />
        </li>
      )}
    </ul>
  );
}

/** Palco de abertura: a melhor carta primeiro, o resto ao lado. */
export function RevealStage({
  title,
  cards,
  onClose,
  children,
}: {
  title: string;
  cards: U.UtCard[];
  onClose: () => void;
  children?: ReactNode;
}) {
  const stage = useRef<HTMLDialogElement>(null),
    open = cards.length > 0;
  useEffect(() => {
    if (open) stage.current?.showModal();
    else stage.current?.close();
  }, [open]);
  const [best, ...others] = [...cards].sort((a, b) => b.overall - a.overall);
  return (
    <dialog
      ref={stage}
      className="utv2-stage"
      aria-label={title}
      onClose={onClose}
    >
      {best && (
        <>
          <h2>{title}</h2>
          <div className="utv2-stage-cards" key={best.id}>
            <div className="utv2-stage-best">
              <Foil c={best} />
              <p>
                {td("Melhor carta:")} {best.nick}, {best.overall} {td("OVR")}
                {best.untradeable && ", intransferível"}
              </p>
            </div>
            <div className="cards utv2-stage-rest">
              {others.map((c) => (
                <Foil key={c.id} c={c} />
              ))}
            </div>
          </div>
          <div className="flex">
            {children}
            <button onClick={() => stage.current?.close()}>
              {td("Guardar no clube")}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
