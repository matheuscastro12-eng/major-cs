import { useEffect, useRef } from "react";
import type { FormEvent, ReactNode } from "react";

/** Uma pergunta por cima da sala. Esc e o fundo fecham. */
export default function Sheet({ title, close, submit, children, foot }: { title: string; close: () => void; submit: () => void; children: ReactNode; foot: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current; if (el && !el.open) el.showModal(); }, []);
  return (
    <dialog ref={box} className="sala-sheet" aria-labelledby="sala-sheet" onClose={close} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); submit(); }}>
        <h2 id="sala-sheet">{title}</h2>
        {children}
        <div className="sala-acts">{foot}</div>
      </form>
    </dialog>
  );
}
