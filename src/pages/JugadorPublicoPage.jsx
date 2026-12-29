import { useState, useEffect, lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate } from 'react-router-dom'
import { ChevronRight, ChevronDown, User, X, Info } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { cargarJugadorPublico, posicionDeJugador } from '../lib/perfilPublico'
import { guardarCacheRapido, leerCacheRapido } from '../lib/cacheRapido'
import { cargarUniverso, puestosJugador, MIN_PJ_TASA } from '../lib/rankings'
import { esHostPropioGolmebol } from '../lib/marcaPagina'
import TarjetaResumenJugador from '../components/TarjetaResumenJugador'
import FotoEncuadrada from '../components/FotoEncuadrada'
import { armarPalmares, resumenPalmares } from '../lib/palmaresJugador'
import {
  C, useVolver, BotonVolver, BotonCompartir, Escudo,
  Vacio, PaginaCargando, NoEncontrado, fmtFecha,
} from '../components/PerfilPublicoUI'

// El ranking completo se baja solo cuando alguien toca un puesto
const RankingModal = lazy(() => import('../components/RankingModal'))

// ── Perfil PÚBLICO de un jugador (/j/:id) ───────────────────────────────────
// Solo muestra lo deportivo: nombre, foto, posición, equipo y estadísticas.
// Los datos se piden a `players_publico` (vista segura): NUNCA se muestran ni
// se piden cédula, teléfono, fecha de nacimiento ni otros datos personales.
// El panel privado del jugador (con su historial completo) sigue en /jugador.
//
// Diseño premium (igual que la portada del Top 10) y pensado para entenderse DE UN VISTAZO:
//  · Arriba: nombre, foto grande, posición, equipo y 4 números grandes que se pueden TOCAR: cada uno abre una
//    hoja con el detalle (qué significa, su puesto en Golmebol y cómo le fue en cada torneo).
//  · "Lo mejor de su carrera": chips cortos con lo que más lo destaca (top en goles, MVP, hat-tricks, títulos…).
//  · Los puestos del ranking van en pastillas cortas ("5° /2607") que también se tocan para ver el ranking.
//  · Cada torneo es desplegable: cerrado se ve lo justo, abierto todo el detalle.
// Los números suben contando y las barras se llenan al aparecer. No se quitó ningún dato.

const TABS = [
  { id: 'resumen',  label: 'Resumen' },
  { id: 'partidos', label: 'Partidos' },
  { id: 'logros',   label: 'Logros' },
]

const META_GOLES = [10, 25, 50, 100]
const META_ARCOS = [1, 3, 5, 10]

const LIMA = '#c8f53c'
const ORO = '#f2cf6b'
const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
const FONDO = '#0b0e12'
const CABECERA = `radial-gradient(70% 60% at 85% 10%, rgba(200,245,60,.13), transparent 65%), repeating-linear-gradient(90deg, rgba(255,255,255,.03) 0 1px, transparent 1px 12.5%), linear-gradient(180deg, #121821 0%, ${FONDO} 100%)`
const CARD = { background: 'linear-gradient(180deg, #141921 0%, #10141a 100%)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 18, overflow: 'hidden', marginBottom: 14 }
const ETIQUETA = { fontSize: '.62rem', fontWeight: 800, letterSpacing: '.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,.5)' }
const LINEA = '1px solid rgba(255,255,255,.06)'
const T2 = 'rgba(255,255,255,.72)', T3 = 'rgba(255,255,255,.5)'

const CSS = `
@keyframes jpSube { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
@keyframes jpLlena { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes jpHoja { from { transform: translateY(100%) } to { transform: none } }
@keyframes jpFondo { from { opacity: 0 } to { opacity: 1 } }
.jp-sube { animation: jpSube .5s cubic-bezier(.2,.8,.2,1) both }
.jp-toca { -webkit-tap-highlight-color: transparent; transition: transform .12s ease, background .2s ease }
.jp-toca:active { transform: scale(.97) }
.jp-chips::-webkit-scrollbar { display: none }
@media (prefers-reduced-motion: reduce) { .jp-sube, .jp-barra { animation: none !important } }
`

// ── Número que sube contando ──
function useContar(fin, ms = 900) {
  const num = typeof fin === 'number' && Number.isFinite(fin) ? fin : null
  const [v, setV] = useState(0)
  useEffect(() => {
    if (num === null) return undefined
    const sinMov = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || num === 0
    let raf, t0 = null
    const decimales = String(num).includes('.') ? String(num).split('.')[1].length : 0
    const paso = t => {
      if (t0 === null) t0 = t
      const k = sinMov ? 1 : Math.min(1, (t - t0) / ms)
      setV(Number((num * (1 - Math.pow(1 - k, 3))).toFixed(decimales)))
      if (k < 1) raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [num, ms])
  return num === null ? fin : v
}
function Cuenta({ valor }) {
  const n = typeof valor === 'string' && /^\d+(\.\d+)?$/.test(valor) ? Number(valor) : valor
  const v = useContar(n)
  return <>{typeof n === 'number' && typeof valor === 'string' ? Number(v).toFixed(valor.split('.')[1]?.length || 0) : v}</>
}

// ── Pastilla corta de puesto: "5° /2607". Oro el 1°, verde del 2 al 3, del 4 al 10 blanco. Se toca → ranking ──
function Puesto({ p, etiqueta, grande = false }) {
  const [abierto, setAbierto] = useState(false)
  if (!p || !p.n) return null
  const color = p.n === 1 ? ORO : p.n <= 3 ? LIMA : p.n <= 10 ? '#fff' : T3
  const fondo = p.n === 1 ? 'rgba(242,207,107,.14)' : p.n <= 3 ? 'rgba(200,245,60,.12)' : 'rgba(255,255,255,.06)'
  const tocable = !!p.k && !!p.tipo
  const Marco = tocable ? 'button' : 'span'
  return (
    <>
      <Marco {...(tocable ? { type: 'button', onClick: e => { e.stopPropagation(); setAbierto(true) }, 'aria-label': `Puesto ${p.n} de ${p.de}. Ver el ranking` } : { title: `Puesto ${p.n} de ${p.de}` })}
        className={tocable ? 'jp-toca' : undefined}
        style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4, border: tocable ? '1px solid rgba(255,255,255,.1)' : 'none', background: fondo, color, borderRadius: 999,
          padding: grande ? '4px 11px' : '3px 9px', fontSize: grande ? '.78rem' : '.68rem', fontWeight: 800, whiteSpace: 'nowrap', fontFamily: 'inherit', cursor: tocable ? 'pointer' : 'default', lineHeight: 1.3 }}>
        {etiqueta && <span style={{ fontWeight: 700, opacity: .85 }}>{etiqueta}</span>}
        <span>{p.n}°</span>
        <span style={{ fontWeight: 600, opacity: .55 }}>/{p.de}</span>
      </Marco>
      {abierto && <Suspense fallback={null}><RankingModal p={p} onClose={() => setAbierto(false)}/></Suspense>}
    </>
  )
}

// ── Piezas ──
function Seccion({ titulo, aside, children, retraso = 0 }) {
  return (
    <section className="jp-sube" style={{ ...CARD, animationDelay: `${retraso}s` }}>
      {titulo && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '14px 16px 12px', borderBottom: LINEA }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 2, background: LIMA }}/>
            <span style={{ ...ETIQUETA, color: T2 }}>{titulo}</span>
          </span>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

function Barra({ pct, color = LIMA, alto = 6, retraso = 0 }) {
  return (
    <div style={{ height: alto, borderRadius: 99, background: 'rgba(255,255,255,.07)', overflow: 'hidden' }}>
      <div className="jp-barra" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', borderRadius: 99, background: color, transformOrigin: 'left', animation: `jpLlena .9s cubic-bezier(.2,.8,.2,1) ${retraso}s both` }}/>
    </div>
  )
}

// Número grande de la cabecera: se toca para ver el detalle
function Cifra({ valor, etiqueta, color = '#fff', puesto, primero, onClick }) {
  return (
    <button type="button" onClick={onClick} className="jp-toca" aria-label={`${etiqueta}: ${valor}. Ver el detalle`}
      style={{ minWidth: 0, textAlign: 'center', padding: '6px 2px 4px', border: 'none', borderLeft: primero ? 'none' : LINEA, background: 'none', color: '#fff', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ fontFamily: FD, fontSize: '2.6rem', lineHeight: .9, color }}><Cuenta valor={valor}/></div>
      <div style={{ ...ETIQUETA, fontSize: '.56rem', letterSpacing: '.14em', marginTop: 5 }}>{etiqueta}</div>
      <div style={{ marginTop: 6, minHeight: 20, fontSize: '.66rem', fontWeight: 800, whiteSpace: 'nowrap', color: puesto ? (puesto.n === 1 ? ORO : puesto.n <= 10 ? LIMA : T3) : 'transparent' }}>
        {puesto ? `Puesto ${puesto.n}` : '·'}
      </div>
    </button>
  )
}

// Hoja que sube desde abajo con el detalle de un dato
function Hoja({ abierta, titulo, valor, color = LIMA, onCerrar, children }) {
  useEffect(() => {
    if (!abierta) return undefined
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const k = e => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', k)
    return () => { document.body.style.overflow = antes; window.removeEventListener('keydown', k) }
  }, [abierta, onCerrar])
  if (!abierta) return null
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={titulo} onClick={onCerrar}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: 'rgba(0,0,0,.66)', animation: 'jpFondo .25s ease both', fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', color: '#fff' }}>
      <div onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 560, maxHeight: '86vh', overflowY: 'auto', borderRadius: '22px 22px 0 0', background: 'linear-gradient(180deg, #161c25, #0f1318)', borderTop: `2px solid ${color}`,
          padding: '10px 18px calc(22px + env(safe-area-inset-bottom))', animation: 'jpHoja .35s cubic-bezier(.2,.8,.2,1) both', boxShadow: '0 -20px 50px rgba(0,0,0,.5)' }}>
        <div aria-hidden="true" style={{ width: 40, height: 4, borderRadius: 4, background: 'rgba(255,255,255,.2)', margin: '0 auto 12px' }}/>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={ETIQUETA}>{titulo}</div>
            {valor != null && <div style={{ fontFamily: FD, fontSize: '3.6rem', lineHeight: .9, color, marginTop: 4 }}>{valor}</div>}
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="jp-toca"
            style={{ width: 42, height: 42, flexShrink: 0, borderRadius: '50%', border: '1px solid rgba(255,255,255,.14)', background: 'rgba(255,255,255,.06)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <X size={20}/>
          </button>
        </div>
        <div style={{ marginTop: 14 }}>{children}</div>
      </div>
    </div>,
    document.body,
  )
}

