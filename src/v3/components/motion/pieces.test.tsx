import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Fill from "./Fill";
import Skeleton from "./Skeleton";

describe("barra que preenche", () => {
  it("desliza até o valor e para nas pontas", () => {
    expect(html(<Fill value={65} />)).toContain("translateX(-35%)");
    expect(html(<Fill value={140} />)).toContain("translateX(0%)");
    expect(html(<Fill value={-3} />)).toContain("translateX(-100%)");
    expect(html(<Fill value={3} max={4} />)).toContain("translateX(-25%)");
  });

  it("parte do valor velho só quando ele veio", () => {
    expect(html(<Fill value={65} from={40} />)).toMatch(/data-run="true".*--m-from:translateX\(-60%\)/);
    expect(html(<Fill value={65} />)).not.toContain("data-run");
  });

  it("com rótulo conta o valor ao leitor de tela; sem rótulo é só desenho", () => {
    expect(html(<Fill value={65} label="Moral" />)).toMatch(/role="meter" aria-label="Moral".*aria-valuenow="65"/);
    expect(html(<Fill value={65} />)).toContain('aria-hidden="true"');
  });
});

it("esqueleto guarda o lugar das linhas e diz o que vem", () => {
  const out = html(<Skeleton label="Abrindo o replay" rows={3} height={44} />);
  expect(out.match(/<span/g)).toHaveLength(3);
  expect(out).toMatch(/role="status" aria-label="Abrindo o replay".*--m-row:44px/);
});
