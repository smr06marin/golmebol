import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Trophy, Radio, Building2, GraduationCap, ArrowRight, X, MapPin, Megaphone, ChevronLeft, ChevronRight, Search, SlidersHorizontal } from 'lucide-react'
import { GiSoccerBall } from 'react-icons/gi'
import { FaFacebook, FaInstagram, FaTiktok, FaWhatsapp, FaYoutube } from 'react-icons/fa'
import PatrocinadoresFranja from '../components/PatrocinadoresFranja'
import { digitosWhatsapp } from '../lib/telefonoCo'
import { supabase } from '../lib/supabase'
import { derivarEnVivo, extraerGoles, extraerTarjetas, buscarPartidoHermano, marcadorGlobal, derivarColoresUniforme, derivarFaltasYTarjetas, streamTieneMarcador, partidoActivoDeStream, emparejarStreamsPartidos, linkSocialVigente } from '../lib/liveMatch'
import { useApodosEnVivo } from '../lib/apodosEnVivo'
import { registrarVisita } from '../lib/visitas'
import { usePresenciaSitio } from '../lib/presenciaSitio'
import { useIntervaloVisible } from '../lib/useIntervaloVisible'
import { guardarCacheRapido, leerCacheRapido } from '../lib/cacheRapido'
import { pedirInicio } from '../lib/inicioDatos'
const SIN_STREAMS = [] // referencia fija: así el hook de canales no se reinicia en cada render
import BotonAvisos from '../components/BotonAvisos'
import { useCanalesEnVivo, resolverStreams, useVideosYoutubeVivos } from '../lib/enVivoCanal'
import { precargarPaginaTorneo, prefetchTorneoPublico, propsPrefetchTorneo } from '../lib/torneoPublicoDatos'
import PartidosDelDia from '../components/PartidosDelDia'
import FelicitacionCampeon from '../components/FelicitacionCampeon'
import PortadaTop10 from '../components/PortadaTop10'
import TituloSeccion, { FD, FC, FG } from '../components/TituloSeccion'
import Dominadas from '../components/DominadasJuego'
import PollaPortada from '../components/PollaPortada'
import { leerConfigPolla } from '../lib/polla'
import { FondoEstadio, Revelar } from '../components/InicioEfectos'
import { vibrar } from '../lib/efectos'
import BotonTransmision from '../components/BotonTransmision'
import { urlMini, alFallarMini, urlImagenReducida } from '../lib/imagenMini'
import { ubicacionDeTorneo, textoUbicacion, claveTexto, tituloSiGrita } from '../lib/ubicaciones'

// Paleta inspirada en el mockup que pidió Sebas: header claro, cuerpo oscuro,
// acento verde (en vez del cyan/dorado que usa el resto de la app) — esta
// portada tiene su propia identidad visual, más "marketing", que el resto
// del sitio (que sigue siendo cyan/dorado sobre navy).
// Redes oficiales de Golmebol: salen arriba de la portada del inicio para que la gente nos siga.
const REDES_GOLMEBOL = [
  { id: 'instagram', nombre: 'Instagram', cuenta: '@golmeboloficial', href: 'https://www.instagram.com/golmeboloficial/', Icono: FaInstagram, color: '#e1306c' },
  { id: 'facebook',  nombre: 'Facebook',  cuenta: 'Golmebol',          href: 'https://www.facebook.com/profile.php?id=61555755174171', Icono: FaFacebook, color: '#1877f2' },
  { id: 'tiktok',    nombre: 'TikTok',    cuenta: '@golmeboloficial', href: 'https://www.tiktok.com/@golmeboloficial', Icono: FaTiktok, color: '#ffffff' },
  { id: 'youtube',   nombre: 'YouTube',   cuenta: '@golmebol',         href: 'https://www.youtube.com/@golmebol', Icono: FaYoutube, color: '#ff0000' },
]

// Paleta única del inicio: azul noche + verde lima (igual que la portada del Top 10 y los perfiles)
const S = {
  bg:      '#0b0e12',
  bg2:     '#10151c',
  card:    '#141a22',
  card2:   '#19202a',
  border:  '#232b36',
  green:   '#c8f53c',
  greenDk: '#8fd13a',
  red:     '#e5433d',
  gold:    '#f5a623',
  text:    '#ffffff',
  text2:   '#c9c9c9',
  muted:   '#8a8a8a',
}

// Filtros del carrusel de torneos, en el orden en que se muestran. Ubicación primero
// (país → departamento → ciudad) y luego deporte, categoría y género.
const FILTROS_TORNEO = [
  { k: 'pais',      titulo: 'País' },
  { k: 'dep',       titulo: 'Departamento' },
  { k: 'mun',       titulo: 'Ciudad' },
  { k: 'modalidad', titulo: 'Deporte' },
  { k: 'categoria', titulo: 'Categoría' },
  { k: 'genero',    titulo: 'Género' },
]
// Escuelas de fútbol en el inicio: oculto por ahora. Para volver a mostrarlo, poner true.
const MOSTRAR_ESCUELAS = false
const FILTROS_VACIOS = { pais: '', dep: '', mun: '', modalidad: '', categoria: '', genero: '' }

// Cada valor se compara por una CLAVE normalizada (sin tildes, mayúsculas ni signos) y se
// muestra con su ETIQUETA: así "ARMENIA", "Armenia" y "ARMENIA-QUINDIO/ COLOMBIA" son un solo
// "Armenia", y "2014-2015" = "2014/2015". La ubicación usa códigos DANE (ver lib/ubicaciones).
function atributosTorneo(t) {
  const u = ubicacionDeTorneo(t)
  const simple = v => { const label = tituloSiGrita(v); const key = claveTexto(label); return key ? { key, label } : null }
  return {
    pais: { key: u.pais, label: u.paisLabel },
    dep:  u.depKey ? { key: u.depKey, label: u.depLabel } : null,
    mun:  u.munKey ? { key: u.munKey, label: u.munLabel, extra: u.depLabel } : null,
    modalidad: simple(t.modalidad),
    categoria: simple(t.categoria),
    genero:    simple(t.genero),
  }
}

// Baja los escudos en segundo plano para que, al abrir /torneos, ya estén en el navegador y salgan al instante
const escudosPrecargados = new Set()
function precargarEscudos(urls) {
  for (const u of urls) {
    if (!u || escudosPrecargados.has(u) || escudosPrecargados.size >= 120) continue
    escudosPrecargados.add(u)
    const img = new Image()
    img.decoding = 'async'
    img.src = urlMini(u, 64) // el mismo tamaño que después pide el escudo: queda en caché
  }
}

// Fondo grande (portada): se pide reducido para que no pese megas; si la reducción falla, se usa el original.
function useFondoReducido(url, ancho, alto) {
  const reducida = url ? urlImagenReducida(url, ancho, alto) : null
  const [fallo, setFallo] = useState(null) // url reducida que no cargó
  useEffect(() => {
    if (!reducida || reducida === url) return
    const im = new Image()
    im.onerror = () => setFallo(reducida)
    im.src = reducida
  }, [reducida, url])
  return !reducida || fallo === reducida ? url : reducida
}

function Escudo({ logo_url, name, size = 40, radius = 10, urgente = false }) {
  const iniciales = (name || '?').split(/\s+/).map(w => w[0]).join('').substring(0, 2).toUpperCase()
  return (
    <div style={{ width: size, height: size, borderRadius: radius, background: '#fff', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {logo_url
        ? <img src={urlMini(logo_url, Math.max(size, 64))} onError={alFallarMini} alt={name || ''} loading={urgente ? 'eager' : 'lazy'} fetchPriority={urgente ? 'high' : undefined} decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: size > 30 ? '4px' : '2px' }}/>
        : <span style={{ fontSize: size * .34, fontWeight: 800, color: '#1a3a8a' }}>{iniciales}</span>}
    </div>
  )
}

// Etiqueta corta del momento del partido: "1T · 12:34" o "DESCANSO"
function labelTiempoVivo(vivo) {
  if (vivo.descanso) return 'DESCANSO'
  const per = vivo.periodo === 2 ? '2T' : '1T'
  return `${per} · ${vivo.reloj}`
}

const COLOR_TARJETA = { amarilla: '#f9c400', azul: '#1a73e8', roja: '#d93025' }
function IconoTarjeta({ color }) {
  return <span style={{ display: 'inline-block', width: '9px', height: '13px', borderRadius: '2px', background: COLOR_TARJETA[color] || '#999', flexShrink: 0 }}/>
}

// Con qué torneo/fase/fecha se identifica un partido — se usa tanto en las
// tarjetas de "Partidos en vivo" como en el detalle al tocarlas.
const FASES_LABEL = { octavos: 'Octavos de final', cuartos: 'Cuartos de final', semifinal: 'Semifinales', final: 'Gran final' }
function labelPartido(m) {
  if (m.fase && m.fase !== 'grupo') return FASES_LABEL[m.fase] || 'Eliminatorias'
  if (m.matchday) return `Fecha ${m.matchday}`
  return m.tournaments?.name || ''
}

// Une goles y tarjetas en una sola línea de tiempo, ordenada minuto a
// minuto, para que el detalle del partido se lea como un relato (en vez de
// dos listas separadas que hay que cruzar mentalmente por minuto).
function eventosDelPartido(m) {
  const goles    = extraerGoles(m).map(g => ({ ...g, tipoEvento: 'gol' }))
  const tarjetas = extraerTarjetas(m).map(t => ({ ...t, tipoEvento: 'tarjeta' }))
  return [...goles, ...tarjetas].sort((a, b) => (a.periodo - b.periodo) || ((parseInt(a.minuto) || 0) - (parseInt(b.minuto) || 0)))
}

