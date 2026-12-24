import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NumberShift from "./NumberShift";

const html = (node: React.ReactNode) => renderToStaticMarkup(node);
/** O texto da página sem as etiquetas: os rolos vivem no CSS e não entram aqui. */
const words = (s: string) => s.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const wheel = (s: string) => [...s.matchAll(/data-pass="([^"]*)" style="([^"]*)"/g)].map(([, pass, style]) => ({ pass: pass.split("\n"), style }));

describe("número que muda", () => {
  it("parado é só o número", () => {
    expect(html(<NumberShift value={65} />)).toBe('<span class="shift">65</span>');
    expect(html(<NumberShift value={65} from={65} cause="Treino" />)).toBe('<span class="shift">65</span>');
  });

  it("diz quanto, para que lado e por quê", () => {
    const up = html(<NumberShift value={65} from={62} cause="Folga na quarta" />);
    expect(up).toContain("65, +3, Folga na quarta");
    expect(up).toContain('data-tone="good"');
    expect(wheel(up)).toMatchObject([{ pass: ["2", "3", "4", "5"] }]);
    const down = html(<NumberShift value={62} from={65} cause="Derrota" />);
    expect(down).toContain("62, −3, Derrota");
    expect(down).toContain('data-tone="bad"');
  });

  it("fadiga melhora para baixo e ranking sobe quando o número cai", () => {
    expect(html(<NumberShift value={31} from={40} good="down" />)).toMatch(/−9.*data-tone="good"/s);
    expect(html(<NumberShift value={48} from={40} good="down" />)).toMatch(/\+8.*data-tone="bad"/s);
    const rank = html(<NumberShift value={9} from={12} rank format={(n) => `#${n}`} />);
    expect(rank).toMatch(/#9, ↑3.*data-tone="good" data-dir="up"/s);
    expect(html(<NumberShift value={5} from={3} good="none" />)).not.toContain("data-tone");
  });

  it("a diferença é a que o olho faz com os dois números escritos", () => {
    // 62,6 aparece 63 e 65,4 aparece 65: a conta é 2, não 3.
    expect(html(<NumberShift value={65.4} from={62.6} />)).toContain("65, +2");
    expect(html(<NumberShift value={65.2} from={64.8} />)).not.toContain("data-on");
    expect(html(<NumberShift value={0} from={2.4} digits={1} formatDiff={(d) => `${d} pp`} />)).toContain("−2.4 pp");
    expect(html(<NumberShift value={-0.2} />)).toContain(">0<");
  });

  it("o rolo começa no valor velho, para no novo e nunca passa por um valor que não existiu", () => {
    for (let a = 0; a <= 1200; a += 7)
      for (const b of [0, 7, 10, 38, 99, 100, 115, 980, 1024]) {
        if (a === b) continue;
        const s = html(<NumberShift value={b} from={a} bare />),
          up = b > a,
          reels = wheel(s).map(({ pass, style }) => {
            expect(style).toContain(up ? "--shift-go:0%" : "--shift-rest:0%");
            return up ? pass : [...pass].reverse();
          });
        // Primeiro quadro: os rolos no começo, com o texto parado em volta, dizem o valor velho.
        let i = 0;
        const first = s.slice(s.indexOf('aria-hidden="true">')).replace(/<span class="shift-d".*?<\/span><\/span>/gs, () => reels[i++][0]).replace(/<[^>]+>|aria-hidden="true">/g, "");
        expect(first.replace(/[\s,.]/g, "")).toBe(String(a));
        // Sem os rolos, a página lê o valor final: uma vez para o leitor de tela, uma para o olho.
        expect(words(s).replace(/[|,.]/g, "")).toBe(`${b}${b}`);
        for (const seq of reels.filter((r) => r.length > 2))
          for (let k = 1; k < seq.length; k++) expect((+seq[k] - +seq[k - 1] + 10) % 10).toBe(up ? 1 : 9);
      }
  });

  it("dinheiro que muda de unidade troca inteiro", () => {
    const money = (k: number) => (k >= 1000 ? `US$ ${k / 1000} mi` : `US$ ${k} mil`),
      s = html(<NumberShift value={980} from={1240} format={money} />);
    expect(wheel(s).map((r) => r.pass)).toEqual([["US$ 980 mil", "US$ 1.24 mi"]]);
    expect(s).toContain("−US$ 260 mil");
  });

  it("placar corre sem etiqueta", () => {
    expect(html(<NumberShift value={10} from={9} bare />)).not.toContain("shift-note");
  });
});
