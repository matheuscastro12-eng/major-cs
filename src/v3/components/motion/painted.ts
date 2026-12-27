/**
 * Espera a tela mostrar o botão apertado. Conta pesada que começa no mesmo gesto segura o quadro, e o clique parece
 * perdido: antes dela, `await painted()`, com `aria-busy` no botão. O traço em `motion.css` só aparece se passar de 150 ms.
 */
export const painted = () =>
  new Promise<void>((done) => {
    // Aba escondida não desenha: segue sem o quadro.
    const late = setTimeout(done, 100);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(late);
        done();
      }),
    );
  });
