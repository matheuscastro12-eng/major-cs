// Várias carreiras no mesmo aparelho: cada vaga é dona do que é dela, e nada passa de uma para outra.
import { beforeAll, describe, expect, it } from "vitest";
import * as C from "../../engine/career/careerSlots";
import * as F from "../../engine/career/fmCareer";
import { isPacked } from "../../engine/pack";
import { PLANS } from "../account/plan";
import { CareerDesk } from "./careerDesk";
import { Shelf } from "./careerDesk.testkit";

const { free, paid } = PLANS,
  club = (rank: number) => F.clubOffers()[rank].club.id;
let one: F.FmCareerState, two: F.FmCareerState, three: F.FmCareerState;
beforeAll(() => {
  [one, two, three] = [2, 20, 40].map((rank) => F.openFirstDay(F.createFmCareer(club(rank), { seed: `teste-${rank}` })));
});
const later = (s: F.FmCareerState, week: number): F.FmCareerState => ({ ...s, week });
const setup = (disk = new Shelf(), tab = new Shelf()) => {
  const erased: number[] = [], touched: number[] = [];
  return { disk, tab, erased, touched, desk: new CareerDesk({ disk, tab, erased: (n) => void erased.push(n), touched: (n) => void touched.push(n) }) };
};
const openOf = (desk: CareerDesk) => desk.read().save.read().state;

describe("o save único de antes", () => {
  it("abre na vaga 1 sem o texto dele mudar uma letra", () => {
    const disk = new Shelf(), text = JSON.stringify(one);
    disk.setItem(F.FM_SAVE_KEY, text);
    const { desk } = setup(disk);
    expect([desk.read().slot, desk.read().slots.map((x) => x.status)]).toEqual([1, ["save", "empty", "empty", "empty", "empty"]]);
    expect([openOf(desk)?.userClubId, openOf(desk)?.week, C.slotText(1, disk)]).toEqual([one.userClubId, one.week, text]);
  });

  it("o que não abre continua com a cópia de sempre, e dá para baixar, tentar de novo e descartar", () => {
    const disk = new Shelf();
    disk.setItem(F.FM_SAVE_KEY, "{quebrado");
    disk.setItem(`${F.FM_SAVE_KEY}-guardado`, "{quebrado");
    const { desk } = setup(disk);
    expect([openOf(desk), desk.read().copies.map((x) => x.n), C.copyText(1, disk)]).toEqual([null, [1], "{quebrado"]);
    expect(desk.restore(1, free.saves)).toBe("broken");
    expect(C.copyText(1, disk)).toBe("{quebrado");
    desk.discard(1);
    expect([desk.read().copies, disk.getItem(F.FM_SAVE_KEY)]).toEqual([[], null]);
    expect(setup(disk).desk.read().copies).toEqual([]);
  });

  it("começar outra não apaga a cópia, e uma que volte a abrir entra numa vaga livre", () => {
    const disk = new Shelf(), text = JSON.stringify(three);
    disk.setItem(F.FM_SAVE_KEY, "{quebrado");
    disk.setItem(`${F.FM_SAVE_KEY}-guardado`, text);
    const { desk } = setup(disk);
    // Quem abre guarda o texto que não leu: aqui a cópia boa já estava lá.
    disk.setItem(`${F.FM_SAVE_KEY}-guardado`, text);
    expect(desk.create(one, free.saves)).toBeNull();
    expect([C.copyText(desk.read().copies[0].n, disk), desk.restore(1, free.saves)]).toEqual([text, "full"]);
    expect(C.copyText(1, disk)).toBe(text);
    const at = desk.restore(1, paid.saves) as C.SlotNo;
    expect([typeof at, desk.read().copies, C.openSlot(at, disk)?.userClubId, openOf(desk)?.userClubId]).toEqual(["number", [], three.userClubId, one.userClubId]);
  });
});

