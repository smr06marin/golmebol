import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin, Download, ChevronRight, CalendarDays, Share2 } from 'lucide-react'
import { FaWhatsapp } from 'react-icons/fa'
import { supabase } from '../lib/supabase'
import { getHours, slotEstado, todayStr, fechaLocalStr, proximosDias, fmtMoney } from '../lib/escenarioHelpers'
import { fmtHora12 } from '../lib/horaHelpers'
import { leerCacheRapido, guardarCacheRapido } from '../lib/cacheRapido'
import MundoUbicacion from '../components/MundoUbicacion'

// ── WEB DEL ESCENARIO (golmebol.com/elgol) ──────────────────────────────────
// Página pública, pensada para el celular: liviana (sin librerías pesadas), con un balón que
// rueda con el scroll y se patea con un toque, disponibilidad de canchas en vivo para reservar
// y un botón que arma el flyer de "horarios disponibles" (1080×1920) para publicar en redes.
// Los datos salen del escenario en Golmebol (nombre, horario, canchas, precios, WhatsApp) y la
// ocupación de la función escenario_ocupacion (la misma de la página de reservas).

const C = {
  bg: '#07130c', bg2: '#0c1d13', card: '#10241a', borde: '#1d3a2a', verde: '#2bd46c', verde2: '#a7ff3a',
  texto: '#f4fff7', texto2: '#b7cfc0', muted: '#7b9585', rojo: '#ff5a5a', ambar: '#ffc048',
}
const FD = "'Big Shoulders Display', 'Bebas Neue', Impact, sans-serif"
const FB = "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"

// Hora "17:00" ya pasada hoy (o de un día anterior): no se ofrece
function horaPasada(fecha, hora) {
  const hoy = fechaLocalStr()
  if (fecha < hoy) return true
  if (fecha > hoy) return false
  const h = parseInt(hora, 10)
  return new Date().getHours() >= h
}

function libresDelDia(escenario, canchas, reservas, fecha) {
  const horas = getHours(escenario)
  return canchas.map(c => ({
    cancha: c,
    horas: horas.filter(h => !horaPasada(fecha, h) && slotEstado(reservas, c.slug, fecha, h) === 'libre'),
  }))
}

// ── Balón real (3 capas livianas: diseño que gira + sombra y brillo fijos = se ve en 3D) ──
// Las imágenes (~33 KB en total) están en public/escenarios/balon/. Al girar solo la capa del
// diseño y dejar la luz quieta, el balón "rueda" de verdad sin usar 3D pesado.
const BALON = '/escenarios/balon/'
const TAM_BASE = 160 // el balón se dibuja a 160 px y se escala con transform (no mueve el layout)
const TAM_DOCK = 58  // tamaño cuando queda flotando abajo

function BalonReal({ capaRef }) {
  return (
    <div style={{ position: 'relative', width: TAM_BASE, height: TAM_BASE, borderRadius: '50%' }}>
      <div ref={capaRef} style={{ position: 'absolute', inset: 0, willChange: 'transform' }}>
        <img src={BALON + 'albedo.webp'} alt="" draggable="false" style={{ width: '100%', height: '100%', display: 'block', animation: 'gmGiraLento 16s linear infinite' }}/>
      </div>
      <img src={BALON + 'sombra.webp'} alt="" draggable="false" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', mixBlendMode: 'multiply', pointerEvents: 'none' }}/>
      <img src={BALON + 'brillo.webp'} alt="" draggable="false" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}/>
    </div>
  )
}

