import { PantallaCargando } from '../components/PantallaCargando'
import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/authStore'
import { PREDIX_ACTIVO } from '../lib/funcionesActivas'
import { leerPerfilPrevio, guardarPerfilPrevio, leerCopiaPerfil, guardarCopiaPerfil, olvidarPerfilGuardado } from '../lib/perfilPrevio'
import PlayerCard from '../components/card/PlayerCard'
import { CARD_DESIGNS } from '../components/card/designs/cardDesigns'
import StatRankingModal from '../components/card/StatRankingModal'
import MisPuestos from '../components/card/MisPuestos'
import { useMediaJugador } from '../lib/mediaJugador'
import { abrirSeccion } from '../components/jugador/juegoEstilo'
import ColeccionTarjetas from '../components/card/ColeccionTarjetas'
import InicioJugador from '../components/jugador/InicioJugador'
import { obtenerAgregado, misPuestos } from '../lib/rankingsJugadores'
import { calcularNovedades } from '../lib/novedadesJugador'
import { arteDe, NOMBRE_NIVEL, poligonoCss } from '../components/card/designs/cardArte'
import CardProgressSection from '../components/card/CardProgressSection'
import SponsorSplash from '../components/card/SponsorSplash'
import { EncabezadoPanel, Saludo, CuerpoPanel, TarjetaPanel, BotonVerde, BotonContorno, FilaPanel, MasOpciones, BotonVolver, G } from '../components/PanelUI'
import { Target, Newspaper, Layers, Printer, Hourglass, Wallet } from 'lucide-react'
import SubidaFotoJugador, { EjemploFotoPerfil, EjemploFotoTarjeta } from '../components/SubidaFotoJugador'
import { fmtHoraDate } from '../lib/horaHelpers'
import { abrirChatAyuda } from '../lib/abrirChat'
import { celebrar } from '../lib/celebracion'

const TABS = [
  { id: 'tarjeta',   label: 'Mi Tarjeta', icon: '🃏' },
  { id: 'historial', label: 'Historial',  icon: '📋' },
  ...(PREDIX_ACTIVO ? [{ id: 'predix', label: 'Predix', icon: '🎯' }] : []),
]

// Fondo ambiental detrás de la tarjeta: degradés en capas + textura fina + viñeta,
// en vez de un único radial-gradient plano. Se adapta al color de la tarjeta activa.
function CardStageBackground({ color }) {
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', zIndex: 0, pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', inset: 0, background: '#07070e' }}/>
      <div style={{
        position: 'absolute', inset: 0,
        background: `
          radial-gradient(ellipse 80% 55% at 50% -8%, ${color}30 0%, transparent 62%),
          radial-gradient(ellipse 55% 38% at 6% 100%, ${color}1c 0%, transparent 60%),
          radial-gradient(ellipse 55% 38% at 96% 92%, ${color}1c 0%, transparent 60%)
        `,
        transition: 'background .5s ease',
      }}/>
      <div style={{ position: 'absolute', inset: 0, opacity: .05, backgroundImage: 'repeating-linear-gradient(118deg, #fff 0px, #fff 1px, transparent 1px, transparent 28px)' }}/>
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 100% 75% at 50% 38%, transparent 48%, rgba(3,3,8,.55) 100%)' }}/>
    </div>
  )
}

