import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight, Pointer } from 'lucide-react'
import FotoEncuadrada from './FotoEncuadrada'
import { urlMini, alFallarMini } from '../lib/imagenMini'

// ── Portada del inicio: TOP 10 de jugadores con mejor MEDIA ──────────────────────────────────────
// Los 10 jugadores en fila (como la foto de un plantel) con "TOP 10" gigante detrás. Al tocar uno, su foto SUBE y
// se ilumina, los demás se apagan, y abajo sale su media con TODO lo que la forma (cada cosa con su porcentaje),
// y el botón para ver su perfil. En el celular la fila se desliza con el dedo.
// Los datos vienen ya listos en site_config.portada_inicio.top10 (ver lib/topMedia.js): no hace consultas.

const VERDE = '#b6f23a', VERDE2 = '#6fcf3d', FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
const HEX = 'polygon(25% 3%, 75% 3%, 100% 50%, 75% 97%, 25% 97%, 0% 50%)'
const corto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1]}` : p[0] || '' }
const colorMedia = m => (m >= 85 ? '#f5c84b' : m >= 75 ? VERDE : '#7fd3ff')

const CSS = `
@keyframes gtEntra { from { opacity: 0; transform: translateY(30px) } to { opacity: 1; transform: none } }
@keyframes gtPanel { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
@keyframes gtLlena { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes gtAro { 0% { box-shadow: 0 0 0 0 ${VERDE}aa } 100% { box-shadow: 0 0 0 14px ${VERDE}00 } }
@keyframes gtMano { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-4px) } }
.gt-fila::-webkit-scrollbar { display: none }
.gt-carta { transition: transform .35s cubic-bezier(.2,.8,.2,1), filter .3s ease, opacity .3s ease }
.gt-carta:hover .gt-foto { box-shadow: 0 0 0 2px ${VERDE}aa, 0 14px 30px -10px #000 }
.gt-carta:focus-visible { outline: 3px solid ${VERDE}; outline-offset: 4px; border-radius: 14px }
@media (prefers-reduced-motion: reduce) { .gt-mueve { animation: none !important } }
`

function Escudo({ url, nombre, size = 22 }) {
  if (!url) return null
  return (
    <span style={{ width: size, height: size, borderRadius: 6, background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
      <img src={urlMini(url, size * 2)} onError={alFallarMini} alt={nombre || ''} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 2 }}/>
    </span>
  )
}

// Una carta del plantel
function Carta({ j, sel, hayElegido, onClick, ancho, alto, i }) {
  const elegido = sel === j.id
  const c = colorMedia(j.media)
  return (
    <button type="button" onClick={onClick} className="gt-carta" aria-pressed={elegido} aria-label={`#${j.puesto} ${j.nombre}, media ${j.media}. Ver sus números`}
      style={{ position: 'relative', flex: '0 0 auto', width: ancho, padding: 0, border: 'none', background: 'none', cursor: 'pointer', scrollSnapAlign: 'center', fontFamily: 'inherit', color: '#fff',
        transform: elegido ? 'translateY(-20px) scale(1.08)' : 'none', zIndex: elegido ? 3 : 1,
        filter: hayElegido && !elegido ? 'grayscale(.55) brightness(.55)' : 'none',
        animation: `gtEntra .6s cubic-bezier(.2,.8,.2,1) ${.05 * i}s both` }}>
      <span className="gt-foto" style={{ position: 'relative', display: 'block', width: ancho, height: alto, borderRadius: 14, overflow: 'hidden', background: '#1a1d1a',
        boxShadow: elegido ? `0 0 0 3px ${VERDE}, 0 0 34px ${VERDE}88, 0 20px 40px -10px #000` : '0 12px 28px -12px #000', transition: 'box-shadow .3s ease',
        animation: !hayElegido && j.puesto === 1 ? 'gtAro 1.8s ease-out 1.2s 3' : 'none' }}>
        {j.foto
          ? <FotoEncuadrada url={j.foto} alt={j.nombre} ancho={ancho} alto={alto} caraAlto={0.36} ojosY={0.34}/>
          : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontSize: ancho * .42, color: '#3d4a3f' }}>{String(j.nombre).split(/\s+/).slice(0, 2).map(x => x[0]).join('')}</span>}
        {/* Degradado de abajo (se funde con el fondo, como un plantel) */}
        <span aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '55%', background: 'linear-gradient(180deg, transparent, rgba(8,9,8,.92))' }}/>
        {/* Puesto */}
        <span style={{ position: 'absolute', top: 6, left: 6, minWidth: 26, height: 22, padding: '2px 6px 0', borderRadius: 7, boxSizing: 'border-box', fontFamily: FD, fontSize: '1rem', lineHeight: 1.1, textAlign: 'center',
          color: j.puesto === 1 ? '#1a1200' : '#0b1a00', background: j.puesto === 1 ? 'linear-gradient(180deg,#fff1c1,#f5c84b)' : VERDE }}>#{j.puesto}</span>
        {/* Media */}
        <span style={{ position: 'absolute', left: 0, right: 0, bottom: 6, textAlign: 'center' }}>
          <span style={{ fontFamily: FD, fontSize: ancho > 100 ? '2.1rem' : '1.8rem', lineHeight: .9, color: c, textShadow: '0 2px 10px #000' }}>{j.media}</span>
          <span style={{ display: 'block', fontSize: '.55rem', fontWeight: 800, letterSpacing: '.16em', color: 'rgba(255,255,255,.75)' }}>MEDIA</span>
        </span>
      </span>
      <span style={{ display: 'block', marginTop: 7, fontSize: ancho > 100 ? '.8rem' : '.74rem', fontWeight: 800, lineHeight: 1.15, color: elegido ? VERDE : '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{corto(j.nombre)}</span>
    </button>
  )
}

