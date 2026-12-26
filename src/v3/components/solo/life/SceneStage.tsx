// Uma cena da vida de pro, encenada onde acontece: a ligação toca, a rede tem respostas, a sala do coach fecha a porta.
import { useEffect, useRef, useState } from "react";
import type { Ref } from "react";
import { soloAskOptions } from "../../../engine/solo/asks";
import type { SoloAsk, SoloAskOption } from "../../../engine/solo/asks";
import { SEASON_WEEKS } from "../../../data/tournaments";
import * as S from "../../../engine/solo/soloCareer";
import { formatCurrency, t as text, td, useI18n } from "../../../i18n";
import { SoloEffects } from "../SoloReceipts";
import { noteText } from "../soloText";
import { Face, PactStakes, Tags } from "./LifeParts";
import { pactText, sayKey, sayText, sceneEffects, whoName } from "./lifeText";
import "./life.css";

type Scene = Extract<SoloAsk, { kind: "CENA" }>;

/** Contas inventadas: as mesmas que já comentam no celular dele. */
const HANDLES = ["@setor_b_oficial", "@bancada_cs", "@torcida_1v5"];
const handleOf = ({ scene }: Scene) => (scene.who === "RIVAL" ? whoName(scene) : HANDLES[scene.absWeek % HANDLES.length]);

/** Uma resposta com a conta inteira: o que muda agora, o que fica combinado e quanto custa. */
function Choice({ s, ask, info, option, choose }: { s: S.SoloCareerState; ask: Scene; info: S.SoloSceneOption; option?: SoloAskOption; choose: (option: SoloAskOption) => void }) {
  const { t } = useI18n();
  const { scene } = ask,
    rows = option?.after.receipts?.[0]?.rows ?? [],
    points = option ? S.soloPoints(s, option.after) : 0,
    more = sceneEffects(scene, info),
    swap = option && S.soloGameSwap(s, option.after);
  return (
    <button className="rp-choice" disabled={!option} onClick={(e) => option && e.detail < 2 && choose(option)}>
      <strong>{t(sayKey(scene.script, info.id))}</strong>
      {!option && <small>{t("rp.life.poor", { price: formatCurrency(info.cost), value: formatCurrency(info.cost - s.wealth) })}</small>}
      {(rows.length > 0 || points !== 0 || more.length > 0) && <span className="rp-now"><Tags list={more} /><SoloEffects rows={rows} points={points} /></span>}
      {option && !rows.length && !points && !more.length && !info.pact && <small>{t("backstage.nadaMuda")}</small>}
      {swap && <small>{noteText(swap)}</small>}
      {info.pact && (
        <span className="rp-deal">
          <span>{pactText(info.pact)}</span>
          <PactStakes s={s} pact={{ script: scene.script, choice: info.id, facts: scene.facts }} />
        </span>
      )}
    </button>
  );
}

/** Quem fala e onde. O nome só aparece uma vez: sem nome, o papel já é ele. */
function Who({ scene }: { scene: S.SoloScene }) {
  const name = whoName(scene),
    role = text(`rp.life.who.${scene.who}`);
  return (
    <p className="rp-who">
      <Face name={name} playerId={scene.facts.playerId} clubId={scene.facts.clubId} size={scene.place === "VESTIARIO" || scene.place === "SERVIDOR" ? "lg" : "sm"} />
      <span><b>{name}</b>{" "}<small>{[...(role === name ? [] : [role]), text(`rp.life.at.${scene.place}`)].join(" · ")}</small></span>
    </p>
  );
}

function Post({ ask }: { ask: Scene }) {
  const { t } = useI18n(),
    { scene } = ask,
    handle = handleOf(ask);
  return (
    <div className="rp-post">
      <p className="rp-who"><Face name={handle} playerId={scene.facts.playerId} /><span><b>{handle}</b>{" "}<small>{t("rp.life.at.TIMELINE")}</small></span></p>
      <p className="rp-say">{sayText(scene)}</p>
      <ul aria-label={t("rp.life.replies")}>
        {[0, 1].map((i) => (
          <li key={i}><b>{HANDLES[(scene.absWeek + 1 + i) % HANDLES.length]}</b> {t(sayKey(scene.script, `post.${i}`))}</li>
        ))}
      </ul>
    </div>
  );
}

/** title: recebe o foco quando a cena entra. picked: já atendida, para quem abre a tela no meio da ligação. */
export default function SceneStage({ s, ask, title, choose, picked = false }: {
  s: S.SoloCareerState;
  ask: Scene;
  title: Ref<HTMLHeadingElement>;
  choose: (option: SoloAskOption) => void;
  picked?: boolean;
}) {
  const { t } = useI18n(),
    { scene } = ask,
    [talking, pickUp] = useState(picked),
    speech = useRef<HTMLParagraphElement>(null),
    rung = useRef(false);
  // Atendeu: o botão sai, e quem lê com o teclado continua na fala.
  useEffect(() => {
    if (talking && rung.current) speech.current?.focus({ preventScroll: true });
  }, [talking]);
  if (scene.place === "LIGACAO" && !talking)
    return (
      <div className="rp-scene rp-ring" data-place="LIGACAO">
        <Face name={whoName(scene)} size="lg" />
        <h2 ref={title} tabIndex={-1}>{whoName(scene)}</h2>
        <p>{t("rp.life.ringing")}</p>
        <button className="rp-pick" onClick={() => { rung.current = true; pickUp(true); }}>{t("rp.life.pickUp")}</button>
      </div>
    );
  const options = soloAskOptions(s, ask);
  return (
    <div className="rp-scene" data-place={scene.place}>
      <h2 ref={title} tabIndex={-1}>{t(sayKey(scene.script, "title"))}</h2>
      {scene.place === "TIMELINE" ? <Post ask={ask} /> : (
        <>
          <Who scene={scene} />
          <p className="rp-say" ref={speech} tabIndex={-1}>{sayText(scene)}</p>
        </>
      )}
      <div className="rp-choices">
        {S.soloSceneOptions(s).map((info) => <Choice key={info.id} s={s} ask={ask} info={info} option={options.find((o) => o.id === info.id)} choose={choose} />)}
      </div>
    </div>
  );
}

/** O que ficou de uma cena, em uma linha: o assunto, a resposta e como terminou. */
export function NoteLine({ note }: { note: S.SoloLifeNote }) {
  const { t } = useI18n(),
    week = ((note.absWeek - 1) % SEASON_WEEKS) + 1;
  return (
    <li>
      <strong>{t(sayKey(note.script, "title"))}</strong> <small>{t("rp.week.title", { n: week })}</small>
      <p>{note.choice ? td(sayKey(note.script, note.choice)) : t("rp.life.silent")}</p>
      {note.kept !== undefined && <em data-tone={note.kept ? "up" : "down"}>{t(note.kept ? "rp.life.kept" : "rp.life.broken")}</em>}
    </li>
  );
}
