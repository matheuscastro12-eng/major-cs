import { useId } from "react";
import type { CSSProperties } from "react";
import { fitFace } from "./fitFace";
/** O rosto de quem chegou com a camisa de agora: corpo de um colega, pescoço no tom do rosto, cabeça recortada na linha do queixo. */
export default function DressedPortrait({ body, face, shown, soft, load, fail }: { body: string; face: string; shown: boolean; soft: boolean; load: (url: string) => void; fail: (url: string) => void }) {
  const id = "dp" + useId().replace(/\W/g, ""),
    f = fitFace(body, face),
    ref = (name: string) => `url(#${id}${name})`;
  const photo = (url: string, w: number, h: number) => <image href={url} width={w} height={h} onLoad={() => load(url)} onError={() => fail(url)} />;
  return (
    <svg className="dressed" viewBox={`0 ${f.top} ${f.w} ${f.h - f.top}`} preserveAspectRatio="xMidYMax meet" data-soft={soft || undefined} style={{ "--close": f.close.zoom.toFixed(3), "--chin": f.close.chin.toFixed(3), opacity: shown ? undefined : 0 } as CSSProperties} aria-hidden="true">
      <defs>
        <filter id={id + "b"}><feGaussianBlur stdDeviation={f.blur} /></filter>
        <filter id={id + "s"} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={f.blur * 2.4} /></filter>
        <filter id={id + "e"} filterUnits="userSpaceOnUse" x={-f.face.w} y={-f.face.h} width={f.face.w * 3} height={f.face.h * 3}><feGaussianBlur stdDeviation={f.face.blur} /></filter>
        <filter id={id + "t"} colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="gamma" exponent={f.tone[0]} />
            <feFuncG type="gamma" exponent={f.tone[1]} />
            <feFuncB type="gamma" exponent={f.tone[2]} />
          </feComponentTransfer>
        </filter>
        <linearGradient id={id + "g"} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={f.face.ear} y2={f.face.chin}>
          <stop stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        {/* O pescoço some por trás da mandíbula aos poucos: em quem tem o rosto mais fino, não sobra quina. */}
        <linearGradient id={id + "u"} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={f.fade[0]} y2={f.fade[1]}>
          <stop stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" />
        </linearGradient>
        <mask id={id + "h"} maskUnits="userSpaceOnUse" x="0" y="0" width={f.face.w} height={f.face.h}><path d={f.face.head} fill="#fff" filter={ref("e")} /></mask>
        <mask id={id + "r"} maskUnits="userSpaceOnUse" x="0" y="0" width={f.face.w} height={f.face.h}><rect width={f.face.w} height={f.face.h} fill={ref("g")} /></mask>
        <mask id={id + "c"} maskUnits="userSpaceOnUse" x="0" y="0" width={f.w} height={f.h}><path d={`M0 ${f.chin}H${f.w}V${f.h}H0Z`} fill="#fff" /><path d={f.neck} fill={ref("u")} stroke={ref("u")} strokeWidth={f.blur * 2} /></mask>
        <mask id={id + "n"} maskUnits="userSpaceOnUse" x="0" y="0" width={f.w} height={f.h}><path d={f.neck} fill={ref("u")} filter={ref("b")} /></mask>
      </defs>
      {/* O cabelo comprido passa por trás do pescoço. */}
      {f.long && <g transform={f.transform}><g mask={ref("r")}><image href={face} width={f.face.w} height={f.face.h} /></g></g>}
      <g className="torso" mask={ref("c")}>{photo(body, f.w, f.h)}</g>
      <g mask={ref("n")}>
        <g filter={ref("t")}><image href={body} width={f.w} height={f.h} /></g>
        <path d={f.shade} fill={f.shadeColor} opacity="0.75" filter={ref("s")} />
      </g>
      <g className="face" transform={f.transform}><g mask={ref("h")}>{photo(face, f.face.w, f.face.h)}</g></g>
    </svg>
  );
}