function NotifBanner({ notifs, onDismiss }) {
  const [idx, setIdx] = useState(0)
  if (!notifs || notifs.length === 0) return null
  const n = notifs[idx]
  return (
    <div style={{ background: '#161616', borderBottom: `2px solid ${n.color}`, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
      <span style={{ fontSize: '1.3rem', flexShrink: 0 }}>{n.icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '.95rem', fontWeight: '800', color: '#fff' }}>{n.titulo}</div>
        <div style={{ fontSize: '.85rem', color: '#c9c9c9', marginTop: '2px', lineHeight: 1.35 }}>{n.texto}</div>
      </div>
      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
        {n.accion && (
          <button onClick={n.accion.fn}
            style={{ padding: '8px 12px', minHeight: '36px', background: n.color, border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.82rem', fontWeight: '800', whiteSpace: 'nowrap' }}>
            {n.accion.label}
          </button>
        )}
        {notifs.length > 1 && idx < notifs.length - 1 && (
          <button onClick={() => setIdx(i => i + 1)}
            style={{ padding: '8px 10px', minHeight: '36px', background: 'rgba(255,255,255,.1)', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#c9c9c9', fontSize: '.82rem' }}>
            {idx + 1}/{notifs.length} →
          </button>
        )}
        <button onClick={() => onDismiss(n.id)}
          style={{ padding: '8px 10px', minHeight: '36px', background: 'none', border: 'none', cursor: 'pointer', color: '#8a8a8a', fontSize: '1.1rem', lineHeight: 1 }}>✕</button>
      </div>
    </div>
  )
}

// Perfil ya cargado: en memoria para volver rápido dentro de la sesión, y copiado en el celular
// (atado al usuario) para que la próxima vez que entre se vea de inmediato mientras se actualiza.
let CACHE_PERFIL = leerCopiaPerfil()
function guardarCopiaEnCelular() { if (CACHE_PERFIL) guardarCopiaPerfil(CACHE_PERFIL) }

// Préstamos: solo lo ven las cuentas autorizadas en prest_admins (la base lo decide, no el celular)
function usePrestamosAcceso(userId) {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    if (!userId) return
    let vivo = true
    supabase.rpc('prest_es_admin').then(({ data, error }) => { if (vivo && !error) setOk(!!data) })
    return () => { vivo = false }
  }, [userId])
  return ok
}

function TarjetaPrestamos({ onAbrir }) {
  return (
    <button type="button" onClick={onAbrir}
      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 14, padding: '16px 18px', borderRadius: 18, border: 'none', cursor: 'pointer', textAlign: 'left', marginBottom: 14,
        background: 'linear-gradient(120deg, #5b3fa8, #7c5cd6)', color: '#fff', boxShadow: '0 10px 26px rgba(91,63,168,.35)' }}>
      <span style={{ width: 48, height: 48, borderRadius: 14, background: 'rgba(255,255,255,.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Wallet size={26}/></span>
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontWeight: 900, fontSize: '1.2rem' }}>Préstamos</span>
        <span style={{ display: 'block', opacity: .85, fontSize: '.92rem' }}>Planilla del día, pagos y clientes</span>
      </span>
      <span style={{ fontSize: '1.6rem', fontWeight: 900 }}>›</span>
    </button>
  )
}

export default function PlayerHomePage() {
  const navigate   = useNavigate()
  const { user }   = useAuthStore() // ya validado por PlayerRoute — evita otra ida y vuelta al login
  const prestamosOk = usePrestamosAcceso(user?.id)
  const [player,            setPlayer]            = useState(null)
  const [stats,             setStats]             = useState(null)
  const [torneos,           setTorneos]           = useState([])
  const [historial,         setHistorial]         = useState([])
  const [logrosTorneo,      setLogrosTorneo]      = useState([])    // MVP, campeón, goleador… (para "Mi carrera")
  const [historialListo,    setHistorialListo]    = useState(false)
  const [sponsors,          setSponsors]          = useState([])
  const [cardLevelProgress, setCardLevelProgress] = useState([])
  const [tarjetasCustom,    setTarjetasCustom]    = useState([]) // tarjetas custom de BD
  const [loading,           setLoading]           = useState(true)
  const [tab,               setTab]               = useState('inicio')
  const [cardType,          setCardType]          = useState('nivel1_verde')
  const [showSelector,      setShowSelector]      = useState(false)
  const [guardandoCard,     setGuardandoCard]     = useState(false)
  const [previewCard,       setPreviewCard]       = useState(null)
  const [previewLogros,     setPreviewLogros]     = useState([])
  const [nuevasTarjetas,    setNuevasTarjetas]    = useState([])
  const [notifIndex,        setNotifIndex]        = useState(0)
  const [rankingModal,      setRankingModal]      = useState(null)
  // La primera vez, un brillo suave invita a tocar los números; se apaga cuando la persona toca uno
  const [pistaTops,         setPistaTops]         = useState(() => { try { return !localStorage.getItem('gm_pista_tops') } catch { return true } })
  function abrirRanking(k) {
    setRankingModal(k)
    if (pistaTops) { setPistaTops(false); try { localStorage.setItem('gm_pista_tops', '1') } catch { /* sin almacenamiento */ } }
  }
  const [notifs,            setNotifs]            = useState([])
  const [splashPreview,     setSplashPreview]     = useState(null)
  const [pendingPreview,    setPendingPreview]    = useState(null)
  const [sinEquipo,         setSinEquipo]         = useState(false) // no está en ningún equipo → solo PREDIX
  // Logros, progreso y stats precargados UNA vez: así al tocar cualquier
  // tarjeta la lista de logros sale AL INSTANTE (antes eran 3 consultas por toque)
  const [logrosData,        setLogrosData]        = useState(null)
  const [proximo,           setProximo]           = useState(undefined) // próximo partido programado (null = no hay; undefined = aún buscando)
  const [proximos,          setProximos]          = useState([])        // todos sus próximos partidos programados (carrusel del inicio)
  const [puestos,           setPuestos]           = useState(null)      // mis puestos en los rankings globales
  const [novedades,         setNovedades]         = useState([])        // qué cambió desde la última visita
  const datosFrescos = useRef(false)                                    // true cuando las estadísticas ya vienen de la base (no de la copia guardada)
  const [previewLogrosListo, setPreviewLogrosListo] = useState(false) // ya terminó de buscar (aunque no haya logros)
  const [equiposDueno,      setEquiposDueno]      = useState([]) // equipos de los que este jugador es dueño

  useEffect(() => { fetchTodo() }, [])

  async function fetchTodo() {
    // Si ya se cargó el perfil en esta sesión, se muestra de una con eso y se
    // refresca por detrás (sin pantalla de "Cargando...").
    const c = CACHE_PERFIL && user && CACHE_PERFIL.userId === user.id ? CACHE_PERFIL : null
    if (c) {
      setPlayer(c.player); if (c.player.card_type) setCardType(c.player.card_type)
      setStats(c.stats); setTorneos(c.torneos); setSponsors(c.sponsors); setCardLevelProgress(c.clp)
      setTarjetasCustom(c.tarjetasCustom); setEquiposDueno(c.equiposDueno); setSinEquipo(c.sinEquipo)
      setHistorial(c.historial || []); setLogrosTorneo(c.logrosTorneo || []); if (c.logrosData) setLogrosData(c.logrosData)
      setLoading(false)
    } else {
      setLoading(true)
    }

    // PlayerRoute ya garantiza que hay usuario logueado antes de mostrar esta
    // página, así que usamos el user del store en vez de volver a pedirlo a
    // Supabase (era una ida y vuelta extra en cada entrada).
    if (!user) { navigate('/jugador/login'); return }

    // Todo lo que depende del jugador se pide junto (solo necesita su id y cédula).
    function pedirDependientes(pid, cedula) {
      return Promise.all([
      // Solo las columnas que usan las estadísticas (antes traía todas), de la más reciente a la más vieja (para la racha)
      supabase.from('player_match_stats').select('goals_scored, goals_conceded, team_result, yellow_cards, red_cards, blue_cards, fue_arquero, team_id, created_at').eq('player_id', pid).order('created_at', { ascending: false }),
      supabase.from('tournament_logros').select('tipo').eq('player_id', pid).eq('tipo', 'campeon'),
      supabase.from('sponsors').select('*').eq('activo', true),
      supabase
        .from('player_card_level_progress')
        .select('*, card_levels(card_design_id, card_id, logros_requeridos)')
        .eq('player_id', pid),
      supabase.from('cards').select('*, card_levels(*)').gt('orden', 4).order('orden'),
      supabase
        .from('tournament_player_registrations')
        .select('*, teams(id,name,logo_url), tournaments(id,name,modalidad,season,logo_url)')
        .eq('player_id', pid).eq('activo', true),
      supabase.from('team_players').select('id, team_id, activo').eq('player_id', pid),
      // Predix apagado: no se pide nada de Predix (entra más rápido)
      PREDIX_ACTIVO ? supabase.from('predicciones').select('puntos_ganados, match_id').eq('player_id', pid).eq('resuelta', true).gt('puntos_ganados', 0) : Promise.resolve({ data: [] }),
      PREDIX_ACTIVO ? supabase.from('player_notifications').select('*').eq('player_id', pid).eq('tipo', 'predix_ronda').eq('leida', false) : Promise.resolve({ data: [] }),
      // ¿Es DUEÑO de algún equipo? Va en el mismo Promise.all (no encadenado
      // después) para que "sinEquipo" ya lo tenga en cuenta abajo — si no, un
      // dueño que no está en ninguna plantilla quedaba atrapado en la
      // pantalla de "solo PREDIX" antes de que esto terminara de llegar.
      cedula
        ? (async () => {
            const r = await supabase.rpc('mis_equipos_dueno')
            if (!r.error) return r
            // base sin migrar: consulta directa de antes
            return supabase.from('teams').select('id, name, created_at').eq('representante_cedula', String(cedula))
          })()
        : Promise.resolve({ data: [] }),
      supabase.from('player_notifications').select('*').eq('player_id', pid).eq('tipo', 'nueva_tarjeta').eq('leida', false),
      ])
    }

    // Con el id del jugador guardado al iniciar sesión, las consultas salen AL MISMO TIEMPO que el perfil
    // (antes esperaban a que el perfil llegara: dos viajes seguidos a la base).
    const previo = leerPerfilPrevio(user.id)
    let depPromise = previo ? pedirDependientes(previo.playerId, previo.cedula) : null
    const { data: p } = await supabase.from('players').select('*').eq('user_id', user.id).single()
    if (!p) { navigate('/jugador/login'); return }
    // Si el id guardado no era el de este perfil (no debería pasar), se piden de nuevo con el correcto
    if (depPromise && p.id !== previo.playerId) { depPromise.catch(() => {}); depPromise = null }
    guardarPerfilPrevio(user.id, p.id, p.numero_cedula)
    // Árbitro puro (no es también jugador): este portal no es para él, va directo a su portal
    if (p.rol === 'arbitro') { navigate(p.es_arbitro_lider ? '/arbitro/lider' : '/arbitro'); return }
    // Acudiente puro (no es también jugador): este portal no es para él, va directo al suyo
    if (p.es_acudiente && p.rol !== 'profesor' && !p.es_profesor && !p.es_profesor_coordinador) { navigate('/acudiente'); return }
    // Jugador de escuela (niño/a): tiene su propia tarjeta, no este portal
    if (p.es_jugador_escuela) { navigate('/mi-tarjeta'); return }
    // Nota: un profesor de escuela que también es jugador de torneo SÍ puede entrar
    // aquí (ej. desde el botón "Ver mis torneos" en su portal de escuela) — por eso
    // ya no se le saca automáticamente de este portal.

    // Golmebol es gratis — ya no se saca al jugador por membresía vencida/inactiva.
    setPlayer(p)
    if (p.card_type) setCardType(p.card_type)

    // Todas estas consultas solo dependen de p.id (o de nada), así que salen
    // todas juntas en vez de una detrás de otra — antes era una cadena de 10
    // idas y vueltas secuenciales a la base de datos, la razón principal de
    // que esta pantalla tardara tanto en entrar.
    const [
      { data: rawStats },
      { data: logrosJug },
      { data: spons },
      { data: clp },
      { data: customCards },
      { data: regs },
      { data: tps },
      { data: predsResueltas },
      { data: rondaNotifs },
      { data: equiposDuenoData },
      { data: playerNotifs },
    ] = await (depPromise || pedirDependientes(p.id, p.numero_cedula))

    const raw       = rawStats || []
    const pj        = raw.length
    const goles     = raw.reduce((s, r) => s + (r.goals_scored   || 0), 0)
    const recibidos = raw.reduce((s, r) => s + (r.goals_conceded || 0), 0)
    const pg        = raw.filter(r => r.team_result === 'win').length
    const pe        = raw.filter(r => r.team_result === 'draw').length
    const pp        = raw.filter(r => r.team_result === 'loss').length
    const eficacia  = pj > 0 ? Math.round((pg / pj) * 100) : 0
    const esPort    = p.posicion_futbol5 === 'Portero' || p.posicion_futbol7 === 'Portero' || p.posicion_futbol11 === 'Portero'
    const esDefensa = !esPort && (p.posicion_futbol5?.includes('Defens') || p.posicion_futbol7?.includes('Defens') || p.posicion_futbol11?.includes('Defens'))
    const promedio  = pj > 0 ? parseFloat((esPort ? recibidos / pj : goles / pj).toFixed(2)) : 0
    // Stats adicionales
    const amarillas    = raw.reduce((s, r) => s + (r.yellow_cards || 0), 0)
    const rojas        = raw.reduce((s, r) => s + (r.red_cards    || 0), 0)
    const azules       = raw.reduce((s, r) => s + (r.blue_cards   || 0), 0)
    const vallasCero   = esPort ? raw.filter(r => r.goals_conceded === 0).length : 0
    const golesComoJug = raw.filter(r=>!r.fue_arquero).reduce((s,r)=>s+(r.goals_scored||0),0)
    const golesComoArq = raw.filter(r=>r.fue_arquero).reduce((s,r)=>s+(r.goals_scored||0),0)

    let rachaVictorias = 0
    for (const r of raw) { // ya viene de la más reciente a la más vieja
      if (r.team_result === 'win') rachaVictorias++
      else break
    }

    const titulos = (logrosJug || []).length

    const statsCalc = { pj, goles, recibidos, pg, pe, pp, eficacia, promedio, rachaVictorias, titulos, esPortero: esPort, esDefensa, amarillas, rojas, azules, vallasCero, golesComoJug, golesComoArq }
    setStats(statsCalc)
    datosFrescos.current = true

    setSponsors(spons || [])
    setCardLevelProgress(clp || [])
    setTarjetasCustom(customCards || [])
    setTorneos(regs || [])

    setEquiposDueno(equiposDuenoData || [])
    // Escudos de los equipos de los que es dueño (la consulta de dueños no trae el logo).
    // Se completan los mismos objetos, así la copia guardada en el celular también queda con el escudo.
    const idsDueno = (equiposDuenoData || []).filter(e => e.id && !e.logo_url).map(e => e.id)
    if (idsDueno.length) {
      supabase.from('teams').select('id, logo_url').in('id', idsDueno).then(({ data }) => {
        if (!data?.length) return
        data.forEach(t => { const e = equiposDuenoData.find(x => x.id === t.id); if (e) e.logo_url = t.logo_url || null })
        setEquiposDueno([...equiposDuenoData])
      })
    }

    // ¿Está registrado como jugador en algún equipo (torneo o plantilla)? Si
    // tampoco es DUEÑO de ninguno, ahí sí su portal se limita a PREDIX — ser
    // dueño sin estar en la plantilla cuenta como "tener equipo".
    setSinEquipo((regs || []).length === 0 && (tps || []).length === 0 && (equiposDuenoData || []).length === 0)

    // Precargar TODOS los logros + progreso + stats en paralelo (sin bloquear
    // la pantalla): cuando el jugador toque una tarjeta, el show sale de una.
    Promise.all([
      supabase.from('achievements').select('*'),
      supabase.from('player_achievement_progress').select('*').eq('player_id', p.id),
      supabase.from('player_stats_cache').select('*').eq('player_id', p.id).single(),
      supabase.from('card_levels').select('*'),
    ]).then(([a, pr, ca, cl]) => {
      const progresoMap = {}
      ;(pr.data || []).forEach(x => { progresoMap[x.achievement_id] = x })
      const ld = { achievements: a.data || [], progresoMap, cache: ca.data || {}, cardLevels: cl.data || [] }
      setLogrosData(ld)
      if (CACHE_PERFIL?.userId === user.id) { CACHE_PERFIL.logrosData = ld; guardarCopiaEnCelular() }
    }).catch(() => {})

    // NOTIFICACIONES
    const notifsList = []
    const dismissed  = JSON.parse(localStorage.getItem('golmebol_notifs_dismissed') || '[]')

    const ahora = new Date()

    // Aviso del partido de las próximas 24 h: se busca DESPUÉS de mostrar la
    // pantalla (no bloquea la entrada) y se agrega arriba de la lista.
    const cargarProximoPartido = async () => {
      // Todos los equipos en los que juega: inscripciones a torneos, plantillas y los equipos con los que
      // jugó en los últimos 90 días (antes solo se miraban las inscripciones y se perdían partidos de su otro equipo)
      const hace90 = Date.now() - 90 * 24 * 60 * 60 * 1000
      const idsEquipos = [...new Set([
        ...(regs || []).map(r => r.team_id),
        ...(tps || []).filter(t => t.activo !== false).map(t => t.team_id),
        ...raw.filter(r => r.created_at && new Date(r.created_at).getTime() > hace90).map(r => r.team_id),
      ].filter(Boolean))]
      if (idsEquipos.length === 0) { setProximo(null); setProximos([]); return }
      // Antes solo se buscaban los partidos donde el equipo era LOCAL: de visitante nunca avisaba.
      const lista = idsEquipos.join(',')
      const { data: proximosPartidos, error: errProx } = await supabase
        .from('matches')
        .select('*, home:home_team_id(name,logo_url), away:away_team_id(name,logo_url), tournaments(name)')
        .or(`home_team_id.in.(${lista}),away_team_id.in.(${lista})`)
        // Desde hace 30 días: así también salen los partidos que se pasaron de fecha sin jugarse
        // (p. ej. una semifinal aplazada a la que no le han cambiado la fecha) como "pendientes"
        .gte('played_at', new Date(ahora.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString())
        .neq('status', 'finished')
        .order('played_at', { ascending: true })
        .limit(20)
      if (errProx) return
      // Primero los que vienen (incluye el que se está jugando ahora), después los pendientes por reprogramar
      const limiteVivo = ahora.getTime() - 3 * 60 * 60 * 1000
      const conFecha   = (proximosPartidos || []).filter(m => new Date(m.played_at).getTime() >= limiteVivo)
      const pendientes = (proximosPartidos || []).filter(m => new Date(m.played_at).getTime() < limiteVivo).reverse()
      const ordenados  = [...conFecha, ...pendientes].slice(0, 8)
      setProximo(ordenados[0] || null)
      setProximos(ordenados)
      // El aviso de arriba solo sale si el partido (uno que todavía no empieza) es en las próximas 24 horas
      const partido   = (proximosPartidos || []).find(m => new Date(m.played_at) > ahora)
      if (!partido || new Date(partido.played_at) - ahora > 24 * 60 * 60 * 1000) return
      const fecha     = new Date(partido.played_at)
      const horaStr   = fmtHoraDate(fecha)
      const diffMs    = fecha - ahora
      const diffH     = Math.floor(diffMs / 3600000)
      const diffM     = Math.floor((diffMs % 3600000) / 60000)
      const tiempoStr = diffH > 0 ? `en ${diffH}h ${diffM}min` : `en ${diffM} min`
      const nid = `partido_${partido.id}`
      if (dismissed.includes(nid)) return
      const notif = {
        id: nid, icon: '⚽',
        titulo: `¡Partido ${tiempoStr}!`,
        texto: `${partido.home?.name} vs ${partido.away?.name} · ${horaStr}`,
        color: '#e8710a', bg: '#fffbf0',
        ...(PREDIX_ACTIVO ? { accion: { label: 'Ver PREDIX', fn: () => navigate('/jugador/apuestas') } } : {}),
      }
      setNotifs(prev => prev.some(n => n.id === nid) ? prev : [notif, ...prev])
    }

    if (PREDIX_ACTIVO && predsResueltas && predsResueltas.length > 0) {
      const nid = `predix_puntos_${predsResueltas.length}`
      if (!dismissed.includes(nid)) {
        const totalPts = predsResueltas.reduce((s, r) => s + (r.puntos_ganados || 0), 0)
        notifsList.push({
          id: nid, icon: '🎯',
          titulo: `¡Tienes ${totalPts} puntos en PREDIX!`,
          texto: `${predsResueltas.length} predicción${predsResueltas.length > 1 ? 'es' : ''} resuelta${predsResueltas.length > 1 ? 's' : ''} · Ve tu ranking`,
          color: '#00a896', bg: '#f0faf9',
          accion: { label: 'Ver ranking', fn: () => navigate('/jugador/apuestas') },
        })
      }
    }

    // Notificaciones de nuevas tarjetas custom
    if (customCards && customCards.length > 0) {
      ;(playerNotifs || []).forEach(n => {
        const nid = `nueva_tarjeta_${n.id}`
        if (!dismissed.includes(nid)) {
          notifsList.push({
            id: nid, icon: '⭐',
            titulo: n.titulo,
            texto: n.mensaje,
            color: '#e8710a', bg: '#fff8f0',
            accion: { label: 'Ver tarjetas', fn: () => setShowSelector(true) },
          })
        }
      })
    }

    // Notificaciones de aperturas de rondas de Predix (avisadas por el admin
    // desde el panel — ver AdminPredixPage.jsx / pestaña Rondas)
    ;(PREDIX_ACTIVO ? (rondaNotifs || []) : []).forEach(n => {
      const nid = `predix_ronda_${n.id}`
      if (!dismissed.includes(nid)) {
        notifsList.push({
          id: nid, icon: '🎯',
          titulo: n.titulo,
          texto: n.mensaje,
          color: '#00a896', bg: '#f0faf9',
          accion: { label: 'Ir a Predix', fn: () => navigate('/jugador/apuestas') },
        })
      }
    })

    setNotifs(notifsList)

    if (clp && clp.length > 0) {
      const vistas = p.tarjetas_vistas || []
      const nuevas = clp
        .filter(c => c.desbloqueada && c.card_levels?.card_design_id && c.card_levels.card_design_id !== 'nivel1_verde' && !vistas.includes(c.card_levels.card_design_id))
        .map(c => CARD_DESIGNS.find(d => d.id === c.card_levels.card_design_id))
        .filter(Boolean)
      if (nuevas.length > 0) { setNuevasTarjetas(nuevas); setNotifIndex(0) }
    }

    setLoading(false)

    // Lo que NO hace falta para mostrar la tarjeta se trae después, sin hacer
    // esperar al jugador: el aviso del próximo partido y TODA su carrera (todos sus partidos con equipos y torneo,
    // y sus logros de torneo: MVP, campeón, goleador…) para "Mi carrera" del inicio.
    cargarProximoPartido().catch(() => {})
    Promise.all([
      supabase
        .from('player_match_stats')
        .select('*, matches(id, played_at, home_score, away_score, matchday, location, fase, ronda, home_team_id, away_team_id, home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)), teams(id,name,logo_url), tournaments(id,name,logo_url)')
        .eq('player_id', p.id)
        .order('created_at', { ascending: false }),
      supabase.from('tournament_logros').select('id, tipo, match_id, tournament_id, team_id').eq('player_id', p.id),
    ])
      .then(([{ data }, { data: lg }]) => {
        const mvp = new Set((lg || []).filter(l => l.tipo === 'mvp').map(l => l.match_id))
        const filas = (data || [])
          .map(h => ({ ...h, es_mvp: mvp.has(h.match_id) }))
          .sort((a, b) => new Date(b.matches?.played_at || 0) - new Date(a.matches?.played_at || 0))
        setHistorial(filas); setLogrosTorneo(lg || []); setHistorialListo(true)
        if (CACHE_PERFIL?.userId === user.id) { CACHE_PERFIL.historial = filas; CACHE_PERFIL.logrosTorneo = lg || []; guardarCopiaEnCelular() }
      })
      .catch(() => setHistorialListo(true))

    // Guarda lo cargado en memoria: al volver a esta pantalla en la misma
    // sesión (desde Predix, historial, etc.) aparece al instante y se refresca atrás.
    CACHE_PERFIL = { userId: user.id, player: p, stats: statsCalc, torneos: regs || [], sponsors: spons || [], clp: clp || [], tarjetasCustom: customCards || [], equiposDueno: equiposDuenoData || [], sinEquipo: (regs || []).length === 0 && (tps || []).length === 0 && (equiposDuenoData || []).length === 0, historial: CACHE_PERFIL?.userId === user.id ? CACHE_PERFIL.historial : [], logrosTorneo: CACHE_PERFIL?.userId === user.id ? CACHE_PERFIL.logrosTorneo : [], logrosData: CACHE_PERFIL?.userId === user.id ? CACHE_PERFIL.logrosData : null }
    guardarCopiaEnCelular()
  }

  function dismissNotif(id) {
    const dismissed = JSON.parse(localStorage.getItem('golmebol_notifs_dismissed') || '[]')
    localStorage.setItem('golmebol_notifs_dismissed', JSON.stringify([...dismissed, id]))
    setNotifs(prev => prev.filter(n => n.id !== id))
  }

  async function handleCerrarNotif() {
    if (notifIndex < nuevasTarjetas.length - 1) {
      setNotifIndex(i => i + 1)
    } else {
      const vistas      = player.tarjetas_vistas || []
      const nuevasIds   = nuevasTarjetas.map(t => t.id)
      const todasVistas = [...new Set([...vistas, ...nuevasIds])]
      await supabase.from('players').update({ tarjetas_vistas: todasVistas }).eq('id', player.id)
      setNuevasTarjetas([])
    }
  }

  async function handleLogout() {
    olvidarPerfilGuardado()
    await supabase.auth.signOut(); navigate('/jugador/login')
  }

  // Antes esto generaba la imagen y la descargaba en el celular del jugador.
  // Ahora en vez de eso lo mandamos directo al chat de Golmebol pidiendo
  // la impresión en acrílico — el admin principal es quien después busca al
  // jugador por cédula (en Admin > Jugadores) y descarga la tarjeta desde ahí
  // para mandarla a imprimir.
  function handleImprimirAcrilico() {
    const texto = `Hola! Quiero imprimir mi tarjeta en acrílico 🖨️🃏. Soy ${player.name} (cédula ${player.numero_cedula}).`
    abrirChatAyuda(texto, { nombre: player?.name || '' })
  }

  function getPosicionTipo(p) {
    if (!p) return 'campo'
    const pos = p.posicion_futbol5 || p.posicion_futbol7 || p.posicion_futbol11 || ''
    if (pos === 'Portero') return 'arquero'
    const defensas = ['Cierre','Defensa central','Lateral derecho','Lateral izquierdo','Mediocampista defensivo']
    if (defensas.some(d => pos.includes(d))) return 'defensa'
    return 'campo'
  }

  // Verifica si una tarjeta está desbloqueada
  // Para tarjetas estáticas (CARD_DESIGNS): busca en cardLevelProgress por card_design_id
  // Para tarjetas custom (BD): busca en cardLevelProgress por card_level_id del primer nivel
  function estaDesbloqueada(cardId) {
    if (cardId === 'nivel1_verde') return true // EL DEBUT siempre libre
    // Tarjeta estática
    const clp = cardLevelProgress.find(p => p.card_levels?.card_design_id === cardId)
    if (clp) return clp.desbloqueada
    // Tarjeta custom — cardId es el card_id de la tabla cards
    const custom = tarjetasCustom.find(c => c.id === cardId)
    if (custom && custom.card_levels?.length > 0) {
      const levelId = custom.card_levels[0].id
      const clpCustom = cardLevelProgress.find(p => p.card_level_id === levelId)
      return clpCustom?.desbloqueada || false
    }
    return false
  }

  // REGLA (migracion_tarjetas_cadena.sql): con 3 de los 5 logros de una tarjeta se desbloquea la SIGUIENTE.
  // Así que para saber cuánto falta para una tarjeta se miran los logros de la tarjeta ANTERIOR.
  function anteriorDe(cardId) {
    const i = CARD_DESIGNS.findIndex(d => d.id === cardId)
    return i > 0 ? CARD_DESIGNS[i - 1] : null
  }
  function rotosDeTarjeta(cardId) {
    const lista = logrosDeTarjeta(cardId)
    if (lista) return lista.filter(l => l.completado).length
    return cardLevelProgress.find(p => p.card_levels?.card_design_id === cardId)?.logros_completados || 0
  }

  function getProgreso(cardId) {
    // Tarjeta de la cadena (Iniciación I … Leyenda V): se desbloquea con 3 logros de la anterior
    const anterior = anteriorDe(cardId)
    if (anterior) {
      const nivelAnt = logrosData?.cardLevels?.find(l => l.card_design_id === anterior.id)
        || cardLevelProgress.find(p => p.card_levels?.card_design_id === anterior.id)?.card_levels
      const requeridos  = nivelAnt?.logros_requeridos || 3
      const completados = Math.min(requeridos, rotosDeTarjeta(anterior.id))
      const pct         = Math.min(100, Math.round((completados / requeridos) * 100))
      return { actual: completados, meta: requeridos, sufijo: ' logros', pct, anterior, descripcion: `Rompe ${requeridos} de los 5 logros de tu tarjeta ${anterior.nombre} y esta se desbloquea` }
    }
    // Tarjeta estática
    const clp = cardLevelProgress.find(p => p.card_levels?.card_design_id === cardId)
    if (clp) {
      const requeridos  = clp.card_levels?.logros_requeridos || 3
      const completados = clp.logros_completados || 0
      const pct         = Math.min(100, Math.round((completados / requeridos) * 100))
      return { actual: completados, meta: requeridos, sufijo: ' logros', pct, descripcion: `Completa ${requeridos} de 5 logros para desbloquear` }
    }
    // Tarjeta custom
    const custom = tarjetasCustom.find(c => c.id === cardId)
    if (custom && custom.card_levels?.length > 0) {
      const level     = custom.card_levels[0]
      const clpCustom = cardLevelProgress.find(p => p.card_level_id === level.id)
      const requeridos  = level.logros_requeridos || 3
      const completados = clpCustom?.logros_completados || 0
      const pct         = Math.min(100, Math.round((completados / requeridos) * 100))
      return { actual: completados, meta: requeridos, sufijo: ' logros', pct, descripcion: `Completa ${requeridos} logros para desbloquear` }
    }
    return null
  }

  function getSponsor(cardId) { return sponsors.find(s => s.card_id === cardId) || null }

  // Logros de una tarjeta con lo que ya se precargó (sin ir a la base). null si aún no ha llegado.
  function logrosDeTarjeta(cardId) {
    if (!logrosData || !player) return null
    const levelId = cardLevelProgress.find(p => p.card_levels?.card_design_id === cardId)?.card_level_id
      || logrosData.cardLevels.find(l => l.card_design_id === cardId)?.id
    if (!levelId) return null
    const pos = getPosicionTipo(player)
    const cache = logrosData.cache || {}
    return logrosData.achievements
      .filter(l => l.card_level_id === levelId && ['universal', pos].includes(l.tipo))
      .map(l => ({ nombre: l.nombre, completado: !!logrosData.progresoMap[l.id]?.completado, valorActual: Number(cache[l.stat_key] || 0), meta: Number(l.meta) }))
  }

  async function fetchLogrosPreview(cardIdTarjeta) {
    setPreviewLogrosListo(false)
    // Regla nueva: los logros que desbloquean una tarjeta son los de la tarjeta ANTERIOR
    const cardId = anteriorDe(cardIdTarjeta)?.id || cardIdTarjeta
    // Buscar card_level_id — puede ser estático o custom. Antes solo se buscaba
    // en el progreso del jugador: si nunca había empezado esa tarjeta, no había
    // fila y se quedaba en "Cargando logros..." para siempre. Ahora también se
    // resuelve desde el catálogo completo de niveles (precargado).
    let levelId = null
    const clp = cardLevelProgress.find(p => p.card_levels?.card_design_id === cardId)
    if (clp) {
      levelId = clp.card_level_id
    } else {
      const custom = tarjetasCustom.find(c => c.id === cardId)
      if (custom && custom.card_levels?.length > 0) levelId = custom.card_levels[0].id
    }
    if (!levelId && logrosData?.cardLevels) {
      const lvl = logrosData.cardLevels.find(l => l.card_design_id === cardId)
      if (lvl) levelId = lvl.id
    }
    if (!levelId && player) {
      // Último recurso por red (por si el prefetch aún no llega)
      const { data: lvl } = await supabase.from('card_levels').select('id').eq('card_design_id', cardId).limit(1).maybeSingle()
      if (lvl) levelId = lvl.id
    }
    if (!levelId || !player) { setPreviewLogrosListo(true); return }

    const pos = getPosicionTipo(player)

    // Camino rápido: si ya están precargados, la lista sale AL INSTANTE
    let logros, progresoMap, cache
    if (logrosData) {
      logros = logrosData.achievements
        .filter(l => l.card_level_id === levelId && ['universal', pos].includes(l.tipo))
        .sort((a, b) => (a.orden || 0) - (b.orden || 0))
      progresoMap = logrosData.progresoMap
      cache = logrosData.cache
    } else {
      // Respaldo por red (solo si el prefetch aún no ha terminado)
      const { data: lg } = await supabase
        .from('achievements').select('*')
        .eq('card_level_id', levelId)
        .in('tipo', ['universal', pos])
        .order('orden')
      logros = lg
      if (!logros || logros.length === 0) { setPreviewLogrosListo(true); return }
      const { data: progreso } = await supabase
        .from('player_achievement_progress').select('*')
        .eq('player_id', player.id)
        .in('achievement_id', logros.map(l => l.id))
      progresoMap = {}
      ;(progreso || []).forEach(p => { progresoMap[p.achievement_id] = p })
      const { data: ca } = await supabase
        .from('player_stats_cache').select('*')
        .eq('player_id', player.id).single()
      cache = ca
    }

    if (!logros || logros.length === 0) { setPreviewLogrosListo(true); return }

    const statValor = (key) => ({
      pj: cache?.pj, victorias: cache?.victorias, goles: cache?.goles,
      dobletes: cache?.dobletes, hat_tricks: cache?.hat_tricks,
      racha_goles_actual: cache?.racha_goles_actual,
      racha_victorias_actual: cache?.racha_victorias_actual,
      arcos_cero: cache?.arcos_cero, partidos_sin_tarjetas: cache?.partidos_sin_tarjetas,
      campeonatos: cache?.campeonatos, mejor_arquero_count: cache?.mejor_arquero_count,
      valla_menos_vencida_count: cache?.valla_menos_vencida_count,
      goleador_torneo_count: cache?.goleador_torneo_count,
    }[key] || 0)

    setPreviewLogros(logros.map(l => ({
      nombre: l.nombre, tipo: l.tipo,
      completado: progresoMap[l.id]?.completado || false,
      valorActual: statValor(l.stat_key),
      meta: Number(l.meta),
    })))
    setPreviewLogrosListo(true)
  }

  async function handleSeleccionarTarjeta(id) {
    if (!estaDesbloqueada(id)) return
    setGuardandoCard(true); setCardType(id)
    await supabase.from('players').update({ card_type: id }).eq('id', player.id)
    setGuardandoCard(false); setShowSelector(false)
  }

  async function handleClickTarjeta(d) {
    if (estaDesbloqueada(d.id)) handleSeleccionarTarjeta(d.id)
    else {
      setShowSelector(false)
      const sponsor = d.isCustom ? getSponsor(`custom_${d.id}`) : getSponsor(d.id)
      const color      = d.color || '#00ee55'
      const nombre_    = d.nombre || ''
      if (sponsor) {
        setSplashPreview({ sponsor, cardColor: color, cardNombre: nombre_ })
        setPendingPreview(d)
      } else {
        setPreviewCard(d)
        setPreviewLogros([])
        fetchLogrosPreview(d.id)
      }
    }
  }

  // Mis puestos en los rankings (misma consulta que usan las fichas y la ventana del ranking: se pide una sola vez)
  useEffect(() => {
    if (!player?.id || !user?.id || !(stats?.pj > 0)) return
    let vivo = true
    obtenerAgregado(user.id).then(a => { if (vivo) setPuestos(misPuestos(a, player.id)?.puestos || null) }).catch(() => {})
    return () => { vivo = false }
  }, [player?.id, user?.id, stats?.pj])

  // Novedades desde la última visita (solo con datos frescos de la base, nunca con la copia guardada)
  useEffect(() => {
    if (!user?.id || !stats || !datosFrescos.current) return
    setNovedades(calcularNovedades(user.id, stats, puestos, stats.esPortero))
  }, [user?.id, stats, puestos])

  // Tarjeta nueva desbloqueada: confeti y fuegos artificiales al mostrar el aviso
  const idTarjetaNueva = nuevasTarjetas[notifIndex]?.id
  useEffect(() => {
    if (!idTarjetaNueva) return undefined
    const t = setTimeout(() => celebrar('ambos'), 300)
    return () => clearTimeout(t)
  }, [idTarjetaNueva])

  // La media del jugador (número tipo FIFA): va en la tarjeta y en "Mi media y mis rankings" del inicio
  const media = useMediaJugador(player?.id, user?.id, stats?.pj)

  if (loading) return <PantallaCargando/>

  if (!player) return null

  // No está registrado como jugador en ningún equipo
  if (sinEquipo) return (
    <div style={{ minHeight: '100vh', background: G.bg, fontFamily: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', color: G.text, WebkitTextSizeAdjust: '100%' }}>
      <EncabezadoPanel nombre={player.name} rol={PREDIX_ACTIVO ? 'Jugador · solo Predix' : 'Jugador'} avatarUrl={player.photo_face_url} forma="redonda"
        usuario={player} actual="jugador" onLogout={handleLogout}/>
      <CuerpoPanel>
        <Saludo nombre={player.name?.split(' ')[0] || ''} texto={PREDIX_ACTIVO ? 'Tu acceso por ahora es solo a Predix' : 'Todavía no estás en ningún equipo'}/>
        {prestamosOk && <TarjetaPrestamos onAbrir={() => navigate('/jugador/prestamos')}/>}
        {PREDIX_ACTIVO ? (
          <TarjetaPanel icono={Target} titulo="Predix">
            <div style={{ fontSize: '1rem', color: G.text2, lineHeight: 1.5, marginBottom: '16px' }}>
              Todavía no estás registrado como jugador en ningún equipo. Mientras tanto puedes predecir resultados, competir en el ranking y ganar premios.
            </div>
            <BotonVerde onClick={() => navigate('/jugador/apuestas')}>Entrar a Predix</BotonVerde>
          </TarjetaPanel>
        ) : (
          <TarjetaPanel icono={Hourglass} titulo="Tu tarjeta de jugador">
            <div style={{ fontSize: '1rem', color: G.text2, lineHeight: 1.5 }}>
              Cuando tu equipo te registre en un torneo, aquí vas a ver tu tarjeta, tus estadísticas y tu historial de partidos.
            </div>
          </TarjetaPanel>
        )}
        <FilaPanel verde icono={Hourglass} titulo="¿Juegas en un equipo?" sub="Escríbenos por el chat y te registramos"
          onClick={() => abrirChatAyuda(`Hola! Soy ${player.name} (cédula ${player.numero_cedula}). Sí juego en un equipo y quiero que me registren como jugador ⚽`, { nombre: player.name })}/>
      </CuerpoPanel>
    </div>
  )

  const esPortero  = stats?.esPortero || false
  const cardDesign = CARD_DESIGNS.find(d => d.id === cardType) || CARD_DESIGNS[0]
  const cardColor  = cardDesign?.color || '#00ee55'
  const nivelTarjeta = (() => { const t = NOMBRE_NIVEL[arteDe(cardDesign).n] || ''; return t.charAt(0) + t.slice(1).toLowerCase() })()

  const esDefensa  = stats?.esDefensa || false
  const cardStats = {
    pj:           stats?.pj          || 0,
    golesContra:  esPortero ? (stats?.recibidos || 0) : (stats?.goles || 0),
    promedio:     stats?.promedio     || 0,
    eficacia:     stats?.eficacia     || 0,
    pg:           stats?.pg           || 0,
    pe:           stats?.pe           || 0,
    pp:           stats?.pp           || 0,
    amarillas:    stats?.amarillas    || 0,
    rojas:        stats?.rojas        || 0,
    azules:       stats?.azules       || 0,
    vallasCero:   stats?.vallasCero   || 0,
    golesComoJug: stats?.golesComoJug || 0,
    golesComoArq: stats?.golesComoArq || 0,
    media:        media && !media.sinMedia ? media.media : null,
  }

  const nombre      = player.name?.toUpperCase().split(' ')[0] || 'JUGADOR'
  const torneosData = torneos.map(t => ({ id: t.tournament_id, nombre: t.tournaments?.name, logo_url: t.tournaments?.logo_url || null })).filter((e, i, arr) => e.id && arr.findIndex(x => x.id === e.id) === i)
  const equiposData = torneos.map(t => ({ id: t.teams?.id, nombre: t.teams?.name, logo_url: t.teams?.logo_url || null })).filter((e, i, arr) => e.id && arr.findIndex(x => x.id === e.id) === i)

  function handleCardClick(itemId) {
    // Tocar la media de la tarjeta: lleva al inicio y abre "Mi media y mis rankings" (por qué y cómo subirla)
    if (itemId === 'media') { setTab('inicio'); setTimeout(() => abrirSeccion('puestos'), 350); return }
    const statKeys = ['pj', 'gc', 'prom', 'efic', 'pg', 'pe', 'pp']
    if (statKeys.includes(itemId)) { abrirRanking(itemId); return }
    const torneo = torneosData.find(t => t.id === itemId)
    if (torneo) { navigate(`/jugador/torneo/${torneo.id}`); return }
    const reg = torneos.find(t => t.teams?.id === itemId)
    if (reg) navigate(`/equipos/${reg.teams?.id}`)
  }

  const tarjetasDesbloqueadas = CARD_DESIGNS.filter(d => estaDesbloqueada(d.id))
  const totalTarjetas = CARD_DESIGNS.length + tarjetasCustom.length
  const totalMias = tarjetasDesbloqueadas.length + tarjetasCustom.filter(c => estaDesbloqueada(c.id)).length

  // La próxima tarjeta por desbloquear (la primera bloqueada, en orden) y el logro que tiene más cerca
  const siguienteDesign = CARD_DESIGNS.find(d => !estaDesbloqueada(d.id)) || null
  const siguienteTarjeta = siguienteDesign ? (() => {
    const pendientes = (logrosDeTarjeta(anteriorDe(siguienteDesign.id)?.id || siguienteDesign.id) || []).filter(l => !l.completado && l.meta > 0)
    const cerca = pendientes.sort((a, b) => (b.valorActual / b.meta) - (a.valorActual / a.meta))[0] || null
    return { design: siguienteDesign, prog: getProgreso(siguienteDesign.id), cerca }
  })() : null

  const tarjetaNotif = nuevasTarjetas[notifIndex]

  return (
    <div style={{ minHeight: '100vh', background: (tab === 'inicio' || tab === 'tarjeta') ? G.bg : '#f8f9fa', ...((tab === 'inicio' || tab === 'tarjeta') ? { fontFamily: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', color: G.text, WebkitTextSizeAdjust: '100%', paddingBottom: '48px' } : {}) }}>

      {/* NOTIFICACIÓN TARJETA NUEVA */}
      {tarjetaNotif && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.92)', zIndex: 400, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ width: '100%', maxWidth: '340px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2.5rem', marginBottom: '8px' }}>🎉</div>
              <div style={{ fontWeight: '800', color: '#fff', fontSize: '1.3rem', letterSpacing: '.04em' }}>¡NUEVA TARJETA!</div>
              <div style={{ fontSize: '.9rem', color: 'rgba(255,255,255,.7)', marginTop: '4px', lineHeight: 1.4 }}>
                {anteriorDe(tarjetaNotif.id) ? <>Rompiste 3 logros de <b>{anteriorDe(tarjetaNotif.id).nombre}</b> y la desbloqueaste</> : 'Has desbloqueado una nueva tarjeta'}
              </div>
              {nuevasTarjetas.length > 1 && <div style={{ fontSize: '.72rem', color: 'rgba(255,255,255,.4)', marginTop: '4px' }}>{notifIndex + 1} de {nuevasTarjetas.length}</div>}
            </div>
            <div style={{ width: '100%', filter: `drop-shadow(0 0 20px ${tarjetaNotif.color}88)` }}>
              <PlayerCard playerName={nombre} stats={cardStats} cardType={tarjetaNotif.id} esPortero={esPortero} photoUrlExterno={player.photo_url || null} hideShields={true}/>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontWeight: '700', color: tarjetaNotif.color, fontSize: '1.1rem', letterSpacing: '.08em' }}>{tarjetaNotif.nombre}</div>
              <div style={{ fontSize: '.85rem', color: 'rgba(255,255,255,.6)', marginTop: '4px', lineHeight: 1.4 }}>Ya puedes usarla. Ahora rompe sus logros: con 3 desbloqueas la siguiente y con los 5 ganas su premio 🎁</div>
            </div>
            <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
              <button onClick={() => { handleSeleccionarTarjeta(tarjetaNotif.id); handleCerrarNotif() }}
                style={{ flex: 1, padding: '12px', background: tarjetaNotif.color, border: 'none', borderRadius: '12px', cursor: 'pointer', color: '#000', fontWeight: '700', fontSize: '.9rem' }}>
                ✓ Usar ahora
              </button>
              <button onClick={handleCerrarNotif}
                style={{ flex: 1, padding: '12px', background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.2)', borderRadius: '12px', cursor: 'pointer', color: '#fff', fontWeight: '600', fontSize: '.9rem' }}>
                {notifIndex < nuevasTarjetas.length - 1 ? 'Siguiente →' : 'Después'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SPLASH PREVIEW */}
      {splashPreview && (
        <SponsorSplash
          sponsor={splashPreview.sponsor}
          cardColor={splashPreview.cardColor}
          cardNombre={splashPreview.cardNombre}
          onDone={() => {
            setSplashPreview(null)
            setPreviewCard(pendingPreview)
            setPreviewLogros([])
            fetchLogrosPreview(pendingPreview.id)
            setPendingPreview(null)
          }}
        />
      )}

      {/* PREVIEW TARJETA BLOQUEADA */}
      {previewCard && (() => {
        const prog      = getProgreso(previewCard.id)
        const sponsor = previewCard.isCustom ? getSponsor(`custom_${previewCard.id}`) : getSponsor(previewCard.id)
        const marcaAgua = sponsor?.nombre || 'GOLMEBOL'
        const previewColor = previewCard.color || '#00ee55'
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.9)', zIndex: 300, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '20px', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}
            onClick={() => setPreviewCard(null)}>
            <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '360px', margin: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontWeight: '700', color: '#fff', fontSize: '1rem', marginBottom: '2px' }}>{previewCard.nombre}</div>
                <div style={{ fontSize: '.75rem', color: 'rgba(255,255,255,.45)' }}>Vista previa · Desbloquea para usarla</div>
              </div>
              <div style={{ width: '100%', maxWidth: '340px', margin: '0 auto', position: 'relative', userSelect: 'none' }}>
                {/* Para tarjetas custom mostramos un placeholder visual */}
                <PlayerCard
  playerName={nombre}
  stats={cardStats}
  cardType={previewCard.id}
  customDesign={{
    color: previewCard.color || '#e8710a',
    colorSecundario: previewCard.color || '#e8710a',
    fondo: ['#0a0a0a', '#111111', '#080808'],
    borde: previewCard.color || '#e8710a',
    nivel: 1,
    efectos: [],
    decoracion: null,
  }}
  esPortero={esPortero}
  photoUrlExterno={player.photo_url || null}
  hideShields={true}
/>
                <div style={{ position: 'absolute', inset: 0, zIndex: 20, pointerEvents: 'none', overflow: 'hidden', borderRadius: '12px', clipPath: poligonoCss(arteDe(CARD_DESIGNS.find(d => d.id === previewCard.id) || previewCard).n), WebkitClipPath: poligonoCss(arteDe(CARD_DESIGNS.find(d => d.id === previewCard.id) || previewCard).n) }}>
                  {[...Array(10)].map((_, row) => (
                    <div key={row} style={{ position: 'absolute', top: `${row * 13 - 10}%`, left: '-30%', width: '160%', display: 'flex', gap: '32px', transform: 'rotate(-35deg)', whiteSpace: 'nowrap' }}>
                      {[...Array(6)].map((_, col) => (
                        <span key={col} style={{ fontSize: '1.4rem', fontWeight: '900', color: 'rgba(255,255,255,.07)', letterSpacing: '.18em', textTransform: 'uppercase', flexShrink: 0, fontFamily: 'system-ui' }}>{marcaAgua}</span>
                      ))}
                    </div>
                  ))}
                </div>
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 25, pointerEvents: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', paddingTop: '26%', gap: '8px' }}>
                  <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(30,30,30,.85)', backdropFilter: 'blur(10px)', border: '2px solid rgba(180,180,180,.4)', boxShadow: '0 6px 30px rgba(0,0,0,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                    {sponsor?.logo_url ? <img src={sponsor.logo_url} style={{ width: '64px', height: '64px', objectFit: 'cover' }}/> : <span style={{ fontSize: '1.7rem', filter: 'grayscale(100%) brightness(1.4)' }}>🔒</span>}
                  </div>
                  <div style={{ background: 'rgba(30,30,30,.85)', backdropFilter: 'blur(6px)', borderRadius: '20px', padding: '4px 16px', fontSize: '.65rem', color: 'rgba(230,230,230,.9)', fontWeight: '700', letterSpacing: '.14em', border: '1px solid rgba(180,180,180,.3)' }}>
                    {sponsor?.logo_url ? sponsor.nombre.toUpperCase() : 'BLOQUEADA'}
                  </div>
                </div>
              </div>
              <div style={{ background: G.card, border: `1px solid ${G.border}`, borderRadius: '16px', padding: '16px 18px', width: '100%', boxSizing: 'border-box', color: G.text }}>
                <div style={{ fontSize: '0.9rem', color: G.muted, fontWeight: '600', letterSpacing: '.08em', marginBottom: '8px' }}>CÓMO DESBLOQUEAR</div>
                <div style={{ fontSize: '1rem', color: G.gold, fontWeight: '600', marginBottom: '12px' }}>🔒 {prog?.descripcion || 'Completa los logros requeridos'}</div>
                {prog && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <span style={{ fontSize: '0.9rem', color: G.text2 }}>Tu progreso</span>
                      <span style={{ fontSize: '0.9rem', fontWeight: '700', color: G.text }}>{prog.actual} / {prog.meta} logros</span>
                    </div>
                    <div style={{ background: G.soft, borderRadius: '10px', height: '10px', overflow: 'hidden', marginBottom: '8px' }}>
                      <div className="gm-barra-shimmer" style={{ height: '100%', width: `${prog.pct}%`, background: `linear-gradient(90deg,${G.green},${G.gold})`, borderRadius: '10px', transition: 'width .6s ease' }}/>
                    </div>
                    <div style={{ fontSize: '0.9rem', color: prog.pct >= 80 ? G.gold : G.muted, textAlign: 'center', fontWeight: prog.pct >= 80 ? '800' : '500', marginBottom: previewLogros.length > 0 ? '12px' : '0' }}>
                      {prog.pct >= 100 ? <>¡Lista para romper! <span className="gm-trofeo">🏆</span></>
                        : prog.pct >= 80 ? `🔥 ${prog.pct}% — ¡Estás a NADA de romperla!`
                        : `${prog.pct}% completado — ¡tú puedes! 💪`}
                    </div>
                  </>
                )}
                {previewLogros.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontSize: '0.82rem', color: G.muted, fontWeight: '600', marginBottom: '4px' }}>
                      {anteriorDe(previewCard.id) ? `LOGROS DE TU TARJETA ${anteriorDe(previewCard.id).nombre} — ROMPE 3` : 'LOGROS REQUERIDOS'}
                    </div>
                    {previewLogros.map((l, i) => {
                      const pctL  = Math.min(100, Math.round((l.valorActual / l.meta) * 100))
                      const falta = Math.max(0, l.meta - l.valorActual)
                      const casi  = !l.completado && (falta === 1 || pctL >= 75) && l.valorActual > 0
                      return (
                      <div key={i} className={`gm-logro${casi ? ' gm-casi' : ''}`}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 10px', borderRadius: '10px',
                          background: l.completado ? G.greenBg : casi ? G.goldBg : G.card2,
                          border: `1.5px solid ${l.completado ? G.green + '66' : casi ? G.gold : G.border}` }}>
                        <span style={{ fontSize: '1rem', flexShrink: 0 }}>{l.completado ? '✅' : l.tipo === 'universal' ? '⭐' : l.tipo === 'arquero' ? '🧤' : l.tipo === 'defensa' ? '🛡️' : '⚽'}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '0.9rem', fontWeight: l.completado || casi ? '700' : '500', color: l.completado ? G.green : G.text }}>{l.nombre}</div>
                          {!l.completado && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                              <div style={{ flex: 1, background: G.border, borderRadius: '4px', height: '5px', overflow: 'hidden' }}>
                                <div className={pctL > 0 ? 'gm-barra-shimmer' : ''} style={{ height: '100%', width: `${pctL}%`, background: casi ? 'linear-gradient(90deg,#f9a825,#ff6f00)' : G.green, borderRadius: '4px', transition: 'width .6s ease' }}/>
                              </div>
                              <span style={{ fontSize: '0.82rem', color: casi ? G.gold : G.muted, fontWeight: casi ? '800' : '400', flexShrink: 0 }}>{l.valorActual}/{l.meta}</span>
                            </div>
                          )}
                          {casi && <div style={{ fontSize: '0.82rem', color: G.gold, fontWeight: '800', marginTop: '3px' }}>🔥 ¡Te falta{falta === 1 ? '' : 'n'} {falta} para romperlo!</div>}
                        </div>
                        {l.completado && <span style={{ fontSize: '0.82rem', color: G.green, fontWeight: '800', flexShrink: 0 }}>¡ROTO! 💥</span>}
                      </div>
                      )
                    })}
                  </div>
                )}
                {previewLogros.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '8px', color: G.muted, fontSize: '0.9rem' }}>
                    {previewLogrosListo ? '📋 Esta tarjeta aún no tiene logros configurados' : 'Cargando logros...'}
                  </div>
                )}
                {sponsor && (
                  <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: `1px solid ${G.border}`, fontSize: '0.9rem', color: G.muted, textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                    {sponsor.logo_url && <img src={sponsor.logo_url} style={{ height: '14px', objectFit: 'contain' }}/>}
                    Patrocinado por <span style={{ fontWeight: '600', color: G.text2 }}>{sponsor.nombre}</span>
                  </div>
                )}
              </div>
              <button onClick={() => setPreviewCard(null)} style={{ background: 'rgba(255,255,255,.12)', border: '1px solid rgba(255,255,255,.2)', borderRadius: '10px', padding: '10px 32px', cursor: 'pointer', color: '#fff', fontSize: '1rem', fontWeight: '500' }}>Cerrar</button>
            </div>
          </div>
        )
      })()}

      {/* COLECCIÓN DE TARJETAS */}
      {showSelector && (
        <ColeccionTarjetas
          onCerrar={() => setShowSelector(false)}
          cardType={cardType} guardando={guardandoCard}
          estaDesbloqueada={estaDesbloqueada} getProgreso={getProgreso}
          onUsar={handleSeleccionarTarjeta} onVerBloqueada={handleClickTarjeta}
          nombre={nombre} cardStats={cardStats} esPortero={esPortero} esDefensa={esDefensa}
          photoUrl={player.photo_url || null} torneosData={torneosData} equiposData={equiposData}
          tarjetasCustom={tarjetasCustom} getSponsor={getSponsor}
        />
      )}

      <EncabezadoPanel nombre={player.name} rol={`${nivelTarjeta} · ${stats?.pj || 0} ${stats?.pj === 1 ? 'partido' : 'partidos'}`} avatarUrl={player.photo_face_url} forma="redonda"
        usuario={player} actual="jugador" onLogout={handleLogout}/>

      {/* INICIO: lo de todos los días, grande y ordenado */}
      {tab === 'inicio' && (
        <CuerpoPanel>
          {prestamosOk && <TarjetaPrestamos onAbrir={() => navigate('/jugador/prestamos')}/>}

          <InicioJugador
            player={player} userId={user?.id} nombre={nombre} stats={stats} cardStats={cardStats} cardType={cardType}
            esPortero={esPortero} esDefensa={esDefensa} torneosData={torneosData} equiposData={equiposData}
            novedades={novedades} proximo={proximo} proximos={proximos} historial={historial} logros={logrosTorneo} cargandoHistorial={!historialListo && historial.length === 0}
            siguiente={siguienteTarjeta} desbloqueadas={totalMias} totalTarjetas={totalTarjetas}
            onVerTarjeta={() => setTab('tarjeta')}
            onVerColeccion={() => setShowSelector(true)}
            onVerHistorial={() => setTab('historial')}
            onVerHistorialCompleto={() => navigate('/jugador/historial')}
            media={media}
            avisos={notifs.filter(n => !String(n.id).startsWith('partido_')).slice(0, 2).map(n => ({ id: n.id, titulo: n.titulo, texto: n.texto, onClick: () => { if (n.accion?.fn) n.accion.fn(); dismissNotif(n.id) } }))}
            equiposDueno={equiposDueno} onAbrirEquipo={id => navigate(`/equipos/${id}`)}
            onFotoSubida={(campo, url) => setPlayer(p => ({ ...p, [campo]: url, [campo === 'photo_url' ? 'foto_cambiar_tarjeta' : 'foto_cambiar_perfil']: false }))}
            onAbrirRanking={abrirRanking}
          />

          {PREDIX_ACTIVO && (
          <TarjetaPanel icono={Target} titulo="Predix">
            <div style={{ fontSize: '1rem', color: G.text2, lineHeight: 1.5, marginBottom: '14px' }}>Predice los resultados de los partidos y compite con otros jugadores por puntos.</div>
            <BotonContorno icono={<Target size={20}/>} onClick={() => navigate('/jugador/apuestas')}>Entrar a Predix</BotonContorno>
          </TarjetaPanel>
          )}

          <MasOpciones>
            <FilaPanel icono={Newspaper} titulo="Noticias del torneo" sub="Pre-partido, resultados y más" onClick={() => navigate('/jugador/noticias')}/>
            <FilaPanel icono={Printer} titulo="Imprimir mi tarjeta en acrílico" sub="Te ayudamos por el chat" onClick={handleImprimirAcrilico}/>
          </MasOpciones>
        </CuerpoPanel>
      )}

      {/* Dentro de una sección: siempre un botón grande para volver al inicio */}
      {tab !== 'inicio' && (
        <div style={{ background: G.bg, borderBottom: `1px solid ${G.border}`, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <BotonVolver onClick={() => setTab('inicio')} texto="Volver al inicio"/>
          <span style={{ fontWeight: 800, fontSize: '1rem', color: G.text }}>{TABS.find(t => t.id === tab)?.label}</span>
        </div>
      )}
      {tab !== 'inicio' && <NotifBanner notifs={notifs} onDismiss={dismissNotif}/>}
      {tab !== 'inicio' && equiposDueno.length > 0 && (
        <div style={{ background: G.bg, borderBottom: `1px solid ${G.border}`, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '.85rem', color: G.muted, fontWeight: 700 }}>👑 Eres dueño de</span>
          {equiposDueno.map(eq => (
            <button key={eq.id || eq.name} onClick={() => eq.id && navigate(`/equipos/${eq.id}`)}
              style={{ background: G.goldBg, border: `1px solid ${G.gold}55`, borderRadius: '999px', padding: '8px 14px', minHeight: '38px', cursor: eq.id ? 'pointer' : 'default', fontSize: '.9rem', color: G.gold, fontWeight: 800 }}>
              {eq.name}
            </button>
          ))}
        </div>
      )}

      {/* MI TARJETA */}
      {tab === 'tarjeta' && (
        <div>
          <div style={{ position: 'relative', overflow: 'hidden', padding: '18px 16px 24px' }}>
            <CardStageBackground color={cardColor}/>
            <div style={{ position: 'relative', zIndex: 1, display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
              <button onClick={() => setShowSelector(true)}
                style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '46px', padding: '0 16px', background: 'rgba(0,0,0,.55)', border: `1.5px solid ${G.border}`, borderRadius: '999px', cursor: 'pointer', color: G.text, fontSize: '.95rem', fontWeight: 700, fontFamily: 'inherit' }}>
                <Layers size={18} color={G.green}/>
                <span>Diseño: <b>{cardDesign?.nombre || 'Mi tarjeta'}</b>{guardandoCard ? '…' : ''}</span>
                <span style={{ color: G.green, fontWeight: 800 }}>Cambiar</span>
              </button>
            </div>
            <div style={{ position: 'relative', zIndex: 1, width: '100%' }}>
              <PlayerCard
                playerName={nombre} stats={cardStats} cardType={cardType} esPortero={esPortero} esDefensa={esDefensa}
                photoUrlExterno={player.photo_url || null} torneosData={torneosData} equiposData={equiposData}
                onStatClick={handleCardClick} pista={pistaTops} inclinable
                playerId={player.id}
                onFotoSubida={(nuevaUrl) => setPlayer(p => ({ ...p, photo_url: nuevaUrl, foto_cambiar_tarjeta: false }))}
              />
            </div>
            <MisPuestos playerId={player.id} userId={user?.id} pj={stats?.pj || 0} onAbrir={abrirRanking}/>
            {torneos.length > 0 && (
              <div style={{ position: 'relative', zIndex: 1, textAlign: 'center', margin: '18px auto 0', maxWidth: '360px', fontSize: '.95rem', color: G.text2, lineHeight: 1.5 }}>
                Toca el escudo para ver el torneo o el equipo.
                {(torneosData.length > 1 || equiposData.length > 1) && <> Si juegas en varios, toca el botón de flechas que está junto al escudo para elegir cuál se ve en tu tarjeta.</>}
              </div>
            )}
          </div>

          <CardProgressSection
            playerId={player.id}
            esPortero={esPortero}
            posicionDetallada={player.posicion_futbol5 || player.posicion_futbol7 || player.posicion_futbol11}
          />

          <div style={{ maxWidth: '600px', margin: '0 auto', padding: '4px 16px 8px', display: 'grid', gap: '12px' }}>
            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: G.text, margin: '6px 2px 0' }}>Mis fotos</div>
            {(player.foto_cambiar_cedula_frontal || player.foto_cambiar_cedula_trasera) && (
              <div style={{ background: G.lossBg, border: `1px solid ${G.loss}66`, borderRadius: '14px', padding: '12px 14px', fontSize: '.9rem', color: '#ff8a80', fontWeight: 700, lineHeight: 1.4 }}>
                Tu foto de cédula no sirvió. Acércate con el administrador para tomarte una nueva.
              </div>
            )}
            <SubidaFotoJugador
              playerId={player.id} campo="photo_face_url" url={player.photo_face_url || null}
              flagged={!!player.foto_cambiar_perfil}
              bloqueada={false}
              titulo="Foto de perfil" recomendacion="Del pecho para arriba, de frente y con buena luz."
              ejemplo={<EjemploFotoPerfil/>}
              onSubido={(nuevaUrl) => setPlayer(p => ({ ...p, photo_face_url: nuevaUrl, foto_cambiar_perfil: false }))}
            />
            <SubidaFotoJugador
              playerId={player.id} campo="photo_url" url={player.photo_url || null}
              flagged={!!player.foto_cambiar_tarjeta}
              bloqueada={false}
              titulo="Foto para tu tarjeta de jugador 🃏" recomendacion="Es la foto que sale en tu tarjeta de jugador de Golmebol (la de los logros y niveles), no tu documento. Con el uniforme puesto o jugando, de las rodillas para arriba."
              ejemplo={<EjemploFotoTarjeta/>}
              onSubido={(nuevaUrl) => setPlayer(p => ({ ...p, photo_url: nuevaUrl, foto_cambiar_tarjeta: false }))}
            />
          </div>


          <div style={{ maxWidth: '600px', margin: '0 auto', padding: '8px 16px 28px', display: 'grid', gap: '12px' }}>
            <button onClick={() => setShowSelector(true)}
              style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', minHeight: '64px', padding: '12px 16px', boxSizing: 'border-box', background: G.card, border: `1px solid ${G.border}`, borderRadius: '16px', cursor: 'pointer', color: G.text, textAlign: 'left', fontFamily: 'inherit' }}>
              <Layers size={22} color={G.green}/>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '1rem', fontWeight: 800 }}>Mis tarjetas</div>
                <div style={{ fontSize: '.88rem', color: G.muted, marginTop: '2px' }}>{totalMias} de {totalTarjetas} desbloqueada{totalMias === 1 ? '' : 's'} · toca para ver todas y cambiar el diseño</div>
              </div>
              <span style={{ color: G.green, fontWeight: 800, fontSize: '.95rem' }}>Ver todas</span>
            </button>
            <button onClick={handleImprimirAcrilico}
              style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', minHeight: '64px', padding: '12px 16px', boxSizing: 'border-box', background: G.card, border: `1px solid ${G.border}`, borderRadius: '16px', cursor: 'pointer', color: G.text, textAlign: 'left', fontFamily: 'inherit' }}>
              <Printer size={22} color={G.green}/>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '1rem', fontWeight: 800 }}>Imprimir mi tarjeta en acrílico</div>
                <div style={{ fontSize: '.88rem', color: G.muted, marginTop: '2px' }}>Te ayudamos por el chat</div>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* HISTORIAL */}
      {tab === 'historial' && (
        <div style={{ padding: '16px', maxWidth: '600px', margin: '0 auto' }}>

          {/* Botón ver historial completo */}
          <button onClick={() => navigate('/jugador/historial')}
            style={{ width: '100%', background: '#07070e', border: '1px solid #00ddd0', borderRadius: '12px', padding: '12px 16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
            <span style={{ fontSize: '1.2rem' }}>📊</span>
            <div style={{ textAlign: 'left', flex: 1 }}>
              <div style={{ fontWeight: '700', color: '#00ddd0', fontSize: '.875rem' }}>Ver historial completo</div>
              <div style={{ fontSize: '.72rem', color: '#7a9ab5', marginTop: '1px' }}>Filtros por torneo, goles, tarjetas, MVP y más</div>
            </div>
            <span style={{ color: '#00ddd0', fontSize: '1rem' }}>→</span>
          </button>

          <div style={{ fontSize: '.82rem', fontWeight: '600', color: '#202124', marginBottom: '12px' }}>
            Últimos partidos · {stats?.pj || 0} jugados
          </div>
          {historial.length === 0 && (stats?.pj || 0) === 0 ? (
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '48px', textAlign: 'center', color: '#9aa0a6' }}>
              <div style={{ fontSize: '2rem', marginBottom: '8px' }}>📋</div>
              <div style={{ fontSize: '.875rem' }}>Aún no has jugado partidos</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {historial.slice(0, 5).map((h, i) => {
                const match     = h.matches
                if (!match) return null
                const resultado = h.team_result
                const resColor  = resultado === 'win' ? '#1e8e3e' : resultado === 'draw' ? '#e8710a' : '#d93025'
                const resBg     = resultado === 'win' ? '#e6f4ea'  : resultado === 'draw' ? '#fce8d9'  : '#fce8e6'
                const resLabel  = resultado === 'win' ? 'G'        : resultado === 'draw' ? 'E'        : 'P'
                return (
                  <div key={i} onClick={() => navigate('/jugador/historial')}
                    style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,.06)', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 14px 0' }}>
                      <span style={{ fontSize: '.65rem', fontWeight: '700', color: resColor, background: resBg, borderRadius: '4px', padding: '2px 7px' }}>{resLabel}</span>
                      {match.matchday && <span style={{ fontSize: '.62rem', color: '#1a73e8', background: '#e8f0fe', borderRadius: '20px', padding: '2px 8px', fontWeight: '700' }}>Fecha {match.matchday}</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px' }}>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#fff', border: '2px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,.15)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {match.home?.logo_url ? <img src={match.home.logo_url} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '2px' }}/> : <span style={{ fontSize: '.7rem' }}>⚽</span>}
                        </div>
                        <div style={{ flex: 1, minWidth: 0, background: '#f8f9fa', borderRadius: '9px', padding: '7px 9px' }}>
                          <div style={{ fontSize: '.72rem', fontWeight: '800', color: '#202124', textTransform: 'uppercase', letterSpacing: '.2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{match.home?.name}</div>
                        </div>
                      </div>
                      <div style={{ fontWeight: '900', fontSize: '1rem', color: '#202124', background: '#fff', border: '1.5px solid #e8eaed', padding: '6px 12px', borderRadius: '10px', flexShrink: 0, boxShadow: '0 2px 6px rgba(0,0,0,.08)' }}>
                        {match.home_score} - {match.away_score}
                      </div>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexDirection: 'row-reverse' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#fff', border: '2px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,.15)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {match.away?.logo_url ? <img src={match.away.logo_url} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '2px' }}/> : <span style={{ fontSize: '.7rem' }}>⚽</span>}
                        </div>
                        <div style={{ flex: 1, minWidth: 0, background: '#f8f9fa', borderRadius: '9px', padding: '7px 9px', textAlign: 'right' }}>
                          <div style={{ fontSize: '.72rem', fontWeight: '800', color: '#202124', textTransform: 'uppercase', letterSpacing: '.2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{match.away?.name}</div>
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'center', paddingBottom: '8px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '.64rem', fontWeight: '800', color: '#5f6368', letterSpacing: '.4px', textTransform: 'uppercase', background: '#f1f3f4', padding: '4px 12px', borderRadius: '20px' }}>
                        📅 {match.played_at ? new Date(match.played_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'long' }) : 'Fecha por definir'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', padding: '0 14px 12px', justifyContent: 'center' }}>
                      {(h.goals_scored || 0) > 0 && <span style={{ fontSize: '.72rem', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '20px', padding: '2px 9px', fontWeight: '600' }}>⚽ {h.goals_scored} gol{h.goals_scored > 1 ? 'es' : ''}</span>}
                      {(h.yellow_cards || 0) > 0 && <span style={{ fontSize: '.72rem', color: '#e8710a', background: '#fce8d9', borderRadius: '20px', padding: '2px 9px', fontWeight: '600' }}>🟨 Amarilla</span>}
                      {(h.blue_cards || 0) > 0 && <span style={{ fontSize: '.72rem', color: '#1a73e8', background: '#e8f0fe', borderRadius: '20px', padding: '2px 9px', fontWeight: '600' }}>🟦 Azul</span>}
                      {(h.red_cards || 0) > 0 && <span style={{ fontSize: '.72rem', color: '#d93025', background: '#fce8e6', borderRadius: '20px', padding: '2px 9px', fontWeight: '600' }}>🟥 Roja</span>}
                      {(h.goals_conceded || 0) > 0 && esPortero && <span style={{ fontSize: '.72rem', color: '#9aa0a6', background: '#f1f3f4', borderRadius: '20px', padding: '2px 9px' }}>🧤 {h.goals_conceded} recibido{h.goals_conceded > 1 ? 's' : ''}</span>}
                      {(h.goals_conceded || 0) === 0 && esPortero && h.fue_arquero !== false && <span style={{ fontSize: '.72rem', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '20px', padding: '2px 9px', fontWeight: 700 }}>🧤 Arco en cero</span>}
                      {(h.fouls || 0) > 0 && <span style={{ fontSize: '.72rem', color: '#9aa0a6', background: '#f1f3f4', borderRadius: '20px', padding: '2px 9px' }}>✋ {h.fouls} falta{h.fouls > 1 ? 's' : ''}</span>}
                      {(h.goals_scored || 0) === 0 && (h.yellow_cards || 0) === 0 && (h.blue_cards || 0) === 0 && (h.red_cards || 0) === 0 && (h.fouls || 0) === 0 && !(esPortero && (h.goals_conceded || 0) > 0) && !(esPortero && (h.goals_conceded || 0) === 0) && <span style={{ fontSize: '.72rem', color: '#9aa0a6' }}>Sin incidencias</span>}
                    </div>
                  </div>
                )
              })}
              {(stats?.pj || 0) > 5 && (
                <button onClick={() => navigate('/jugador/historial')}
                  style={{ width: '100%', padding: '12px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '12px', cursor: 'pointer', color: '#1a73e8', fontWeight: '600', fontSize: '.82rem' }}>
                  Ver todos los partidos ({stats?.pj || 0}) →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* PREDIX */}
      {PREDIX_ACTIVO && tab === 'predix' && (
        <div style={{ padding: '32px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <button onClick={() => navigate('/jugador/noticias')}
            style={{ width: '100%', maxWidth: '300px', padding: '12px 16px', background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
            <span style={{ fontSize: '1.2rem' }}>📰</span>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontWeight: '600', color: '#202124', fontSize: '.875rem' }}>Noticias del torneo</div>
              <div style={{ fontSize: '.72rem', color: '#5f6368' }}>Pre-partido, resultados y más</div>
            </div>
            <span style={{ marginLeft: 'auto', color: '#9aa0a6' }}>→</span>
          </button>
          <div style={{ fontSize: '2.5rem' }}>🎯</div>
          <div style={{ fontWeight: '800', fontSize: '1.3rem', color: '#07070e', letterSpacing: '2px' }}>PREDIX</div>
          <div style={{ fontSize: '.85rem', color: '#5f6368', textAlign: 'center', maxWidth: '280px' }}>
            Predice los resultados de los partidos y compite con otros jugadores por puntos
          </div>
          <button onClick={() => navigate('/jugador/apuestas')}
            style={{ padding: '14px 32px', background: '#07070e', border: 'none', borderRadius: '12px', cursor: 'pointer', color: '#00ddd0', fontWeight: '800', fontSize: '1rem', letterSpacing: '1px' }}>
            ENTRAR A PREDIX →
          </button>
        </div>
      )}

      {rankingModal && (
        <StatRankingModal
          statKey={rankingModal}
          playerId={player.id}
          esPortero={esPortero}
          onClose={() => setRankingModal(null)}
        />
      )}
    </div>
  )
}
