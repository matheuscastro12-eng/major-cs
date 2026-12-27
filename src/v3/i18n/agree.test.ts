import { afterAll, describe, expect, it } from "vitest";
import { isFeminineEvent, SEASON_CALENDAR, VENUE_THEMES } from "../data/tournaments";
import { agree } from "./agree";
import { getLocale, setLocale, t, td } from "./index";

const events = [...new Set(SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((x) => x.kind !== "PAUSA").map((x) => x.name))];

describe("a preposição acompanha o nome", () => {
  it.each([
    ["O título do IEM Rio valeu a vaga no ESL Pro League Stage 3.", "O título da IEM Rio valeu a vaga na ESL Pro League Stage 3."],
    ["Chegou a semana do Closed Qualifier 3", "Chegou a semana do Closed Qualifier 3"],
    ["O PGL Astana chamou: vamos ao BLAST Open Fall pelo Cash Cup 7", "A PGL Astana chamou: vamos à BLAST Open Fall pela Cash Cup 7"],
    ["Final na Estúdio ESL Malta, em St. Julian’s", "Final no Estúdio ESL Malta, em St. Julian’s"],
    ["Dois mapas em Rio de Janeiro", "Dois mapas no Rio de Janeiro"],
    // Só a palavra colada no nome, e só o nome inteiro.
    ["Vence no Rio e volta ao topo da Ligação", "Vence no Rio e volta ao topo da Ligação"],
    ["Queda no VRS depois do Major Austin", "Queda no VRS depois do Major Austin"],
  ])("%s", (written, read) => {
    expect(agree(written)).toBe(read);
    // Frase que já está certa fica como está.
    expect(agree(read)).toBe(read);
  });

  it("vale para todo campeonato do calendário", () => {
    for (const name of events) expect(agree(`no ${name}, do ${name}, pelo ${name}, ao ${name}`)).toBe(
      isFeminineEvent(name) ? `na ${name}, da ${name}, pela ${name}, à ${name}` : `no ${name}, do ${name}, pelo ${name}, ao ${name}`,
    );
  });

  it("nenhuma arena fica com o artigo trocado", () => {
    const masculine = ["Estúdio", "Moody Center", "Oriental Sports Center", "MVM Dome"];
    for (const { arena } of Object.values(VENUE_THEMES)) expect(agree(`na ${arena}`)).toBe(`${masculine.some((m) => arena.startsWith(m)) ? "no" : "na"} ${arena}`);
  });
});

describe("na tela", () => {
  const before = getLocale();
  afterAll(() => setLocale(before));

  it("a carta do save antigo, com o nome que o campeonato tinha, sai com a preposição certa", async () => {
    // Como o motor grava: uma forma só, no masculino.
    const letter = "O título do PGL Masters valeu a vaga: ESL Pro League Malta, na semana 11.";
    await setLocale("pt-BR");
    expect(td(letter)).toBe("O título da PGL Masters valeu a vaga: ESL Pro League Malta, na semana 11.");
    expect(t("data.spot.byTitle", { a: "IEM Rio", b: "Major Austin", c: "na semana 8" })).toBe("O título da IEM Rio valeu a vaga: Major Austin, na semana 8.");
    await setLocale("en");
    expect(td(letter)).toBe(t("data.spot.byTitle", { a: "PGL Masters", b: "ESL Pro League Malta", c: t("data.spot.when", { a: 11 }) }));
  });
});
