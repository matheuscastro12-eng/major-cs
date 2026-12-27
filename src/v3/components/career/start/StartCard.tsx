// As primeiras semanas na tela. Na Visão Geral, o capítulo com quem está nele e o que fazer; na tela de destino, uma linha que
// diz o passo e, feito o passo, o que mudou.
import { useEffect, useState } from "react";
import { trackStory } from "../../../../state/track";
import * as F from "../../../engine/career/fmCareer";
import { rushDebut } from "../../../engine/career/firstMatch";
import type { TranslationKey } from "../../../i18n";
import { t, td, useI18n } from "../../../i18n";
import { Icon } from "../../CsIcons";
import NumberShift from "../../motion/NumberShift";
import { go } from "../../motion/screen";
import Portrait from "../../PlayerJerseyPortrait";
import { ppText } from "../deal/dealText";
import { BASE, CALLS_SUB, CHEM_SUB, fmHref, parseFmHash, PHONE, stopHref } from "../fmRoutes";
import { moneyK } from "../fmWeek";
import { PAGE_NAME } from "../pageName";
import OutingDialog from "../offgame/OutingDialog";
import "./start.css";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void };
type Who = { id: string; nick: string };
interface Scene {
  title: string;
  text: string;
  who: Who[];
  /** A tela em que o capítulo se resolve, e o que fazer nela. */
  href?: string;
  go?: string;
  guide?: string;
  /** Entrosamento da dupla: agora, e antes quando mudou. */
  duo?: { now: number; was?: number };
}
const k = (key: string) => `start.${key}` as TranslationKey;

/** O capítulo de hoje em palavras: a cena, o caminho e, quando acabou, o que mudou. */
function sceneOf(s: F.FmCareerState, { id, mark }: F.StartChapter): Scene {
  const pair = F.startPair(s),
    duo = pair ?? [],
    [a, b] = [pair?.[0].nick ?? "", pair?.[1].nick ?? ""],
    story = F.startOf(s)!,
    five = F.getUserClub(s).players.filter((p) => p.isStarter),
    facts = mark?.facts ?? {},
    say = (key: string, more: Record<string, string | number> = {}) => t(k(key), { a, b, ...more }),
    chem = fmHref("vestiario", CHEM_SUB),
    next = s.clubs.find((c) => c.id === s.nextOpponentId)?.name ?? "";
  switch (id) {
    case "BRIGA":
      return mark
        ? { who: duo, title: say(`BRIGA.${mark.end}`), text: say("BRIGA.learn"), duo: { was: Number(facts.was), now: Number(facts.now) }, href: chem, go: say("BRIGA.see") }
        : { who: duo, title: say("BRIGA"), text: `${say(`BRIGA.${story.clash}`)} ${say("BRIGA.now")}`, duo: { now: pair ? Math.round(F.affinityOf(s, ...pair)) : 0 }, href: chem };
    case "CHAMADA": {
      const caller = five.find((p) => p.role === "IGL") ?? five[0],
        who = caller ? [caller] : [];
      return mark
        ? { who, title: say("CHAMADA.done", { call: t(`calls.name.${facts.key}` as TranslationKey) }), text: say("CHAMADA.doneText", { was: facts.was, now: facts.now }) }
        : { who, title: say("CHAMADA", { nick: caller?.nick ?? "" }), text: say("CHAMADA.text"), href: fmHref("staff", CALLS_SUB), go: say("CHAMADA.go"), guide: say("CHAMADA.guide") };
    }
    case "ESTREIA": {
      const friends = story.marks.some((m) => m.id === "BRIGA" && m.end !== "PULOU"),
        trades = Number(facts.trades ?? 0);
      return mark
        ? { who: duo, title: say(`ESTREIA.${mark.end}`, { score: facts.score }), text: `${trades > 0 && pair ? `${say("ESTREIA.trades", { n: trades })} ` : ""}${say(mark.end === "VENCEU" ? "ESTREIA.won" : "ESTREIA.lost")}` }
        : { who: duo, title: say("ESTREIA", { rival: next }), text: pair ? say(friends ? "ESTREIA.friends" : "ESTREIA.cold") : "", go: say("ESTREIA.go") };
    }
    case "VIDEO":
      return mark
        ? { who: [], title: say("VIDEO.done"), text: [facts.what && `${td(String(facts.what)).replace(/[.。]$/, "")}.`, say("VIDEO.doneText")].filter(Boolean).join(" ") }
        : { who: [], title: say("VIDEO", { rival: next }), text: say("VIDEO.text"), href: fmHref("sala"), go: say("VIDEO.go"), guide: say("VIDEO.guide") };
    case "TREINO":
      return mark
        ? { who: [], title: say("TREINO.done", { club: facts.club }), text: say("TREINO.doneText") }
        : { who: [], title: say("TREINO"), text: say("TREINO.text"), href: fmHref("treinos"), go: say("TREINO.go"), guide: say("TREINO.guide") };
    case "PLANO": {
      const p = mark ? five.find((x) => x.nick === facts.nick) : F.pupilOf(s),
        nick = p?.nick ?? String(facts.nick ?? "");
      return mark
        ? { who: p ? [p] : [], title: say("PLANO.done", { nick }), text: say("PLANO.doneText", { weeks: facts.weeks }) }
        : { who: p ? [p] : [], title: say("PLANO", { nick }), text: say("PLANO.text", { nick }), href: fmHref("elenco", p?.id ?? ""), go: say("PLANO.go", { nick }), guide: say("PLANO.guide", { nick }) };
    }
    case "BASE": {
      const nick = mark ? String(facts.nick) : F.kidOf(s)?.nick ?? "";
      return mark
        ? { who: [], title: say("BASE.done", { nick }), text: say("BASE.doneText") }
        : { who: [], title: say("BASE", { nick }), text: say("BASE.text", { nick }), href: fmHref("academy"), go: say("BASE.go"), guide: say("BASE.guide", { nick }) };
    }
    case "DUPLA": {
      const good = mark?.end === "UNIDOS",
        end = good ? "DUPLA.UNIDOS" : "DUPLA.FRIOS";
      return {
        who: duo, title: say(end), text: say(`${end}.text`, { was: facts.was, now: facts.now, pp: ppText(F.DUO.pp), weeks: F.DUO.weeks }),
        duo: { was: Number(facts.was), now: Number(facts.now) }, ...(!good && { href: chem, go: say("BRIGA.see") }),
      };
    }
  }
}