describe("várias carreiras", () => {
  it("cada uma na sua vaga: jogar uma, trocar e voltar não mexe na outra", () => {
    const { desk, disk } = setup();
    desk.create(one, paid.saves);
    desk.create(two, paid.saves);
    desk.create(three, paid.saves);
    expect([desk.read().slot, desk.read().slots.map((x) => x.card?.club.id)]).toEqual([3, [one, two, three, null, null].map((s) => s?.userClubId)]);
    desk.read().save.commit((s) => s && later(s, 9));
    expect(desk.open(1)).toBeNull();
    desk.read().save.commit((s) => s && later(s, 5));
    expect(desk.open(2)).toBeNull();
    expect([openOf(desk)?.userClubId, openOf(desk)?.week]).toEqual([two.userClubId, 1]);
    expect(C.SLOTS.slice(0, 3).map((n) => C.openSlot(n, disk)?.week)).toEqual([5, 1, 9]);
    // A lista lê a ficha, que anda com o save.
    expect(desk.read().slots.slice(0, 3).map((x) => x.card?.week)).toEqual([5, 1, 9]);
  });

  it("a mesma carreira pedida duas vezes nasce uma vez só", () => {
    const { desk } = setup();
    expect([desk.create(one, paid.saves), desk.create(one, paid.saves)]).toEqual([null, null]);
    expect(desk.read().slots.filter((x) => x.status === "save")).toHaveLength(1);
  });

  it("abrir conta como último acesso, também no save de antes", () => {
    const disk = new Shelf(), from = Date.now();
    disk.setItem(F.FM_SAVE_KEY, JSON.stringify(one));
    const { desk } = setup(disk);
    expect(desk.read().slots[0].card!.at).toBeGreaterThanOrEqual(from);
  });

  it("a gravação da que saiu está fechada: um passo atrasado dela não chega a lugar nenhum", () => {
    const { desk, disk } = setup();
    desk.create(one, paid.saves);
    const old = desk.read().save;
    desk.create(two, paid.saves);
    const before = new Map(disk.box);
    expect([old.commit((s) => s && later(s, 20)), old.retry()]).toEqual([false, false]);
    old.keepMine();
    old.reload();
    expect(disk.box).toEqual(before);
    expect(openOf(desk)?.userClubId).toBe(two.userClubId);
  });

  it("recarregar volta para a carreira da aba, e outra aba abre a dela", () => {
    const { desk, disk, tab } = setup();
    desk.create(one, paid.saves);
    desk.create(two, paid.saves);
    const other = setup(disk);
    other.desk.open(1);
    expect([setup(disk, tab).desk.read().slot, setup(disk, other.tab).desk.read().slot]).toEqual([2, 1]);
  });

  it("saves inteiros de uma versão anterior encolhem ao abrir, e gravar e trocar voltam a funcionar", () => {
    const disk = new Shelf(), texts = [one, two, three].map((s) => JSON.stringify(s));
    texts.forEach((text, i) => disk.setItem(C.slotKey(C.SLOTS[i]), text));
    disk.setItem(`${C.slotKey(1)}-guardado`, texts[2]);
    // O navegador já está cheio: nem uma letra a mais entrava.
    disk.room = [...disk.box.values()].reduce((sum, text) => sum + text.length, 0);
    const { desk } = setup(disk);
    expect([1, 2, 3].map((n) => C.slotText(n as C.SlotNo, disk))).toEqual(texts);
    expect(C.copyText(1, disk)).toBe(texts[2]);
    desk.read().save.commit((s) => s && later(s, 7));
    expect([desk.read().save.read().status, desk.open(desk.read().slot === 1 ? 2 : 1)]).toEqual(["SAVED", null]);
    expect([...disk.box.values()].reduce((sum, text) => sum + text.length, 0)).toBeLessThan(disk.room / 3);
  });

  it("partida aberta fica com a carreira dela", () => {
    const { desk } = setup(), live = { ...two, liveMatch: { id: "x" } } as unknown as F.FmCareerState;
    desk.create(one, paid.saves);
    desk.create(live, paid.saves);
    desk.open(1);
    expect([openOf(desk)?.liveMatch ?? null, desk.read().slots.map((x) => x.card?.live)]).toEqual([null, [false, true, undefined, undefined, undefined]]);
  });

  it("todas ficam compactadas, a aberta também, e cinco cabem onde duas inteiras não cabiam", () => {
    const { desk, disk } = setup();
    disk.room = JSON.stringify(one).length * 1.5;
    for (const s of [one, two, three, one, two]) expect(desk.create(s, paid.saves)).toBeNull();
    expect(desk.read().save.read().status).toBe("SAVED");
    expect(C.SLOTS.map((n) => isPacked(disk.getItem(C.slotKey(n))!))).toEqual([true, true, true, true, true]);
    for (const n of C.SLOTS) expect(C.openSlot(n, disk)?.userClubId).toBe([one, two, three, one, two][n - 1].userClubId);
  });

  it("o limite do plano: a segunda não entra no grátis nem a sexta no vitalício, e nada é tocado", () => {
    for (const { saves } of [free, paid]) {
      const { desk, disk } = setup();
      for (let i = 0; i < saves; i++) expect(desk.create(i % 2 ? one : two, saves)).toBeNull();
      const before = new Map(disk.box);
      expect([desk.whyNotCreate(saves), desk.create(three, saves)]).toEqual(["full", "full"]);
      expect(disk.box).toEqual(before);
    }
    expect([free.saves, paid.saves]).toEqual([1, 5]);
  });

  it("quem deixou de ter a conta não perde carreira: abre todas, e só não começa outra", () => {
    const { desk } = setup();
    for (const s of [one, two, three]) desk.create(s, paid.saves);
    expect([desk.open(1), desk.open(2), desk.create(one, free.saves)]).toEqual([null, null, "full"]);
    expect(desk.read().slots.filter((x) => x.status === "save")).toHaveLength(3);
  });

  it("tomar o lugar da aberta troca só ela", () => {
    const { desk, disk, touched } = setup();
    desk.create(one, paid.saves);
    desk.create(two, paid.saves);
    const first = disk.getItem(C.slotKey(1));
    expect(desk.create(three, free.saves, true)).toBeNull();
    expect([desk.read().slot, openOf(desk)?.userClubId, disk.getItem(C.slotKey(1)), touched]).toEqual([2, three.userClubId, first, [1, 2, 2]]);
  });

  it("apagar tira uma só; a aberta dá lugar à jogada há menos tempo, e a cópia que não abriu fica", () => {
    const { desk, disk, erased } = setup();
    for (const s of [one, two, three]) desk.create(s, paid.saves);
    disk.setItem(`${C.slotKey(2)}-guardado`, "{quebrado");
    desk.erase(2);
    expect([desk.read().slot, desk.read().slots.map((x) => x.status), erased, desk.read().copies.map((x) => x.n)]).toEqual([3, ["save", "empty", "save", "empty", "empty"], [2], [2]]);
    desk.erase(3);
    expect([desk.read().slot, openOf(desk)?.userClubId, erased]).toEqual([1, one.userClubId, [2, 3]]);
    desk.erase(1);
    expect([openOf(desk), [...disk.box.keys()].filter((k) => /manager(-\d)?(-ficha)?$/.test(k))]).toEqual([null, []]);
  });

  it("dar nome vale para a aberta e para as outras; em branco, volta o do clube", () => {
    const { desk, disk } = setup();
    desk.create(one, paid.saves);
    desk.create(two, paid.saves);
    expect([desk.rename(2, "  A   volta "), desk.rename(1, "x".repeat(80))]).toEqual([true, true]);
    expect([openOf(desk)?.saveName, C.openSlot(1, disk)?.saveName?.length, desk.read().slots.slice(0, 2).map((x) => x.card?.label?.length)]).toEqual(["A volta", C.NAME_MAX, [C.NAME_MAX, 7]]);
    desk.rename(2, " ");
    expect(openOf(desk)).not.toHaveProperty("saveName");
  });

  it("sem espaço para gravar a aberta, trocar é recusado em vez de perder o que só está na memória", () => {
    const { desk, disk } = setup();
    desk.create(one, paid.saves);
    desk.create(two, paid.saves);
    disk.room = 0;
    desk.read().save.commit((s) => s && later(s, 7));
    expect([desk.read().save.read().status, desk.whyNotOpen(1), desk.open(1), desk.whyNotCreate(paid.saves)]).toEqual(["FAILED", "unsaved", "unsaved", "unsaved"]);
    desk.read().save.keepSession();
    expect([desk.open(1), openOf(desk)?.week]).toEqual(["unsaved", 7]);
    disk.room = Infinity;
    expect([desk.open(1), C.openSlot(2, disk)?.week]).toEqual([null, 7]);
  });
});
