// Um nome só por lugar: o que está escrito no mapa é o que a lista dos cinco, o arrasto e a pausa da partida dizem.
import { MAP_UNIT_POSITIONS } from "../../../data/maps";
import { t, tk } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import type { MapId } from "../../../types";

/** Os dois bombs, e o que se grita em inglês em qualquer idioma. */
type Call = "A" | "B" | "CT" | "Pit" | "Quad" | "Donut" | "Heaven" | "Hell" | "Hut" | "Mini" | "Squeaky" | "Secret" | "Decon" | "Ivy" | "Popdog";
type Name = Call | TranslationKey;

const MID = tk("data.local.meio"), MAIN_A = tk("data.local.mainA"), CONNECTOR = tk("data.local.conector"), PALACE = tk("data.local.palace"),
  RAMP = tk("data.local.rampa"), SHORT = tk("data.local.short"), BACK_B = tk("data.local.fundoB"),
  APPS = tk("plays.place.apps"), WINDOW = tk("plays.place.window"), ALLEY = tk("plays.place.alley"), RUINS = tk("plays.place.ruins"), TUNNEL = tk("plays.place.tunnel");

/** Por mapa: o nome, o ponto em que ele fica escrito, e os vizinhos que atendem por ele. */
const AREAS: Record<MapId, readonly (readonly [name: Name, at: string, ...near: string[]])[]> = {
  de_mirage: [
    ["A", "BombsiteA"], ["B", "BombsiteB"], [MID, "Middle", "TopofMid", "SideAlley"], [PALACE, "PalaceInterior", "PalaceAlley"], [RAMP, "TRamp", "Scaffolding"],
    [APPS, "Apartments", "BackAlley", "House"], [tk("plays.place.underpass"), "Underpass"], [SHORT, "Catwalk"], [WINDOW, "SnipersNest", "Ladder"], [CONNECTOR, "Connector"],
    [tk("data.local.jungle"), "Jungle"], [tk("data.local.stairs"), "Stairs"], [tk("plays.place.market"), "Shop"], [tk("plays.place.van"), "Truck"], ["CT", "CTSpawn"],
  ],
  de_inferno: [
    ["A", "BombsiteA"], ["B", "BombsiteB"], [MID, "Middle", "TopofMid", "LowerMid", "Underpass"], [tk("plays.place.secondMid"), "SecondMid"],
    [APPS, "Apartments", "BackAlley", "Bridge", "Upstairs", "Kitchen", "Deck"], [RAMP, "TRamp"], [tk("data.local.banana"), "Banana"], [tk("data.local.varanda"), "Balcony"],
    [tk("data.local.arco"), "Arch"], [tk("data.local.biblioteca"), "Library"], ["Pit", "Pit"], ["Quad", "Quad"], [tk("plays.place.construction"), "Ruins"], ["CT", "CTSpawn"],
  ],
  de_dust2: [
    ["A", "BombsiteA", "ExtendedA"], ["B", "BombsiteB"], [tk("data.local.fundo"), "LongA", "LongDoors", "OutsideLong"], ["Pit", "Pit", "Side"], [MID, "Middle", "TopofMid", "MidDoors"],
    [SHORT, "Catwalk", "ShortStairs"], [tk("data.local.tunel"), "UpperTunnel", "LowerTunnel", "TunnelStairs", "OutsideTunnel", "TRamp"], [tk("plays.place.rampA"), "ARamp"],
    [tk("plays.place.underA"), "UnderA"], [tk("plays.place.doorsB"), "BDoors"], [WINDOW, "Hole"], ["CT", "CTSpawn"],
  ],
  de_ancient: [
    ["A", "BombsiteA"], ["B", "BombsiteB"], [MID, "Middle", "TopofMid"], [MAIN_A, "MainHall"], ["Donut", "SideHall"], [tk("data.local.caverna"), "SideEntrance", "TSideUpper"],
    [tk("data.local.rampaB"), "Ramp", "TSideLower"], [tk("plays.place.house"), "House"], [ALLEY, "Alley"], [RUINS, "Ruins", "Water", "Tunnel"], ["CT", "CTSpawn"],
  ],
  de_anubis: [
    ["A", "BombsiteA"], ["B", "BombsiteB"], [MID, "Middle", "MidDoors"], [MAIN_A, "Main", "TSideUpper"], [tk("data.local.mainB"), "OutsideLong", "Ruins"], [tk("data.local.ponte"), "Bridge"],
    [tk("data.local.canal"), "Canal", "TStairs", "Street"], [CONNECTOR, "Connector"], [BACK_B, "BackofB"], [ALLEY, "Alley", "Bricks", "LowerTunnel", "SnipersNest"], [PALACE, "PalaceInterior"],
    [tk("plays.place.walkway"), "Walkway"], ["Heaven", "Heaven"], [TUNNEL, "TunnelStairs", "Tunnel", "Water"], [tk("plays.place.fountain"), "Fountain"], ["CT", "CTSpawn", "CTSideUpper"],
  ],
  de_nuke: [
    ["A", "BombsiteA"], ["B", "BombsiteB", "Observation", "LockerRoom"], [tk("data.local.fora"), "Outside", "Silo", "Yard", "Red", "Cross"], [tk("data.local.lobby"), "Lobby", "Vending", "Trophy"],
    ["Hut", "Hut", "HutRoof"], ["Squeaky", "Squeaky"], [MAIN_A, "Main"], ["Mini", "Mini"], [tk("data.local.garagem"), "Garage"], ["Heaven", "Heaven", "Catwalk", "Rafters", "Crane"], ["Hell", "Hell"],
    [RAMP, "Ramp", "Control", "Admin"], ["Secret", "Secret"], [tk("plays.place.vents"), "Vents"], ["Decon", "Decon"], [TUNNEL, "Tunnels"], ["CT", "CTSpawn"],
  ],
  de_train: [
    ["A", "BombsiteA", "ElectricalBox"], ["B", "BombsiteB"], ["Ivy", "Ivy"], [ALLEY, "Alley", "Dumpster"], [MAIN_A, "TMain", "TStairs", "TSideUpper"], ["Popdog", "LongDog"],
    [BACK_B, "BackofB"], [CONNECTOR, "Connector"], [tk("data.local.tunelCt"), "Tunnels"], ["CT", "CTSpawn", "Entrance"],
  ],
};

