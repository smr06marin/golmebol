import { useEffect, useRef, useState } from 'react'
import { sinMovimiento, vibrar } from '../lib/efectos'

// ── Efectos "de videojuego" del inicio ───────────────────────────────────────────────────────────
//  · FondoEstadio: luces de estadio que barren el fondo + chispas que suben, y todo se mueve un poco con el dedo o
//    el mouse (efecto de profundidad). Se pausa cuando no se ve, para no gastar batería.
//  · Balon: un balón que cae, rebota y se puede PATEAR tocándolo. Minijuego de "dominadas": cada toque en el aire
//    suma; si toca el piso, vuelve a cero. Guarda el récord en el celular.
//  · Revelar: lo que va apareciendo al bajar entra deslizándose (como los menús de un juego).
//  · vibrar(): un toquecito de vibración al tocar (en Android; iPhone no lo permite y no pasa nada).
// Todo respeta "reducir movimiento" del celular: si está activado, no se anima nada.

const LIMA = '#c8f53c'

// ── Luces de estadio y chispas ──
export function FondoEstadio() {
  const lienzo = useRef(null)
  useEffect(() => {
    const cv = lienzo.current
    if (!cv || sinMovimiento()) return undefined
    const ctx = cv.getContext('2d')
    const dpr = Math.min(1.5, window.devicePixelRatio || 1)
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
      raf = requestAnimationFrame(pintar)
      if (!visible || document.hidden) return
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
    window.addEventListener('resize', medir)
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener('resize', medir); window.removeEventListener('pointermove', mover); window.removeEventListener('touchmove', mover) }
  }, [])
  return <canvas ref={lienzo} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 0 }}/>
}

// ── El balón (SVG) ──
function DibujoBalon({ size }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <defs>
        <radialGradient id="gbLuz" cx="35%" cy="30%" r="75%"><stop offset="0" stopColor="#ffffff"/><stop offset=".6" stopColor="#e9edf2"/><stop offset="1" stopColor="#9aa3ae"/></radialGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill="url(#gbLuz)" stroke="#1b2028" strokeWidth="2"/>
      <polygon points="50,30 66,42 60,61 40,61 34,42" fill="#161b22"/>
      {[[50, 30, 50, 6], [66, 42, 88, 34], [60, 61, 74, 82], [40, 61, 26, 82], [34, 42, 12, 34]].map(([a, b, c, d], i) => <line key={i} x1={a} y1={b} x2={c} y2={d} stroke="#161b22" strokeWidth="2.5"/>)}
      <polygon points="50,2 60,8 56,16 44,16 40,8" fill="#161b22"/>
      <polygon points="94,30 97,44 90,48 84,38 88,29" fill="#161b22"/>
      <polygon points="80,88 70,96 64,90 70,80 79,80" fill="#161b22"/>
      <polygon points="20,88 30,96 36,90 30,80 21,80" fill="#161b22"/>
      <polygon points="6,30 3,44 10,48 16,38 12,29" fill="#161b22"/>
      <circle cx="50" cy="50" r="48" fill="none" stroke={LIMA} strokeOpacity=".35" strokeWidth="1.5"/>
    </svg>
  )
}

