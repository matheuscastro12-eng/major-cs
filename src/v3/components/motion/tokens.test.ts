// Token que sai da folha não dá erro em lugar nenhum: a animação que o usa só para de acontecer.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\.tsx?$/.test(f));

it("todo token de movimento usado na v3 existe", () => {
  // O comentário do alto explica cada token pelo nome: não vale como definição.
  const sheet = readFileSync(join(root, "styles/motion.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
    // Fora da folha, só o que um componente escreve no próprio elemento.
    known = new Set(sheet.match(/--m-[a-z]+(?=:)/g)),
    used = new Map<string, string>();
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    for (const [, name] of text.matchAll(/(?:var\(|["'])(--m-[a-z]+)/g)) if (!used.has(name)) used.set(name, file);
    if (file.endsWith(".tsx")) for (const [, name] of text.matchAll(/["'](--m-[a-z]+)["']\s*:/g)) known.add(name);
  }
  expect(used.size).toBeGreaterThan(8);
  expect([...used].filter(([name]) => !known.has(name))).toEqual([]);
});

it("animação sem fim só em quem foi chamado pela classe: uma regra de etiqueta pôs 98 marcas do resultado para piscar", () => {
  for (const file of files.filter((f) => f.endsWith(".css"))) {
    const sheet = readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, who] of sheet.matchAll(/([^{}]+)\{[^{}]*\binfinite\b[^{}]*\}/g))
      for (const one of who.split(/,(?![^(]*\))/)) expect([file, one.trim()]).toEqual([file, expect.stringMatching(/[.[]/)]);
  }
});