// Detalle de un partido en vivo: marcador, reloj y lista de goles/tarjetas —
// se lee del mismo snapshot que ya sube en tiempo real la planilla del
// árbitro (matches.live_state / live_state_rapida), sin depender de que el
// jugador quede registrado en el torneo.
function LiveMatchDetalle({ m, onClose, onVerTorneo, stream }) {
  // Bloquear el scroll del fondo mientras el modal está abierto: si no, en
  // Android el gesto de scroll dentro del modal se "escapa" hacia la página
  // de atrás apenas llega al borde (scroll chaining) y rebota, dando la
  // sensación de que no deja bajar a ver el resto (ej. las tarjetas).
  useEffect(() => {
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = original }
  }, [])

  const eventos = eventosDelPartido(m)
  const torneoNombre = m.tournaments?.name
  const torneoFase = labelPartido(m)

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 560, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ background: S.bg, border: `1px solid ${S.border}`, borderRadius: '20px 20px 0 0', width: '100%', maxWidth: '560px', maxHeight: '92vh', overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', padding: '22px 20px 28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <span style={{ fontWeight: 900, color: m.vivo.descanso ? S.gold : S.red, fontSize: '.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}><Radio size={14}/> {m.vivo.descanso ? 'DESCANSO' : `EN VIVO · ${labelTiempoVivo(m.vivo)}`}</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: S.muted, cursor: 'pointer', display: 'flex', padding: '4px' }}><X size={20}/></button>
        </div>

        {(torneoNombre || torneoFase) && (
          <div style={{ textAlign: 'center', marginBottom: '10px', color: S.text2, fontSize: '.72rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            {torneoNombre && <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: S.green }}><Trophy size={11}/> {torneoNombre}</span>}
            {torneoNombre && torneoFase && torneoFase !== torneoNombre && <span style={{ color: S.muted }}>·</span>}
            {torneoFase && torneoFase !== torneoNombre && <span>{torneoFase}</span>}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '22px', margin: '18px 0 22px' }}>
          <div style={{ flex: 1, textAlign: 'center' }}>
            <Escudo logo_url={m.home?.logo_url} name={m.home?.name} size={56}/>
            <div style={{ color: S.text, fontWeight: 800, fontSize: '.82rem', marginTop: '8px' }}>{m.home?.name}</div>
          </div>
          {m.hermano && m.global ? (
            <div style={{ textAlign: 'center', flexShrink: 0 }}>
              <div style={{ fontSize: '.6rem', color: S.muted, fontWeight: 800, letterSpacing: '.04em' }}>IDA</div>
              <div style={{ fontSize: '1rem', fontWeight: 800, color: S.text2 }}>{m.idaLocal} - {m.idaVisitante}</div>
              <div style={{ fontSize: '.6rem', color: S.red, fontWeight: 800, letterSpacing: '.04em', marginTop: '8px' }}>VUELTA · EN VIVO</div>
              <div style={{ color: S.text, fontWeight: 900, fontSize: '1.5rem', letterSpacing: '.02em' }}>{m.vivo.golesLocal} - {m.vivo.golesVis}</div>
              <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: `1px solid ${S.border}` }}>
                <div style={{ fontSize: '.62rem', color: S.gold, fontWeight: 900, letterSpacing: '.04em' }}>GLOBAL</div>
                <div style={{ fontWeight: 900, fontSize: '1.5rem', color: S.gold }}>{m.global.local} - {m.global.visitante}</div>
              </div>
            </div>
          ) : (
            <div style={{ color: S.text, fontWeight: 900, fontSize: '2rem', letterSpacing: '.02em' }}>{m.vivo.golesLocal} - {m.vivo.golesVis}</div>
          )}
          <div style={{ flex: 1, textAlign: 'center' }}>
            <Escudo logo_url={m.away?.logo_url} name={m.away?.name} size={56}/>
            <div style={{ color: S.text, fontWeight: 800, fontSize: '.82rem', marginTop: '8px' }}>{m.away?.name}</div>
          </div>
        </div>

        {stream?.url && (
          <div style={{ display: 'flex', justifyContent: 'center', margin: '-6px 0 18px' }}>
            <BotonTransmision stream={stream} grande/>
          </div>
        )}

        <div style={{ background: S.card, border: `1px solid ${S.border}`, borderRadius: '14px', padding: '16px' }}>
          <div style={{ fontSize: '.66rem', fontWeight: 800, color: S.muted, letterSpacing: '.08em', marginBottom: '10px', textAlign: 'center' }}>MINUTO A MINUTO</div>
          {eventos.length === 0 ? (
            <div style={{ textAlign: 'center', color: S.muted, fontSize: '.8rem', padding: '18px 0' }}>Aún no hay goles ni tarjetas</div>
          ) : (
            <div>
              {eventos.map((ev, i) => {
                const esLocal = ev.equipo === 'local'
                const icono = ev.tipoEvento === 'gol' ? <GiSoccerBall size={13} color={S.text}/> : <IconoTarjeta color={ev.color}/>
                return (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 48px 1fr', alignItems: 'center', gap: '6px', padding: '8px 0', borderTop: i > 0 ? `1px solid ${S.border}` : 'none' }}>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '6px', textAlign: 'right', minWidth: 0 }}>
                      {esLocal && <>
                        <span style={{ fontWeight: 700, fontSize: '.8rem', color: S.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.jugador}</span>
                        <span style={{ flexShrink: 0, display: 'flex' }}>{icono}</span>
                      </>}
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <span style={{ background: S.card2, border: `1px solid ${S.border}`, borderRadius: '999px', padding: '3px 8px', fontSize: '.64rem', fontWeight: 800, color: S.text2, whiteSpace: 'nowrap' }}>{ev.minuto ? `${ev.minuto}'` : '—'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      {!esLocal && <>
                        <span style={{ flexShrink: 0, display: 'flex' }}>{icono}</span>
                        <span style={{ fontWeight: 700, fontSize: '.8rem', color: S.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.jugador}</span>
                      </>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        {onVerTorneo && (
          <button onClick={onVerTorneo} style={{ width: '100%', marginTop: '14px', padding: '12px', borderRadius: '10px', border: `1px solid ${S.red}`, background: 'transparent', color: S.red, fontSize: '.8rem', fontWeight: 800, cursor: 'pointer' }}>
            VER TORNEO
          </button>
        )}
      </div>
    </div>
  )
}

// Enlace directo de WhatsApp — acepta el número con o sin indicativo, con
// espacios/guiones/paréntesis, y arma el link con un mensaje ya escrito.
function linkWhatsapp(numero, texto) {
  const digitos = digitosWhatsapp(numero)
  if (!digitos) return null
  return `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`
}

// Detalle de un patrocinador oficial al tocar su banner: info de contacto,
// botón directo a WhatsApp y redes sociales.
function PatrocinadorDetalleModal({ p, onClose }) {
  useEffect(() => {
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = original }
  }, [])

  const waLink = linkWhatsapp(p.whatsapp, `Hola! Vi a ${p.nombre} como patrocinador de Golmebol y quería escribirles 🙂`)
  const redes = [
    p.facebook  && { href: p.facebook,  icon: <FaFacebook size={16}/>,  label: 'Facebook',  color: '#1877f2' },
    p.instagram && { href: p.instagram, icon: <FaInstagram size={16}/>, label: 'Instagram', color: '#e1306c' },
    p.tiktok    && { href: p.tiktok,    icon: <FaTiktok size={16}/>,    label: 'TikTok',     color: '#fff' },
  ].filter(Boolean)

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 560, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ background: S.bg, border: `1px solid ${S.border}`, borderRadius: '20px 20px 0 0', width: '100%', maxWidth: '480px', maxHeight: '90vh', overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', padding: '22px 20px 28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
          <span style={{ fontWeight: 900, color: S.green, fontSize: '.78rem', letterSpacing: '.06em', display: 'flex', alignItems: 'center', gap: '6px' }}><Megaphone size={14}/> PATROCINADOR OFICIAL</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: S.muted, cursor: 'pointer', display: 'flex', padding: '4px' }}><X size={20}/></button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '20px' }}>
          <div style={{ width: '100px', height: '100px', borderRadius: '18px', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: '12px' }}>
            {p.logo_url ? <img src={urlMini(p.logo_url, 120)} onError={alFallarMini} alt={p.nombre} decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '8px' }}/> : <Megaphone size={30} color="#1a3a8a"/>}
          </div>
          <div style={{ fontWeight: 900, fontSize: '1.15rem' }}>{p.nombre}</div>
          {p.direccion && (
            <div style={{ fontSize: '.8rem', color: S.text2, marginTop: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <MapPin size={13} color={S.muted}/> {p.direccion}
            </div>
          )}
        </div>

        {waLink && (
          <a href={waLink} target="_blank" rel="noopener noreferrer" className="gm-hover"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '13px', background: '#25d366', borderRadius: '12px', color: '#fff', fontWeight: '800', fontSize: '.92rem', textDecoration: 'none', marginBottom: '12px' }}>
            <FaWhatsapp size={18}/> Escribir a {p.nombre}
          </a>
        )}

        {redes.length > 0 && (
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            {redes.map(r => (
              <a key={r.label} href={r.href} target="_blank" rel="noopener noreferrer" title={r.label} className="gm-hover"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '42px', height: '42px', borderRadius: '50%', background: S.card, border: `1px solid ${S.border}`, color: r.color }}>
                {r.icon}
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Equipo campeón: sale de la(s) partido(s) de la GRAN FINAL (fase 'final',
// sin contar el de tercer puesto) — suma goles si fue ida y vuelta, y si
// empataron global usa penales. Misma lógica que usa el árbol público de
// cada torneo (TorneoPublicoPage) para decidir el ganador de una llave.
function calcularCampeon(mts) {
  const finales = mts.filter(m => m.fase === 'final' && m.status === 'finished' && !(m.ronda || '').toLowerCase().includes('tercer'))
  if (finales.length === 0) return null
  const teamAId = finales[0].home_team_id, teamBId = finales[0].away_team_id
  const partidosFinal = finales.filter(m => (m.home_team_id === teamAId || m.home_team_id === teamBId) && (m.away_team_id === teamAId || m.away_team_id === teamBId))
  let golesA = 0, golesB = 0
  partidosFinal.forEach(m => {
    if (m.home_team_id === teamAId) { golesA += m.home_score || 0; golesB += m.away_score || 0 }
    else { golesA += m.away_score || 0; golesB += m.home_score || 0 }
  })
  let ganadorId = null
  if (golesA > golesB) ganadorId = teamAId
  else if (golesB > golesA) ganadorId = teamBId
  else {
    const conPenales = [...partidosFinal].reverse().find(m => m.penales_ganador || (m.penales_local != null && m.penales_visitante != null && m.penales_local !== m.penales_visitante))
    if (conPenales) {
      const ganaHome = conPenales.penales_ganador ? conPenales.penales_ganador === 'home' : conPenales.penales_local > conPenales.penales_visitante
      ganadorId = ganaHome ? conPenales.home_team_id : conPenales.away_team_id
    }
  }
  if (!ganadorId) return null
  const partidoGanador = partidosFinal.find(m => m.home_team_id === ganadorId || m.away_team_id === ganadorId)
  const equipo = partidoGanador.home_team_id === ganadorId ? partidoGanador.home : partidoGanador.away
  return equipo ? { id: ganadorId, name: equipo.name, logo_url: equipo.logo_url } : null
}

// modo 'inicio' = página principal; modo 'torneos' = /torneos (buscador y lista de torneos)
export default function LandingPage({ modo = 'inicio' }) {
  const soloTorneos = modo === 'torneos'
  const navigate = useNavigate()
  const location = useLocation()
  const busquedaRef = useRef(null)
  // Lo último que se vio queda guardado: al volver a entrar la portada se pinta
  // de una (números, torneos, escenarios, patrocinadores) y lo fresco llega
  // detrás y lo reemplaza — antes todo arrancaba vacío hasta terminar las consultas.
  const [torneos, setTorneos] = useState(() => leerCacheRapido('landing_torneos') || [])
  const [torneosCargados, setTorneosCargados] = useState(() => !!leerCacheRapido('landing_torneos'))
  const [visitasHoy, setVisitasHoy] = useState({}) // { [torneo_id]: cantidad de visitas hoy }
  const [matchesVivoRaw, setMatchesVivoRaw] = useState([])
  // Primer nombre + "apodo" de cada jugador en vivo (goles, tarjetas, nómina)
  const apodos = useApodosEnVivo(matchesVivoRaw)
  const [avisoSinVivo, setAvisoSinVivo] = useState(false) // aviso grande "no hay partidos en vivo" (se quita solo a los 5 s)
  const [senalVivo, setSenalVivo] = useState(0) // sube cada vez que tocan "VER EN VIVO": la lista de partidos salta al filtro En vivo
  const [detalleVivoId,  setDetalleVivoId]  = useState(null) // id del partido en vivo que se está viendo en detalle (goles/tarjetas)
  const [escenarios, setEscenarios] = useState(() => leerCacheRapido('landing_escenarios') || [])
  const [escenarioIdx, setEscenarioIdx] = useState(0) // qué foto de escenario se muestra ahora en el carrusel
  const [escuelas, setEscuelas] = useState(() => (MOSTRAR_ESCUELAS ? leerCacheRapido('landing_escuelas') : null) || [])
  const [tick, setTick] = useState(0)
  const [siteConfig, setSiteConfig] = useState(null)
  const [patrocinadores, setPatrocinadores] = useState(() => leerCacheRapido('landing_patrocinadores') || [])
  const [pollaCfg, setPollaCfg] = useState(() => leerCacheRapido('landing_polla') || null)       // Polla Golmebol (la activa el administrador principal)
  const [igJuego, setIgJuego] = useState(() => leerCacheRapido('landing_juego_ig') || null)
  const [juegoApagado, setJuegoApagado] = useState(() => !!leerCacheRapido('landing_juego_apagado'))   // el administrador puede apagar el juego (los récords no se borran)   // cuenta de Instagram que desbloquea el balón
  const [portadaInicio, setPortadaInicio] = useState(() => leerCacheRapido('landing_portada') || null) // { url } — imagen de fondo del inicio (se sube en /admin/patrocinadores)
  const fondoPc = useFondoReducido(portadaInicio?.pc || portadaInicio?.url, 1920, 1080)
  const fondoMovil = useFondoReducido(portadaInicio?.movil || portadaInicio?.url, 900, 1600)
  const [patroDetalle, setPatroDetalle] = useState(null) // patrocinador abierto en el modal de detalle

  const torneosRef = useRef(null)
  // Viene de la barra de búsqueda del inicio: deja el buscador de torneos listo para escribir.
  useEffect(() => {
    if (!soloTorneos || !location.state?.enfocar) return
    const t = setTimeout(() => busquedaRef.current?.focus(), 200)
    return () => clearTimeout(t)
  }, [soloTorneos, location.state])
  const vivoRef = useRef(null)
  const heroRef = useRef(null)   // la portada: ahí rebota el balón

  // Arrastrar con el mouse para mover el carrusel de torneos en PC — en
  // celular ya se mueve con el dedo (scroll táctil nativo), pero en
  // computador sin pantalla táctil no había forma de moverlo.

  // Con la portada ya pintada, en un rato libre se baja el código de la página
  // del torneo: así "Ver torneo" no espera descarga, solo los datos.
  useEffect(() => {
    const ric = window.requestIdleCallback
    const h = ric ? ric(precargarPaginaTorneo, { timeout: 2500 }) : setTimeout(precargarPaginaTorneo, 1200)
    return () => { if (ric) window.cancelIdleCallback?.(h); else clearTimeout(h) }
  }, [])

  // ── Buscador y cuadrícula de torneos ──
  const [busqueda, setBusqueda] = useState('')
  const [verTodosTorneos, setVerTodosTorneos] = useState(false)
  const [panelFiltros, setPanelFiltros] = useState(false)
  const [equiposPorTorneo, setEquiposPorTorneo] = useState(null) // { torneoId: [nombres de equipos] } — se baja al tocar el buscador
  const cargandoEquiposRef = useRef(false)
  function cargarEquiposBusqueda() {
    if (equiposPorTorneo || cargandoEquiposRef.current || torneos.length === 0) return
    cargandoEquiposRef.current = true
    supabase.from('tournament_teams').select('tournament_id, teams(name)').in('tournament_id', torneos.map(t => t.id)).limit(2000).then(({ data, error }) => {
      cargandoEquiposRef.current = false
      if (error) return
      const m = {}
      ;(data || []).forEach(r => { const n = r.teams?.name; if (n) (m[r.tournament_id] = m[r.tournament_id] || []).push(n) })
      setEquiposPorTorneo(m)
    }, () => { cargandoEquiposRef.current = false })
  }

  // En cuanto se conocen los torneos (del caché o de la base), sus escudos se van bajando solos
  useEffect(() => { precargarEscudos(torneos.map(t => t.logo_url)) }, [torneos])

  useEffect(() => {
    if (soloTorneos) {
      // /torneos: solo hace falta lo de los torneos (y los partidos en vivo para marcar "EN VIVO")
      window.scrollTo(0, 0)
      fetchTorneosActivos(); fetchPartidosVivo(); fetchVisitasHoy(); fetchSiteConfig()
      return
    }
    fetchTorneosActivos(); fetchPartidosVivo(); fetchEscenarios(); if (MOSTRAR_ESCUELAS) fetchEscuelas(); fetchVisitasHoy(); fetchConfigInicial(); fetchPatrocinadores()
    registrarVisita('inicio')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Reloj de los partidos en vivo: recalcula localmente cada segundo, y cada
  // 20s refresca de verdad por si hubo un gol nuevo o cambió algo. Cada 30s
  // también se refresca el conteo de visitas del día, para que el orden de
  // "torneos en juego" (los más consultados primero) se vaya actualizando
  // solo, sin que nadie tenga que recargar la página.
  useEffect(() => {
    const tRelog = setInterval(() => setTick(x => x + 1), 1000)
    return () => clearInterval(tRelog)
  }, [])
  // Los refrescos de datos (partidos en vivo, visitas, panel de control) solo corren con la pantalla a la vista y
  // más espaciados: antes cada visitante hacía ~17 consultas por minuto a la base aunque tuviera la pestaña escondida.
  // (se declaran más abajo, después de saber si hay algo en vivo)

  // Carrusel de fotos de escenarios: avanza solo cada 5 segundos, para que se
  // vean todas sin que nadie tenga que hacer nada.
  useEffect(() => {
    const tEsc = setInterval(() => setEscenarioIdx(i => i + 1), 5000)
    return () => clearInterval(tEsc)
  }, [])

  // Ida y vuelta: para cada partido en vivo que sea de una fase de
  // eliminación (nunca en grupos), busca si ya se jugó el otro partido de la
  // llave — así se puede mostrar "Ida / Vuelta (en vivo) / Global". (Declarado
  // acá arriba, antes del useMemo de partidosVivo, porque ese useMemo ya lo
  // usa — si quedara declarado más abajo, sería un error "Cannot access
  // 'hermanosVivo' before initialization" al renderizar.)
  const [hermanosVivo, setHermanosVivo] = useState([])

  const partidosVivo = useMemo(() => {
    void tick
    return matchesVivoRaw.map(m => ({ ...m, apodos, vivo: derivarEnVivo(m), colores: derivarColoresUniforme(m), detalle: derivarFaltasYTarjetas(m) })).filter(m => m.vivo).map(m => {
      if (!m.fase || m.fase === 'grupo') return m
      const hermano = buscarPartidoHermano(m, hermanosVivo)
      if (!hermano) return m
      const invertido = hermano.home_team_id === m.away_team_id
      const idaLocal     = invertido ? (hermano.away_score || 0) : (hermano.home_score || 0)
      const idaVisitante = invertido ? (hermano.home_score || 0) : (hermano.away_score || 0)
      return { ...m, hermano, idaLocal, idaVisitante, global: marcadorGlobal(m, hermano) }
    })
  }, [matchesVivoRaw, hermanosVivo, tick, apodos])

  // Transmisiones en vivo activas — puede haber varias a la vez (por ejemplo
  // si hay varios partidos jugándose a la misma hora en canchas distintas),
  // cada una configurada desde /admin/config-sitio con su propio link y,
  // opcionalmente, su propio partido para el marcador.
  // Si el organizador pegó el link de su CANAL de YouTube (no el de un video),
  // se pregunta cada ~45 s si está en vivo y, apenas lo está, se muestra esa
  // transmisión sola; cuando termina, desaparece (ver lib/enVivoCanal).
  const streamsConfig = useMemo(() => (
    Array.isArray(siteConfig?.en_vivo_streams) ? siteConfig.en_vivo_streams : []
  ).filter(s => s.activo && (s.url || '').trim()), [siteConfig])
  // Los reproductores (YouTube/Facebook pesan ~2 MB cada uno) y la consulta de "¿está en vivo el canal?" esperan a que
  // la portada ya tenga lo suyo: se montan ~2 s después de abrir. Así los torneos y los partidos no compiten con ellos
  // por la señal (en 4G flojo era lo que más demoraba). Cuando hay una transmisión, igual aparece a los pocos segundos.
  const [streamsMontar, setStreamsMontar] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setStreamsMontar(true), 2000)
    return () => clearTimeout(t)
  }, [])
  const canalesEnVivo = useCanalesEnVivo(streamsMontar ? streamsConfig : SIN_STREAMS)
  const streamsResueltos = useMemo(() => resolverStreams(streamsConfig, canalesEnVivo), [streamsConfig, canalesEnVivo])
  // Solo sale lo que está EN VIVO de verdad. La portada NO incrusta el video (pesaba mucho): muestra una tarjeta
  // "EN VIVO" y quien la toca va directo a YouTube / Facebook a ver el partido.
  //  · YouTube (video o canal): se pregunta a /api/yt-video-estado si ese video transmite AHORA; un directo terminado o
  //    programado (sala de espera) no sale.
  //  · Facebook/Instagram: no hay forma de saber si siguen transmitiendo, así que salen únicamente mientras el partido ligado
  //    a esa transmisión (o el torneo en "torneo_auto") se está jugando, Y si el link es el de un VIDEO en vivo guardado
  //    hace menos de 6 horas (con el link de la página o el perfil la gente llegaba y no había nada; ver linkSocialVigente).
  const esYouTube = u => /(^|\/\/|\.)(youtube\.com|youtu\.be)/i.test(String(u || ''))
  // Los que vienen de un CANAL ya los confirmó /api/yt-en-vivo (descarta la sala de espera y los directos terminados):
  // se muestran de una. Antes se volvían a revisar con /api/yt-video-estado, y cuando YouTube le mandaba al servidor la
  // página recortada decía «no está en vivo» y el EN VIVO no salía aunque el canal estuviera transmitiendo.
  const videosYT = useMemo(() => (streamsMontar ? streamsResueltos.filter(s => esYouTube(s.url) && !s.deCanal) : SIN_STREAMS), [streamsMontar, streamsResueltos])
  const videosYTVivos = useVideosYoutubeVivos(videosYT)
  const clavePartidoStream = streamsResueltos.filter(s => !esYouTube(s.url) && partidoActivoDeStream(s, partidosVivo)).map(s => s.id).join('|')
  const streamsVivos = useMemo(() => {
    const conPartido = clavePartidoStream ? clavePartidoStream.split('|') : []
    return streamsResueltos.filter(s => esYouTube(s.url) ? (s.deCanal || videosYTVivos[s.id] === true) : (conPartido.includes(s.id) && linkSocialVigente(s)))
  }, [streamsResueltos, clavePartidoStream, videosYTVivos])
  const streamsVisibles = streamsVivos
  // Qué transmisión va con cada partido en vivo: el botón "Ver en YouTube / Facebook" sale DENTRO del partido (Partidos de
  // hoy y minuto a minuto); ya no hay tarjeta EN VIVO aparte.
  const emparejados = useMemo(() => emparejarStreamsPartidos(streamsVivos, partidosVivo), [streamsVivos, partidosVivo])
  const hayVivoAhora = partidosVivo.length > 0 || streamsVisibles.length > 0
  usePresenciaSitio(streamsVisibles.length > 0) // cuenta de personas en el sitio (semáforo del admin)
  // Con algo en vivo: partidos cada 20 s; sin nada en vivo basta cada minuto. El panel de control (repetición/tabla/goles)
  // ya llega casi al instante por tiempo real; este refresco es solo el respaldo.
  useIntervaloVisible(fetchPartidosVivo, hayVivoAhora ? 20000 : 60000)
  useIntervaloVisible(fetchVisitasHoy, 120000)
  useIntervaloVisible(fetchSiteConfig, hayVivoAhora ? 15000 : 45000)
  useEffect(() => {
    if (!avisoSinVivo) return undefined
    const t = setTimeout(() => setAvisoSinVivo(false), 5000)
    return () => clearTimeout(t)
  }, [avisoSinVivo])

  // Mientras haya alguna transmisión con marcador activa, escucha los
  // cambios de la tabla matches casi al instante (en vez de esperar hasta
  // 20s del refresco normal) — así, apenas el árbitro anota un gol, la
  // repetición sale de una y no varios segundos tarde.
  useEffect(() => {
    const hayMarcadorActivo = streamsVivos.some(streamTieneMarcador)
    if (!hayMarcadorActivo) return
    const timer = { current: null }
    const channel = supabase
      .channel('landing-en-vivo-marcador')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches' }, () => {
        clearTimeout(timer.current)
        timer.current = setTimeout(fetchPartidosVivo, 400)
      })
      .subscribe()
    return () => { clearTimeout(timer.current); supabase.removeChannel(channel) }
  }, [streamsVivos])

  async function fetchTorneosActivos() {
    try { await fetchTorneosActivosInterno() } finally { setTorneosCargados(true) }
  }

  // Los tres pedidos salen A LA VEZ y solo de torneos activos (antes se traían
  // los partidos y equipos de TODOS los torneos que han existido, y recién
  // después de terminar la primera consulta). Si la base no acepta el filtro
  // por torneo activo, se cae a la consulta de antes.
  async function fetchTorneosActivosInterno() {
    const COLS_PARTIDO = 'tournament_id, matchday, fase, status, ronda, home_team_id, away_team_id, home_score, away_score, penales_local, penales_visitante, penales_ganador, home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)'
    // Los torneos con su escudo salen apenas llega la primera consulta (liviana); el resumen llega detrás y completa las tarjetas.
    // (Las dos pudieron haber salido ya desde main.jsx, antes de que cargara esta página.)
    const pTors = pedirInicio('torneos')
    const pResumen = pedirInicio('resumen')
    pTors.then(r => {
      if (r.error || !r.data) return
      const provisional = r.data.filter(t => !t.archivado).map(t => ({ ...t, equipos: 0, estado: '', finalizado: false, campeon: null, pendiente: true }))
      setTorneos(prev => (prev.length ? prev : provisional))
    })
    const [torsRes00, resumenRes] = await Promise.all([pTors, pResumen])
    let torsRes = torsRes00
    // Si todavía no se corrió migracion_ubicacion_torneos.sql faltan las columnas de ubicación: se pide sin ellas
    // (la ciudad escrita sí llega y se interpreta sola). Y si falla también, se cae a la consulta mínima de antes.
    if (torsRes.error) torsRes = await supabase.from('tournaments').select('id, name, logo_url, modalidad, city, categoria, genero, season, created_at, archivado, torneo_padre_id, edicion').eq('status', 'active')
    if (torsRes.error) torsRes = await supabase.from('tournaments').select('id, name, logo_url, modalidad, season, torneo_padre_id, edicion').eq('status', 'active')
    const torsRaw = torsRes.data || []
    // Una edición archivada (porque ya se creó la siguiente) no se muestra
    // en el feed principal — solo se ve la edición vigente de cada torneo.
    const tors = torsRaw.filter(t => !t.archivado)
    const FASES = { octavos: 'Octavos de final', cuartos: 'Cuartos de final', semifinal: 'Semifinales', final: 'Gran final' }
    const PESO  = { octavos: 1, cuartos: 2, semifinal: 3, final: 4 }
    let base
    if (!resumenRes.error && Array.isArray(resumenRes.data)) {
      // RÁPIDO (migracion_rendimiento_inicio.sql): la base manda una fila por torneo con lo que va.
      // Solo se bajan los partidos de la final de los torneos que ya la jugaron, para saber el campeón.
      const resumen = Object.fromEntries(resumenRes.data.map(r => [r.tournament_id, r]))
      const conFinal = tors.filter(t => resumen[t.id]?.final_jugada).map(t => t.id)
      let finales = []
      if (conFinal.length > 0) {
        const rf = await supabase.from('matches').select(COLS_PARTIDO).in('tournament_id', conFinal).eq('fase', 'final')
        finales = rf.data || []
      }
      base = tors.map(t => {
        const r = resumen[t.id] || {}
        const estado = r.fase_top ? (FASES[r.fase_top] || 'Eliminatorias') : (r.max_jornada || 0) > 0 ? `Fecha ${r.max_jornada}` : 'Por comenzar'
        const finalizado = !!r.final_jugada
        const campeon = finalizado ? calcularCampeon(finales.filter(m => m.tournament_id === t.id)) : null
        return { ...t, equipos: r.equipos || 0, estado, finalizado, campeon }
      })
    } else {
      // Forma de antes (sin la función en la base): todos los partidos y equipos de los torneos activos.
      const [ttsF, msF] = await Promise.all([
        supabase.from('tournament_teams').select('tournament_id, tournaments!inner(status)').eq('tournaments.status', 'active'),
        supabase.from('matches').select(`${COLS_PARTIDO}, tournaments!inner(status)`).eq('tournaments.status', 'active'),
      ])
      let tts = ttsF.data, ms = msF.data
      if (ttsF.error || msF.error || !tts || !ms) {
        ;[{ data: tts }, { data: ms }] = await Promise.all([
          supabase.from('tournament_teams').select('tournament_id'),
          supabase.from('matches').select(COLS_PARTIDO),
        ])
      }
      const cuentaEq = {}
      ;(tts || []).forEach(t => { cuentaEq[t.tournament_id] = (cuentaEq[t.tournament_id] || 0) + 1 })
      base = tors.map(t => {
        const mts = (ms || []).filter(m => m.tournament_id === t.id)
        const elim = mts.filter(m => m.fase && m.fase !== 'grupo').sort((a, b) => (PESO[b.fase] || 0) - (PESO[a.fase] || 0))[0]
        const maxFecha = Math.max(0, ...mts.filter(m => m.matchday).map(m => m.matchday))
        const estado = elim ? (FASES[elim.fase] || 'Eliminatorias') : maxFecha > 0 ? `Fecha ${maxFecha}` : 'Por comenzar'
        // El torneo no tiene un status "finalizado" en la base (nunca se marca
        // así desde el admin) — se deduce de si ya se jugó la gran final. OJO:
        // NO se puede usar "todos los partidos que existen están finalizados"
        // como señal de torneo terminado — eso daba falsos positivos cuando se
        // juega toda una fecha y todavía no se crea la siguiente.
        const finalizado = mts.some(m => m.fase === 'final' && m.status === 'finished')
        const campeon = finalizado ? calcularCampeon(mts) : null
        return { ...t, equipos: cuentaEq[t.id] || 0, estado, finalizado, campeon }
      })
    }

    // Campeón vigente: la edición que se está jugando ahora todavía no tiene
    // campeón propio (recién empieza) — se muestra el de la edición anterior
    // ya finalizada en vez de dejar la tarjeta vacía. Ojo: tournament_logros
    // no tiene relación declarada hacia teams en Supabase, así que se busca
    // el equipo en una consulta aparte (ver TorneoPublicoPage).
    const sinCampeonPropio = base.filter(t => !t.campeon)
    if (sinCampeonPropio.length > 0) {
      const raizPorId = Object.fromEntries(torsRaw.map(t => [t.id, t.torneo_padre_id || t.id]))
      const edicionPorId = Object.fromEntries(torsRaw.map(t => [t.id, t.edicion || 1]))
      const raizRelevantes = new Set(sinCampeonPropio.map(t => raizPorId[t.id]))
      const idsRelevantes = torsRaw.filter(t => raizRelevantes.has(raizPorId[t.id])).map(t => t.id)
      if (idsRelevantes.length > 0) {
        const { data: camps } = await supabase.from('tournament_logros').select('tournament_id, team_id').in('tournament_id', idsRelevantes).eq('tipo', 'campeon').limit(1000)
        const mejorPorRaiz = {}
        ;(camps || []).forEach(c => {
          if (!c.team_id) return
          const raiz = raizPorId[c.tournament_id]
          const ed = edicionPorId[c.tournament_id] || 0
          if (!mejorPorRaiz[raiz] || ed > mejorPorRaiz[raiz].edicion) mejorPorRaiz[raiz] = { edicion: ed, team_id: c.team_id }
        })
        const teamIds = [...new Set(Object.values(mejorPorRaiz).map(m => m.team_id))]
        if (teamIds.length > 0) {
          const { data: teamsData } = await supabase.from('teams').select('id,name,logo_url').in('id', teamIds)
          const teamById = Object.fromEntries((teamsData || []).map(tm => [tm.id, tm]))
          Object.values(mejorPorRaiz).forEach(m => { m.team = teamById[m.team_id] || null })
        }
        base.forEach(t => {
          if (t.campeon) return
          const mejor = mejorPorRaiz[raizPorId[t.id]]
          if (mejor) t.campeonVigente = mejor
        })
      }
    }

    setTorneos(base)
    guardarCacheRapido('landing_torneos', base)
  }

  // Conteo público de visitas a la tabla de cada torneo, solo de hoy (ver
  // migracion_visitas_torneos_publico.sql) — para ordenar "torneos en
  // juego" poniendo primero los que más está consultando la gente. Si la
  // migración todavía no se corrió, la vista no existe y esto simplemente
  // no cambia el orden (se queda como venía).
  async function fetchVisitasHoy() {
    const { data, error } = await supabase.from('site_visitas_torneos_hoy').select('torneo_id, visitas')
    if (error || !data) return
    const mapa = {}
    data.forEach(r => { mapa[r.torneo_id] = r.visitas })
    setVisitasHoy(mapa)
  }

  async function fetchPartidosVivo() {
    const { data } = await supabase.from('matches')
      .select('id, tournament_id, matchday, fase, status, location, cancha_id, home_team_id, away_team_id, live_state, live_state_updated_at, live_state_rapida, live_state_rapida_updated_at, home:home_team_id(name,logo_url), away:away_team_id(name,logo_url), tournaments(name, modalidad, logo_url)')
      .eq('status', 'scheduled')
      .or('live_state.not.is.null,live_state_rapida.not.is.null')
    setMatchesVivoRaw(data || [])
  }

  useEffect(() => {
    const pares = [...new Set(matchesVivoRaw.filter(m => m.fase && m.fase !== 'grupo').map(m => `${m.tournament_id}|${m.fase}`))]
    if (!pares.length) { setHermanosVivo([]); return }
    Promise.all(pares.map(par => {
      const [tid, fase] = par.split('|')
      return supabase.from('matches').select('id, tournament_id, fase, home_team_id, away_team_id, home_score, away_score, status').eq('tournament_id', tid).eq('fase', fase).eq('status', 'finished')
    })).then(resultados => setHermanosVivo(resultados.flatMap(r => r.data || [])))
  }, [matchesVivoRaw])

  async function fetchEscenarios() {
    // Sin límite: el carrusel de fotos de abajo tiene que poder mostrar
    // TODOS los escenarios activos, no solo los primeros 6.
    const { data } = await supabase.from('escenarios').select('id, name, city, logo_url, imagen_fondo_url').eq('activo', true)
    setEscenarios(data || [])
    if (data) guardarCacheRapido('landing_escenarios', data)
  }

  // Patrocinadores oficiales de Golmebol — banner que rota cada 5s en la
  // portada pública (se gestionan desde /admin/patrocinadores). Si la tabla
  // todavía no existe (falta correr migracion_patrocinadores_golmebol.sql),
  // simplemente no se muestra nada, sin romper el resto de la página.
  // Portada del inicio: consulta aparte (y tolerante) para que, si la columna todavía no existe
  // (falta correr migracion_site_config_portada_inicio.sql), no se caiga nada más de la página.
  function aplicarPortada(data) {
    // { url: computador, url_movil: celular } — si solo hay una, se usa en las dos
    const crudo = data?.portada_inicio || {}
    const pc = crudo.url || crudo.url_movil || null
    const movil = crudo.url_movil || crudo.url || null
    // modo 'top10': en vez de la foto salen los TOP 10 de jugadores, arqueros y equipos (ver PortadaTop10 y lib/topMedia.js)
    const t10 = crudo.top10 || {}
    const top10 = crudo.modo === 'top10' && ['jugadores', 'arqueros', 'equipos'].some(k => Array.isArray(t10[k]) && t10[k].length)
      ? { jugadores: t10.jugadores || [], arqueros: t10.arqueros || [], equipos: t10.equipos || [] } : null
    const p = top10 ? { top10 } : pc ? { url: pc, pc, movil } : null
    setPortadaInicio(p)
    guardarCacheRapido('landing_portada', p)
    // Juego del balón: cuenta de Instagram que hay que seguir para desbloquearlo (la pone el administrador principal)
    const ig = (crudo.juego?.instagram || '').trim() || null
    setIgJuego(ig)
    guardarCacheRapido('landing_juego_ig', ig)
    const apagado = !!crudo.juego?.apagado
    setJuegoApagado(apagado)
    guardarCacheRapido('landing_juego_apagado', apagado)
    const polla = leerConfigPolla(crudo)
    setPollaCfg(polla)
    guardarCacheRapido('landing_polla', polla)
  }

  async function fetchPatrocinadores() {
    const { data, error } = await supabase.from('patrocinadores_golmebol').select('*').eq('activo', true).order('orden').order('created_at')
    if (error) return
    setPatrocinadores(data || [])
    guardarCacheRapido('landing_patrocinadores', data || [])
  }

  async function fetchEscuelas() {
    const { data } = await supabase.from('teams').select('id, name, logo_url, categoria').eq('tipo', 'escuela').limit(6)
    setEscuelas(data || [])
    if (data) guardarCacheRapido('landing_escuelas', data)
  }

  // Link de "en vivo" (YouTube/Facebook/Instagram) que se configura desde
  // /admin/config-sitio — si la tabla todavía no existe (falta correr
  // migracion_site_config.sql) simplemente no se muestra nada, sin romper
  // el resto de la página.
  async function fetchSiteConfig() {
    const { data, error } = await supabase.from('site_config').select('en_vivo_streams').eq('id', true).maybeSingle()
    if (error) return
    setSiteConfig(data || null)
  }

  // Al abrir la portada: la configuración del sitio y la portada salen en UNA sola consulta (antes eran dos a la misma
  // tabla). Si falta alguna columna (migración sin correr) se vuelve a las dos consultas separadas, cada una tolerante.
  async function fetchConfigInicial() {
    const { data, error } = await supabase.from('site_config')
      .select('en_vivo_streams, portada_inicio').eq('id', true).maybeSingle()
    if (error) {
      fetchSiteConfig()
      const r = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
      if (!r.error) aplicarPortada(r.data)
      return
    }
    setSiteConfig(data || null)
    aplicarPortada(data)
  }

  // Torneos en juego primero (los más visitados hoy, de primero), y los ya
  // finalizados de últimos en la fila — así se ven todos pero el orden
  // premia lo que la gente está consultando en el momento.
  // Un torneo "Por comenzar" (sin fecha jugada ni fase) NO está en juego:
  // se separa para que la tarjeta no diga "EN JUEGO" cuando aún no arranca.
  const esPorComenzar = t => !t.finalizado && t.estado === 'Por comenzar'
  const torneosOrdenados = useMemo(() => {
    const masVisto = (a, b) => (visitasHoy[b.id] || 0) - (visitasHoy[a.id] || 0) || b.equipos - a.equipos
    const idsVivo = new Set(partidosVivo.map(m => m.tournament_id))
    const enJuego = torneos.filter(t => !t.finalizado && !esPorComenzar(t))
      .sort((a, b) => (idsVivo.has(b.id) ? 1 : 0) - (idsVivo.has(a.id) ? 1 : 0) || masVisto(a, b))
    const porComenzar = torneos.filter(esPorComenzar).sort(masVisto)
    const finalizados = torneos.filter(t => t.finalizado)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    return [...enJuego, ...porComenzar, ...finalizados]
  }, [torneos, visitasHoy, partidosVivo])

  const [filtroTorneos, setFiltroTorneos] = useState('todos') // todos | juego | comenzar | finalizados

  // Filtros por atributo, EN CASCADA: las opciones de cada lista salen solo de los torneos que
  // cumplen lo que ya se escogió en las demás (si eliges Quindío, en Ciudad solo salen ciudades
  // de Quindío y en Categoría solo las que existen allá). Una lista solo se muestra si hay al
  // menos 2 opciones para elegir (o si ya tiene algo elegido).
  const [filtrosAttr, setFiltrosAttr] = useState(FILTROS_VACIOS)
  const atributosPorId = useMemo(() => new Map(torneos.map(t => [t.id, atributosTorneo(t)])), [torneos])
  const cumpleFiltros = (a, ignorar) => FILTROS_TORNEO.every(({ k }) => k === ignorar || !filtrosAttr[k] || a[k]?.key === filtrosAttr[k])
  const opcionesAttr = useMemo(() => {
    const out = {}
    FILTROS_TORNEO.forEach(({ k }) => {
      const m = new Map()
      atributosPorId.forEach(a => {
        if (!cumpleFiltros(a, k) || !a[k]) return
        const cur = m.get(a[k].key) || { key: a[k].key, label: a[k].label, extra: a[k].extra, n: 0 }
        cur.n++
        m.set(a[k].key, cur)
      })
      const lista = [...m.values()].sort((x, y) => x.label.localeCompare(y.label, 'es'))
      // Dos ciudades con el mismo nombre en distintos departamentos: se distinguen con el departamento.
      const repetidas = new Set(lista.filter((o, i) => lista.findIndex(p => p.label === o.label) !== i).map(o => o.label))
      out[k] = lista.map(o => ({ ...o, texto: `${o.label}${repetidas.has(o.label) && o.extra ? ` — ${o.extra}` : ''} (${o.n})` }))
    })
    return out
  }, [atributosPorId, filtrosAttr])
  const hayFiltroAttr = Object.values(filtrosAttr).some(Boolean)

  function cambiarFiltroAttr(k, v) {
    setFiltrosAttr(f => {
      const nuevo = { ...f, [k]: v }
      if (k === 'pais') { nuevo.dep = ''; nuevo.mun = '' } // al cambiar de país/departamento se borran los niveles de abajo
      if (k === 'dep') nuevo.mun = ''
      return nuevo
    })
  }
  // Seguridad: si una selección ya no está entre las opciones posibles, se limpia.
  useEffect(() => {
    const invalidos = FILTROS_TORNEO.filter(({ k }) => filtrosAttr[k] && !(opcionesAttr[k] || []).some(o => o.key === filtrosAttr[k]))
    if (invalidos.length) setFiltrosAttr(f => { const n = { ...f }; invalidos.forEach(({ k }) => { n[k] = '' }); return n })
  }, [opcionesAttr])

  const torneosPorAttr = useMemo(() => torneosOrdenados.filter(t => {
    const a = atributosPorId.get(t.id)
    return !a || cumpleFiltros(a)
  }), [torneosOrdenados, atributosPorId, filtrosAttr])

  const conteoTorneos = useMemo(() => ({
    todos: torneosPorAttr.length,
    juego: torneosPorAttr.filter(t => !t.finalizado && !esPorComenzar(t)).length,
    comenzar: torneosPorAttr.filter(esPorComenzar).length,
    finalizados: torneosPorAttr.filter(t => t.finalizado).length,
  }), [torneosPorAttr])
  // Si el estado elegido se quedó sin torneos al filtrar por otro atributo, vuelve a "Todos".
  useEffect(() => { if (filtroTorneos !== 'todos' && conteoTorneos[filtroTorneos] === 0) setFiltroTorneos('todos') }, [filtroTorneos, conteoTorneos])
  const torneosFiltrados = useMemo(() => {
    if (filtroTorneos === 'juego') return torneosPorAttr.filter(t => !t.finalizado && !esPorComenzar(t))
    if (filtroTorneos === 'comenzar') return torneosPorAttr.filter(esPorComenzar)
    if (filtroTorneos === 'finalizados') return torneosPorAttr.filter(t => t.finalizado)
    return torneosPorAttr
  }, [torneosPorAttr, filtroTorneos])

  function scrollA(ref) { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div style={{ minHeight: '100vh', background: S.bg, fontFamily: 'system-ui,sans-serif', color: S.text }}>
      <style>{`
        .gm-scrollx::-webkit-scrollbar { display: none }
        .gm-scrollx { scrollbar-width: none; -ms-overflow-style: none }
        .gm-scrollx:active { cursor: grabbing }
        .gm-carousel-flecha:hover { filter: brightness(1.25) }
        @media (pointer: coarse) { .gm-carousel-flecha { display: none !important } }
        .gm-hover:hover { filter: brightness(1.08) }
        .gm-cristal { background: rgba(14,14,14,.66); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); border: 1px solid rgba(255,255,255,.16); color: #fff; font-family: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; transition: border-color .15s ease, background .15s ease, transform .1s ease }
        .gm-cristal:hover { border-color: rgba(200,245,60,.55) }
        .gm-cristal:active { transform: scale(.985) }
        .gm-buscar-hero { box-shadow: 0 12px 34px rgba(0,0,0,.5), 0 0 0 1px rgba(200,245,60,.28) }
        .gm-buscar-hero:hover { border-color: rgba(200,245,60,.7) }
        .gm-fantasma { background: transparent; border: 1px solid rgba(200,245,60,.5); color: #c8f53c; font-family: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; transition: background .15s ease, border-color .15s ease, transform .1s ease }
        .gm-fantasma:hover { background: rgba(200,245,60,.12); border-color: #c8f53c }
        .gm-fantasma:active { transform: scale(.985) }
        .gm-tarjeta-org { transition: border-color .2s ease }
        .gm-tarjeta-org:hover { border-color: rgba(200,245,60,.38) !important }
        /* Torneos: cuadrícula de escudos (2 columnas en celular) */
        .gm-tg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px }
        @media (min-width: 640px) { .gm-tg { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px } }
        @media (min-width: 960px) { .gm-tg { grid-template-columns: repeat(4, minmax(0, 1fr)) } }
        .gm-tcard { display: flex; flex-direction: column; align-items: center; text-align: center; background: #141a22; border: 1px solid #232b36; border-radius: 16px; padding: 16px 10px 14px; cursor: pointer; color: #fff; font-family: inherit; min-width: 0; -webkit-tap-highlight-color: transparent; transition: border-color .15s ease, background .15s ease }
        .gm-tcard:hover { border-color: #2e3846; background: #19202a }
        .gm-tcard:active { background: #19202a }
        .gm-tnom { font-weight: 800; font-size: .84rem; line-height: 1.2; margin-top: 10px; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; word-break: break-word; min-height: 2.4em }
        .gm-tbusca:focus-within { border-color: #c8f53c !important }
        /* Portada del inicio: una foto para computador y otra (vertical) para celular */
        .gm-hero-portada { min-height: clamp(440px, 34vw, 600px) }
        .gm-portada-movil { display: none }
        .gm-redes { position: absolute; top: 14px; left: 0; right: 0; z-index: 3; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0 10px; flex-wrap: nowrap }
        .gm-redes-tit { font-family: 'Barlow Condensed', 'Arial Narrow', sans-serif; font-size: .84rem; font-weight: 700; letter-spacing: .2em; color: #fff; text-shadow: 0 1px 8px rgba(0,0,0,.7); margin-right: 2px }
        .gm-red { box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; min-width: 44px; height: 44px; padding: 0 13px; border-radius: 999px; text-decoration: none; color: #fff; font-size: .8rem; font-weight: 800; justify-content: center }
        .gm-red-cuenta { display: none }
        @media (min-width: 900px) { .gm-red-cuenta { display: inline } .gm-red { padding: 0 16px 0 14px } }
        @media (max-width: 700px) {
          .gm-hero-portada { min-height: 520px }
          .gm-portada-pc { display: none }
          .gm-portada-movil { display: block }
        }
        @keyframes gm-fadein { from { opacity: 0 } to { opacity: 1 } }
        /* Botones de juego: un brillo que pasa cada tanto y se hunden al tocarlos */
        @keyframes gmBrillo { 0% { transform: translateX(-160%) skewX(-20deg) } 55%, 100% { transform: translateX(360%) skewX(-20deg) } }
        .gm-brillo { position: relative; overflow: hidden }
        .gm-brillo::after { content: ''; position: absolute; top: 0; bottom: 0; left: 0; width: 38%; background: linear-gradient(100deg, transparent, rgba(255,255,255,.6), transparent); animation: gmBrillo 3.8s ease-in-out infinite; pointer-events: none }
        .gm-hover { transition: transform .12s ease, filter .15s ease }
        .gm-hover:active { transform: scale(.95) }
        @media (prefers-reduced-motion: reduce) { .gm-brillo::after { animation: none; display: none } }
        .gm-fade { animation: gm-fadein 1s ease }
        /* Header en celulares angostos (≈360px): que INGRESAR y ADMIN siempre quepan sin correr la pantalla */
        .gm-hdr-in { padding: 12px 16px; gap: 10px }
        .gm-hdr-marca { min-width: 0; flex: 1 1 auto }
        .gm-hdr-btns { flex: 0 0 auto }
        @media (max-width: 420px) {
          .gm-hdr-in { padding: 10px 10px !important; gap: 6px !important }
          .gm-hdr-sub { display: none }
          .gm-hdr-logo { height: 28px !important; width: 28px !important }
          .gm-hdr-nom { white-space: nowrap }
          .gm-hdr-btns { gap: 6px !important }
          .gm-hdr-ing { padding: 9px 12px !important; font-size: .9rem !important }
          .gm-hdr-adm { padding: 9px 11px !important; font-size: .86rem !important }
          .gm-hdr-nom { font-size: 1.35rem !important }
        }
      `}</style>

      {/* ── Header: azul noche, como el resto de la página ── */}
      <div style={{ position: 'sticky', top: 0, zIndex: 50, background: 'rgba(11,14,18,.92)', WebkitBackdropFilter: 'blur(12px)', backdropFilter: 'blur(12px)', borderBottom: '1px solid rgba(255,255,255,.07)' }}>
        <div className="gm-hdr-in" style={{ maxWidth: '1120px', margin: '0 auto', padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <div className="gm-hdr-marca" onClick={() => { if (soloTorneos) navigate('/') }} style={{ display: 'flex', alignItems: 'center', gap: '9px', cursor: soloTorneos ? 'pointer' : undefined }}>
            <img className="gm-hdr-logo" src="/icon-192.png" alt="Golmebol" style={{ height: '34px', width: '34px', borderRadius: '9px', flexShrink: 0, boxShadow: '0 0 0 1px rgba(255,255,255,.14)' }}/>
            <div style={{ minWidth: 0 }}>
              <div className="gm-hdr-nom" style={{ fontFamily: FG, fontWeight: 900, fontSize: '1.5rem', letterSpacing: '.02em', color: '#fff', lineHeight: .95 }}>GOLMEBOL</div>
              <div className="gm-hdr-sub" style={{ fontFamily: FC, fontSize: '.7rem', fontWeight: 700, letterSpacing: '.2em', color: 'rgba(255,255,255,.5)' }}>TORNEOS DE FÚTBOL</div>
            </div>
          </div>
          <div className="gm-hdr-btns" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button className="gm-hover gm-hdr-ing gm-brillo" onClick={() => { vibrar(); navigate('/jugador/login') }} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px 20px', borderRadius: '10px', border: 'none', background: S.green, color: '#10160a', fontFamily: FC, fontSize: '.98rem', fontWeight: 700, letterSpacing: '.1em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <ArrowRight size={15}/> INGRESAR
            </button>
            <button className="gm-hover gm-hdr-adm" onClick={() => navigate('/login')} style={{ padding: '10px 16px', borderRadius: '10px', border: '1px solid rgba(255,255,255,.22)', background: 'transparent', color: '#fff', fontFamily: FC, fontSize: '.92rem', fontWeight: 700, letterSpacing: '.1em', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              ADMIN
            </button>
          </div>
        </div>
      </div>

      {!soloTorneos && (<>
      {/* ── ¡Felicitaciones, campeón! Sale arriba de la portada unos días después de cada final (ver FelicitacionCampeon) ── */}
      <FelicitacionCampeon/>

      {/* ── Hero: oscuro con acento verde ── */}
      <div ref={heroRef} className={portadaInicio?.url ? 'gm-hero-portada' : undefined} style={{ position: 'relative', padding: `${portadaInicio?.top10 ? 78 : 80}px 16px ${juegoApagado ? 44 : 152}px`, textAlign: 'center', overflow: 'hidden', display: portadaInicio?.url ? 'flex' : undefined, alignItems: portadaInicio?.url ? 'flex-end' : undefined,
        background: portadaInicio?.top10 ? `radial-gradient(60% 40% at 50% 26%, rgba(200,245,60,.10), transparent 70%), repeating-linear-gradient(90deg, rgba(255,255,255,.035) 0 1px, transparent 1px 12.5%), linear-gradient(180deg, #10151c 0%, #0b0e12 70%, ${S.bg} 100%)` : portadaInicio?.url ? S.bg : `radial-gradient(circle at 50% -10%, ${S.bg2}, ${S.bg} 65%)` }}>
        {portadaInicio?.top10 ? null : portadaInicio?.url ? (
          <>
            {/* Portada: la foto de fondo y un degradado oscuro que la funde con el resto de la página (sin borde duro abajo) */}
            <div className="gm-portada-pc" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundImage: `url(${fondoPc})`, backgroundSize: 'cover', backgroundPosition: 'center' }}/>
            <div className="gm-portada-movil" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundImage: `url(${fondoMovil})`, backgroundSize: 'cover', backgroundPosition: 'center' }}/>
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, background: `linear-gradient(180deg, rgba(10,10,10,.12) 0%, rgba(10,10,10,.12) 45%, rgba(10,10,10,.7) 80%, ${S.bg} 100%)` }}/>
          </>
        ) : (
          <>
            <div style={{ position: 'absolute', top: '-140px', right: '-100px', width: '420px', height: '420px', borderRadius: '50%', border: `1px solid ${S.border}`, opacity: .5 }}/>
            <div style={{ position: 'absolute', top: '-60px', right: '-40px', width: '280px', height: '280px', borderRadius: '50%', border: `1px solid ${S.border}`, opacity: .5 }}/>
          </>
        )}
        {/* Luces de estadio que barren el fondo y chispas (se mueven con el dedo) */}
        <FondoEstadio/>
        {/* Balón que se puede patear: minijuego de dominadas */}
        {!soloTorneos && !juegoApagado && <Dominadas contenedor={heroRef} instagram={igJuego}/>}
        {/* Síguenos: las redes de Golmebol, arriba de la portada */}
        <nav className="gm-redes" aria-label="Redes sociales de Golmebol">
          <span className="gm-redes-tit">SÍGUENOS</span>
          {REDES_GOLMEBOL.map(r => (
            <a key={r.id} className="gm-cristal gm-red" href={r.href} target="_blank" rel="noopener noreferrer" aria-label={`${r.nombre}: ${r.cuenta}`} title={`${r.nombre} · ${r.cuenta}`}>
              <r.Icono size={20} color={r.color} style={{ flexShrink: 0 }}/>
              <span className="gm-red-cuenta">{r.cuenta}</span>
            </a>
          ))}
        </nav>
        {/* Portada TOP 10: los 10 jugadores con mejor media (se cambia por una foto desde Admin › Patrocinadores) */}
        {portadaInicio?.top10 && (
          <div style={{ position: 'relative', marginBottom: '26px' }}>
            <PortadaTop10 datos={portadaInicio.top10}/>
          </div>
        )}
        <div style={{ position: 'relative', maxWidth: '640px', margin: '0 auto', width: portadaInicio?.url || portadaInicio?.top10 ? '100%' : undefined }}>
          {!portadaInicio?.url && !portadaInicio?.top10 && (<>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 14px', borderRadius: '999px', border: `1px solid ${S.border}`, color: S.green, fontSize: '.68rem', fontWeight: 800, letterSpacing: '.06em', marginBottom: '20px' }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: S.green, display: 'inline-block' }}/> LIGA AMATEUR · ARMENIA, QUINDÍO
          </div>
          <h1 style={{ fontSize: 'clamp(1.9rem, 5.5vw, 2.7rem)', fontWeight: 900, lineHeight: 1.12, margin: '0 0 16px', letterSpacing: '-.01em', textShadow: portadaInicio?.url ? '0 2px 18px rgba(0,0,0,.55)' : undefined }}>
            Todos los torneos en<br/>un <span style={{ color: S.green }}>solo lugar</span>
          </h1>
          <p style={{ color: S.text2, fontSize: '.95rem', margin: '0 0 30px', lineHeight: 1.6 }}>
            Torneos en vivo, tablas de posiciones, récords, escenarios deportivos{MOSTRAR_ESCUELAS ? ' y escuelas de fútbol' : ''} — todo en Golmebol.
          </p>
          </>)}
          <div style={{ width: '100%', maxWidth: '440px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px', textAlign: 'left' }}>
            {/* 1) Buscar: la forma más rápida de llegar a su torneo o a su equipo */}
            <button type="button" className="gm-cristal gm-buscar-hero" onClick={() => navigate('/torneos', { state: { enfocar: true } })} aria-label="Buscar torneo o equipo"
              style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', boxSizing: 'border-box', height: '58px', padding: '0 8px 0 18px', borderRadius: '999px' }}>
              <Search size={20} color={S.green} style={{ flexShrink: 0 }}/>
              <span style={{ flex: 1, minWidth: 0, fontSize: '.95rem', fontWeight: 600, color: S.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Busca tu torneo o tu equipo</span>
              <span style={{ width: '42px', height: '42px', borderRadius: '50%', background: S.green, color: '#10160a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><ArrowRight size={19}/></span>
            </button>
            {/* 2) Lo de siempre, más discreto y con la misma forma */}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="gm-cristal" onClick={() => { if (!hayVivoAhora) { setAvisoSinVivo(true); return } setSenalVivo(n => n + 1); scrollA(vivoRef) }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '42px', padding: '0 16px', borderRadius: '999px', fontSize: '.78rem', fontWeight: 800, letterSpacing: '.04em', color: hayVivoAhora ? S.text : S.text2 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: hayVivoAhora ? S.red : S.muted, flexShrink: 0 }}/> EN VIVO
              </button>
              <BotonAvisos cristal/>
            </div>
            {/* Con el juego del balón apagado, la Polla Golmebol ocupa el espacio que dejaba el balón */}
            {juegoApagado && pollaCfg && <PollaPortada config={pollaCfg} enPortada/>}
          </div>
        </div>
      </div>

      {/* ── En vivo (YouTube/Facebook/Instagram) — configurable desde /admin/config-sitio, puede haber varias a la vez ── */}
      {avisoSinVivo && (
        <div role="status" onClick={() => setAvisoSinVivo(false)} style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', background: 'rgba(0,0,0,.55)', animation: 'gmAvisoVivo 5s ease both', cursor: 'pointer' }}>
          <style>{`@keyframes gmAvisoVivo { 0% { opacity: 0 } 4% { opacity: 1 } 90% { opacity: 1 } 100% { opacity: 0 } } @keyframes gmAvisoBarra { from { width: 100% } to { width: 0% } }`}</style>
          <div style={{ width: 'min(92vw, 460px)', background: S.card, border: `1px solid ${S.border}`, borderRadius: '20px', padding: '30px 24px 22px', textAlign: 'center', boxShadow: '0 24px 70px rgba(0,0,0,.6)' }}>
            <div style={{ width: 58, height: 58, borderRadius: '50%', margin: '0 auto 14px', background: 'rgba(229,67,61,.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Radio size={28} color={S.red}/></div>
            <div style={{ fontSize: 'clamp(1.25rem, 5vw, 1.6rem)', fontWeight: 900, lineHeight: 1.2, color: S.text }}>No hay partidos en vivo en este momento</div>
            <div style={{ color: S.text2, fontSize: '.92rem', marginTop: '10px', lineHeight: 1.5 }}>Cuando empiece uno, aparecerá aquí.</div>
            <div style={{ height: 4, borderRadius: 2, background: S.border, marginTop: '20px', overflow: 'hidden' }}>
              <div style={{ height: '100%', background: S.red, animation: 'gmAvisoBarra 5s linear both' }}/>
            </div>
          </div>
        </div>
      )}
      </>)}

      {/* ── Torneos: buscador + cuadrícula de escudos ── */}
      {soloTorneos && (() => {
        const norm = x => (x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        const q = norm(busqueda.trim())
        const buscando = q.length >= 2
        // Al buscar se mira en TODOS los torneos (sin importar los filtros), por nombre, lugar o nombre de un equipo.
        const resultados = buscando
          ? torneosOrdenados.map(t => {
              const porNombre = norm(`${t.name} ${textoUbicacion(t) || ''}`).includes(q)
              const equipo = porNombre ? null : (equiposPorTorneo?.[t.id] || []).find(n => norm(n).includes(q))
              return (porNombre || equipo) ? { t, equipo } : null
            }).filter(Boolean)
          : torneosFiltrados.map(t => ({ t, equipo: null }))
        const LIMITE = 200
        const recortado = !buscando && !verTodosTorneos && resultados.length > LIMITE
        const visibles = recortado ? resultados.slice(0, LIMITE) : resultados
        const nFiltrosAttr = Object.values(filtrosAttr).filter(Boolean).length
        const hayFiltrosAttr = FILTROS_TORNEO.some(({ k }) => opcionesAttr[k].length > 1 || filtrosAttr[k])
        const cajaVacia = { margin: '0 16px', background: S.card, border: `1px solid ${S.border}`, borderRadius: '14px', padding: '24px', textAlign: 'center', color: S.muted, fontSize: '.85rem' }
        return (
          <div ref={torneosRef} style={{ maxWidth: '1120px', margin: '0 auto', padding: '22px 16px 8px' }}>
            <button type="button" onClick={() => navigate('/')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'none', border: 'none', color: S.muted, fontSize: '.8rem', fontWeight: 700, cursor: 'pointer', padding: '4px 0', marginBottom: '8px', fontFamily: 'inherit' }}>
              <ChevronLeft size={16}/> Volver al inicio
            </button>
            <h2 style={{ fontSize: '1.3rem', fontWeight: 900, margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Trophy size={20} color={S.green}/> Torneos
            </h2>

            {/* Buscador */}
            <div className="gm-tbusca" style={{ display: 'flex', alignItems: 'center', gap: '10px', height: '50px', padding: '0 14px', background: S.card, border: `1px solid ${S.border}`, borderRadius: '14px', marginBottom: '12px' }}>
              <Search size={18} color={S.muted} style={{ flexShrink: 0 }}/>
              <input ref={busquedaRef} data-sin-borrador type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
                value={busqueda} onChange={e => setBusqueda(e.target.value)} onFocus={cargarEquiposBusqueda}
                placeholder="Busca tu torneo o tu equipo…" aria-label="Buscar torneo o equipo"
                style={{ flex: 1, minWidth: 0, height: '100%', background: 'transparent', border: 'none', outline: 'none', color: S.text, fontSize: '.95rem', fontFamily: 'inherit' }}/>
              {busqueda && (
                <button type="button" onClick={() => setBusqueda('')} aria-label="Borrar búsqueda"
                  style={{ flexShrink: 0, width: '28px', height: '28px', borderRadius: '50%', border: 'none', background: '#2a2a2a', color: S.text, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                  <X size={14}/>
                </button>
              )}
            </div>

            {/* Estado + botón de filtros */}
            {!buscando && torneosOrdenados.length > 0 && !torneos.some(t => t.pendiente) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <div className="gm-scrollx" style={{ display: 'flex', gap: '8px', overflowX: 'auto', flex: 1, minWidth: 0 }}>
                  {[['todos', 'Todos'], ['juego', 'En juego'], ['comenzar', 'Por comenzar'], ['finalizados', 'Finalizados']]
                    .filter(([k]) => k === 'todos' || conteoTorneos[k] > 0).map(([k, txt]) => {
                      const activo = filtroTorneos === k
                      return (
                        <button key={k} onClick={() => { setFiltroTorneos(k); setVerTodosTorneos(false) }}
                          style={{ flex: '0 0 auto', padding: '7px 14px', borderRadius: '999px', border: `1px solid ${activo ? S.green : S.border}`, background: activo ? 'rgba(200,245,60,.15)' : 'transparent', color: activo ? S.green : S.muted, fontSize: '.74rem', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                          {txt} <span style={{ opacity: .75 }}>{conteoTorneos[k]}</span>
                        </button>
                      )
                    })}
                </div>
                {hayFiltrosAttr && (
                  <button type="button" onClick={() => setPanelFiltros(v => !v)} aria-expanded={panelFiltros}
                    style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '999px', border: `1px solid ${nFiltrosAttr || panelFiltros ? S.green : S.border}`, background: nFiltrosAttr ? 'rgba(200,245,60,.12)' : 'transparent', color: nFiltrosAttr || panelFiltros ? S.green : S.text2, fontSize: '.74rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
                    <SlidersHorizontal size={13}/> Filtros{nFiltrosAttr > 0 && <span style={{ background: S.green, color: '#10160a', borderRadius: '999px', minWidth: '16px', height: '16px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '.64rem', padding: '0 4px' }}>{nFiltrosAttr}</span>}
                  </button>
                )}
              </div>
            )}
            {!buscando && panelFiltros && hayFiltrosAttr && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '12px', marginBottom: '12px', background: S.card, border: `1px solid ${S.border}`, borderRadius: '14px', alignItems: 'center' }}>
                {FILTROS_TORNEO.filter(({ k }) => opcionesAttr[k].length > 1 || filtrosAttr[k]).map(({ k, titulo }) => (
                  <select key={k} value={filtrosAttr[k]} aria-label={`Filtrar por ${titulo.toLowerCase()}`}
                    onChange={e => { cambiarFiltroAttr(k, e.target.value); setVerTodosTorneos(false) }}
                    style={{ maxWidth: '100%', padding: '7px 12px', borderRadius: '999px', border: `1px solid ${filtrosAttr[k] ? S.green : S.border}`, background: filtrosAttr[k] ? 'rgba(200,245,60,.12)' : S.card2, color: filtrosAttr[k] ? S.green : S.text2, fontSize: '.74rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                    <option value="">{titulo}: todos</option>
                    {opcionesAttr[k].map(o => <option key={o.key} value={o.key}>{o.texto}</option>)}
                  </select>
                ))}
                {hayFiltroAttr && (
                  <button onClick={() => setFiltrosAttr(FILTROS_VACIOS)}
                    style={{ padding: '7px 12px', borderRadius: '999px', border: 'none', background: 'transparent', color: S.muted, fontSize: '.74rem', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}>
                    Limpiar filtros
                  </button>
                )}
              </div>
            )}

            {buscando && (
              <div style={{ fontSize: '.74rem', color: S.muted, fontWeight: 600, margin: '0 2px 10px' }}>
                {resultados.length} {resultados.length === 1 ? 'resultado' : 'resultados'} para «{busqueda.trim()}»
              </div>
            )}

            {torneosOrdenados.length === 0 && !torneosCargados ? (
              <div className="gm-tg" aria-hidden="true">
                <style>{`@keyframes gmEsqueleto { 0%,100% { opacity: .45 } 50% { opacity: .9 } }`}</style>
                {[0, 1, 2, 3].map(i => (
                  <div key={i} style={{ height: '176px', borderRadius: '16px', background: S.card, border: `1px solid ${S.border}`, animation: 'gmEsqueleto 1.3s ease-in-out infinite', animationDelay: `${i * .15}s` }}/>
                ))}
              </div>
            ) : torneosOrdenados.length === 0 ? (
              <div style={{ ...cajaVacia, margin: 0 }}>No hay torneos activos en este momento.</div>
            ) : resultados.length === 0 ? (
              <div style={{ ...cajaVacia, margin: 0 }}>
                {buscando ? <>No encontramos nada con «{busqueda.trim()}».<br/>Prueba con otra parte del nombre.</> : 'Ningún torneo coincide con estos filtros.'}
              </div>
            ) : (
              <>
                <div className="gm-tg">
                  {visibles.map(({ t, equipo }, idx) => {
                    const enVivo = partidosVivo.some(m => m.tournament_id === t.id)
                    const badge = t.finalizado ? { txt: 'FINALIZADO', color: S.muted }
                      : enVivo ? { txt: 'EN VIVO', color: S.red }
                      : esPorComenzar(t) ? { txt: 'POR COMENZAR', color: S.gold }
                      : { txt: 'EN JUEGO', color: S.green }
                    const meta = t.finalizado && t.campeon ? `🏆 ${t.campeon.name}`
                      : [`${t.equipos} equipos`, (!t.finalizado && !esPorComenzar(t)) ? t.estado : null].filter(Boolean).join(' · ')
                    return (
                      <button key={t.id} className="gm-tcard" {...propsPrefetchTorneo(t.id)} onClick={() => { prefetchTorneoPublico(t.id); navigate('/t/' + t.id) }} style={{ opacity: t.finalizado ? .85 : 1 }}>
                        <Escudo logo_url={t.logo_url} name={t.name} size={64} radius={16} urgente={idx < 12}/>
                        <div className="gm-tnom">{t.name}</div>
                        {equipo && <div style={{ fontSize: '.68rem', fontWeight: 700, color: S.green, marginTop: '4px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Equipo: {equipo}</div>}
                        {t.pendiente ? (
                          <div aria-hidden="true" style={{ width: '56%', height: '10px', borderRadius: '5px', background: S.border, marginTop: '12px', opacity: .7 }}/>
                        ) : (<>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginTop: '8px', fontSize: '.6rem', fontWeight: 900, letterSpacing: '.04em', color: badge.color }}>
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: badge.color, flexShrink: 0 }}/>{badge.txt}
                          </div>
                          <div style={{ fontSize: '.68rem', color: S.muted, fontWeight: 600, marginTop: '4px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta}</div>
                        </>)}
                      </button>
                    )
                  })}
                </div>
                {recortado && (
                  <button type="button" onClick={() => setVerTodosTorneos(true)}
                    style={{ display: 'block', width: '100%', marginTop: '12px', padding: '13px', borderRadius: '12px', border: `1px solid ${S.border}`, background: S.card, color: S.green, fontSize: '.82rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
                    Ver los {resultados.length} torneos
                  </button>
                )}
                {!buscando && verTodosTorneos && resultados.length > LIMITE && (
                  <button type="button" onClick={() => { setVerTodosTorneos(false); torneosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
                    style={{ display: 'block', width: '100%', marginTop: '12px', padding: '11px', borderRadius: '12px', border: 'none', background: 'transparent', color: S.muted, fontSize: '.78rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
                    Ver menos
                  </button>
                )}
              </>
            )}
          </div>
        )
      })()}

      {!soloTorneos && (<>
      {/* ── Polla Golmebol: adivinar marcadores (solo sale si el administrador la activó) ── */}
      {pollaCfg && !juegoApagado && <Revelar><PollaPortada config={pollaCfg}/></Revelar>}

      {/* ── Partidos (hoy / por día) con los que están en vivo ya incluidos; "VER EN VIVO" del inicio baja hasta acá ── */}
      <div ref={vivoRef}>
        <Revelar><PartidosDelDia partidosVivo={partidosVivo} onVerDetalleVivo={setDetalleVivoId} senalVivo={senalVivo} streamPorPartido={emparejados.porPartido}/></Revelar>
      </div>

      {/* ── Escenarios / Escuelas ── */}
      {(escenarios.length > 0 || escuelas.length > 0) && (
        <Revelar style={{ maxWidth: '1120px', margin: '0 auto', padding: '56px 16px 0' }}>
        <TituloSeccion etiqueta="Reservas en línea" titulo="Reserva tu cancha" sub="Elige la cancha, el día y la hora desde tu celular."/>
        <div style={{ display: 'grid', gridTemplateColumns: escenarios.length > 0 && escuelas.length > 0 ? 'repeat(auto-fit, minmax(260px, 1fr))' : '1fr', gap: '16px' }}>
          {escenarios.length > 0 && (() => {
            const fotos = escenarios.filter(e => e.imagen_fondo_url)
            const actual = fotos.length > 0 ? fotos[escenarioIdx % fotos.length] : null
            return (
              <div style={{ position: 'relative', borderRadius: '20px', overflow: 'hidden', border: `1px solid ${S.border}`, minHeight: '230px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: '22px 20px 20px' }}>
                <div key={actual?.id || 'sin-foto'} className="gm-fade"
                  style={{ position: 'absolute', inset: 0, zIndex: 0,
                    backgroundImage: actual ? `linear-gradient(180deg, rgba(10,10,10,.5) 0%, rgba(10,10,10,.82) 55%, rgba(10,10,10,.96) 100%), url(${urlImagenReducida(actual.imagen_fondo_url, 1200, 900)})` : `linear-gradient(160deg, ${S.card}, ${S.bg2})`,
                    backgroundSize: 'cover', backgroundPosition: 'center' }}/>
                <div style={{ position: 'relative', zIndex: 1 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontFamily: FC, color: S.green, fontSize: '.78rem', fontWeight: 700, letterSpacing: '.2em', textTransform: 'uppercase', marginBottom: '6px' }}>
                    <Building2 size={14}/> Escenario
                  </div>
                  <div style={{ fontFamily: FG, fontWeight: 900, fontSize: '2.1rem', lineHeight: .92, letterSpacing: '.01em', textTransform: 'uppercase', marginBottom: '12px' }}>{actual?.name || 'Canchas de Golmebol'}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', marginBottom: '16px', fontSize: '.74rem', fontWeight: 700, color: S.text2 }}>
                    {['Elige la cancha', 'Día y hora', 'Reserva'].map((t, i) => (
                      <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        {i > 0 && <ChevronRight size={13} color={S.muted}/>}
                        <span><span style={{ fontFamily: FD, fontSize: '1rem', color: S.green }}>0{i + 1}</span> {t}</span>
                      </span>
                    ))}
                  </div>
                  <button className="gm-hover gm-brillo" onClick={() => { vibrar(); navigate('/escenarios') }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '100%', minHeight: '50px', background: S.green, border: 'none', borderRadius: '12px', color: '#10160a', fontFamily: FC, fontSize: '1.05rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', cursor: 'pointer', padding: '0 20px' }}>
                    Reservar cancha <ArrowRight size={18}/>
                  </button>
                  {fotos.length > 1 && (
                    <div style={{ display: 'flex', gap: '5px', marginTop: '14px', justifyContent: 'center' }}>
                      {fotos.map((f, i) => (
                        <span key={f.id} style={{ width: i === escenarioIdx % fotos.length ? '16px' : '6px', height: '6px', borderRadius: '3px', background: i === escenarioIdx % fotos.length ? '#fff' : 'rgba(255,255,255,.3)', transition: 'width .25s ease' }}/>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })()}
          {escuelas.length > 0 && (
            <div style={{ borderRadius: '18px', border: `1px solid ${S.border}`, background: S.card, padding: '20px', display: 'flex', flexDirection: 'column' }}>
              <GraduationCap size={20} color={S.green} style={{ marginBottom: '8px' }}/>
              <div style={{ fontWeight: 900, fontSize: '1.02rem', marginBottom: '4px' }}>Escuelas de fútbol</div>
              <div style={{ fontSize: '.78rem', color: S.text2, marginBottom: '14px' }}>Formamos talentos, construimos sueños.</div>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
                {escuelas.slice(0, 5).map(e => <Escudo key={e.id} logo_url={e.logo_url} name={e.name} size={34} radius={9}/>)}
              </div>
              <button className="gm-hover" onClick={() => navigate('/jugador/login')} style={{ alignSelf: 'flex-start', marginTop: 'auto', display: 'flex', alignItems: 'center', gap: '6px', background: 'none', border: 'none', color: S.green, fontSize: '.8rem', fontWeight: 800, cursor: 'pointer', padding: 0 }}>
                VER ESCUELAS <ArrowRight size={14}/>
              </button>
            </div>
          )}
        </div>
        </Revelar>
      )}

      {/* ── Para organizadores y dueños de canchas: una franja corta; cada botón abre el chat con Golmebol con el tema elegido ── */}
      <Revelar style={{ maxWidth: '1120px', margin: '0 auto', padding: '56px 16px 0' }}>
        <div style={{ position: 'relative', overflow: 'hidden', borderRadius: '20px', border: `1px solid ${S.border}`, padding: '26px 22px 22px',
          background: `radial-gradient(80% 120% at 100% 0%, rgba(200,245,60,.12), transparent 60%), repeating-linear-gradient(90deg, rgba(255,255,255,.025) 0 1px, transparent 1px 12.5%), linear-gradient(160deg, ${S.card}, ${S.bg2})` }}>
          <TituloSeccion etiqueta="Trabaja con Golmebol" titulo="¿Organizas torneos o tienes cancha?" sub="Tablas, resultados en vivo y carnets para tu torneo, o reservas desde el celular para tu cancha. Te respondemos por el chat."/>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {[
              { tema: 'organizador', texto: 'Organizar mi torneo', solido: true },
              { tema: 'escenario', texto: 'Sistema de reservas', solido: false },
            ].map(b => (
              <button key={b.tema} type="button" className={b.solido ? 'gm-hover gm-brillo' : 'gm-hover'} onClick={() => vibrar() || window.dispatchEvent(new CustomEvent('gm-abrir-chat-publico', { detail: { tema: b.tema } }))}
                style={{ flex: '1 1 200px', minHeight: '50px', padding: '0 18px', borderRadius: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  fontFamily: FC, fontSize: '1.02rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase',
                  border: b.solido ? 'none' : '1px solid rgba(255,255,255,.22)', background: b.solido ? S.green : 'transparent', color: b.solido ? '#10160a' : '#fff' }}>
                {b.texto} <ArrowRight size={17}/>
              </button>
            ))}
          </div>
        </div>
      </Revelar>

      {/* ── Patrocinadores oficiales: franja discreta con logo y número de contacto (se gestionan en /admin/patrocinadores) ── */}
      <Revelar><PatrocinadoresFranja patrocinadores={patrocinadores} onSelect={setPatroDetalle} S={S}/></Revelar>

      </>)}

      {/* ── Footer ── */}
      <div style={{ borderTop: `1px solid ${S.border}`, marginTop: '56px', padding: '30px 16px 34px', textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '8px' }}>
          <img src="/marca/watermark-logo.png" alt="Golmebol" style={{ height: '22px' }}/>
          <span style={{ fontFamily: FG, fontWeight: 900, fontSize: '1.5rem', letterSpacing: '.03em', lineHeight: 1 }}>GOLMEBOL</span>
        </div>
        <div style={{ fontSize: '.68rem', color: S.muted, marginBottom: '14px' }}>© {new Date().getFullYear()} Golmebol · Armenia, Quindío · Todos los derechos reservados</div>
        <div style={{ display: 'flex', gap: '18px', justifyContent: 'center', fontSize: '.75rem' }}>
          <button onClick={() => navigate('/jugador/login')} style={{ background: 'none', border: 'none', color: S.muted, cursor: 'pointer', fontFamily: FC, fontSize: '.92rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase' }}>Ingresar</button>
          <button onClick={() => navigate('/login')} style={{ background: 'none', border: 'none', color: S.muted, cursor: 'pointer', fontFamily: FC, fontSize: '.92rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase' }}>Administrador</button>
        </div>
      </div>

      {detalleVivoId && partidosVivo.some(p => p.id === detalleVivoId) && (
        <LiveMatchDetalle m={partidosVivo.find(p => p.id === detalleVivoId)} stream={emparejados.porPartido.get(detalleVivoId)} onClose={() => setDetalleVivoId(null)}
          onVerTorneo={() => { const tid = partidosVivo.find(p => p.id === detalleVivoId)?.tournament_id; setDetalleVivoId(null); if (tid) { prefetchTorneoPublico(tid); navigate('/t/' + tid) } }}/>
      )}

      {patroDetalle && (
        <PatrocinadorDetalleModal p={patroDetalle} onClose={() => setPatroDetalle(null)}/>
      )}
    </div>
  )
}