// Una línea de la hoja: texto + valor
function Fila({ texto, valor, color = '#fff' }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 0', borderBottom: LINEA, fontSize: '.88rem' }}>
      <span style={{ color: T2 }}>{texto}</span>
      <span style={{ fontWeight: 800, color, textAlign: 'right' }}>{valor}</span>
    </div>
  )
}

// Barras por torneo dentro de la hoja
function PorTorneoBarras({ filas, color = LIMA, sufijo = '' }) {
  const max = Math.max(1, ...filas.map(f => f.v))
  if (!filas.length) return null
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ ...ETIQUETA, marginBottom: 10 }}>En cada torneo</div>
      <div style={{ display: 'grid', gap: 12 }}>
        {filas.map((f, i) => (
          <div key={f.id || i}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 5 }}>
              <span style={{ fontSize: '.82rem', fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.nombre}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {f.puesto && <Puesto p={f.puesto}/>}
                <span style={{ fontFamily: FD, fontSize: '1.3rem', color }}>{f.v}{sufijo}</span>
              </span>
            </div>
            <Barra pct={(f.v / max) * 100} color={color} alto={5} retraso={.05 * i}/>
          </div>
        ))}
      </div>
    </div>
  )
}

// Si el jugador está en el Top 10 de la portada: { puesto, media }
function useEnTop10(id) {
  const [r, setR] = useState(null)
  useEffect(() => {
    let vivo = true
    supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
      .then(({ data }) => {
        const t10 = data?.portada_inicio?.top10 || {}
        const j = [...(t10.jugadores || []), ...(t10.arqueros || [])].find(x => String(x.id) === String(id))
        if (vivo) setR(j ? { puesto: j.puesto, media: j.media, tipo: j.tipo } : null)
      }, () => {})
    return () => { vivo = false }
  }, [id])
  return r
}

