// A criação do jogador na tela: o que se escolhe é o que nasce, com os números da engine, e o fim é o primeiro contrato.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAYER_ROLES } from "../../../data/realTeams";
import * as S from "../../../engine/solo/soloCareer";
import { formatNumber, formatPercent, getLocale, LOCALES, setLocale, td } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import { ROLE } from "../../career/roles";
import { chanceText, salaryText, skillName } from "../soloText";
import Creation from "./Creation";
import type { CreationTab } from "./Creation";
import { countryOf, leaveDraft, newDraft, STYLES, withRole, withStyle } from "./draft";
import type { Draft } from "./draft";
import Signing from "./Signing";

const first = newDraft("kaue", "BR", 7),
  born = (extra: Partial<Draft> = {}) => S.createSoloCareer({ ...first, ...extra }),
  /** A tela com este rascunho, como fica para quem saiu no meio e voltou. */
  html = (d: Draft, tab?: CreationTab) => {
    leaveDraft(d);
    return renderToStaticMarkup(<Creation nick="" sign={() => {}} opened={tab} />);
  },
  // O espaço que não quebra ("US$ 300") conta como espaço.
  words = (page: string) => page.replace(/<[^>]+>/g, " ").replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replace(/\s+/g, " "),
  screen = (d: Draft, tab?: CreationTab) => words(html(d, tab)),
  deal = (s: S.SoloCareerState) => words(renderToStaticMarkup(<Signing s={s} begin={() => {}} />)),
  count = (page: string, part: string) => page.split(part).length - 1;

const locale = getLocale();
beforeAll(() => setLocale("pt-BR"));
afterAll(() => {
  leaveDraft(null);
  return setLocale(locale);
});

describe("a criação do jogador", () => {
  it("o que já vem escolhido assina num clique, com um dos clubes que a tela mostrou", () => {
    const page = screen(first),
      s = born(),
      suitors = S.soloSuitors(first);
    expect(page).toContain(`Quem procura ${td(ROLE[first.role])}`);
    for (const { clubName, holder } of suitors) expect(page).toContain(`${clubName} ${holder.nick} ${holder.overall}`);
    expect(suitors.map((c) => c.clubId)).toContain(s.contract!.clubId);
    expect(deal(s)).toContain(`${first.nick} é da ${S.getSoloClub(s)!.name}`);
  });

  it("OVR, teto e as nove habilidades da tela são os de quem nasce, em toda função", () => {
    for (const role of PLAYER_ROLES) {
      const d = withRole(first, role),
        { player } = S.createSoloCareer(d),
        { added } = S.soloStart(d),
        page = screen(d);
      expect(page).toContain(`OVR ${S.getSoloOverall(player)} Teto ${player.potential}`);
      player.attributes.forEach((v, i) => expect(page).toContain(`${skillName(i)} ${added[i] ? `+${added[i]} ` : ""}${v}`));
    }
  });

  it("a função traz o estilo dela, até a pessoa escolher um", () => {
    expect(PLAYER_ROLES.map((role) => S.SOLO_ARCHETYPES[withRole(first, role).archetype].bestRole)).toEqual([...PLAYER_ROLES]);
    for (const style of STYLES) expect(PLAYER_ROLES.map((role) => withRole(withStyle(first, style), role).archetype)).toEqual(PLAYER_ROLES.map(() => style));
  });

  it("um rosto marcado por lista, entre todos os que o jogo desenha", () => {
    const page = html(first, "face");
    expect(count(page, 'type="radio"')).toBe(S.FACE_COUNT + S.SKIN_TONES.length + S.HAIR_STYLES.length + S.FACIAL_HAIRS.length + S.HAIR_COLORS.length);
    expect(count(page, 'checked=""')).toBe(5);
  });

  it("cada país mostra os torneios em casa e o que a torcida soma, ou diz que não tem nenhum", () => {
    for (const nationality of S.SOLO_COUNTRIES) {
      const [top, next] = S.homeEvents(nationality),
        page = screen({ ...first, nationality }, "origin");
      expect(page).toContain(`${countryName(nationality)}, ${first.age}`);
      expect([nationality, page.includes("Nenhum torneio grande em casa")]).toEqual([nationality, !top]);
      if (!top) continue;
      expect(page).toContain(`Em casa: ${top.name}`);
      expect(page).toContain(`perde ${top.toll} na mesma arena. +${formatNumber(top.push)}`);
      if (next) expect(page).toContain(next.name);
    }
  });

  it("o país de partida é a região do navegador no idioma do jogo, ou o país do idioma", () => {
    expect(countryOf("es", ["es-AR", "en-US"])).toBe("AR");
    expect(countryOf("en", ["pt-BR", "en-GB"])).toBe("GB");
    expect(countryOf("zh-CN", ["zh-Hans-CN"])).toBe("CN");
    expect(countryOf("es", ["es-419"])).toBe("ES");
    expect(countryOf("pt-BR", ["en-US"])).toBe("BR");
    for (const { code } of LOCALES) expect(S.SOLO_COUNTRIES).toContain(countryOf(code, []));
  });

  it("quem sai no meio encontra o jogador como deixou", () => {
    const page = html({ ...first, nick: "tuiuiu", nationality: "AR", age: 19 });
    expect(page).toContain('value="tuiuiu"');
    expect(words(page)).toContain(`${countryName("AR")}, 19`);
    // Sem rascunho, a tela abre com o nick do perfil e um jogador pronto.
    leaveDraft(null);
    expect(renderToStaticMarkup(<Creation nick="kaue" sign={() => {}} />)).toContain('value="kaue"');
  });
});

