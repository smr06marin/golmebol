import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight } from 'lucide-react'
import FotoEncuadrada from './FotoEncuadrada'
import { urlMini, alFallarMini } from '../lib/imagenMini'
import { vibrar } from '../lib/efectos'

// ── Portada del inicio: TOP 10 de JUGADORES, ARQUEROS y EQUIPOS (estilo "foto de plantel") ────────────
// Arriba un menú (Jugadores · Arqueros · Equipos): al TOCAR una opción cambia la lista, con una línea verde que se
// desliza hasta la opción elegida. Debajo, los 10 en UNA sola franja continua: las fotos (o escudos) aparecen suaves
// desde arriba y se funden con el fondo abajo, donde va solo el puesto, la media y el nombre. En el celular se ven
// 5 a lo ancho y la franja se desliza con el dedo para ver los otros 5. Al tocar a uno, su foto sube, los demás se
// apagan y se abre una VENTANA EMERGENTE encima de todo (no agranda la página) con TODO lo que forma su media.
// Los datos vienen ya listos en site_config.portada_inicio.top10 (ver lib/topMedia.js): no hace consultas.

const LIMA = '#c8f53c', LIMA2 = '#8fd13a', ORO = '#f2cf6b'
const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
const FG = "'Big Shoulders Display', 'Bebas Neue', Impact, sans-serif"   // destacados
const corto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0] || '' }
const nombreCorto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1]}` : p[0] || '' }
const iniciales = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase()
const dosCifras = n => String(n).padStart(2, '0')

const CATEGORIAS = [
  { id: 'jugadores', titulo: 'Jugadores', quienes: 'jugadores de campo' },
  { id: 'arqueros',  titulo: 'Arqueros',  quienes: 'arqueros' },
  { id: 'equipos',   titulo: 'Equipos',   quienes: 'equipos' },
]

const CSS = `
@keyframes gtEntra { from { opacity: 0; transform: translateY(22px) } to { opacity: 1; transform: none } }
@keyframes gtPanel { from { opacity: 0; transform: translateY(24px) scale(.97) } to { opacity: 1; transform: none } }
@keyframes gtFondo { from { opacity: 0 } to { opacity: 1 } }
.gt-modal::-webkit-scrollbar { display: none }
@keyframes gtLlena { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes gtLuz { 0%,100% { opacity: .75 } 50% { opacity: 1 } }
@keyframes gtBarrido { 0% { transform: translateX(-120%) skewX(-20deg); opacity: .95 } 100% { transform: translateX(420%) skewX(-20deg); opacity: .6 } }
@keyframes gtDestello { 0% { opacity: .9 } 100% { opacity: 0 } }
.gt-fila::-webkit-scrollbar { display: none }
.gt-col { transition: transform .4s cubic-bezier(.2,.8,.2,1), filter .35s ease; -webkit-tap-highlight-color: transparent }
.gt-col:focus-visible, .gt-tab:focus-visible { outline: 2px solid ${LIMA}; outline-offset: 2px }
.gt-tab { -webkit-tap-highlight-color: transparent; transition: color .25s ease }
@media (hover: hover) { .gt-col:hover { filter: brightness(1.12) !important } .gt-tab:hover { color: #fff !important } }
@media (prefers-reduced-motion: reduce) { .gt-mueve { animation: none !important } }
`

function Escudo({ url, nombre, size }) {
  return (
    <span style={{ width: size, height: size, borderRadius: Math.round(size * .22), background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0, boxShadow: '0 8px 20px -8px #000' }}>
      {url
        ? <img src={urlMini(url, Math.max(64, size * 2))} onError={alFallarMini} alt={nombre || ''} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: Math.round(size * .1) }}/>
        : <span style={{ fontWeight: 900, fontSize: size * .34, color: '#333' }}>{iniciales(nombre)}</span>}
    </span>
  )
}

// Una columna de la franja (un jugador, arquero o equipo)
function Columna({ j, i, elegido, hayElegido, ancho, alto, onClick }) {
  const mascara = 'linear-gradient(180deg, transparent 0%, #000 24%, #000 58%, transparent 100%)'
  const esEquipo = j.tipo === 'equipo'
  return (
    <button type="button" onClick={e => { vibrar(10); onClick(e) }} className="gt-col" aria-pressed={elegido} aria-label={`Puesto ${j.puesto}: ${j.nombre}, media ${j.media}. Ver sus números`}
      onPointerMove={e => { if (e.pointerType !== 'mouse') return; const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - .5) * 18}deg`); e.currentTarget.style.setProperty('--rx', `${-((e.clientY - r.top) / r.height - .5) * 12}deg`) }}
      onPointerLeave={e => { e.currentTarget.style.setProperty('--rx', '0deg'); e.currentTarget.style.setProperty('--ry', '0deg') }}
      style={{ position: 'relative', flex: '0 0 auto', width: ancho, height: alto + 56, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', color: '#fff',
        scrollSnapAlign: 'start', transform: elegido ? 'translateY(-12px)' : 'none', zIndex: elegido ? 2 : 1,
        filter: hayElegido && !elegido ? 'grayscale(.7) brightness(.42)' : 'none',
        animation: `gtEntra .6s cubic-bezier(.2,.8,.2,1) ${.05 * i}s both` }}>
      <span style={{ position: 'absolute', left: 0, top: 0, width: ancho, height: alto, WebkitMaskImage: mascara, maskImage: mascara, transform: 'perspective(500px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))', transition: 'transform .18s ease-out' }}>
        {esEquipo
          ? <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', paddingBottom: alto * .14, background: 'linear-gradient(180deg, #232a35, #151a21)' }}><Escudo url={j.escudo} nombre={j.nombre} size={Math.round(ancho * .7)}/></span>
          : j.foto
            ? <FotoEncuadrada url={j.foto} alt={j.nombre} ancho={ancho} alto={alto} caraAlto={0.3} ojosY={0.42} foco={j.foco} detectar={false}/>
            : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1a1f26', fontFamily: FD, fontSize: ancho * .4, color: '#39414d' }}>{iniciales(j.nombre)}</span>}
      </span>
      {elegido && <span aria-hidden="true" style={{ position: 'absolute', left: '12%', right: '12%', top: alto - 6, height: 2, borderRadius: 2, background: LIMA, boxShadow: `0 0 14px ${LIMA}` }}/>}
      {elegido && <span aria-hidden="true" className="gt-mueve" style={{ position: 'absolute', inset: 0, height: alto, background: `radial-gradient(60% 50% at 50% 40%, ${LIMA}66, transparent 70%)`, pointerEvents: 'none', animation: 'gtDestello .6s ease-out both' }}/>}
      <span style={{ position: 'absolute', left: 0, right: 0, top: alto - 30, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
          <span style={{ fontFamily: FD, fontSize: '.95rem', color: j.puesto === 1 ? ORO : 'rgba(255,255,255,.45)', letterSpacing: '.04em' }}>{dosCifras(j.puesto)}</span>
          <span style={{ fontFamily: FG, fontWeight: 900, fontSize: ancho > 95 ? '2.1rem' : '1.8rem', lineHeight: 1, color: elegido ? LIMA : '#fff' }}>{j.media}</span>
        </span>
        <span style={{ maxWidth: ancho - 8, marginTop: 4, fontSize: ancho > 95 ? '.72rem' : '.64rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: elegido ? LIMA : 'rgba(255,255,255,.78)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {esEquipo ? j.nombre : corto(j.nombre)}
        </span>
      </span>
    </button>
  )
}

// La ventana emergente con el por qué de la media (encima de todo; se cierra con la X, tocando afuera o con Esc)
function Detalle({ j, quienes, onCerrar, onVer }) {
  const esEquipo = j.tipo === 'equipo'
  const fuerte = [...j.partes].sort((a, b) => b.p * b.peso - a.p * a.peso)[0]   // lo que más aporta a su media
  const cerrarRef = useRef(onCerrar)
  useEffect(() => { cerrarRef.current = onCerrar })
  useEffect(() => {
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const k = e => { if (e.key === 'Escape') cerrarRef.current() }
    window.addEventListener('keydown', k)
    return () => { document.body.style.overflow = antes; window.removeEventListener('keydown', k) }
  }, [])
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${j.nombre}: media ${j.media}`} onClick={onCerrar}
      style={{ position: 'fixed', inset: 0, zIndex: 1500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom))',
        background: 'rgba(4,6,8,.74)', WebkitBackdropFilter: 'blur(6px)', backdropFilter: 'blur(6px)', animation: 'gtFondo .25s ease both', color: '#fff', fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}>
    <div className="gt-modal" onClick={e => e.stopPropagation()} style={{ position: 'relative', width: '100%', maxWidth: 480, maxHeight: '100%', overflowY: 'auto', scrollbarWidth: 'none', textAlign: 'left', padding: '20px 18px 16px', borderRadius: 20,
      background: 'linear-gradient(180deg, #161c25, #0e1217)', border: '1px solid rgba(255,255,255,.1)', borderTop: `2px solid ${LIMA}`, boxShadow: `0 30px 80px -20px #000, 0 0 50px -24px ${LIMA}66`,
      animation: 'gtPanel .4s cubic-bezier(.2,.8,.2,1) both' }}>
      <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ position: 'absolute', top: 12, right: 12, width: 40, height: 40, borderRadius: '50%', border: '1px solid rgba(255,255,255,.18)', background: 'rgba(255,255,255,.08)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <X size={20}/>
      </button>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, paddingRight: 40 }}>
        <div style={{ flexShrink: 0, textAlign: 'center' }}>
          <div style={{ fontFamily: FG, fontWeight: 900, fontSize: '3.8rem', lineHeight: .82, color: LIMA }}>{j.media}</div>
          <div style={{ fontSize: '.6rem', fontWeight: 800, letterSpacing: '.22em', color: 'rgba(255,255,255,.55)', marginTop: 4 }}>MEDIA</div>
        </div>
        {esEquipo && <Escudo url={j.escudo} nombre={j.nombre} size={52}/>}
        <div style={{ minWidth: 0, paddingBottom: 2 }}>
          <div style={{ fontSize: '.64rem', fontWeight: 800, letterSpacing: '.18em', color: 'rgba(255,255,255,.5)' }}>PUESTO {dosCifras(j.puesto)} · TOP 10 {esEquipo ? 'EQUIPOS' : j.tipo === 'arquero' ? 'ARQUEROS' : 'JUGADORES'}</div>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, lineHeight: 1.15, marginTop: 3 }}>{j.nombre}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4, fontSize: '.8rem', color: 'rgba(255,255,255,.62)' }}>
            {esEquipo
              ? <><span>{j.pj} partidos</span><span>·</span><span><b style={{ color: '#7ee07a' }}>{j.pg}G</b> {j.pe}E <b style={{ color: '#ff7a73' }}>{j.pp}P</b></span>{j.titulos > 0 && <><span>·</span><span style={{ color: ORO }}>{j.titulos} {j.titulos === 1 ? 'título' : 'títulos'}</span></>}</>
              : <>{j.equipo && <><Escudo url={j.equipo.logo_url} nombre={j.equipo.name} size={20}/><span>{j.equipo.name}</span><span>·</span></>}<span>{j.pj} partidos</span></>}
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
      <button type="button" onClick={onVer}
        style={{ width: '100%', marginTop: 16, minHeight: 46, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800, fontSize: '.84rem', letterSpacing: '.08em', textTransform: 'uppercase',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#10160a', background: LIMA }}>
        {esEquipo ? 'Ver el equipo' : `Ver perfil de ${nombreCorto(j.nombre)}`} <ArrowRight size={16}/>
      </button>
    </div>
    </div>,
    document.body,
  )
}