// El panel con el por qué de la media
function Detalle({ j, onCerrar, onPerfil }) {
  const c = colorMedia(j.media)
  const quienes = j.tipo === 'arquero' ? 'arqueros' : 'jugadores de campo'
  const fuerte = [...j.partes].sort((a, b) => b.p * b.peso - a.p * a.peso)[0]   // lo que más aporta a su media
  return (
    <div key={j.id} style={{ position: 'relative', margin: '6px auto 0', maxWidth: 560, textAlign: 'left', borderRadius: 20, padding: 1, animation: 'gtPanel .4s cubic-bezier(.2,.8,.2,1) both',
      background: `linear-gradient(150deg, ${VERDE}aa, rgba(255,255,255,.08) 40%, rgba(255,255,255,.04) 70%, ${VERDE}55)` }}>
      <div style={{ borderRadius: 19, padding: '16px 16px 14px', background: 'rgba(12,14,12,.9)', WebkitBackdropFilter: 'blur(12px)', backdropFilter: 'blur(12px)' }}>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ position: 'absolute', top: 10, right: 10, width: 36, height: 36, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.1)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <X size={18}/>
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingRight: 36 }}>
          <span style={{ width: 76, height: 76, flexShrink: 0, clipPath: HEX, WebkitClipPath: HEX, background: `linear-gradient(160deg, #ffffffcc, ${c})`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#111' }}>
            <span style={{ fontFamily: FD, fontSize: '2.5rem', lineHeight: .85, paddingTop: 4 }}>{j.media}</span>
            <span style={{ fontSize: '.56rem', fontWeight: 900, letterSpacing: '.14em' }}>MEDIA</span>
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.14em', color: VERDE }}>#{j.puesto} DEL TOP 10</div>
            <div style={{ fontSize: '1.22rem', fontWeight: 900, lineHeight: 1.15, marginTop: 2 }}>{j.nombre}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4, fontSize: '.82rem', color: 'rgba(255,255,255,.7)' }}>
              {j.equipo && <><Escudo url={j.equipo.logo_url} nombre={j.equipo.name} size={18}/><span>{j.equipo.name}</span><span>·</span></>}
              <span>{j.tipo === 'arquero' ? 'Arquero' : 'Jugador de campo'}</span><span>·</span><span>{j.pj} partidos</span>
            </div>
          </div>
        </div>
        <div style={{ marginTop: 12, fontSize: '.88rem', color: 'rgba(255,255,255,.8)', lineHeight: 1.4 }}>
          Es mejor que el <b style={{ color: c }}>{j.superaA}%</b> de los {quienes} de Golmebol.{fuerte ? <> Lo que más lo sube: <b style={{ color: '#fff' }}>{fuerte.nombre.toLowerCase()}</b>.</> : null}
        </div>
        {/* Lo que forma su media */}
        <div style={{ fontSize: '.68rem', fontWeight: 800, letterSpacing: '.14em', color: 'rgba(255,255,255,.5)', margin: '14px 0 8px' }}>ASÍ SE FORMA SU MEDIA</div>
        <div style={{ display: 'grid', gap: 9 }}>
          {j.partes.map((p, k) => (
            <div key={p.k}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, fontSize: '.84rem' }}>
                <span style={{ fontWeight: 700, minWidth: 0 }}>{p.nombre} <span style={{ color: 'rgba(255,255,255,.6)', fontWeight: 600 }}>· {p.texto}</span></span>
                <span style={{ fontFamily: FD, fontSize: '1.15rem', color: p.p >= 80 ? VERDE : '#fff', flexShrink: 0 }}>{p.p}%</span>
              </div>
              <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,.08)', overflow: 'hidden', marginTop: 4 }}>
                <div className="gt-mueve" style={{ width: `${Math.max(2, p.p)}%`, height: '100%', borderRadius: 99, transformOrigin: 'left', background: p.p >= 80 ? `linear-gradient(90deg, ${VERDE2}, ${VERDE})` : 'linear-gradient(90deg, #3f7f2a, #7fbf4a)', animation: `gtLlena .8s cubic-bezier(.2,.8,.2,1) ${.08 * k}s both` }}/>
              </div>
              <div style={{ fontSize: '.68rem', color: 'rgba(255,255,255,.45)', marginTop: 2 }}>Mejor que el {p.p}% · vale el {p.peso}% de la media</div>
            </div>
          ))}
        </div>
        <button type="button" onClick={onPerfil}
          style={{ width: '100%', marginTop: 14, minHeight: 46, borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 900, fontSize: '.92rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#0b1a00', background: `linear-gradient(180deg, ${VERDE}, ${VERDE2})` }}>
          Ver perfil de {corto(j.nombre)} <ArrowRight size={17}/>
        </button>
      </div>
    </div>
  )
}

