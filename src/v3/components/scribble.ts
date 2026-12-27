/** Cada nome assina do seu jeito: a letra decide a altura e a largura do traço. O desenho cabe em 190 por 56. */
export function scribble(name: string): string {
  const letters = [...name].slice(0, 9).map((ch) => ch.charCodeAt(0));
  let x = 8,
    d = `M8 40`;
  letters.forEach((code, i) => {
    const w = 11 + (code % 6) * 1.6,
      up = i === 0 ? 34 : 9 + (code % 5) * 3.4,
      dip = 2 + (code % 4);
    d += ` c${w * 0.1} ${-up * 0.9} ${w * 1.05} ${-up * 1.25} ${w * 0.62} ${-up * 0.2} s${-w * 0.35} ${up * 0.42} ${w * 0.38} ${dip - 2}`;
    x += w;
  });
  return `${d} q18 -6 34 -9 M${x + 26} 49 q${-(x + 10) / 2} -7 ${-(x + 6)} 3`;
}