// Menú de categorías: texto en mayúsculas con su número; la elegida en blanco con una línea verde que crece debajo
function Menu({ cats, activa, onElegir, grande }) {
  return (
    <div role="tablist" aria-label="Elige qué Top 10 ver"
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'stretch', marginTop: grande ? 18 : 14, borderBottom: '1px solid rgba(255,255,255,.1)' }}>
      {cats.map((c, i) => {
        const act = c.id === activa
        return (
          <button key={c.id} type="button" role="tab" aria-selected={act} onClick={() => { vibrar(8); onElegir(c.id) }} className="gt-tab"
            style={{ position: 'relative', display: 'flex', alignItems: 'baseline', gap: 7, padding: grande ? '10px 22px 12px' : '9px 13px 11px', border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit',
              color: act ? '#fff' : 'rgba(255,255,255,.45)' }}>
            <span style={{ fontFamily: FD, fontSize: grande ? '.95rem' : '.82rem', letterSpacing: '.06em', color: act ? LIMA : 'rgba(255,255,255,.3)', transition: 'color .25s' }}>{dosCifras(i + 1)}</span>
            <span style={{ fontSize: grande ? '.8rem' : '.7rem', fontWeight: 800, letterSpacing: '.2em', textTransform: 'uppercase' }}>{c.titulo}</span>
            <span aria-hidden="true" style={{ position: 'absolute', left: grande ? 18 : 10, right: grande ? 18 : 10, bottom: -1, height: 2, borderRadius: 2, background: LIMA, boxShadow: act ? `0 0 12px ${LIMA}aa` : 'none',
              transform: act ? 'scaleX(1)' : 'scaleX(0)', transition: 'transform .35s cubic-bezier(.2,.8,.2,1)' }}/>
          </button>
        )
      })}
    </div>
  )
}