// ── Balón con física: cae, rebota y se patea. Minijuego de dominadas ──
// contenedor: ref del elemento dentro del que rebota (la portada)
export function Balon({ contenedor, size = 46, alPiso = 46 }) {
  const bola = useRef(null)
  const sombra = useRef(null)
  const [toques, setToques] = useState(0)
  const [record, setRecord] = useState(() => { try { return Number(window.localStorage.getItem('gm_dominadas_record')) || 0 } catch { return 0 } })
  const [pista, setPista] = useState(true)
  const estado = useRef(null)

  useEffect(() => {
    const caja = contenedor?.current
    if (!caja || sinMovimiento()) return undefined
    let raf = 0, visible = true, ultimo = performance.now()
    const s = { x: 0, y: -size * 2, vx: 1.4, vy: 0, giro: 0, enAire: true }
    estado.current = s
    const dims = () => ({ W: caja.clientWidth, H: caja.clientHeight })
    { const { W } = dims(); s.x = W * .78 }
    const paso = ahora => {
      raf = requestAnimationFrame(paso)
      const dt = Math.min(32, ahora - ultimo) / 16.67; ultimo = ahora
      if (!visible || document.hidden) return
      const { W, H } = dims()
      const piso = H - size - alPiso
      s.vy += .45 * dt
      s.x += s.vx * dt; s.y += s.vy * dt
      s.giro += s.vx * 2.2 * dt
      if (s.x < 6) { s.x = 6; s.vx = Math.abs(s.vx) * .8 }
      if (s.x > W - size - 6) { s.x = W - size - 6; s.vx = -Math.abs(s.vx) * .8 }
      if (s.y > piso) {
        s.y = piso
        if (s.enAire && s.vy > 3) setToques(0)   // tocó el piso: se acaban las dominadas
        s.vy = Math.abs(s.vy) > 2.2 ? -s.vy * .55 : 0
        s.vx *= .97
        s.enAire = s.vy !== 0
      }
      if (bola.current) bola.current.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) rotate(${s.giro}deg)`
      if (sombra.current) {
        const alto = Math.max(0, Math.min(1, (piso - s.y) / 260))
        sombra.current.style.transform = `translate3d(${s.x + size * .1}px, ${piso + size - 6}px, 0) scale(${1 - alto * .6})`
        sombra.current.style.opacity = String(.55 - alto * .4)
      }
    }
    raf = requestAnimationFrame(paso)
    const io = new IntersectionObserver(e => { visible = e[0].isIntersecting })
    io.observe(caja)
    return () => { cancelAnimationFrame(raf); io.disconnect() }
  }, [contenedor, size, alPiso])

  const patear = e => {
    e.preventDefault()
    const s = estado.current
    if (!s) return
    const r = bola.current.getBoundingClientRect()
    const px = e.clientX ?? (r.left + r.width / 2)
    // Se patea hacia el lado contrario de donde se tocó, y siempre hacia arriba
    const lado = (r.left + r.width / 2 - px) / (r.width / 2)
    s.vx = lado * 5 + (Math.random() - .5) * 2
    s.vy = -12 - Math.random() * 3
    s.enAire = true
    vibrar(15)
    setPista(false)
    setToques(t => {
      const n = t + 1
      if (n > record) { setRecord(n); try { window.localStorage.setItem('gm_dominadas_record', String(n)) } catch { /* nada */ } }
      return n
    })
  }

  if (sinMovimiento()) return null
  return (
    <>
      <span ref={sombra} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: size * .8, height: 8, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(0,0,0,.7), transparent)', pointerEvents: 'none', zIndex: 4 }}/>
      <button ref={bola} type="button" onPointerDown={patear} aria-label="Patear el balón"
        style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, padding: 0, border: 'none', background: 'none', cursor: 'grab', zIndex: 5, touchAction: 'none', willChange: 'transform', filter: `drop-shadow(0 6px 10px rgba(0,0,0,.5)) drop-shadow(0 0 10px ${LIMA}44)`, WebkitTapHighlightColor: 'transparent' }}>
        <DibujoBalon size={size}/>
      </button>
      {/* Marcador de dominadas */}
      {(toques > 0 || record > 0 || pista) && (
        <div aria-live="polite" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 10, whiteSpace: 'nowrap', zIndex: 6, pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 8, padding: '6px 11px', borderRadius: 10,
          background: 'rgba(11,14,18,.72)', border: `1px solid ${toques > 0 ? LIMA : 'rgba(255,255,255,.14)'}`, WebkitBackdropFilter: 'blur(6px)', backdropFilter: 'blur(6px)',
          fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif", fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', fontSize: '.78rem', color: '#fff' }}>
          {pista && toques === 0
            ? <span>⚽ Toca el balón y haz dominadas</span>
            : <>
              <span>Toques <b style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: '1.3rem', letterSpacing: 0, color: LIMA, fontWeight: 400 }}>{toques}</b></span>
              <span style={{ color: 'rgba(255,255,255,.55)' }}>Récord <b style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: '1.1rem', letterSpacing: 0, color: '#fff', fontWeight: 400 }}>{record}</b></span>
            </>}
        </div>
      )}
    </>
  )
}

// ── La "cancha" al pie de la portada, donde rebota el balón ──
export function Cancha({ alto = 104 }) {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: alto, pointerEvents: 'none', zIndex: 0,
      background: 'repeating-linear-gradient(90deg, rgba(200,245,60,.05) 0 60px, rgba(200,245,60,.02) 60px 120px), linear-gradient(180deg, transparent, rgba(40,70,20,.35))' }}>
      <span style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 2, background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.35) 20%, rgba(255,255,255,.35) 80%, transparent)' }}/>
      <span style={{ position: 'absolute', left: '50%', top: -34, width: 68, height: 68, transform: 'translateX(-50%)', borderRadius: '50%', border: '2px solid rgba(255,255,255,.16)', clipPath: 'inset(50% 0 0 0)' }}/>
    </div>
  )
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
