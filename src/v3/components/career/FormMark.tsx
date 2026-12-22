/** Quadrado de forma: V, D ou sem dado. */
export function FormMark({ r }: { r: string | null }) {
  if (!r)
    return (
      <b className="fm-none" role="img" aria-label="Sem dados">
        –
      </b>
    );
  const won = r === "V",
    text = won ? "Vitória" : "Derrota";
  return (
    <b className={won ? "V" : "D"} role="img" aria-label={text} title={text}>
      {won ? "V" : "D"}
    </b>
  );
}