export default function PortadaTop10({ datos, jugadores }) {
  const navigate = useNavigate()
  // Compatibilidad: antes solo venía la lista de jugadores
  const fuente = Array.isArray(datos) ? { jugadores: datos } : (datos || { jugadores: jugadores || [] })
  const cats = CATEGORIAS
    .map(c => ({ ...c, lista: (fuente[c.id] || []).map(x => ({ ...x, tipo: c.id === 'equipos' ? 'equipo' : x.tipo || (c.id === 'arqueros' ? 'arquero' : 'campo') })) }))
    .filter(c => c.lista.length)

  const [catId, setCatId] = useState(null)
  const [sel, setSel] = useState(null)
  const [ancho, setAncho] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 390))
  const fila = useRef(null)
  useEffect(() => {
    const r = () => setAncho(window.innerWidth)
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])

  if (!cats.length) return null
  const cat = cats.find(c => c.id === catId) || cats[0]
  const grande = ancho >= 900
  // Celular: se ven 5 a lo ancho y se desliza para ver los otros 5. Computador: los 10 en fila.
  const W = grande ? 106 : Math.floor(ancho / 5), H = grande ? 210 : Math.round(Math.floor(ancho / 5) * 2.15)
  const elegido = cat.lista.find(j => j.id === sel) || null

  const cambiarCategoria = id => {
    if (id === cat.id) return
    setCatId(id); setSel(null)
    fila.current?.scrollTo({ left: 0 })
  }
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
      <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: grande ? -40 : -24, width: grande ? 760 : 520, height: grande ? 760 : 520, transform: 'translateX(-50%)', borderRadius: '50%',
        background: 'radial-gradient(circle at 50% 50%, rgba(255,255,255,.07), rgba(255,255,255,.02) 55%, transparent 70%)', border: '1px solid rgba(255,255,255,.05)', pointerEvents: 'none' }}/>

      <div style={{ position: 'relative', fontSize: '.66rem', fontWeight: 700, letterSpacing: '.32em', color: 'rgba(255,255,255,.82)' }}>LOS MEJORES DE GOLMEBOL</div>
      <div aria-hidden="true" style={{ position: 'relative', fontFamily: FG, fontWeight: 900, fontSize: grande ? '8.5rem' : 'clamp(4.8rem, 26vw, 6.8rem)', lineHeight: .82, letterSpacing: '.01em', color: LIMA, marginTop: 6, transform: 'skewX(-6deg)', textShadow: `4px 4px 0 #05070a, 0 0 40px ${LIMA}44`, userSelect: 'none' }}>
        TOP 10
      </div>
      <h2 style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Top 10 de {cat.titulo.toLowerCase()} con la mejor media de Golmebol</h2>

      {cats.length > 1 && <div style={{ position: 'relative' }}><Menu cats={cats} activa={cat.id} onElegir={cambiarCategoria} grande={grande}/></div>}

      {/* La franja: key = categoría, así al cambiar vuelve a entrar con la animación */}
      <div key={cat.id} style={{ position: 'relative', margin: grande ? '18px 0 0' : '12px -16px 0', overflow: 'hidden' }}>
        {/* Barrido verde al cambiar de lista (como el cambio de pantalla de un juego) */}
        <span aria-hidden="true" className="gt-mueve" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: '26%', zIndex: 3, pointerEvents: 'none', background: `linear-gradient(90deg, transparent, ${LIMA}cc, transparent)`, mixBlendMode: 'screen', animation: 'gtBarrido .8s cubic-bezier(.2,.8,.2,1) both' }}/>
        <span aria-hidden="true" className="gt-mueve" style={{ position: 'absolute', left: grande ? '6%' : 0, right: grande ? '6%' : 0, top: '8%', height: '34%',
          background: `linear-gradient(90deg, transparent, ${LIMA}40 15%, ${LIMA}66 50%, ${LIMA}40 85%, transparent)`, animation: 'gtLuz 4s ease-in-out infinite' }}/>
        <div ref={fila} className="gt-fila"
          style={{ position: 'relative', display: 'flex', justifyContent: grande ? 'center' : 'flex-start', overflowX: grande ? 'visible' : 'auto', scrollSnapType: grande ? 'none' : 'x mandatory',
            margin: 0, paddingTop: 14, scrollbarWidth: 'none' }}>
          {cat.lista.map((j, i) => (
            <Columna key={j.id} j={j} i={i} elegido={sel === j.id} hayElegido={!!elegido} ancho={W} alto={H} onClick={e => elegir(j, e.currentTarget)}/>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 10, fontSize: '.72rem', fontWeight: 600, letterSpacing: '.12em', textTransform: 'uppercase', color: 'rgba(255,255,255,.55)' }}>
        Toca {cat.id === 'equipos' ? 'un equipo' : cat.id === 'arqueros' ? 'un arquero' : 'un jugador'} para ver sus números{grande ? '' : <span style={{ color: LIMA }}> · Desliza ›</span>}
      </div>
      {elegido && <Detalle j={elegido} quienes={cat.quienes} onCerrar={() => setSel(null)} onVer={() => { setSel(null); navigate(elegido.tipo === 'equipo' ? `/e/${elegido.id}` : `/j/${elegido.id}`) }}/>}
    </div>
  )
}
