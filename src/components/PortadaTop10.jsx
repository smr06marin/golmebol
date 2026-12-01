import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight } from 'lucide-react'
import FotoEncuadrada from './FotoEncuadrada'
import { urlMini, alFallarMini } from '../lib/imagenMini'

// ── Portada del inicio: TOP 10 de jugadores con mejor MEDIA (estilo "foto de plantel") ─────────────
// Inspirada en las portadas de clubes: el título "TOP 10" en verde y, encima de la parte de abajo del título, los
// 10 jugadores en UNA sola franja continua (sin tarjetas separadas). Las fotos aparecen suavemente desde arriba
// (dejan ver el título y la luz verde de atrás) y se funden con el fondo abajo, donde va solo lo justo: el puesto,
// la media y el nombre. Al tocar un jugador su foto sube, los demás se apagan y abajo sale TODO lo que forma su
// media. En el celular la franja se desliza con el dedo.
// Los datos vienen ya listos en site_config.portada_inicio.top10 (ver lib/topMedia.js): no hace consultas.

const LIMA = '#c8f53c', LIMA2 = '#8fd13a'
const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
const corto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0] || '' }
const nombreCorto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1]}` : p[0] || '' }

const CSS = `
@keyframes gtEntra { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }
@keyframes gtPanel { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
@keyframes gtLlena { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes gtLuz { 0%,100% { opacity: .75 } 50% { opacity: 1 } }
.gt-fila::-webkit-scrollbar { display: none }
.gt-col { transition: transform .4s cubic-bezier(.2,.8,.2,1), filter .35s ease }
.gt-col:focus-visible { outline: 2px solid ${LIMA}; outline-offset: -2px }
@media (hover: hover) { .gt-col:hover { filter: brightness(1.12) !important } }
@media (prefers-reduced-motion: reduce) { .gt-mueve { animation: none !important } }
`

function Escudo({ url, nombre, size = 20 }) {
  if (!url) return null
  return (
    <span style={{ width: size, height: size, borderRadius: 5, background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
      <img src={urlMini(url, size * 2)} onError={alFallarMini} alt={nombre || ''} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 2 }}/>
    </span>
  )
}

// Una columna de la franja (un jugador)
function Columna({ j, i, sel, hayElegido, ancho, alto, onClick }) {
  const elegido = sel === j.id
  // La foto aparece desde arriba (deja ver el título y la luz) y se funde con el fondo abajo
  const mascara = 'linear-gradient(180deg, transparent 0%, #000 24%, #000 58%, transparent 100%)'
  return (
    <button type="button" onClick={onClick} className="gt-col" aria-pressed={elegido} aria-label={`Puesto ${j.puesto}: ${j.nombre}, media ${j.media}. Ver sus números`}
      style={{ position: 'relative', flex: '0 0 auto', width: ancho, height: alto + 56, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', color: '#fff',
        scrollSnapAlign: 'start', transform: elegido ? 'translateY(-12px)' : 'none', zIndex: elegido ? 2 : 1,
        filter: hayElegido && !elegido ? 'grayscale(.7) brightness(.42)' : 'none',
        animation: `gtEntra .7s cubic-bezier(.2,.8,.2,1) ${.06 * i}s both` }}>
      <span style={{ position: 'absolute', left: 0, top: 0, width: ancho, height: alto, WebkitMaskImage: mascara, maskImage: mascara }}>
        {j.foto
          ? <FotoEncuadrada url={j.foto} alt={j.nombre} ancho={ancho} alto={alto} caraAlto={0.3} ojosY={0.42}/>
          : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1a1f26', fontFamily: FD, fontSize: ancho * .4, color: '#39414d' }}>{String(j.nombre).split(/\s+/).slice(0, 2).map(x => x[0]).join('')}</span>}
      </span>
      {/* Línea de luz del elegido */}
      {elegido && <span aria-hidden="true" style={{ position: 'absolute', left: '12%', right: '12%', top: alto - 6, height: 2, borderRadius: 2, background: LIMA, boxShadow: `0 0 14px ${LIMA}` }}/>}
      {/* Pie: puesto, media y nombre (sobre la parte ya oscura, nunca encima de la cara) */}
      <span style={{ position: 'absolute', left: 0, right: 0, top: alto - 30, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
          <span style={{ fontFamily: FD, fontSize: '.95rem', color: j.puesto === 1 ? '#f2cf6b' : 'rgba(255,255,255,.45)', letterSpacing: '.04em' }}>{String(j.puesto).padStart(2, '0')}</span>
          <span style={{ fontFamily: FD, fontSize: ancho > 95 ? '2rem' : '1.7rem', lineHeight: 1, color: elegido ? LIMA : '#fff' }}>{j.media}</span>
        </span>
        <span style={{ maxWidth: ancho - 8, marginTop: 4, fontSize: ancho > 95 ? '.72rem' : '.66rem', fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: elegido ? LIMA : 'rgba(255,255,255,.78)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {corto(j.nombre)}
        </span>
      </span>
    </button>
  )
}

// El panel con el por qué de la media
function Detalle({ j, onCerrar, onPerfil }) {
  const quienes = j.tipo === 'arquero' ? 'arqueros' : 'jugadores de campo'
  const fuerte = [...j.partes].sort((a, b) => b.p * b.peso - a.p * a.peso)[0]   // lo que más aporta a su media
  return (
    <div key={j.id} style={{ position: 'relative', margin: '18px auto 0', maxWidth: 560, textAlign: 'left', padding: '18px 18px 16px', borderRadius: 18,
      background: 'linear-gradient(180deg, rgba(22,27,34,.92), rgba(13,16,21,.94))', border: '1px solid rgba(255,255,255,.09)', borderTop: `2px solid ${LIMA}`,
      WebkitBackdropFilter: 'blur(10px)', backdropFilter: 'blur(10px)', animation: 'gtPanel .4s cubic-bezier(.2,.8,.2,1) both' }}>
      <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ position: 'absolute', top: 12, right: 12, width: 36, height: 36, borderRadius: '50%', border: '1px solid rgba(255,255,255,.14)', background: 'transparent', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <X size={18}/>
      </button>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, paddingRight: 40 }}>
        <div style={{ flexShrink: 0, textAlign: 'center' }}>
          <div style={{ fontFamily: FD, fontSize: '3.6rem', lineHeight: .82, color: LIMA }}>{j.media}</div>
          <div style={{ fontSize: '.6rem', fontWeight: 800, letterSpacing: '.22em', color: 'rgba(255,255,255,.55)', marginTop: 4 }}>MEDIA</div>
        </div>
        <div style={{ minWidth: 0, paddingBottom: 2 }}>
          <div style={{ fontSize: '.66rem', fontWeight: 800, letterSpacing: '.2em', color: 'rgba(255,255,255,.5)' }}>PUESTO {String(j.puesto).padStart(2, '0')} · TOP 10</div>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, lineHeight: 1.15, marginTop: 3 }}>{j.nombre}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4, fontSize: '.8rem', color: 'rgba(255,255,255,.62)' }}>
            {j.equipo && <><Escudo url={j.equipo.logo_url} nombre={j.equipo.name}/><span>{j.equipo.name}</span><span>·</span></>}
            <span>{j.tipo === 'arquero' ? 'Arquero' : 'Jugador de campo'}</span><span>·</span><span>{j.pj} partidos</span>
          </div>
        </div>
      </div>
      <div style={{ height: 1, background: 'rgba(255,255,255,.08)', margin: '14px 0 12px' }}/>
      <div style={{ fontSize: '.86rem', color: 'rgba(255,255,255,.78)', lineHeight: 1.45 }}>
        Mejor que el <b style={{ color: LIMA }}>{j.superaA}%</b> de los {quienes} de Golmebol.{fuerte ? <> Lo que más le suma: <b style={{ color: '#fff' }}>{fuerte.nombre.toLowerCase()}</b>.</> : null}
      </div>
      <div style={{ fontSize: '.62rem', fontWeight: 800, letterSpacing: '.2em', color: 'rgba(255,255,255,.45)', margin: '16px 0 10px' }}>ASÍ SE FORMA SU MEDIA</div>
      <div style={{ display: 'grid', gap: 11 }}>
        {j.partes.map((p, k) => (
          <div key={p.k}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, fontSize: '.84rem' }}>
              <span style={{ fontWeight: 700, minWidth: 0 }}>{p.nombre} <span style={{ color: 'rgba(255,255,255,.5)', fontWeight: 500 }}>· {p.texto}</span></span>
              <span style={{ fontFamily: FD, fontSize: '1.15rem', color: p.p >= 80 ? LIMA : 'rgba(255,255,255,.85)', flexShrink: 0 }}>{p.p}%</span>
            </div>
            <div style={{ height: 4, borderRadius: 99, background: 'rgba(255,255,255,.07)', overflow: 'hidden', marginTop: 5 }}>
              <div className="gt-mueve" style={{ width: `${Math.max(2, p.p)}%`, height: '100%', borderRadius: 99, transformOrigin: 'left', background: p.p >= 80 ? LIMA : LIMA2, opacity: p.p >= 80 ? 1 : .7, animation: `gtLlena .8s cubic-bezier(.2,.8,.2,1) ${.07 * k}s both` }}/>
            </div>
            <div style={{ fontSize: '.66rem', color: 'rgba(255,255,255,.4)', marginTop: 3 }}>Mejor que el {p.p}% · vale el {p.peso}% de la media</div>
          </div>
        ))}
      </div>
      <button type="button" onClick={onPerfil}
        style={{ width: '100%', marginTop: 16, minHeight: 46, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800, fontSize: '.84rem', letterSpacing: '.08em', textTransform: 'uppercase',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#10160a', background: LIMA }}>
        Ver perfil de {nombreCorto(j.nombre)} <ArrowRight size={16}/>
      </button>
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
  // Celular: se ven 5 jugadores a lo ancho y se desliza para ver los otros 5. Computador: los 10 en fila.
  const W = grande ? 106 : Math.floor(ancho / 5), H = grande ? 210 : Math.round(Math.floor(ancho / 5) * 2.15)
  const elegido = jugadores.find(j => j.id === sel) || null

  const elegir = (j, el) => {
    setSel(s => (s === j.id ? null : j.id))
    if (!grande && el && fila.current) {
      const f = fila.current
      f.scrollTo({ left: Math.max(0, el.offsetLeft - (f.clientWidth - el.offsetWidth) / 2), behavior: 'smooth' })
    }
  }

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 1120, margin: '0 auto', textAlign: 'center' }}>
      <style>{CSS}</style>

      {/* Arco de luz detrás (como el estadio de fondo) */}
      <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: grande ? -40 : -24, width: grande ? 760 : 520, height: grande ? 760 : 520, transform: 'translateX(-50%)', borderRadius: '50%',
        background: 'radial-gradient(circle at 50% 50%, rgba(255,255,255,.07), rgba(255,255,255,.02) 55%, transparent 70%)', border: '1px solid rgba(255,255,255,.05)', pointerEvents: 'none' }}/>

      <div style={{ position: 'relative', fontSize: '.66rem', fontWeight: 700, letterSpacing: '.32em', color: 'rgba(255,255,255,.82)' }}>LOS MEJORES DE GOLMEBOL</div>
      {/* Título: los jugadores tapan su parte de abajo */}
      <div aria-hidden="true" style={{ position: 'relative', fontFamily: FD, fontSize: grande ? '9.5rem' : 'clamp(5rem, 27vw, 7.2rem)', lineHeight: .82, letterSpacing: '.03em', color: LIMA, marginTop: 6,
        textShadow: `0 0 40px ${LIMA}33`, userSelect: 'none' }}>TOP 10</div>
      <h2 style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Top 10 de jugadores con la mejor media de Golmebol</h2>

      {/* La franja de jugadores */}
      <div style={{ position: 'relative', marginTop: grande ? -62 : -40 }}>
        {/* Luz verde detrás de las cabezas */}
        <span aria-hidden="true" className="gt-mueve" style={{ position: 'absolute', left: grande ? '6%' : 0, right: grande ? '6%' : 0, top: '8%', height: '34%',
          background: `linear-gradient(90deg, transparent, ${LIMA}40 15%, ${LIMA}66 50%, ${LIMA}40 85%, transparent)`, animation: 'gtLuz 4s ease-in-out infinite' }}/>
        <div ref={fila} className="gt-fila"
          style={{ position: 'relative', display: 'flex', justifyContent: grande ? 'center' : 'flex-start', overflowX: grande ? 'visible' : 'auto', scrollSnapType: grande ? 'none' : 'x mandatory',
            margin: grande ? 0 : '0 -16px', paddingTop: 14, scrollbarWidth: 'none' }}>
          {jugadores.map((j, i) => (
            <Columna key={j.id} j={j} i={i} sel={sel} hayElegido={!!elegido} ancho={W} alto={H} onClick={e => elegir(j, e.currentTarget)}/>
          ))}
        </div>
      </div>

      {elegido
        ? <Detalle j={elegido} onCerrar={() => setSel(null)} onPerfil={() => navigate(`/j/${elegido.id}`)}/>
        : (
          <div style={{ marginTop: 10, fontSize: '.72rem', fontWeight: 600, letterSpacing: '.12em', textTransform: 'uppercase', color: 'rgba(255,255,255,.55)' }}>
            Toca un jugador para ver sus números{grande ? '' : <span style={{ color: LIMA }}> · Desliza ›</span>}
          </div>
        )}
    </div>
  )
}

