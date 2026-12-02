// ── Título de sección de las páginas públicas (estilo deportivo, igual en todo el inicio) ─────────
// Una etiqueta pequeña en mayúsculas (letra condensada, verde lima) y debajo el título grande con la letra de
// marcador (Bebas Neue). Opcional: un texto corto debajo y algo a la derecha (un enlace, un contador…).
// Al aparecer en pantalla entra como el menú de un videojuego: la etiqueta se desliza y el título se descubre
// detrás de una barra verde que lo cruza.
import { useEffect, useRef, useState } from 'react'

export const LIMA = '#c8f53c'
export const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"              // títulos y números grandes
export const FC = "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"      // etiquetas en mayúsculas
export const FG = "'Big Shoulders Display', 'Bebas Neue', Impact, sans-serif"     // los DESTACADOS: títulos grandes (estilo letrero de estadio)

const CSS = `
@keyframes tsBarra { 0% { transform: translateX(-110%) skewX(-18deg) } 100% { transform: translateX(260%) skewX(-18deg) } }
@media (prefers-reduced-motion: reduce) { .ts-anima { transition: none !important; animation: none !important; clip-path: none !important; opacity: 1 !important; transform: none !important } }
`

export default function TituloSeccion({ etiqueta, titulo, sub, derecha, centrado = false, punto = null }) {
  const caja = useRef(null)
  const [visto, setVisto] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (visto || !caja.current) return undefined
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting) { setVisto(true); io.disconnect() } }, { rootMargin: '0px 0px -8% 0px' })
    io.observe(caja.current)
    return () => io.disconnect()
  }, [visto])
  const curva = 'cubic-bezier(.2,.8,.2,1)'
  return (
    <div ref={caja} style={{ display: 'flex', alignItems: 'flex-end', justifyContent: centrado ? 'center' : 'space-between', gap: 12, marginBottom: 16, textAlign: centrado ? 'center' : 'left' }}>
      <style>{CSS}</style>
      <div style={{ minWidth: 0 }}>
        {etiqueta && (
          <div className="ts-anima" style={{ display: 'flex', alignItems: 'center', justifyContent: centrado ? 'center' : 'flex-start', gap: 8, fontFamily: FC, fontSize: '.82rem', fontWeight: 700, letterSpacing: '.24em', textTransform: 'uppercase', color: LIMA,
            opacity: visto ? 1 : 0, transform: visto ? 'none' : 'translateX(-24px)', transition: `opacity .5s ${curva}, transform .6s ${curva}` }}>
            {punto && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: punto, boxShadow: `0 0 10px ${punto}`, flexShrink: 0 }}/>}
            {etiqueta}
          </div>
        )}
        <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', overflow: 'hidden', marginTop: 4, verticalAlign: 'top' }}>
          <h2 className="ts-anima" style={{ margin: 0, fontFamily: FG, fontWeight: 900, fontSize: 'clamp(2.1rem, 8.6vw, 2.8rem)', lineHeight: .92, letterSpacing: '.01em', color: '#fff', textTransform: 'uppercase',
            clipPath: visto ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)', transition: `clip-path .7s ${curva} .12s` }}>{titulo}</h2>
          {visto && <span aria-hidden="true" className="ts-anima" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: '34%', background: `linear-gradient(90deg, transparent, ${LIMA}, transparent)`, opacity: .85, mixBlendMode: 'screen', pointerEvents: 'none', animation: `tsBarra .9s ${curva} .1s both` }}/>}
        </div>
        {sub && <div className="ts-anima" style={{ marginTop: 6, fontSize: '.84rem', fontWeight: 500, color: 'rgba(255,255,255,.58)', lineHeight: 1.4, opacity: visto ? 1 : 0, transition: `opacity .6s ${curva} .35s` }}>{sub}</div>}
      </div>
      {derecha && <div style={{ flexShrink: 0 }}>{derecha}</div>}
    </div>
  )
}
