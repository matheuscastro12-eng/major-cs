/** O escudo de quem não tem arquivo, num quadro de 100 por 108. As mesmas formas no placar (SVG) e no uniforme da partida (canvas). */
export const CREST = {
  frame: 'M4 13L50 3L96 13L88 72L50 104L12 72Z',
  field: 'M11 18L50 10L89 18L81 69L50 95L19 69Z',
  half: 'M89 18L81 69L50 95L19 69Z',
  shine: 'M11 18L50 10L89 18L17 51Z',
  plate: 'M12 28L50 35L88 28L76 56L50 81L24 56Z',
  top: 'M36 19L50 16L64 19L50 28Z',
  ink: '#090b10',
  board: '#10131a',
  text: { x: 50, y: 62, size: 36, weight: 900 },
} as const;

export const crestInitials = (tag: string): string => tag.slice(0, 2);