const isKey = (name: Name): name is TranslationKey => name.includes(".");
/** Os nomes antigos do radar são gritados em maiúsculas; no meio de uma frase, não. */
const spoken = (text: string) => text.replace(/\p{Lu}{3,}/gu, (word) => word[0] + word.slice(1).toLocaleLowerCase());
const nameOf = (name: Name): string => (name === "A" || name === "B" ? t("plays.site", { site: name }) : isKey(name) ? spoken(t(name)) : name);

/** O nome de um lugar, no idioma em uso: "Bomb A", "Fundo". */
export const placeText = (map: MapId, id: string): string => nameOf(AREAS[map].find(([, ...ids]) => ids.includes(id))?.[0] ?? (id as Name));

/** Os nomes que o mapa escreve: primeiro os que a lista ao lado cita, depois os mais conhecidos. As letras dos bombs têm desenho próprio. */
export function placesOn(map: MapId, cited: readonly string[]): { id: string; text: string; said: boolean }[] {
  const known = MAP_UNIT_POSITIONS[map].calloutLabels.map(([id]) => id);
  return AREAS[map].flatMap(([name, at, ...near]) => {
    const said = [at, ...near].some((id) => cited.includes(id));
    return name !== "A" && name !== "B" && (said || known.includes(at)) ? [{ id: at, text: nameOf(name), said }] : [];
  }).sort((a, b) => Number(b.said) - Number(a.said));
}