/** O que a história não mostrou, para quem chegou ao fim. */
const MORE: { href: string; name: TranslationKey }[] = [
  { href: BASE, name: "sede.title" },
  { href: fmHref("mercado"), name: PAGE_NAME.mercado },
  { href: PHONE, name: "career.celularDeBastidor2" },
  { href: fmHref("clube"), name: PAGE_NAME.clube },
  { href: fmHref("historia"), name: PAGE_NAME.historia },
];

/** As duas saídas da briga, com o preço e o que rendem à vista antes do clique. */
function Peace({ s, set, play }: Props & { play: (plan: F.OutingPlan) => void }) {
  const { t } = useI18n(),
    offer = F.peaceOuting(s);
  const leave = () => {
    if (!offer) return;
    const { plan } = offer,
      next = F.planOuting(s, plan.what, plan.ids, plan.day);
    set(next);
    play(plan);
  };
  return (
    <div className="start-ways">
      {offer && (
        <div>
          <button type="button" className="fm-cta" onClick={leave}>{t(k(`go.${offer.plan.what}`))} <Icon name="Avançar" size={20} /></button>
          <p>{t(k("outing"), { cost: moneyK(offer.costK), tired: offer.fatigue, best: offer.best })}</p>
        </div>
      )}
      <div>
        <button type="button" className={offer ? "fm-outline" : "fm-cta"} onClick={() => set(F.talkItOut(s))}>{t(k("talk"))}</button>
        <p>{t(k("talkNote"), { now: F.talkResult(s) })}</p>
      </div>
    </div>
  );
}

