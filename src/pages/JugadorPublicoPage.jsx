import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ChevronRight, User } from 'lucide-react'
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
  Vacio, PaginaCargando, NoEncontrado, fmtFecha, ChipPuesto,
} from '../components/PerfilPublicoUI'

// ── Perfil PÚBLICO de un jugador (/j/:id) ───────────────────────────────────
// Solo muestra lo deportivo: nombre, foto, posición, equipo y estadísticas.
// Los datos se piden a `players_publico` (vista segura): NUNCA se muestran ni
// se piden cédula, teléfono, fecha de nacimiento ni otros datos personales.
// El panel privado del jugador (con su historial completo) sigue en /jugador.
//
// Diseño "premium" (igual que la portada del Top 10): fondo azul noche con líneas finas, acento verde lima,
// números grandes con letra de marcador, la foto grande del jugador encuadrada en la cara y, si está en el
// Top 10 de la portada, su puesto y su media.

const TABS = [
  { id: 'resumen',  label: 'Resumen' },
  { id: 'partidos', label: 'Partidos' },
  { id: 'logros',   label: 'Logros' },
]

const META_GOLES = [10, 25, 50, 100]
const META_ARCOS = [1, 3, 5, 10]

const LIMA = '#c8f53c'
const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
const FONDO = '#0b0e12'
const CABECERA = `radial-gradient(70% 60% at 85% 10%, rgba(200,245,60,.13), transparent 65%), repeating-linear-gradient(90deg, rgba(255,255,255,.03) 0 1px, transparent 1px 12.5%), linear-gradient(180deg, #121821 0%, ${FONDO} 100%)`
const CARD = { background: 'linear-gradient(180deg, #141921 0%, #10141a 100%)', border: '1px solid rgba(255,255,255,.07)', borderRadius: 18, overflow: 'hidden', marginBottom: 14 }
const ETIQUETA = { fontSize: '.62rem', fontWeight: 800, letterSpacing: '.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,.5)' }
const LINEA = '1px solid rgba(255,255,255,.06)'

// Tarjeta con título discreto (sección)
function Seccion({ titulo, aside, children }) {
  return (
    <section style={CARD}>
      {titulo && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '14px 16px 12px', borderBottom: LINEA }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 2, background: LIMA }}/>
            <span style={{ ...ETIQUETA, color: 'rgba(255,255,255,.72)' }}>{titulo}</span>
          </span>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

// Número grande de la franja de la cabecera
function Cifra({ valor, etiqueta, color = '#fff', puesto, primero }) {
  return (
    <div style={{ minWidth: 0, textAlign: 'center', padding: '4px 2px', borderLeft: primero ? 'none' : LINEA, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ fontFamily: FD, fontSize: '2.5rem', lineHeight: .9, color, letterSpacing: '.01em' }}>{valor}</div>
      <div style={{ ...ETIQUETA, fontSize: '.56rem', letterSpacing: '.14em', marginTop: 5 }}>{etiqueta}</div>
      <div style={{ marginTop: 'auto', paddingTop: 7, minHeight: 24 }}>{puesto && <ChipPuesto p={puesto} compacto/>}</div>
    </div>
  )
}

// Barra de progreso fina
function Barra({ pct, color = LIMA, alto = 6 }) {
  return (
    <div style={{ height: alto, borderRadius: 99, background: 'rgba(255,255,255,.07)', overflow: 'hidden' }}>
      <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', borderRadius: 99, background: color }}/>
    </div>
  )
}

