// A vida do atleta na tela: a cena encenada, o vestiário, o celular e as frases nos dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as S from "../../../engine/solo/soloCareer";
import { CATALOGS, getLocale, LOCALES, setLocale, td } from "../../../i18n";
import { noteText, receiptText } from "../soloText";
import { pactText, sayKey, sayText, whoName } from "./lifeText";
import PhoneScreen from "./PhoneScreen";
import RoomScreen from "./RoomScreen";
import SceneStage from "./SceneStage";

const born = S.createSoloCareer({ nick: "kaue", age: 17, nationality: "BR", city: "Curitiba", archetype: "AGRO_ENTRY", role: "ENTRY", seed: 7 });
const base: S.SoloCareerState = {
  ...born, week: 5, pendingEvent: null, wealth: 20_000, contract: { clubId: "pain", rolePromise: "TITULAR", salaryK: 7, monthsLeft: 14 }, coachTrust: 66,
};
const ALL = Object.keys(S.SOLO_SCENES) as S.SoloSceneId[];
const [, mate] = S.getSoloRoom(base);
const FACTS: S.SoloSceneFacts = { nick: mate.nick, playerId: mate.id, club: "paiN Gaming", clubId: "pain", rival: "FURIA", rivalId: "furia", rating: 0.94, score: "8–13", event: "Major", role: "LURKER", n: 3 };
const offers = [{ ...FACTS, id: "o", kind: "PROPOSTA", clubId: "pain" }, { id: "p", kind: "PROPOSTA", clubId: "furia" }] as unknown as S.SoloOffer[];
const scene = (script: S.SoloSceneId, v = 0): S.SoloScene => ({
  id: `cena-${script}`, script, v, place: S.SOLO_SCENES[script].place, who: S.SOLO_SCENES[script].who, facts: FACTS, absWeek: S.soloAbsWeek(base),
});
const at = (script: S.SoloSceneId, v = 0): S.SoloCareerState => ({
  ...base, offers: ["GRINGA", "MULTA"].includes(script) ? offers.map((o) => ({ ...o, salaryK: 9, monthsLeft: 12, signingBonus: 1000, expiresAbsWeek: 9, clubName: "FURIA", tier: 1, region: "BR/SA", prestige: 80, rolePromise: "ROTACAO" }) as unknown as S.SoloOffer) : [],
  life: { scene: scene(script, v), pacts: [], bonds: {}, notes: [], seen: {} },
});
const page = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node).replace(/<[^>]+>/g, " ").replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const stage = (s: S.SoloCareerState, picked = true) => <SceneStage s={s} ask={{ kind: "CENA", id: s.life!.scene!.id, scene: s.life!.scene! }} title={null} choose={() => {}} picked={picked} />;
const LEFT = /\{\w+\}|undefined|NaN|\brp\.\w|\bsolo\.\w/;