// Un torneo desplegable
function TorneoDesplegable({ t, arq, puestosT, abierto, onToggle, onVer, retraso }) {
  const esArq = arq && t.arqPj
  const pct = t.deEquipo ? Math.round((t.pj / t.deEquipo) * 100) : null
  const pills = (esArq
    ? [['arqCero', '🧤 En cero'], ['arqProm', 'Prom. recib.'], ['pj', 'Partidos'], ['amarillas', '🟨 Menos amarillas'], ['rojas', '🟥 Menos rojas']]
    : [['goles', '⚽ Goles'], ['pj', 'Partidos'], ['mvp', '⭐ MVP'], ['amarillas', '🟨 Menos amarillas'], ['rojas', '🟥 Menos rojas']]
  ).filter(([k]) => puestosT[k])
  const NOMBRE = { goles: 'goles', mvp: 'MVP', pj: 'partidos', arqCero: 'arcos en cero', arqProm: 'promedio', amarillas: 'juego limpio', rojas: 'juego limpio' }
  const mejorK = pills.map(([k]) => k).sort((a, b) => puestosT[a].n - puestosT[b].n)[0]
  const mejor = mejorK ? { ...puestosT[mejorK], que: NOMBRE[mejorK] } : null
  return (
    <div className="jp-sube" style={{ borderBottom: LINEA, animationDelay: `${retraso}s` }}>
      <button type="button" onClick={onToggle} aria-expanded={abierto} className="jp-toca"
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', border: 'none', background: abierto ? 'rgba(200,245,60,.04)' : 'none', color: '#fff', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: '.9rem', lineHeight: 1.25 }}>{t.torneo?.name || 'Torneo'}</div>
          <div style={{ fontSize: '.74rem', color: T3, marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span>{t.equipo?.name || ''}</span>
            {mejor && mejor.n <= 3 && <span style={{ fontSize: '.64rem', fontWeight: 800, color: mejor.n === 1 ? ORO : LIMA }}>· {mejor.n === 1 ? `¡1° en ${mejor.que}!` : `Top ${mejor.n} en ${mejor.que}`}</span>}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontFamily: FD, fontSize: '1.9rem', lineHeight: .9, color: LIMA }}>{esArq ? (t.arqCero || 0) : t.goles}</div>
          <div style={{ fontSize: '.56rem', fontWeight: 800, letterSpacing: '.1em', color: T3 }}>{esArq ? 'EN CERO' : t.goles === 1 ? 'GOL' : 'GOLES'}</div>
        </div>
        <ChevronDown size={18} color={T3} style={{ flexShrink: 0, transition: 'transform .25s', transform: abierto ? 'rotate(180deg)' : 'none' }}/>
      </button>
      {abierto && (
        <div className="jp-sube" style={{ padding: '0 16px 16px' }}>
          {pct != null && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.76rem', color: T2, marginBottom: 5 }}>
                <span>Jugó <b style={{ color: '#fff' }}>{t.pj} de {t.deEquipo}</b> partidos de su equipo</span><b style={{ color: LIMA }}>{pct}%</b>
              </div>
              <Barra pct={pct} alto={5}/>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', textAlign: 'center', padding: '10px 0', borderTop: LINEA, borderBottom: LINEA }}>
            {(esArq
              ? [[t.arqCero || 0, 'En cero'], [t.arqRecibidos || 0, 'Recibidos'], [t.pj, 'Partidos']]
              : [[t.goles, t.goles === 1 ? 'Gol' : 'Goles'], [t.pj, 'Partidos'], [t.pj ? (t.goles / t.pj).toFixed(1) : '0.0', 'Por partido']]
            ).map(([v, e]) => (
              <div key={e}><div style={{ fontFamily: FD, fontSize: '1.5rem', lineHeight: 1 }}>{v}</div><div style={{ fontSize: '.6rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: T3, marginTop: 2 }}>{e}</div></div>
            ))}
          </div>
          {(t.amarillas > 0 || t.rojas > 0) && (
            <div style={{ fontSize: '.76rem', color: T2, marginTop: 10 }}>Tarjetas: {t.amarillas > 0 && <b style={{ color: C.gold }}>{t.amarillas} 🟨</b>}{t.amarillas > 0 && t.rojas > 0 && ' · '}{t.rojas > 0 && <b style={{ color: C.loss }}>{t.rojas} 🟥</b>}</div>
          )}
          {pills.length > 0 && (
            <>
              <div style={{ ...ETIQUETA, margin: '12px 0 8px' }}>Su puesto en el torneo</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {pills.map(([k, et]) => <Puesto key={k} p={puestosT[k]} etiqueta={et}/>)}
              </div>
            </>
          )}
          {t.torneo?.id && (
            <button type="button" onClick={onVer} className="jp-toca"
              style={{ marginTop: 14, width: '100%', minHeight: 42, borderRadius: 10, border: '1px solid rgba(255,255,255,.14)', background: 'transparent', color: '#fff', fontFamily: 'inherit', fontWeight: 800, fontSize: '.8rem', letterSpacing: '.06em', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              VER EL TORNEO <ChevronRight size={15}/>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function JugadorPublicoPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const volver = useVolver()
  const claveCache = `perfil_jugador_${id}`

  const [datos, setDatos] = useState(() => leerCacheRapido(claveCache))
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(false)
  const [tab, setTab] = useState('resumen')
  const [hoja, setHoja] = useState(null)              // qué dato se está viendo en detalle
  const [torneoAbierto, setTorneoAbierto] = useState(null)
  // Puestos ("top") frente a los demás jugadores: de toda la plataforma y de cada torneo.
  // Llegan detrás del perfil (hay que comparar con todos); se guardan para pintar al instante la próxima vez.
  const claveP = `puestos_jugador_${id}`
  const [puestos, setPuestos] = useState(() => leerCacheRapido(claveP))
  const hayJugador = !!datos?.jugador
  const top10 = useEnTop10(id)

  useEffect(() => {
    let cancelado = false
    setPuestos(leerCacheRapido(claveP))
    if (!hayJugador) return
    cargarUniverso()
      .then(u => {
        if (cancelado) return
        const p = puestosJugador(u, id)
        if (p) { setPuestos(p); guardarCacheRapido(claveP, p) }
      })
      .catch(() => { /* sin puestos: el perfil se ve igual */ })
    return () => { cancelado = true }
  }, [id, hayJugador])

  useEffect(() => {
    let cancelado = false
    setError(false)
    const cache = leerCacheRapido(claveCache)
    setDatos(cache); setCargando(!cache)
    cargarJugadorPublico(id)
      .then(r => {
        if (cancelado) return
        setDatos(r); setCargando(false)
        if (r?.jugador) guardarCacheRapido(claveCache, r)
      })
      .catch(() => { if (!cancelado) { setCargando(false); if (!cache) setError(true) } })
    return () => { cancelado = true }
  }, [id])

  useEffect(() => { window.scrollTo?.(0, 0) }, [id])

  useEffect(() => {
    if (!datos?.jugador || !esHostPropioGolmebol()) return
    const anterior = document.title
    document.title = `${datos.jugador.name} · Golmebol`
    return () => { document.title = anterior }
  }, [datos?.jugador?.name])

  if (cargando && !datos) return <PaginaCargando/>
  if (error && !datos) return <NoEncontrado que="este jugador (revisa tu conexión e intenta de nuevo)"/>
  if (!datos?.jugador) return <NoEncontrado que="este jugador"/>

  const { jugador, totales, porTorneo, partidos, equipoActual, campeonatos } = datos
  // Modo arquero: si su posición es portero o atajó en la mayoría de sus partidos, el perfil
  // muestra lo que a un arquero le importa (arcos en cero, goles recibidos, penales atajados).
  const arq = datos.arquero?.es ? datos.arquero : null
  const proximaMetaArco = arq ? META_ARCOS.find(m => arq.arcosEnCero < m) : null
  const posicion = posicionDeJugador(jugador, partidos[0]?.tournaments?.modalidad)
  const promedio = totales.pj > 0 ? (totales.goles / totales.pj).toFixed(2) : '0.00'
  const proximaMeta = META_GOLES.find(m => totales.goles < m)
  const PL = puestos?.plataforma || {}            // puestos en toda la plataforma
  const palmares = armarPalmares(datos.logros, partidos, porTorneo)
  const palmaresLogros = palmares.filas.filter(f => f.tipo !== 'participo')
  const PT = tid => puestos?.torneos?.[tid] || {}  // puestos en un torneo

  const partesNombre = String(jugador.name || '').trim().split(/\s+/)
  const nombre1 = partesNombre[0] || ''
  const nombre2 = partesNombre.slice(1).join(' ')
  const foto = jugador.photo_face_url || jugador.photo_url
  const titulos = palmares.conteo?.titulos || campeonatos.length || 0
  const totalRes = totales.g + totales.e + totales.p
  const pctEquipo = totales.deEquipo > 0 ? Math.round((totales.pj / totales.deEquipo) * 100) : 0
  const cerrarHoja = () => setHoja(null)
  const deGolmebol = p => (p ? `${p.n}° de ${p.de} jugadores` : '—')

  // ── Lo mejor de su carrera: chips cortos que se entienden de un vistazo ──
  const destacados = []
  const topPL = (k, icono, texto) => { const p = PL[k]; if (p && p.n <= 10) destacados.push({ k: 'pl-' + k, icono, texto: `${p.n === 1 ? 'El 1°' : `Top ${p.n}`} en ${texto} de Golmebol`, oro: p.n === 1, n: p.n }) }
  if (arq) { topPL('arqCero', '🧤', 'arcos en cero'); topPL('arqProm', '🧱', 'promedio de recibidos'); topPL('racha', '🔒', 'racha sin recibir gol') }
  else { topPL('goles', '⚽', 'goles'); topPL('gpp', '🎯', 'goles por partido'); topPL('mvp', '⭐', 'MVP') }
  topPL('g', '✅', 'partidos ganados')
  if (titulos > 0) destacados.push({ k: 'tit', icono: '🏆', texto: titulos === 1 ? 'Campeón de 1 torneo' : `Campeón de ${titulos} torneos`, oro: true, n: 0 })
  porTorneo.forEach(t => { const p = t.torneo?.id && PT(t.torneo.id)[arq && t.arqPj ? 'arqCero' : 'goles']; if (p && p.n === 1) destacados.push({ k: 'tt-' + t.torneo.id, icono: '👑', texto: `${arq && t.arqPj ? 'Mejor arquero' : 'Goleador'} de ${t.torneo.name}`, oro: true, n: 0 }) })
  ;(totales.marcas || []).filter(m => m.n >= 3).forEach(m => destacados.push({ k: 'm' + m.n, icono: '🎩', texto: `${m.veces} ${m.veces === 1 ? m.nombre : m.plural}`, n: 50 }))
  if (arq && arq.rachaActual > 1) destacados.push({ k: 'racha', icono: '🔥', texto: `${arq.rachaActual} partidos seguidos sin recibir gol`, n: 5 })
  destacados.sort((a, b) => a.n - b.n)

  // ── Detalle de cada número de la cabecera ──
  const torneosCon = (campo, puestoK) => porTorneo.filter(t => (t[campo] || 0) > 0).map(t => ({ id: t.torneo?.id, nombre: t.torneo?.name || 'Torneo', v: t[campo] || 0, puesto: t.torneo?.id ? PT(t.torneo.id)[puestoK] : null })).sort((a, b) => b.v - a.v)
  const HOJAS = {
    pj: { titulo: 'Partidos jugados', valor: arq ? arq.pj : totales.pj, color: '#fff', cuerpo: (
      <>
        <Fila texto="Su puesto en Golmebol" valor={deGolmebol(arq ? PL.arqPj : PL.pj)}/>
        {totales.deEquipo > 0 && <Fila texto="De los partidos de su equipo jugó" valor={`${totales.pj} de ${totales.deEquipo} (${pctEquipo}%)`}/>}
        {totalRes > 0 && <Fila texto="Ganados · empatados · perdidos" valor={<><span style={{ color: C.win }}>{totales.g}</span> · {totales.e} · <span style={{ color: C.loss }}>{totales.p}</span></>}/>}
        <PorTorneoBarras filas={torneosCon('pj', 'pj')} color="#fff"/>
      </>
    ) },
    goles: { titulo: 'Goles', valor: totales.goles, cuerpo: (
      <>
        <Fila texto="Su puesto en Golmebol" valor={deGolmebol(PL.goles)} color={LIMA}/>
        <Fila texto="Goles por partido" valor={promedio}/>
        {PL.gpp && <Fila texto="Puesto en goles por partido" valor={deGolmebol(PL.gpp)}/>}
        {totales.maxGoles >= 2 && <Fila texto="Su mejor partido" valor={`${totales.maxGoles} goles (${totales.mejorMarca})`}/>}
        <PorTorneoBarras filas={torneosCon('goles', 'goles')}/>
      </>
    ) },
    amarillas: { titulo: 'Tarjetas', valor: totales.amarillas, color: C.gold, cuerpo: (
      <>
        <Fila texto="Amarillas" valor={totales.amarillas} color={C.gold}/>
        <Fila texto="Rojas" valor={totales.rojas} color={C.loss}/>
        <Fila texto="Puesto en amarillas" valor={deGolmebol(PL.amarillas)}/>
        <div style={{ fontSize: '.76rem', color: T3, marginTop: 10, lineHeight: 1.45 }}>En tarjetas el puesto 1 es el jugador que MENOS tiene (el más limpio).</div>
        <PorTorneoBarras filas={torneosCon('amarillas', 'amarillas')} color={C.gold}/>
      </>
    ) },
    mvp: { titulo: 'Jugador del partido (MVP)', valor: totales.mvp, color: ORO, cuerpo: (
      <>
        <Fila texto="Veces elegido el mejor del partido" valor={totales.mvp} color={ORO}/>
        <Fila texto="Su puesto en Golmebol" valor={deGolmebol(PL.mvp)}/>
        {totales.pj > 0 && <Fila texto="Fue MVP en" valor={`${Math.round((totales.mvp / totales.pj) * 100)}% de sus partidos`}/>}
        <PorTorneoBarras filas={porTorneo.filter(t => t.torneo?.id).map(t => ({ id: t.torneo.id, nombre: t.torneo.name, v: (datos.logros || []).filter(l => l.tipo === 'mvp' && l.tournament_id === t.torneo.id).length, puesto: PT(t.torneo.id).mvp })).filter(f => f.v > 0).sort((a, b) => b.v - a.v)} color={ORO}/>
      </>
    ) },
    ...(arq ? {
      cero: { titulo: 'Arcos en cero', valor: arq.arcosEnCero, cuerpo: (
        <>
          <Fila texto="Partidos sin recibir gol" valor={`${arq.arcosEnCero} de ${arq.pj} (${arq.pctArcoEnCero}%)`} color={LIMA}/>
          <Fila texto="Su puesto en Golmebol" valor={deGolmebol(PL.arqCero)}/>
          <Fila texto="Mejor racha sin recibir gol" valor={`${arq.rachaMax} ${arq.rachaMax === 1 ? 'partido' : 'partidos'}`}/>
          {arq.rachaActual > 1 && <Fila texto="Racha actual" valor={`${arq.rachaActual} partidos`} color={LIMA}/>}
          <PorTorneoBarras filas={torneosCon('arqCero', 'arqCero')}/>
        </>
      ) },
      recibidos: { titulo: 'Goles recibidos', valor: arq.recibidos, color: '#fff', cuerpo: (
        <>
          <Fila texto="Goles recibidos en total" valor={arq.recibidos}/>
          <Fila texto="Por partido" valor={arq.pj > 0 ? arq.promedio.toFixed(1) : '0.0'} color={ORO}/>
          <Fila texto="Puesto en recibidos" valor={deGolmebol(PL.arqRec)}/>
          <Fila texto="Puesto en promedio" valor={deGolmebol(PL.arqProm)}/>
          <div style={{ fontSize: '.76rem', color: T3, marginTop: 10, lineHeight: 1.45 }}>En goles recibidos el puesto 1 es el arquero que MENOS recibe.</div>
          <PorTorneoBarras filas={torneosCon('arqRecibidos', 'arqProm')} color="#fff"/>
        </>
      ) },
    } : {}),
  }
  const hojaActual = hoja && HOJAS[hoja]

  return (
    <div style={{ minHeight: '100vh', background: FONDO, color: '#fff', fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', paddingBottom: '70px' }}>
      <style>{CSS}</style>
      {/* ── Cabecera ── */}
      <header style={{ position: 'relative', overflow: 'hidden', background: CABECERA, borderBottom: LINEA }}>
        <div aria-hidden="true" style={{ position: 'absolute', right: -10, top: 54, fontFamily: FD, fontSize: '8rem', lineHeight: 1, color: 'rgba(255,255,255,.025)', whiteSpace: 'nowrap', pointerEvents: 'none', userSelect: 'none' }}>
          {(nombre2 || nombre1).toUpperCase()}
        </div>
        <div style={{ position: 'relative', maxWidth: '720px', margin: '0 auto', padding: '18px 16px 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
            <BotonVolver onClick={volver}/>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <TarjetaResumenJugador jugador={jugador} totales={totales} puestos={puestos} equipoActual={equipoActual} posicion={posicion} arq={arq} porTorneo={porTorneo} logros={datos.logros} partidos={partidos}/>
              <BotonCompartir titulo={jugador.name} ruta={`/j/${jugador.id}`}/>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
            <div className="jp-sube" style={{ minWidth: 0, flex: 1, paddingBottom: 4 }}>
              <div style={{ ...ETIQUETA, color: LIMA, letterSpacing: '.22em' }}>{arq ? 'Arquero' : 'Jugador'} · Golmebol</div>
              <h1 style={{ margin: '6px 0 0', fontFamily: FD, fontWeight: 400, fontSize: 'clamp(2.4rem, 11vw, 3.4rem)', lineHeight: .88, letterSpacing: '.01em', textTransform: 'uppercase', overflowWrap: 'anywhere' }}>
                <span style={{ display: 'block', color: '#fff' }}>{nombre1}</span>
                {nombre2 && <span style={{ display: 'block', color: LIMA }}>{nombre2}</span>}
              </h1>
              {jugador.apodo && (
                <div style={{ marginTop: 8, fontFamily: FD, fontSize: 'clamp(1.15rem, 5.4vw, 1.5rem)', letterSpacing: '.02em', color: '#fff', opacity: .92, overflowWrap: 'anywhere' }}>
                  “{jugador.apodo}”
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
                {posicion && <span style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: '#10160a', background: LIMA, borderRadius: 6, padding: '4px 9px' }}>{posicion}</span>}
                {top10 && (
                  <span title="Está en el Top 10 de la portada de Golmebol" style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.06em', color: ORO, border: '1px solid rgba(242,207,107,.45)', background: 'rgba(242,207,107,.1)', borderRadius: 6, padding: '3px 8px' }}>
                    ★ #{top10.puesto} DEL TOP 10{top10.tipo === 'arquero' ? ' ARQUEROS' : ''} · MEDIA {top10.media}
                  </span>
                )}
              </div>
              {equipoActual && (
                <button type="button" onClick={() => navigate(`/e/${equipoActual.id}`)} className="jp-toca"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10, maxWidth: '100%', padding: '4px 12px 4px 4px', borderRadius: 999, border: '1px solid rgba(255,255,255,.12)', background: 'rgba(255,255,255,.05)', color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
                  <Escudo url={equipoActual.logo_url} nombre={equipoActual.name} size={24} radio={12} fondo="#fff"/>
                  <span style={{ fontSize: '.76rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{equipoActual.name}</span>
                  <ChevronRight size={14} color={T3} style={{ flexShrink: 0 }}/>
                </button>
              )}
            </div>
            <div className="jp-sube" style={{ position: 'relative', flexShrink: 0, width: 128, height: 168, animationDelay: '.08s' }}>
              <span aria-hidden="true" style={{ position: 'absolute', inset: '18% -12% 8% -12%', borderRadius: '50%', background: `radial-gradient(closest-side, ${LIMA}44, transparent)`, filter: 'blur(8px)' }}/>
              <div style={{ position: 'relative', width: 128, height: 168, borderRadius: 16, overflow: 'hidden', background: '#1a1f27', border: '1px solid rgba(255,255,255,.1)', boxShadow: '0 18px 40px -16px #000' }}>
                {foto
                  ? <FotoEncuadrada url={foto} alt={jugador.name} ancho={126} alto={166} caraAlto={0.38} ojosY={0.38}/>
                  : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><User size={52} color="#39414d"/></div>}
                <span aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '35%', background: 'linear-gradient(180deg, transparent, rgba(11,14,18,.85))' }}/>
                <span aria-hidden="true" style={{ position: 'absolute', left: '14%', right: '14%', bottom: 0, height: 3, borderRadius: 3, background: LIMA, boxShadow: `0 0 14px ${LIMA}` }}/>
                {titulos > 0 && <span style={{ position: 'absolute', left: 8, bottom: 9, fontSize: '.64rem', fontWeight: 800, letterSpacing: '.06em', color: ORO }}>🏆 {titulos} {titulos === 1 ? 'TÍTULO' : 'TÍTULOS'}</span>}
              </div>
            </div>
          </div>

          {/* Los 4 números: se tocan para ver el detalle */}
          <div className="jp-sube" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', marginTop: 20, padding: '12px 0 8px', borderTop: LINEA, borderBottom: LINEA, animationDelay: '.12s' }}>
            {arq ? (
              <>
                <Cifra primero valor={arq.pj} etiqueta="Partidos" puesto={PL.arqPj} onClick={() => setHoja('pj')}/>
                <Cifra valor={arq.arcosEnCero} etiqueta="Arcos en cero" color={LIMA} puesto={PL.arqCero} onClick={() => setHoja('cero')}/>
                <Cifra valor={arq.recibidos} etiqueta="Recibidos" puesto={PL.arqRec} onClick={() => setHoja('recibidos')}/>
                <Cifra valor={arq.pj > 0 ? arq.promedio.toFixed(1) : '0.0'} etiqueta="Por partido" color={ORO} puesto={PL.arqProm} onClick={() => setHoja('recibidos')}/>
              </>
            ) : (
              <>
                <Cifra primero valor={totales.pj} etiqueta="Partidos" puesto={PL.pj} onClick={() => setHoja('pj')}/>
                <Cifra valor={totales.goles} etiqueta="Goles" color={LIMA} puesto={PL.goles} onClick={() => setHoja('goles')}/>
                <Cifra valor={totales.amarillas} etiqueta="Amarillas" puesto={PL.amarillas} onClick={() => setHoja('amarillas')}/>
                <Cifra valor={totales.mvp} etiqueta="MVP" color={ORO} puesto={PL.mvp} onClick={() => setHoja('mvp')}/>
              </>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 9, fontSize: '.66rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: T3 }}>
            <Info size={12}/> Toca un número para ver el detalle
          </div>
        </div>
      </header>

      <div style={{ maxWidth: '720px', margin: '0 auto', padding: '0 16px' }}>
        {/* Lo mejor de su carrera */}
        {destacados.length > 0 && (
          <div className="jp-sube" style={{ padding: '16px 0 4px', animationDelay: '.16s' }}>
            <div style={{ ...ETIQUETA, marginBottom: 9 }}>Lo mejor de su carrera</div>
            <div className="jp-chips" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -16px', padding: '0 16px 4px', scrollbarWidth: 'none' }}>
              {destacados.slice(0, 7).map(d => (
                <span key={d.k} style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 13px', borderRadius: 12, fontSize: '.8rem', fontWeight: 700,
                  background: d.oro ? 'linear-gradient(180deg, rgba(242,207,107,.16), rgba(242,207,107,.06))' : 'rgba(255,255,255,.05)', border: `1px solid ${d.oro ? 'rgba(242,207,107,.35)' : 'rgba(255,255,255,.08)'}`, color: d.oro ? ORO : '#fff' }}>
                  <span style={{ fontSize: '1rem' }}>{d.icono}</span>{d.texto}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Pestañas */}
        <div role="tablist" style={{ display: 'flex', gap: 6, margin: '10px 0 16px', borderBottom: LINEA }}>
          {TABS.map(t => {
            const act = tab === t.id
            return (
              <button key={t.id} role="tab" aria-selected={act} onClick={() => setTab(t.id)} className="jp-toca"
                style={{ flex: 1, position: 'relative', border: 'none', background: 'none', padding: '12px 6px 13px', fontFamily: 'inherit', cursor: 'pointer', fontSize: '.78rem', fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', color: act ? '#fff' : 'rgba(255,255,255,.45)' }}>
                {t.label}{t.id === 'partidos' && partidos.length > 0 ? <span style={{ color: act ? LIMA : 'inherit', marginLeft: 4 }}>{partidos.length}</span> : null}
                <span aria-hidden="true" style={{ position: 'absolute', left: '18%', right: '18%', bottom: -1, height: 2, borderRadius: 2, background: act ? LIMA : 'transparent', boxShadow: act ? `0 0 12px ${LIMA}88` : 'none', transition: 'background .2s' }}/>
              </button>
            )
          })}
        </div>

        {tab === 'resumen' && (
          <>
            {totales.pj === 0 ? (
              <Seccion><Vacio>Aún no tiene partidos registrados</Vacio></Seccion>
            ) : (
              <>
                <Seccion titulo="Rendimiento">
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', textAlign: 'center' }}>
                    {(arq ? [
                      { k: 'arqPct', v: `${arq.pctArcoEnCero}%`, e: 'Arco en cero' },
                      { k: 'racha', v: arq.rachaMax, e: 'Mejor racha sin gol' },
                      { k: 'penAt', v: arq.penalesEnfrentados == null ? '—' : `${arq.penalesAtajados}/${arq.penalesEnfrentados}`, e: 'Penales atajados' },
                    ] : [
                      { k: 'gpp', v: promedio, e: 'Goles por partido', lima: true },
                      { k: 'marca', v: totales.maxGoles >= 2 ? totales.mejorMarca : '—', e: 'Su mejor partido', chico: totales.maxGoles >= 2, sub: totales.maxGoles >= 2 ? `${totales.maxGoles} goles` : null },
                      { k: 'rojas', v: totales.rojas, e: 'Rojas' },
                    ]).map((x, i) => (
                      <div key={x.e} style={{ padding: '16px 6px 14px', borderLeft: i ? LINEA : 'none' }}>
                        <div style={{ fontFamily: x.chico ? 'inherit' : FD, fontSize: x.chico ? '1rem' : '2.3rem', fontWeight: x.chico ? 900 : 400, lineHeight: x.chico ? '2.1rem' : .95, color: x.lima ? LIMA : '#fff', textTransform: x.chico ? 'uppercase' : 'none', letterSpacing: x.chico ? '.04em' : 0 }}>
                          {x.chico ? x.v : <Cuenta valor={x.v}/>}
                        </div>
                        <div style={{ fontSize: '.66rem', color: T3, fontWeight: 600, marginTop: 4, lineHeight: 1.3 }}>{x.e}{x.sub ? ` · ${x.sub}` : ''}</div>
                        {PL[x.k] && <div style={{ marginTop: 8 }}><Puesto p={PL[x.k]}/></div>}
                      </div>
                    ))}
                  </div>
                  {arq && arq.golesComoArquero > 0 && (
                    <div style={{ padding: '11px 16px', borderTop: LINEA, fontSize: '.8rem', color: T2, textAlign: 'center' }}>
                      ⚽ <b style={{ color: '#fff' }}>{arq.golesComoArquero}</b> {arq.golesComoArquero === 1 ? 'gol' : 'goles'} de arquero <Puesto p={PL.golesArq}/>
                    </div>
                  )}
                  {totales.deEquipo > 0 && (
                    <div style={{ padding: '14px 16px', borderTop: LINEA }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 8 }}>
                        <span style={{ fontSize: '.8rem', color: T2 }}>Jugó <b style={{ color: '#fff' }}>{totales.pj} de {totales.deEquipo}</b> partidos de su equipo</span>
                        <span style={{ fontFamily: FD, fontSize: '1.4rem', color: LIMA, lineHeight: 1 }}>{pctEquipo}%</span>
                      </div>
                      <Barra pct={pctEquipo}/>
                    </div>
                  )}
                  {totalRes > 0 && (
                    <div style={{ padding: '14px 16px 16px', borderTop: LINEA }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <span style={{ fontSize: '.8rem', color: T2 }}>Con su equipo ganó el <b style={{ color: C.win }}>{Math.round((totales.g / totalRes) * 100)}%</b></span>
                        <Puesto p={PL.g} etiqueta="Ganados"/>
                      </div>
                      <div style={{ display: 'flex', height: 8, borderRadius: 99, overflow: 'hidden', gap: 2, background: 'rgba(255,255,255,.05)' }}>
                        {totales.g > 0 && <span className="jp-barra" style={{ flex: totales.g, background: C.win, transformOrigin: 'left', animation: 'jpLlena .9s cubic-bezier(.2,.8,.2,1) both' }}/>}
                        {totales.e > 0 && <span style={{ flex: totales.e, background: '#8a8f98' }}/>}
                        {totales.p > 0 && <span style={{ flex: totales.p, background: C.loss }}/>}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 10, textAlign: 'center' }}>
                        {[[totales.g, 'Ganados', C.win], [totales.e, 'Empatados', '#b8bcc4'], [totales.p, 'Perdidos', C.loss]].map(([n, e, col]) => (
                          <div key={e}>
                            <div style={{ fontFamily: FD, fontSize: '1.7rem', lineHeight: 1, color: col }}><Cuenta valor={n}/></div>
                            <div style={{ fontSize: '.62rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: T3, marginTop: 3 }}>{e}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Seccion>

                <Seccion titulo={`Por torneo · ${porTorneo.length}`} retraso={.05} aside={<span style={{ fontSize: '.66rem', color: T3, fontWeight: 600 }}>Toca para abrir</span>}>
                  {porTorneo.map((t, i) => (
                    <TorneoDesplegable key={t.torneo?.id || i} t={t} arq={arq} puestosT={t.torneo?.id ? PT(t.torneo.id) : {}} retraso={.04 * i}
                      abierto={torneoAbierto === (t.torneo?.id || i)} onToggle={() => setTorneoAbierto(a => (a === (t.torneo?.id || i) ? null : (t.torneo?.id || i)))}
                      onVer={() => t.torneo?.id && navigate(`/t/${t.torneo.id}`)}/>
                  ))}
                </Seccion>

                {Object.keys(PL).length > 0 && (
                  <button type="button" onClick={() => setHoja('info')} className="jp-toca"
                    style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 auto 16px', padding: '8px 12px', border: 'none', background: 'none', color: T3, fontFamily: 'inherit', fontSize: '.74rem', fontWeight: 700, cursor: 'pointer' }}>
                    <Info size={14}/> ¿Qué significan los puestos (5° /2607)?
                  </button>
                )}
              </>
            )}
          </>
        )}

        {tab === 'partidos' && (
          <Seccion titulo={`Partidos · ${partidos.length}`}>
            {partidos.length === 0 ? <Vacio>Aún no tiene partidos registrados</Vacio> : partidos.map((s, i) => {
              const m = s.matches
              const resultado = s.team_result === 'win' ? 'G' : s.team_result === 'loss' ? 'P' : s.team_result === 'draw' ? 'E' : null
              const color = resultado === 'G' ? C.win : resultado === 'P' ? C.loss : '#8a8f98'
              return (
                <div key={s.match_id || i} role="link" tabIndex={0} onClick={() => s.tournament_id && navigate(`/t/${s.tournament_id}`)}
                  onKeyDown={e => { if (e.key === 'Enter' && s.tournament_id) navigate(`/t/${s.tournament_id}`) }}
                  className="jp-sube"
                  style={{ position: 'relative', padding: '12px 16px 12px 18px', borderBottom: i < partidos.length - 1 ? LINEA : 'none', cursor: s.tournament_id ? 'pointer' : 'default', animationDelay: `${Math.min(i, 10) * .03}s` }}>
                  {resultado && <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 10, bottom: 10, width: 3, borderRadius: '0 3px 3px 0', background: color }}/>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '.64rem', color: 'rgba(255,255,255,.42)', fontWeight: 700, letterSpacing: '.04em', marginBottom: '6px' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'uppercase' }}>{s.tournaments?.name || 'Torneo'}</span>
                    <span style={{ whiteSpace: 'nowrap' }}>{fmtFecha(m?.played_at || s.created_at)}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    {resultado && <span style={{ width: 24, height: 24, borderRadius: 7, background: `${color}22`, color, fontSize: '.72rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{resultado}</span>}
                    <div style={{ minWidth: 0, flex: 1, fontSize: '.84rem', color: T2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m?.home?.name && m?.away?.name ? <>{m.home.name} <b style={{ fontFamily: FD, fontWeight: 400, fontSize: '1.15rem', color: '#fff', padding: '0 3px' }}>{m.home_score ?? 0}-{m.away_score ?? 0}</b> {m.away.name}</> : (s.teams?.name || '')}
                    </div>
                    <div style={{ fontSize: '.78rem', whiteSpace: 'nowrap', color: T2 }}>
                      {s.fue_arquero && s.gcEquipo === 0 && <b style={{ color: LIMA }} title="Su equipo no recibió gol">🧤 arco en cero </b>}
                      {s.fue_arquero && s.gcEquipo !== 0 && (s.goals_conceded || 0) > 0 && <span>🧤 {s.goals_conceded} recib. </span>}
                      {(s.goals_scored || 0) > 0 && <b style={{ color: '#fff' }}>{s.goals_scored} ⚽ </b>}
                      {(s.yellow_cards || 0) + (s.blue_cards || 0) > 0 && <span>🟨 </span>}
                      {(s.red_cards || 0) > 0 && <span>🟥 </span>}
                      {s.es_mvp && <span title="Jugador del partido">⭐</span>}
                    </div>
                  </div>
                </div>
              )
            })}
          </Seccion>
        )}

        {tab === 'logros' && (
          <>
            {arq && (
              <Seccion titulo="Muro: arcos en cero" aside={<Puesto p={PL.arqCero}/>}>
                <div style={{ padding: '16px' }}>
                  {META_ARCOS.map((meta, i) => {
                    const logrado = arq.arcosEnCero >= meta
                    const pct = Math.min(100, Math.round((arq.arcosEnCero / meta) * 100))
                    return (
                      <div key={meta} style={{ marginBottom: '14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.8rem', fontWeight: 700, color: logrado ? LIMA : T2, marginBottom: '6px' }}>
                          <span>{logrado ? '✅' : '🧤'} {meta} {meta === 1 ? 'arco en cero' : 'arcos en cero'}</span><span>{Math.min(arq.arcosEnCero, meta)}/{meta}</span>
                        </div>
                        <Barra pct={pct} color={logrado ? ORO : LIMA} retraso={.08 * i}/>
                      </div>
                    )
                  })}
                  {!proximaMetaArco && <div style={{ fontSize: '.78rem', color: T3, textAlign: 'center' }}>Superó todas las metas</div>}
                  <div style={{ fontSize: '.8rem', color: T2, textAlign: 'center', marginTop: '6px' }}>
                    Mejor racha sin recibir gol: <b style={{ color: '#fff' }}>{arq.rachaMax}</b> {arq.rachaMax === 1 ? 'partido' : 'partidos'} <Puesto p={PL.racha}/>
                  </div>
                </div>
              </Seccion>
            )}
            {!arq && (
              <Seccion titulo="Camino a los goles" aside={<Puesto p={PL.goles} etiqueta="Goles"/>}>
                <div style={{ padding: '16px' }}>
                  {META_GOLES.map((meta, i) => {
                    const logrado = totales.goles >= meta
                    const pct = Math.min(100, Math.round((totales.goles / meta) * 100))
                    return (
                      <div key={meta} style={{ marginBottom: '14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.8rem', fontWeight: 700, color: logrado ? LIMA : T2, marginBottom: '6px' }}>
                          <span>{logrado ? '✅' : '⚽'} {meta} goles</span><span>{Math.min(totales.goles, meta)}/{meta}</span>
                        </div>
                        <Barra pct={pct} color={logrado ? ORO : LIMA} retraso={.08 * i}/>
                      </div>
                    )
                  })}
                  {proximaMeta
                    ? <div style={{ fontSize: '.8rem', color: T2, textAlign: 'center' }}>Le faltan <b style={{ color: LIMA }}>{proximaMeta - totales.goles}</b> para llegar a {proximaMeta} goles</div>
                    : <div style={{ fontSize: '.78rem', color: T3, textAlign: 'center' }}>Superó todas las metas</div>}
                </div>
              </Seccion>
            )}
            {palmaresLogros.length > 0 && (
              <Seccion titulo="Palmarés" retraso={.05} aside={<span style={{ fontSize: '.7rem', color: T3, fontWeight: 600 }}>{resumenPalmares(palmares.conteo).slice(0, 2).join(' · ')}</span>}>
                <div style={{ padding: '6px 0' }}>
                  {palmaresLogros.map((f, i) => {
                    const estiloFase = f.metal === 'oro' ? { background: 'linear-gradient(180deg,#fff1c1,#f2cf6b)', color: '#4a3300' }
                      : f.metal === 'plata' ? { background: 'linear-gradient(180deg,#f3f4f6,#c9ccd2)', color: '#2b2f36' }
                      : f.metal === 'bronce' ? { background: 'linear-gradient(180deg,#ffd9b3,#d99a62)', color: '#4a2408' }
                      : { background: 'rgba(255,255,255,.08)', color: T2 }
                    return (
                      <div key={`${f.torneoId}-${i}`} role="link" tabIndex={0}
                        onClick={() => f.torneoId && navigate(`/t/${f.torneoId}`)}
                        onKeyDown={e => { if (e.key === 'Enter' && f.torneoId) navigate(`/t/${f.torneoId}`) }}
                        style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px', cursor: f.torneoId ? 'pointer' : 'default' }}>
                        <span style={{ flexShrink: 0, minWidth: 100, textAlign: 'center', fontSize: '.62rem', fontWeight: 900, letterSpacing: '.06em', borderRadius: 6, padding: '5px 8px', ...estiloFase }}>{f.etiqueta}</span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '.86rem', fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.torneo}</div>
                          <div style={{ fontSize: '.72rem', color: T3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[f.equipo?.name, f.season].filter(Boolean).join(' · ')}</div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Seccion>
            )}
            <Seccion titulo="Reconocimientos" retraso={.1}>
              {totales.mvp === 0 && !(totales.marcas || []).length && campeonatos.length === 0 && palmares.premios.length === 0 && !(arq && (arq.penalesAtajados > 0 || arq.golesComoArquero > 0))
                ? <Vacio>Aún no tiene reconocimientos</Vacio>
                : (
                  <div style={{ padding: '6px 0' }}>
                    {arq && arq.penalesAtajados > 0 && <div style={{ padding: '10px 16px', fontSize: '.86rem', color: T2 }}>🧤 <b style={{ color: '#fff' }}>{arq.penalesAtajados}</b> {arq.penalesAtajados === 1 ? 'penal atajado' : 'penales atajados'} en tandas <Puesto p={PL.penAt}/></div>}
                    {arq && arq.golesComoArquero > 0 && <div style={{ padding: '10px 16px', fontSize: '.86rem', color: T2 }}>⚽ <b style={{ color: '#fff' }}>{arq.golesComoArquero}</b> {arq.golesComoArquero === 1 ? 'gol' : 'goles'} de arquero <Puesto p={PL.golesArq}/></div>}
                    {totales.mvp > 0 && <div style={{ padding: '10px 16px', fontSize: '.86rem', color: T2 }}>⭐ <b style={{ color: '#fff' }}>{totales.mvp}</b> {totales.mvp === 1 ? 'vez' : 'veces'} jugador del partido <Puesto p={PL.mvp}/></div>}
                    {(totales.marcas || []).map(m => <div key={m.n} style={{ padding: '10px 16px', fontSize: '.86rem', color: T2 }}>{m.n >= 3 ? '🎩' : '⚽'} <b style={{ color: '#fff' }}>{m.veces}</b> {m.veces === 1 ? m.nombre : m.plural} <span style={{ color: T3, fontSize: '.75rem' }}>({m.n >= 10 ? '10+' : m.n} goles en un partido)</span></div>)}
                    {campeonatos.length > 0 && PL.camp && <div style={{ padding: '4px 16px 8px', fontSize: '.8rem', color: T3 }}>Títulos: <b style={{ color: '#fff' }}>{campeonatos.length}</b> <Puesto p={PL.camp}/></div>}
                    {palmares.premios.map(p => (
                      <div key={p.tipo} style={{ padding: '10px 16px', fontSize: '.86rem', color: T2 }}>
                        🎖️ <b style={{ color: '#fff' }}>{p.etiqueta.charAt(0) + p.etiqueta.slice(1).toLowerCase()}</b>{p.n > 1 ? ` ×${p.n}` : ''}{p.n === 1 && p.torneos[0] ? ` · ${p.torneos[0]}` : ''}
                      </div>
                    ))}
                  </div>
                )}
            </Seccion>
          </>
        )}
      </div>

      {/* Hojas de detalle */}
      <Hoja abierta={!!hojaActual} titulo={hojaActual?.titulo} valor={hojaActual?.valor} color={hojaActual?.color || LIMA} onCerrar={cerrarHoja}>
        {hojaActual?.cuerpo}
      </Hoja>
      <Hoja abierta={hoja === 'info'} titulo="¿Qué significan los puestos?" onCerrar={cerrarHoja}>
        <div style={{ fontSize: '.9rem', color: T2, lineHeight: 1.55 }}>
          <p style={{ margin: '0 0 10px' }}><b style={{ color: '#fff' }}>5° /2607</b> quiere decir que es el <b style={{ color: '#fff' }}>quinto</b> entre <b style={{ color: '#fff' }}>2607</b> jugadores en ese dato.</p>
          <p style={{ margin: '0 0 10px' }}>Arriba y en "Rendimiento" se compara con <b style={{ color: '#fff' }}>todos los jugadores de Golmebol</b>; dentro de cada torneo, solo con los de ese torneo.</p>
          <p style={{ margin: '0 0 10px' }}>En tarjetas y goles recibidos el 1° es quien <b style={{ color: '#fff' }}>menos</b> tiene. Los promedios cuentan desde {MIN_PJ_TASA} partidos.</p>
          <p style={{ margin: 0 }}>Toca cualquier puesto para ver el ranking completo.</p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
            <Puesto p={{ n: 1, de: 120 }}/><Puesto p={{ n: 3, de: 120 }}/><Puesto p={{ n: 8, de: 120 }}/><Puesto p={{ n: 40, de: 120 }}/>
          </div>
          <div style={{ fontSize: '.74rem', color: T3, marginTop: 6 }}>Dorado: el 1° · Verde: del 2° al 3° · Blanco: top 10</div>
        </div>
      </Hoja>
    </div>
  )
}
