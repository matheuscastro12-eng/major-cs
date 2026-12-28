import { draft5Hash } from "../../../portalAddress";
import { describe, expect, it } from "vitest";
import { ask, flat, paged, read } from "./over";
import type { Over, Spot } from "./over";
import { OVER } from "./order";

const rules: Over = {
  "carreira/torneio": "any",
  "carreira/elenco": "only",
  "carreira/inbox": "away",
  "carreira/mercado": (id) => (id.startsWith("mesa-") ? null : "any"),
  "carreira/hltv": (id) => (id.startsWith("celular") ? "only" : null),
  "carreira/draft5": (id) => (id.startsWith("celular") ? "only" : null),
};
const hub = flat("#carreira/hub"),
  none = flat("");
/** O passo que o histórico guardou para aquele lugar. */
const mark = ({ page, from, depth, up }: Spot) => ({ rtm: { page, from, depth, up, n: 1 } });

describe("o que abre por cima da página", () => {
  it("ver um item, de outra tela do mesmo modo, não tira a pessoa de onde está", () => {
    for (const to of ["#carreira/torneio/blast", "#carreira/elenco/p1", "#carreira/inbox/m1", "#carreira/mercado/zywoo", "#carreira/hltv/celular"])
      expect(ask(rules, hub, to), to).toEqual({ page: "#carreira/hub", over: draft5Hash(to), from: "", depth: 1, up: null });
  });

  it("a página inteira continua página", () => {
    for (const to of ["#carreira/elenco", "#carreira/inbox", "#carreira/hltv/ranking", "#carreira/mercado/mesa-3", "#carreira/diretoria", "#hub"])
      expect(ask(rules, hub, to, true), to).toEqual(flat(draft5Hash(to)));
  });

  it("na própria lista, a carta se mostra ao lado; o jogador, por cima", () => {
    expect(ask(rules, flat("#carreira/inbox"), "#carreira/inbox/m1")).toEqual(flat("#carreira/inbox/m1"));
    expect(ask(rules, flat("#carreira/inbox/m1"), "#carreira/inbox/m2")).toEqual(flat("#carreira/inbox/m2"));
    expect(ask(rules, flat("#carreira/elenco"), "#carreira/elenco/p1")).toEqual({ page: "#carreira/elenco", over: "#carreira/elenco/p1", from: "", depth: 1, up: null });
    // "caixa" não é "caixa-forte": só vale o endereço inteiro.
    expect(ask(rules, flat("#carreira/inbox-antiga"), "#carreira/inbox/m1").over).toBe("#carreira/inbox/m1");
  });

  it("um assunto chama outro, e o Voltar sabe a ordem", () => {
    const cup = ask(rules, hub, "#carreira/torneio/blast"),
      player = ask(rules, cup, "#carreira/elenco/p1");
    expect(player).toEqual({ page: "#carreira/hub", over: "#carreira/elenco/p1", from: "#carreira/torneio/blast", depth: 2, up: null });
    // Uma página pedida de dentro da gaveta leva a pessoa até ela, e a volta reabre o assunto.
    expect(ask(rules, player, "#carreira/tatica")).toEqual(flat("#carreira/tatica", { to: "#carreira/elenco/p1", steps: 1 }));
  });

  it("quem chega por link abre a página inteira, ou a lista com o item por cima quando ele não tem página", () => {
    for (const now of [none, flat("#hub"), flat("#solo/hub")]) {
      expect(ask(rules, now, "#carreira/torneio/blast")).toEqual(flat("#carreira/torneio/blast"));
      expect(ask(rules, now, "#carreira/inbox/m1")).toEqual(flat("#carreira/inbox/m1"));
      expect(ask(rules, now, "#carreira/elenco/p1")).toEqual({ page: "#carreira/elenco", over: "#carreira/elenco/p1", from: "", depth: 1, up: null });
    }
    expect(paged(rules, "#carreira/torneio/blast")).toBe(true);
    expect(paged(rules, "#carreira/elenco/p1")).toBe(false);
  });

  it("a página aberta por um link do miolo sabe de onde se veio; pelo menu, não", () => {
    const squad = ask(rules, hub, "#carreira/elenco");
    expect(squad.up).toEqual({ to: "#carreira/hub", steps: 1 });
    expect(ask(rules, hub, "#carreira/elenco", true).up).toBe(null);
    // De página em página, cada uma volta à anterior.
    const board = ask(rules, squad, "#carreira/tatica/mirage");
    expect(board.up).toEqual({ to: "#carreira/elenco", steps: 1 });
    // Trocar de mapa na mesma tela fica a um passo a mais da mesma volta; sem volta, continua sem.
    expect(ask(rules, board, "#carreira/tatica/nuke").up).toEqual({ to: "#carreira/elenco", steps: 2 });
    expect(ask(rules, flat("#carreira/tatica/mirage"), "#carreira/tatica/nuke").up).toBe(null);
    // Abrir um assunto por cima não muda a volta da página.
    expect(ask(rules, squad, "#carreira/torneio/blast").up).toEqual(squad.up);
  });

  it("não oferece volta ao centro da carreira, nem a uma tela por onde só se passa, nem a outro modo", () => {
    expect(ask(rules, flat("#carreira/elenco"), "#carreira/hub").up).toBe(null);
    expect(ask(rules, flat("#carreira/partida"), "#carreira/elenco").up).toBe(null);
    expect(ask(rules, hub, "#carreira/partida").up).toBe(null);
    expect(ask(rules, flat("#carreira/novo"), "#carreira/elenco").up).toBe(null);
    expect(ask(rules, flat("#hub"), "#carreira/elenco").up).toBe(null);
  });

  it("o HLTV aberto da Central conta a carreira: o que ele abre nela volta até ele", () => {
    const portal = flat("#hltv/partidas"),
      up = { to: "#draft5/partidas", steps: 1 };
    expect(ask(OVER, portal, "#carreira/torneio/blast")).toEqual(flat("#carreira/torneio/blast", up));
    // A página de um jogo do HLTV não é a partida: dela também se volta.
    expect(ask(OVER, flat("#hltv/partida/m1"), "#carreira/resultado/m1").up).toEqual({ to: "#draft5/partida/m1", steps: 1 });
    // A ficha abre por cima do Elenco, e é o Elenco que tem a volta.
    expect(ask(OVER, portal, "#carreira/elenco/p1")).toEqual({ page: "#carreira/elenco", over: "#carreira/elenco/p1", from: "", depth: 1, up });
    // Pelo menu, à partida ou à Central, não há volta.
    expect(ask(OVER, portal, "#carreira/hub", true).up).toBe(null);
    for (const to of ["#carreira/partida", "#hub", "#perfil"]) expect(ask(OVER, portal, to).up, to).toBe(null);
  });

  it("pelo navegador, cada passo volta como foi aberto", () => {
    const over = ask(rules, hub, "#carreira/torneio/blast"),
      full = flat("#carreira/torneio/blast");
    // O mesmo endereço, aberto por cima numa hora e em página cheia noutra.
    expect(read(rules, hub, "#carreira/torneio/blast", mark(over))).toEqual(over);
    expect(read(rules, hub, "#carreira/torneio/blast", mark(full))).toEqual(full);
    expect(read(rules, over, "#carreira/hub", mark(hub))).toEqual(hub);
    const squad = ask(rules, hub, "#carreira/elenco");
    expect(read(rules, none, "#carreira/elenco", mark(squad))).toEqual(squad);
    // Recarregou com a gaveta aberta: ela volta por cima da mesma página.
    expect(read(rules, none, "#carreira/torneio/blast", mark(over))).toEqual(over);
  });

  it("endereço escrito à mão, ou por código antigo, segue a mesma regra de um clique", () => {
    for (const state of [null, undefined, {}, { outro: 1 }])
      expect(read(rules, hub, "#carreira/torneio/blast", state)).toEqual(ask(rules, hub, "#carreira/torneio/blast"));
  });

  it("no jogo, a mesa de negociação toma a tela, e o portal troca de seção como sempre", () => {
    const page = (to: string) => ask(OVER, hub, to).over === "";
    for (const to of ["#carreira/mercado/mesa-1", "#carreira/mercado/disputa-2", "#carreira/staff/calls", "#carreira/staff/calls/SPLIT", "#carreira/hltv/noticias", "#carreira/tatica/mirage/veto", "#carreira/pre-jogo/x", "#carreira/partida", "#carreira/diretoria/temporada"])
      expect(page(to), to).toBe(true);
    for (const to of ["#carreira/mercado/vitality-zywoo", "#carreira/resultado/fm-1", "#carreira/staff/2", "#carreira/tatica/de_mirage/mirage-a-split", "#carreira/sala/rival", "#carreira/vestiario/p1", "#carreira/calendario/9", "#carreira/hltv/celular/x"])
      expect(page(to), to).toBe(false);
  });

  it("a sede tem volta a quem levou, e trocar de cidade não a perde", () => {
    const board = flat("#carreira/diretoria"),
      base = ask(OVER, board, "#carreira/diretoria/sede");
    expect(base).toEqual(flat("#carreira/diretoria/sede", { to: "#carreira/diretoria", steps: 1 }));
    expect(ask(OVER, base, "#carreira/diretoria/sede/budapest", true).up).toEqual({ to: "#carreira/diretoria", steps: 2 });
    expect(ask(OVER, hub, "#carreira/diretoria/sede").up).toEqual({ to: "#carreira/hub", steps: 1 });
    // Aberta por link, o menu leva a Diretoria sem inventar volta.
    expect(ask(OVER, flat("#carreira/diretoria/sede"), "#carreira/diretoria", true)).toEqual(board);
  });

  it("dentro do portal, a volta é a quem levou: a seção, a matéria ou o time; pela aba, não", () => {
    for (const base of ["#carreira/hltv/", "#solo/hltv/", "#hltv/"]) {
      const front = flat(base + "noticias"),
        story = ask(OVER, front, base + "noticia/a1"),
        team = ask(OVER, story, base + "time/furia"),
        rival = ask(OVER, team, base + "time/navi");
      expect(story).toEqual(flat(draft5Hash(base + "noticia/a1"), { to: draft5Hash(base + "noticias"), steps: 1 }));
      expect(team.up).toEqual({ to: draft5Hash(base + "noticia/a1"), steps: 1 });
      // De um time a outro também se entra: é outro assunto.
      expect(rival.up).toEqual({ to: draft5Hash(base + "time/furia"), steps: 1 });
      // "Ver os 40" leva a outra seção. A aba dela, no alto, é menu.
      expect(ask(OVER, front, base + "ranking").up).toEqual({ to: draft5Hash(base + "noticias"), steps: 1 });
      expect(ask(OVER, front, base + "ranking", true).up).toBe(null);
      // Outra semana ou outra ordem da mesma seção não muda de onde se veio, nem pela faixa de semanas, que é um menu.
      const matches = ask(OVER, front, base + "partidas/3");
      for (const menu of [false, true]) {
        expect(ask(OVER, matches, base + "partidas/4", menu).up).toEqual({ to: draft5Hash(base + "noticias"), steps: 2 });
        expect(ask(OVER, flat(base + "partidas/3"), base + "partidas/4", menu).up).toBe(null);
      }
      expect(ask(OVER, story, base + "ranking", true).up).toBe(null);
    }
  });

  it("no Solo e no Ultimate, que não têm gaveta, o assunto é página e a volta diz de onde se veio", () => {
    for (const [from, to] of [["#solo/hub", "#solo/hltv/noticia/a1"], ["#solo/hub", "#solo/jornada"], ["#ut/elenco", "#ut/packs"], ["#ut/totw", "#ut/mercado"]]) {
      expect(ask(OVER, flat(from), to)).toEqual(flat(draft5Hash(to), { to: from, steps: 1 }));
      expect(ask(OVER, flat(from), to, true)).toEqual(flat(draft5Hash(to)));
    }
  });
});