const locale = getLocale();
beforeAll(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

describe("cena", () => {
  it("a ligação toca antes de falar, e só depois mostra a fala e as saídas", () => {
    const s = at("CASA_CHAMA"),
      ringing = page(stage(s, false));
    expect(ringing).toContain("Atender");
    expect(ringing).not.toContain(td(sayKey("CASA_CHAMA", "visitar")));
    expect(page(stage(s))).toContain(td(sayKey("CASA_CHAMA", "visitar")));
  });
  it("a rede vem com respostas, e o combinado mostra os dois lados", () => {
    const text = page(stage(at("BAGRE_DA_VEZ")));
    expect(text).toContain(td(sayKey("BAGRE_DA_VEZ", "post.0")));
    expect(text).toContain(pactText({ maps: 2, rating: 1.15 }));
    expect(text).toContain("Se cumprir");
    expect(text).toContain("Se não cumprir");
  });
  it("saída sem dinheiro fica à vista, trancada e com o que falta", () => {
    const html = renderToStaticMarkup(stage({ ...at("LESAO"), wealth: 0 }));
    expect(html.match(/<button[^>]*disabled/g)).toHaveLength(1);
    expect(html).toContain("Faltam");
  });
});

describe("vestiário e celular", () => {
  const talked = S.talkInRoom({ ...base, life: undefined }, mate.id, "APRENDER");
  const lived: S.SoloCareerState = S.answerSoloScene(at("IGL_CONFLITO"), "jogada");
  it("cada pessoa tem nome, jeito, relação e quatro conversas com a conta à vista", () => {
    const text = page(<RoomScreen s={base} set={() => {}} />);
    for (const p of S.getSoloRoom(base)) expect(text).toContain(p.nick);
    for (const tone of S.SOLO_TONES) expect(text).toContain(td(`rp.room.tone.${tone}`));
  });
  it("conversa feita: some o convite, fica a reação e o que mexeu", () => {
    const html = renderToStaticMarkup(<RoomScreen s={talked} set={() => {}} />);
    expect(html).not.toContain("aria-expanded");
    expect(html).toContain('role="status"');
  });
  it("o combinado em aberto e a lembrança aparecem no vestiário", () => {
    const text = page(<RoomScreen s={lived} set={() => {}} />);
    expect(text).toContain(pactText({ maps: 3, rating: 1.1 }));
    expect(text).toContain(td(sayKey("IGL_CONFLITO", "jogada")));
  });
  it("o celular junta a pessoa numa conversa só, com a ligação da cena e as mensagens respondíveis", () => {
    const s = S.answerSoloScene(at("GRINGA"), "segredo"),
      open = s.immersion.phone.messages.find((m) => !m.answeredId && m.replies.length),
      text = page(<PhoneScreen s={{ ...s, life: { ...s.life!, notes: s.life!.notes.map((n) => ({ ...n, facts: { ...n.facts, nick: "Otávio Prado" } })) } }} set={() => {}} />);
    expect(open).toBeDefined();
    expect(text).toContain("Otávio Prado");
    expect(text).toContain(td(open!.replies[0].label));
  });
  it("sem clube, com partida aberta e com save sem vida guardada, as duas telas abrem", () => {
    for (const s of [{ ...base, contract: null, life: undefined }, { ...base, life: undefined }, { ...base, liveMatch: S.createSoloMatch(base, "de_mirage") }])
      for (const Screen of [RoomScreen, PhoneScreen]) expect(renderToStaticMarkup(<Screen s={s} set={() => {}} />)).toContain('<h1 data-fm-focus="true" tabindex="-1">');
  });

  it.each(LOCALES.map((l) => l.code))("%s: toda cena, versão, saída e tela sai inteira", (id) => {
    setLocale(id);
    try {
      for (const script of ALL) {
        for (let v = 0; v < S.SOLO_SCENES[script].says; v++) {
          const s = at(script, v),
            text = page(stage(s));
          expect(text, `${script} ${v}`).not.toMatch(LEFT);
          expect(sayText(scene(script, v)).length).toBeGreaterThan(8);
          expect(whoName(scene(script, v))).not.toBe("");
        }
        for (const { id: choice } of S.SOLO_SCENES[script].choices) {
          const r = S.answerSoloScene(at(script), choice).receipts![0],
            { title, why } = receiptText(r);
          expect(`${title} ${why} ${(r.notes ?? []).map(noteText).join(" ")}`, `${script}.${choice}`).not.toMatch(LEFT);
        }
      }
      for (const s of [base, talked, lived]) {
        expect(page(<RoomScreen s={s} set={() => {}} />)).not.toMatch(LEFT);
        expect(page(<PhoneScreen s={s} set={() => {}} />)).not.toMatch(LEFT);
      }
      for (const r of [{ kind: "COMBINADO", name: "BANCO", note: "CUMPRIU", notes: [{ code: "MEDIA", value: 3, rating: 1.2 }] }, { kind: "COMBINADO", name: "BANCO", note: "QUEBROU" }, { kind: "FUNCAO", name: "ANCHOR" }] as unknown as S.SoloReceipt[])
        expect(`${receiptText(r).title} ${(r.notes ?? []).map(noteText).join(" ")}`).not.toMatch(LEFT);
    } finally {
      setLocale("pt-BR");
    }
  });

  it("nenhuma chave das cenas falta ou sobra em algum idioma", () => {
    const need = ALL.flatMap((id) => [
      `rp.scene.${id}.title`, ...Array.from({ length: S.SOLO_SCENES[id].says }, (_, v) => `rp.scene.${id}.say.${v}`),
      ...S.SOLO_SCENES[id].choices.flatMap((c) => [`rp.scene.${id}.${c.id}`, `rp.scene.${id}.${c.id}.out`]),
      ...(S.SOLO_SCENES[id].place === "TIMELINE" ? [`rp.scene.${id}.post.0`, `rp.scene.${id}.post.1`] : []),
    ]).sort();
    for (const [id, catalog] of Object.entries(CATALOGS)) expect(Object.keys(catalog).filter((k) => k.startsWith("rp.scene.")).sort(), id).toEqual(need);
  });
});