// Vuela desde la "O" del título hasta una esquina mientras se baja por la página (como en las webs
// de eventos deportivos). Abajo queda libre: rueda con el scroll, rebota y se patea con un toque.
// Solo anima cuando hace falta (requestAnimationFrame se apaga quieto): no gasta batería.
function BalonVolador({ slotRef, guia, onIr }) {
  const el = useRef(null)
  const burbuja = useRef(null)
  const guiaRef = useRef(guia)
  useEffect(() => { guiaRef.current = guia })
  const capa = useRef(null)
  const st = useRef({ x: null, y: 0, vx: 0, vy: 0, rot: 0, ultimoScroll: 0, raf: 0, listo: false })

  useEffect(() => {
    const s = st.current
    const ease = t => 1 - Math.pow(1 - t, 3)
    const lerp = (a, b, t) => a + (b - a) * t
    const pintar = () => {
      const w = window.innerWidth, h = window.innerHeight
      const dockX = w - TAM_DOCK - 16, dockY = h - TAM_DOCK - 96
      if (s.x == null) s.x = dockX
      const slot = slotRef.current?.getBoundingClientRect()
      const p = Math.min(1, Math.max(0, window.scrollY / (h * 0.55)))
      let x, y, tam
      if (slot && slot.width > 0 && p < 1) {
        const e = ease(p)
        tam = lerp(slot.width, TAM_DOCK, e)
        x = lerp(slot.left, dockX, e)
        y = lerp(slot.top, dockY, e) + s.y
        s.x = dockX; s.vx = 0
      } else {
        tam = TAM_DOCK; x = s.x; y = dockY + s.y
      }
      if (el.current) {
        el.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${tam / TAM_BASE})`
        el.current.style.opacity = '1'
      }
      if (capa.current) capa.current.style.transform = `rotate(${s.rot + window.scrollY * 0.45}deg)`
      const libre = !(slot && slot.width > 0 && p < 1)
      const b = burbuja.current
      if (b) {
        const mostrar = libre && !!guiaRef.current
        const bw = b.offsetWidth, bh = b.offsetHeight
        const izq = x > w / 2 // el balón está a la derecha → la burbuja va a su izquierda
        const bx = izq ? Math.max(8, x - bw - 12) : Math.min(w - bw - 8, x + TAM_DOCK + 12)
        const by = Math.max(8, y + TAM_DOCK / 2 - bh / 2)
        b.style.transform = `translate3d(${bx}px, ${by}px, 0) scale(${mostrar ? 1 : .85})`
        b.style.opacity = mostrar ? '1' : '0'
        b.style.pointerEvents = mostrar ? 'auto' : 'none'
        b.dataset.lado = izq ? 'izq' : 'der'
      }
      return { w, dockX, libre }
    }
    const paso = () => {
      const { w, dockX } = pintar()
      // física: gravedad vertical (y = 0 es el piso) y rodar horizontal solo cuando está libre abajo
      s.vy += 0.9; s.y += s.vy
      if (s.y > 0) { s.y = 0; s.vy = Math.abs(s.vy) > 2 ? -s.vy * 0.55 : 0 }
      s.x += s.vx
      const min = 10, max = w - TAM_DOCK - 10
      if (s.x < min) { s.x = min; s.vx = -s.vx * 0.7 }
      if (s.x > max) { s.x = max; s.vx = -s.vx * 0.7 }
      s.vx *= 0.965
      s.rot += s.vx * 3.4
      if (Math.abs(s.vx) < 0.15 && Math.abs(s.x - dockX) > 1 && s.y === 0) s.x += (dockX - s.x) * 0.02 // vuelve despacio a su esquina
      const moviendo = Math.abs(s.vx) > 0.15 || Math.abs(s.vy) > 0.15 || s.y < 0
      s.raf = moviendo ? requestAnimationFrame(paso) : 0
      if (!moviendo) pintar()
    }
    s.arrancar = () => { if (!s.raf) s.raf = requestAnimationFrame(paso) }
    s.pintarYa = () => { if (!s.raf) pintar() }
    let rafPintar = 0
    const alScroll = () => {
      const d = window.scrollY - s.ultimoScroll
      s.ultimoScroll = window.scrollY
      const { libre } = pintar()
      if (libre) { s.vx += Math.max(-6, Math.min(6, d * 0.1)); s.arrancar() }
    }
    const alResize = () => { if (!rafPintar) rafPintar = requestAnimationFrame(() => { rafPintar = 0; pintar() }) }
    s.ultimoScroll = window.scrollY
    // esperar a que el título tenga su tamaño final (fuentes cargadas)
    const t1 = setTimeout(pintar, 60), t2 = setTimeout(pintar, 600)
    document.fonts?.ready?.then(() => pintar())
    window.addEventListener('scroll', alScroll, { passive: true })
    window.addEventListener('resize', alResize)
    return () => {
      clearTimeout(t1); clearTimeout(t2)
      window.removeEventListener('scroll', alScroll)
      window.removeEventListener('resize', alResize)
      if (s.raf) cancelAnimationFrame(s.raf)
      if (rafPintar) cancelAnimationFrame(rafPintar)
      s.raf = 0
    }
  }, [slotRef])

  const claveGuia = guia?.clave || ''
  useEffect(() => {
    const s = st.current
    if (!claveGuia || !s.arrancar) return
    if (window.scrollY > window.innerHeight * 0.55) { s.vy = -11; s.arrancar() } // saltico para llamar la atención
  }, [claveGuia])
  useEffect(() => { st.current.pintarYa?.() })

  function patear() {
    const s = st.current
    s.vy = -16 - Math.random() * 6
    if (window.scrollY > window.innerHeight * 0.55) s.vx += (Math.random() > .5 ? -1 : 1) * (7 + Math.random() * 5)
    s.rot += 40
    s.arrancar?.()
    try { navigator.vibrate?.(15) } catch { /* sin vibración */ }
  }

  return (
    <>
    <div ref={burbuja} role="status" aria-live="polite" onClick={() => { if (guia?.ir) onIr?.(guia.ir) }}
      style={{ position: 'fixed', left: 0, top: 0, zIndex: 41, width: 'max-content', maxWidth: 'min(236px, calc(100vw - 100px))', background: '#fff', color: '#06120b', borderRadius: 18, padding: '10px 13px 11px', boxShadow: '0 14px 34px rgba(0,0,0,.45)', opacity: 0, transformOrigin: 'right center', transition: 'opacity .3s ease, transform .3s ease', cursor: guia?.ir ? 'pointer' : 'default', willChange: 'transform' }}>
      {guia && (
        <div key={guia.clave} style={{ animation: 'gmGuiaEntra .35s ease both' }}>
          {guia.etiqueta && <div style={{ fontFamily: FB, fontWeight: 900, fontSize: '.72rem', letterSpacing: '.14em', color: '#0f9a4a' }}>{guia.etiqueta}</div>}
          <div style={{ fontFamily: FB, fontWeight: 700, fontSize: '1.08rem', lineHeight: 1.15, marginTop: guia.etiqueta ? 2 : 0 }}>{guia.texto}</div>
          {guia.boton && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 7, background: '#06120b', color: '#a7ff3a', borderRadius: 999, padding: '5px 11px', fontFamily: FB, fontWeight: 800, fontSize: '.9rem' }}>{guia.boton} <ChevronRight size={15}/></div>}
        </div>
      )}
    </div>
    <button type="button" ref={el} onClick={patear} aria-label="Patear el balón"
      style={{ position: 'fixed', left: 0, top: 0, width: TAM_BASE, height: TAM_BASE, padding: 0, border: 'none', background: 'none', zIndex: 40, cursor: 'pointer', opacity: 0, transformOrigin: '0 0', willChange: 'transform', filter: 'drop-shadow(0 14px 18px rgba(0,0,0,.55))', touchAction: 'manipulation', borderRadius: '50%' }}>
      <BalonReal capaRef={capa}/>
    </button>
    </>
  )
}

// ── Flyer 1080×1920 de "Disponibilidad" (se dibuja en canvas: no pesa nada) ──
// Estilo estadio de noche: logo arriba, "Disponibilidad" en letra caligráfica, una tarjeta por cancha
// con las horas libres, y el teléfono para reservar bien grande. Limpio, sin saturar.
const FS = "'Kaushan Script', 'Brush Script MT', cursive"
const WA_PATH = 'M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z' // ícono de WhatsApp (Font Awesome, caja 448×512)

function cargarImagen(src) {
  return new Promise(res => {
    if (!src) return res(null)
    const im = new Image()
    im.onload = () => res(im); im.onerror = () => res(null)
    im.src = src
  })
}

function redondo(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
}

function nombreModalidad(c) {
  const n = String(c?.nombre || '').match(/\d+/)
  return n ? `Fútbol ${n[0]}` : (c?.nombre || 'Cancha')
}

function horaBonita(h) {
  return fmtHora12(h).replace('AM', 'a.m.').replace('PM', 'p.m.')
}

function telefonoBonito(wa) {
  const d = String(wa || '').replace(/\D/g, '').replace(/^57(?=\d{10}$)/, '')
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : d
}

async function crearFlyer({ escenario, libres, fecha, link, logoUrl }) {
  try { await Promise.all([document.fonts.load(`900 80px ${FD}`), document.fonts.load(`800 40px ${FB}`), document.fonts.load(`140px ${FS}`)]) } catch { /* fuentes del sistema */ }
  const logo = await cargarImagen(logoUrl)
  const W = 1080, H = 1920, M = 60
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')

  // Fondo: noche arriba, gramilla abajo con franjas de corte
  const cielo = g.createLinearGradient(0, 0, 0, H)
  cielo.addColorStop(0, '#050b1a'); cielo.addColorStop(.38, '#07210f'); cielo.addColorStop(1, '#0d4a1f')
  g.fillStyle = cielo; g.fillRect(0, 0, W, H)
  for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.05)'; g.fillRect(0, 700 + i * 110, W, 110) }
  // Reflectores
  ;[[90, 70], [W - 90, 70]].forEach(([x, y]) => {
    const r = g.createRadialGradient(x, y, 4, x, y, 520); r.addColorStop(0, 'rgba(235,245,255,.75)'); r.addColorStop(.12, 'rgba(150,200,255,.25)'); r.addColorStop(1, 'rgba(150,200,255,0)')
    g.fillStyle = r; g.fillRect(0, 0, W, H)
  })
  const halo = g.createRadialGradient(W / 2, 980, 40, W / 2, 980, 760); halo.addColorStop(0, 'rgba(43,212,108,.22)'); halo.addColorStop(1, 'rgba(43,212,108,0)')
  g.fillStyle = halo; g.fillRect(0, 0, W, H)
  // Línea de medio campo, muy suave
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 5
  g.beginPath(); g.arc(W / 2, 1180, 250, 0, Math.PI * 2); g.stroke()

  // Logo
  let y = 70
  if (logo) {
    const lw = 430, lh = lw * logo.height / logo.width
    g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 30; g.shadowOffsetY = 10
    g.drawImage(logo, (W - lw) / 2, y, lw, lh); g.restore()
    y += lh + 30
  } else {
    g.fillStyle = '#fff'; g.font = `900 150px ${FD}`; g.textAlign = 'center'; g.fillText('EL GOL', W / 2, y + 140); y += 180
  }

  // Título caligráfico
  g.textAlign = 'center'
  g.save(); g.shadowColor = 'rgba(167,255,58,.45)'; g.shadowBlur = 24
  g.fillStyle = '#ffffff'; g.font = `150px ${FS}`
  g.fillText('Disponibilidad', W / 2, y + 130); g.restore()
  y += 170
  // Franja "PARA HOY" / día
  const hoy = todayStr()
  const man = fechaLocalStr(new Date(new Date(hoy + 'T12:00:00').getTime() + 864e5))
  const d = new Date(fecha + 'T12:00:00')
  const diaTxt = fecha === hoy ? 'PARA HOY' : fecha === man ? 'PARA MAÑANA' : d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short' }).replace('.', '').toUpperCase()
  g.font = `900 64px ${FD}`
  const tw = g.measureText(diaTxt).width + 90
  g.save(); g.translate(W / 2, y + 20); g.rotate(-0.025)
  g.fillStyle = C.verde2; redondo(g, -tw / 2, -46, tw, 92, 14); g.fill()
  g.fillStyle = '#06120b'; g.fillText(diaTxt, 0, 24); g.restore()
  y += 120

  // Tarjetas por cancha
  const cols = Math.min(2, Math.max(1, libres.length))
  const gap = 34, cw = (W - M * 2 - gap * (cols - 1)) / cols
  const telY = H - 330
  const maxFilas = Math.max(1, ...libres.map(x => x.horas.length))
  const altoDisp = telY - 60 - y
  const filaH = Math.min(96, Math.floor((altoDisp - 150) / maxFilas))
  const cardH = 150 + maxFilas * filaH
  libres.slice(0, 4).forEach(({ cancha, horas }, idx) => {
    const cx = M + (idx % cols) * (cw + gap), cy = y + Math.floor(idx / cols) * (cardH + 30)
    if (cy + cardH > telY - 20) return
    g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 34
    g.fillStyle = 'rgba(4,14,9,.86)'; redondo(g, cx, cy, cw, cardH, 30); g.fill(); g.restore()
    g.strokeStyle = 'rgba(167,255,58,.75)'; g.lineWidth = 3; redondo(g, cx, cy, cw, cardH, 30); g.stroke()
    // encabezado
    g.textAlign = 'left'
    g.fillStyle = '#fff'; g.font = `82px ${FS}`
    g.fillText(nombreModalidad(cancha), cx + 32, cy + 96)
    g.fillStyle = C.verde2; g.fillRect(cx + 34, cy + 118, 90, 5)
    if (!horas.length) {
      g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `800 40px ${FB}`; g.fillText('Sin horarios libres', cx + 34, cy + 200)
      return
    }
    horas.forEach((h, i) => {
      const ry = cy + 140 + i * filaH, rh = filaH - 14
      g.fillStyle = 'rgba(255,255,255,.06)'; redondo(g, cx + 22, ry, cw - 44, rh, rh / 2); g.fill()
      // reloj
      const rr = rh * .34, rx = cx + 22 + rh / 2, rcy = ry + rh / 2
      g.strokeStyle = C.verde2; g.lineWidth = 4; g.beginPath(); g.arc(rx, rcy, rr, 0, Math.PI * 2); g.stroke()
      g.beginPath(); g.moveTo(rx, rcy); g.lineTo(rx, rcy - rr * .62); g.moveTo(rx, rcy); g.lineTo(rx + rr * .5, rcy); g.stroke()
      // hora
      g.fillStyle = '#fff'; g.font = `800 ${Math.round(rh * .52)}px ${FB}`
      g.fillText(horaBonita(h), rx + rr + 22, rcy + rh * .18)
      // LIBRE
      g.font = `900 ${Math.round(rh * .42)}px ${FD}`
      const lw = g.measureText('LIBRE').width + 34, lx = cx + cw - 30 - lw
      g.fillStyle = C.verde2; redondo(g, lx, ry + rh * .18, lw, rh * .64, rh * .32); g.fill()
      g.fillStyle = '#06120b'; g.textAlign = 'center'; g.fillText('LIBRE', lx + lw / 2, ry + rh * .65); g.textAlign = 'left'
    })
  })

  // Teléfono para reservar
  const tel = telefonoBonito(escenario?.whatsapp)
  g.textAlign = 'center'
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `800 34px ${FB}`
  g.fillText('RESERVA AL WHATSAPP', W / 2, telY + 6)
  if (tel) {
    const ph = 124, pw = W - M * 2, px = M, py = telY + 30
    g.save(); g.shadowColor = 'rgba(37,211,102,.45)'; g.shadowBlur = 30
    g.fillStyle = '#ffffff'; redondo(g, px, py, pw, ph, ph / 2); g.fill(); g.restore()
    // ícono WhatsApp (círculo verde con auricular)
    const ix = px + ph / 2 + 4, iy = py + ph / 2
    g.fillStyle = '#25d366'; g.beginPath(); g.arc(ix, iy, 44, 0, Math.PI * 2); g.fill()
    try {
      const esc = 56 / 448
      g.save(); g.translate(ix - 28, iy - 32); g.scale(esc, esc)
      g.fillStyle = '#fff'; g.fill(new Path2D(WA_PATH)); g.restore()
    } catch { /* navegador sin Path2D: queda el círculo verde */ }
    g.fillStyle = '#06120b'; g.font = `900 84px ${FD}`
    g.fillText(tel, W / 2 + 40, py + ph / 2 + 30)
  }
  // Pie
  g.fillStyle = '#ffffff'; g.font = `800 36px ${FB}`
  g.fillText(`También reservas en ${link}`, W / 2, H - 112)
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = `700 30px ${FB}`
  g.fillText(`${escenario?.city ? escenario.city.charAt(0) + escenario.city.slice(1).toLowerCase() : 'Armenia'}, Quindío`, W / 2, H - 64)
  return await new Promise(res => cv.toBlob(res, 'image/png'))
}

// ── Fotos reales de cada escenario (public/escenarios/<slug>/) ──────────────
// mapa: foto aérea con el contorno de cada cancha (en píxeles de la foto) para el selector interactivo.
// Las canchas se reconocen por el número de su nombre en Golmebol ("Cancha 5" → '5').
const WEB_FOTOS = {
  elgol: {
    hero: ['/escenarios/elgol/hero-1.webp', '/escenarios/elgol/hero-2.webp', '/escenarios/elgol/hero-3.webp'],
    mapa: {
      src: '/escenarios/elgol/mapa.webp', w: 1276, h: 1145,
      zonas: { 5: [[185, 412], [600, 410], [612, 905], [92, 908]], 7: [[676, 258], [1093, 258], [1212, 946], [655, 946]] }, // 7 = la grande (rayada), 5 = la pequeña
    },
    cancha: { 5: '/escenarios/elgol/cancha-7.webp', 7: '/escenarios/elgol/cancha-5.webp' }, // (los archivos quedaron con el nombre cruzado)
    ubicacion: { lat: 4.5356875, lng: -75.7065625, link: 'https://maps.app.goo.gl/DZLEw7Z5DoLDdrCK9' },
    galeria: ['/escenarios/elgol/hero-1.webp', '/escenarios/elgol/mapa.webp', '/escenarios/elgol/hero-3.webp', '/escenarios/elgol/cancha-5.webp', '/escenarios/elgol/hero-2.webp', '/escenarios/elgol/galeria-6.webp'],
  },
}
const numCancha = c => (String(c?.nombre || '').match(/\d+/) || [''])[0]

// Portada: las fotos pasan solas con zoom lento (efecto cine) y se mueven un poco con el scroll
function HeroFotos({ fotos, fallback }) {
  const lista = fotos?.length ? fotos : fallback ? [fallback] : []
  const [i, setI] = useState(0)
  const capa = useRef(null)
  useEffect(() => {
    if (lista.length < 2) return
    const t = setInterval(() => setI(x => (x + 1) % lista.length), 5200)
    return () => clearInterval(t)
  }, [lista.length])
  useEffect(() => {
    let raf = 0
    const mover = () => { raf = 0; if (capa.current) capa.current.style.transform = `translate3d(0, ${Math.min(window.scrollY, 900) * 0.28}px, 0)` }
    const alScroll = () => { if (!raf) raf = requestAnimationFrame(mover) }
    window.addEventListener('scroll', alScroll, { passive: true })
    return () => { window.removeEventListener('scroll', alScroll); if (raf) cancelAnimationFrame(raf) }
  }, [])
  if (!lista.length) return null
  return (
    <div ref={capa} style={{ position: 'absolute', inset: '-4% 0 0', willChange: 'transform' }}>
      {lista.map((src, k) => (
        <img key={src} src={src} alt="" loading={k === 0 ? 'eager' : 'lazy'} decoding="async"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: k === i ? .78 : 0, transition: 'opacity 1.4s ease',
            animation: k === i ? 'gmWebZoom 6.5s ease-out both' : 'none' }}/>
      ))}
    </div>
  )
}

// Selector interactivo sobre la foto aérea: la cancha escogida se ilumina y la otra se oscurece
function MapaCanchas({ mapa, canchas, cancha, onElegir, libresPorCancha }) {
  const zonas = canchas.map(c => ({ c, pts: mapa.zonas[numCancha(c)] })).filter(z => z.pts)
  if (!zonas.length) return null
  const rect = `M0 0H${mapa.w}V${mapa.h}H0Z`
  const poli = pts => 'M' + pts.map(p => p.join(' ')).join('L') + 'Z'
  const centro = pts => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
  return (
    <div style={{ position: 'relative', marginTop: 16, borderRadius: 22, overflow: 'hidden', border: `1px solid ${C.borde}`, boxShadow: '0 18px 40px rgba(0,0,0,.45)' }}>
      <svg viewBox={`0 0 ${mapa.w} ${mapa.h}`} style={{ display: 'block', width: '100%', height: 'auto', background: '#020604' }}>
        <image href={mapa.src} x="0" y="0" width={mapa.w} height={mapa.h} preserveAspectRatio="xMidYMid slice"/>
        {/* oscurece todo menos la cancha escogida */}
        {zonas.map(({ c, pts }) => (
          <path key={'o' + c.slug} d={rect + poli(pts)} fillRule="evenodd" fill="rgba(2,8,5,.62)"
            style={{ opacity: c.slug === cancha ? 1 : 0, transition: 'opacity .45s ease', pointerEvents: 'none' }}/>
        ))}
        {zonas.map(({ c, pts }) => {
          const act = c.slug === cancha
          const [x, y] = centro(pts)
          const libres = libresPorCancha[c.slug] ?? 0
          return (
            <g key={c.slug} onClick={() => onElegir(c.slug)} style={{ cursor: 'pointer' }}>
              <path d={poli(pts)} fill={act ? 'rgba(167,255,58,.10)' : 'rgba(0,0,0,0)'} stroke={act ? C.verde2 : 'rgba(255,255,255,.35)'} strokeWidth={act ? 9 : 4}
                strokeDasharray={act ? '0' : '18 14'} style={{ transition: 'all .35s ease', filter: act ? 'drop-shadow(0 0 14px rgba(167,255,58,.9))' : 'none' }}/>
              <g transform={`translate(${x} ${y})`} style={{ transition: 'opacity .3s', opacity: act ? 1 : .85 }}>
                <rect x="-185" y="-82" width="370" height="164" rx="32" fill={act ? C.verde2 : 'rgba(4,14,9,.82)'} stroke={act ? 'none' : 'rgba(255,255,255,.4)'} strokeWidth="3"/>
                <text x="0" y="-6" textAnchor="middle" fontFamily={FD} fontWeight="900" fontSize="78" fill={act ? '#04100a' : '#fff'}>{`FÚTBOL ${numCancha(c)}`}</text>
                <text x="0" y="52" textAnchor="middle" fontFamily={FB} fontWeight="800" fontSize="48" fill={act ? '#04100a' : C.verde2}>{libres ? `${libres} ${libres === 1 ? 'libre' : 'libres'}` : 'Sin libres'}</text>
              </g>
            </g>
          )
        })}
      </svg>
      <div style={{ position: 'absolute', left: 12, top: 12, background: 'rgba(4,14,9,.8)', border: `1px solid ${C.borde}`, color: C.texto2, borderRadius: 999, padding: '5px 10px', fontSize: '.74rem', fontWeight: 800, backdropFilter: 'blur(6px)' }}>
        Toca una cancha
      </div>
    </div>
  )
}

// Galería: se desliza con el dedo; al tocar una foto se ve en grande
function Galeria({ fotos }) {
  const [abierta, setAbierta] = useState(null)
  if (!fotos?.length) return null
  return (
    <>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', margin: '14px -18px 0', padding: '0 18px 6px', scrollbarWidth: 'none' }}>
        {fotos.map((src, k) => (
          <button key={src + k} type="button" onClick={() => setAbierta(src)}
            style={{ flexShrink: 0, width: '78%', maxWidth: 360, aspectRatio: '4 / 3', borderRadius: 18, overflow: 'hidden', border: `1px solid ${C.borde}`, padding: 0, background: C.card, scrollSnapAlign: 'center', cursor: 'zoom-in' }}>
            <img src={src} alt="Complejo Deportivo El Gol" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}/>
          </button>
        ))}
      </div>
      {abierta && (
        <div onClick={() => setAbierta(null)} role="dialog" aria-label="Foto"
          style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14, animation: 'gmWebSube .25s ease both' }}>
          <img src={abierta} alt="" style={{ maxWidth: '100%', maxHeight: '88vh', borderRadius: 14 }}/>
          <div style={{ position: 'absolute', top: 16, right: 18, color: '#fff', fontWeight: 900, fontSize: '1.6rem' }}>✕</div>
        </div>
      )}
    </>
  )
}

// Escoger el día: tira de un mes (con el mes encima) + "Otra fecha" con el calendario del celular
function SelectorDia({ dias, fecha, onFecha }) {
  const tira = useRef(null)
  const enTira = dias.some(d => d.iso === fecha)
  const elegido = new Date(fecha + 'T12:00:00')
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1)
  const mesTxt = cap(elegido.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }))
  const largo = cap(elegido.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }))
  useEffect(() => {
    // el día escogido siempre queda a la vista
    const b = tira.current?.querySelector(`[data-dia="${fecha}"]`)
    if (b && tira.current) tira.current.scrollTo({ left: b.offsetLeft - 24, behavior: 'smooth' })
  }, [fecha])
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ fontFamily: FB, fontWeight: 800, fontSize: '.95rem', color: C.texto2 }}>
          <span style={{ color: C.verde2 }}>1.</span> Escoge el día · {mesTxt}
        </div>
      </div>
      <div ref={tira} style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '10px -18px 0', padding: '0 18px 4px', scrollbarWidth: 'none' }}>
        {dias.map((d, k) => {
          const act = d.iso === fecha
          const nuevoMes = k > 0 && d.num === 1
          return (
            <button key={d.iso} data-dia={d.iso} type="button" onClick={() => onFecha(d.iso)}
              style={{ flexShrink: 0, width: 62, padding: '8px 0', borderRadius: 14, border: `1.5px solid ${act ? C.verde : C.borde}`, background: act ? C.verde : C.card, color: act ? '#04100a' : C.texto, cursor: 'pointer', fontFamily: FB, marginLeft: nuevoMes ? 10 : 0, position: 'relative' }}>
              {nuevoMes && <span style={{ position: 'absolute', left: -9, top: 6, bottom: 6, width: 2, background: C.verde2, borderRadius: 2 }}/>}
              <div style={{ fontSize: '.68rem', fontWeight: 800, textTransform: 'uppercase' }}>{d.etiqueta}</div>
              <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.55rem', lineHeight: 1 }}>{d.num}</div>
              <div style={{ fontSize: '.62rem', fontWeight: 700, opacity: .75 }}>{d.mes}</div>
            </button>
          )
        })}
        {/* Otra fecha: abre el calendario del celular (Android e iPhone) */}
        <label style={{ flexShrink: 0, position: 'relative', width: 78, borderRadius: 14, border: `1.5px dashed ${!enTira ? C.verde2 : C.borde}`, background: !enTira ? 'rgba(167,255,58,.12)' : 'transparent', color: C.verde2, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, fontFamily: FB, fontWeight: 800, fontSize: '.72rem', cursor: 'pointer', overflow: 'hidden' }}>
          <CalendarDays size={20}/>
          OTRA FECHA
          <input type="date" min={todayStr()} value={fecha} aria-label="Escoger otra fecha"
            onChange={e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) onFecha(e.target.value) }}
            style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}/>
        </label>
      </div>
      <div style={{ marginTop: 8, fontSize: '.9rem', fontWeight: 700, color: C.texto }}>
        <CalendarDays size={15} color={C.verde} style={{ verticalAlign: '-2px', marginRight: 6 }}/>{largo}
      </div>
    </div>
  )
}

// Letra caligráfica del flyer: se carga solo en esta página
function useFuenteCaligrafica() {
  useEffect(() => {
    if (document.getElementById('gm-fuente-kaushan')) return
    const l = document.createElement('link')
    l.id = 'gm-fuente-kaushan'; l.rel = 'stylesheet'
    l.href = 'https://fonts.googleapis.com/css2?family=Kaushan+Script&family=Barlow+Condensed:ital,wght@1,700;1,800;1,900&display=swap'
    document.head.appendChild(l)
  }, [])
}

export default function EscenarioWebPage({ escenarioId, slugWeb = 'elgol', logoUrl = null }) {
  useFuenteCaligrafica()
  const fotos = WEB_FOTOS[slugWeb] || null
  const clave = 'web_escenario_' + escenarioId
  const cache = leerCacheRapido(clave, 30 * 60 * 1000)
  const [escenario, setEscenario] = useState(cache?.escenario || null)
  const [canchas, setCanchas] = useState(cache?.canchas || [])
  const [reservas, setReservas] = useState(cache?.reservas || [])
  const [cargando, setCargando] = useState(!cache)
  const dias = useMemo(() => proximosDias(30), []) // un mes hacia adelante (y "Otra fecha" para más)
  const diasFlyer = useMemo(() => dias.slice(0, 7), [dias])
  const [fecha, setFecha] = useState(todayStr())
  // la barra fija de abajo solo aparece después de la portada (la portada ya tiene su botón)
  const [barraVisible, setBarraVisible] = useState(false)
  useEffect(() => {
    const ver = () => setBarraVisible(window.scrollY > window.innerHeight * 0.6)
    ver(); window.addEventListener('scroll', ver, { passive: true })
    return () => window.removeEventListener('scroll', ver)
  }, [])
  const [canchaSel, setCanchaSel] = useState(null)
  const [fechaFlyer, setFechaFlyer] = useState(todayStr())
  const [haciendoFlyer, setHaciendoFlyer] = useState(false)
  const [avisoFlyer, setAvisoFlyer] = useState('')
  const dispoRef = useRef(null)
  const slotBalon = useRef(null)

  useEffect(() => {
    let vivo = true
    Promise.all([
      supabase.from('escenarios').select('*').eq('id', escenarioId).maybeSingle(),
      supabase.from('escenario_canchas').select('*').eq('escenario_id', escenarioId).eq('activa', true).order('orden'),
      supabase.rpc('escenario_ocupacion', { p_escenario_id: escenarioId }),
    ]).then(([{ data: e }, { data: cs }, { data: rs }]) => {
      if (!vivo) return
      if (e) setEscenario(e)
      setCanchas(cs || []); setReservas(rs || []); setCargando(false)
      if (e) guardarCacheRapido(clave, { escenario: e, canchas: cs || [], reservas: rs || [] })
    }).catch(() => { if (vivo) setCargando(false) })
    return () => { vivo = false }
  }, [escenarioId, clave])

  useEffect(() => {
    const t = escenario?.name ? `${escenario.name} · Reservas` : 'Reservas'
    document.title = t
  }, [escenario?.name])

  const cancha = canchaSel || canchas[0]?.slug || null
  const horas = getHours(escenario)
  const nombre = escenario?.name || 'Complejo Deportivo El Gol'
  const abre = fmtHora12(horas[0]), cierra = fmtHora12(String((parseInt(horas[horas.length - 1], 10) + 1) % 24).padStart(2, '0') + ':00')
  const wa = escenario?.whatsapp ? `https://wa.me/${escenario.whatsapp}?text=${encodeURIComponent('Hola, quiero reservar una cancha en ' + nombre)}` : null
  const mapa = fotos?.ubicacion?.link || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nombre + ' ' + (escenario?.city || 'Armenia') + ' Quindío')}`
  const link = `golmebol.com/${slugWeb}`
  const libresPorCancha = useMemo(() => Object.fromEntries(libresDelDia(escenario, canchas, reservas, fecha).map(x => [x.cancha.slug, x.horas.length])), [escenario, canchas, reservas, fecha])
  const canchaActual = canchas.find(c => c.slug === cancha) || null

  // ── El balón guía: según la parte de la página que se esté viendo, explica el paso a seguir ──
  const pasoDia = useRef(null), pasoCancha = useRef(null), pasoHora = useRef(null), zonaFlyer = useRef(null), zonaMundo = useRef(null)
  const [zona, setZona] = useState(null)
  const [diaTocado, setDiaTocado] = useState(false)
  const [canchaTocada, setCanchaTocada] = useState(false)
  useEffect(() => {
    let raf = 0
    const ver = () => {
      raf = 0
      const h = window.innerHeight
      const lista = [['dia', pasoDia], ['cancha', pasoCancha], ['hora', pasoHora], ['flyer', zonaFlyer], ['mundo', zonaMundo]]
      let act = null
      for (const [k, ref] of lista) {
        const r = ref.current?.getBoundingClientRect()
        if (r && r.height > 0 && r.top < h * .62 && r.bottom > h * .22) act = k
      }
      setZona(act)
    }
    const pedir = () => { if (!raf) raf = requestAnimationFrame(ver) }
    pedir()
    window.addEventListener('scroll', pedir, { passive: true })
    window.addEventListener('resize', pedir)
    return () => { window.removeEventListener('scroll', pedir); window.removeEventListener('resize', pedir); if (raf) cancelAnimationFrame(raf) }
  }, [])
  const variasCanchas = canchas.length > 1
  const totalPasos = variasCanchas ? 3 : 2
  const libresSel = libresPorCancha[cancha] || 0
  let guia = null
  if (zona === 'dia') guia = diaTocado
    ? { clave: 'dia2', paso: 1, texto: variasCanchas ? '¡Listo el día! Ahora escoge la cancha.' : '¡Listo el día! Ahora toca una hora libre.', boton: 'Seguir', ir: variasCanchas ? 'cancha' : 'hora' }
    : { clave: 'dia', paso: 1, texto: 'Primero escoge el DÍA que quieres jugar.' }
  else if (zona === 'cancha' && variasCanchas) guia = canchaTocada
    ? { clave: 'cancha2', paso: 2, texto: '¡Buena! Ahora toca una hora que diga LIBRE.', boton: 'Ver horas', ir: 'hora' }
    : { clave: 'cancha', paso: 2, texto: 'Toca la CANCHA: Fútbol 5 o Fútbol 7.' }
  else if (zona === 'hora' || (zona === 'cancha' && !variasCanchas)) guia = libresSel > 0
    ? { clave: 'hora', paso: totalPasos, texto: 'Toca una hora LIBRE. Pones tu nombre y celular… ¡y a jugar!' }
    : { clave: 'hora0', paso: totalPasos, texto: 'Ese día ya no quedan horas en esta cancha. Prueba otro día.', boton: 'Cambiar día', ir: 'dia' }
  else if (zona === 'flyer') guia = { clave: 'flyer', texto: '¿Quieres compartir los horarios? Descarga el flyer.' }
  else if (zona === 'mundo') guia = { clave: 'mundo', texto: 'Baja despacio y te llevo hasta la cancha.' }
  if (guia && guia.paso) guia.etiqueta = `PASO ${guia.paso} DE ${totalPasos}`
  const libresHoy = useMemo(() => libresDelDia(escenario, canchas, reservas, todayStr()).reduce((n, x) => n + x.horas.length, 0), [escenario, canchas, reservas])

  async function descargarFlyer() {
    if (!escenario || haciendoFlyer) return
    setHaciendoFlyer(true); setAvisoFlyer('')
    try {
      const blob = await crearFlyer({ escenario, libres: libresDelDia(escenario, canchas, reservas, fechaFlyer), fecha: fechaFlyer, link, logoUrl })
      if (!blob) throw new Error('sin imagen')
      const nombreArchivo = `horarios-el-gol-${fechaFlyer}.png`
      const archivo = new File([blob], nombreArchivo, { type: 'image/png' })
      if (navigator.canShare?.({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: 'Horarios disponibles', text: `Horarios disponibles en ${nombre}. Reserva en ${link}` })
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a'); a.href = url; a.download = nombreArchivo; document.body.appendChild(a); a.click(); a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 4000)
      }
      setAvisoFlyer('¡Listo! Ya puedes publicarlo en tus historias.')
    } catch (err) {
      if (err?.name !== 'AbortError') setAvisoFlyer('No se pudo crear el flyer. Intenta otra vez.')
    } finally { setHaciendoFlyer(false) }
  }

  const titulo = { fontFamily: FB, fontStyle: 'italic', fontWeight: 900, textTransform: 'uppercase', lineHeight: .9, letterSpacing: '-.01em', margin: 0 }
  const sec = { padding: '34px 18px 6px', maxWidth: 560, margin: '0 auto' }

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.texto, fontFamily: "'Inter', system-ui, sans-serif", overflowX: 'clip', paddingBottom: 110 }}>
      <style>{`
        @keyframes gmWebSube { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
        @keyframes gmWebZoom { from { transform: scale(1.02) } to { transform: scale(1.14) } }
        @keyframes gmGiraLento { to { transform: rotate(360deg) } }
        @keyframes gmGuiaEntra { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
        @keyframes gmWebLatido { 0%,100% { box-shadow: 0 0 0 0 rgba(43,212,108,.55) } 50% { box-shadow: 0 0 0 10px rgba(43,212,108,0) } }
        .gmw-sube { animation: gmWebSube .6s ease both }
        .gmw-hora:active { transform: scale(.96) }
      `}</style>

      {/* ── Portada (estilo evento deportivo: foto a pantalla completa, título gigante con el balón en la "O") ── */}
      <header style={{ padding: '10px 10px 0' }}>
        <div style={{ position: 'relative', minHeight: 'calc(100svh - 20px)', borderRadius: 28, overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#030805' }}>
          <HeroFotos fotos={fotos?.hero} fallback={escenario?.imagen_fondo_url}/>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(3,8,5,.55) 0%, rgba(3,8,5,.15) 30%, rgba(3,8,5,.35) 55%, rgba(3,8,5,.94) 100%)' }}/>
          <div style={{ position: 'absolute', inset: 0, boxShadow: 'inset 0 0 120px rgba(0,0,0,.65)' }}/>

          {/* barra superior */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 14px 0' }}>
            {logoUrl ? <img src={logoUrl} alt={nombre} style={{ height: 46, width: 'auto', filter: 'drop-shadow(0 4px 10px rgba(0,0,0,.6))' }}/> : <span style={{ fontFamily: FB, fontWeight: 900, fontStyle: 'italic' }}>EL GOL</span>}
            <button type="button" onClick={() => dispoRef.current?.scrollIntoView({ behavior: 'smooth' })}
              style={{ height: 44, padding: '0 18px', borderRadius: 999, border: 'none', background: '#fff', color: '#04100a', fontFamily: FB, fontWeight: 800, fontSize: '1.05rem', cursor: 'pointer' }}>Reservar</button>
          </div>

          {/* centro */}
          <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '18px 12px 0' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(8px)', color: '#fff', borderRadius: 999, padding: '7px 14px', fontFamily: FB, fontWeight: 700, fontSize: '.9rem' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.verde, animation: 'gmWebLatido 1.8s infinite' }}/>
              {libresHoy > 0 ? `${libresHoy} horarios libres hoy · reserva ya` : 'Reserva para otro día'}
            </div>
            <h1 aria-label={nombre} style={{ margin: '14px 0 0', fontFamily: FB, fontStyle: 'italic', fontWeight: 900, fontSize: 'clamp(5.6rem, 33vw, 10rem)', lineHeight: .82, letterSpacing: '-.02em', color: '#fff', textShadow: '0 10px 40px rgba(0,0,0,.55)', whiteSpace: 'nowrap' }}>
              EL G<span ref={slotBalon} aria-hidden="true" style={{ display: 'inline-block', width: '.74em', height: '.74em', margin: '0 .015em', verticalAlign: '-.02em' }}/>L
            </h1>
            <div style={{ marginTop: 14, fontFamily: FB, fontWeight: 700, letterSpacing: '.34em', fontSize: '.95rem', color: '#e8f5ec', paddingLeft: '.34em' }}>COMPLEJO DEPORTIVO</div>
            <div style={{ marginTop: 6, fontFamily: FB, fontWeight: 600, letterSpacing: '.12em', fontSize: '.82rem', color: C.texto2 }}>CANCHAS SINTÉTICAS · FÚTBOL 5 Y FÚTBOL 7</div>
          </div>

          {/* abajo: datos + botón */}
          <div style={{ position: 'relative', padding: '18px 14px 16px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {[[libresHoy, 'LIBRES HOY'], [canchas.length || 2, 'CANCHAS'], [abre.replace(':00 ', ''), 'ABRE'], [cierra.replace(':00 ', ''), 'CIERRA']].map(([v, t]) => (
                <div key={t} style={{ background: 'rgba(0,0,0,.5)', backdropFilter: 'blur(8px)', borderRadius: 16, padding: '10px 4px 8px', textAlign: 'center' }}>
                  <div style={{ fontFamily: FB, fontStyle: 'italic', fontWeight: 900, fontSize: '1.75rem', lineHeight: 1, color: '#fff' }}>{v}</div>
                  <div style={{ fontFamily: FB, fontWeight: 700, fontSize: '.68rem', letterSpacing: '.12em', color: C.texto2, marginTop: 5 }}>{t}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
              <span style={{ fontFamily: FB, fontStyle: 'italic', fontWeight: 900, fontSize: '1.7rem', color: '#fff' }}>TODOS LOS DÍAS</span>
              <span style={{ color: C.texto2, fontWeight: 600, fontSize: '.95rem' }}>{escenario?.city ? escenario.city.charAt(0) + escenario.city.slice(1).toLowerCase() : 'Armenia'} · Quindío</span>
            </div>
            <button type="button" onClick={() => dispoRef.current?.scrollIntoView({ behavior: 'smooth' })}
              style={{ marginTop: 12, width: '100%', height: 60, borderRadius: 999, border: 'none', background: C.verde, color: '#04100a', fontFamily: FB, fontWeight: 800, fontSize: '1.3rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, cursor: 'pointer', boxShadow: '0 12px 30px rgba(43,212,108,.35)' }}>
              Reservar cancha <ChevronRight size={24}/>
            </button>
          </div>
        </div>
      </header>

      {/* ── Disponibilidad ── */}
      <section ref={dispoRef} style={sec}>
        <div style={{ fontFamily: FB, fontWeight: 800, color: C.verde, letterSpacing: '.2em', fontSize: '.85rem' }}>RESERVA EN SEGUNDOS</div>
        <h2 style={{ ...titulo, fontSize: '2.6rem', marginTop: 4 }}>Horarios disponibles</h2>

        {/* Paso 1: el día — se puede reservar hasta un mes adelante, o cualquier fecha con "Otra fecha" */}
        <div ref={pasoDia}><SelectorDia dias={dias} fecha={fecha} onFecha={f => { setFecha(f); setDiaTocado(true) }}/></div>

        <div ref={pasoCancha}>
        {fotos?.mapa && canchas.length > 0 && (
          <MapaCanchas mapa={fotos.mapa} canchas={canchas} cancha={cancha} onElegir={c => { setCanchaSel(c); setCanchaTocada(true) }} libresPorCancha={libresPorCancha}/>
        )}
        {canchaActual && (
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginTop: 12 }}>
            <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.7rem', textTransform: 'uppercase', lineHeight: 1 }}>Fútbol {numCancha(canchaActual) || ''} <span style={{ color: C.muted, fontSize: '1rem', fontFamily: FB }}>· {canchaActual.nombre}</span></div>
            <div style={{ color: C.verde2, fontWeight: 800, fontSize: '.95rem', whiteSpace: 'nowrap' }}>{fmtMoney(canchaActual.precio_hora)}/hora</div>
          </div>
        )}
        {canchas.length > 1 && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${canchas.length}, 1fr)`, gap: 6, marginTop: 14, background: C.card, border: `1px solid ${C.borde}`, borderRadius: 14, padding: 5 }}>
            {canchas.map(c => {
              const act = c.slug === cancha
              return (
                <button key={c.slug} type="button" onClick={() => { setCanchaSel(c.slug); setCanchaTocada(true) }}
                  style={{ height: 46, borderRadius: 10, border: 'none', cursor: 'pointer', background: act ? C.verde : 'transparent', color: act ? '#04100a' : C.texto2, fontFamily: FD, fontWeight: 900, fontSize: '1.15rem', textTransform: 'uppercase' }}>{c.nombre}</button>
              )
            })}
          </div>
        )}
        </div>

        <div ref={pasoHora}>
        {cargando && !escenario ? (
          <div style={{ marginTop: 18, color: C.muted, textAlign: 'center' }}>Cargando horarios…</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 14 }}>
            {horas.map(h => {
              const pasada = horaPasada(fecha, h)
              const estado = pasada ? 'pasada' : slotEstado(reservas, cancha, fecha, h)
              const libre = estado === 'libre'
              const etiqueta = libre ? 'Libre' : estado === 'pendiente' ? 'Apartado' : estado === 'pasada' ? 'Ya pasó' : 'Ocupado'
              const contenido = (
                <>
                  <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.45rem', lineHeight: 1 }}>{fmtHora12(h)}</div>
                  <div style={{ fontSize: '.72rem', fontWeight: 800, marginTop: 4, color: libre ? C.verde2 : estado === 'pendiente' ? C.ambar : C.muted }}>{etiqueta}</div>
                </>
              )
              const base = { borderRadius: 14, padding: '12px 4px', textAlign: 'center', border: `1.5px solid ${libre ? C.verde : C.borde}`, background: libre ? 'rgba(43,212,108,.10)' : C.bg2, color: libre ? C.texto : C.muted, opacity: libre ? 1 : .6, textDecoration: 'none', display: 'block', transition: 'transform .12s' }
              return libre
                ? <Link key={h} className="gmw-hora" to={`/reservar/${escenarioId}?cancha=${encodeURIComponent(cancha || '')}&fecha=${fecha}&hora=${encodeURIComponent(h)}`} style={base}>{contenido}</Link>
                : <div key={h} style={base}>{contenido}</div>
            })}
          </div>
        )}
        <div style={{ marginTop: 10, color: C.muted, fontSize: '.82rem' }}>Toca un horario libre para reservarlo. Se confirma por WhatsApp con la cancha.</div>
        </div>
      </section>

      {/* ── Canchas ── */}
      <section style={sec}>
        <h2 style={{ ...titulo, fontSize: '2.2rem' }}>Nuestras canchas</h2>
        <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          {canchas.map(c => fotos?.cancha?.[numCancha(c)] ? (
            <button key={c.slug} type="button" onClick={() => { setCanchaSel(c.slug); dispoRef.current?.scrollIntoView({ behavior: 'smooth' }) }}
              style={{ position: 'relative', display: 'block', width: '100%', aspectRatio: '16 / 10', borderRadius: 20, overflow: 'hidden', border: `1px solid ${C.borde}`, padding: 0, cursor: 'pointer', textAlign: 'left', background: C.card }}>
              <img src={fotos.cancha[numCancha(c)]} alt={c.nombre} loading="lazy" decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}/>
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(4,14,9,0) 35%, rgba(4,14,9,.92) 100%)' }}/>
              <div style={{ position: 'absolute', left: 16, right: 16, bottom: 14, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, color: C.texto }}>
                <div>
                  <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '2rem', textTransform: 'uppercase', lineHeight: .95 }}>Fútbol {numCancha(c)}</div>
                  <div style={{ color: C.texto2, fontSize: '.88rem', marginTop: 4 }}>{c.nombre} · {fmtMoney(c.precio_hora)} la hora</div>
                </div>
                <span style={{ background: C.verde2, color: '#04100a', borderRadius: 999, padding: '8px 12px', fontFamily: FB, fontWeight: 800, fontSize: '.9rem', whiteSpace: 'nowrap' }}>Ver horarios</span>
              </div>
            </button>
          ) : (
            <button key={c.slug} type="button" onClick={() => { setCanchaSel(c.slug); dispoRef.current?.scrollIntoView({ behavior: 'smooth' }) }}
              style={{ display: 'flex', alignItems: 'center', gap: 14, background: `linear-gradient(120deg, ${C.card}, ${C.bg2})`, border: `1px solid ${C.borde}`, borderRadius: 18, padding: '16px 16px', color: C.texto, cursor: 'pointer', textAlign: 'left' }}>
              <div style={{ width: 54, height: 54, borderRadius: 14, background: 'rgba(43,212,108,.14)', border: `1.5px solid ${C.verde}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontWeight: 900, fontSize: '1.9rem', color: C.verde2, flexShrink: 0 }}>{(c.nombre || '').replace(/\D/g, '') || '⚽'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.5rem', textTransform: 'uppercase', lineHeight: 1 }}>{c.nombre}</div>
                <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 4 }}>Sintética · {fmtMoney(c.precio_hora)} la hora</div>
              </div>
              <ChevronRight size={22} color={C.verde}/>
            </button>
          ))}
        </div>
      </section>

      {/* ── Flyer para redes ── */}
      <section id="flyer" ref={zonaFlyer} style={sec}>
        <div style={{ background: `radial-gradient(120% 90% at 100% 0%, rgba(167,255,58,.18), transparent 60%), ${C.card}`, border: `1px solid ${C.borde}`, borderRadius: 22, padding: '20px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: C.verde2, fontFamily: FB, fontWeight: 800, letterSpacing: '.16em', fontSize: '.82rem' }}><Share2 size={16}/> PARA TUS REDES</div>
          <h2 style={{ ...titulo, fontSize: '2.1rem', marginTop: 6 }}>Flyer de horarios disponibles</h2>
          <div style={{ color: C.texto2, fontSize: '.92rem', marginTop: 6, lineHeight: 1.45 }}>Escoge el día y descarga una imagen lista para historias con los horarios libres de cada cancha.</div>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '14px -16px 0', padding: '0 16px 4px', scrollbarWidth: 'none' }}>
            {diasFlyer.map(d => {
              const act = d.iso === fechaFlyer
              return (
                <button key={d.iso} type="button" onClick={() => setFechaFlyer(d.iso)}
                  style={{ flexShrink: 0, padding: '8px 12px', borderRadius: 999, border: `1.5px solid ${act ? C.verde2 : C.borde}`, background: act ? C.verde2 : 'transparent', color: act ? '#04100a' : C.texto, fontFamily: FB, fontWeight: 800, fontSize: '.9rem', cursor: 'pointer' }}>
                  <CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 4 }}/>{d.etiqueta} {d.num}
                </button>
              )
            })}
          </div>
          <button type="button" onClick={descargarFlyer} disabled={haciendoFlyer || !escenario}
            style={{ marginTop: 14, width: '100%', height: 56, borderRadius: 16, border: 'none', background: C.verde2, color: '#04100a', fontFamily: FD, fontWeight: 900, fontSize: '1.35rem', textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, cursor: 'pointer', opacity: haciendoFlyer ? .6 : 1 }}>
            <Download size={22}/> {haciendoFlyer ? 'Creando…' : 'Descargar flyer'}
          </button>
          {avisoFlyer && <div style={{ marginTop: 10, fontSize: '.88rem', fontWeight: 700, color: avisoFlyer.startsWith('¡') ? C.verde2 : C.rojo }}>{avisoFlyer}</div>}
        </div>
      </section>

      {/* ── Galería ── */}
      {fotos?.galeria?.length > 0 && (
        <section style={sec}>
          <h2 style={{ ...titulo, fontSize: '2.2rem' }}>Así es El Gol</h2>
          <div style={{ color: C.texto2, fontSize: '.92rem', marginTop: 6 }}>Canchas sintéticas iluminadas, listas para jugar de noche.</div>
          <Galeria fotos={fotos.galeria}/>
        </section>
      )}

      {/* ── Ubicación: mundo 3D que se acerca hasta la cancha ── */}
      {fotos?.ubicacion ? (
        <div ref={zonaMundo}>
          <MundoUbicacion lat={fotos.ubicacion.lat} lng={fotos.ubicacion.lng} nombre={nombre.replace(/complejo deportivo/i, '').trim() || nombre} lugar={`${escenario?.city ? escenario.city.charAt(0) + escenario.city.slice(1).toLowerCase() : 'Armenia'}, Quindío`}
            linkMapa={mapa} foto={fotos.mapa?.src || fotos.hero?.[0]} wa={wa} telefono={telefonoBonito(escenario?.whatsapp)} colores={C}/>
        </div>
      ) : (
      <section style={sec}>
        <h2 style={{ ...titulo, fontSize: '2.2rem' }}>Encuéntranos</h2>
        <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          <a href={mapa} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 12, background: C.card, border: `1px solid ${C.borde}`, borderRadius: 16, padding: '14px 16px', color: C.texto, textDecoration: 'none' }}>
            <MapPin size={22} color={C.verde}/><div style={{ flex: 1 }}><div style={{ fontWeight: 800 }}>Cómo llegar</div><div style={{ color: C.muted, fontSize: '.85rem' }}>Abrir en Google Maps</div></div><ChevronRight size={20} color={C.muted}/>
          </a>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 12, background: C.card, border: `1px solid ${C.borde}`, borderRadius: 16, padding: '14px 16px', color: C.texto, textDecoration: 'none' }}>
              <FaWhatsapp size={22} color="#25d366"/><div style={{ flex: 1 }}><div style={{ fontWeight: 800 }}>Escríbele a la cancha</div><div style={{ color: C.muted, fontSize: '.85rem' }}>WhatsApp {telefonoBonito(escenario?.whatsapp)}</div></div><ChevronRight size={20} color={C.muted}/>
            </a>
          )}
        </div>
      </section>
      )}

      <footer style={{ textAlign: 'center', color: C.muted, fontSize: '.8rem', marginTop: 34 }}>
        Reservas y torneos con <Link to="/" style={{ color: C.verde2, fontWeight: 800, textDecoration: 'none' }}>GOLMEBOL</Link>
      </footer>

      {/* Barra fija: reservar siempre a la mano */}
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 30, transform: barraVisible ? 'none' : 'translateY(110%)', transition: 'transform .35s ease', padding: '10px 14px calc(10px + env(safe-area-inset-bottom))', background: 'linear-gradient(180deg, rgba(7,19,12,0), rgba(7,19,12,.95) 35%)' }}>
        <button type="button" onClick={() => dispoRef.current?.scrollIntoView({ behavior: 'smooth' })}
          style={{ width: '100%', maxWidth: 560, margin: '0 auto', display: 'block', height: 56, borderRadius: 16, border: 'none', background: C.verde, color: '#04100a', fontFamily: FD, fontWeight: 900, fontSize: '1.4rem', textTransform: 'uppercase', cursor: 'pointer', boxShadow: '0 10px 30px rgba(43,212,108,.35)' }}>
          Reservar cancha
        </button>
      </div>

      <BalonVolador slotRef={slotBalon} guia={guia} onIr={k => ({ dia: pasoDia, cancha: pasoCancha, hora: pasoHora })[k]?.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}/>
    </div>
  )
}