export default function StartCard({ s: saved, set }: Props) {
  const { t } = useI18n(),
    // O capítulo é lido do save em dia: no instante em que o quinto nome assina, a história ainda não está gravada.
    s = F.syncStart(saved),
    [game, play] = useState<F.OutingPlan | null>(null),
    now = F.startChapter(s),
    id = now?.id,
    end = now?.mark?.end;
  useEffect(() => {
    if (id) trackStory(id, end ? "done" : "open");
  }, [id, end]);
  const dialog = game && <OutingDialog s={s} set={set} plan={game} close={() => play(null)} />;
  if (!now) return dialog;
  const scene = sceneOf(s, now),
    { mark } = now,
    last = now.id === "DUPLA";
  const debut = () => {
    const { state, stop } = rushDebut(s);
    go(stop ? stopHref(state, stop) : fmHref("pre-jogo", F.getDayContext(state).fixture?.key ?? ""), () => state !== s && set(state));
  };
  return (
    <section className="start" data-chapter={now.id} data-done={mark ? "" : undefined} aria-labelledby="start-title">
      {scene.who.length > 0 && (
        <div className="start-who" data-n={scene.who.length} aria-hidden="true">
          {scene.who.map((p) => <Portrait key={p.id} nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="md" />)}
        </div>
      )}
      <div className="start-body">
        <p className="start-kicker">{t(k("kicker"), { n: now.n, total: now.total })}</p>
        <div aria-live="polite">
          <h2 id="start-title">{scene.title}</h2>
          <p>{scene.text}</p>
        </div>
        {scene.duo && (
          <p className="start-duo">
            <span>{t(k("duo"))}</span>
            <b><NumberShift key={`${now.id}-${end}-${!!game}`} value={scene.duo.now} from={scene.duo.was} /></b>
            <i aria-hidden="true"><em style={{ transform: `scaleX(${scene.duo.now / 100})` }} /></i>
          </p>
        )}
        {mark ? (
          <>
            {last && (
              <p className="start-more">
                <span>{t(k("more"))}</span>
                {MORE.map((x) => <a key={x.href} className="fm-textlink" href={x.href}>{t(x.name)}</a>)}
              </p>
            )}
            <div className="start-acts">
              <button type="button" className="fm-cta" onClick={() => set(F.turnPage(s))}>{t(k(last ? "close" : "turn"))} {!last && <Icon name="Avançar" size={20} />}</button>
              {scene.href && <a className="fm-textlink" href={scene.href}>{scene.go}</a>}
            </div>
          </>
        ) : now.id === "BRIGA" ? (
          <Peace s={s} set={set} play={play} />
        ) : (
          <div className="start-acts">
            {now.id === "ESTREIA"
              ? <button type="button" className="fm-cta" onClick={debut}>{scene.go} <Icon name="Avançar" size={20} /></button>
              : <a className="fm-cta" href={scene.href}>{scene.go} <Icon name="Avançar" size={20} /></a>}
          </div>
        )}
        {!mark && (
          <p className="start-skip">
            <button type="button" className="fm-textlink" onClick={() => { trackStory(now.id, "skip"); set(F.skipChapter(s)); }}>{t(k("skip"))}</button>
            <button type="button" className="fm-textlink" onClick={() => { trackStory(now.id, "leave"); set(F.leaveStart(s)); }}>{t(k("leave"))}</button>
          </p>
        )}
      </div>
      {dialog}
    </section>
  );
}

/** Na tela de destino: o passo do capítulo e, quando ele se cumpre ali mesmo, o que mudou e o caminho de volta. */
export function StartGuide({ s: saved, set, hash }: Props & { hash: string }) {
  const { t } = useI18n(),
    s = F.syncStart(saved),
    now = F.startChapter(s),
    { page, sub, view } = parseFmHash(hash);
  // O capítulo que acaba de fechar não tem mais endereço: vale a tela em que ele se cumpre.
  const here: Partial<Record<F.ChapterId, boolean>> = {
    CHAMADA: page === "staff" && sub === CALLS_SUB, VIDEO: page === "sala", TREINO: page === "treinos", PLANO: page === "elenco", BASE: page === "academy",
  };
  if (!now || view || !here[now.id]) return null;
  const scene = sceneOf(s, now);
  return (
    <div className="start-guide" data-done={now.mark ? "" : undefined} role="status">
      <p>
        <b>{now.mark ? scene.title : t(k("kicker"), { n: now.n, total: now.total })}</b> <span>{now.mark ? scene.text : scene.guide}</span>
      </p>
      {now.mark && <button type="button" className="fm-outline" onClick={() => go(fmHref("hub"), () => set(F.turnPage(s)))}>{t(k("back"))}</button>}
    </div>
  );
}
