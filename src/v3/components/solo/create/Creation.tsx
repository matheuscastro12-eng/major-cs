// A criação do jogador do Solo: ele à esquerda, no quarto dele; as escolhas à direita, uma aba por vez; um botão só.
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { flushSync } from "react-dom";
import * as S from "../../../engine/solo/soloCareer";
import { getLocale, td, useI18n } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import AcademyPortraitSvg from "../../AcademyPortraitSvg";
import Flag from "../../Flag";
import { arrive } from "../../motion/screen";
import Camera from "./Camera";
import { countryOf, leaveDraft, leftDraft, newDraft } from "./draft";
import FacePanel from "./FacePanel";
import GamePanel from "./GamePanel";
import OriginPanel from "./OriginPanel";
import "./create.css";

const TABS = ["play", "face", "origin"] as const;
export type CreationTab = (typeof TABS)[number];

export default function Creation({ nick, sign, opened = "play" }: { nick: string; sign: (s: S.SoloCareerState) => void; opened?: CreationTab }) {
  const { t } = useI18n(),
    [d, edit] = useState(() => leftDraft() ?? newDraft(nick, countryOf(getLocale(), navigator.languages))),
    [tab, open] = useState(opened),
    panel = useRef<HTMLDivElement>(null),
    { overall, potential } = S.soloStart(d),
    // O que está escolhido em cada aba. No celular o país vira a bandeira: o nome por extenso está logo acima, na câmera.
    about = {
      play: <small>{td(S.SOLO_ARCHETYPES[d.archetype].label)}</small>,
      face: <span><AcademyPortraitSvg nick="" look={d.appearance} /></span>,
      origin: <small><Flag code={d.nationality} /><span>{countryName(d.nationality)}, </span>{d.age}</small>,
    } satisfies Record<CreationTab, ReactNode>;
  // Saiu para ver outra coisa: na volta o jogador está como ficou.
  useEffect(() => leaveDraft(d), [d]);
  const turn = (to: CreationTab) => {
      if (to === tab) return;
      flushSync(() => open(to));
      arrive(panel.current, TABS.indexOf(to) > TABS.indexOf(tab) ? "next" : "prev");
    },
    walk = (e: KeyboardEvent<HTMLElement>) => {
      const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0,
        to = (TABS.indexOf(tab) + by + TABS.length) % TABS.length;
      if (!by) return;
      open(TABS[to]);
      (e.currentTarget.children[to] as HTMLElement).focus();
    };
  return (
    <main data-screen-in>
      <form
        className="cr"
        // Enter no nick confirma o nick. Quem assina é o botão.
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          leaveDraft(null);
          sign(S.createSoloCareer(d));
        }}
      >
        <div className="cr-left">
          <Camera who={d} ovr={overall} ceiling={potential}>
            <label className="cr-nick">
              <span>{t("profile.nick")} <small aria-hidden="true" data-full={d.nick.length >= S.SOLO_NICK_MAX || undefined}>{d.nick.length}/{S.SOLO_NICK_MAX}</small></span>
              <input required name="nick" autoComplete="off" spellCheck={false} maxLength={S.SOLO_NICK_MAX} value={d.nick} onChange={(e) => edit({ ...d, nick: e.target.value.trimStart() })} />
            </label>
          </Camera>
          <div className="cr-go"><button className="action">{t(d.startPath === "MIX" ? "solo.cr.queue" : "solo.entrarNaAcademia")}</button></div>
        </div>
        <div className="cr-right">
          <h1>{t("solo.rumoAoEstrelato")}</h1>
          <div className="cr-tabs" role="tablist" aria-label={t("solo.rumoAoEstrelato")} onKeyDown={walk}>
            {TABS.map((id) => (
              <button type="button" role="tab" key={id} id={`cr-${id}`} aria-selected={tab === id} aria-controls="cr-panel" tabIndex={tab === id ? 0 : -1} onClick={() => turn(id)}>
                <b>{t(`solo.cr.${id}`)}</b> {about[id]}
              </button>
            ))}
          </div>
          <div id="cr-panel" role="tabpanel" aria-labelledby={`cr-${tab}`} key={tab} ref={panel} className={`cr-panel cr-${tab}`}>
            {tab === "play" ? <GamePanel d={d} set={edit} /> : tab === "face" ? <FacePanel d={d} set={edit} /> : <OriginPanel d={d} set={edit} />}
          </div>
        </div>
      </form>
    </main>
  );
}
