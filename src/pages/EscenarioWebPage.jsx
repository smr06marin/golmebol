import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin, Download, ChevronRight, CalendarDays, Share2 } from 'lucide-react'
import { FaWhatsapp } from 'react-icons/fa'
import { supabase } from '../lib/supabase'
import { getHours, slotEstado, todayStr, fechaLocalStr, proximosDias, horasSeguidasLibres, buscaRivalEn, esBuscaRivalAbierto, horasBloque, textoPrecioCancha } from '../lib/escenarioHelpers'
import { fmtHora12 } from '../lib/horaHelpers'
import { leerCacheRapido, guardarCacheRapido } from '../lib/cacheRapido'
import MundoUbicacion from '../components/MundoUbicacion'
import ReservaElGolSheet from '../components/ReservaElGolSheet'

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

// Horas libres de cada cancha. En las canchas por bloque (vóley, fútbol 11) solo cuentan las horas
// donde caben las 2 horas seguidas. `rivales`: hora → equipo que está buscando rival a esa hora.
function libresDelDia(escenario, canchas, reservas, fecha) {
  return canchas.map(c => {
    const horas = getHours(escenario, c) // cada cancha con su horario (fútbol 11 solo de día)
    const n = horasBloque(c)
    const hs = horas.filter(h => !horaPasada(fecha, h) && slotEstado(reservas, c.slug, fecha, h) === 'libre' && (n === 1 || horasSeguidasLibres(reservas, c.slug, fecha, horas, h, n) >= n))
    const rivales = {}
    hs.forEach(h => { const rv = buscaRivalEn(reservas, c.slug, fecha, h); if (rv) rivales[h] = rv.equipo || 'Un equipo' })
    return { cancha: c, horas: hs, rivales, bloque: n }
  })
}

// "8:00 PM" → "8 p.m."; con bloque de 2 horas → "8-10 p.m."
function horaChip(h, n = 1) {
  const a = parseInt(h, 10), b = (a + n) % 24
  const h12 = x => ((x + 11) % 12) + 1
  const suf = x => (x >= 12 && x < 24 ? 'p.m.' : 'a.m.')
  return n > 1 ? `${h12(a)}-${h12(b)} ${b === 0 ? 'p.m.' : suf(b)}` : `${h12(a)} ${suf(a)}`
}

// ── Balón real (3 capas livianas: diseño que gira + sombra y brillo fijos = se ve en 3D) ──
// Todo el movimiento es CSS (lo hace el celular por su cuenta): nada se calcula mientras
// se hace scroll, por eso no se traba ni "timbra" en ningún teléfono.
const BALON = '/escenarios/balon/'
const TAM_DOCK = 60

function BalonReal({ vel = 16 }) {
  return (
    <span style={{ position: 'relative', display: 'block', width: '100%', height: '100%', borderRadius: '50%' }}>
      <img src={BALON + 'albedo.webp'} alt="" draggable="false" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', animation: `gmGiraLento ${vel}s linear infinite` }}/>
      <img src={BALON + 'sombra.webp'} alt="" draggable="false" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', mixBlendMode: 'multiply', pointerEvents: 'none' }}/>
      <img src={BALON + 'brillo.webp'} alt="" draggable="false" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}/>
    </span>
  )
}

