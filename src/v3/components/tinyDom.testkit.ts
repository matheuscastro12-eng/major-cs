// Um documento de mentira, só com o que o React pede para montar uma tela e receber um toque. Serve para provar o que depende de
// toque, de tempo e da ordem dos efeitos. Nada aqui desenha nem mede: tela se confere no navegador.
import { act } from "react";
import type { ReactNode } from "react";
import { vi } from "vitest";

type Listener = { type: string; run: (e: unknown) => void; capture: boolean };

export class El {
  nodeType = 1;
  parentNode: El | null = null;
  childNodes: El[] = [];
  /** Texto de um nó de texto. */
  nodeValue: string | null = null;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  style = { setProperty() {} };
  attributes: Record<string, string> = {};
  listeners: Listener[] = [];
  readonly nodeName: string;
  readonly ownerDocument: unknown;
  constructor(nodeName: string, ownerDocument: unknown) {
    this.nodeName = nodeName;
    this.ownerDocument = ownerDocument;
  }
  get tagName() { return this.nodeName; }
  get firstChild(): El | null { return this.childNodes[0] ?? null; }
  get lastChild(): El | null { return this.childNodes.at(-1) ?? null; }
  get nextSibling(): El | null { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  /** Nada tem tamanho: quem procura o que está à vista não acha. */
  getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0 }; }
  get textContent(): string { return this.nodeValue ?? this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(text: string) {
    this.childNodes = [];
    if (text) this.appendChild(textNode(text, this.ownerDocument));
  }
  setAttribute(name: string, value: unknown) { this.attributes[name] = String(value); }
  removeAttribute(name: string) { delete this.attributes[name]; }
  appendChild(node: El) { return this.insertBefore(node, null); }
  insertBefore(node: El, before: El | null) {
    node.parentNode?.removeChild(node);
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
    node.parentNode = this;
    return node;
  }
  removeChild(node: El) {
    this.childNodes = this.childNodes.filter((n) => n !== node);
    node.parentNode = null;
    return node;
  }
  contains(node: El | null): boolean { return !!node && (node === this || this.contains(node.parentNode)); }
  addEventListener(type: string, run: Listener["run"], how?: boolean | { capture?: boolean }) {
    this.listeners.push({ type, run, capture: typeof how === "object" ? !!how.capture : !!how });
  }
  removeEventListener(type: string, run: Listener["run"]) { this.listeners = this.listeners.filter((l) => l.type !== type || l.run !== run); }
  getAnimations() { return []; }
  animate() {}
  focus() {}
  scrollIntoView() {}
  showModal() {}
  close() {}
  /** Só classe e nome de elemento, um dentro do outro: ".uth-act button". */
  querySelectorAll(path: string): El[] {
    return path.split(" ").reduce<El[]>((from, step) => {
      const [tag, ...classes] = step.split("."),
        fits = (n: El) => (!tag || n.nodeName === tag) && classes.every((c) => n.attributes.class?.split(" ").includes(c)),
        under = (n: El): El[] => n.childNodes.flatMap((c) => [...(fits(c) ? [c] : []), ...under(c)]);
      return [...new Set(from.flatMap(under))];
    }, [this]);
  }
  querySelector(path: string) { return this.querySelectorAll(path)[0] ?? null; }
  /** As de um `select`. */
  get options() { return this.querySelectorAll("option"); }
}
function textNode(text: string, doc: unknown) {
  const node = new El("#text", doc);
  node.nodeType = 3;
  node.nodeValue = text;
  return node;
}

/** Instala o documento e um armazenamento vazio. Chame antes de montar; `vi.unstubAllGlobals()` desfaz. */
export function tinyDom() {
  const disk = new Map<string, string>(),
    doc = new El("#document", null) as El & Record<string, unknown>,
    make = (name: string) => new El(name, doc);
  doc.nodeType = 9;
  Object.assign(doc, {
    documentElement: make("html"), body: make("body"), activeElement: null, visibilityState: "visible", hidden: false,
    createElement: make, createElementNS: (_: string, name: string) => make(name), createTextNode: (text: string) => textNode(text, doc),
  });
  const localStorage = {
    getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k),
    key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; },
  };
  const page = new El("#window", null),
    globals = {
      document: doc, localStorage, HTMLIFrameElement: class {}, IS_REACT_ACT_ENVIRONMENT: true, innerWidth: 0, innerHeight: 0,
      addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
      matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
      location: { hash: "", href: "http://localhost/", pathname: "/", search: "" },
    };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  vi.stubGlobal("window", globalThis);
  doc.defaultView = globalThis;
  return { disk, doc };
}

/** Monta a tela com o React de verdade. */
export async function mount(ui: ReactNode) {
  const { createRoot } = await import("react-dom/client"),
    box = new El("div", document),
    root = createRoot(box as unknown as Element);
  await act(async () => root.render(ui));
  return {
    box,
    /** Um evento como o navegador manda: desce, e só volta se ninguém segurou na descida. Devolve false se cancelaram o que o elemento faria. */
    fire(target: El, type: string, more: Record<string, unknown> = {}): boolean {
      let held = false,
        kept = true;
      const event = { type, target, bubbles: true, cancelable: true, timeStamp: performance.now(), ...more, stopPropagation: () => void (held = true), preventDefault: () => void (kept = false) };
      act(() => {
        for (const capture of [true, false]) for (const l of box.listeners) if (l.type === type && l.capture === capture && !held) l.run(event);
      });
      return kept;
    },
    show: (next: ReactNode) => act(async () => root.render(next)),
    close: () => act(async () => root.unmount()),
  };
}
