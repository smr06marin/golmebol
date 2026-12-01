import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import FotoEncuadrada from './FotoEncuadrada'
import { urlMini, alFallarMini } from '../lib/imagenMini'

// ── Portada del inicio: TOP 10 de JUGADORES, ARQUEROS y EQUIPOS (estilo "foto de plantel") ────────────
// Tres páginas que se DESLIZAN de lado (como un carrusel). Para que se note que hay más: arriba van las pestañas
// "Jugadores · Arqueros · Equipos", el borde de la página siguiente se asoma por el lado, abajo hay puntos y el
// texto "Desliza para ver …", y al entrar la página hace un pequeño amago de moverse (una sola vez por visita).
// En cada página: los 5 primeros en una franja grande (fotos encuadradas en la cara que se funden con el fondo)
// y del 6 al 10 en una fila más chica. Al tocar a cualquiera, su foto sube y abajo sale TODO lo que forma su media.
// Los datos vienen ya listos en site_config.portada_inicio.top10 (ver lib/topMedia.js): no hace consultas.

const LIMA = '#c8f53c', LIMA2 = '#8fd13a', ORO = '#f2cf6b'
const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
const corto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0] || '' }
const nombreCorto = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1]}` : p[0] || '' }
const iniciales = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase()
const dosCifras = n => String(n).padStart(2, '0')

const CATEGORIAS = [
  { id: 'jugadores', titulo: 'Jugadores', icono: '⚽', quienes: 'jugadores de campo' },
  { id: 'arqueros',  titulo: 'Arqueros',  icono: '🧤', quienes: 'arqueros' },
  { id: 'equipos',   titulo: 'Equipos',   icono: '🛡️', quienes: 'equipos' },
]

const CSS = `
@keyframes gtEntra { from { opacity: 0; transform: translateY(20px) } to { opacity: 1; transform: none } }
@keyframes gtPanel { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
@keyframes gtLlena { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes gtLuz { 0%,100% { opacity: .75 } 50% { opacity: 1 } }
@keyframes gtFlecha { 0%,100% { transform: translateX(0) } 50% { transform: translateX(5px) } }
.gt-pager::-webkit-scrollbar { display: none }
.gt-col { transition: transform .4s cubic-bezier(.2,.8,.2,1), filter .35s ease; -webkit-tap-highlight-color: transparent }
.gt-col:focus-visible, .gt-tab:focus-visible { outline: 2px solid ${LIMA}; outline-offset: 2px }
@media (hover: hover) { .gt-col:hover { filter: brightness(1.12) !important } }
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

// Del 1 al 5: columna grande de la franja
function Columna({ j, i, elegido, hayElegido, ancho, alto, onClick }) {
  const mascara = 'linear-gradient(180deg, transparent 0%, #000 24%, #000 58%, transparent 100%)'
  const esEquipo = j.tipo === 'equipo'
  return (
    <button type="button" onClick={onClick} className="gt-col" aria-pressed={elegido} aria-label={`Puesto ${j.puesto}: ${j.nombre}, media ${j.media}. Ver sus números`}
      style={{ position: 'relative', flex: '0 0 auto', width: ancho, height: alto + 54, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', color: '#fff',
        transform: elegido ? 'translateY(-12px)' : 'none', zIndex: elegido ? 2 : 1, filter: hayElegido && !elegido ? 'grayscale(.7) brightness(.42)' : 'none',
        animation: `gtEntra .7s cubic-bezier(.2,.8,.2,1) ${.06 * i}s both` }}>
      <span style={{ position: 'absolute', left: 0, top: 0, width: ancho, height: alto, WebkitMaskImage: mascara, maskImage: mascara }}>
        {esEquipo
          ? <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', paddingBottom: alto * .16, background: 'linear-gradient(180deg, #232a35, #151a21)' }}><Escudo url={j.escudo} nombre={j.nombre} size={Math.round(ancho * .72)}/></span>
          : j.foto
            ? <FotoEncuadrada url={j.foto} alt={j.nombre} ancho={ancho} alto={alto} caraAlto={0.3} ojosY={0.42}/>
            : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1a1f26', fontFamily: FD, fontSize: ancho * .4, color: '#39414d' }}>{iniciales(j.nombre)}</span>}
      </span>
      {elegido && <span aria-hidden="true" style={{ position: 'absolute', left: '12%', right: '12%', top: alto - 6, height: 2, borderRadius: 2, background: LIMA, boxShadow: `0 0 14px ${LIMA}` }}/>}
      <span style={{ position: 'absolute', left: 0, right: 0, top: alto - 30, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span style={{ fontFamily: FD, fontSize: '.9rem', color: j.puesto === 1 ? ORO : 'rgba(255,255,255,.45)' }}>{dosCifras(j.puesto)}</span>
          <span style={{ fontFamily: FD, fontSize: ancho > 95 ? '2rem' : '1.65rem', lineHeight: 1, color: elegido ? LIMA : '#fff' }}>{j.media}</span>
        </span>
        <span style={{ maxWidth: ancho - 6, marginTop: 4, fontSize: ancho > 95 ? '.72rem' : '.62rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: elegido ? LIMA : 'rgba(255,255,255,.78)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {j.tipo === 'equipo' ? j.nombre : corto(j.nombre)}
        </span>
      </span>
    </button>
  )
}

// Del 6 al 10: fila chica
function Mini({ j, elegido, hayElegido, onClick }) {
  const esEquipo = j.tipo === 'equipo'
  return (
    <button type="button" onClick={onClick} className="gt-col" aria-pressed={elegido} aria-label={`Puesto ${j.puesto}: ${j.nombre}, media ${j.media}. Ver sus números`}
      style={{ minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '6px 2px', border: 'none', borderRadius: 12, background: elegido ? 'rgba(200,245,60,.08)' : 'none', color: '#fff', cursor: 'pointer', fontFamily: 'inherit',
        filter: hayElegido && !elegido ? 'grayscale(.6) brightness(.5)' : 'none' }}>
      <span style={{ position: 'relative', width: 40, height: 40, borderRadius: esEquipo ? 10 : '50%', overflow: 'hidden', background: '#1a1f26', boxShadow: elegido ? `0 0 0 2px ${LIMA}` : '0 0 0 1px rgba(255,255,255,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {esEquipo ? <Escudo url={j.escudo} nombre={j.nombre} size={40}/> : j.foto ? <FotoEncuadrada url={j.foto} alt={j.nombre} ancho={40} alto={40} caraAlto={0.55} ojosY={0.44}/> : <span style={{ fontFamily: FD, fontSize: '1rem', color: '#4b5563' }}>{iniciales(j.nombre)}</span>}
      </span>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}>
        <span style={{ fontFamily: FD, fontSize: '.78rem', color: 'rgba(255,255,255,.45)' }}>{dosCifras(j.puesto)}</span>
        <span style={{ fontFamily: FD, fontSize: '1.15rem', lineHeight: 1, color: elegido ? LIMA : '#fff' }}>{j.media}</span>
      </span>
      <span style={{ maxWidth: '100%', fontSize: '.58rem', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'rgba(255,255,255,.62)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{j.tipo === 'equipo' ? j.nombre : corto(j.nombre)}</span>
    </button>
  )
}

// El panel con el por qué de la media
function Detalle({ j, quienes, onCerrar, onVer }) {
  const esEquipo = j.tipo === 'equipo'
  const fuerte = [...j.partes].sort((a, b) => b.p * b.peso - a.p * a.peso)[0]
  return (
    <div key={j.id} style={{ position: 'relative', margin: '16px auto 0', maxWidth: 560, textAlign: 'left', padding: '18px 18px 16px', borderRadius: 18,
      background: 'linear-gradient(180deg, rgba(22,27,34,.94), rgba(13,16,21,.96))', border: '1px solid rgba(255,255,255,.09)', borderTop: `2px solid ${LIMA}`,
      WebkitBackdropFilter: 'blur(10px)', backdropFilter: 'blur(10px)', animation: 'gtPanel .4s cubic-bezier(.2,.8,.2,1) both' }}>
      <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ position: 'absolute', top: 12, right: 12, width: 36, height: 36, borderRadius: '50%', border: '1px solid rgba(255,255,255,.14)', background: 'transparent', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <X size={18}/>
      </button>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, paddingRight: 40 }}>
        <div style={{ flexShrink: 0, textAlign: 'center' }}>
          <div style={{ fontFamily: FD, fontSize: '3.6rem', lineHeight: .82, color: LIMA }}>{j.media}</div>
          <div style={{ fontSize: '.6rem', fontWeight: 800, letterSpacing: '.22em', color: 'rgba(255,255,255,.55)', marginTop: 4 }}>MEDIA</div>
        </div>
        {esEquipo && <Escudo url={j.escudo} nombre={j.nombre} size={52}/>}
        <div style={{ minWidth: 0, paddingBottom: 2 }}>
          <div style={{ fontSize: '.64rem', fontWeight: 800, letterSpacing: '.18em', color: 'rgba(255,255,255,.5)' }}>PUESTO {dosCifras(j.puesto)} · TOP 10 {esEquipo ? 'EQUIPOS' : j.tipo === 'arquero' ? 'ARQUEROS' : 'JUGADORES'}</div>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, lineHeight: 1.15, marginTop: 3 }}>{j.nombre}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4, fontSize: '.8rem', color: 'rgba(255,255,255,.62)' }}>
            {esEquipo
              ? <><span>{j.pj} partidos</span><span>·</span><span><b style={{ color: '#7ee07a' }}>{j.pg}G</b> {j.pe}E <b style={{ color: '#ff7a73' }}>{j.pp}P</b></span>{j.titulos > 0 && <><span>·</span><span style={{ color: ORO }}>🏆 {j.titulos}</span></>}</>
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
        {esEquipo ? `Ver el equipo` : `Ver perfil de ${nombreCorto(j.nombre)}`} <ArrowRight size={16}/>
      </button>
    </div>
  )
}

export default function PortadaTop10({ datos, jugadores }) {
  const navigate = useNavigate()
  // Compatibilidad: antes solo venía la lista de jugadores
  const fuente = Array.isArray(datos) ? { jugadores: datos } : (datos || { jugadores: jugadores || [] })
  const cats = CATEGORIAS.map(c => ({ ...c, lista: (fuente[c.id] || []).map(x => ({ ...x, tipo: c.id === 'equipos' ? 'equipo' : x.tipo || (c.id === 'arqueros' ? 'arquero' : 'campo') })) })).filter(c => c.lista.length)

  const [ancho, setAncho] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 390))
  const [pagina, setPagina] = useState(0)
  const [sel, setSel] = useState(null)   // id elegido en la página actual
  const pager = useRef(null)
  const toco = useRef(false)
  useEffect(() => {
    const r = () => setAncho(window.innerWidth)
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])

  const grande = ancho >= 900
  const GAP = grande ? 24 : 10
  const pageW = grande ? Math.min(900, ancho - 160) : ancho - 52            // en el celular se asoma la página de al lado
  const W = Math.min(grande ? 150 : 999, Math.floor((pageW - (grande ? 0 : 4)) / 5))
  const H = Math.round(W * (grande ? 1.55 : 1.9))
  const paso = pageW + GAP

  const ir = i => { const k = Math.max(0, Math.min(cats.length - 1, i)); pager.current?.scrollTo({ left: k * paso, behavior: 'smooth' }) }
  const alDeslizar = e => {
    const k = Math.round(e.currentTarget.scrollLeft / paso)
    if (k !== pagina) { setPagina(k); setSel(null) }
  }

  // Un pequeño amago al entrar (una vez por visita) para que se note que se desliza
  useEffect(() => {
    if (cats.length < 2) return undefined
    let ya = false
    try { ya = window.sessionStorage.getItem('gm_top10_amago') === '1' } catch { /* sin almacenamiento */ }
    if (ya || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const t1 = setTimeout(() => {
      if (toco.current || !pager.current || pager.current.scrollLeft > 4) return
      try { window.sessionStorage.setItem('gm_top10_amago', '1') } catch { /* nada */ }
      pager.current.scrollTo({ left: 70, behavior: 'smooth' })
      setTimeout(() => { if (!toco.current) pager.current?.scrollTo({ left: 0, behavior: 'smooth' }) }, 650)
    }, 2200)
    return () => clearTimeout(t1)
  }, [cats.length])

  if (!cats.length) return null
  const actual = cats[Math.min(pagina, cats.length - 1)]
  const elegido = actual.lista.find(j => j.id === sel) || null
  const siguiente = cats[pagina + 1], anterior = cats[pagina - 1]

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 1120, margin: '0 auto', textAlign: 'center' }}>
      <style>{CSS}</style>
      <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: grande ? -40 : -24, width: grande ? 760 : 520, height: grande ? 760 : 520, transform: 'translateX(-50%)', borderRadius: '50%',
        background: 'radial-gradient(circle at 50% 50%, rgba(255,255,255,.07), rgba(255,255,255,.02) 55%, transparent 70%)', border: '1px solid rgba(255,255,255,.05)', pointerEvents: 'none' }}/>

      <div style={{ position: 'relative', fontSize: '.66rem', fontWeight: 700, letterSpacing: '.32em', color: 'rgba(255,255,255,.82)' }}>LOS MEJORES DE GOLMEBOL</div>
      <div style={{ position: 'relative', fontFamily: FD, fontSize: grande ? '7.5rem' : 'clamp(4.4rem, 23vw, 6rem)', lineHeight: .82, letterSpacing: '.03em', color: LIMA, marginTop: 6, textShadow: `0 0 40px ${LIMA}33`, userSelect: 'none' }}>
        TOP 10
      </div>

      {/* Pestañas: dicen que hay tres listas */}
      {cats.length > 1 && (
        <div role="tablist" aria-label="Elige qué Top 10 ver" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 14, padding: 4, borderRadius: 999, background: 'rgba(0,0,0,.45)', border: '1px solid rgba(255,255,255,.1)', WebkitBackdropFilter: 'blur(8px)', backdropFilter: 'blur(8px)' }}>
          {grande && <button type="button" onClick={() => ir(pagina - 1)} disabled={!anterior} aria-label="Anterior" style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: 'none', color: anterior ? '#fff' : 'rgba(255,255,255,.2)', cursor: anterior ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ChevronLeft size={18}/></button>}
          {cats.map((c, i) => {
            const act = i === pagina
            return (
              <button key={c.id} type="button" role="tab" aria-selected={act} onClick={() => { toco.current = true; ir(i) }} className="gt-tab"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: grande ? '9px 18px' : '8px 12px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: grande ? '.78rem' : '.7rem', fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', transition: 'background .25s, color .25s',
                  background: act ? LIMA : 'transparent', color: act ? '#10160a' : 'rgba(255,255,255,.72)' }}>
                <span style={{ fontSize: '.9rem', letterSpacing: 0 }}>{c.icono}</span>{c.titulo}
              </button>
            )
          })}
          {grande && <button type="button" onClick={() => ir(pagina + 1)} disabled={!siguiente} aria-label="Siguiente" style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: 'none', color: siguiente ? '#fff' : 'rgba(255,255,255,.2)', cursor: siguiente ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ChevronRight size={18}/></button>}
        </div>
      )}

      {/* Las páginas: se deslizan de lado */}
      <div ref={pager} className="gt-pager" onScroll={alDeslizar} onPointerDown={() => { toco.current = true }} onTouchStart={() => { toco.current = true }}
        style={{ position: 'relative', display: 'flex', gap: GAP, overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none',
          margin: grande ? '8px auto 0' : '8px -16px 0', width: grande ? pageW : 'auto', padding: grande ? 0 : `0 ${(ancho - pageW) / 2}px`, scrollPaddingLeft: grande ? 0 : (ancho - pageW) / 2 }}>
        {cats.map((c, ci) => {
          const top5 = c.lista.slice(0, 5), resto = c.lista.slice(5, 10)
          const enEsta = ci === pagina
          return (
            <div key={c.id} role="tabpanel" aria-label={`Top 10 ${c.titulo}`} style={{ position: 'relative', flex: `0 0 ${pageW}px`, scrollSnapAlign: 'start', opacity: enEsta ? 1 : .45, transition: 'opacity .35s' }}>
              {/* Luz verde detrás de las cabezas */}
              <span aria-hidden="true" className="gt-mueve" style={{ position: 'absolute', left: 0, right: 0, top: 22, height: H * .36, background: `linear-gradient(90deg, transparent, ${LIMA}40 15%, ${LIMA}66 50%, ${LIMA}40 85%, transparent)`, animation: 'gtLuz 4s ease-in-out infinite' }}/>
              <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', paddingTop: 16 }}>
                {top5.map((j, i) => (
                  <Columna key={j.id} j={j} i={i} ancho={W} alto={H} elegido={enEsta && sel === j.id} hayElegido={enEsta && !!elegido}
                    onClick={() => { toco.current = true; if (!enEsta) { ir(ci); return } setSel(s => (s === j.id ? null : j.id)) }}/>
                ))}
              </div>
              {resto.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${resto.length}, minmax(0, ${W}px))`, justifyContent: 'center', gap: 0, marginTop: 2, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,.06)' }}>
                  {resto.map(j => (
                    <Mini key={j.id} j={j} elegido={enEsta && sel === j.id} hayElegido={enEsta && !!elegido}
                      onClick={() => { toco.current = true; if (!enEsta) { ir(ci); return } setSel(s => (s === j.id ? null : j.id)) }}/>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Puntos + "Desliza para ver…" */}
      {cats.length > 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, marginTop: 12 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {cats.map((c, i) => (
              <button key={c.id} type="button" onClick={() => ir(i)} aria-label={`Ver Top 10 ${c.titulo}`}
                style={{ width: i === pagina ? 22 : 8, height: 8, padding: 0, border: 'none', borderRadius: 99, cursor: 'pointer', background: i === pagina ? LIMA : 'rgba(255,255,255,.28)', transition: 'width .3s, background .3s' }}/>
            ))}
          </div>
          <button type="button" onClick={() => ir(siguiente ? pagina + 1 : 0)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '.7rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: 'rgba(255,255,255,.6)' }}>
            {siguiente
              ? <>Desliza para ver <span style={{ color: LIMA }}>{siguiente.icono} {siguiente.titulo}</span><ChevronRight size={15} color={LIMA} className="gt-mueve" style={{ animation: 'gtFlecha 1.2s ease-in-out infinite' }}/></>
              : <><ChevronLeft size={15} color={LIMA}/> Volver a <span style={{ color: LIMA }}>{cats[0].icono} {cats[0].titulo}</span></>}
          </button>
        </div>
      )}

      {elegido
        ? <Detalle j={elegido} quienes={actual.quienes} onCerrar={() => setSel(null)} onVer={() => navigate(elegido.tipo === 'equipo' ? `/e/${elegido.id}` : `/j/${elegido.id}`)}/>
        : <div style={{ marginTop: 8, fontSize: '.68rem', fontWeight: 600, letterSpacing: '.12em', textTransform: 'uppercase', color: 'rgba(255,255,255,.42)' }}>Toca a uno para ver sus números</div>}
    </div>
  )
}
