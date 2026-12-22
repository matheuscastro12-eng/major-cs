import { useState } from "react";
import { playPackReveal, playUiTick } from "../../audio/soundEngine";
import * as U from "../../engine/ut/utEngine";
import { CAPSULE_TIER, num, pct, type Run } from "./adapters";
import { getUtTemplate } from "../../engine/ut/cards";
import Foil from "./Foil";
import { SquadStrip, Tag, ViewTabs } from "./UtParts";
const PAGE = 20;
type Category = "adesivos" | "autografos" | "lendas";
const CATEGORIES: { id: Category; label: string; capsules: U.UtCapsuleId[] }[] =
  [
    { id: "adesivos", label: "Adesivos Major", capsules: ["MAJOR", "SUICO"] },
    { id: "autografos", label: "Autógrafos", capsules: ["AUTOGRAFOS"] },
    { id: "lendas", label: "Lendas", capsules: ["ICONES"] },
  ];

/** A cápsula aberta em detalhe: chance de cada acabamento e o que de melhor pode sair. */
function CapsuleOffer({
  s,
  capsule: c,
  spinning,
  open,
}: {
  s: U.UtState;
  capsule: U.UtCapsule;
  spinning: boolean;
  open: () => void;
}) {
  const free = s.unopenedCapsules?.[c.id] ?? 0,
    short = c.price !== null && s.utCoins < c.price,
    stars = U.capsuleHighlights(c.id, 5);
  return (
    <section><i aria-hidden="true" className="ut-can" />
      <h2>
        {c.name} {free > 0 && <Tag tone="good">{free} no estoque</Tag>}
      </h2>
      <p>{c.description}</p>
      <table className="utv2-odds">
        <caption>Chance por giro</caption>
        <tbody>
          {(Object.entries(c.odds) as [U.CapsuleTier, number][])
            .filter(([, v]) => v > 0)
            .map(([tier, v]) => (
              <tr key={tier}>
                <th scope="row">
                  <span className="utv2-finish" data-tier={tier} />{" "}
                  {CAPSULE_TIER[tier]}
                </th>
                <td style={{ backgroundSize: `${100 * v}% 3px` }}>{pct(v)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <h3>Destaques desta cápsula</h3>
      <SquadStrip
        cards={stars.map((d) => ({
          id: d.templateId,
          nick: d.nick,
          overall: d.overall,
          role: d.role,
          realClubId: getUtTemplate(d.templateId)?.realClubId ?? "",
        }))}
      />
      <details>
        <summary>Chance exata de cada destaque</summary>
        {stars.map((d) => (
          <div className="row line" key={d.templateId}>
            <span>{d.label}</span>
            <b>
              {(d.chance * 100).toLocaleString("pt-BR", {
                maximumSignificantDigits: 2,
              })}
              %
            </b>
          </div>
        ))}
      </details>
      <button
        className="action"
        disabled={spinning || (!free && (c.price === null || short))}
        onClick={open}
      >
        {free
          ? "Abrir do estoque"
          : c.price === null
            ? "Ganhe no Major de fim de semana"
            : short
              ? `Faltam ${num(c.price - s.utCoins)}`
              : `Abrir por ${num(c.price)}`}
      </button>
    </section>
  );
}

type Spin = {
  key: number;
  reel: U.CapsuleDrop[];
  winnerIndex: number;
  card: U.UtCard;
};
export default function CapsulePanel({
  s,
  set,
  run,
}: {
  s: U.UtState;
  set: (s: U.UtState) => void;
  run: Run;
}) {
  const stockOf = (ids: U.UtCapsuleId[]) =>
      ids.reduce((n, id) => n + (s.unopenedCapsules?.[id] ?? 0), 0),
    // Abre onde já existe cápsula ganha.
    [category, browse] = useState<Category>(
      () => CATEGORIES.find((c) => stockOf(c.capsules) > 0)?.id ?? "adesivos",
    );
  const [spin, roll] = useState<Spin | null>(null),
    [stopped, stop] = useState(false),
    [rarity, sift] = useState<U.UtRarity | "">(""),
    [picked, pick] = useState<string[]>([]),
    [shown, more] = useState(PAGE),
    active = new Set(Object.values(s.activeSquad)),
    album = [...s.clubCards]
      .filter((c) => !rarity || c.rarity === rarity)
      .sort((a, b) => b.overall - a.overall),
    chosen = s.clubCards.filter((c) => picked.includes(c.id)),
    target = chosen.length ? U.tradeUpTarget(chosen[0].rarity) : null;
  function open(id: U.UtCapsuleId) {
    const r = U.openCapsule(s, id);
    run({
      ...r,
      message: r.ok ? "Cápsula aberta." : r.message,
    });
    if (!r.ok || !r.card) return;
    playUiTick();
    stop(false);
    roll({
      key: (spin?.key ?? 0) + 1,
      reel: r.reel,
      winnerIndex: r.winnerIndex,
      card: r.card,
    });
  }
  function land() {
    if (stopped || !spin) return;
    stop(true);
    playPackReveal(spin.card.rarity);
  }
  return (
    <>
      <ViewTabs
        label="Categorias de cápsula"
        value={category}
        onChange={browse}
        items={CATEGORIES.map((c) => ({
          id: c.id,
          label: c.label,
          count: stockOf(c.capsules),
        }))}
      />
      <div className="grid store capsules">
        {CATEGORIES.find((c) => c.id === category)!.capsules.map((id) => (
          <CapsuleOffer
            key={id}
            s={s}
            capsule={U.getUtCapsule(id)!}
            spinning={!!spin && !stopped}
            open={() => open(id)}
          />
        ))}
      </div>
      {spin && (
        <section aria-live="polite">
          <div className="reel">
            <div
              key={spin.key}
              className="strip60"
              style={{ "--stop": spin.winnerIndex } as React.CSSProperties}
              onAnimationEnd={land}
            >
              {spin.reel.map((d, i) => (
                <span
                  key={i}
                  className={
                    "drop " +
                    (d.isIcon ? "ICONE" : d.finish) +
                    (stopped && i === spin.winnerIndex ? " won" : "")
                  }
                >
                  <b>{d.nick}</b>
                  <small>{d.overall}</small>
                </span>
              ))}
            </div>
          </div>
          {stopped ? (
            <div className="reveal prize">
              <Foil c={spin.card} />
              <p>
                {CAPSULE_TIER[U.capsuleTierOf(spin.card.rarity)]}:{" "}
                {spin.card.nick}, {spin.card.overall} OVR.
              </p>
            </div>
          ) : (
            <button onClick={land}>Pular animação</button>
          )}
        </section>
      )}
      <section>
        <h2>
          Contrato de troca{" "}
          <small>
            {picked.length}/{U.TRADE_UP_SIZES.join(" ou ")}
          </small>
        </h2>
        <p>
          Marque no álbum 5 ou 10 cartas da mesma raridade, fora do quinteto.
          Elas viram uma da raridade seguinte.
          {target && ` Prêmio garantido: ${target}.`}
        </p>
        <div className="flex">
          <button
            className="action"
            disabled={!U.TRADE_UP_SIZES.includes(picked.length)}
            onClick={() => {
              const r = U.tradeUp(s, picked);
              run(r);
              if (!r.ok || !r.card) return;
              playPackReveal(r.card.rarity);
              pick([]);
            }}
          >
            Fechar contrato
          </button>
          <button disabled={!picked.length} onClick={() => pick([])}>
            Limpar seleção
          </button>
        </div>
      </section>
      <h2>
        Álbum <small>{s.clubCards.length} stickers</small>
      </h2>
      <div className="flex" role="group" aria-label="Raridade">
        {(["", ...U.UT_RARITIES] as const).map((r) => (
          <button
            key={r}
            className={r === rarity ? "on" : ""}
            aria-pressed={r === rarity}
            onClick={() => {
              sift(r);
              more(PAGE);
            }}
          >
            {r ? CAPSULE_TIER[U.capsuleTierOf(r)] : "Todos"}
          </button>
        ))}
      </div>
      <div className="cards">
        {album.slice(0, shown).map((c) => {
          const glued = s.stickerCardId === c.id,
            marked = picked.includes(c.id),
            blocked =
              !marked &&
              (active.has(c.id) ||
                picked.length >= 10 ||
                U.tradeUpTarget(c.rarity) === null ||
                (chosen.length > 0 && chosen[0].rarity !== c.rarity));
          return (
            <div key={c.id} className="sticked">
              <Foil c={c} />
              <button
                className={glued ? "on" : ""}
                aria-pressed={glued}
                onClick={() =>
                  set({ ...s, stickerCardId: glued ? undefined : c.id })
                }
              >
                {glued ? "Na arma, tirar" : "Colar na arma"}
              </button>
              <button
                className={marked ? "on" : ""}
                aria-pressed={marked}
                disabled={blocked}
                onClick={() =>
                  pick(
                    marked
                      ? picked.filter((id) => id !== c.id)
                      : [...picked, c.id],
                  )
                }
              >
                {active.has(c.id)
                  ? "Titular"
                  : marked
                    ? "No contrato"
                    : "Trocar"}
              </button>
            </div>
          );
        })}
      </div>
      {album.length > shown && (
        <button onClick={() => more(shown + PAGE)}>Mostrar mais</button>
      )}
    </>
  );
}
