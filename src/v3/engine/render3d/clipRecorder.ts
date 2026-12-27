// Gravação do canvas em WebM, com foto PNG quando o navegador não grava vídeo.

export type ClipSupport = 'video' | 'photo';

const TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

function pickType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

export function clipSupport(canvas: Pick<HTMLCanvasElement, 'captureStream'> | null): ClipSupport {
  return canvas && typeof canvas.captureStream === 'function' && pickType() ? 'video' : 'photo';
}

/** Nome de arquivo sem acento nem símbolo. */
export function clipFileName(parts: string[], extension: string): string {
  const name = parts.join('-').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${name || 'clipe'}.${extension}`;
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // O download começa depois do clique: soltar a URL na hora cancela em alguns navegadores.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export interface Recording {
  /** Encerra e devolve o vídeo. */
  stop: () => Promise<Blob>;
  /** Descarta sem salvar. */
  cancel: () => void;
}

export function startRecording(canvas: HTMLCanvasElement, fps = 30): Recording {
  const mimeType = pickType();
  if (!mimeType) throw new Error('Gravação de vídeo indisponível neste navegador.');
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  const done = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType.split(';')[0] }));
    recorder.onerror = () => reject(new Error('A gravação falhou.'));
  });
  // cancel() ninguém espera; sem isto um erro ali viraria rejeição não tratada.
  done.catch(() => undefined);
  const close = () => {
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
  };
  recorder.start(500);
  return {
    stop() {
      close();
      return done;
    },
    cancel: close,
  };
}
