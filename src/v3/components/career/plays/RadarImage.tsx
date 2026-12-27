import { assetUrl } from "../../../assets";
import type { MapId } from "../../../types";
import { boardOf, shiftOf } from "./ways";

/** A foto do radar no quadro: o andar de cima e, na Nuke, o de baixo ao lado. */
export default function RadarImage({ map }: { map: MapId }) {
  const { lower } = boardOf(map),
    image = (floor = "") => assetUrl(`maps3d/${map}_radar${floor}.png`);
  return (
    <>
      <defs>
        {/* corta o fio de borda que vem no próprio arquivo de alguns radares */}
        <clipPath id="pl-up"><rect x={4} y={4} width={992} height={992} /></clipPath>
        {lower && <clipPath id="pl-low"><rect x={lower[0] - 8} y={lower[1] - 8} width={lower[2] - lower[0] + 16} height={lower[3] - lower[1] + 16} /></clipPath>}
      </defs>
      <image className="fm-radar-image" clipPath="url(#pl-up)" href={image()} width={1000} height={1000} />
      {lower && <g transform={`translate(${shiftOf(map)} 0)`}><image className="fm-radar-image" clipPath="url(#pl-low)" href={image("_lower")} width={1000} height={1000} /></g>}
    </>
  );
}