// Pestañas con línea abajo
function PestanasPremium({ tabs, activa, onCambiar }) {
  return (
    <div role="tablist" style={{ display: 'flex', gap: 6, margin: '0 0 16px', borderBottom: LINEA }}>
      {tabs.map(t => {
        const act = activa === t.id
        return (
          <button key={t.id} role="tab" aria-selected={act} onClick={() => onCambiar(t.id)}
            style={{ flex: 1, position: 'relative', border: 'none', background: 'none', padding: '12px 6px 13px', fontFamily: 'inherit', cursor: 'pointer', fontSize: '.78rem', fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', color: act ? '#fff' : 'rgba(255,255,255,.45)' }}>
            {t.label}
            <span aria-hidden="true" style={{ position: 'absolute', left: '18%', right: '18%', bottom: -1, height: 2, borderRadius: 2, background: act ? LIMA : 'transparent', boxShadow: act ? `0 0 12px ${LIMA}88` : 'none' }}/>
          </button>
        )
      })}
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
        const j = (data?.portada_inicio?.top10?.jugadores || []).find(x => String(x.id) === String(id))
        if (vivo) setR(j ? { puesto: j.puesto, media: j.media } : null)
      }, () => {})
    return () => { vivo = false }
  }, [id])
  return r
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

  return (
    <div style={{ minHeight: '100vh', background: FONDO, color: '#fff', fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', paddingBottom: '70px' }}>
      {/* ── Cabecera ── */}
      <header style={{ position: 'relative', overflow: 'hidden', background: CABECERA, borderBottom: LINEA }}>
        {/* Apellido gigante de fondo */}
        <div aria-hidden="true" style={{ position: 'absolute', left: -6, bottom: -18, fontFamily: FD, fontSize: '9rem', lineHeight: 1, color: 'rgba(255,255,255,.025)', whiteSpace: 'nowrap', pointerEvents: 'none', userSelect: 'none' }}>
          {(nombre2 || nombre1).toUpperCase()}
        </div>
        <div style={{ position: 'relative', maxWidth: '720px', margin: '0 auto', padding: '18px 16px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
            <BotonVolver onClick={volver}/>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <TarjetaResumenJugador jugador={jugador} totales={totales} puestos={puestos} equipoActual={equipoActual} posicion={posicion} arq={arq} porTorneo={porTorneo} logros={datos.logros} partidos={partidos}/>
              <BotonCompartir titulo={jugador.name} ruta={`/j/${jugador.id}`}/>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
            {/* Nombre, posición y equipo */}
            <div style={{ minWidth: 0, flex: 1, paddingBottom: 4 }}>
              <div style={{ ...ETIQUETA, color: LIMA, letterSpacing: '.22em' }}>{arq ? 'Arquero' : 'Jugador'} · Golmebol</div>
              <h1 style={{ margin: '6px 0 0', fontFamily: FD, fontWeight: 400, fontSize: 'clamp(2.4rem, 11vw, 3.4rem)', lineHeight: .88, letterSpacing: '.01em', textTransform: 'uppercase', overflowWrap: 'anywhere' }}>
                <span style={{ display: 'block', color: '#fff' }}>{nombre1}</span>
                {nombre2 && <span style={{ display: 'block', color: LIMA }}>{nombre2}</span>}
              </h1>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
                {posicion && <span style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: '#10160a', background: LIMA, borderRadius: 6, padding: '4px 9px' }}>{posicion}</span>}
                {top10 && (
                  <span title="Está en el Top 10 de la portada de Golmebol" style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.06em', color: '#f2cf6b', border: '1px solid rgba(242,207,107,.45)', background: 'rgba(242,207,107,.1)', borderRadius: 6, padding: '3px 8px' }}>
                    ★ #{top10.puesto} DEL TOP 10 · MEDIA {top10.media}
                  </span>
                )}
              </div>
              {equipoActual && (
                <button type="button" onClick={() => navigate(`/e/${equipoActual.id}`)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10, maxWidth: '100%', padding: '4px 12px 4px 4px', borderRadius: 999, border: '1px solid rgba(255,255,255,.12)', background: 'rgba(255,255,255,.05)', color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
                  <Escudo url={equipoActual.logo_url} nombre={equipoActual.name} size={24} radio={12} fondo="#fff"/>
                  <span style={{ fontSize: '.76rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{equipoActual.name}</span>
                  <ChevronRight size={14} color="rgba(255,255,255,.5)" style={{ flexShrink: 0 }}/>
                </button>
              )}
            </div>
            {/* Foto grande, encuadrada en la cara */}
            <div style={{ position: 'relative', flexShrink: 0, width: 128, height: 168 }}>
              <span aria-hidden="true" style={{ position: 'absolute', inset: '18% -12% 8% -12%', borderRadius: '50%', background: `radial-gradient(closest-side, ${LIMA}44, transparent)`, filter: 'blur(8px)' }}/>
              <div style={{ position: 'relative', width: 128, height: 168, borderRadius: 16, overflow: 'hidden', background: '#1a1f27', border: '1px solid rgba(255,255,255,.1)', boxShadow: '0 18px 40px -16px #000' }}>
                {foto
                  ? <FotoEncuadrada url={foto} alt={jugador.name} ancho={126} alto={166} caraAlto={0.38} ojosY={0.38}/>
                  : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><User size={52} color="#39414d"/></div>}
                <span aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '35%', background: 'linear-gradient(180deg, transparent, rgba(11,14,18,.85))' }}/>
                <span aria-hidden="true" style={{ position: 'absolute', left: '14%', right: '14%', bottom: 0, height: 3, borderRadius: 3, background: LIMA, boxShadow: `0 0 14px ${LIMA}` }}/>
                {titulos > 0 && (
                  <span style={{ position: 'absolute', left: 8, bottom: 9, fontSize: '.64rem', fontWeight: 800, letterSpacing: '.06em', color: '#f2cf6b' }}>🏆 {titulos} {titulos === 1 ? 'TÍTULO' : 'TÍTULOS'}</span>
                )}
              </div>
            </div>
          </div>

          {/* Franja de números */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', marginTop: 20, padding: '14px 0 10px', borderTop: LINEA, borderBottom: LINEA }}>
            {arq ? (
              <>
                <Cifra primero valor={arq.pj} etiqueta="Partidos" puesto={PL.arqPj}/>
                <Cifra valor={arq.arcosEnCero} etiqueta="Arcos en cero" color={LIMA} puesto={PL.arqCero}/>
                <Cifra valor={arq.recibidos} etiqueta="Recibidos" puesto={PL.arqRec}/>
                <Cifra valor={arq.pj > 0 ? arq.promedio.toFixed(1) : '0.0'} etiqueta="Prom. recib." color="#f2cf6b" puesto={PL.arqProm}/>
              </>
            ) : (
              <>
                <Cifra primero valor={totales.pj} etiqueta="Partidos" puesto={PL.pj}/>
                <Cifra valor={totales.goles} etiqueta="Goles" color={LIMA} puesto={PL.goles}/>
                <Cifra valor={totales.amarillas} etiqueta="Amarillas" puesto={PL.amarillas}/>
                <Cifra valor={totales.mvp} etiqueta="MVP" color="#f2cf6b" puesto={PL.mvp}/>
              </>
            )}
          </div>
          {Object.keys(PL).length > 0 && (
            <div style={{ marginTop: 10, fontSize: '.68rem', color: 'rgba(255,255,255,.45)', lineHeight: 1.45 }}>
              El número pequeño (por ejemplo 3°) es su puesto en el ranking de Golmebol. Tócalo para ver qué mide y el ranking completo.
            </div>
          )}
        </div>
      </header>

      <div style={{ maxWidth: '720px', margin: '0 auto', padding: '8px 16px 0' }}>
        <PestanasPremium tabs={TABS} activa={tab} onCambiar={setTab}/>

        {tab === 'resumen' && (
          <>
            {totales.pj === 0 ? (
              <Seccion><Vacio>Aún no tiene partidos registrados</Vacio></Seccion>
            ) : (
              <>
                <Seccion titulo="Rendimiento">
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', textAlign: 'center' }}>
                    {(arq ? [
                      { k: 'arqPct', v: `${arq.pctArcoEnCero}%`, e: 'Partidos con arco en cero' },
                      { k: 'racha', v: arq.rachaMax, e: 'Racha sin recibir gol' },
                      { k: 'penAt', v: arq.penalesEnfrentados == null ? '—' : `${arq.penalesAtajados}/${arq.penalesEnfrentados}`, e: 'Penales atajados' },
                    ] : [
                      { k: 'gpp', v: promedio, e: 'Goles por partido', lima: true },
                      { k: 'marca', v: totales.maxGoles >= 2 ? totales.mejorMarca : '—', e: 'Mejor marca en un partido', chico: totales.maxGoles >= 2 },
                      { k: 'rojas', v: totales.rojas, e: 'Rojas' },
                    ]).map((x, i) => (
                      <div key={x.e} style={{ padding: '16px 6px 14px', borderLeft: i ? LINEA : 'none' }}>
                        <div style={{ fontFamily: x.chico ? 'inherit' : FD, fontSize: x.chico ? '1rem' : '2.3rem', fontWeight: x.chico ? 900 : 400, lineHeight: x.chico ? '2.1rem' : .95, color: x.lima ? LIMA : '#fff', textTransform: x.chico ? 'uppercase' : 'none', letterSpacing: x.chico ? '.04em' : 0 }}>{x.v}</div>
                        <div style={{ fontSize: '.66rem', color: 'rgba(255,255,255,.55)', fontWeight: 600, marginTop: 4, lineHeight: 1.3 }}>{x.e}</div>
                        {PL[x.k] && <div style={{ marginTop: 8 }}><ChipPuesto p={PL[x.k]}/></div>}
                      </div>
                    ))}
                  </div>
                  {arq && arq.golesComoArquero > 0 && (
                    <div style={{ padding: '11px 16px', borderTop: LINEA, fontSize: '.8rem', color: 'rgba(255,255,255,.7)', textAlign: 'center' }}>
                      ⚽ <b style={{ color: '#fff' }}>{arq.golesComoArquero}</b> {arq.golesComoArquero === 1 ? 'gol' : 'goles'} de arquero <ChipPuesto p={PL.golesArq}/>
                    </div>
                  )}
                  {arq && arq.rachaActual > 1 && (
                    <div style={{ padding: '11px 16px', borderTop: LINEA, fontSize: '.8rem', color: LIMA, textAlign: 'center', fontWeight: 700 }}>
                      🧤 Racha actual: {arq.rachaActual} partidos seguidos sin recibir gol
                    </div>
                  )}
                  {totales.deEquipo > 0 && (
                    <div style={{ padding: '14px 16px', borderTop: LINEA }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 8 }}>
                        <span style={{ fontSize: '.8rem', color: 'rgba(255,255,255,.7)' }}>Jugó <b style={{ color: '#fff' }}>{totales.pj} de {totales.deEquipo}</b> partidos de su equipo</span>
                        <span style={{ fontFamily: FD, fontSize: '1.4rem', color: LIMA, lineHeight: 1 }}>{pctEquipo}%</span>
                      </div>
                      <Barra pct={pctEquipo}/>
                    </div>
                  )}
                  {totalRes > 0 && (
                    <div style={{ padding: '14px 16px 16px', borderTop: LINEA }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <span style={{ fontSize: '.8rem', color: 'rgba(255,255,255,.7)' }}>Con su equipo</span>
                        <ChipPuesto p={PL.g} etiqueta="Ganados"/>
                      </div>
                      {/* Barra de ganados / empatados / perdidos */}
                      <div style={{ display: 'flex', height: 8, borderRadius: 99, overflow: 'hidden', gap: 2, background: 'rgba(255,255,255,.05)' }}>
                        {totales.g > 0 && <span style={{ flex: totales.g, background: C.win }}/>}
                        {totales.e > 0 && <span style={{ flex: totales.e, background: '#8a8f98' }}/>}
                        {totales.p > 0 && <span style={{ flex: totales.p, background: C.loss }}/>}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 10, textAlign: 'center' }}>
                        {[[totales.g, 'Ganados', C.win], [totales.e, 'Empatados', '#b8bcc4'], [totales.p, 'Perdidos', C.loss]].map(([n, e, col]) => (
                          <div key={e}>
                            <div style={{ fontFamily: FD, fontSize: '1.7rem', lineHeight: 1, color: col }}>{n}</div>
                            <div style={{ fontSize: '.62rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,.5)', marginTop: 3 }}>{e}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Seccion>

                <Seccion titulo="Por torneo">
                  {porTorneo.map((t, i) => {
                    const chips = t.torneo?.id ? (arq && t.arqPj
                      ? [['arqCero', '🧤 En cero'], ['arqProm', 'Prom. recib.'], ['pj', 'PJ'], ['amarillas', '🟨'], ['rojas', '🟥']]
                      : [['goles', '⚽'], ['pj', 'PJ'], ['mvp', 'MVP'], ['amarillas', '🟨'], ['rojas', '🟥']]
                    ).map(([k, et]) => PT(t.torneo.id)[k] ? <ChipPuesto key={k} p={PT(t.torneo.id)[k]} etiqueta={et}/> : null).filter(Boolean) : []
                    return (
                      <div key={t.torneo?.id || i} role="link" tabIndex={0} onClick={() => t.torneo?.id && navigate(`/t/${t.torneo.id}`)}
                        onKeyDown={e => { if (e.key === 'Enter' && t.torneo?.id) navigate(`/t/${t.torneo.id}`) }}
                        style={{ padding: '14px 16px', borderBottom: i < porTorneo.length - 1 ? LINEA : 'none', cursor: t.torneo?.id ? 'pointer' : 'default' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 800, fontSize: '.9rem', color: '#fff', lineHeight: 1.25 }}>{t.torneo?.name || 'Torneo'}</div>
                            <div style={{ fontSize: '.74rem', color: 'rgba(255,255,255,.5)', marginTop: 2 }}>{t.equipo?.name || ''}{t.equipo?.name ? ' · ' : ''}{t.deEquipo ? `jugó ${t.pj} de ${t.deEquipo} partidos` : `${t.pj} ${t.pj === 1 ? 'partido' : 'partidos'}`}</div>
                          </div>
                          {/* El número principal del torneo */}
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            {arq && t.arqPj ? (
                              <>
                                <div style={{ fontFamily: FD, fontSize: '1.9rem', lineHeight: .9, color: LIMA }}>{t.arqCero || 0}</div>
                                <div style={{ fontSize: '.58rem', fontWeight: 800, letterSpacing: '.1em', color: 'rgba(255,255,255,.5)' }}>EN CERO · {t.arqRecibidos || 0} RECIB.</div>
                              </>
                            ) : (
                              <>
                                <div style={{ fontFamily: FD, fontSize: '1.9rem', lineHeight: .9, color: LIMA }}>{t.goles}</div>
                                <div style={{ fontSize: '.58rem', fontWeight: 800, letterSpacing: '.1em', color: 'rgba(255,255,255,.5)' }}>{t.goles === 1 ? 'GOL' : 'GOLES'}</div>
                              </>
                            )}
                            {(t.amarillas > 0 || t.rojas > 0) && (
                              <div style={{ fontSize: '.68rem', marginTop: 3, color: 'rgba(255,255,255,.6)' }}>
                                {t.amarillas > 0 && <span style={{ color: C.gold }}>{t.amarillas} 🟨</span>}{t.amarillas > 0 && t.rojas > 0 && ' · '}{t.rojas > 0 && <span style={{ color: C.loss }}>{t.rojas} 🟥</span>}
                              </div>
                            )}
                          </div>
                          <ChevronRight size={16} color="rgba(255,255,255,.3)" style={{ flexShrink: 0 }}/>
                        </div>
                        {chips.length > 0 && <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 9 }}>{chips}</div>}
                      </div>
                    )
                  })}
                </Seccion>

                {Object.keys(PL).length > 0 && (
                  <div style={{ fontSize: '.68rem', color: 'rgba(255,255,255,.38)', lineHeight: 1.5, padding: '0 4px 16px' }}>
                    <b>Puestos:</b> en la cabecera y el rendimiento se compara con todos los jugadores de Golmebol; en cada torneo, con los de ese torneo. En tarjetas y goles recibidos el #1 es quien menos tiene. Los promedios cuentan desde {MIN_PJ_TASA} partidos.
                  </div>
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
                  style={{ position: 'relative', padding: '12px 16px 12px 18px', borderBottom: i < partidos.length - 1 ? LINEA : 'none', cursor: s.tournament_id ? 'pointer' : 'default' }}>
                  {resultado && <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 10, bottom: 10, width: 3, borderRadius: '0 3px 3px 0', background: color }}/>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '.64rem', color: 'rgba(255,255,255,.42)', fontWeight: 700, letterSpacing: '.04em', marginBottom: '6px' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'uppercase' }}>{s.tournaments?.name || 'Torneo'}</span>
                    <span style={{ whiteSpace: 'nowrap' }}>{fmtFecha(m?.played_at || s.created_at)}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    {resultado && <span style={{ width: 24, height: 24, borderRadius: 7, background: `${color}22`, color, fontSize: '.72rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{resultado}</span>}
                    <div style={{ minWidth: 0, flex: 1, fontSize: '.84rem', color: 'rgba(255,255,255,.75)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m?.home?.name && m?.away?.name ? <>{m.home.name} <b style={{ fontFamily: FD, fontWeight: 400, fontSize: '1.15rem', color: '#fff', padding: '0 3px' }}>{m.home_score ?? 0}-{m.away_score ?? 0}</b> {m.away.name}</> : (s.teams?.name || '')}
                    </div>
                    <div style={{ fontSize: '.78rem', whiteSpace: 'nowrap', color: 'rgba(255,255,255,.75)' }}>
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
              <Seccion titulo="Muro: arcos en cero" aside={<ChipPuesto p={PL.arqCero}/>}>
                <div style={{ padding: '16px' }}>
                  {META_ARCOS.map(meta => {
                    const logrado = arq.arcosEnCero >= meta
                    const pct = Math.min(100, Math.round((arq.arcosEnCero / meta) * 100))
                    return (
                      <div key={meta} style={{ marginBottom: '14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.8rem', fontWeight: 700, color: logrado ? LIMA : 'rgba(255,255,255,.75)', marginBottom: '6px' }}>
                          <span>{logrado ? '✅' : '🧤'} {meta} {meta === 1 ? 'arco en cero' : 'arcos en cero'}</span><span>{Math.min(arq.arcosEnCero, meta)}/{meta}</span>
                        </div>
                        <Barra pct={pct} color={logrado ? '#f2cf6b' : LIMA}/>
                      </div>
                    )
                  })}
                  {!proximaMetaArco && <div style={{ fontSize: '.78rem', color: 'rgba(255,255,255,.55)', textAlign: 'center' }}>Superó todas las metas</div>}
                  <div style={{ fontSize: '.8rem', color: 'rgba(255,255,255,.6)', textAlign: 'center', marginTop: '6px' }}>
                    Mejor racha sin recibir gol: <b style={{ color: '#fff' }}>{arq.rachaMax}</b> {arq.rachaMax === 1 ? 'partido' : 'partidos'} <ChipPuesto p={PL.racha}/>
                  </div>
                </div>
              </Seccion>
            )}
            {!arq && (
              <Seccion titulo="Camino a los goles" aside={<ChipPuesto p={PL.goles} etiqueta="Goles"/>}>
                <div style={{ padding: '16px' }}>
                  {META_GOLES.map(meta => {
                    const logrado = totales.goles >= meta
                    const pct = Math.min(100, Math.round((totales.goles / meta) * 100))
                    return (
                      <div key={meta} style={{ marginBottom: '14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.8rem', fontWeight: 700, color: logrado ? LIMA : 'rgba(255,255,255,.75)', marginBottom: '6px' }}>
                          <span>{logrado ? '✅' : '⚽'} {meta} goles</span><span>{Math.min(totales.goles, meta)}/{meta}</span>
                        </div>
                        <Barra pct={pct} color={logrado ? '#f2cf6b' : LIMA}/>
                      </div>
                    )
                  })}
                  {!proximaMeta && <div style={{ fontSize: '.78rem', color: 'rgba(255,255,255,.55)', textAlign: 'center' }}>Superó todas las metas</div>}
                </div>
              </Seccion>
            )}
            {palmaresLogros.length > 0 && (
              <Seccion titulo="Palmarés" aside={<span style={{ fontSize: '.7rem', color: 'rgba(255,255,255,.55)', fontWeight: 600 }}>{resumenPalmares(palmares.conteo).slice(0, 2).join(' · ')}</span>}>
                <div style={{ padding: '6px 0' }}>
                  {palmaresLogros.map((f, i) => {
                    const estiloFase = f.metal === 'oro' ? { background: 'linear-gradient(180deg,#fff1c1,#f2cf6b)', color: '#4a3300' }
                      : f.metal === 'plata' ? { background: 'linear-gradient(180deg,#f3f4f6,#c9ccd2)', color: '#2b2f36' }
                      : f.metal === 'bronce' ? { background: 'linear-gradient(180deg,#ffd9b3,#d99a62)', color: '#4a2408' }
                      : { background: 'rgba(255,255,255,.08)', color: 'rgba(255,255,255,.75)' }
                    return (
                      <div key={`${f.torneoId}-${i}`} role="link" tabIndex={0}
                        onClick={() => f.torneoId && navigate(`/t/${f.torneoId}`)}
                        onKeyDown={e => { if (e.key === 'Enter' && f.torneoId) navigate(`/t/${f.torneoId}`) }}
                        style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px', cursor: f.torneoId ? 'pointer' : 'default' }}>
                        <span style={{ flexShrink: 0, minWidth: 100, textAlign: 'center', fontSize: '.62rem', fontWeight: 900, letterSpacing: '.06em', borderRadius: 6, padding: '5px 8px', ...estiloFase }}>{f.etiqueta}</span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '.86rem', fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.torneo}</div>
                          <div style={{ fontSize: '.72rem', color: 'rgba(255,255,255,.5)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[f.equipo?.name, f.season].filter(Boolean).join(' · ')}</div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Seccion>
            )}
            <Seccion titulo="Reconocimientos">
              {totales.mvp === 0 && !(totales.marcas || []).length && campeonatos.length === 0 && palmares.premios.length === 0 && !(arq && (arq.penalesAtajados > 0 || arq.golesComoArquero > 0))
                ? <Vacio>Aún no tiene reconocimientos</Vacio>
                : (
                  <div style={{ padding: '6px 0' }}>
                    {arq && arq.penalesAtajados > 0 && <div style={{ padding: '10px 16px', fontSize: '.86rem', color: 'rgba(255,255,255,.8)' }}>🧤 <b>{arq.penalesAtajados}</b> {arq.penalesAtajados === 1 ? 'penal atajado' : 'penales atajados'} en tandas <ChipPuesto p={PL.penAt}/></div>}
                    {arq && arq.golesComoArquero > 0 && <div style={{ padding: '10px 16px', fontSize: '.86rem', color: 'rgba(255,255,255,.8)' }}>⚽ <b>{arq.golesComoArquero}</b> {arq.golesComoArquero === 1 ? 'gol' : 'goles'} de arquero <ChipPuesto p={PL.golesArq}/></div>}
                    {totales.mvp > 0 && <div style={{ padding: '10px 16px', fontSize: '.86rem', color: 'rgba(255,255,255,.8)' }}>⭐ <b>{totales.mvp}</b> {totales.mvp === 1 ? 'vez' : 'veces'} jugador del partido <ChipPuesto p={PL.mvp}/></div>}
                    {(totales.marcas || []).map(m => <div key={m.n} style={{ padding: '10px 16px', fontSize: '.86rem', color: 'rgba(255,255,255,.8)' }}>{m.n >= 3 ? '🎩' : '⚽'} <b>{m.veces}</b> {m.veces === 1 ? m.nombre : m.plural} <span style={{ color: 'rgba(255,255,255,.45)', fontSize: '.75rem' }}>({m.n >= 10 ? '10+' : m.n} goles en un partido)</span></div>)}
                    {campeonatos.length > 0 && PL.camp && <div style={{ padding: '4px 16px 8px', fontSize: '.8rem', color: 'rgba(255,255,255,.55)' }}>Títulos: <b style={{ color: '#fff' }}>{campeonatos.length}</b> <ChipPuesto p={PL.camp}/></div>}
                    {palmares.premios.map(p => (
                      <div key={p.tipo} style={{ padding: '10px 16px', fontSize: '.86rem', color: 'rgba(255,255,255,.8)' }}>
                        🎖️ <b>{p.etiqueta.charAt(0) + p.etiqueta.slice(1).toLowerCase()}</b>{p.n > 1 ? ` ×${p.n}` : ''}{p.n === 1 && p.torneos[0] ? ` · ${p.torneos[0]}` : ''}
                      </div>
                    ))}
                  </div>
                )}
            </Seccion>
          </>
        )}
      </div>
    </div>
  )
}