// Balón guía: aparece abajo a la derecha cuando se sale de la portada y, al lado, un globito
// con el paso que toca. Solo cambia el texto cuando cambia la parte de la página que se ve.
function BalonGuia({ visible, guia }) {
  const [patada, setPatada] = useState(0)
  return (
    <>
      <div aria-live="polite" style={{ position: 'fixed', zIndex: 41, right: 16 + TAM_DOCK + 10, bottom: 'calc(98px + env(safe-area-inset-bottom))', width: 'max-content', maxWidth: 'min(250px, calc(100vw - 110px))', pointerEvents: 'none',
        opacity: visible && guia ? 1 : 0, transform: visible && guia ? 'none' : 'translateX(12px) scale(.94)', transformOrigin: 'right bottom', transition: 'opacity .35s ease, transform .35s ease' }}>
        {guia && (
          <div key={guia.clave} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fff', color: '#06120b', borderRadius: 18, borderBottomRightRadius: 6, padding: '10px 14px 10px 10px', boxShadow: '0 14px 34px rgba(0,0,0,.45)', animation: 'gmGuiaEntra .4s ease both' }}>
            {guia.paso && <span style={{ flexShrink: 0, width: 34, height: 34, borderRadius: '50%', background: C.verde, color: '#04100a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FB, fontStyle: 'italic', fontWeight: 900, fontSize: '1.35rem' }}>{guia.paso}</span>}
            <span style={{ fontFamily: FB, fontWeight: 700, fontSize: '1.08rem', lineHeight: 1.15 }}>{guia.texto}</span>
          </div>
        )}
      </div>
      <button type="button" aria-label="Patear el balón" onClick={() => { setPatada(n => n + 1); try { navigator.vibrate?.(12) } catch { /* sin vibración */ } }}
        style={{ position: 'fixed', zIndex: 40, right: 16, bottom: 'calc(96px + env(safe-area-inset-bottom))', width: TAM_DOCK, height: TAM_DOCK, padding: 0, border: 'none', background: 'none', borderRadius: '50%', cursor: 'pointer', touchAction: 'manipulation',
          opacity: visible ? 1 : 0, transform: visible ? 'none' : 'translateY(-140px) scale(.5)', transition: 'opacity .4s ease, transform .7s cubic-bezier(.34,1.56,.64,1)', pointerEvents: visible ? 'auto' : 'none', filter: 'drop-shadow(0 12px 14px rgba(0,0,0,.5))' }}>
        <span key={patada} style={{ display: 'block', width: '100%', height: '100%', animation: patada ? 'gmPatada .7s cubic-bezier(.3,.7,.4,1) both' : 'gmFlota 3s ease-in-out infinite' }}>
          <BalonReal vel={8}/>
        </span>
      </button>
    </>
  )
}

// Título de cada paso dentro de la página (mismo número que muestra el balón)
function PasoTitulo({ n, texto, extra }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 22 }}>
      <span style={{ flexShrink: 0, width: 30, height: 30, borderRadius: '50%', background: C.verde, color: '#04100a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FB, fontStyle: 'italic', fontWeight: 900, fontSize: '1.2rem' }}>{n}</span>
      <span style={{ fontFamily: FB, fontStyle: 'italic', fontWeight: 900, fontSize: '1.45rem', textTransform: 'uppercase', lineHeight: 1 }}>{texto}</span>
      {extra && <span style={{ marginLeft: 'auto', color: C.muted, fontFamily: FB, fontWeight: 700, fontSize: '.9rem', whiteSpace: 'nowrap' }}>{extra}</span>}
    </div>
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
  if (c?.deporte === 'voley') return 'Vóley playa'
  const n = String(c?.nombre || '').match(/\d+/)
  return n ? `Fútbol ${n[0]}` : (c?.nombre || 'Cancha')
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
    const lw = libres.length > 3 ? 320 : 430, lh = lw * logo.height / logo.width // con muchas canchas, logo más pequeño para que quepan todas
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

  // Tarjetas por cancha: una por fila, a lo ancho, con las horas libres en "chips".
  // Verde = libre para reservar · Naranja = un equipo busca rival a esa hora (libre para jugar contra ellos)
  const telY = H - 330
  const hayRival = libres.some(x => Object.keys(x.rivales || {}).length)
  if (hayRival) {
    g.textAlign = 'center'; g.font = `800 34px ${FB}`
    const items = [[C.verde2, 'LIBRE'], ['#ff9f1c', 'SE BUSCA RIVAL']]
    const anchos = items.map(([, t]) => g.measureText(t).width + 56)
    let lx = W / 2 - (anchos[0] + anchos[1] + 40) / 2
    items.forEach(([col, t], k) => {
      g.fillStyle = col; redondo(g, lx, y - 26, 34, 34, 8); g.fill()
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(t, lx + 46, y + 2)
      lx += anchos[k] + 40
    })
    y += 50
  }
  const lista = libres.slice(0, 5)
  const porFila = 5, pad = 28, gapChip = 12, gapCard = 22
  const filasDe = x => Math.max(1, Math.ceil(x.horas.length / porFila))
  const natural = lista.reduce((t, x) => t + 104 + filasDe(x) * (86 + gapChip) + pad, 0) + gapCard * Math.max(0, lista.length - 1)
  const k = Math.max(.42, Math.min(1, (telY - 40 - y) / natural))
  const head = 104 * k, chipH = 86 * k, gch = gapChip * k
  const cw = W - M * 2
  const chipW = (cw - pad * 2 - gapChip * (porFila - 1)) / porFila
  lista.forEach(({ cancha, horas, rivales = {}, bloque = 1 }) => {
    const filas = filasDe({ horas })
    const cardH = head + filas * (chipH + gch) + pad * k
    if (y + cardH > telY - 10) return
    g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 30
    g.fillStyle = 'rgba(4,14,9,.86)'; redondo(g, M, y, cw, cardH, 28); g.fill(); g.restore()
    g.strokeStyle = 'rgba(167,255,58,.7)'; g.lineWidth = 3; redondo(g, M, y, cw, cardH, 28); g.stroke()
    // encabezado: nombre caligráfico + detalle a la derecha
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `${Math.round(72 * k)}px ${FS}`
    g.fillText(nombreModalidad(cancha), M + pad, y + head * .72)
    const extra = [bloque > 1 ? `${bloque} HORAS` : '', cancha.incluye ? String(cancha.incluye).toUpperCase() : ''].filter(Boolean).join(' · ')
    if (extra) { g.textAlign = 'right'; g.fillStyle = C.verde2; g.font = `800 ${Math.round(32 * k)}px ${FB}`; g.fillText(extra, M + cw - pad, y + head * .66) }
    if (!horas.length) {
      g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,.7)'; g.font = `800 ${Math.round(40 * k)}px ${FB}`
      g.fillText('Sin horarios libres', M + pad, y + head + chipH * .62)
    }
    horas.forEach((h, n) => {
      const fx = M + pad + (n % porFila) * (chipW + gapChip), fy = y + head + Math.floor(n / porFila) * (chipH + gch)
      const rival = rivales[h]
      g.fillStyle = rival ? '#ff9f1c' : C.verde2; redondo(g, fx, fy, chipW, chipH, chipH * .3); g.fill()
      g.fillStyle = '#06120b'; g.textAlign = 'center'
      if (rival && chipH >= 64) {
        g.font = `900 ${Math.round(chipH * .4)}px ${FB}`; g.fillText(horaChip(h, bloque), fx + chipW / 2, fy + chipH * .5)
        g.font = `800 ${Math.round(chipH * .24)}px ${FB}`; g.fillText('BUSCA RIVAL', fx + chipW / 2, fy + chipH * .84)
      } else {
        g.font = `900 ${Math.round(chipH * .52)}px ${FB}`; g.fillText(horaChip(h, bloque), fx + chipW / 2, fy + chipH * .68)
      }
    })
    y += cardH + gapCard * k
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
    cancha: { 5: '/escenarios/elgol/cancha-7.webp', 7: '/escenarios/elgol/cancha-5.webp', 11: '/escenarios/elgol/cancha-11-dia.webp', voley: '/escenarios/elgol/cancha-voley.webp' }, // (los archivos de 5 y 7 quedaron con el nombre cruzado)
    referencia: ['11', 'voley'], // fotos hechas con IA mientras llegan las reales: llevan "Imagen de referencia"
    ubicacion: { lat: 4.5356875, lng: -75.7065625, link: 'https://maps.app.goo.gl/DZLEw7Z5DoLDdrCK9' },
    galeria: ['/escenarios/elgol/hero-1.webp', '/escenarios/elgol/mapa.webp', '/escenarios/elgol/hero-3.webp', '/escenarios/elgol/cancha-5.webp', '/escenarios/elgol/hero-2.webp', '/escenarios/elgol/galeria-6.webp'],
  },
}
const numCancha = c => (c?.deporte === 'voley' ? '' : (String(c?.nombre || '').match(/\d+/) || [''])[0])
const claveFoto = c => (c?.deporte === 'voley' ? 'voley' : numCancha(c))
const superficieTxt = c => (c?.superficie === 'natural' ? 'Pasto natural' : c?.superficie === 'arena' || c?.deporte === 'voley' ? 'Arena' : 'Sintética')
// "8 a.m. a 6 p.m." (para las canchas con horario propio)
function horarioCancha(c) {
  const t = n => { const h = ((n % 24) + 11) % 12 + 1; return `${h} ${n % 24 >= 12 ? 'p.m.' : 'a.m.'}` }
  return `${t(c.hora_apertura)} a ${t(c.hora_cierre ?? 24)}`
}

// "CANCHAS SINTÉTICAS · FÚTBOL 5 · 7 · 11 · VÓLEY PLAYA"
function subtituloCanchas(canchas) {
  const nums = [...new Set((canchas || []).map(numCancha).filter(Boolean))].sort((a, b) => a - b)
  const voley = (canchas || []).some(c => c.deporte === 'voley')
  if (!nums.length && !voley) return 'CANCHAS SINTÉTICAS · FÚTBOL 5 Y FÚTBOL 7'
  return [nums.length ? `FÚTBOL ${nums.join(' · ')}` : '', voley ? 'VÓLEY PLAYA' : ''].filter(Boolean).join(' · ')
}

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
function MapaCanchas({ mapa, canchas, cancha, onElegir, libresPorCancha, fotosCancha = {} }) {
  const zonas = canchas.map(c => ({ c, pts: mapa.zonas[numCancha(c)] })).filter(z => z.pts)
  // canchas que no salen en la foto aérea (fútbol 11, vóley): van como fotos tocables pegadas abajo
  const extras = canchas.filter(c => !mapa.zonas[numCancha(c)])
  const extraActiva = extras.some(c => c.slug === cancha)
  if (!zonas.length) return null
  const rect = `M0 0H${mapa.w}V${mapa.h}H0Z`
  const poli = pts => 'M' + pts.map(p => p.join(' ')).join('L') + 'Z'
  const centro = pts => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
  return (
    <div style={{ position: 'relative', marginTop: 16, borderRadius: 22, overflow: 'hidden', border: `1px solid ${C.borde}`, boxShadow: '0 18px 40px rgba(0,0,0,.45)' }}>
      <svg viewBox={`0 0 ${mapa.w} ${mapa.h}`} style={{ display: 'block', width: '100%', height: 'auto', background: '#020604' }}>
        <image href={mapa.src} x="0" y="0" width={mapa.w} height={mapa.h} preserveAspectRatio="xMidYMid slice"/>
        {/* si la escogida es una de abajo, la foto aérea se oscurece completa */}
        <rect x="0" y="0" width={mapa.w} height={mapa.h} fill="rgba(2,8,5,.62)" style={{ opacity: extraActiva ? 1 : 0, transition: 'opacity .45s ease', pointerEvents: 'none' }}/>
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
      {extras.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(extras.length, 2)}, 1fr)`, gap: 3, background: '#020604', paddingTop: 3 }}>
          {extras.map(c => {
            const act = c.slug === cancha
            const libres = libresPorCancha[c.slug] ?? 0
            const foto = fotosCancha[claveFoto(c)]
            return (
              <button key={c.slug} type="button" onClick={() => onElegir(c.slug)}
                style={{ position: 'relative', aspectRatio: '16 / 9', border: 'none', padding: 0, cursor: 'pointer', overflow: 'hidden', background: C.card,
                  outline: act ? `4px solid ${C.verde2}` : 'none', outlineOffset: -4, boxShadow: act ? 'inset 0 0 24px rgba(167,255,58,.45)' : 'none' }}>
                {foto && <img src={foto} alt={nombreModalidad(c)} loading="lazy" decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: act ? 'none' : 'brightness(.62)', transition: 'filter .35s ease' }}/>}
                <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', background: act ? C.verde2 : 'rgba(4,14,9,.82)', border: act ? 'none' : '1.5px solid rgba(255,255,255,.4)', borderRadius: 10, padding: '5px 10px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                  <span style={{ display: 'block', fontFamily: FD, fontWeight: 900, fontSize: '1rem', lineHeight: 1, color: act ? '#04100a' : '#fff', textTransform: 'uppercase' }}>{nombreModalidad(c)}</span>
                  <span style={{ display: 'block', fontFamily: FB, fontWeight: 800, fontSize: '.78rem', color: act ? '#04100a' : C.verde2, marginTop: 2 }}>{libres ? `${libres} ${libres === 1 ? 'libre' : 'libres'}` : 'Sin libres'}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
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
    <div>
      <PasoTitulo n={1} texto="Escoge el día" extra={mesTxt}/>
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

  // Reservar aquí mismo (ventana de abajo), sin salir de la página
  const [reservando, setReservando] = useState(null) // { cancha, fecha, hora, rival }
  async function recargarOcupacion() {
    const { data } = await supabase.rpc('escenario_ocupacion', { p_escenario_id: escenarioId })
    if (data) setReservas(data)
  }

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
  const horas = getHours(escenario, canchas.find(c => c.slug === cancha))
  const nombre = escenario?.name || 'Complejo Deportivo El Gol'
  // abre / cierra del complejo: la primera y la última hora de todas las canchas
  const todasHoras = canchas.length ? canchas.flatMap(c => getHours(escenario, c)).map(h => parseInt(h, 10)) : horas.map(h => parseInt(h, 10))
  const hh = n => String(n % 24).padStart(2, '0') + ':00'
  const abre = fmtHora12(hh(Math.min(...todasHoras))), cierra = fmtHora12(hh(Math.max(...todasHoras) + 1))
  const wa = escenario?.whatsapp ? `https://wa.me/${escenario.whatsapp}?text=${encodeURIComponent('Hola, quiero reservar una cancha en ' + nombre)}` : null
  const mapa = fotos?.ubicacion?.link || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nombre + ' ' + (escenario?.city || 'Armenia') + ' Quindío')}`
  const link = `golmebol.com/${slugWeb}`
  const libresPorCancha = useMemo(() => Object.fromEntries(libresDelDia(escenario, canchas, reservas, fecha).map(x => [x.cancha.slug, x.horas.length])), [escenario, canchas, reservas, fecha])
  const canchaActual = canchas.find(c => c.slug === cancha) || null
  const bloqueSel = horasBloque(canchaActual)
  // Equipos que publicaron "busco rival" (de hoy en adelante, sin los que ya pasaron)
  const buscanRival = useMemo(() => (reservas || [])
    .filter(r => esBuscaRivalAbierto(r) && r.fecha >= todayStr() && !horaPasada(r.fecha, r.hora) && canchas.some(c => c.slug === r.cancha))
    .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora)).slice(0, 8), [reservas, canchas])

  // ── El balón guía: muestra el paso según la parte de la página que está en el centro de la pantalla.
  // Usa IntersectionObserver (el celular avisa solo cuando cambia), así no se traba el scroll.
  const pasoDia = useRef(null), pasoCancha = useRef(null), pasoHora = useRef(null), zonaFlyer = useRef(null), zonaMundo = useRef(null)
  const portadaRef = useRef(null)
  const [zona, setZona] = useState(null)
  const [balonVisible, setBalonVisible] = useState(false)
  useEffect(() => {
    const zonas = [['dia', pasoDia], ['cancha', pasoCancha], ['hora', pasoHora], ['flyer', zonaFlyer], ['mundo', zonaMundo]]
    const dentro = new Set()
    const io = new IntersectionObserver(entradas => {
      entradas.forEach(en => { const k = en.target.dataset.zona; if (en.isIntersecting) dentro.add(k); else dentro.delete(k) })
      const act = zonas.map(z => z[0]).filter(k => dentro.has(k)).pop() || null
      setZona(act)
    }, { rootMargin: '-38% 0px -48% 0px' })
    zonas.forEach(([k, ref]) => { if (ref.current) { ref.current.dataset.zona = k; io.observe(ref.current) } })
    const ioPortada = new IntersectionObserver(([en]) => setBalonVisible(!en.isIntersecting), { threshold: 0, rootMargin: '-30% 0px 0px 0px' })
    if (portadaRef.current) ioPortada.observe(portadaRef.current)
    return () => { io.disconnect(); ioPortada.disconnect() }
  }, [cargando])
  useEffect(() => {
    const b = document.body, antes = b.style.overflowX
    b.style.overflowX = (window.CSS?.supports?.('overflow-x', 'clip')) ? 'clip' : 'visible'
    return () => { b.style.overflowX = antes }
  }, [])
  const variasCanchas = canchas.length > 1
  const libresSel = libresPorCancha[cancha] || 0
  let guia = null
  if (zona === 'dia') guia = { clave: 'dia', paso: 1, texto: 'Escoge el día que quieres jugar' }
  else if (zona === 'cancha' && variasCanchas) guia = { clave: 'cancha', paso: 2, texto: 'Toca la cancha que quieres' }
  else if (zona === 'hora' || zona === 'cancha') guia = libresSel > 0
    ? { clave: 'hora', paso: variasCanchas ? 3 : 2, texto: 'Toca una hora LIBRE y confirma tu reserva' }
    : { clave: 'hora0', paso: variasCanchas ? 3 : 2, texto: 'Ese día está lleno, prueba otro día' }
  else if (zona === 'flyer') guia = { clave: 'flyer', texto: 'Comparte los horarios en tus redes' }
  else if (zona === 'mundo') guia = { clave: 'mundo', texto: 'Baja despacio y te llevo a la cancha' }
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
        @keyframes gmFlota { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @keyframes gmPatada { 0% { transform: none } 18% { transform: translateY(4px) scale(1.12, .86) } 45% { transform: translateY(-110px) rotate(200deg) } 75% { transform: translateY(0) rotate(360deg) scale(1.08, .9) } 88% { transform: translateY(-16px) rotate(380deg) } 100% { transform: rotate(360deg) } }
        @keyframes gmGuiaEntra { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
        @keyframes gmWebLatido { 0%,100% { box-shadow: 0 0 0 0 rgba(43,212,108,.55) } 50% { box-shadow: 0 0 0 10px rgba(43,212,108,0) } }
        .gmw-sube { animation: gmWebSube .6s ease both }
        .gmw-hora:active { transform: scale(.96) }
      `}</style>

      {/* ── Portada (estilo evento deportivo: foto a pantalla completa, título gigante con el balón en la "O") ── */}
      <header ref={portadaRef} style={{ padding: '10px 10px 0' }}>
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
              EL G<span aria-hidden="true" style={{ display: 'inline-block', width: '.74em', height: '.74em', margin: '0 .015em', verticalAlign: '-.02em', filter: 'drop-shadow(0 12px 18px rgba(0,0,0,.55))' }}><BalonReal/></span>L
            </h1>
            <div style={{ marginTop: 14, fontFamily: FB, fontWeight: 700, letterSpacing: '.34em', fontSize: '.95rem', color: '#e8f5ec', paddingLeft: '.34em' }}>COMPLEJO DEPORTIVO</div>
            <div style={{ marginTop: 6, fontFamily: FB, fontWeight: 600, letterSpacing: '.12em', fontSize: '.82rem', color: C.texto2 }}>{subtituloCanchas(canchas)}</div>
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
        <div ref={pasoDia}><SelectorDia dias={dias} fecha={fecha} onFecha={setFecha}/></div>

        <div ref={pasoCancha}>
        {variasCanchas && <PasoTitulo n={2} texto="Escoge la cancha"/>}
        <div style={{ height: 10 }}/>
        {fotos?.mapa && canchas.length > 0 && (
          <MapaCanchas mapa={fotos.mapa} canchas={canchas} cancha={cancha} onElegir={setCanchaSel} libresPorCancha={libresPorCancha} fotosCancha={fotos.cancha}/>
        )}
        {canchaActual && (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.7rem', textTransform: 'uppercase', lineHeight: 1 }}>{nombreModalidad(canchaActual)}</div>
              <div style={{ color: C.verde2, fontWeight: 800, fontSize: '.95rem', whiteSpace: 'nowrap' }}>{textoPrecioCancha(canchaActual)}</div>
            </div>
            <div style={{ color: C.texto2, fontSize: '.84rem', marginTop: 4 }}>
              {[superficieTxt(canchaActual), canchaActual.incluye, canchaActual.hora_apertura != null ? `Solo de día: ${horarioCancha(canchaActual)}` : ''].filter(Boolean).join(' · ')}
            </div>
          </div>
        )}
        {canchas.length > 1 && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${canchas.length > 3 ? 2 : canchas.length}, 1fr)`, gap: 6, marginTop: 14, background: C.card, border: `1px solid ${C.borde}`, borderRadius: 14, padding: 5 }}>
            {canchas.map(c => {
              const act = c.slug === cancha
              return (
                <button key={c.slug} type="button" onClick={() => setCanchaSel(c.slug)}
                  style={{ height: 46, borderRadius: 10, border: 'none', cursor: 'pointer', background: act ? C.verde : 'transparent', color: act ? '#04100a' : C.texto2, fontFamily: FD, fontWeight: 900, fontSize: '1.15rem', textTransform: 'uppercase' }}>{c.nombre}</button>
              )
            })}
          </div>
        )}
        </div>

        <div ref={pasoHora}>
        <PasoTitulo n={variasCanchas ? 3 : 2} texto="Toca una hora libre"/>
        {cargando && !escenario ? (
          <div style={{ marginTop: 18, color: C.muted, textAlign: 'center' }}>Cargando horarios…</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 14 }}>
            {horas.map(h => {
              const pasada = horaPasada(fecha, h)
              const est0 = pasada ? 'pasada' : slotEstado(reservas, cancha, fecha, h)
              // canchas por bloque: solo se puede empezar si caben las 2 horas seguidas
              const corto = est0 === 'libre' && bloqueSel > 1 && horasSeguidasLibres(reservas, cancha, fecha, horas, h, bloqueSel) < bloqueSel
              const estado = corto ? 'corto' : est0
              const libre = estado === 'libre'
              const rival = libre ? buscaRivalEn(reservas, cancha, fecha, h) : null
              const etiqueta = rival ? '⚔️ Buscan rival' : libre ? (bloqueSel > 1 ? `Libre · ${bloqueSel} h` : 'Libre') : estado === 'pendiente' ? 'Apartado' : estado === 'pasada' ? 'Ya pasó' : estado === 'corto' ? `No alcanzan ${bloqueSel} h` : 'Ocupado'
              const contenido = (
                <>
                  <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.45rem', lineHeight: 1 }}>{fmtHora12(h)}</div>
                  <div style={{ fontSize: '.72rem', fontWeight: 800, marginTop: 4, color: rival ? C.ambar : libre ? C.verde2 : estado === 'pendiente' ? C.ambar : C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{etiqueta}</div>
                </>
              )
              const base = { borderRadius: 14, padding: '12px 4px', textAlign: 'center', border: `1.5px solid ${rival ? C.ambar : libre ? C.verde : C.borde}`, background: rival ? 'rgba(255,192,72,.12)' : libre ? 'rgba(43,212,108,.10)' : C.bg2, color: libre ? C.texto : C.muted, opacity: libre ? 1 : .6, textDecoration: 'none', display: 'block', transition: 'transform .12s' }
              return libre
                ? <button key={h} type="button" className="gmw-hora" onClick={() => setReservando({ cancha, fecha, hora: h, rival })} style={{ ...base, cursor: 'pointer', fontFamily: 'inherit', width: '100%' }}>{contenido}</button>
                : <div key={h} style={base}>{contenido}</div>
            })}
          </div>
        )}
        <div style={{ marginTop: 10, color: C.muted, fontSize: '.82rem' }}>Toca un horario libre para reservarlo. Se confirma por WhatsApp con la cancha.{canchaActual?.permite_rival ? ' ¿Solo tienes tu equipo? Al reservar escoge "Busco rival".' : ''}</div>
        </div>
      </section>

      {/* ── Equipos buscando rival ── */}
      {canchas.some(c => c.permite_rival) && (
        <section style={sec}>
          <div style={{ fontFamily: FB, fontWeight: 800, color: C.ambar, letterSpacing: '.2em', fontSize: '.85rem' }}>¿TIENES EQUIPO Y NO TIENES CON QUIÉN JUGAR?</div>
          <h2 style={{ ...titulo, fontSize: '2.4rem', marginTop: 4 }}>Buscan rival</h2>
          {buscanRival.length === 0 ? (
            <div style={{ marginTop: 14, background: C.card, border: `1px dashed ${C.borde}`, borderRadius: 18, padding: '16px', color: C.texto2, fontSize: '.92rem', lineHeight: 1.5 }}>
              Ahorita ningún equipo está buscando rival. Si solo tienes tu equipo, escoge un horario libre y al reservar toca <b style={{ color: C.ambar }}>⚔️ No, busco rival</b>: tu equipo sale aquí y en el flyer, y el horario sigue libre hasta que aparezca rival.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
              {buscanRival.map(rv => {
                const c = canchas.find(x => x.slug === rv.cancha)
                const n = horasBloque(c)
                const d = new Date(rv.fecha + 'T12:00:00')
                const dia = rv.fecha === todayStr() ? 'Hoy' : d.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')
                return (
                  <button key={rv.id} type="button" onClick={() => setReservando({ cancha: rv.cancha, fecha: rv.fecha, hora: rv.hora, rival: rv })}
                    style={{ width: '100%', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 12, background: `linear-gradient(120deg, rgba(255,192,72,.14), ${C.card})`, border: `1.5px solid ${C.ambar}`, borderRadius: 18, padding: '14px 14px', color: C.texto, textDecoration: 'none' }}>
                    <div style={{ width: 48, height: 48, borderRadius: 14, background: C.ambar, color: '#1a1000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontWeight: 900, fontSize: '1.2rem', flexShrink: 0 }}>VS</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.3rem', textTransform: 'uppercase', lineHeight: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rv.equipo || 'Un equipo'}</div>
                      <div style={{ color: C.texto2, fontSize: '.86rem', marginTop: 4 }}>{nombreModalidad(c)} · {dia.charAt(0).toUpperCase() + dia.slice(1)} · {horaChip(rv.hora, n)}</div>
                    </div>
                    <span style={{ background: C.ambar, color: '#1a1000', borderRadius: 999, padding: '8px 12px', fontFamily: FB, fontWeight: 800, fontSize: '.88rem', whiteSpace: 'nowrap' }}>Jugar</span>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* ── Canchas ── */}
      <section style={sec}>
        <h2 style={{ ...titulo, fontSize: '2.2rem' }}>Nuestras canchas</h2>
        <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          {canchas.map(c => fotos?.cancha?.[claveFoto(c)] ? (
            <button key={c.slug} type="button" onClick={() => { setCanchaSel(c.slug); dispoRef.current?.scrollIntoView({ behavior: 'smooth' }) }}
              style={{ position: 'relative', display: 'block', width: '100%', aspectRatio: '16 / 10', borderRadius: 20, overflow: 'hidden', border: `1px solid ${C.borde}`, padding: 0, cursor: 'pointer', textAlign: 'left', background: C.card }}>
              <img src={fotos.cancha[claveFoto(c)]} alt={c.nombre} loading="lazy" decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}/>
              {fotos.referencia?.includes(claveFoto(c)) && <span style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(0,0,0,.55)', color: 'rgba(255,255,255,.85)', borderRadius: 999, padding: '3px 9px', fontSize: '.66rem', fontWeight: 700 }}>Imagen de referencia</span>}
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(4,14,9,0) 35%, rgba(4,14,9,.92) 100%)' }}/>
              <div style={{ position: 'absolute', left: 16, right: 16, bottom: 14, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, color: C.texto }}>
                <div>
                  <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '2rem', textTransform: 'uppercase', lineHeight: .95 }}>{nombreModalidad(c)}</div>
                  <div style={{ color: C.texto2, fontSize: '.88rem', marginTop: 4 }}>{superficieTxt(c)} · {textoPrecioCancha(c)}{c.incluye ? ` · ${c.incluye}` : ''}{c.hora_apertura != null ? ` · ${horarioCancha(c)}` : ''}</div>
                </div>
                <span style={{ background: C.verde2, color: '#04100a', borderRadius: 999, padding: '8px 12px', fontFamily: FB, fontWeight: 800, fontSize: '.9rem', whiteSpace: 'nowrap' }}>Ver horarios</span>
              </div>
            </button>
          ) : (
            <button key={c.slug} type="button" onClick={() => { setCanchaSel(c.slug); dispoRef.current?.scrollIntoView({ behavior: 'smooth' }) }}
              style={{ display: 'flex', alignItems: 'center', gap: 14, background: `linear-gradient(120deg, ${C.card}, ${C.bg2})`, border: `1px solid ${C.borde}`, borderRadius: 18, padding: '16px 16px', color: C.texto, cursor: 'pointer', textAlign: 'left' }}>
              <div style={{ width: 54, height: 54, borderRadius: 14, background: 'rgba(43,212,108,.14)', border: `1.5px solid ${C.verde}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontWeight: 900, fontSize: '1.9rem', color: C.verde2, flexShrink: 0 }}>{c.deporte === 'voley' ? '🏐' : (numCancha(c) || '⚽')}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.5rem', textTransform: 'uppercase', lineHeight: 1 }}>{nombreModalidad(c)}</div>
                <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 4 }}>{superficieTxt(c)} · {textoPrecioCancha(c)}{c.incluye ? ` · ${c.incluye}` : ''}</div>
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
          <div style={{ color: C.texto2, fontSize: '.92rem', marginTop: 6, lineHeight: 1.45 }}>Escoge el día y descarga una imagen lista para historias con los horarios libres de cada cancha y los equipos que buscan rival.</div>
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

      <BalonGuia visible={balonVisible && !reservando} guia={guia}/>
      {reservando && escenario && (
        <ReservaElGolSheet key={`${reservando.cancha}-${reservando.fecha}-${reservando.hora}`} escenario={escenario} canchas={canchas} reservas={reservas}
          cancha={reservando.cancha} fecha={reservando.fecha} hora={reservando.hora} rival={reservando.rival}
          onCerrar={() => setReservando(null)} onCambio={recargarOcupacion}/>
      )}
    </div>
  )
}
