// As peças da prateleira: taça, medalha, plaqueta e camisa. A taça é a mesma do palco; o resto é desenhado aqui.
import type { CareerJersey } from "../../../engine/immersion/fragmovie";

const CUP = { cup: "/art/arena/trophy-cup.webp", major: "/art/arena/trophy-major.webp" };

/** Sem conquista, fica só a silhueta de quem ainda vem. */
export const Cup = ({ major = false, ghost = false }: { major?: boolean; ghost?: boolean }) => {
  const src = CUP[major ? "major" : "cup"];
  return ghost ? <span className="rg-cup" data-ghost aria-hidden="true" style={{ maskImage: `url(${src})`, WebkitMaskImage: `url(${src})` }} />
    : <img className="rg-cup" src={src} alt="" loading="lazy" width={560} height={720} />;
};

/** MVP é disco cheio com a estrela; EVP é o anel aberto. A forma conta a diferença sem depender da cor. */
export function Medal({ kind, ghost = false }: { kind: "MVP" | "EVP"; ghost?: boolean }) {
  return (
    <svg className="rg-medal" data-kind={kind} data-ghost={ghost || undefined} viewBox="0 0 72 104" aria-hidden="true">
      <path className="rg-ribbon" d="M14 0h18l10 38-14 8Z" />
      <path className="rg-ribbon" data-fold d="M58 0H40L30 38l14 8Z" />
      <circle className="rg-disc" cx="36" cy="70" r="30" />
      <circle className="rg-rim" cx="36" cy="70" r="24" />
      {kind === "MVP" ? <path className="rg-star" d="m36 53 5 11.3 12.3 1.2-9.3 8.1 2.8 12L36 79.3 25.2 85.6l2.8-12-9.3-8.1 12.3-1.2Z" />
        : <path className="rg-mark" d="m24 71 8 8 16-18" />}
    </svg>
  );
}

/** Tinta que se lê sobre a cor do clube. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#10161f" : "#ffffff";
}

/** As costas da camisa, no cabide, com o nome de quem vestiu. */
export function Shirt({ jersey, nick }: { jersey?: Pick<CareerJersey, "primaryColor" | "secondaryColor">; nick: string }) {
  const size = Math.min(17, 128 / Math.max(6, nick.length));
  return (
    <svg className="rg-shirt" data-ghost={!jersey || undefined} viewBox="0 -8 160 170" aria-hidden="true">
      <path className="rg-hook" d="M80 24V12a6 6 0 1 0-6-6M46 34l34-12 34 12" />
      <path className="rg-cloth" style={jersey && { fill: jersey.primaryColor }} d="M56 30c14 9 34 9 48 0l30 12 20 38-26 13-8-13v80H40V80l-8 13L6 80l20-38Z" />
      {jersey && (
        <>
          <path style={{ fill: jersey.secondaryColor }} d="M6 80l26 13 4-6.5L9.5 73.3ZM154 80l-26 13-4-6.5 26.5-13.2ZM40 148h80v5H40Z" />
          <text x="80" y="70" textAnchor="middle" fontSize={size} fill={inkOn(jersey.primaryColor)}>{nick}</text>
        </>
      )}
    </svg>
  );
}
