import { useEffect, useRef, useState } from 'react'
import { sinMovimiento, modoLiviano } from '../lib/efectos'

// ── Efectos "de videojuego" del inicio ───────────────────────────────────────────────────────────
//  · FondoEstadio: luces de estadio que barren el fondo + chispas que suben, y todo se mueve un poco con el dedo o
//    el mouse (efecto de profundidad). Se pausa cuando no se ve, para no gastar batería.
//  · (El minijuego de dominadas está en DominadasJuego.jsx)
//  · Revelar: lo que va apareciendo al bajar entra deslizándose (como los menús de un juego).
//  · vibrar(): un toquecito de vibración al tocar (en Android; iPhone no lo permite y no pasa nada).
// Todo respeta "reducir movimiento" del celular: si está activado, no se anima nada.


// ── Luces de estadio y chispas ──
export function FondoEstadio() {
  const lienzo = useRef(null)
  useEffect(() => {
    const cv = lienzo.current
    if (!cv || sinMovimiento()) return undefined
    const ctx = cv.getContext('2d')
    // Luz suave: no necesita alta resolución (pintar el lienzo grande en cada cuadro era lo que más gastaba)
    const dpr = 1
    const liviano = modoLiviano()          // dentro de Instagram/Facebook o celular con poca memoria: se pinta una vez y queda quieto
    let ultimoCuadro = 0
    let W = 0, H = 0, raf = 0, visible = true, t0 = performance.now()
    const medir = () => { const r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0) }
    medir()
    const chispas = Array.from({ length: W < 600 ? 26 : 48 }, () => ({ x: Math.random(), y: Math.random(), v: .02 + Math.random() * .05, r: .6 + Math.random() * 1.6, f: Math.random() * 6 }))
    // Hacia dónde mira el dedo / mouse (-1 a 1), suavizado
    let px = 0, py = 0, mx = 0, my = 0
    const mover = e => { const x = e.touches ? e.touches[0].clientX : e.clientX, y = e.touches ? e.touches[0].clientY : e.clientY; mx = (x / window.innerWidth) * 2 - 1; my = (y / window.innerHeight) * 2 - 1 }
    window.addEventListener('pointermove', mover, { passive: true })
    window.addEventListener('touchmove', mover, { passive: true })
    const haz = (ox, oy, ang, largo, ancho, alpha) => {
      const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(ang) * largo, oy + Math.sin(ang) * largo)
      g.addColorStop(0, `rgba(230,255,170,${alpha})`); g.addColorStop(1, 'rgba(200,245,60,0)')
      ctx.fillStyle = g
      ctx.beginPath(); ctx.moveTo(ox, oy)
      ctx.lineTo(ox + Math.cos(ang - ancho) * largo, oy + Math.sin(ang - ancho) * largo)
      ctx.lineTo(ox + Math.cos(ang + ancho) * largo, oy + Math.sin(ang + ancho) * largo)
      ctx.closePath(); ctx.fill()
    }
    const pintar = ahora => {
      if (!liviano) raf = requestAnimationFrame(pintar)
      if (!liviano && (!visible || document.hidden)) return
      if (!liviano && ahora - ultimoCuadro < 32) return      // ~30 cuadros por segundo es suficiente para la luz
      ultimoCuadro = ahora
      const t = (ahora - t0) / 1000
      px += (mx - px) * .05; py += (my - py) * .05
      ctx.clearRect(0, 0, W, H)
      ctx.globalCompositeOperation = 'lighter'
      // Dos reflectores arriba que barren despacio (y se corren un poco con el dedo)
      const largo = Math.hypot(W, H) * 1.05
      haz(-20 + px * 30, -30, Math.PI * .28 + Math.sin(t * .45) * .22 + px * .08, largo, .09, .16)
      haz(W + 20 + px * 30, -30, Math.PI * .72 + Math.sin(t * .38 + 1.6) * .22 + px * .08, largo, .09, .16)
      haz(W * .5 + px * 50, -60, Math.PI * .5 + Math.sin(t * .3 + .8) * .35, largo * .9, .05, .09)
      // Chispas que suben
      chispas.forEach(c => {
        c.y -= c.v / 60; if (c.y < -.05) { c.y = 1.05; c.x = Math.random() }
        const brillo = .35 + .35 * Math.sin(t * 2 + c.f)
        ctx.fillStyle = `rgba(210,255,120,${brillo})`
        ctx.beginPath(); ctx.arc(c.x * W + px * 14 * c.r, c.y * H + py * 10 * c.r, c.r, 0, Math.PI * 2); ctx.fill()
      })
      ctx.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(pintar)
    const io = new IntersectionObserver(e => { visible = e[0].isIntersecting })
    io.observe(cv)
    const alCambiarTamano = () => { medir(); if (liviano) pintar(performance.now()) }   // quieto: se vuelve a pintar una vez
    window.addEventListener('resize', alCambiarTamano)
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener('resize', alCambiarTamano); window.removeEventListener('pointermove', mover); window.removeEventListener('touchmove', mover) }
  }, [])
  return <canvas ref={lienzo} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 0 }}/>
}

// ── Lo que entra al bajar ──
export function Revelar({ children, retraso = 0, style }) {
  const caja = useRef(null)
  const [visto, setVisto] = useState(() => sinMovimiento() || typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (visto || !caja.current) return undefined
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting) { setVisto(true); io.disconnect() } }, { rootMargin: '0px 0px -12% 0px' })
    io.observe(caja.current)
    return () => io.disconnect()
  }, [visto])
  return (
    <div ref={caja} style={{ ...style, opacity: visto ? 1 : 0, transform: visto ? 'none' : 'translateY(46px) skewY(2.5deg)', transformOrigin: 'left top',
      transition: `opacity .7s cubic-bezier(.2,.8,.2,1) ${retraso}s, transform .8s cubic-bezier(.2,.8,.2,1) ${retraso}s` }}>
      {children}
    </div>
  )
}
