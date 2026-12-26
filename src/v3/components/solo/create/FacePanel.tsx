// O rosto: cada opção é o próprio jogador com ela, e a escolha aparece na câmera ao lado.
import { makeRng, randomSeed } from "../../../../engine/rng";
import { drawAppearance, FACE_COUNT, FACIAL_HAIRS, HAIR_COLORS, HAIR_STYLES, SKIN_TONES } from "../../../engine/solo/content";
import type { SoloAppearance } from "../../../engine/solo/types";
import { useI18n } from "../../../i18n";
import AcademyPortraitSvg from "../../AcademyPortraitSvg";
import type { Panel } from "./GamePanel";

/** Amostras de cor: as mesmas do desenho (AcademyPortraitSvg). */
const SKIN: Record<SoloAppearance["skinTone"], string> = {
  CLARA: "#f2cdb3", ROSADA: "#e9bc9a", MEDIA: "#dca982", DOURADA: "#cb9469", MORENA: "#b57d55", PARDA: "#99643f", ESCURA: "#7a4c30", NEGRA: "#5d3a28",
};
const HAIR: Record<SoloAppearance["hairColor"], string> = {
  PRETO: "#17161a", CASTANHO: "#4a2f20", CASTANHO_CLARO: "#74502f", LOIRO: "#b38a50", RUIVO: "#7c3a22", PLATINADO: "#c3c9d1", AZUL: "#1f5fae",
};
const FACES = Array.from({ length: FACE_COUNT }, (_, i) => i);

function Options<K extends "face" | "skinTone" | "hairStyle" | "facialHair" | "hairColor">({ name, title, all, look, set, paint }: {
  name: K;
  title: string;
  all: readonly NonNullable<SoloAppearance[K]>[];
  look: SoloAppearance;
  set: (look: SoloAppearance) => void;
  paint?: Record<string, string>;
}) {
  const { t } = useI18n();
  return (
    <fieldset className={`cr-pick ${paint ? "cr-inks" : "cr-faces"}`} data-of={name}>
      <legend>{title}</legend>
      {all.map((value, i) => (
        <label key={value}>
          <input
            type="radio"
            name={name}
            checked={look[name] === value}
            aria-label={t("solo.cr.option", { name: title, n: i + 1, total: all.length })}
            onChange={() => set({ ...look, [name]: value })}
          />
          {paint ? <i style={{ background: paint[String(value)] }} /> : <span><AcademyPortraitSvg nick="" look={{ ...look, [name]: value }} /></span>}
        </label>
      ))}
    </fieldset>
  );
}

export default function FacePanel({ d, set }: Panel) {
  const { t } = useI18n(),
    { appearance: look } = d,
    put = (appearance: SoloAppearance) => set({ ...d, appearance });
  return (
    <>
      {/* O headset não se escolhe aqui: o sorteio não mexe nele. */}
      <button type="button" className="cr-shuffle" onClick={() => put({ ...drawAppearance(makeRng(randomSeed())), headsetStyle: look.headsetStyle })}>{t("solo.cr.shuffle")}</button>
      <Options name="face" title={t("solo.cr.face")} all={FACES} look={look} set={put} />
      <Options name="skinTone" title={t("solo.cr.skin")} all={SKIN_TONES} look={look} set={put} paint={SKIN} />
      <Options name="hairStyle" title={t("solo.cr.hair")} all={HAIR_STYLES} look={look} set={put} />
      <Options name="facialHair" title={t("solo.cr.beard")} all={FACIAL_HAIRS} look={look} set={put} />
      <Options name="hairColor" title={t("solo.cr.color")} all={HAIR_COLORS} look={look} set={put} paint={HAIR} />
    </>
  );
}