export default function PortadaTop10({ jugadores }) {
  const navigate = useNavigate()
  const [sel, setSel] = useState(null)
  const [ancho, setAncho] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 390))
  const fila = useRef(null)
  useEffect(() => {
    const r = () => setAncho(window.innerWidth)
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])
  const grande = ancho >= 900
  const W = grande ? 104 : 88, H = grande ? 150 : 124
  const elegido = jugadores.find(j => j.id === sel) || null

  // Al elegir, la carta queda centrada en la fila (celular)
  const elegir = (j, el) => {
    setSel(s => (s === j.id ? null : j.id))
    if (!grande && el && fila.current) {
      const f = fila.current, x = el.offsetLeft - (f.clientWidth - el.offsetWidth) / 2
      f.scrollTo({ left: x, behavior: 'smooth' })
    }
  }

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 1120, margin: '0 auto', textAlign: 'center' }}>
      <style>{CSS}</style>
      <div style={{ fontSize: '.72rem', fontWeight: 800, letterSpacing: '.22em', color: VERDE }}>LOS MEJORES DE GOLMEBOL</div>
      {/* TOP 10 gigante, detrás de los jugadores */}
      <div style={{ position: 'relative', marginTop: 4 }}>
        <div aria-hidden="true" style={{ fontFamily: FD, fontSize: grande ? '13rem' : 'clamp(6.5rem, 34vw, 9rem)', lineHeight: .8, letterSpacing: '.02em', userSelect: 'none',
          background: `linear-gradient(180deg, ${VERDE} 20%, ${VERDE2} 60%, rgba(111,207,61,.15) 100%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
          filter: `drop-shadow(0 0 30px ${VERDE}33)` }}>TOP 10</div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: grande ? -18 : -10, fontSize: grande ? '.95rem' : '.78rem', fontWeight: 700, color: 'rgba(255,255,255,.75)' }}>con la mejor media de la plataforma</div>
      </div>

      {/* El plantel */}
      <div style={{ position: 'relative', marginTop: grande ? 34 : 26 }}>
        {/* Franja verde detrás de los jugadores */}
        <span aria-hidden="true" style={{ position: 'absolute', left: grande ? '4%' : 0, right: grande ? '4%' : 0, top: '24%', height: '42%', background: `linear-gradient(90deg, transparent, ${VERDE}55 18%, ${VERDE}77 50%, ${VERDE}55 82%, transparent)`, filter: 'blur(1px)' }}/>
        <div ref={fila} className="gt-fila"
          style={{ position: 'relative', display: 'flex', gap: grande ? 8 : 10, justifyContent: grande ? 'center' : 'flex-start', overflowX: grande ? 'visible' : 'auto', scrollSnapType: grande ? 'none' : 'x proximity',
            padding: `26px ${grande ? 0 : 16}px 6px`, margin: grande ? 0 : '0 -16px', scrollbarWidth: 'none',
            WebkitMaskImage: grande ? 'none' : 'linear-gradient(90deg, transparent, #000 16px, #000 calc(100% - 16px), transparent)', maskImage: grande ? 'none' : 'linear-gradient(90deg, transparent, #000 16px, #000 calc(100% - 16px), transparent)' }}>
          {jugadores.map((j, i) => (
            <Carta key={j.id} j={j} i={i} sel={sel} hayElegido={!!elegido} ancho={W} alto={H} onClick={e => elegir(j, e.currentTarget)}/>
          ))}
        </div>
      </div>

      {elegido
        ? <Detalle j={elegido} onCerrar={() => setSel(null)} onPerfil={() => navigate(`/j/${elegido.id}`)}/>
        : (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8, padding: '7px 14px', borderRadius: 999, background: 'rgba(0,0,0,.45)', border: '1px solid rgba(255,255,255,.12)', fontSize: '.8rem', fontWeight: 700, color: 'rgba(255,255,255,.85)' }}>
            <Pointer size={16} color={VERDE} className="gt-mueve" style={{ animation: 'gtMano 1.4s ease-in-out infinite' }}/>
            Toca un jugador para ver por qué tiene esa media{grande ? '' : ' · desliza →'}
          </div>
        )}
    </div>
  )
}