describe("o primeiro contrato", () => {
  it("com 16 ou 17 anos a mãe assina junto; com 18 ou 19 a frase é a vaga, com o nome e o OVR de quem está nela", () => {
    for (const age of S.SOLO_AGES) {
      const s = born({ age }),
        holder = S.soloHolder(S.getSoloClub(s)!, s.player.role),
        page = deal(s);
      expect([age, page.includes("mãe"), page.includes(`é de ${holder.nick}, com ${holder.overall} de OVR`)]).toEqual([age, age < 18, age >= 18]);
    }
  });

  it("mostra o combinado e o que vem: salário, prazo, primeiro jogo, o degrau do elenco e o rival", () => {
    const s = born(),
      page = deal(s),
      goal = S.getSoloTrustGoal(s)!;
    for (const line of [
      `${salaryText(S.ACADEMY_DEAL.salaryK)} por mês`, `${S.ACADEMY_DEAL.monthsLeft} meses`, `Contra ${td(S.getSoloFixture(s)!.opponentName)}`,
      chanceText(S.getSoloChance(s)!.chance), `${formatPercent(goal.pct / 100)} da confiança do coach e ${goal.maps!.need} partidas pela base`,
      `${formatPercent(s.coachTrust / 100)} confiança hoje`, `${s.nemesis.nick}.`, `${s.nemesis.overall} OVR`,
    ]) expect(page).toContain(line.replace(/\s+/g, " "));
  });

  it("quem começa na ladder não tem clube, salário nem prazo: tem o ELO", () => {
    const s = born({ startPath: "MIX" }),
      page = deal(s);
    expect(s.contract).toBeNull();
    expect(page).toContain(`${first.nick} abre a fila`);
    expect(page).toContain(`ELO ${s.elo}`);
    expect(page).not.toMatch(/mãe|por mês|meses/);
  });
});

describe("nos dez idiomas", () => {
  it.each(LOCALES.map((l) => l.code))("a função tem o nome que a Carreira usa, nenhum estilo se confunde com ela, e nada fica sem preencher, em %s", async (code) => {
    await setLocale(code);
    const roles = PLAYER_ROLES.map((role) => td(ROLE[role])),
      styles = STYLES.map((id) => td(S.SOLO_ARCHETYPES[id].label)),
      play = screen(first);
    for (const name of roles) expect(play).toContain(`${name} OVR`);
    expect(new Set([...roles, ...styles]).size).toBe(roles.length + styles.length);
    for (const page of [play, screen(first, "face"), screen(first, "origin"), deal(born({ age: 16 })), deal(born({ age: 19 })), deal(born({ startPath: "MIX" }))]) expect(page).not.toMatch(/[{}]|\bsolo\.|undefined|NaN/);
    await setLocale("pt-BR");
  });
});
