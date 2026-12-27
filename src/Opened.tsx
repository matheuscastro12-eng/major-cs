import { useEffect } from 'react'

/** Quanto a abertura espera os rostos da primeira tela. Rede lenta não segura o jogo por eles. */
const PHOTOS_MS = 600

/** A primeira tela está de pé: a abertura do index.html sai de cima dela, com o que se vê já no lugar. */
export default function Opened() {
  useEffect(() => {
    const boot = document.getElementById('boot')
    if (!boot) return
    const photos = [...document.querySelectorAll<HTMLImageElement>('.portrait img')].filter((img) => img.getBoundingClientRect().top < innerHeight)
    // A arena da capa é fundo de CSS: sem elemento para perguntar se já chegou.
    const cover = document.querySelector('.hero') && Object.assign(new Image(), { src: '/art/hero-arena.webp' })
    const timers = [0, 0]
    const leave = () => {
      if (boot.dataset.out === undefined)
        // Dois quadros: o retrato troca o lugar vazio pela foto no quadro seguinte ao da carga.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          boot.dataset.out = ''
          timers[1] = window.setTimeout(() => {
            boot.remove()
            delete document.documentElement.dataset.boot
          }, 520)
        }))
    }
    timers[0] = window.setTimeout(leave, PHOTOS_MS)
    void Promise.all([...photos, ...(cover ? [cover] : [])].map((img) => img.decode().catch(() => {}))).then(leave)
    return () => timers.forEach(clearTimeout)
  }, [])
  return null
}
