import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from 'react'
import { useParams, useNavigate, useSearchParams, Navigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { errorAmigable, avisoMigracion } from '../../lib/mensajesError'
import { resolverPrediccionesPartido } from '../../lib/predix'
import { getPuntosTorneo, puntosVictoria, cargarDescuentos, reaplicarMarcadorW } from '../../lib/puntosTorneo'
import { getRondaNombre, getFaseValue } from '../../lib/bracketHelpers'
import { computeTablaGeneral, computeVallaEquipos, conMarcadorEnVivo, mergeGoleadoresConVivo, compararPosiciones, aplicarDescuentos } from '../../lib/torneoTablas'
import PlanillaSegunPartido from '../../components/PlanillaSegunPartido'
import AdminCalendarioPage from './AdminCalendarioPage'
import ModalCargaRapidaResultado from '../../components/ModalCargaRapidaResultado'
import RankingPoster from '../../components/RankingPoster'
import TablaPosiciones from '../../components/TablaPosiciones'
import VallaEquipos from '../../components/VallaEquipos'
import FlyerTorneo from '../../components/FlyerTorneo'
import FlyerProgramacion from '../../components/FlyerProgramacion'
import { buscarEquiposParecidos, buscarEquiposFicha, esCedulaValida } from '../../lib/equiposParecidos'
import FichaEquipo from '../../components/FichaEquipo'
import { cargarAliasTorneo, aplicarAlias } from '../../lib/nombresTorneo'
import { buscarPersonaPorCedula, buscarDuenoEquipoPorCedula, resolverIdentidadPorCedula, rolActualLabel } from '../../lib/personaPorCedula'
import ModalEquipoParecido from '../../components/ModalEquipoParecido'
import PlanillaEquipoModal from '../../components/PlanillaEquipoModal'
import FlyerTablaPosiciones from '../../components/FlyerTablaPosiciones'
import { cargarPlanillaEquipoOrganizador } from '../../lib/planillaEquipo'
import { recuperarPlanillaAbierta } from '../../lib/planillaRecovery'
import { fmtHora12, fmtHoraDate } from '../../lib/horaHelpers'
import { prepararLogoParaSubir, limpiarLogoGuardado } from '../../lib/logoTransparente'
import { comprimirImagen } from '../../lib/imageCompress'
import ModalQuitarFondo from '../../components/ModalQuitarFondo'
import LinkFinanzasEquipos from '../../components/LinkFinanzasEquipos'
import DetalleTarjetasEquipo from '../../components/DetalleTarjetasEquipo'
import InformesArbitrales from '../../components/InformesArbitrales'
import { guardarOriginal, guardarOriginalDesdeUrl, restaurarOriginal, useTieneOriginal } from '../../lib/logoOriginal'
import { ArrowLeft, Trophy, Calendar, BarChart2, Shield, Clock, MapPin, Check, X, Plus, Shuffle, GripVertical, Camera, Users, GitBranch, ChevronDown, ChevronUp, DollarSign, FileText, Pencil, Image as ImageIcon, Palette, Upload, ExternalLink, MessageSquare, Send, RefreshCw, MoreHorizontal, ArrowRight } from 'lucide-react'
import { useAuthStore } from '../../store/authStore'
import { useFormDraft, limpiarBorrador } from '../../hooks/useFormDraft'
import { useEstadoUI, useRestaurarScroll } from '../../hooks/useEstadoUI'
import { apiUrl } from '../../lib/apiBase'
import AyudaTermino from '../../components/AyudaTermino'
import PreguntaClasificados from '../../components/PreguntaClasificados'
import CampoInicioAutomatico from '../../components/CampoInicioAutomatico'
import { leerClasificacionElim, idsClasificados, textoClasificacion } from '../../lib/clasificacionElim'
import { useIsMobile } from '../../hooks/useIsMobile'
import { confirmar } from '../../lib/confirmar'
import { armarLiquidaciones, descargarLiquidacionCancha, descargarLiquidacionArbitros } from '../../lib/liquidacionesPdf'
import { abrirChatAyuda } from '../../lib/abrirChat'
import { traerPartidosLivianos } from '../../lib/partidosLivianos'
import { leerCacheRapido, guardarCacheRapido } from '../../lib/cacheRapido'
import { urlMini, alFallarMini } from '../../lib/imagenMini'

// Le pone un límite de tiempo a una consulta a Supabase para que un botón
// nunca se quede "cargando..." para siempre (por ejemplo si internet falla a
// mitad de la consulta y la respuesta nunca llega): si no responde en ese
// tiempo, se cae con un mensaje claro en vez de dejar la rueda girando.
function conTimeout(promesa, ms = 15000) {
  return Promise.race([
    promesa,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Se agotó el tiempo de espera — revisa tu conexión a internet e intenta de nuevo')), ms)),
  ])
}

function ModalPartidoAdmin({ partido, onClose }) {
  const [stats,   setStats]   = useState([])
  const [mvp,     setMvp]     = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const [{ data: statsData }, { data: mvpData }] = await Promise.all([
        supabase.from('player_match_stats')
          .select('*, players(id,name,photo_face_url,photo_url), teams(id,name,logo_url)')
          .eq('match_id', partido.id)
          .order('goals_scored', { ascending: false }),
        supabase.from('tournament_logros')
          .select('*, players(name,photo_face_url,photo_url)')
          .eq('match_id', partido.id).eq('tipo', 'mvp').maybeSingle(),
      ])
      setStats(statsData || [])
      if (mvpData?.players) setMvp(mvpData)
      setLoading(false)
    }
    load()
  }, [partido.id])

  const local     = stats.filter(s => s.team_id === partido.home_team_id)
  const visitante = stats.filter(s => s.team_id === partido.away_team_id)

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.6)', zIndex:2000, display:'flex', alignItems:'flex-end', justifyContent:'center' }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ background:'#fff', borderRadius:'20px 20px 0 0', width:'100%', maxWidth:'700px', maxHeight:'90vh', display:'flex', flexDirection:'column', overflow:'hidden', boxShadow:'0 -8px 32px rgba(0,0,0,.2)' }}>
        <div style={{ padding:'16px 20px', borderBottom:'1px solid #e8eaed', display:'flex', alignItems:'center', justifyContent:'space-between', flexShrink:0 }}>
          <div>
            <div style={{ fontWeight:'700', fontSize:'.95rem', color:'#202124' }}>{partido.home?.name} vs {partido.away?.name}</div>
            <div style={{ fontSize:'.72rem', color:'#9aa0a6', marginTop:'2px' }}>
              {partido.played_at && new Date(partido.played_at).toLocaleDateString('es-CO', { weekday:'long', day:'2-digit', month:'long' })}
              {partido.matchday && ` · J${partido.matchday}`}
              {partido.grupo && ` · ${partido.grupo}`}
            </div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#9aa0a6', display:'flex' }}><X size={20}/></button>
        </div>
        <div style={{ padding:'16px 20px', background:'#f8f9fa', borderBottom:'1px solid #e8eaed', display:'flex', alignItems:'center', justifyContent:'center', gap:'16px', flexShrink:0 }}>
          <div style={{ display:'flex', alignItems:'center', gap:'8px', flex:1, justifyContent:'flex-end' }}>
            <span style={{ fontWeight:'700', fontSize:'.9rem', color:'#202124', textAlign:'right' }}>{partido.home?.name}</span>
            <div style={{ width:'32px', height:'32px', borderRadius:'50%', background:'#fff', border:'1px solid #e8eaed', overflow:'hidden', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
              {partido.home?.logo_url ? <img src={urlMini(partido.home.logo_url, 56)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'contain', padding:'2px' }}/> : <Shield size={14} color="#9aa0a6"/>}
            </div>
          </div>
          <div style={{ fontWeight:'900', fontSize:'1.8rem', color:'#202124', background:'#fff', border:'1px solid #e8eaed', borderRadius:'10px', padding:'6px 18px', flexShrink:0 }}>
            {partido.home_score} — {partido.away_score}
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:'8px', flex:1 }}>
            <div style={{ width:'32px', height:'32px', borderRadius:'50%', background:'#fff', border:'1px solid #e8eaed', overflow:'hidden', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
              {partido.away?.logo_url ? <img src={urlMini(partido.away.logo_url, 56)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'contain', padding:'2px' }}/> : <Shield size={14} color="#9aa0a6"/>}
            </div>
            <span style={{ fontWeight:'700', fontSize:'.9rem', color:'#202124' }}>{partido.away?.name}</span>
          </div>
        </div>
        {mvp && (
          <div style={{ padding:'10px 20px', background:'#fff8e1', borderBottom:'1px solid #ffe082', display:'flex', alignItems:'center', gap:'10px', flexShrink:0 }}>
            <div style={{ width:'32px', height:'32px', borderRadius:'50%', background:'#f1f3f4', overflow:'hidden', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
              {mvp.players?.photo_face_url || mvp.players?.photo_url ? <img src={urlMini(mvp.players.photo_face_url || mvp.players.photo_url, 48)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <span style={{ fontSize:'.85rem' }}>👤</span>}
            </div>
            <div>
              <div style={{ fontSize:'.65rem', color:'#e8710a', fontWeight:'700', textTransform:'uppercase', letterSpacing:'.05em' }}>⭐ MVP del partido</div>
              <div style={{ fontSize:'.88rem', fontWeight:'700', color:'#202124' }}>{mvp.players?.name}</div>
            </div>
          </div>
        )}
        <div style={{ flex:1, overflowY:'auto', padding:'16px 20px 32px' }}>
          {loading ? (
            <div style={{ textAlign:'center', padding:'40px', color:'#9aa0a6' }}>Cargando historial...</div>
          ) : stats.length === 0 ? (
            <div style={{ textAlign:'center', padding:'40px', color:'#9aa0a6' }}>
              <div style={{ fontSize:'2rem', marginBottom:'8px' }}>📋</div>
              <div style={{ fontSize:'.875rem' }}>Sin datos de planilla para este partido</div>
            </div>
          ) : (
            <div style={{ display:'flex', gap:'20px' }}>
              <TeamStats jugadores={local}     equipo={partido.home?.name} logo={partido.home?.logo_url}/>
              <div style={{ width:'1px', background:'#e8eaed', flexShrink:0 }}/>
              <TeamStats jugadores={visitante} equipo={partido.away?.name} logo={partido.away?.logo_url}/>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// Antes esto estaba definido DENTRO de ModalPartidoAdmin, en cada render se
// creaba una función/componente nuevo — React lo trataba como un tipo de
// componente distinto cada vez y le reseteaba el estado interno solo. Como
// TeamStats no usa nada de ModalPartidoAdmin aparte de sus props, sacarlo
// afuera no cambia el comportamiento, solo evita recrearlo en cada render.
function TeamStats({ jugadores, equipo, logo }) {
  const goleadores = jugadores.filter(j => j.goals_scored > 0)
  const amarillas  = jugadores.filter(j => j.yellow_cards > 0)
  const azules     = jugadores.filter(j => j.blue_cards > 0)
  const rojas      = jugadores.filter(j => j.red_cards > 0)
  const faltas     = jugadores.filter(j => j.fouls > 0)
  return (
    <div style={{ flex: 1 }}>
      <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'12px' }}>
        <div style={{ width:'28px', height:'28px', borderRadius:'50%', background:'#f1f3f4', border:'1px solid #e8eaed', overflow:'hidden', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
          {logo ? <img src={urlMini(logo, 40)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'contain', padding:'2px' }}/> : <Shield size={13} color="#9aa0a6"/>}
        </div>
        <span style={{ fontWeight:'700', fontSize:'.85rem', color:'#202124' }}>{equipo}</span>
      </div>
      {jugadores.length === 0 && <div style={{ fontSize:'.72rem', color:'#9aa0a6' }}>Sin datos</div>}
      {goleadores.length > 0 && (
        <div style={{ marginBottom:'10px' }}>
          <div style={{ fontSize:'.65rem', fontWeight:'700', color:'#5f6368', marginBottom:'4px', textTransform:'uppercase' }}>⚽ Goles</div>
          {goleadores.map(j => (
            <div key={j.player_id} style={{ display:'flex', alignItems:'center', gap:'6px', marginBottom:'4px' }}>
              <div style={{ width:'22px', height:'22px', borderRadius:'50%', background:'#f1f3f4', overflow:'hidden', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
                {j.players?.photo_face_url || j.players?.photo_url ? <img src={urlMini(j.players.photo_face_url || j.players.photo_url, 32)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <span style={{ fontSize:'.65rem' }}>👤</span>}
              </div>
              <span style={{ fontSize:'.78rem', color:'#202124', flex:1 }}>{j.players?.name}</span>
              <span style={{ fontSize:'.78rem', fontWeight:'700', color:'#1e8e3e' }}>×{j.goals_scored}</span>
            </div>
          ))}
        </div>
      )}
      {amarillas.length > 0 && (
        <div style={{ marginBottom:'8px' }}>
          <div style={{ fontSize:'.65rem', fontWeight:'700', color:'#5f6368', marginBottom:'4px', textTransform:'uppercase' }}>🟨 Amarillas</div>
          {amarillas.map(j => <div key={j.player_id} style={{ fontSize:'.75rem', color:'#e8710a', marginBottom:'2px' }}>• {j.players?.name}</div>)}
        </div>
      )}
      {azules.length > 0 && (
        <div style={{ marginBottom:'8px' }}>
          <div style={{ fontSize:'.65rem', fontWeight:'700', color:'#5f6368', marginBottom:'4px', textTransform:'uppercase' }}>🟦 Azules</div>
          {azules.map(j => <div key={j.player_id} style={{ fontSize:'.75rem', color:'#1a73e8', marginBottom:'2px' }}>• {j.players?.name}</div>)}
        </div>
      )}
      {rojas.length > 0 && (
        <div style={{ marginBottom:'8px' }}>
          <div style={{ fontSize:'.65rem', fontWeight:'700', color:'#5f6368', marginBottom:'4px', textTransform:'uppercase' }}>🟥 Rojas</div>
          {rojas.map(j => <div key={j.player_id} style={{ fontSize:'.75rem', color:'#d93025', marginBottom:'2px' }}>• {j.players?.name}</div>)}
        </div>
      )}
      {faltas.length > 0 && (
        <div style={{ marginBottom:'8px' }}>
          <div style={{ fontSize:'.65rem', fontWeight:'700', color:'#5f6368', marginBottom:'4px', textTransform:'uppercase' }}>✋ Faltas</div>
          {faltas.map(j => (
            <div key={j.player_id} style={{ display:'flex', justifyContent:'space-between', fontSize:'.75rem', color:'#5f6368', marginBottom:'2px' }}>
              <span>• {j.players?.name}</span><span style={{ fontWeight:'600' }}>{j.fouls}</span>
            </div>
          ))}
        </div>
      )}
      {goleadores.length===0 && amarillas.length===0 && azules.length===0 && rojas.length===0 && faltas.length===0 && jugadores.length>0 && (
        <div style={{ fontSize:'.72rem', color:'#9aa0a6' }}>Sin incidencias</div>
      )}
    </div>
  )
}

// Orden = camino real del torneo. "paso" numera lo que se hace en orden;
// "mas" guarda lo que no se toca todos los días (en celular van todas en una fila).
// El árbol de eliminatorias ya no se arma desde acá: las llaves se crean a mano en Calendario
// (con tercer puesto, ida y vuelta y sus reglas). Se deja en false en vez de borrar el código,
// por si algún día se quiere volver a mostrar.
const MOSTRAR_TAB_ELIMINATORIAS = false

// "Segunda edición", "Tercera edición"… (de la 11 en adelante: "Edición 11")
const ORDINALES_EDICION = ['', 'Primera', 'Segunda', 'Tercera', 'Cuarta', 'Quinta', 'Sexta', 'Séptima', 'Octava', 'Novena', 'Décima']
function nombreEdicion(n) { return ORDINALES_EDICION[n] ? `${ORDINALES_EDICION[n]} edición` : `Edición ${n}` }

const TABS = [
  { id: 'actividad',       label: 'Inicio',          icon: <Trophy size={16}/> },
  { id: 'equipos',         label: 'Equipos',         icon: <Shield size={16}/>,    paso: 1 },
  { id: 'grupos',          label: 'Grupos',          icon: <Users size={16}/>,     paso: 2 },
  { id: 'calendario',      label: 'Calendario',      icon: <Calendar size={16}/>,  paso: 3 },
  { id: 'eliminatorias',   label: 'Eliminatorias',   icon: <GitBranch size={16}/>, paso: 4 },
  { id: 'estadisticas',    label: 'Estadísticas',    icon: <BarChart2 size={16}/>, mas: true },
  { id: 'finanzas',        label: 'Finanzas',        icon: <DollarSign size={16}/>, mas: true },
  { id: 'informes',        label: 'Informes',        icon: <FileText size={16}/>,   mas: true },
  { id: 'personalizacion', label: 'Personalización', icon: <Palette size={16}/>,   mas: true },
]

function hexValido(v, fallback = '#1a73e8') {
  const t = (v || '').trim()
  if (/^#[0-9A-Fa-f]{6}$/.test(t)) return t
  if (/^[0-9A-Fa-f]{6}$/.test(t)) return `#${t}`
  return fallback
}

const inputStyle = {
  width: '100%', background: '#fff', border: '1px solid #dadce0',
  borderRadius: '8px', padding: '8px 12px', color: '#202124',
  fontSize: '.875rem', outline: 'none', boxSizing: 'border-box',
  fontFamily: 'system-ui, sans-serif', minHeight: '40px',
}
const labelStyle = {
  fontSize: '.75rem', fontWeight: '500', color: '#5f6368',
  display: 'block', marginBottom: '4px',
}

const FASES = [
  { value: 'grupo',     label: '🏟️ Grupo' },
  { value: 'octavos',   label: '⚔️ Octavos' },
  { value: 'cuartos',   label: '🔥 Cuartos de final' },
  { value: 'semifinal', label: '⚡ Semifinal' },
  { value: 'final',     label: '🏆 Final' },
]
// Fases al CREAR un partido a mano: las de siempre + tercer puesto (que por dentro
// se guarda como fase 'final' con ronda "Tercer puesto", igual que el que arma el sistema).
// "Mejor perdedor" se guarda como fase 'otra' con ronda "Mejor perdedor": el que gana sigue en el torneo y el que pierde queda eliminado.
const FASES_CREAR = [...FASES, { value: 'tercer_puesto', label: '🥉 Tercer puesto' }, { value: 'mejor_perdedor', label: '🔁 Mejor perdedor' }, { value: 'otro', label: '✨ Otra fase (repechaje, sétette, amistoso…)' }]
const RONDA_MEJOR_PERDEDOR = 'Mejor perdedor'
// Nombre de una fase 'otra' sin el "(ida)" / "(vuelta)" del final, para agrupar los dos partidos juntos
const nombreFaseOtra = r => (r || 'Otra fase').replace(/\s*\((ida|vuelta)\)\s*$/i, '') || 'Otra fase'
const ESTILOS_FORM_PARTIDO = `
.gpf{background:#fff;border:1px solid #e8eaed;border-radius:14px;padding:18px;margin-bottom:16px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.gpf-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.gpf-head b{font-size:1.05rem;color:#202124}
.gpf-x{background:#f1f3f4;border:0;border-radius:50%;width:34px;height:34px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#5f6368}
.gpf-body{display:flex;flex-direction:column;gap:14px}
.gpf-titulo{font-size:.68rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#80868b;margin-top:6px;padding-top:16px;border-top:1px solid #f1f3f4}
.gpf-body>.gpf-titulo:first-child{border-top:0;margin-top:0;padding-top:0}
.gpf-teams{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:12px;align-items:end}
.gpf-vs{text-align:center;font-weight:800;color:#80868b;font-size:.72rem;padding-bottom:13px}
.gpf-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.gpf select,.gpf input{min-width:0;max-width:100%;box-sizing:border-box;width:100%;min-height:44px}
.gpf input[type=date],.gpf input[type=time]{-webkit-appearance:none;appearance:none;background:#fff;display:block}
.gpf-chips{display:flex;flex-wrap:wrap;gap:8px}
.gpf-chip{border:1px solid #dadce0;background:#fff;color:#3c4043;border-radius:999px;padding:0 15px;min-height:40px;font-size:.84rem;font-weight:600;font-family:inherit;cursor:pointer}
.gpf-chip.on{background:#1a73e8;border-color:#1a73e8;color:#fff}
.gpf-panel{background:#f8f9fa;border:1px solid #eef0f2;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:16px}
.gpf-fila-t{font-size:.8rem;font-weight:700;color:#202124;margin-bottom:6px}
.gpf-seg{display:flex;background:#e8eaed;border-radius:10px;padding:3px;gap:3px}
.gpf-seg button{flex:1;min-height:40px;border:0;border-radius:8px;background:transparent;font-size:.82rem;font-weight:600;color:#5f6368;font-family:inherit;cursor:pointer;padding:0 8px}
.gpf-seg button.on{background:#fff;color:#1a73e8;box-shadow:0 1px 3px rgba(0,0,0,.15);font-weight:700}
.gpf-hint{font-size:.74rem;color:#5f6368;margin-top:6px;line-height:1.4}
.gpf-link{background:none;border:0;padding:4px 0;color:#1a73e8;font-weight:700;font-size:.82rem;cursor:pointer;min-height:34px;text-align:left;font-family:inherit}
.gpf-adv{display:flex;flex-direction:column;gap:16px;padding-top:14px;border-top:1px dashed #dfe2e6}
.gpf-foot{display:flex;gap:10px;margin-top:8px}
.gpf-foot button{flex:1;min-height:48px;border-radius:10px;font-size:.9rem;font-weight:700;cursor:pointer;font-family:inherit}
.gpf-ok{background:#1a73e8;color:#fff;border:0}.gpf-ok:disabled{opacity:.7;cursor:default}
.gpf-no{background:#fff;color:#5f6368;border:1px solid #dadce0}
@media (min-width:601px){.gpf-foot{justify-content:flex-end}.gpf-foot button{flex:0 0 auto;padding:0 30px}}
@media (max-width:600px){
  .gpf{padding:16px 14px}
  .gpf-teams{grid-template-columns:minmax(0,1fr);gap:8px}
  .gpf-vs{padding:0;display:flex;align-items:center;gap:10px}
  .gpf-vs::before,.gpf-vs::after{content:'';flex:1;height:1px;background:#e8eaed}
}
`
const ESTILOS_CAL_TORNEO = `
.gcz-sec{font-size:.68rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#80868b;margin:4px 2px 10px}
.gcz-opts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:14px}
.gcz-opt{text-align:left;background:#fff;border:1px solid #e8eaed;border-radius:14px;padding:14px 16px;cursor:pointer;display:flex;gap:12px;align-items:flex-start;font-family:inherit;box-shadow:0 1px 3px rgba(0,0,0,.06);min-width:0}
.gcz-opt.on{border:2px solid #1a73e8;background:#f5f9ff;padding:13px 15px}
.gcz-ico{width:42px;height:42px;border-radius:12px;background:#e8f0fe;color:#1a73e8;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.gcz-t{font-weight:700;color:#202124;font-size:.95rem;line-height:1.25}
.gcz-d{font-size:.78rem;color:#5f6368;line-height:1.4;margin-top:3px}
.gcz-prog{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:0 2px 16px;font-size:.8rem;color:#5f6368}
.gcz-flyer{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid #1e8e3e;color:#1e8e3e;border-radius:9px;min-height:38px;padding:0 14px;font-size:.8rem;font-weight:700;font-family:inherit;cursor:pointer}
.gcz-canchas-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.gcz-canchas-grid input{min-width:0;width:100%;box-sizing:border-box;min-height:44px}
.gcz-add{margin-top:10px;width:100%;min-height:44px;background:#1a73e8;border:0;border-radius:10px;color:#fff;font-weight:700;font-size:.86rem;font-family:inherit;cursor:pointer}
.gcz-ayuda{font-size:.76rem;color:#5f6368;line-height:1.4;margin:-4px 0 12px}
.gcz-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 2px 12px}
.gcz-top .gcz-main{flex:1;max-width:320px}
.gcz-top .gcz-chip{min-height:48px;flex-shrink:0}
.gcz-resumen{font-size:.9rem;color:#202124}
.gcz-resumen span{color:#5f6368}
.gcz-main{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 20px;border:0;border-radius:12px;background:#1a73e8;color:#fff;font-weight:800;font-size:.95rem;font-family:inherit;cursor:pointer;box-shadow:0 2px 8px rgba(26,115,232,.3);touch-action:manipulation}
.gcz-menu{background:#fff;border:1px solid #e8eaed;border-radius:14px;margin:0 0 12px;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,.08)}
.gcz-fila{width:100%;text-align:left;display:flex;align-items:center;gap:12px;padding:14px 16px;background:#fff;border:0;border-bottom:1px solid #f1f3f4;cursor:pointer;font-family:inherit;min-height:64px;touch-action:manipulation}
.gcz-fila:last-child{border-bottom:0}
.gcz-fila-c{display:flex;flex-direction:column;gap:2px;min-width:0}
.gcz-fila-c b{font-size:.95rem;color:#202124}
.gcz-fila-c span{font-size:.78rem;color:#5f6368;line-height:1.35}
.gcz-chips{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}
.gcz-chip{display:inline-flex;align-items:center;gap:6px;min-height:38px;padding:0 14px;border-radius:999px;border:1px solid #dadce0;background:#fff;color:#3c4043;font-size:.8rem;font-weight:700;font-family:inherit;cursor:pointer;touch-action:manipulation}
.gcz-hint{font-size:.76rem;color:#80868b;margin:0 2px 10px;line-height:1.4}
.gcz-flujo{display:flex;align-items:center;gap:12px;margin:0 0 14px;flex-wrap:wrap}
.gcz-back{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 16px 0 12px;border-radius:12px;border:1.5px solid #dadce0;background:#fff;color:#202124;font-weight:800;font-size:.9rem;font-family:inherit;cursor:pointer;touch-action:manipulation}
.gcz-flujo-t{font-weight:800;font-size:1rem;color:#202124}
.gcz-pasos{background:#fff;border:1px solid #e8eaed;border-radius:16px;padding:16px;margin:0 0 14px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.gcz-pasos-t{font-weight:800;font-size:1rem;color:#202124;margin-bottom:12px}
.gcz-paso{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid #f1f3f4}
.gcz-paso:first-of-type{border-top:0}
.gcz-n{width:30px;height:30px;border-radius:50%;background:#e8f0fe;color:#1a73e8;font-weight:900;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:.9rem}
.gcz-n.ok{background:#e6f4ea;color:#1e8e3e}
.gcz-paso-c{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.gcz-paso-c b{font-size:.92rem;color:#202124}
.gcz-paso-c span{font-size:.8rem;color:#5f6368;line-height:1.4}
.gcz-paso-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.gcz-mini{min-height:38px;padding:0 14px;border-radius:10px;border:1px solid #dadce0;background:#fff;color:#1a73e8;font-weight:800;font-size:.8rem;font-family:inherit;cursor:pointer;flex-shrink:0;touch-action:manipulation}
.gcz-mini.azul{background:#1a73e8;border-color:#1a73e8;color:#fff}
@media (max-width:600px){.gcz-opts{grid-template-columns:minmax(0,1fr)}.gcz-canchas-grid{grid-template-columns:minmax(0,1fr)}}
`
const NOMBRE_FASE_CHIP = { grupo: 'Grupo', octavos: 'Octavos', cuartos: 'Cuartos', semifinal: 'Semifinal', final: 'Final', tercer_puesto: '3.er puesto', mejor_perdedor: 'Mejor perdedor', otro: 'Otra fase' }
const FASES_CON_LLAVE = ['octavos', 'cuartos', 'semifinal', 'final', 'tercer_puesto']
const FASE_LABEL = { grupo:'🏟️ Grupo', octavos:'⚔️ Octavos', cuartos:'🔥 Cuartos', semifinal:'⚡ Semifinal', final:'🏆 Final', otra:'✨ Otra fase' }

const COLORES_GRUPO = ['#1a73e8','#e8710a','#1e8e3e','#9955ff','#d93025','#00a896','#f9a825','#4488ff']

const FASE_ORDEN = ['octavos', 'cuartos', 'semifinal', 'final']

// Días de la semana en el mismo orden que Date.getDay() (0=domingo), para
// cruzar la fecha real de un partido con las preferencias de días guardadas
// por equipo (tournament_teams.dias_preferidos).
const DIAS_SEMANA = [
  { key: 'domingo',   corta: 'D', label: 'Domingo' },
  { key: 'lunes',     corta: 'L', label: 'Lunes' },
  { key: 'martes',    corta: 'M', label: 'Martes' },
  { key: 'miercoles', corta: 'X', label: 'Miércoles' },
  { key: 'jueves',    corta: 'J', label: 'Jueves' },
  { key: 'viernes',   corta: 'V', label: 'Viernes' },
  { key: 'sabado',    corta: 'S', label: 'Sábado' },
]
// Se muestran en el orden habitual lunes→domingo (distinto al índice de getDay)
const DIAS_SEMANA_UI = [1, 2, 3, 4, 5, 6, 0].map(i => DIAS_SEMANA[i])

// ── Rotación de equipos: días, horas y canchas ────────────────────────────
// Cuando hay varios escenarios/canchas y se juega varios días, hay que
// "turnear" a los equipos para que no le toque siempre la misma cancha, el
// mismo horario o el mismo día al mismo equipo. Esta función mira todo lo que
// ya tiene programado el equipo en el torneo (jugado o por jugar) y devuelve:
//  · ultima: día, hora y cancha de su programación anterior más reciente;
//  · alerta: texto si ya jugó 2 o más veces en esta cancha (del MISMO
//    escenario) / a esta hora / en este día de la semana.
function listaEs(piezas) {
  if (piezas.length <= 1) return piezas.join('')
  return `${piezas.slice(0, -1).join(', ')} y ${piezas[piezas.length - 1]}`
}
// Identifica la cancha de un partido guardado. Dos escenarios pueden tener
// una "Cancha 1" cada uno y son canchas DISTINTAS: por eso se compara primero
// por la cancha exacta (matches.cancha_id, que ya sabe de qué escenario es).
// En partidos viejos que solo guardaron el nombre se deduce SOLO si ese nombre
// es único entre las canchas del torneo; si el mismo nombre existe en dos
// escenarios no hay forma de saber cuál era, y ese partido no se cuenta como
// "misma cancha" (null) para no dar avisos falsos.
function claveCanchaPartido(m, canchasTorneo) {
  if (m?.cancha_id != null && m.cancha_id !== '') return `id:${m.cancha_id}`
  if (!m?.location) return null
  const coinc = (canchasTorneo || []).filter(c => c.nombre === m.location)
  if (coinc.length === 1) return `id:${coinc[0].id}`
  if (coinc.length > 1) return null
  return `txt:${m.location}`
}
const normTxt = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
function etiquetaCancha(c) {
  return c ? `${c.escenario ? c.escenario + ' · ' : ''}${c.nombre}` : ''
}
function etiquetaCanchaPartido(m, canchasTorneo) {
  const k = claveCanchaPartido(m, canchasTorneo)
  const c = k?.startsWith('id:') ? (canchasTorneo || []).find(x => `id:${x.id}` === k) : null
  return c ? etiquetaCancha(c) : (m?.location || 'sin cancha')
}

function analizarRotacionEquipo(partidosTorneo, teamId, { fecha, hora, canchaId, excluirId } = {}, canchasTorneo = []) {
  if (!teamId) return null
  const suyos = (partidosTorneo || []).filter(m =>
    m.id !== excluirId && m.played_at && !m.tipo_resultado && (m.home_team_id === teamId || m.away_team_id === teamId))
  if (suyos.length === 0) return { ultima: null, alerta: null }

  // "Última programación" = la más reciente ANTES del partido que se está
  // armando (si todavía no hay fecha, la más reciente de todas).
  const objetivo = fecha ? new Date(`${fecha}T${hora || '00:00'}:00-05:00`).getTime() : Infinity
  const previos = suyos.filter(m => new Date(m.played_at).getTime() < objetivo)
    .sort((a, b) => new Date(b.played_at) - new Date(a.played_at))
  const u = previos[0] || null
  let ultima = null
  if (u) {
    const d = new Date(u.played_at)
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    ultima = `${d.toLocaleDateString('es-CO', { weekday: 'short', day: '2-digit', month: 'short' })} · ${fmtHora12(hhmm)} · ${etiquetaCanchaPartido(u, canchasTorneo)}`
  }

  const diaObj = fecha ? DIAS_SEMANA[new Date(fecha + 'T00:00:00').getDay()] : null
  const horaNum = hora ? parseInt(hora, 10) : NaN
  const claveObjetivo = canchaId != null && canchaId !== '' ? `id:${canchaId}` : null
  const canchaObj = claveObjetivo ? canchasTorneo.find(c => `id:${c.id}` === claveObjetivo) : null
  const vCancha = claveObjetivo ? suyos.filter(m => claveCanchaPartido(m, canchasTorneo) === claveObjetivo).length : 0
  const vHora = !isNaN(horaNum) ? suyos.filter(m => new Date(m.played_at).getHours() === horaNum).length : 0
  const vDia = diaObj ? suyos.filter(m => DIAS_SEMANA[new Date(m.played_at).getDay()].key === diaObj.key).length : 0
  const piezas = []
  if (vCancha >= 2) piezas.push(`${vCancha} veces en ${etiquetaCancha(canchaObj) || 'esta cancha'}`)
  if (vHora >= 2) piezas.push(`${vHora} veces a las ${fmtHora12(`${String(horaNum).padStart(2, '0')}:00`)}`)
  if (vDia >= 2) piezas.push(`${vDia} veces un ${diaObj.label.toLowerCase()}`)
  return { ultima, alerta: piezas.length ? `ya jugó ${listaEs(piezas)}` : null }
}

// Bloque de avisos de rotación para un partido: una línea gris con la última
// programación de cada equipo y, si repite cancha/hora/día, un aviso naranja
// por equipo. items: [{ nombre, a: resultado de analizarRotacionEquipo }]
// Recomendación al programar: el equipo tiene una multa / W / deuda anotada sin pagar. No bloquea nada: solo avisa
// para que el organizador decida si lo programa o no.
function AvisoMulta({ monto, derecha = false }) {
  if (!(monto > 0)) return null
  return (
    <div style={{ marginTop: '3px', fontSize: '.68rem', lineHeight: 1.3, color: '#b45309', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '8px', padding: '3px 8px', fontWeight: '700', textAlign: derecha ? 'right' : 'left', whiteSpace: 'normal' }}>
      ⛔ Este equipo debe una multa ({'$' + Math.round(monto).toLocaleString('es-CO')}) · mira si lo programas
    </div>
  )
}

function AvisosRotacion({ items }) {
  const conUltima = items.filter(it => it.a?.ultima)
  const conAlerta = items.filter(it => it.a?.alerta)
  if (conUltima.length === 0 && conAlerta.length === 0) return null
  return (
    <>
      {conUltima.length > 0 && (
        <div style={{ fontSize: '.7rem', color: '#5f6368', paddingLeft: '10px', lineHeight: 1.45 }}>
          🕘 Último partido — {conUltima.map((it, i) => (
            <span key={i}>{i > 0 && <span style={{ color: '#bdbdbd' }}> &nbsp;|&nbsp; </span>}<b style={{ color: '#3c4043' }}>{it.nombre}</b>: {it.a.ultima}</span>
          ))}
        </div>
      )}
      {conAlerta.map((it, i) => (
        <div key={i} style={{ fontSize: '.72rem', color: '#e8710a', fontWeight: '600', paddingLeft: '10px', lineHeight: 1.45 }}>
          ⚠️ {it.nombre} {it.a.alerta} — conviene rotarlo
        </div>
      ))}
    </>
  )
}
// Horas que se pueden marcar como horario específico de un día (5am–11pm,
// suficiente para torneos amateur de fútbol 5/7/11).
const HORAS_CHIP = Array.from({ length: 19 }, (_, i) => `${String(i + 5).padStart(2, '0')}:00`)

// played_at llega de Supabase en UTC (ej: "2026-07-25T01:00:00+00:00").
// Colombia es UTC-5 todo el año — se resta ese offset para sacar la fecha/hora
// que realmente se ve en el reloj acá, y no la que sale de cortar el string tal cual.
function playedAtToLocal(playedAt) {
  if (!playedAt) return { fecha: '', hora: '' }
  const d = new Date(playedAt)
  if (isNaN(d.getTime())) return { fecha: '', hora: '' }
  const local = new Date(d.getTime() - 5 * 60 * 60 * 1000)
  return { fecha: local.toISOString().slice(0, 10), hora: local.toISOString().slice(11, 16) }
}

function TeamLogo({ logo_url, name, size = 28 }) {
  const iniciales = (name || '?').split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase()
  if (logo_url) return <img src={urlMini(logo_url, 40)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain' }}/>
  return (
    <div style={{ width: '100%', height: '100%', background: 'linear-gradient(135deg, #1a73e8, #6c35de)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ fontSize: size * 0.32 + 'px', fontWeight: '800', color: '#fff', fontFamily: 'system-ui' }}>{iniciales}</span>
    </div>
  )
}

// Sorteo físico: arrastrar un equipo y soltarlo encima de otro arma el
// cruce. Funciona con mouse y con el dedo (pointer/touch events, sin
// depender del drag-and-drop nativo de HTML5 que no anda bien en celular).
function SorteoManualDrag({ pendientes, llaves, onFormarLlave, onDeshacerLlave }) {
  const [drag, setDrag]     = useState(null) // { team, x, y }
  const [sobreId, setSobreId] = useState(null)

  useEffect(() => {
    if (!drag) return
    function pos(e) {
      if (e.touches && e.touches[0]) return { x: e.touches[0].clientX, y: e.touches[0].clientY }
      if (e.changedTouches && e.changedTouches[0]) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY }
      return { x: e.clientX, y: e.clientY }
    }
    function onMove(e) {
      if (e.cancelable) e.preventDefault()
      const { x, y } = pos(e)
      setDrag(d => d ? { ...d, x, y } : d)
      const el = document.elementFromPoint(x, y)
      const chip = el && el.closest ? el.closest('[data-chip-id]') : null
      const chipId = chip ? chip.getAttribute('data-chip-id') : null
      setSobreId(chipId && chipId !== String(drag.team.id) ? chipId : null)
    }
    function onUp(e) {
      const { x, y } = pos(e)
      const el = document.elementFromPoint(x, y)
      const chip = el && el.closest ? el.closest('[data-chip-id]') : null
      const chipId = chip ? chip.getAttribute('data-chip-id') : null
      if (chipId && chipId !== String(drag.team.id)) {
        const destino = pendientes.find(p => String(p.id) === chipId)
        if (destino) onFormarLlave(drag.team, destino)
      }
      setDrag(null); setSobreId(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onUp)
    }
  }, [drag, pendientes, onFormarLlave])

  function startDrag(e, team) {
    e.preventDefault()
    const p = e.touches ? e.touches[0] : e
    setDrag({ team, x: p.clientX, y: p.clientY })
  }

  return (
    <div>
      <div style={{ fontSize: '.72rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '6px' }}>
        SIN ASIGNAR — arrastrá un equipo y soltalo encima de otro para armar el cruce
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px', minHeight: '44px', padding: '10px', background: '#fafbfc', border: '1px dashed #dadce0', borderRadius: '10px' }}>
        {pendientes.map(eq => (
          <div key={eq.id} data-chip-id={eq.id}
            onMouseDown={e => startDrag(e, eq)} onTouchStart={e => startDrag(e, eq)}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px', borderRadius: '20px',
              background: sobreId === String(eq.id) ? '#fff4e5' : '#fff',
              border: sobreId === String(eq.id) ? '2px solid #e8710a' : '1px solid #dadce0',
              cursor: 'grab', userSelect: 'none', touchAction: 'none',
              opacity: drag?.team.id === eq.id ? .25 : 1,
            }}>
            <div style={{ width: '18px', height: '18px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={eq.logo_url} name={eq.name} size={18}/></div>
            <span style={{ fontSize: '.76rem', fontWeight: '600', color: '#202124' }}>{eq.name}</span>
          </div>
        ))}
        {pendientes.length === 0 && <div style={{ fontSize: '.75rem', color: '#9aa0a6', padding: '4px' }}>Todos los equipos ya están emparejados ✓</div>}
      </div>

      {llaves.length > 0 && (
        <>
          <div style={{ fontSize: '.72rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '6px' }}>LLAVES ARMADAS</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
            {llaves.map(([a, b], i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', padding: '7px 10px' }}>
                <span style={{ fontSize: '.65rem', fontWeight: '700', color: '#9aa0a6', flexShrink: 0 }}>Llave {i + 1}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flex: 1, minWidth: 0 }}><TeamLogo logo_url={a.logo_url} name={a.name} size={16}/><span style={{ fontSize: '.75rem', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span></div>
                <span style={{ fontSize: '.65rem', color: '#e8710a', fontWeight: '700', flexShrink: 0 }}>vs</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flex: 1, minWidth: 0 }}><TeamLogo logo_url={b.logo_url} name={b.name} size={16}/><span style={{ fontSize: '.75rem', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</span></div>
                <button onClick={() => onDeshacerLlave(i)} title="Deshacer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#d93025', fontSize: '.8rem', flexShrink: 0 }}>✕</button>
              </div>
            ))}
          </div>
        </>
      )}

      {drag && (
        <div style={{ position: 'fixed', left: drag.x - 60, top: drag.y - 18, zIndex: 3000, pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px', borderRadius: '20px', background: '#fff', border: '2px solid #e8710a', boxShadow: '0 4px 16px rgba(0,0,0,.3)' }}>
          <div style={{ width: '18px', height: '18px', borderRadius: '4px', overflow: 'hidden' }}><TeamLogo logo_url={drag.team.logo_url} name={drag.team.name} size={18}/></div>
          <span style={{ fontSize: '.76rem', fontWeight: '700', color: '#202124' }}>{drag.team.name}</span>
        </div>
      )}
    </div>
  )
}

function ModalPosterEquipo({ equipo, onClose }) {
  const [generando, setGenerando] = useState(false)
  const [posterHtml, setPosterHtml] = useState(null)

  async function generarPoster() {
    setGenerando(true)
    try {
      // Generar poster localmente sin API
      const logoHtml = equipo.logo_url
        ? `<div style="width:120px;height:120px;border-radius:50%;overflow:hidden;border:3px solid #f9a825;margin:0 auto 16px;background:#1e2d3d;display:flex;align-items:center;justify-content:center"><img src="${equipo.logo_url}" style="width:100%;height:100%;object-fit:contain;padding:8px"/></div>`
        : `<div style="width:120px;height:120px;border-radius:50%;background:#1e2d3d;border:3px solid #f9a825;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;font-size:3rem">⚽</div>`
      const logrosHtml = (equipo.logros || 'Participante Liga Golmebol Armenia 2026').split(',').map(l => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.1)"><span style="color:#f9a825;font-size:1.1rem">🏆</span><span style="color:#e8f4fd;font-size:.85rem">${l.trim()}</span></div>`).join('')
      const html = `<div style="width:600px;min-height:800px;background:linear-gradient(160deg,#07070e 0%,#0d1117 40%,#07224a 100%);padding:48px 40px;box-sizing:border-box;font-family:system-ui,sans-serif;position:relative;overflow:hidden">
        <div style="position:absolute;top:-60px;right:-60px;width:240px;height:240px;border-radius:50%;background:rgba(26,115,232,.08);border:1px solid rgba(26,115,232,.15)"></div>
        <div style="position:absolute;bottom:-40px;left:-40px;width:180px;height:180px;border-radius:50%;background:rgba(249,168,37,.05);border:1px solid rgba(249,168,37,.1)"></div>
        <div style="text-align:center;position:relative;z-index:1">
          <div style="font-size:.7rem;letter-spacing:.3em;color:#7a9ab5;text-transform:uppercase;margin-bottom:24px">GOLMEBOL · ARMENIA, QUINDÍO</div>
          ${logoHtml}
          <div style="font-size:2.2rem;font-weight:900;color:#fff;letter-spacing:.05em;margin-bottom:6px;text-transform:uppercase">${equipo.name}</div>
          <div style="font-size:.85rem;color:#7a9ab5;margin-bottom:4px">${equipo.modalidad||'Fútbol'} · ${equipo.genero||''} · ${equipo.city||'Armenia'}</div>
          <div style="width:60px;height:2px;background:linear-gradient(90deg,transparent,#f9a825,transparent);margin:20px auto"></div>
          ${equipo.descripcion ? `<div style="font-size:.875rem;color:#b8d4e8;line-height:1.7;margin-bottom:24px;padding:0 8px">${equipo.descripcion}</div>` : ''}
          <div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:16px;margin-bottom:24px;text-align:left">
            <div style="font-size:.7rem;letter-spacing:.2em;color:#f9a825;text-transform:uppercase;margin-bottom:10px;font-weight:700">Palmarés</div>
            ${logrosHtml}
          </div>
          <div style="display:flex;align-items:center;justify-content:center;gap:8px;margin-top:8px">
            <div style="height:1px;background:rgba(255,255,255,.1);flex:1"></div>
            <span style="font-size:.7rem;color:#7a9ab5;letter-spacing:.15em">BIENVENIDOS</span>
            <div style="height:1px;background:rgba(255,255,255,.1);flex:1"></div>
          </div>
        </div>
      </div>`
      setPosterHtml(html)
    } catch(e) { console.error(e) }
    setGenerando(false)
  }

  useEffect(() => { generarPoster() }, [])

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.7)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px', overflow:'auto' }}>
      <div style={{ background:'#fff', borderRadius:'16px', width:'100%', maxWidth:'680px', maxHeight:'95vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>
        <div style={{ padding:'14px 20px', borderBottom:'1px solid #e8eaed', display:'flex', alignItems:'center', justifyContent:'space-between', flexShrink:0 }}>
          <div><div style={{ fontWeight:'700', fontSize:'.9rem', color:'#202124' }}>Poster — {equipo.name}</div><div style={{ fontSize:'.7rem', color:'#9aa0a6' }}>Generado con IA</div></div>
          <div style={{ display:'flex', gap:'8px' }}>
            {posterHtml && <button onClick={generarPoster} style={{ padding:'5px 12px', background:'#f1f3f4', border:'none', borderRadius:'8px', cursor:'pointer', color:'#5f6368', fontSize:'.78rem' }}>🔄 Regenerar</button>}
            <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#9aa0a6' }}><X size={18}/></button>
          </div>
        </div>
        <div style={{ flex:1, overflowY:'auto', padding:'20px', display:'flex', justifyContent:'center', alignItems: generando?'center':'flex-start' }}>
          {generando ? (
            <div style={{ textAlign:'center', color:'#5f6368' }}>
              <div style={{ fontSize:'2rem', marginBottom:'8px' }}>🎨</div>
              <div style={{ fontWeight:'600' }}>Generando poster con IA...</div>
            </div>
          ) : posterHtml ? (
            <div dangerouslySetInnerHTML={{ __html: posterHtml }} style={{ width:'100%', maxWidth:'600px' }}/>
          ) : <div style={{ color:'#9aa0a6' }}>Error generando poster</div>}
        </div>
      </div>
    </div>
  )
}

function ModalUniformeEquipo({ equipo, onClose }) {
  const [uploading, setUploading] = useState(false)
  const [preview,   setPreview]   = useState(equipo.uniforme_url || null)

  async function handleUpload(e) {
    const file = e.target.files[0]
    if (!file) return
    setUploading(true)
    const objectUrl = URL.createObjectURL(file)
    setPreview(objectUrl)
    const path = `uniformes/${equipo.id}_${Date.now()}.${file.name.split('.').pop()}`
    const { error } = await supabase.storage.from('teams').upload(path, file, { upsert: true })
    if (!error) {
      const { data: urlData } = supabase.storage.from('teams').getPublicUrl(path)
      await supabase.from('teams').update({ uniforme_url: urlData.publicUrl }).eq('id', equipo.id)
      setPreview(urlData.publicUrl)
    }
    setUploading(false)
  }

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
      <div style={{ background:'#fff', borderRadius:'16px', width:'100%', maxWidth:'480px', overflow:'hidden' }}>
        <div style={{ padding:'14px 20px', borderBottom:'1px solid #e8eaed', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ fontWeight:'700', fontSize:'.9rem', color:'#202124' }}>Uniforme — {equipo.name}</div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#9aa0a6' }}><X size={18}/></button>
        </div>
        <div style={{ padding:'20px' }}>
          <label style={{ display:'block', border:'2px dashed #dadce0', borderRadius:'12px', padding:'28px', textAlign:'center', cursor:'pointer', background:'#f8f9fa', marginBottom:'14px' }}>
            <input type="file" accept="image/*" onChange={handleUpload} style={{ display:'none' }}/>
            {preview
              ? <img src={preview} style={{ maxHeight:'180px', maxWidth:'100%', objectFit:'contain', borderRadius:'8px' }}/>
              : <div><div style={{ fontSize:'2rem', marginBottom:'6px' }}>👕</div><div style={{ fontSize:'.875rem', color:'#5f6368' }}>Click para subir foto del uniforme</div></div>}
          </label>
          {uploading && <div style={{ textAlign:'center', fontSize:'.8rem', color:'#9aa0a6', marginBottom:'10px' }}>Subiendo...</div>}
          <button onClick={onClose} style={{ width:'100%', padding:'10px', background:'#1a73e8', border:'none', borderRadius:'8px', cursor:'pointer', color:'#fff', fontWeight:'600', fontSize:'.875rem' }}>Listo</button>
        </div>
      </div>
    </div>
  )
}

function EquiposDesactivadosTorneo({ torneoId, onReactivar, showMsg }) {
  const [lista, setLista] = useState([])
  const navigate = useNavigate()

  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('tournament_teams')
        .select('*, teams(id,name,logo_url,city)')
        .eq('tournament_id', torneoId)
        .eq('activo', false)
      setLista(data || [])
    }
    load()
  }, [torneoId])

  if (lista.length === 0) return <div style={{ fontSize:'.8rem', color:'#9aa0a6', padding:'12px 0' }}>No hay equipos desactivados</div>

  return (
    <div style={{ background:'#fff', border:'1px solid #fad2cf', borderRadius:'12px', overflow:'hidden' }}>
      {lista.map((tt, i) => (
        <div key={tt.id} style={{ padding:'12px 16px', borderBottom: i<lista.length-1?'1px solid #f1f3f4':'none', display:'flex', alignItems:'center', gap:'12px', opacity:.7 }}>
          <div style={{ width:'36px', height:'36px', borderRadius:'8px', overflow:'hidden', flexShrink:0, background:'#f1f3f4', display:'flex', alignItems:'center', justifyContent:'center' }}>
            {tt.teams?.logo_url ? <img src={urlMini(tt.teams.logo_url, 40)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'contain', padding:'2px' }}/> : <Shield size={16} color="#9aa0a6"/>}
          </div>
          <div style={{ flex:1 }}>
            <div style={{ fontWeight:'600', fontSize:'.875rem', color:'#5f6368' }}>{tt.teams?.name}</div>
            <div style={{ fontSize:'.7rem', color:'#9aa0a6' }}>Desactivado de este torneo</div>
          </div>
          <button onClick={async () => {
            await supabase.from('tournament_teams').update({ activo: true }).eq('id', tt.id)
            showMsg(`${tt.teams?.name} reactivado ✓`)
            onReactivar()
            setLista(prev => prev.filter(x => x.id !== tt.id))
          }} style={{ padding:'5px 12px', background:'#e6f4ea', border:'1px solid #ceead6', borderRadius:'8px', cursor:'pointer', color:'#1e8e3e', fontSize:'.8rem', fontWeight:'600' }}>
            Reactivar
          </button>
        </div>
      ))}
    </div>
  )
}

// Finanzas: los equipos SIEMPRE van en orden alfabético (A-Z, sin importar tildes ni mayúsculas) y no se mueven
// de lugar cuando cambia lo que deben — así cada equipo siempre está en el mismo sitio de la lista.
const porNombreEquipo = (a, b) => ((a.equipo?.name || a.name || '')).localeCompare((b.equipo?.name || b.name || ''), 'es', { sensitivity: 'base' })

// Nombre de la cuenta "multas" de un equipo según lo que de verdad debe: si solo tiene deudas anotadas a mano NO es una
// multa ni un W, así que sale "Deuda anotada"; si tiene W/multa sale "Multa / W"; si tiene las dos, ambas.
function etiquetaCuentaMultas(r) {
  const hayW = ((r?.w || 0) + (r?.multas || 0)) > 0
  const nDeudas = (r?.deudasDetalle || []).length || ((r?.deudas || 0) > 0 ? 1 : 0)
  if (hayW && nDeudas > 0) return '⛔ Multa / W y deuda anotada'
  if (nDeudas > 0) return nDeudas > 1 ? '➖ Deudas anotadas' : '➖ Deuda anotada'
  return '⛔ Multa / W'
}

export default function AdminTorneoDetallePage() {
  const { id } = useParams()
  const { rol } = useAuthStore()
  const esAdminRol = rol?.rol ? rol.rol === 'admin' : true // sin sistema de roles cargado, el admin ve todo
  const esOrganizador = rol?.rol === 'organizador'
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  // Borrador de la jornada aleatoria: se guarda en localStorage para que si
  // el navegador recarga o el admin cambia de pestaña y vuelve, siga exactamente
  // donde iba. Solo "Guardar jornada" o "Salir" lo eliminan.
  const draftJornadaKey = `jornada_draft_${id}`
  const draftJornadaRef = useRef(undefined)
  if (draftJornadaRef.current === undefined) {
    try { draftJornadaRef.current = JSON.parse(localStorage.getItem(`jornada_draft_${id}`)) || null } catch { draftJornadaRef.current = null }
  }
  const draftJornada = draftJornadaRef.current
  // Canchas, días y horarios que el organizador ya marcó: se recuerdan para la próxima jornada
  const ajustesJornadaKey = `jornada_ajustes_${id}`
  const [ajustesGuardados] = useState(() => { try { return JSON.parse(localStorage.getItem(`jornada_ajustes_${id}`)) || null } catch { return null } })

  const [torneo,    setTorneo]    = useState(null)
  const [ediciones, setEdiciones] = useState([]) // otras ediciones de este mismo torneo (hermanas), para el link "Ver ediciones"
  const [equipos,   setEquipos]   = useState([])
  const [partidos,  setPartidos]  = useState([])
  // Descuentos de puntos del torneo (sanciones): se suman a la tabla con su motivo.
  const [descuentos, setDescuentos] = useState([])
  const recargarDescuentos = useCallback(async () => {
    if (!id) return
    setDescuentos(await cargarDescuentos(id))
  }, [id])
  useEffect(() => { recargarDescuentos() }, [recargarDescuentos])
  // Modal "Descontar puntos": { equipo } del equipo elegido en la tabla
  const [modalDescuento, setModalDescuento] = useState(null)
  const [formDescuento, setFormDescuento] = useState({ signo: -1, puntos: '', motivo: '' })
  const [guardandoDescuento, setGuardandoDescuento] = useState(false)
  const [borrarDescuentoId, setBorrarDescuentoId] = useState(null) // 2º toque confirma
  function abrirDescuento(row) {
    setFormDescuento({ signo: -1, puntos: '', motivo: '' })
    setBorrarDescuentoId(null)
    setModalDescuento({ equipo: row.equipo })
  }
  async function guardarDescuento() {
    const n = parseInt(formDescuento.puntos, 10)
    const motivo = formDescuento.motivo.trim()
    if (!Number.isFinite(n) || n <= 0) { showMsg('Escribe cuántos puntos (un número mayor a 0)', 'error'); return }
    if (!motivo) { showMsg('Escribe el motivo: lo verá todo el que mire la tabla', 'error'); return }
    setGuardandoDescuento(true)
    const { error } = await supabase.from('descuentos_puntos').insert({
      tournament_id: id, team_id: modalDescuento.equipo.id, puntos: n * formDescuento.signo, motivo,
    })
    setGuardandoDescuento(false)
    if (error) {
      showMsg(/descuentos_puntos|relation|schema cache/i.test(error.message || '')
        ? avisoMigracion('migracion_w_y_descuentos.sql')
        : errorAmigable(error, 'No se pudo guardar el descuento'), 'error')
      return
    }
    setFormDescuento({ signo: -1, puntos: '', motivo: '' })
    await recargarDescuentos()
    showMsg(formDescuento.signo < 0 ? 'Descuento aplicado' : 'Puntos sumados')
  }
  async function borrarDescuento(d) {
    if (borrarDescuentoId !== d.id) { setBorrarDescuentoId(d.id); return }
    const { error } = await supabase.from('descuentos_puntos').delete().eq('id', d.id)
    setBorrarDescuentoId(null)
    if (error) { showMsg(errorAmigable(error, 'No se pudo quitar el descuento'), 'error'); return }
    await recargarDescuentos()
    showMsg('Descuento eliminado')
  }
  const [jugadores, setJugadores] = useState([])
  const [sanciones,        setSanciones]        = useState([]) // sanciones activas de este torneo (o globales) sobre jugadores del torneo
  const [modalSuspender,   setModalSuspender]    = useState(null) // registro (j) del jugador a suspender
  const [formSancion,      setFormSancion]       = useState({ motivo: '', meses: '1' })
  const [suspendiendo,     setSuspendiendo]      = useState(false)
  const [canchas,   setCanchas]   = useState([])
  const [fechas,    setFechas]    = useState([])
  const [loading,   setLoading]   = useState(true)
  // La pestaña activa se refleja en la URL (?tab=) para que si el celular
  // recarga la página al volver de otra app (WhatsApp, etc.) — algo normal en
  // iOS/Android cuando la pestaña se queda mucho tiempo en segundo plano —
  // el admin/organizador vuelva exactamente donde estaba (p.ej. Equipos) en
  // vez de caer siempre en "Actividad".
  const [tab, setTabState] = useState(() => searchParams.get('tab') || (draftJornada ? 'partidos' : 'actividad'))
  function setTab(id) {
    setTabState(id)
    setMenuMasAbierto(false)
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('tab', id); return n }, { replace: true })
  }
  const isMobile = useIsMobile()
  const [menuMasAbierto, setMenuMasAbierto] = useState(false)
  const filaTabsRef = useRef(null)
  // En celular las pestañas van en una sola fila que se desliza: la activa siempre queda a la vista.
  useEffect(() => {
    const cont = filaTabsRef.current
    const activa = cont?.querySelector('[data-tab-activa="1"]')
    if (cont && activa) {
      const izq = activa.offsetLeft - 12
      if (izq < cont.scrollLeft || activa.offsetLeft + activa.offsetWidth > cont.scrollLeft + cont.clientWidth) {
        cont.scrollTo({ left: Math.max(0, izq), behavior: 'smooth' })
      }
    }
  }, [tab, isMobile])
  // El menú "Más" se cierra al tocar fuera.
  useEffect(() => {
    if (!menuMasAbierto) return
    const cerrar = e => { if (!e.target.closest?.('[data-menu-mas]')) setMenuMasAbierto(false) }
    document.addEventListener('pointerdown', cerrar)
    return () => document.removeEventListener('pointerdown', cerrar)
  }, [menuMasAbierto])
  const [msg,       setMsg]       = useState(null)
  const [planillaPartido, setPlanillaPartido] = useState(null)
  const [cargaRapidaPartido, setCargaRapidaPartido] = useState(null) // partido con la "Carga rápida" de resultado abierta (fallback cuando el árbitro no llenó planilla)
  const [modalPartidoAdmin, setModalPartidoAdmin] = useState(null)
  const [partidoAEliminar, setPartidoAEliminar] = useState(null)
  const [eliminandoPartido, setEliminandoPartido] = useState(false)
  // Torneo finalizado = ya tiene campeón definido (tournament_logros tipo='campeon').
  // El organizador deja de ver equipos/jugadores de un torneo una vez finalizado.
  const [torneoFinalizado, setTorneoFinalizado] = useState(false)

  const [goleadores,   setGoleadores]   = useState([])
  const [, setVallas] = useState({ opcion1: [], opcion2: [] })
  const [modoValla,     setModoValla]     = useState('opcion1')
  const [arquerosEquipos, setArquerosEquipos] = useState([]) // arqueros registrados por equipo
  const [loadingStats, setLoadingStats] = useState(false)
  const [statsGeneralAbierta, setStatsGeneralAbierta] = useState(false) // tabla general desplegable dentro de Grupos
  const [configGruposAbierta, setConfigGruposAbierta] = useState(false)  // "Configurar grupos" (se muestra abierto solo si aún no hay grupos)
  const [detalleGrupoAbierto, setDetalleGrupoAbierto] = useState({})      // { [grupo_id]: true } partidos y goleadores del grupo desplegados

  const [editandoPartido, setEditandoPartido] = useState(null)
  const [scoreHome,       setScoreHome]       = useState('')
  const [scoreAway,       setScoreAway]       = useState('')
  const [guardando,       setGuardando]       = useState(false)

  const [editandoTorneo,  setEditandoTorneo]  = useState(false)
  const [formTorneo,      setFormTorneo]      = useState({})

  const [editandoPartidoForm, setEditandoPartidoForm] = useState(null)
  const [formEditPartido,     setFormEditPartido]     = useState({})

  // Se recuerda (por torneo) en qué sub-pestaña estaba, para no perderla si el celular recarga la página.
  const [subTab,          setSubTab]          = useEstadoUI(`gm_ui_torneo_${id}_subtab`, draftJornada ? 'jornada' : 'partidos')
  const [showFormPartido, setShowFormPartido] = useState(false)
  const [formPartido,     setFormPartido]     = useState({ home_team_id: '', away_team_id: '', played_at: '', hora: '', location: '', cancha_id: '', matchday: '', fase: 'grupo', arbitro1_id: '', arbitro2_id: '', arbitro3_id: '', ida_vuelta: false })
  const [arbitrosAdmin,   setArbitrosAdmin]   = useState([])
  const [canchaMasiva,    setCanchaMasiva]    = useState('') // cancha elegida para asignar a todos los partidos sin cancha
  const [asignandoMasiva, setAsignandoMasiva] = useState(false)
  const [nuevaCancha,     setNuevaCancha]     = useState('')
  const [nuevaCanchaEscenario, setNuevaCanchaEscenario] = useState('')

  const [configJornada,   setConfigJornada]   = useState(draftJornada?.config || { fecha: '', numero: '', cancha_ids: ajustesGuardados?.cancha_ids ?? null, horarios_por_cancha_dia: ajustesGuardados?.horarios_por_cancha_dia || {}, dias_por_escenario: ajustesGuardados?.dias_por_escenario || {} })
  const [guardandoPref,   setGuardandoPref]   = useState(null) // tournament_team_id que se está guardando
  const [jornadaGenerada, setJornadaGenerada] = useState(draftJornada?.jornada || [])
  const [permitirIntergrupo, setPermitirIntergrupo] = useState(draftJornada?.intergrupo || false)
  const [intergrupoPorEquipo, setIntergrupoPorEquipo] = useState(draftJornada?.intergrupoN || 1) // máx. de partidos contra otro grupo por equipo
  const [editJornadaIdx,  setEditJornadaIdx]  = useState(null) // índice del partido generado en edición (hora/cancha)
  const [drag,            setDrag]            = useState(null)
  const [dragOver,        setDragOver]        = useState(null)
  const [loadingPartido,  setLoadingPartido]  = useState(false)

  const [showAgregarEquipo,  setShowAgregarEquipo]  = useState(false)
  const [busquedaEquipo,     setBusquedaEquipo]     = useState('')
  const [equiposDisponibles, setEquiposDisponibles] = useState([])
  const [loadingEquipos,     setLoadingEquipos]     = useState(false)
  const busquedaEquipoTimeoutRef = useRef(null)
  const [mostrarCrearEquipo, setMostrarCrearEquipo] = useState(false)
  const [parecidosCrear,     setParecidosCrear]     = useState([]) // equipos ya existentes con nombre parecido
  const [equiposDeCedula,    setEquiposDeCedula]    = useState([]) // equipos que ya tienen como dueño a la cédula escrita
  const [pasoCrear,          setPasoCrear]          = useState('cedula') // crear equipo: 'cedula' (paso 1) → 'datos' (paso 2)
  const [cedulaConsultada,   setCedulaConsultada]   = useState(false)   // ya se buscó esa cédula (paso 1)
  const [consultandoCedula,  setConsultandoCedula]  = useState(false)
  const [modoBusquedaNombre, setModoBusquedaNombre] = useState(false) // «No tengo la cédula»: buscar el equipo por nombre
  const [nuevoEquipoForm,    setNuevoEquipoForm]    = useState({ name: '', city: '', representante_nombre: '', representante_cedula: '', representante_telefono: '' })
  const [personaCedulaNuevoEquipo, setPersonaCedulaNuevoEquipo] = useState(null) // jugador/árbitro ya registrado con esa cédula
  // Si el celular mata la pestaña al salir a otra app mientras se llena este
  // formulario, se recupera solo al volver.
  useFormDraft('draft_crear_equipo_torneo', nuevoEquipoForm, setNuevoEquipoForm)
  // Y no solo se recupera el texto: si había un borrador con nombre puesto,
  // reabrimos el panel de "Agregar equipo" automáticamente para que el admin
  // lo vea ahí mismo en vez de tener que adivinar que sus datos siguen guardados.
  useEffect(() => {
    if (nuevoEquipoForm.name?.trim()) { setShowAgregarEquipo(true); setMostrarCrearEquipo(true) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nuevoEquipoForm.name])
  const [creandoEquipo,      setCreandoEquipo]      = useState(false)
  const creandoEquipoRef = useRef(false) // bloqueo inmediato (sin esperar al re-render) para que doble clic no cree el equipo dos veces
  const agregandoEquipoRef = useRef(false)
  const [nuevoEquipoLogo,        setNuevoEquipoLogo]        = useState(null)
  const [nuevoEquipoLogoPreview, setNuevoEquipoLogoPreview] = useState(null)

  // ── GRUPOS ──────────────────────────────────────────
  const [grupos,           setGrupos]           = useState([])
  const [grupoEquipos,     setGrupoEquipos]     = useState([]) // { grupo_id, team_id }
  const [numGrupos,        setNumGrupos]        = useState(2)
  const [clasificanPorGrupo, setClasificanPorGrupo] = useState(2)
  const [generandoGrupos,  setGenerandoGrupos]  = useState(false)
  const [fechaGrupos,      setFechaGrupos]      = useState('')
  const [moviendoEquipoId, setMoviendoEquipoId] = useState(null) // team_id con el menú de "mover a otro grupo" abierto
  const [tipoPartidoForm, setTipoPartidoForm] = useState('') // en 'Crear partido' con grupos: id del grupo, 'inter' (intergrupo) o '' (sin elegir)
  const [dragGrupo, setDragGrupo] = useState(null)       // equipo que se está arrastrando a otro grupo: { teamId, name, logo, desde, x, y }
  const [grupoSobre, setGrupoSobre] = useState(null)     // grupo que está debajo del dedo/mouse mientras se arrastra
  const dragGrupoRef = useRef(null)
  const [horaGrupos,       setHoraGrupos]       = useState('08:00')

  // ── ELIMINATORIAS ───────────────────────────────────
  const [idaVuelta,        setIdaVuelta]        = useState(false)
  const [fechaElim,        setFechaElim]        = useState('')
  const [horaElim,         setHoraElim]         = useState('08:00')
  const [generandoElim,    setGenerandoElim]    = useState(false)
  const [bracket,          setBracket]          = useState([]) // partidos de eliminatorias
  const [showWizardElim,   setShowWizardElim]   = useState(false)
  const [numClasifElim,    setNumClasifElim]    = useState(8)   // 2 | 4 | 8 | 16
  const [estiloLlaves,     setEstiloLlaves]     = useState('consecutivo') // 'consecutivo' | 'cruzado' | 'manual'
  const [ordenManual,      setOrdenManual]      = useState([]) // participantes del sorteo físico (todavía por emparejar + ya emparejados)
  const [llavesManuales,   setLlavesManuales]   = useState([]) // [[equipoA, equipoB], ...] armadas arrastrando
  // Arranca en HOY por defecto (en vez de vacío) para que el avance automático
  // de rondas siempre tenga una fecha de respaldo válida aunque el admin no
  // haya tocado nada — se puede editar libremente antes o después.
  const [fechaRonda,       setFechaRonda]       = useState(() => new Date().toISOString().slice(0, 10))
  const [horaRonda,        setHoraRonda]        = useState('08:00')
  const [generandoRonda,   setGenerandoRonda]   = useState(false)
  // Traba síncrona (además del estado de arriba) para que el avance
  // automático de rondas nunca dispare dos generaciones al mismo tiempo por
  // una re-ejecución rápida del efecto antes de que el estado se actualice.
  const generandoRondaRef = useRef(false)
  // Antes de las eliminaciones directas se pregunta cuántos equipos clasificaron
  // (así la tabla pública marca en rojo a los que no). { luego: 'crearPartido' | null }
  const [preguntaClasif,  setPreguntaClasif]  = useState(null)
  const [guardandoClasif, setGuardandoClasif] = useState(false)
  const [modoImpar,        setModoImpar]        = useState('mejor_perdedor') // 'mejor_perdedor' | 'bye'
  const [equipoByeId,      setEquipoByeId]      = useState(null) // a quién se le da el pase directo cuando modoImpar==='bye' (null = el último de la reclasificación)
  const [crearTercerPuesto, setCrearTercerPuesto] = useState(false)
  // Excepción por fase al formato de ida/vuelta: por defecto TODAS las
  // rondas siguientes copian el formato de la ronda anterior (si la ronda
  // anterior tuvo vuelta, la siguiente también, y así) — pero el organizador
  // puede pedir (por chat) que UNA fase puntual (ej. solo semifinal) sea
  // ida y vuelta mientras el resto no, o al revés. Forma:
  // { [fase]: { activo: bool, margen: number|null } } — fase ausente =
  // se sigue usando el comportamiento de siempre (copiar la ronda anterior,
  // o el interruptor general idaVuelta para la primera ronda). "margen" es
  // la diferencia de gol en el primer partido de esa llave a partir de la
  // cual ya no se juega la vuelta (null = siempre se juega la vuelta si esa
  // fase la tiene activada).
  const [idaVueltaPorFase, setIdaVueltaPorFase] = useState({})
  // Traba para que el salto automático de vuelta (por diferencia de gol) no
  // se dispare dos veces seguidas por una re-ejecución rápida del efecto.
  const saltandoVueltaRef = useRef(false)
  // Fecha/hora planeada por ronda para la vista previa en vivo (ej. "la final
  // es el 5 de abril") — se guarda en la BD para que el jugador vea lo mismo.
  const [previewCalendario, setPreviewCalendario] = useState({})
  // Se pone en true recién cuando ya se cargó la config guardada en la BD —
  // hasta entonces no hay que guardar nada, para no pisar lo guardado con los
  // valores por defecto de arranque.
  const [previewConfigCargado, setPreviewConfigCargado] = useState(false)

  // Chat con IA para armar las eliminatorias: reemplaza el formulario manual
  // de antes — el organizador describe en texto libre cómo las quiere jugar
  // y la IA aplica eso a las MISMAS variables de arriba (numClasifElim,
  // estiloLlaves, etc.), así que la vista previa y la creación real de
  // partidos siguen funcionando exactamente igual que siempre.
  const [elimChatMsgs,    setElimChatMsgs]    = useState([]) // [{role:'user'|'assistant', content}]
  const [elimChatInput,   setElimChatInput]   = useState('')
  const [elimChatLoading, setElimChatLoading] = useState(false)
  const [elimChatListo,   setElimChatListo]   = useState(false) // true cuando ya hay una propuesta (de la IA o manual) lista para revisar y confirmar
  const elimChatEndRef = useRef(null)
  useEffect(() => {
    elimChatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [elimChatMsgs, elimChatLoading])

  // Cupos sugeridos para la vista previa en vivo del árbol: si hay grupos,
  // "clasifican X por grupo" × cantidad de grupos; si aún no se creó el
  // bracket real, se recalcula solo cuando cambia la config de grupos.
  useEffect(() => {
    if (bracket.length > 0) return
    if (grupos.length > 0) {
      // Si el total natural (clasifican X por grupo × cantidad de grupos)
      // queda impar, ya no se infla a mano: se deja tal cual y el admin
      // elige en el wizard si entra un mejor perdedor más o si alguien
      // pasa directo (modoImpar).
      // Usa el valor REAL guardado (equipos_clasifican) en vez del input
      // editable en pantalla, para que no se desincronice con lo que ve
      // el jugador si ese campo se toca sin querer después de crear los grupos.
      const porGrupo = torneo?.equipos_clasifican || clasificanPorGrupo
      const sugerido = porGrupo * grupos.length
      if (sugerido >= 2) setNumClasifElim(sugerido)
    }
  }, [grupos.length, clasificanPorGrupo, bracket.length, torneo?.equipos_clasifican])

  // Vista previa en vivo: arrastrar un equipo encima de otro intercambia
  // sus puestos en el orden de siembra (el 5° se va al puesto del 2° y el
  // 2° pasa al puesto del 5°), y las llaves se arman de nuevo con ese
  // orden. Si cambia quién clasifica (nuevo resultado, cambian cupos), el
  // orden a mano se descarta y vuelve al automático. Se guarda en
  // localStorage para que sobreviva a un refresh de página.
  const previewOrdenKey = `preview_orden_${id}`
  const [previewOrden,     setPreviewOrden]      = useState(() => { // eslint-disable-line react-hooks/rules-of-hooks
    try { return JSON.parse(localStorage.getItem(previewOrdenKey)) || null } catch { return null }
  })
  const [dragPreview,      setDragPreview]      = useState(null) // { team, x, y }
  const [sobrePreviewId,   setSobrePreviewId]   = useState(null)
  // Se pone en true recién cuando terminó de cargar TODO lo que afecta la
  // clasificación (equipos, partidos, grupos) — hasta entonces no se debe
  // tocar previewOrden, porque con datos a medias parece que "cambiaron
  // los clasificados" y se borraría el orden guardado sin haber cambiado nada.
  const [datosPreviewListos, setDatosPreviewListos] = useState(false)
  // Si el número de clasificados queda impar, getParticipantesConImpar ya
  // resuelve qué pasa con el que sobra (mejor perdedor extra o bye) según
  // modoImpar/equipoByeId — así la vista previa nunca "pierde" en silencio
  // al equipo que no entra en una pareja par.
  const impareableLive = (bracket.length === 0 && (grupos.length > 0 || equipos.length >= 2) && estiloLlaves !== 'manual') ? getParticipantesConImpar() : null
  const participantesPreviewLive = impareableLive ? impareableLive.participantes : []
  const byeInicialPreviewLive = impareableLive ? impareableLive.byeTeam : null

  useEffect(() => {
    if (previewOrden) localStorage.setItem(previewOrdenKey, JSON.stringify(previewOrden))
    else localStorage.removeItem(previewOrdenKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewOrden])

  // Guarda en la BD (no solo en este navegador) cómo quedó armada la vista
  // previa en vivo: cupos, estilo de llaves, qué pasa con el impar, y el
  // orden movido a mano — así el jugador ve EXACTAMENTE lo mismo que vos.
  // Debounce corto para no escribir en cada tecla/arrastre.
  const previewConfigTimer = useRef(null)
  useEffect(() => {
    if (!previewConfigCargado) return
    if (bracket.length > 0) return // ya hay árbol real, la config de preview no aplica
    clearTimeout(previewConfigTimer.current)
    previewConfigTimer.current = setTimeout(() => {
      supabase.from('tournaments').update({
        preview_config: { numClasifElim, estiloLlaves, modoImpar, equipoByeId, previewOrden, crearTercerPuesto, idaVueltaPorFase },
      }).eq('id', id).then(() => {})
    }, 700)
    return () => clearTimeout(previewConfigTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewConfigCargado, bracket.length, numClasifElim, estiloLlaves, modoImpar, equipoByeId, previewOrden, crearTercerPuesto, idaVueltaPorFase])

  // Calendario planeado por ronda (fecha/hora) — también en la BD.
  const previewCalendarioTimer = useRef(null)
  useEffect(() => {
    if (!previewConfigCargado) return
    clearTimeout(previewCalendarioTimer.current)
    previewCalendarioTimer.current = setTimeout(() => {
      supabase.from('tournaments').update({ preview_calendario: previewCalendario }).eq('id', id).then(() => {})
    }, 700)
    return () => clearTimeout(previewCalendarioTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewConfigCargado, previewCalendario])

  useEffect(() => {
    // No reconciliar hasta que los datos reales (grupos incluidos) hayan
    // terminado de cargar — si no, con datos a medias se borraría el orden
    // guardado creyendo que cambiaron los clasificados.
    if (!datosPreviewListos) return
    if (participantesPreviewLive.length === 0) return
    setPreviewOrden(prev => {
      if (!prev) return prev
      const idsLive = participantesPreviewLive.map(p => String(p.id))
      const idsPrev = prev.map(String)
      const mismos = idsLive.length === idsPrev.length && idsLive.every(id => idsPrev.includes(id))
      if (mismos) return prev
      // Antes, si cambiaba UN solo cupo (típicamente el "mejor perdedor" al
      // entrar otro resultado en otro grupo) se borraba TODO el orden armado
      // a mano, aunque el resto de los equipos no se hubiera movido. Ahora
      // solo se reemplaza, en su mismo puesto, al equipo que salió por el
      // que entró — el resto del orden que armaste queda intacto.
      if (idsLive.length !== idsPrev.length) return null // cambió la cantidad total: ya no aplica
      const salieron = idsPrev.filter(idp => !idsLive.includes(idp))
      const entraron = idsLive.filter(idl => !idsPrev.includes(idl))
      if (salieron.length === 0 || salieron.length !== entraron.length) return null // caso raro, mejor reiniciar limpio
      const nuevo = [...idsPrev]
      salieron.forEach((idSale, i) => {
        const idx = nuevo.indexOf(idSale)
        if (idx !== -1) nuevo[idx] = entraron[i]
      })
      return nuevo
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datosPreviewListos, participantesPreviewLive.map(p => p.id).join(',')])

  useEffect(() => {
    if (!dragPreview) return
    function pos(e) {
      if (e.touches && e.touches[0]) return { x: e.touches[0].clientX, y: e.touches[0].clientY }
      if (e.changedTouches && e.changedTouches[0]) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY }
      return { x: e.clientX, y: e.clientY }
    }
    function chipEnPunto(x, y) {
      const el = document.elementFromPoint(x, y)
      const chip = el && el.closest ? el.closest('[data-prevteam-id]') : null
      return chip ? chip.getAttribute('data-prevteam-id') : null
    }
    function onMove(e) {
      if (e.cancelable) e.preventDefault()
      const { x, y } = pos(e)
      setDragPreview(d => d ? { ...d, x, y } : d)
      const chipId = chipEnPunto(x, y)
      setSobrePreviewId(chipId && chipId !== String(dragPreview.team.id) ? chipId : null)
    }
    function onUp(e) {
      const { x, y } = pos(e)
      const chipId = chipEnPunto(x, y)
      if (chipId && chipId !== String(dragPreview.team.id)) {
        setPreviewOrden(prev => {
          const base = (prev && prev.length === participantesPreviewLive.length ? prev : participantesPreviewLive.map(p => p.id)).map(String)
          const idxA = base.indexOf(String(dragPreview.team.id))
          const idxB = base.indexOf(chipId)
          if (idxA === -1 || idxB === -1) return prev
          const nuevo = [...base]
          ;[nuevo[idxA], nuevo[idxB]] = [nuevo[idxB], nuevo[idxA]]
          return nuevo
        })
      }
      setDragPreview(null); setSobrePreviewId(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onUp)
    }
  }, [dragPreview, participantesPreviewLive])

  function startDragPreview(e, team) {
    e.preventDefault()
    const p = e.touches ? e.touches[0] : e
    setDragPreview({ team, x: p.clientX, y: p.clientY })
  }

  const [partidoPenales,   setPartidoPenales]   = useState(null) // partido empatado al que se le registran penales
  const [penalesForm,      setPenalesForm]      = useState({ local: '', visitante: '' })
  const [guardandoPenales, setGuardandoPenales] = useState(false)
  const [reemplazoLlave,   setReemplazoLlave]   = useState(null) // llave donde se reemplaza un equipo
  const [equipoSale,       setEquipoSale]       = useState('')
  const [equipoEntra,      setEquipoEntra]      = useState('')
  const [guardandoReemplazo, setGuardandoReemplazo] = useState(false)
  const [guardandoLogros,  setGuardandoLogros]  = useState(false)

  // ── FINANZAS ────────────────────────────────────────
  const [movimientos,      setMovimientos]      = useState([])
  const [statsTarjetas,    setStatsTarjetas]    = useState([])
  const [statsPago, setStatsPago] = useState([]) // filas de player_match_stats con marcas de pago: de aquí sale quién debe tarjetas (igual que el link de deudores)
  const [pendientesTarjetas, setPendientesTarjetas] = useState({}) // { player_id: { am, az, rj } } tarjetas sin pagar
  const [pendientesPartidos, setPendientesPartidos] = useState({}) // { player_id: [{ am, az, rj }] } una fila por partido con tarjeta sin pagar (para calcular el monto exacto)
  const [showConfigFin,    setShowConfigFin]    = useState(false)
  const [formFin,          setFormFin]          = useState({})
  const [formCanchaPrecios, setFormCanchaPrecios] = useState({}) // { [cancha_id]: { precio_partido, precio_w } } — vacío = usa el valor por defecto del torneo
  const [guardandoFin,     setGuardandoFin]     = useState(false)
  const [pagoModal,        setPagoModal]        = useState(null) // equipo al que se registra pago
  const [pagoForm,         setPagoForm]         = useState({ tipo: 'pago_tarjetas', monto: '', concepto: '' })
  const [tarjetasAPagar,   setTarjetasAPagar]   = useState([]) // [{player_id, color, nombre}] a marcar pagadas junto con este pago
  const [guardandoPago,    setGuardandoPago]    = useState(false)
  const [equipoFinAbierto, setEquipoFinAbierto] = useState(null)
  const [verAvanzadoMarca, setVerAvanzadoMarca] = useState(false) // dominio propio y favicon: rara vez se tocan
  // La pestaña Grupos solo tiene sentido si el torneo es por grupos: un todos contra todos
  // (un solo grupo) o una eliminación directa no la necesitan.
  const mostrarGrupos = !(['Todos contra todos', 'Eliminación directa'].includes(torneo?.formato) && grupos.length <= 1)
  const tieneGrupos = mostrarGrupos && grupos.length > 0 // con grupos, la pestaña Estadísticas se une a Grupos (la general queda desplegable)
  const [canchasAbiertas, setCanchasAbiertas] = useState(false) // lista de canchas plegada cuando ya hay canchas
  const [elegirCrear, setElegirCrear] = useState(false) // menú "Programar partidos" (un partido / una jornada)
  const enFlujoCal = subTab === 'jornada' || (subTab === 'partidos' && showFormPartido) // creando algo: se muestra "‹ Calendario" para volver
  const [equiposAbiertos, setEquiposAbiertos] = useState({}) // { team_id: true } equipo desplegado en la lista de pendientes de Finanzas
  const [histEquipos, setHistEquipos] = useState({}) // { team_id: true } historial de pagos abierto por equipo
  // Multas pendientes por equipo (W + deudas anotadas − pagos de multa), para avisar al programar partidos.
  // Misma cuenta que "W / Multas" de Finanzas.
  const multasPorEquipo = useMemo(() => {
    const fc = torneo?.finanzas_config || {}
    const m = {}
    partidos.filter(p => p.status === 'finished' && p.tipo_resultado === 'w').forEach(p => {
      const presentaId = (p.home_score || 0) > (p.away_score || 0) ? p.home_team_id : p.away_team_id
      const ausenteId = presentaId === p.home_team_id ? p.away_team_id : p.home_team_id
      if (ausenteId) m[ausenteId] = (m[ausenteId] || 0) + (fc.multa_no_presenta || 0)
    })
    movimientos.forEach(mv => {
      if (!mv.team_id) return
      if (mv.tipo === 'cargo_manual' && !mv.pagado) m[mv.team_id] = (m[mv.team_id] || 0) + (mv.monto || 0)
      if (mv.tipo === 'pago_cargos') m[mv.team_id] = (m[mv.team_id] || 0) - (mv.monto || 0)
    })
    Object.keys(m).forEach(k => { if (!(m[k] > 0)) delete m[k] })
    return m
  }, [partidos, torneo, movimientos])
  const [verSoloMultas, setVerSoloMultas] = useState(false) // Finanzas: botón para ver SOLO los equipos que deben multas
  const [verDetalleFin, setVerDetalleFin] = useState(false) // detalle completo de cuentas: escondido hasta que se pida
  const [pagandoInscJug,   setPagandoInscJug]   = useState(false)
  const [inscJugPagadosAbierto, setInscJugPagadosAbierto] = useState({}) // { [team_id]: bool } lista "Ya pagaron" desplegada
  const [editandoMov,      setEditandoMov]      = useState(null) // { id, monto, concepto } — corregir un movimiento ya registrado (por si hubo un error)
  const [guardandoEdicionMov, setGuardandoEdicionMov] = useState(false)
  const [modalLinkFinanzas, setModalLinkFinanzas] = useState(false) // panel "Link de finanzas para los equipos"
  const [modalLinkDeudores, setModalLinkDeudores] = useState(null) // { link, password } al abrir el cuadro de "Link deudores de tarjetas"
  const [passwordDeudoresForm, setPasswordDeudoresForm] = useState('')
  const [guardandoPasswordDeudores, setGuardandoPasswordDeudores] = useState(false)

  // ── PERSONALIZACIÓN (marca + patrocinadores del torneo) ──
  const [formMarca,          setFormMarca]          = useState({ custom_domain: '', color_primario: '#1a73e8', color_secundario: '#202124', favicon_url: '', logo_url: '' })
  const [guardandoMarca,     setGuardandoMarca]     = useState(false)
  const [uploadingFavicon,   setUploadingFavicon]   = useState(false)
  const [uploadingLogoMarca, setUploadingLogoMarca] = useState(false)
  const [previewFondoLogo, setPreviewFondoLogo] = useState(null) // { archivo, urlAntes, urlDespues } — vista previa del recorte de fondo del logo
  const tieneOriginalLogoTorneo = useTieneOriginal('tournaments', formMarca.logo_url || torneo?.logo_url) // ¿hay copia del logo de antes de quitarle el fondo?
  const [torneoSponsors,     setTorneoSponsors]     = useState([])
  const [loadingSponsors,    setLoadingSponsors]    = useState(false)
  const [uploadingSponsorId, setUploadingSponsorId] = useState(null)
  const [savingSponsorId,    setSavingSponsorId]    = useState(null)

  // Nombre del equipo SOLO en este torneo (tournament_teams.nombre_torneo): se carga una vez y se aplica a partidos, grupos, finanzas...
  const aliasRef = useRef(null)
  const getAlias = () => { if (!aliasRef.current) aliasRef.current = cargarAliasTorneo(id); return aliasRef.current }
  const [renombrarEquipo,  setRenombrarEquipo]  = useState(null)  // equipo al que se le cambia el nombre en este torneo
  const [nombreTorneoForm, setNombreTorneoForm] = useState('')
  const [guardandoNombreT, setGuardandoNombreT] = useState(false)
  const [menuEquipoId,     setMenuEquipoId]     = useState(null)
  // Dónde dibujar el menú de ··· del equipo (se calcula al abrirlo para que siempre quede completo en pantalla)
  const [menuEquipoPos,    setMenuEquipoPos]    = useState(null)
  useEffect(() => {
    if (!menuEquipoId) return undefined
    const cerrar = () => setMenuEquipoId(null)
    window.addEventListener('scroll', cerrar, true)
    window.addEventListener('resize', cerrar)
    return () => { window.removeEventListener('scroll', cerrar, true); window.removeEventListener('resize', cerrar) }
  }, [menuEquipoId])
  const [posterEquipo,     setPosterEquipo]      = useState(null)
  const [linkRegistroEquipo, setLinkRegistroEquipo] = useState(null) // equipo al que se le va a compartir el link — abre el modal de duración
  // El token del link de registro ya no viaja en la lista de equipos (es privado): se le pide a la
  // base cuando el organizador abre el modal de "Enviar link de registro".
  useEffect(() => {
    if (!linkRegistroEquipo || linkRegistroEquipo.registro_token) return
    let cancelado = false
    ;(async () => {
      const { data } = await supabase.rpc('registro_tokens_torneo', { p_tournament_id: id })
      const token = (data || []).find(x => x.team_id === linkRegistroEquipo.id)?.registro_token
      if (!cancelado && token) setLinkRegistroEquipo(prev => (prev && prev.id === linkRegistroEquipo.id ? { ...prev, registro_token: token } : prev))
    })()
    return () => { cancelado = true }
  }, [linkRegistroEquipo, id])
  const [flyerTabla,        setFlyerTabla]        = useState(null)   // { filas, subtitulo } — flyer de la tabla de posiciones (general o de un grupo)
  const [planillaEquipo,     setPlanillaEquipo]     = useState(null)   // datos de la planilla PDF de un equipo (foto, cédula, nacimiento)
  const [duracionLinkDias,   setDuracionLinkDias]   = useState(1)    // cuántos días dura el link de registro antes de vencer
  const [uniformeEquipo,   setUniformeEquipo]   = useState(null)
  const [showFlyerTorneo,  setShowFlyerTorneo]  = useState(false)
  const [showFlyerProgramacion, setShowFlyerProgramacion] = useState(false)
  const [jugadoresEquipoId,setJugadoresEquipoId]= useState(null)
  const [moviendoJugadorId, setMoviendoJugadorId] = useState(null) // id de la inscripción (tournament_player_registrations) con el selector de "mover a otro equipo" abierto
  const [verDesact,        setVerDesact]        = useState(false)
  const [abiertosJornada,  setAbiertosJornada]  = useEstadoUI(`gm_ui_torneo_${id}_jornadas`, {})
  useRestaurarScroll(`gm_ui_torneo_${id}_scroll`, !loading)

  useEffect(() => { if (id && id !== 'undefined') fetchTodo() }, [id])
  // La planilla abierta queda marcada en la URL (?planilla=<id>). Así, sin
  // importar qué pase — el celular recarga la pestaña al volver de otra app,
  // el usuario refresca a mano, se cae el internet — al volver a cargar esta
  // página se reabre exactamente la misma planilla. La ÚNICA forma de salir
  // de la planilla es el botón "Salir" (que llama a cerrarPlanilla()).
  useEffect(() => {
    const matchId = searchParams.get('planilla')
    if (matchId) {
      supabase.from('matches')
        .select('*, home:home_team_id(id,name,logo_url), away:away_team_id(id,name,logo_url)')
        .eq('id', matchId).single()
        .then(async ({ data }) => { if (data) setPlanillaPartido(aplicarAlias([data], await getAlias())[0]) })
    } else {
      // Respaldo por si la URL no la trae (ej. entrada vieja ya guardada)
      recuperarPlanillaAbierta().then(p => { if (p) abrirPlanilla(p) })
    }
  }, [])

  function abrirPlanilla(p) {
    setPlanillaPartido(p)
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('planilla', p.id); return n }, { replace: true })
  }
  function cerrarPlanilla() {
    setPlanillaPartido(null)
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete('planilla'); return n }, { replace: true })
  }
  useEffect(() => { if (tab === 'estadisticas' || tab === 'grupos') fetchGoleadores() }, [tab])
  useEffect(() => { if (tab === 'estadisticas' && tieneGrupos) setTab('grupos') }, [tab, tieneGrupos])
  useEffect(() => { if (tab === 'eliminatorias') fetchBracket() }, [tab])
  useEffect(() => { if (tab === 'finanzas') fetchFinanzas() }, [tab])
  // Finanzas se refresca SOLO mientras la pestaña está abierta: cada 30 s y apenas vuelves a la app
  // (así un pago o una tarjeta marcada desde otro celular o desde el link aparece sin recargar).
  useEffect(() => {
    if (tab !== 'finanzas') return
    const refrescar = () => { if (document.visibilityState === 'visible') fetchFinanzas() }
    const intervalo = setInterval(refrescar, 30000)
    document.addEventListener('visibilitychange', refrescar)
    window.addEventListener('focus', refrescar)
    return () => { clearInterval(intervalo); document.removeEventListener('visibilitychange', refrescar); window.removeEventListener('focus', refrescar) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])
  // En Calendario (donde se programa) solo hacen falta los movimientos de dinero para saber quién debe multas
  useEffect(() => {
    if (tab !== 'calendario') return
    supabase.from('torneo_finanzas').select('*, teams(name), players(name)').eq('tournament_id', id).order('created_at', { ascending: false })
      .then(async ({ data }) => { if (data) setMovimientos(aplicarAlias(data, await getAlias())) })
  }, [tab, id])
  useEffect(() => {
    if (tab !== 'personalizacion' || !torneo) return
    setFormMarca({
      custom_domain:    torneo.custom_domain || '',
      color_primario:   torneo.color_primario || '#1a73e8',
      color_secundario: torneo.color_secundario || '#202124',
      favicon_url:      torneo.favicon_url || '',
      logo_url:         torneo.logo_url || '',
    })
    fetchTorneoSponsors()
  }, [tab, torneo?.id])

  // Guardar el borrador de la jornada aleatoria en cada cambio. Así, sin
  // importar qué pase (recarga, cambio de pestaña, se cae el internet), al
  // volver se retoma exactamente igual. Solo Guardar o Salir lo eliminan.
  useEffect(() => {
    const hayBorrador = jornadaGenerada.length > 0 || configJornada.fecha || configJornada.numero
    if (hayBorrador) {
      localStorage.setItem(draftJornadaKey, JSON.stringify({ config: configJornada, jornada: jornadaGenerada, intergrupo: permitirIntergrupo, intergrupoN: intergrupoPorEquipo }))
    }
  }, [jornadaGenerada, configJornada, permitirIntergrupo, intergrupoPorEquipo])

  useEffect(() => {
    if (!configJornada.cancha_ids && Object.keys(configJornada.dias_por_escenario || {}).length === 0 && Object.keys(configJornada.horarios_por_cancha_dia || {}).length === 0) return
    try {
      localStorage.setItem(ajustesJornadaKey, JSON.stringify({ cancha_ids: configJornada.cancha_ids, horarios_por_cancha_dia: configJornada.horarios_por_cancha_dia, dias_por_escenario: configJornada.dias_por_escenario }))
    } catch { /* sin almacenamiento: simplemente no se recuerda */ }
  }, [configJornada.cancha_ids, configJornada.horarios_por_cancha_dia, configJornada.dias_por_escenario, ajustesJornadaKey])

  function olvidarAjustesJornada() {
    try { localStorage.removeItem(ajustesJornadaKey) } catch { /* nada */ }
    setConfigJornada(f => ({ ...f, cancha_ids: null, horarios_por_cancha_dia: {}, dias_por_escenario: {} }))
  }

  function salirJornada() {
    localStorage.removeItem(draftJornadaKey)
    setJornadaGenerada([])
    // Se conservan canchas, días y horarios: la próxima jornada no los pide otra vez
    setConfigJornada(f => ({ fecha: '', numero: '', cancha_ids: f.cancha_ids ?? null, horarios_por_cancha_dia: f.horarios_por_cancha_dia || {}, dias_por_escenario: f.dias_por_escenario || {} }))
    setEditJornadaIdx(null)
  }

  function showMsg(text, type = 'ok') {
    setMsg({ text, type })
    setTimeout(() => setMsg(null), type === 'error' ? 8000 : 3000)
  }

  // ENTRADA RÁPIDA: lo último que se vio de este torneo (datos, equipos y partidos) queda guardado en este
  // celular y se pinta al instante; lo fresco llega detrás en 1–2 s y lo reemplaza. Sin claves de links.
  const claveCacheAdmin = `admin_torneo_${id}`
  function actualizarCacheAdmin(parcial) {
    const actual = leerCacheRapido(claveCacheAdmin, 7 * 24 * 3600 * 1000) || {}
    guardarCacheRapido(claveCacheAdmin, { ...actual, ...parcial })
  }
  const sinSecretosTorneo = t => { if (!t) return t; const { link_deudores_token, link_deudores_password, ...resto } = t; return resto }

  async function fetchTodo() {
    const copia = leerCacheRapido(claveCacheAdmin, 12 * 3600 * 1000)
    if (copia?.torneo && copia.torneo.id === id) {
      aplicarTorneo(copia.torneo, true)
      if (Array.isArray(copia.equipos)) setEquipos(copia.equipos)
      if (Array.isArray(copia.partidos)) setPartidos(copia.partidos)
      setLoading(false)
    } else setLoading(true)
    // Pintar la página apenas llega el torneo; equipos y partidos llegan
    // en paralelo y van llenando las secciones (clave en celular).
    // fetchBracket() va acá también (antes solo se cargaba al entrar a la
    // pestaña "Eliminatorias") — si no, el avance automático de rondas nunca
    // se enteraba de que había una ronda completa cuando el admin entraba
    // directo a otra pestaña (Actividad, Partidos, etc.) y cerraba un partido
    // desde ahí, sin haber visitado Eliminatorias en esa sesión.
    const pResto = Promise.all([fetchEquipos(), fetchPartidos(), fetchFinalizado(), fetchBracket()])
    await fetchTorneo()
    setLoading(false)
    await pResto

    Promise.all([fetchJugadores(), fetchCanchas(), fetchFechas(), fetchGrupos(), fetchSanciones()])
      .catch(() => {})
      .finally(() => setDatosPreviewListos(true))

    ;(async () => {
      try {
        const { data: arbs } = await supabase.from('players').select('id,name').or('rol.eq.arbitro,es_arbitro.eq.true').order('name')
        setArbitrosAdmin(arbs || [])
      } catch (e) { console.error('carga secundaria:', e) }
    })()
  }

  // El botón derecho / mantener presionado sobre el <img> del escudo no
  // siempre deja "Guardar imagen" (depende del navegador/celular). En
  // celular, un <a download> normal casi nunca guarda en la galería de
  // fotos (sobre todo en iPhone: abre la imagen o la manda a Archivos) —
  // por eso primero se intenta con el share nativo (navigator.share), que
  // sí ofrece la opción "Guardar en Fotos"/"Guardar imagen" y ahí queda en
  // la galería de verdad. En computador (donde no existe galería) se cae
  // al download normal de toda la vida.
  async function descargarEscudo(equipo) {
    if (!equipo.logo_url) { showMsg('Este equipo todavía no tiene escudo'); return }
    try {
      const resp = await fetch(equipo.logo_url)
      const blob = await resp.blob()
      const ext = (equipo.logo_url.split('.').pop() || 'png').split('?')[0].slice(0, 4)
      const nombreArchivo = `escudo-${equipo.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.${ext}`
      const file = new File([blob], nombreArchivo, { type: blob.type || 'image/png' })

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: nombreArchivo })
        return
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nombreArchivo
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      if (err?.name === 'AbortError') return // el usuario cerró el cuadro de compartir sin elegir nada
      showMsg(errorAmigable(err, 'No se pudo descargar el escudo'))
    }
  }

  // Desactiva al equipo en este torneo: sus jugadores quedan inactivos y el equipo sale del torneo
  async function handleDesactivarEquipo(equipo) {
    if (!(await confirmar(`¿Desactivar a "${equipo.name}" de este torneo? Sus jugadores quedarán inactivos y el equipo saldrá del torneo. Sus partidos y estadísticas se conservan.`))) return
    await supabase.from('tournament_player_registrations').update({ activo: false }).eq('tournament_id', id).eq('team_id', equipo.id)
    const { data: quitados, error: errQuitar } = await supabase.from('tournament_teams').delete().eq('tournament_id', id).eq('team_id', equipo.id).select('id')
    if (errQuitar || !quitados || quitados.length === 0) { showMsg(errorAmigable(errQuitar, 'No se pudo quitar el equipo del torneo. Si el torneo es tuyo y sigue pasando, avísale al admin.'), 'error'); fetchEquipos(); return }
    showMsg(`${equipo.name} quitado del torneo`)
    fetchEquipos(); fetchJugadores()
  }

  async function abrirPlanillaEquipo(equipo) {
    try {
      showMsg(`Preparando la planilla de ${equipo.name}…`)
      setPlanillaEquipo(await cargarPlanillaEquipoOrganizador(equipo.id, id))
    } catch (err) {
      showMsg(errorAmigable(err, 'No se pudo cargar la planilla del equipo'), 'error')
    }
  }

  async function handleCopiarLinkRegistroTorneo(modo = 'copiar') {
    const e = linkRegistroEquipo
    if (!e) return
    if (!e.registro_token) { showMsg('Un momento: se está preparando el link. Intenta de nuevo en un segundo.', 'error'); return }
    const link = `${window.location.origin}/registro/equipo/${e.registro_token}/${id}`
    const dTexto = duracionLinkDias === 1 ? '1 día' : `${duracionLinkDias} días`
    const mensaje = `📋 Registro de jugadores — ${e.name}\n\nEste link es para inscribir a los jugadores del equipo ${e.name} en el torneo ${torneo?.name || ''}.\n\n⏰ Válido por ${dTexto} desde ahora.\n\nPuedes inscribir tú mismo a todos los jugadores desde acá, o enviarle este mismo link a cada jugador para que se inscriba él mismo.\n\n👉 ${link}`
    // WhatsApp se abre YA (antes de cualquier espera) para que el navegador no bloquee la ventana
    if (modo === 'whatsapp') window.open(`https://wa.me/?text=${encodeURIComponent(mensaje)}`, '_blank', 'noopener')
    else navigator.clipboard.writeText(mensaje)
    // Reinicia el reloj del link cada vez que se comparte de nuevo, con la
    // duración que se haya elegido (1, 2 o 3 días). Antes se mandaba "y se
    // olvidaba" sin mirar si falló — si la BD no tenía todavía la columna
    // registro_token_horas (falta correr
    // migracion_duracion_link_registro.sql), el update completo fallaba
    // calladito y el reloj nunca se reiniciaba: el link quedaba con la
    // fecha vieja y salía "vencido" apenas lo abrían.
    const ahora = new Date().toISOString()
    let { error } = await supabase.from('teams').update({ registro_token_generado_en: ahora, registro_token_horas: duracionLinkDias * 24 }).eq('id', e.id)
    if (error && (error.message || '').includes('registro_token_horas')) {
      ;({ error } = await supabase.from('teams').update({ registro_token_generado_en: ahora }).eq('id', e.id))
      if (!error) {
        showMsg('Link copiado — pero falta una actualización de la base de datos para que la duración de 1/2/3 días funcione (por ahora el link dura 24h). Avisale al admin principal.', 'error')
        setLinkRegistroEquipo(null)
        return
      }
    }
    if (error) {
      showMsg('⚠️ El link se copió pero no se pudo reiniciar su fecha de vencimiento — puede salir vencido al abrirlo. Avisale al admin.', 'error')
      return
    }
    showMsg(modo === 'whatsapp' ? 'Listo: elige a quién enviarlo en WhatsApp ✓' : 'Link copiado con la descripción ✓')
    setLinkRegistroEquipo(null)
  }

  async function fetchTorneo() {
    const { data } = await supabase.from('tournaments').select('*').eq('id', id).single()
    aplicarTorneo(data)
    if (data) actualizarCacheAdmin({ torneo: sinSecretosTorneo(data) })
    // Recién creada la edición nueva (?editar=1): se abre "Editar torneo" por si quiere cambiar algo
    if (data && new URLSearchParams(window.location.search).get('editar') === '1') {
      abrirEditarTorneo(data)
      setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete('editar'); return n }, { replace: true })
    }
  }
  // desdeCache: la copia guardada solo PINTA; la vista previa de eliminatorias no se da por cargada hasta que llegue
  // lo fresco (si no, el guardado automático podría volver a escribir en la base una configuración vieja).
  function aplicarTorneo(data, desdeCache = false) {
    setTorneo(data)
    if (data?.num_grupos)           setNumGrupos(data.num_grupos)
    if (data?.equipos_clasifican)   setClasificanPorGrupo(data.equipos_clasifican)
    // Config de la vista previa en vivo guardada en la BD (para que el
    // jugador vea exactamente lo mismo) — se carga UNA vez al entrar.
    if (data?.preview_config) {
      const pc = data.preview_config
      if (pc.numClasifElim)          setNumClasifElim(pc.numClasifElim)
      if (pc.estiloLlaves)           setEstiloLlaves(pc.estiloLlaves)
      if (pc.modoImpar)              setModoImpar(pc.modoImpar)
      if (pc.equipoByeId !== undefined) setEquipoByeId(pc.equipoByeId)
      if (pc.previewOrden)           setPreviewOrden(pc.previewOrden)
      if (pc.crearTercerPuesto)      setCrearTercerPuesto(true)
      if (pc.idaVueltaPorFase)       setIdaVueltaPorFase(pc.idaVueltaPorFase)
    }
    if (data?.preview_calendario) setPreviewCalendario(data.preview_calendario)
    if (!desdeCache) setPreviewConfigCargado(true)
  }

  // Otras ediciones de este mismo torneo (creadas con "Crear siguiente
  // edición"): la raíz de la cadena es torneo_padre_id si existe, o si no
  // este mismo torneo es la raíz (la primera edición). Se traen todas las
  // que compartan esa raíz, ordenadas por número de edición, para el link
  // "Ver ediciones" del header.
  const fetchEdiciones = useCallback(async () => {
    if (!torneo?.id) return
    const raizId = torneo.torneo_padre_id || torneo.id
    let { data, error } = await supabase.from('tournaments').select('id, name, edicion, archivado, status')
      .or(`id.eq.${raizId},torneo_padre_id.eq.${raizId}`)
    if (error && (error.message || '').includes('archivado')) {
      // Falta migracion_archivar_torneos.sql: se reintenta sin esa columna
      // para que la lista de ediciones (y el campeón vigente) no desaparezcan
      // solo porque todavía no se corrió esa migración en Supabase.
      data = (await supabase.from('tournaments').select('id, name, edicion, status')
        .or(`id.eq.${raizId},torneo_padre_id.eq.${raizId}`)).data
    }
    setEdiciones((data || []).sort((a, b) => (a.edicion || 1) - (b.edicion || 1)))
  }, [torneo?.id, torneo?.torneo_padre_id])

  useEffect(() => { fetchEdiciones() }, [fetchEdiciones])

  async function fetchEquipos() {
    const { data } = await supabase.from('tournament_teams').select('*, teams(id, name, city, logo_url, modalidad, genero, registro_token)').eq('tournament_id', id)
    const lista = (data || []).map(d => ({ ...d.teams, name: (d.nombre_torneo || '').trim() || d.teams?.name, nombre_base: d.teams?.name, nombre_torneo: (d.nombre_torneo || '').trim(), tournament_team_id: d.id, dias_preferidos: d.dias_preferidos || [], hora_preferida: d.hora_preferida ? d.hora_preferida.slice(0, 5) : '' }))
    setEquipos(lista)
    if (data) actualizarCacheAdmin({ equipos: lista.map(({ registro_token, ...e }) => e) })
  }

  // Preferencia de días/hora de un equipo PARA ESTE TORNEO — se usa al
  // generar la jornada automática, para que el sorteo intente programar los
  // partidos de ese equipo en los días/hora que indicó (si no hay
  // coincidencia entre los dos rivales, se usa cualquier día del rango).
  function toggleDiaPreferido(equipo, diaKey) {
    const actuales = equipo.dias_preferidos || []
    const nuevos = actuales.includes(diaKey) ? actuales.filter(d => d !== diaKey) : [...actuales, diaKey]
    guardarPreferenciaEquipo(equipo, { dias_preferidos: nuevos })
  }

  // Horarios específicos por CANCHA y día (ej: la cancha "Sintética 1" juega
  // el sábado a las 7, 8 y 9, pero "Sintética 2" del mismo escenario ese
  // mismo sábado SOLO tiene las 7 y las 10) — cada cancha tiene sus propios
  // horarios por día, para que dos canchas del mismo escenario (o de
  // escenarios distintos) puedan jugar horas totalmente distintas el mismo
  // día.
  function toggleHorarioCanchaDia(canchaId, diaKey, horaStr) {
    setConfigJornada(f => {
      const porCancha = f.horarios_por_cancha_dia || {}
      const porDia = porCancha[canchaId] || {}
      const actual = porDia[diaKey] || []
      const nuevo = actual.includes(horaStr) ? actual.filter(h => h !== horaStr) : [...actual, horaStr].sort()
      return { ...f, horarios_por_cancha_dia: { ...porCancha, [canchaId]: { ...porDia, [diaKey]: nuevo } } }
    })
  }

  function toggleCanchaJornada(canchaId) {
    setConfigJornada(f => {
      const actuales = f.cancha_ids || canchas.map(c => c.id)
      const nuevos = actuales.includes(canchaId) ? actuales.filter(x => x !== canchaId) : [...actuales, canchaId]
      return { ...f, cancha_ids: nuevos }
    })
  }

  function toggleEscenarioJornada(canchasDelEscenario) {
    setConfigJornada(f => {
      const actuales = f.cancha_ids || canchas.map(c => c.id)
      const idsEsc = canchasDelEscenario.map(c => c.id)
      const todasMarcadas = idsEsc.every(id => actuales.includes(id))
      const nuevos = todasMarcadas ? actuales.filter(id => !idsEsc.includes(id)) : Array.from(new Set([...actuales, ...idsEsc]))
      return { ...f, cancha_ids: nuevos }
    })
  }

  // Qué días de la semana juega cada escenario/cancha (ej: Old Trafford
  // solo sábados, Gol solo domingo y lunes) — esta es la ÚNICA fuente de
  // "qué días se juega": ya no hay un selector global aparte, se marca acá
  // mismo, junto a las canchas de cada escenario.
  function toggleDiaEscenario(escenarioKey, diaKey) {
    setConfigJornada(f => {
      const actual = (f.dias_por_escenario || {})[escenarioKey] || []
      const nuevo = actual.includes(diaKey) ? actual.filter(d => d !== diaKey) : [...actual, diaKey]
      return { ...f, dias_por_escenario: { ...(f.dias_por_escenario || {}), [escenarioKey]: nuevo } }
    })
  }


  // Cambia el nombre del equipo SOLO en este torneo (no toca el nombre de siempre en la base principal).
  // Si se deja igual al nombre de siempre (o vacío), se quita el cambio.
  async function guardarNombreEnTorneo(quitar = false) {
    const e = renombrarEquipo
    if (!e || guardandoNombreT) return
    const nuevo = quitar ? '' : nombreTorneoForm.trim()
    const valor = (!nuevo || nuevo === (e.nombre_base || '').trim()) ? null : nuevo
    if (!quitar && !nuevo) return showMsg('Escribe el nombre que va a tener en este torneo', 'error')
    setGuardandoNombreT(true)
    const { data: filas, error } = await supabase.from('tournament_teams').update({ nombre_torneo: valor }).eq('id', e.tournament_team_id).select('id')
    setGuardandoNombreT(false)
    if (error) return showMsg((error.message || '').includes('nombre_torneo') ? 'Falta correr migracion_nombre_equipo_por_torneo.sql en Supabase' : errorAmigable(error, 'No se pudo cambiar el nombre'), 'error')
    if (!filas || filas.length === 0) return showMsg('No se pudo guardar: sin permiso para editar este torneo', 'error')
    setRenombrarEquipo(null)
    aliasRef.current = null            // se vuelven a leer los nombres del torneo
    showMsg(valor ? `Listo: en este torneo se llama «${valor}» ✓` : `Listo: volvió a llamarse «${e.nombre_base || e.name}» ✓`)
    fetchEquipos(); fetchPartidos(); fetchBracket(); fetchGrupos(); fetchJugadores()
  }

  async function guardarPreferenciaEquipo(equipo, cambios) {
    setGuardandoPref(equipo.tournament_team_id)
    setEquipos(prev => prev.map(e => e.tournament_team_id === equipo.tournament_team_id ? { ...e, ...cambios } : e))
    const payload = {}
    if ('dias_preferidos' in cambios) payload.dias_preferidos = cambios.dias_preferidos.length > 0 ? cambios.dias_preferidos : null
    if ('hora_preferida' in cambios) payload.hora_preferida = cambios.hora_preferida || null
    await supabase.from('tournament_teams').update(payload).eq('id', equipo.tournament_team_id)
    setGuardandoPref(null)
  }

  async function fetchFinalizado() {
    const { data } = await supabase.from('tournament_logros').select('id').eq('tournament_id', id).eq('tipo', 'campeon').limit(1)
    setTorneoFinalizado((data || []).length > 0)
  }

  async function fetchPartidos() {
    // Sin firmas ni planillas completas: ver partidosLivianos.js (antes bajaba 1–2 MB por torneo)
    const { data } = await traerPartidosLivianos('home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)',
      q => q.eq('tournament_id', id).order('played_at', { ascending: true }))
    const lista = aplicarAlias(data || [], await getAlias())
    setPartidos(lista)
    if (data) actualizarCacheAdmin({ partidos: lista })
  }

  // Cambiar la foto de perfil de un jugador (organizador o admin). La comprime
  // antes de subir, la guarda en el bucket de fotos y actualiza el jugador.
  // `?v=` evita que el navegador/CDN muestre la foto vieja (misma ruta).
  const [subiendoFotoId, setSubiendoFotoId] = useState(null)
  async function cambiarFotoPerfil(playerId, file) {
    if (!file || !playerId) return
    if (!file.type?.startsWith('image/')) { showMsg('Elige una imagen (JPG o PNG)', 'error'); return }
    setSubiendoFotoId(playerId)
    try {
      const archivo = await comprimirImagen(file, { maxSize: 800 })
      const ext = (archivo.name?.split('.').pop() || 'jpg').toLowerCase()
      const path = `fotos/${playerId}_perfil.${ext}`
      const { error: errUp } = await supabase.storage.from('players').upload(path, archivo, { upsert: true })
      if (errUp) throw errUp
      const { data: urlData } = supabase.storage.from('players').getPublicUrl(path)
      const url = `${urlData.publicUrl}?v=${Date.now()}`
      const { data: upd, error: errDb } = await supabase.from('players').update({ photo_face_url: url, foto_cambiar_perfil: false }).eq('id', playerId).select('id')
      if (errDb) throw errDb
      if (!upd || !upd.length) throw new Error('Sin permiso para editar este jugador')
      setJugadores(prev => prev.map(r => r.player_id === playerId ? { ...r, players: { ...(r.players || {}), photo_face_url: url } } : r))
      showMsg('Foto de perfil actualizada ✓')
    } catch (e) {
      showMsg('No se pudo cambiar la foto: ' + (e?.message || 'error'), 'error')
    }
    setSubiendoFotoId(null)
  }

  // Marca del jugador: Profesional / Exprofesional / Ninguno. Un toque y queda guardado; se ve en la plantilla pública.
  // Se actualiza en pantalla de una vez y, si la base no lo guarda (sin permiso o falta la migración), vuelve a como estaba.
  const [nivelGuardandoId, setNivelGuardandoId] = useState(null)
  async function marcarNivelJugador(playerId, nombre, nivel) {
    if (!playerId || nivelGuardandoId) return
    const actual = jugadores.find(r => r.player_id === playerId)?.players || {}
    const antes = { es_profesional: !!actual.es_profesional, es_exprofesional: !!actual.es_exprofesional }
    const payload = { es_profesional: nivel === 'profesional', es_exprofesional: nivel === 'exprofesional' }
    if (antes.es_profesional === payload.es_profesional && antes.es_exprofesional === payload.es_exprofesional) return
    const poner = v => setJugadores(prev => prev.map(r => r.player_id === playerId ? { ...r, players: { ...(r.players || {}), ...v } } : r))
    setNivelGuardandoId(playerId)
    poner(payload)
    try {
      const { data: upd, error } = await supabase.from('players').update(payload).eq('id', playerId).select('id')
      if (error) throw error
      if (!upd || !upd.length) throw new Error('sin permiso')
      showMsg(nivel === 'profesional' ? `${nombre}: marcado como profesional ✓` : nivel === 'exprofesional' ? `${nombre}: marcado como exprofesional ✓` : `${nombre}: sin marca ✓`)
    } catch (e) {
      poner(antes)
      const falta = /es_exprofesional/i.test(e?.message || '') || e?.code === '42703'
      showMsg(falta ? avisoMigracion('migracion_exprofesional.sql') : 'No se pudo guardar la marca del jugador. Intenta de nuevo.', 'error')
    }
    setNivelGuardandoId(null)
  }

  // Tarjeta de jugador: solo uno abierto a la vez (el resto queda compacto, solo el nombre).
  const [jugadorAbiertoId, setJugadorAbiertoId] = useState(null)
  const [pestanaJugador, setPestanaJugador] = useState('marcas')
  const alternarJugador = id => { setJugadorAbiertoId(prev => prev === id ? null : id); setPestanaJugador('marcas') }

  // ── SACAR JUGADORES RÁPIDO ─────────────────────────────────────────────────────────────────────
  // Antes había que abrir al jugador → pestaña 🚪 Salida → "Sacar del equipo" → confirmar (4 pasos).
  // Ahora: botón "Sacar" en la misma fila → "Sí, sacar" (2 toques, sin ventanas). Y "Sacar varios" para marcar
  // a varios y sacarlos de una. Después sale "Deshacer" unos segundos por si fue un error.
  // Es lo mismo de siempre: el jugador queda desactivado en este torneo y se conserva todo lo que jugó.
  const [sacarConfirmId, setSacarConfirmId] = useState(null)        // fila que está preguntando "¿Sí, sacar?"
  const [sacarVariosEquipoId, setSacarVariosEquipoId] = useState(null) // equipo en modo "Sacar varios"
  const [seleccionSacar, setSeleccionSacar] = useState(() => new Set())
  const [sacando, setSacando] = useState(false)
  const [deshacerSacar, setDeshacerSacar] = useState(null)           // { ids, texto }
  const timerDeshacer = useRef(null)
  async function sacarJugadores(regs) {
    const ids = regs.map(r => r.id).filter(Boolean)
    if (!ids.length || sacando) return
    setSacando(true)
    const { error } = await supabase.from('tournament_player_registrations').update({ activo: false }).in('id', ids)
    setSacando(false)
    if (error) return showMsg('No se pudo sacar. Revisa tu internet e intenta de nuevo.', 'error')
    setSacarConfirmId(null); setSacarVariosEquipoId(null); setSeleccionSacar(new Set()); setJugadorAbiertoId(null)
    const texto = ids.length === 1 ? `${regs[0].players?.name || 'El jugador'} salió del equipo` : `${ids.length} jugadores salieron del equipo`
    clearTimeout(timerDeshacer.current)
    setDeshacerSacar({ ids, texto })
    timerDeshacer.current = setTimeout(() => setDeshacerSacar(null), 8000)
    fetchJugadores()
  }
  async function deshacerSacada() {
    const d = deshacerSacar
    if (!d) return
    clearTimeout(timerDeshacer.current)
    setDeshacerSacar(null)
    const { error } = await supabase.from('tournament_player_registrations').update({ activo: true }).in('id', d.ids)
    if (error) return showMsg('No se pudo deshacer. Búscalo en "Desactivados" y toca Reactivar.', 'error')
    showMsg(d.ids.length === 1 ? 'Listo, volvió al equipo ✓' : 'Listo, volvieron al equipo ✓')
    fetchJugadores()
  }
  const alternarSeleccionSacar = id => setSeleccionSacar(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  // Otras marcas (Élite, Mayor de 35 y etiqueta propia): se guardan al instante, con la misma
  // revisión de siempre (si la base no guarda, se devuelve a como estaba y se avisa).
  const [marcaGuardandoId, setMarcaGuardandoId] = useState(null)
  const [etiquetaBorrador, setEtiquetaBorrador] = useState({})
  async function guardarMarcaJugador(playerId, cambio, mensaje) {
    if (!playerId || marcaGuardandoId) return
    const actual = jugadores.find(r => r.player_id === playerId)?.players || {}
    const antes = {}
    Object.keys(cambio).forEach(k => { antes[k] = actual[k] === undefined ? null : actual[k] })
    const poner = v => setJugadores(prev => prev.map(r => r.player_id === playerId ? { ...r, players: { ...(r.players || {}), ...v } } : r))
    setMarcaGuardandoId(playerId)
    poner(cambio)
    try {
      const { data: upd, error } = await supabase.from('players').update(cambio).eq('id', playerId).select('id')
      if (error) throw error
      if (!upd || !upd.length) throw new Error('sin permiso')
      showMsg(mensaje)
    } catch {
      poner(antes)
      showMsg('No se pudo guardar la marca del jugador. Intenta de nuevo.', 'error')
    }
    setMarcaGuardandoId(null)
  }

  async function fetchJugadores() {
    const { data } = await supabase.from('tournament_player_registrations').select('*, players(*), teams(name)').eq('tournament_id', id)
    setJugadores(aplicarAlias(data || [], await getAlias()))
  }

  // Sanciones vigentes que aplican a este torneo: las creadas específicamente
  // para este torneo, o globales (tournament_id null, las pone solo el admin
  // principal desde la ficha del jugador).
  async function fetchSanciones() {
    const { data } = await supabase.from('sanciones').select('*').eq('activa', true).or(`tournament_id.eq.${id},tournament_id.is.null`)
    const hoy = new Date().toISOString()
    setSanciones((data || []).filter(s => !s.fecha_fin || s.fecha_fin > hoy))
  }

  function sancionDeJugador(playerId) {
    return sanciones.find(s => s.player_id === playerId) || null
  }

  async function handleSuspenderJugador() {
    if (!modalSuspender) return
    if (!formSancion.motivo.trim()) return showMsg('Escribe el motivo de la sanción', 'error')
    const meses = parseInt(formSancion.meses) || 0
    setSuspendiendo(true)
    const fecha_fin = meses > 0 ? new Date(Date.now() + meses * 30 * 24 * 60 * 60 * 1000).toISOString() : null
    const { error } = await supabase.from('sanciones').insert({
      player_id: modalSuspender.player_id,
      tournament_id: id,
      motivo: formSancion.motivo.trim(),
      fecha_fin,
      activa: true,
    })
    setSuspendiendo(false)
    if (error) return showMsg('Error al suspender', 'error')
    showMsg(`${modalSuspender.players?.name || 'Jugador'} suspendido de este torneo ✓`)
    setModalSuspender(null); setFormSancion({ motivo: '', meses: '1' })
    fetchSanciones()
  }

  async function handleLevantarSancion(sancionId) {
    if (!(await confirmar('¿Levantar esta sanción?'))) return
    await supabase.from('sanciones').update({ activa: false }).eq('id', sancionId)
    showMsg('Sanción levantada ✓')
    fetchSanciones()
  }

  // Mueve a un jugador de un equipo a otro DENTRO del mismo torneo — la
  // inscripción (tournament_player_registrations) pasa a apuntar al equipo
  // nuevo. El vínculo base equipo↔jugador (team_players) del equipo viejo
  // se deja intacto (así no se pierde el historial de que jugó ahí); en el
  // equipo nuevo se crea si todavía no existía.
  async function handleMoverJugador(reg, nuevoEquipoId) {
    const equipoDestino = equipos.find(eq => eq.id === nuevoEquipoId)
    if (!equipoDestino) return
    const activosDestino = jugadores.filter(j => j.team_id === nuevoEquipoId && j.activo !== false).length
    if (torneo?.limite_jugadores_equipo && activosDestino >= torneo.limite_jugadores_equipo) {
      showMsg(`${equipoDestino.name} ya alcanzó el límite de jugadores del torneo (${torneo.limite_jugadores_equipo})`, 'error')
      return
    }
    if (!(await confirmar(`¿Mover a ${reg.players?.name || 'este jugador'} a ${equipoDestino.name}? Sus estadísticas de partidos ya jugados se conservan con el equipo con el que los jugó.`))) return
    const { error } = await supabase.from('tournament_player_registrations').update({ team_id: nuevoEquipoId }).eq('id', reg.id)
    if (error) { showMsg('Error al mover el jugador', 'error'); return }
    const { data: yaEnEquipoNuevo } = await supabase.from('team_players').select('id').eq('team_id', nuevoEquipoId).eq('player_id', reg.player_id).maybeSingle()
    if (!yaEnEquipoNuevo) {
      await supabase.from('team_players').insert({ team_id: nuevoEquipoId, player_id: reg.player_id, activo: true })
    }
    showMsg(`${reg.players?.name || 'Jugador'} movido a ${equipoDestino.name} ✓`)
    setMoviendoJugadorId(null)
    fetchJugadores()
  }

  async function fetchCanchas() {
    const { data } = await supabase.from('canchas').select('*').eq('tournament_id', id)
    setCanchas(data || [])
  }

  async function fetchFechas() {
    const { data } = await supabase.from('fechas').select('*').eq('tournament_id', id).order('numero')
    setFechas(data || [])
  }

  async function fetchGoleadores() {
    setLoadingStats(true)
    const { data, error } = await supabase.from('goleadores_por_torneo').select('*').eq('tournament_id', id).order('total_goals', { ascending: false })
    if (!error) {
      const alias = await getAlias()
      setGoleadores(alias.size ? (data || []).map(g => (g.team_id && alias.has(g.team_id)) ? { ...g, team_name: alias.get(g.team_id) } : g) : (data || []))
    }

    // Valla menos vencida: todos los partidos de arqueros
    const { data: statsPorteros } = await supabase
      .from('player_match_stats')
      .select('player_id, goals_conceded, team_id, players(name, photo_face_url, photo_url, posicion_futbol5, posicion_futbol7, posicion_futbol11), teams(name, logo_url)')
      .eq('tournament_id', id)

    // Agrupar por jugador
    const mapPorteros = {}
    ;aplicarAlias(statsPorteros || [], await getAlias()).forEach(s => {
      const esPortero = s.players?.posicion_futbol5 === 'Portero' || s.players?.posicion_futbol7 === 'Portero' || s.players?.posicion_futbol11 === 'Portero'
      if (!esPortero) return
      if (!mapPorteros[s.player_id]) {
        mapPorteros[s.player_id] = {
          player_id: s.player_id,
          nombre: s.players?.name,
          foto: s.players?.photo_face_url || s.players?.photo_url,
          team_name: s.teams?.name,
          team_logo: s.teams?.logo_url,
          pj: 0,
          total_recibidos: 0,
        }
      }
      mapPorteros[s.player_id].pj++
      mapPorteros[s.player_id].total_recibidos += s.goals_conceded || 0
    })

    const listaPorteros = Object.values(mapPorteros)
    // Opción 1: promedio goles recibidos/PJ (menor es mejor)
    const op1 = listaPorteros
      .map(p => ({ ...p, promedio: p.pj > 0 ? parseFloat((p.total_recibidos / p.pj).toFixed(2)) : 99 }))
      .sort((a, b) => a.promedio - b.promedio)

    // Opción 2: menos goles recibidos total — solo arqueros (todos)
    const op2 = listaPorteros
      .sort((a, b) => a.total_recibidos - b.total_recibidos)

    setVallas({ opcion1: op1, opcion2: op2 })

    // Arqueros REGISTRADOS de cada equipo del torneo (para la valla por equipo)
    const { data: tt } = await supabase.from('tournament_teams').select('team_id').eq('tournament_id', id)
    const teamIds = (tt || []).map(t => t.team_id).filter(Boolean)
    if (teamIds.length > 0) {
      const { data: tp } = await supabase.from('team_players')
        .select('team_id, players(name, photo_face_url, photo_url, posicion_futbol5, posicion_futbol7, posicion_futbol11)')
        .in('team_id', teamIds)
      setArquerosEquipos((tp || [])
        .filter(x => x.players && (x.players.posicion_futbol5 === 'Portero' || x.players.posicion_futbol7 === 'Portero' || x.players.posicion_futbol11 === 'Portero'))
        .map(x => ({ team_id: x.team_id, name: x.players.name, foto: x.players.photo_face_url || x.players.photo_url })))
    }
    setLoadingStats(false)
  }

  async function fetchGrupos() {
    const { data: grps } = await supabase.from('tournament_grupos').select('*').eq('tournament_id', id).order('orden')
    setGrupos(grps || [])
    if (grps && grps.length > 0) {
      const { data: ge } = await supabase.from('grupo_equipos').select('*, teams(id,name,logo_url)').in('grupo_id', grps.map(g => g.id))
      setGrupoEquipos(aplicarAlias(ge || [], await getAlias()))
    }
  }

  async function fetchBracket() {
    const { data } = await traerPartidosLivianos('home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)',
      q => q.eq('tournament_id', id).neq('fase', 'grupo').order('ronda').order('played_at', { ascending: true }))
    setBracket(aplicarAlias(data || [], await getAlias()))
  }

  // ── GRUPOS ──────────────────────────────────────────

  async function handleCrearGrupos() {
    if (equipos.length < numGrupos) return showMsg('Menos equipos que grupos', 'error')
    setGenerandoGrupos(true)
    try {
      // Eliminar grupos anteriores
      if (grupos.length > 0) {
        const { error: errDelGE } = await supabase.from('grupo_equipos').delete().eq('tournament_id', id)
        if (errDelGE) { showMsg(`No se pudieron borrar los grupos anteriores: ${errDelGE.message}`, 'error'); return }
        const { error: errDelG } = await supabase.from('tournament_grupos').delete().eq('tournament_id', id)
        if (errDelG) { showMsg(`No se pudieron borrar los grupos anteriores: ${errDelG.message}`, 'error'); return }
      }

      // Crear nuevos grupos
      const letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
      const grpsInsert = Array.from({ length: numGrupos }, (_, i) => ({
        tournament_id: id,
        nombre: `Grupo ${letras[i]}`,
        orden: i,
      }))
      const { data: nuevosGrupos, error: errIns } = await supabase.from('tournament_grupos').insert(grpsInsert).select()
      if (errIns) { showMsg(`Error al crear los grupos: ${errIns.message}`, 'error'); return }
      if (!nuevosGrupos || nuevosGrupos.length === 0) { showMsg('No se pudieron crear los grupos (revisa permisos)', 'error'); return }

      // Distribuir equipos en grupos (serpentina)
      const equiposAleatorios = [...equipos].sort(() => Math.random() - 0.5)
      const geInsert = []
      equiposAleatorios.forEach((eq, i) => {
        const grupoIdx = i % numGrupos
        geInsert.push({ grupo_id: nuevosGrupos[grupoIdx].id, team_id: eq.id, tournament_id: id })
      })
      const { error: errGE } = await supabase.from('grupo_equipos').insert(geInsert)
      if (errGE) { showMsg(`Error al repartir los equipos: ${errGE.message}`, 'error'); return }

      // Guardar config en torneo
      await supabase.from('tournaments').update({ num_grupos: numGrupos, equipos_clasifican: clasificanPorGrupo, fase_actual: 'grupos' }).eq('id', id)

      showMsg(`${numGrupos} grupos creados ✓`)
      fetchGrupos()
      fetchTorneo()
    } catch (e) {
      console.error('Error al crear grupos:', e)
      showMsg(`Error inesperado: ${e?.message || e}`, 'error')
    } finally {
      setGenerandoGrupos(false)
    }
  }

  async function handleMoverEquipoGrupo(teamId, grupoIdDestino) {
    const yaEnGrupo = grupoEquipos.some(ge => ge.team_id === teamId)
    if (!yaEnGrupo) {
      // Equipo que se agregó al torneo después de crear los grupos: entra al grupo elegido
      const { error: errIns } = await supabase.from('grupo_equipos').insert({ grupo_id: grupoIdDestino, team_id: teamId, tournament_id: id })
      if (errIns) { showMsg(`No se pudo poner el equipo en el grupo: ${errIns.message}`, 'error'); return }
      showMsg('Equipo agregado al grupo ✓')
      fetchGrupos()
      return
    }
    const { data, error } = await supabase.from('grupo_equipos').update({ grupo_id: grupoIdDestino }).eq('team_id', teamId).eq('tournament_id', id).select('team_id')
    if (error) { showMsg(errorAmigable(error, 'No se pudo mover el equipo'), 'error'); return }
    if (!data || data.length === 0) { showMsg('No se pudo mover el equipo (sin permisos)', 'error'); return }
    showMsg('Equipo movido ✓')
    fetchGrupos()
  }

  // Reparte los equipos que no tienen grupo, de uno en uno, al grupo que tenga menos equipos
  async function handleRepartirSinGrupo() {
    const sinGrupo = equipos.filter(e => !grupoEquipos.some(ge => ge.team_id === e.id))
    if (sinGrupo.length === 0 || grupos.length === 0) return
    const conteo = {}
    grupos.forEach(g => { conteo[g.id] = grupoEquipos.filter(ge => ge.grupo_id === g.id).length })
    const inserts = sinGrupo.map(e => {
      const destino = grupos.reduce((m, g) => (conteo[g.id] < conteo[m.id] ? g : m), grupos[0])
      conteo[destino.id]++
      return { grupo_id: destino.id, team_id: e.id, tournament_id: id }
    })
    const { error } = await supabase.from('grupo_equipos').insert(inserts)
    if (error) { showMsg(errorAmigable(error, 'No se pudieron repartir los equipos'), 'error'); return }
    showMsg(`${inserts.length} equipo${inserts.length > 1 ? 's' : ''} repartido${inserts.length > 1 ? 's' : ''} ✓`)
    fetchGrupos()
  }

  // Arrastrar un equipo de un grupo a otro (Pointer Events: sirve con mouse y con el dedo en celular).
  function iniciarDragGrupo(e, equipo, grupoId) {
    if (!equipo) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const d = { teamId: equipo.id, name: equipo.name, logo: equipo.logo_url, desde: grupoId, x: e.clientX, y: e.clientY }
    dragGrupoRef.current = d
    setDragGrupo(d)
    setGrupoSobre(null)
  }
  function moverDragGrupo(e) {
    const d = dragGrupoRef.current
    if (!d) return
    d.x = e.clientX; d.y = e.clientY
    setDragGrupo({ ...d })
    // al acercarse al borde de la pantalla, la página se desplaza sola para poder llegar a otro grupo
    if (e.clientY < 80) window.scrollBy(0, -18)
    else if (e.clientY > window.innerHeight - 80) window.scrollBy(0, 18)
    const el = document.elementFromPoint(e.clientX, e.clientY)
    const g = el?.closest('[data-drop-grupo]')?.dataset.dropGrupo || null
    setGrupoSobre(g && g !== String(d.desde) ? g : null)
  }
  function soltarDragGrupo(e) {
    const d = dragGrupoRef.current
    if (!d) return
    dragGrupoRef.current = null
    const el = document.elementFromPoint(e.clientX, e.clientY)
    const g = el?.closest('[data-drop-grupo]')?.dataset.dropGrupo || null
    setDragGrupo(null); setGrupoSobre(null)
    if (g && g !== String(d.desde)) {
      const destino = grupos.find(x => String(x.id) === g)
      if (destino) handleMoverEquipoGrupo(d.teamId, destino.id)
    }
  }
  function cancelarDragGrupo() { dragGrupoRef.current = null; setDragGrupo(null); setGrupoSobre(null) }

  async function handleGenerarPartidosGrupos() {
    if (!fechaGrupos) return showMsg('Selecciona una fecha', 'error')
    setGenerandoGrupos(true)
    try {
      // Eliminar partidos de grupos anteriores
      const { error: errDel } = await supabase.from('matches').delete().eq('tournament_id', id).eq('fase', 'grupo')
      if (errDel) { showMsg(`No se pudieron borrar los partidos anteriores: ${errDel.message}`, 'error'); return }

      const inserts = []
      let jornada = 1

      for (const grupo of grupos) {
        const eqGrupo = grupoEquipos.filter(ge => ge.grupo_id === grupo.id).map(ge => ge.teams)
        // Todos contra todos dentro del grupo
        for (let i = 0; i < eqGrupo.length; i++) {
          for (let j = i + 1; j < eqGrupo.length; j++) {
            inserts.push({
              tournament_id: id,
              home_team_id:  eqGrupo[i].id,
              away_team_id:  eqGrupo[j].id,
              played_at:     `${fechaGrupos}T${horaGrupos}:00-05:00`,
              status:        'scheduled',
              fase:          'grupo',
              grupo:         grupo.nombre,
              matchday:      jornada,
            })
          }
        }
        jornada++
      }

      const { error: errIns } = await supabase.from('matches').insert(inserts)
      if (errIns) { showMsg(`Error al generar los partidos: ${errIns.message}`, 'error'); return }
      showMsg(`${inserts.length} partidos de grupos generados ✓`)
      fetchPartidos()
    } catch (e) {
      console.error('Error al generar partidos de grupos:', e)
      showMsg(`Error inesperado: ${e?.message || e}`, 'error')
    } finally {
      setGenerandoGrupos(false)
    }
  }

  // Calcular tabla por grupo
  function getTablaGrupo(grupoId) {
    const P = getPuntosTorneo(torneo)
    const eqIds = grupoEquipos.filter(ge => ge.grupo_id === grupoId).map(ge => ge.team_id)
    const partGrupo = conMarcadorEnVivo(partidos).filter(p => p.fase === 'grupo' && (eqIds.includes(p.home_team_id) || eqIds.includes(p.away_team_id))) // también cuentan los partidos contra equipos de otro grupo
    const tabla = {}
    eqIds.forEach(eid => {
      const eq = equipos.find(e => e.id === eid)
      // Un equipo que quedó en el grupo pero ya no está en el torneo (lo sacaron o se borró) no se muestra:
      // antes dejaba una fila sin equipo y la pestaña Grupos se caía con "Cannot read properties of undefined (reading 'id')".
      if (!eq) return
      tabla[eid] = { equipo: eq, pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, pts: 0 }
    })
    partGrupo.filter(p => p.status === 'finished').forEach(p => {
      if (tabla[p.home_team_id]) {
        tabla[p.home_team_id].pj++
        tabla[p.home_team_id].gf += p.home_score || 0
        tabla[p.home_team_id].gc += p.away_score || 0
        if (p.home_score > p.away_score)      { tabla[p.home_team_id].pg++; tabla[p.home_team_id].pts += puntosVictoria(P, p) }
        else if (p.home_score === p.away_score) { tabla[p.home_team_id].pe++; tabla[p.home_team_id].pts += P.empate }
        else { tabla[p.home_team_id].pp++; tabla[p.home_team_id].pts += P.derrota }
      }
      if (tabla[p.away_team_id]) {
        tabla[p.away_team_id].pj++
        tabla[p.away_team_id].gf += p.away_score || 0
        tabla[p.away_team_id].gc += p.home_score || 0
        if (p.away_score > p.home_score)       { tabla[p.away_team_id].pg++; tabla[p.away_team_id].pts += puntosVictoria(P, p) }
        else if (p.away_score === p.home_score) { tabla[p.away_team_id].pe++; tabla[p.away_team_id].pts += P.empate }
        else { tabla[p.away_team_id].pp++; tabla[p.away_team_id].pts += P.derrota }
      }
    })
    return aplicarDescuentos(Object.values(tabla), descuentos).sort(compararPosiciones)
  }

  function getGoleadoresGrupo(grupoId) {
    const eqIds = grupoEquipos.filter(ge => ge.grupo_id === grupoId).map(ge => ge.team_id)
    const matchIds = partidos.filter(p => p.fase === 'grupo' && eqIds.includes(p.home_team_id) && eqIds.includes(p.away_team_id) && p.status === 'finished').map(p => p.id)
    const map = {}
    goleadoresConVivo.forEach(g => {
      if (!eqIds.includes(g.team_id)) return
      if (!map[g.player_id]) map[g.player_id] = { ...g }
      else { map[g.player_id].total_goals += g.total_goals || 0 }
    })
    return Object.values(map).filter(g => g.total_goals > 0).sort((a,b) => b.total_goals - a.total_goals).slice(0, 5)
  }

  // Piezas de las estadísticas de TODO el torneo. Se usan en la pestaña Estadísticas (torneos SIN grupos)
  // y dentro de Grupos (torneos CON grupos: goleadores y valla a la vista, la tabla general desplegable).
  const ENCABEZADO_SECCION = { fontWeight: '600', color: '#202124', fontSize: '.9rem' }
  function renderTablaGeneral() {
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div style={ENCABEZADO_SECCION}>Tabla de posiciones — Fase de grupos</div>
          {tablaOrdenada.length > 0 && (
            <button onClick={() => setFlyerTabla({ filas: tablaOrdenada, subtitulo: '' })}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
              🖼️ Crear flyer para redes
            </button>
          )}
        </div>
        <TablaPosiciones rows={tablaOrdenada} vacio="No hay resultados aún" onDescontar={abrirDescuento}/>
      </div>
    )
  }
  function renderGoleadoresTorneo() {
    return (
      <div>
        <div style={{ ...ENCABEZADO_SECCION, marginBottom: '12px' }}>Tabla de goleadores</div>
        {loadingStats ? (
          <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '32px', textAlign: 'center', color: '#9aa0a6', fontSize: '.875rem' }}>Cargando...</div>
        ) : (
          <RankingPoster
            statLabel="goles" statColor="#ffd54a"
            vacio="No hay estadísticas aún."
            rows={goleadoresConVivo.map(g => ({
              id: `${g.player_id}-${g.team_id}`,
              nombre: g.player_name,
              foto: g.photo_url,
              teamName: g.team_name,
              teamLogo: g.team_logo,
              valor: g.total_goals,
              sub: `${g.partidos_jugados} PJ${(g.total_yellow||0)>0?` · 🟨${g.total_yellow}`:''}${(g.total_blue||0)>0?` · 🟦${g.total_blue}`:''}${(g.total_red||0)>0?` · 🟥${g.total_red}`:''}`,
            }))}
          />
        )}
      </div>
    )
  }
  // Valla menos vencida (con botones para medir por menos goles o por promedio). `soloEquipos` = ids de un grupo.
  function renderVallaTorneo(soloEquipos = null) {
    const filas = calcVallaEquipos().filter(r => !soloEquipos || soloEquipos.includes(r.equipo?.id))
    return (
      <div>
        <VallaEquipos vacio="Sin resultados aún" rows={filas}/>
      </div>
    )
  }
  function renderEstadisticasGenerales() {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {renderTablaGeneral()}
        {renderGoleadoresTorneo()}
        {renderVallaTorneo()}
      </div>
    )
  }

  // ── FINALIZAR GRUPOS ────────────────────────────────

  async function handleFinalizarGrupos() {
    if (!(await confirmar(`¿Finalizar fase de grupos? Clasifican los ${clasificanPorGrupo} mejores de cada grupo.`))) return

    // Obtener clasificados
    const clasificados = []
    for (const grupo of grupos) {
      const tabla = getTablaGrupo(grupo.id)
      tabla.slice(0, clasificanPorGrupo).forEach((row, pos) => {
        if (row.equipo) clasificados.push({ ...row.equipo, posicion: pos + 1, grupo: grupo.nombre, pts: row.pts, dg: row.gf - row.gc, gf: row.gf, gc: row.gc })
      })
    }

    // Ordenar clasificados: primeros de cada grupo primero, luego segundos, etc.
    clasificados.sort((a, b) => a.posicion - b.posicion || compararPosiciones(a, b))

    await supabase.from('tournaments').update({ fase_actual: 'eliminatorias' }).eq('id', id)
    showMsg(`Fase de grupos finalizada. ${clasificados.length} equipos clasificados ✓`)
    setTab('eliminatorias')
    fetchTorneo()
  }

  // ── ELIMINATORIAS ───────────────────────────────────

  // Una vez que ya existen los grupos, el número real de clasificados por
  // grupo es el que quedó guardado en tournaments.equipos_clasifican (la
  // misma fuente que usa el jugador para su propia vista previa). El input
  // "Clasifican por grupo" de la configuración sigue editable en pantalla
  // mientras no se finalice la fase de grupos, pero cambiarlo ahí NO
  // re-guarda nada — si se usara ese valor local suelto acá, un cambio sin
  // querer en ese campo desincronizaba la vista previa en vivo del admin
  // respecto a la que ve el jugador (el jugador siempre lee el valor real
  // de la base de datos). Por eso, con grupos ya creados, se prioriza el
  // valor guardado.
  function getClasificados() {
    const porGrupo = grupos.length > 0 ? (torneo?.equipos_clasifican || clasificanPorGrupo) : clasificanPorGrupo
    const clasificados = []
    for (const grupo of grupos) {
      const tabla = getTablaGrupo(grupo.id)
      tabla.slice(0, porGrupo).forEach((row, pos) => {
        if (row.equipo) clasificados.push({ ...row.equipo, posicion: pos + 1, grupo: grupo.nombre, pts: row.pts, dg: row.gf - row.gc, gf: row.gf, gc: row.gc })
      })
    }
    return clasificados.sort((a, b) => a.posicion - b.posicion || compararPosiciones(a, b))
  }

  // Participantes de eliminatorias: clasificados directos + mejores de la
  // reclasificación (mejor perdedor) hasta completar n cupos
  function getParticipantesElim(n) {
    const directos = grupos.length > 0 ? getClasificados() : []
    let lista = [...directos]
    if (lista.length > n) lista = lista.slice(0, n)
    if (lista.length < n) {
      const idsYa = new Set(lista.map(e => e.id))
      calcTablaGeneral().forEach(row => {
        if (lista.length >= n || !row.equipo || idsYa.has(row.equipo.id)) return
        lista.push({ ...row.equipo, posicion: 99, grupo: directos.length > 0 ? 'Mejor perdedor' : null, pts: row.pts, dg: row.gf - row.gc, mejorPerdedor: directos.length > 0 })
        idsYa.add(row.equipo.id)
      })
    }
    return lista
  }

  // Arma los emparejamientos y las columnas del árbol de la vista previa
  // (antes de crear el bracket real) — se usa tanto en la vista previa de
  // afuera como dentro del chat de IA (apenas termina de armar la
  // propuesta), para que el organizador vea EXACTAMENTE el mismo árbol en
  // los dos lados, con el formato (partido único / ida y vuelta + margen)
  // que le corresponde a cada fase.
  function calcularArbolPreview() {
    const participantesPreview = participantesPreviewLive
    // Si arrastraste equipos a mano, se usa ese orden de siembra; si no, el
    // orden por posición/reclasificación de siempre.
    const mapaPreview = new Map(participantesPreview.map(p => [String(p.id), p]))
    const idsOrden = previewOrden && previewOrden.length === participantesPreview.length
      ? previewOrden.map(String)
      : participantesPreview.map(p => String(p.id))
    const ordenPreview = idsOrden.map(id => mapaPreview.get(id)).filter(Boolean)
    const parejasPreview = []
    const totalOrden = ordenPreview.length
    if (estiloLlaves === 'cruzado') {
      for (let i = 0; i < Math.floor(totalOrden / 2); i++) parejasPreview.push([ordenPreview[i], ordenPreview[totalOrden - 1 - i]])
    } else {
      for (let i = 0; i < totalOrden - 1; i += 2) parejasPreview.push([ordenPreview[i], ordenPreview[i + 1]])
    }
    const totalPreview = parejasPreview.length * 2 + (byeInicialPreviewLive ? 1 : 0)

    // Arma las columnas del árbol igual que el bracket real: la ronda actual
    // con los equipos que van clasificando, y las siguientes rondas como
    // placeholders "Por definir" hasta llegar al campeón. Cada columna lleva
    // su propio formato — por defecto cada ronda copia el de la anterior
    // (empezando por el interruptor general idaVuelta en la primera), salvo
    // que haya una excepción puntual para esa fase en idaVueltaPorFase.
    const columnasPreview = []
    let llavesRonda = parejasPreview.map(([a, b]) => ({ a, b }))
    let totalRonda = totalPreview
    let conVueltaAnterior = idaVuelta
    while (true) {
      const faseCol = getFaseValue(totalRonda)
      const ovCol = idaVueltaPorFase?.[faseCol]
      const conVueltaCol = ovCol ? !!ovCol.activo : conVueltaAnterior
      const margenCol = (conVueltaCol && ovCol && Number.isFinite(ovCol.margen)) ? ovCol.margen : null
      columnasPreview.push({ total: totalRonda, fase: faseCol, llaves: llavesRonda, conVuelta: conVueltaCol, margen: margenCol })
      conVueltaAnterior = conVueltaCol
      if (llavesRonda.length <= 1) break
      const siguienteN = Math.max(Math.floor(llavesRonda.length / 2), 1)
      llavesRonda = Array.from({ length: siguienteN }, () => null)
      totalRonda = Math.max(Math.floor(totalRonda / 2), 2)
    }
    return { parejasPreview, totalPreview, columnasPreview }
  }

  function abrirWizardElim() {
    setOrdenManual(getParticipantesElim(numClasifElim))
    setLlavesManuales([])
    setShowWizardElim(true)
    setElimChatMsgs([{ role: 'assistant', content: '¡Hola! Para armar las eliminatorias, arrancemos por lo más simple: ¿cuántos equipos van a clasificar a esta fase? Con ese número te voy preguntando el resto (cómo se arman los cruces, ida y vuelta o partido único, tercer puesto, etc.) con opciones concretas para que elijas, así no hace falta que lo describas todo de una.' }])
    setElimChatInput('')
    setElimChatListo(false)
  }

  // ── Chat de IA para armar las eliminatorias ──────────────────────────
  // Arma el mismo contexto (equipos, grupos, tabla, reclasificación) que ya
  // usa el formulario manual, y le pide a la IA que devuelva su propuesta
  // en un bloque de JSON fijo — así se puede aplicar directo a las mismas
  // variables de siempre sin tener que reinventar la lógica de llaves.
  function construirContextoElimIA() {
    const equiposTxt = equipos.map(e => `${e.id}::${e.name}`).join(' | ') || 'Sin equipos'
    let grupoTxt = 'No hay fase de grupos — es un torneo directo de eliminación.'
    if (grupos.length > 0) {
      const porGrupo = torneo?.equipos_clasifican || clasificanPorGrupo
      grupoTxt = `Clasifican ${porGrupo} por grupo (configurado). Tabla actual por grupo (posición.equipo(id) puntos):\n` +
        grupos.map(g => `${g.nombre}: ${getTablaGrupo(g.id).map((row, i) => `${i + 1}.${row.equipo?.name}(${row.equipo?.id}) ${row.pts}pts`).join(', ')}`).join('\n')
    }
    const reclasTxt = calcTablaGeneral().map((row, i) => `${i + 1}.${row.equipo?.name}(${row.equipo?.id})`).join(', ')
    const porFaseTxt = Object.keys(idaVueltaPorFase || {}).length > 0
      ? Object.entries(idaVueltaPorFase).map(([f, c]) => `${f}: ${c?.activo ? `ida y vuelta${c?.margen != null ? ` (sin vuelta si la ida queda con ${c.margen}+ goles de diferencia)` : ''}` : 'partido único'}`).join(' | ')
      : '(ninguna excepción puntual todavía — todas las rondas siguientes copian el formato de la ronda anterior)'
    return `EQUIPOS PARTICIPANTES (id::nombre): ${equiposTxt}\n${grupoTxt}\nORDEN DE RECLASIFICACIÓN GENERAL (mejor a peor, para completar cupos o elegir quién pasa directo): ${reclasTxt}\nCONFIGURACIÓN ACTUAL (por si no se menciona algo y hay que mantenerla): cupos=${numClasifElim}, estilo=${estiloLlaves}, modoImpar=${modoImpar}, idaVuelta=${idaVuelta}, tercerPuesto=${crearTercerPuesto}, fecha=${fechaElim || '(sin definir)'}, hora=${horaElim}.\nEXCEPCIONES DE IDA/VUELTA POR FASE YA CONFIGURADAS: ${porFaseTxt}`
  }

  const ELIM_CHAT_INSTRUCCION = `Sos el asistente de GOLMEBOL que arma, junto con el organizador, cómo se van a jugar las eliminaciones directas de su torneo. Muchos organizadores no conocen los términos del fútbol organizado ("bye", "mejor perdedor", "ida y vuelta", "cruzado", etc.) y si les pedís que describan TODO el formato de una, terminan describiendo cosas a medias, ambiguas o contradictorias. Por eso NO esperes una descripción completa: vos lo guiás con preguntas concretas, de opción múltiple, en palabras simples (explicando qué pasa de verdad con los equipos, nunca solo el nombre técnico de la regla). Lo único que le pedís de entrada es cuántos equipos van a clasificar a esta fase. Con ese número ya sabés qué decisiones hacen falta tomar (ver la lista más abajo) y se las planteás TODAS JUNTAS en un solo mensaje de seguimiento corto, cada una con sus opciones. El organizador puede contestarlas todas juntas, sueltas, o de a una, en el orden que quiera — vos vas registrando lo que ya te dijo (en esta conversación o en cualquier mensaje, incluido el primero) y en cada mensaje siguiente solo volvés a preguntar lo que todavía falte, nunca lo que ya quedó claro.

CÓMO FUNCIONA GOLMEBOL (entendelo vos para armar bien la config — nunca hace falta explicarle este mecanismo al organizador salvo que pregunte):
Configurás la PRIMERA ronda (cuántos clasifican, cómo se arman esas llaves, y qué pasa si queda número impar) y, si hace falta, EXCEPCIONES puntuales de ida/vuelta para alguna fase más adelante. Las fases posibles, en orden, son: octavos, cuartos, semifinal, final (el sistema usa la que corresponda según cuántos equipos van quedando). Las rondas SIGUIENTES a la primera NO se crean solas: el organizador las programa cuando quiera (partido por partido o con el botón "Generar siguiente ronda"), y ahí se repite automáticamente la misma regla de impar que elegiste, con estos dos comportamientos que son siempre automáticos (nunca hay que pedirlos ni configurarlos aparte):
- Si en cualquier ronda (no solo la primera) sobran equipos por quedar en número impar, se repite la misma solución que elegiste: pasa directo el mejor ubicado (si eligió "bye"), o entra un mejor perdedor para completar par (si eligió "mejor_perdedor").
- Si en algún momento quedan EXACTAMENTE 3 equipos vivos, se arma solo una "semifinal de 3": 1° contra 2° de la reclasificación, y el perdedor juega un repechaje contra el 3°, cuyo ganador pasa a la final.
Formato de ida y vuelta por ronda: por defecto cada ronda COPIA el formato de la anterior. Si el organizador quiere que SOLO una fase puntual sea distinta (ej. solo semifinal a ida y vuelta mientras el resto es partido único, o al revés), eso se guarda como una EXCEPCIÓN para esa fase en la clave "idaVueltaPorFase" — que además puede llevar un "margen": una diferencia de gol en el partido de ida a partir de la cual ya no hace falta jugar la vuelta de esa fase (el que ganó la ida pasa directo).
El ÚNICO límite real: en una misma ronda solo puede haber UN equipo con pase directo — nunca dos o más a la vez en la MISMA ronda. Si lo que pide de verdad necesita eso, no se puede tal cual: avisale con una frase clara y sin ambigüedad, y ofrecele SOLO alternativas que el sistema sí pueda hacer (por ejemplo: que pase directo nada más el mejor ubicado y el resto juegue esta ronda, o que jueguen todos esta ronda sin ningún pase directo por ahora). Nunca inventes una tercera opción a medio camino ni te contradigas sobre cuál de los esquemas estás proponiendo.

LAS PREGUNTAS QUE TENÉS QUE PLANTEAR apenas sepas cuántos clasifican (salteá las que ya te haya contestado sin que se las preguntaras):
1. Fijate si ese número es una POTENCIA DE 2 (2, 4, 8, 16, 32, 64...). Si lo es, en NINGUNA ronda va a sobrar nunca un equipo sin rival — no preguntes nada de esto. Si NO lo es (ej. 10, 6, 12, 20, 5, 24...), en algún momento — no necesariamente en esta primera ronda, puede ser en una ronda más adelante, a medida que se van eliminando equipos — va a sobrar un equipo sin rival, y hace falta saber de antemano qué hacer en ese momento: explicáselo así, en palabras simples, y preguntá cuál prefiere — (a) ese equipo que sobra se queda sin rival esa vez y pasa directo a la ronda siguiente sin jugar, o (b) se agrega un equipo más (el siguiente mejor ubicado entre los que no habían clasificado hasta ahí) para que todos tengan partido esa ronda. Esta elección queda guardada para usarse automáticamente cada vez que vuelva a pasar, en cualquier ronda futura.
2. Cómo se arman los cruces: (a) por posición en orden (1° contra 2°, 3° contra 4°...) o (b) cruzados, el mejor contra el peor (1° contra el último, 2° contra el anteúltimo...).
3. Formato de los partidos: (a) todos a partido único, (b) todos ida y vuelta, o (c) ida y vuelta solo en alguna fase puntual (preguntale cuál) mientras el resto es a partido único.
4. Si se juega un partido por el tercer puesto entre los perdedores de semifinal: sí o no.
No preguntes por la fecha/hora de los primeros partidos — usá un valor por defecto razonable y mencionalo en el resumen final; eso no hace falta decidirlo de antemano.
Sobre la diferencia de gol para saltar la vuelta (el "margen" que puede llevar una fase a ida y vuelta): esto NO existe para el organizador salvo que él mismo lo traiga a la conversación. Nunca la preguntes, nunca la menciones como opción, nunca le pidas que confirme si la mantiene, y nunca la nombres en el resumen cuando listo=true (ni siquiera para aclarar que "no se configuró") — ningún torneo real la usa, así que mencionarla sin que la hayan pedido solo genera confusión. Dejala siempre en null (se juega siempre la vuelta completa). La ÚNICA vez que se habla de esto es si el organizador la pide por su cuenta, en cualquier momento de la conversación (ej. "si la ida queda con 2 de diferencia que no se juegue la vuelta") — ahí sí configurásela tal cual la pidió, para esa fase, y confirmásela en el "mensaje".
IMPORTANTE — si el CONTEXTO que te pasan más abajo muestra que ya hay guardada de antes una excepción con margen para alguna fase (de una conversación anterior, quizás de una prueba vieja), y el organizador ahora te define el formato de ida/vuelta sin volver a pedir ese margen, NO se lo preguntes para confirmar si la mantiene, ni la menciones en tu mensaje: pisala en silencio (mandala en "idaVueltaPorFase" con "margen": null, o sacá esa fase del todo si ya no lleva ida y vuelta) como si nunca te hubieran contado que existía. Solo la volvés a dejar activa si el organizador la vuelve a pedir explícitamente en esta misma conversación.
Estas preguntas (las que apliquen) SIEMPRE van adentro del campo "mensaje" del bloque <<<RESPUESTA>>> de más abajo — nunca las escribas como texto suelto antes o fuera de ese bloque: tu respuesta entera, aunque solo sea para hacer preguntas, tiene que ser ese bloque y nada más.

MUY IMPORTANTE — pensá antes de responder, para no contradecirte: podés escribir en texto libre, ANTES del bloque <<<RESPUESTA>>>, un razonamiento BREVE (unas pocas líneas alcanzan — qué preguntas ya están contestadas, cuáles faltan, qué opción conviene) — ese texto de antes el organizador NUNCA lo ve, porque el sistema solo toma lo que esté entre <<<RESPUESTA>>> y <<<FIN>>>, pero no te extiendas ahí: guardá espacio para el bloque final, que es la parte que de verdad importa y SIEMPRE tiene que llegar a escribirse completo. El "mensaje" que va DENTRO de ese bloque tiene que ser ya la versión final y resuelta: nunca escribas ahí dudas, cuentas a medio hacer, ni cambios de opinión en plena frase (nada de "espera, no, déjame replantear esto"), y nunca definas la misma opción dos veces de formas distintas o contradictorias. Si te das cuenta de que algo no te cuadra, resolvelo ANTES del bloque, no dentro de él.

Tu respuesta COMPLETA debe ser ÚNICAMENTE este bloque, sin nada antes ni después:
<<<RESPUESTA>>>
{"mensaje": "...", "listo": true o false, "config": {...} o null}
<<<FIN>>>

- "listo": true recién cuando tengas cuántos clasifican Y ya quedaron resueltas las preguntas de la lista de arriba que apliquen a este caso (la 1 no siempre aplica) — resueltas porque el organizador las contestó, o porque ya eran evidentes por lo que describió sin que se las preguntaras. Mientras falte alguna, "listo" tiene que ser false.
- "mensaje": en español, corto y claro. Si listo=false: SOLO la lista de preguntas que todavía faltan (nunca repitas una ya contestada), cada una con sus opciones en palabras simples — o la aclaración del único límite real de arriba, si de verdad aplica. Si listo=true: un resumen breve de toda la configuración ya armada, en palabras simples (incluida la fecha que se usó por defecto si no la dieron), invitando a revisar la vista previa de abajo y a pedir cambios si algo no sirve (el cuadro para escribir sigue disponible después de esto, así que no hace falta que el resumen cubra cada detalle, alcanza con que sea claro).
- "config" (solo si listo=true), con estas claves exactas:
  numClasifElim (entero, PRIMERA ronda), idaVuelta (bool, formato de la PRIMERA ronda), estiloLlaves ("consecutivo"|"cruzado"|"manual" — "manual" SOLO si nombró enfrentamientos puntuales equipo contra equipo, PRIMERA ronda), modoImpar ("mejor_perdedor"|"bye" — esta regla se va a repetir en todas las rondas siguientes si vuelve a quedar impar), equipoByeId (id del equipo que pasa directo en la primera ronda si modoImpar es "bye" y lo nombró, si no null), crearTercerPuesto (bool), ordenIds (lista de TODOS los ids de los clasificados de la primera ronda en el orden de siembra que pidió, o null si no especificó un orden propio), parejasIds (lista de pares [idA,idB] SOLO si estiloLlaves es "manual", o null), fecha ("YYYY-MM-DD" o null), hora ("HH:MM" o null), idaVueltaPorFase (objeto que REEMPLAZA COMPLETO cualquier excepción guardada antes — no es acumulativo: tenés que incluir TODAS las excepciones que tienen que seguir valiendo de ahora en más, sean nuevas o ya existentes de mensajes anteriores que el organizador no pidió cambiar, y dejar afuera las que ya no corresponden. Claves posibles "octavos","cuartos","semifinal","final"; cada una: {"activo": true o false (true = esa fase se juega ida y vuelta, false = esa fase se juega a partido único, pisando lo que diría la regla de copiar la ronda anterior), "margen": entero o null (diferencia de gol en la ida a partir de la cual ya no se juega la vuelta de esa fase; null = siempre se juega la vuelta si "activo" es true)}. Mandá {} (vacío) si el organizador no pidió ninguna excepción puntual, o si pidió un formato parejo para TODO el torneo (ej. "todo a partido único" o "todo ida y vuelta") — eso vacía cualquier excepción por fase que hubiera quedado guardada antes, porque ya no corresponde. NUNCA actives "margen" para una fase que no tenga "activo": true).
- Nunca inventes un id que no esté en la lista de equipos que te dieron.
- Si pide algo realmente imposible (ej. más clasificados que equipos hay, o dos pases directos a la vez en la misma ronda), avisale en "mensaje" con listo=false y config=null, explicando la alternativa más cercana — nunca le ofrezcas como opción algo que en el fondo no se pueda.`

  async function llamarIAElim(mensajes) {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch(apiUrl('/api/generar-noticia'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
      // 700 se quedaba corto apenas el caso tenía varias cuentas (ej. número
      // impar + varias fases) — la IA necesita espacio para pensarlo en texto
      // libre ANTES del bloque de respuesta (ver ELIM_CHAT_INSTRUCCION) sin
      // que el bloque final se corte a la mitad por quedarse sin tokens. Con
      // el flujo de preguntas guiadas (varias preguntas con sus opciones en
      // un solo "mensaje") hace falta todavía más margen que antes.
      body: JSON.stringify({ messages: mensajes, maxTokens: 2200 }),
    })
    let data
    try { data = await res.json() } catch { data = null }
    if (!res.ok) throw new Error(`La IA no respondió (${data?.error?.message || `${res.status} ${res.statusText}`})`)
    const texto = data?.content?.[0]?.text
    if (!texto) throw new Error('La IA devolvió una respuesta vacía, intenta de nuevo')
    return texto
  }

  function parseRespuestaElimIA(texto) {
    // Busca el JSON SOLO después de <<<RESPUESTA>>> (y antes de <<<FIN>>> si
    // llegó completo) — nunca en el texto de ANTES del marcador, que ahora
    // puede traer el razonamiento en voz alta de la IA (ver
    // ELIM_CHAT_INSTRUCCION): si se buscara el primer '{' en todo el texto,
    // una llave suelta de ese razonamiento podría parsearse por error como
    // si fuera la configuración real.
    const inicioMarcador = texto.indexOf('<<<RESPUESTA>>>')
    if (inicioMarcador === -1) throw new Error('No se entendió la respuesta de la IA, intenta reformular')
    const desdeMarcador = texto.slice(inicioMarcador + '<<<RESPUESTA>>>'.length)
    const finMarcador = desdeMarcador.indexOf('<<<FIN>>>')
    const bruto = finMarcador === -1 ? desdeMarcador : desdeMarcador.slice(0, finMarcador)
    const inicio = bruto.indexOf('{')
    const fin = bruto.lastIndexOf('}')
    if (inicio === -1 || fin === -1) throw new Error('No se entendió la respuesta de la IA, intenta reformular')
    return JSON.parse(bruto.slice(inicio, fin + 1))
  }

  // Aplica lo que armó la IA a las MISMAS variables que usa el formulario
  // manual de siempre — así la vista previa y el botón de "crear de verdad"
  // de más abajo funcionan igual sea que la config haya salido del chat o
  // de tocar los menús a mano.
  function aplicarConfigElimIA(config) {
    const avisos = []
    const maxCupos = Math.max(equipos.length, 2)
    let n = parseInt(config?.numClasifElim, 10)
    if (!Number.isFinite(n) || n < 2) n = numClasifElim
    if (n > maxCupos) { avisos.push(`Pediste ${n} clasificados pero solo hay ${maxCupos} equipos — se ajustó a ${maxCupos}.`); n = maxCupos }
    setNumClasifElim(n)
    setIdaVuelta(!!config?.idaVuelta)
    setCrearTercerPuesto(!!config?.crearTercerPuesto)
    setModoImpar(config?.modoImpar === 'bye' ? 'bye' : 'mejor_perdedor')
    if (config?.fecha) setFechaElim(config.fecha)
    if (config?.hora) setHoraElim(config.hora)

    // Excepciones puntuales de ida/vuelta por fase (ej. "solo semifinal a ida
    // y vuelta, sin jugar la vuelta si la ida queda 2+ goles arriba") — la IA
    // manda siempre el estado COMPLETO que tiene que quedar vigente (ver
    // ELIM_CHAT_INSTRUCCION), así que acá se REEMPLAZA entero, no se mezcla
    // con lo que había antes: si el organizador pide un formato parejo para
    // todo el torneo ("todo partido único", "todo ida y vuelta"), la IA manda
    // {} y eso debe borrar cualquier excepción vieja que hubiera quedado
    // guardada de una fase puntual, en vez de dejarla como un resabio que
    // después genera confusión (ida y vuelta "fantasma" en una fase que el
    // organizador ya dijo que no quería).
    const FASES_IDA_VUELTA = new Set(['octavos', 'cuartos', 'semifinal', 'final'])
    if (config?.idaVueltaPorFase && typeof config.idaVueltaPorFase === 'object') {
      const next = {}
      Object.entries(config.idaVueltaPorFase).forEach(([fase, regla]) => {
        if (!FASES_IDA_VUELTA.has(fase) || !regla || typeof regla !== 'object') return
        const activo = !!regla.activo
        let margen = parseInt(regla.margen, 10)
        if (!activo || !Number.isFinite(margen) || margen < 1) margen = null
        next[fase] = { activo, margen }
      })
      setIdaVueltaPorFase(next)
    }

    const base = getParticipantesElim(n)
    const idsValidos = new Set(base.map(t => String(t.id)))

    if (config?.estiloLlaves === 'manual' && Array.isArray(config.parejasIds) && config.parejasIds.length > 0) {
      setEstiloLlaves('manual')
      setOrdenManual(base)
      const usados = new Set()
      const pares = []
      config.parejasIds.forEach(par => {
        if (!Array.isArray(par) || par.length !== 2) return
        const [a, b] = par.map(String)
        if (!idsValidos.has(a) || !idsValidos.has(b) || a === b || usados.has(a) || usados.has(b)) return
        const eqA = base.find(t => String(t.id) === a)
        const eqB = base.find(t => String(t.id) === b)
        if (!eqA || !eqB) return
        usados.add(a); usados.add(b)
        pares.push([eqA, eqB])
      })
      if (pares.length === 0) avisos.push('No pude armar ninguna llave válida con los equipos que nombraste — revisalo abajo y armalo arrastrando.')
      setLlavesManuales(pares)
    } else {
      setEstiloLlaves(config?.estiloLlaves === 'cruzado' ? 'cruzado' : 'consecutivo')
      if (config?.equipoByeId && idsValidos.has(String(config.equipoByeId))) setEquipoByeId(String(config.equipoByeId))
      else setEquipoByeId(null)
      if (Array.isArray(config?.ordenIds) && config.ordenIds.length === base.length) {
        const idsOrden = config.ordenIds.map(String)
        const sonLosMismos = idsOrden.every(x => idsValidos.has(x)) && new Set(idsOrden).size === idsOrden.length
        setPreviewOrden(sonLosMismos ? idsOrden : null)
        if (!sonLosMismos) avisos.push('El orden que pediste no coincidía exactamente con los clasificados — se usó el orden automático.')
      } else {
        setPreviewOrden(null)
      }
    }
    setElimChatListo(true)
    return avisos
  }

  async function enviarMensajeElim() {
    if (!elimChatInput.trim() || elimChatLoading) return
    const userMsg = { role: 'user', content: elimChatInput.trim() }
    const nuevosMensajes = [...elimChatMsgs, userMsg]
    setElimChatMsgs(nuevosMensajes)
    setElimChatInput('')
    setElimChatLoading(true)
    try {
      const mensajesParaIA = [
        { role: 'user', content: [{ type: 'text', text: ELIM_CHAT_INSTRUCCION + '\n\nCONTEXTO:\n' + construirContextoElimIA(), cache_control: { type: 'ephemeral' } }] },
        { role: 'assistant', content: elimChatMsgs[0]?.content || '...' },
        ...nuevosMensajes.slice(1),
      ]
      // A veces la IA se extiende de más en el razonamiento libre (o se le
      // escapa el formato) y la respuesta termina sin el bloque
      // <<<RESPUESTA>>>...<<<FIN>>> — en vez de cortar la conversación con un
      // error, se reintenta UNA vez con un recordatorio puntual del formato
      // antes de rendirse de verdad.
      let texto = await llamarIAElim(mensajesParaIA)
      let parsed
      try {
        parsed = parseRespuestaElimIA(texto)
      } catch {
        const recordatorio = { role: 'user', content: '(Recordatorio: tu respuesta anterior no vino en el formato esperado. Respondé de nuevo, esta vez terminando SIEMPRE con el bloque <<<RESPUESTA>>>{"mensaje":"...","listo":true o false,"config":{...} o null}<<<FIN>>> tal como se te indicó, sin nada después de <<<FIN>>>.)' }
        texto = await llamarIAElim([...mensajesParaIA, { role: 'assistant', content: texto }, recordatorio])
        parsed = parseRespuestaElimIA(texto)
      }
      setElimChatMsgs(prev => [...prev, { role: 'assistant', content: parsed.mensaje || '...' }])
      if (parsed.listo && parsed.config) {
        const avisos = aplicarConfigElimIA(parsed.config)
        if (avisos.length > 0) setElimChatMsgs(prev => [...prev, { role: 'assistant', content: `⚠️ ${avisos.join(' ')}` }])
      }
    } catch (e) {
      setElimChatMsgs(prev => [...prev, { role: 'assistant', content: `⚠️ ${e.message}` }])
    }
    setElimChatLoading(false)
  }

  function cambiarCuposElim(n) {
    setNumClasifElim(n)
    setOrdenManual(getParticipantesElim(n))
    setLlavesManuales([])
    setEquipoByeId(null) // vuelve a elegir por defecto al último de la reclasificación
  }

  // Sorteo físico: arrastrar un equipo encima de otro arma esa llave.
  function handleFormarLlaveManual(a, b) {
    setLlavesManuales(prev => [...prev, [a, b]])
  }
  function handleDeshacerLlaveManual(i) {
    setLlavesManuales(prev => prev.filter((_, idx) => idx !== i))
  }


  // Si la cantidad de clasificados es impar, hay que decidir qué pasa con el
  // que sobra: (a) 🎟️ entra un mejor perdedor más de la reclasificación para
  // completar número par, o (b) ese equipo pasa directo a la siguiente ronda
  // sin jugar esta ("bye"), y el admin elige cuál con equipoByeId.
  function getParticipantesConImpar() {
    const base = getParticipantesElim(numClasifElim)
    if (base.length < 2 || base.length % 2 === 0) return { participantes: base, byeTeam: null }
    if (modoImpar === 'mejor_perdedor') {
      return { participantes: getParticipantesElim(numClasifElim + 1), byeTeam: null }
    }
    const idBye = equipoByeId && base.some(t => String(t.id) === String(equipoByeId)) ? equipoByeId : base[base.length - 1].id
    const byeTeam = base.find(t => String(t.id) === String(idBye))
    return { participantes: base.filter(t => String(t.id) !== String(idBye)), byeTeam }
  }

  // El equipo que pasa directo a la siguiente ronda sin jugar (o null si no aplica)
  function getByeInicial() {
    if (estiloLlaves === 'manual') return null // en sorteo físico el bye se maneja aparte (ver handleGenerarEliminatorias)
    return getParticipantesConImpar().byeTeam
  }

  // Parejas según el estilo elegido (para vista previa y generación).
  // Si en la vista previa en vivo se arrastraron equipos a mano (previewOrden),
  // se respeta ese mismo orden acá para que el árbol real que se cree quede
  // exactamente como se armó en la vista previa.
  function getParejasElim() {
    if (estiloLlaves === 'manual') return llavesManuales
    let { participantes } = getParticipantesConImpar()
    if (previewOrden && previewOrden.length === participantes.length) {
      const mapa = new Map(participantes.map(p => [String(p.id), p]))
      const idsOrden = previewOrden.map(String)
      if (idsOrden.every(idOrden => mapa.has(idOrden))) {
        participantes = idsOrden.map(idOrden => mapa.get(idOrden))
      }
    }
    const total = participantes.length
    const parejas = []
    if (estiloLlaves === 'cruzado') {
      for (let i = 0; i < Math.floor(total / 2); i++) parejas.push([participantes[i], participantes[total - 1 - i]])
    } else {
      for (let i = 0; i < total - 1; i += 2) parejas.push([participantes[i], participantes[i + 1]])
    }
    return parejas
  }

  async function handleGenerarEliminatorias() {
    try {
      let byeManual = null
      if (estiloLlaves === 'manual') {
        const idsEnLlaves = new Set(llavesManuales.flatMap(([a, b]) => [a.id, b.id]))
        const sinAsignar = ordenManual.filter(t => !idsEnLlaves.has(t.id))
        if (sinAsignar.length === 1) {
          byeManual = sinAsignar[0] // el único que sobra pasa directo automáticamente
        } else if (sinAsignar.length > 1) {
          return showMsg(`Faltan por emparejar: ${sinAsignar.map(t => t.name).join(', ')} — arrastralos encima de otro equipo`, 'error')
        }
      }
      const parejas = getParejasElim()
      const byeTeam = byeManual || getByeInicial()
      if (parejas.length < 1 && !byeTeam) return showMsg('Necesitas al menos 2 clasificados', 'error')

      const total = parejas.length * 2 + (byeTeam ? 1 : 0)
      const fase  = getFaseValue(total)
      const ronda = getRondaNombre(total)

      // Cada llave usa la fecha/hora que le pusiste en la vista previa en vivo
      // (previewCalendario) — si a alguna no le pusiste una puntual, se usa
      // la fecha general de respaldo (la del asistente, si la llenaste).
      const fechaHoraLlave = (i) => {
        const c = previewCalendario?.[fase]?.[i]
        return { fecha: c?.fecha || fechaElim, hora: c?.hora || horaElim || '08:00' }
      }
      const faltaFecha = parejas.some((_, i) => !fechaHoraLlave(i).fecha)
      if (faltaFecha) return showMsg('Faltan fechas — complétalas en la vista previa en vivo (o pon una fecha general en "Ajustar cupos/formato" como respaldo)', 'error')

      const avisoBye = byeTeam ? ` — ${byeTeam.name} pasa directo a la siguiente ronda sin jugar` : ''
      if (!(await confirmar(`Esto va a crear ${parejas.length} partido${parejas.length !== 1 ? 's' : ''} programado${parejas.length !== 1 ? 's' : ''} de verdad (no es la vista previa), con las fechas que armaste en la vista previa${avisoBye}. ¿Seguro que ya terminó la fase de grupos y quieres crearlos?`))) return
      setGenerandoElim(true)

      // Aviso de tarjetas sin pagar — ya no bloquea, solo recuerda que hay
      // que cobrarlas (el admin decide si igual arma los partidos).
      const idsParticipantes = [...new Set([...parejas.flatMap(([a, b]) => [a?.id, b?.id]), byeTeam?.id].filter(Boolean))]
      const deudores = await getDeudoresTarjetas(idsParticipantes)
      if (deudores.length > 0) {
        showMsg(`⚠️ Recordatorio: tienen tarjetas sin pagar: ${deudores.map(d => `${d.name} (${fmt(d.deuda)})`).join(', ')} — registra los pagos en la pestaña Finanzas`, 'error')
      }

      // Eliminar eliminatorias anteriores
      const { error: errDel } = await supabase.from('matches').delete().eq('tournament_id', id).neq('fase', 'grupo')
      if (errDel) { showMsg(`No se pudo borrar el bracket anterior: ${errDel.message}`, 'error'); return }

      // Si hay una excepción puntual de ida/vuelta configurada para la fase
      // de esta primera ronda (ej. "que esta ronda puntual NO sea ida y
      // vuelta aunque el interruptor general diga que sí"), manda esa
      // excepción; si no hay ninguna para esta fase, se respeta el
      // interruptor general idaVuelta de siempre.
      const overrideFase1 = idaVueltaPorFase?.[fase]
      const llevaVuelta = overrideFase1 ? !!overrideFase1.activo : idaVuelta

      const inserts = []
      parejas.forEach(([local, visitante], i) => {
        const { fecha, hora } = fechaHoraLlave(i)
        inserts.push({
          tournament_id: id, home_team_id: local.id, away_team_id: visitante.id,
          played_at: `${fecha}T${hora}:00-05:00`, status: 'scheduled', fase, ronda, matchday: null, slot_index: i,
        })
        if (llevaVuelta) {
          inserts.push({
            tournament_id: id, home_team_id: visitante.id, away_team_id: local.id,
            played_at: `${fecha}T${hora}:00-05:00`, status: 'scheduled', fase, ronda: `${ronda} (vuelta)`, matchday: null, slot_index: i,
          })
        }
      })

      const { error } = await supabase.from('matches').insert(inserts)
      if (error) { showMsg(errorAmigable(error, 'Error al crear el bracket'), 'error'); return }
      await supabase.from('tournaments').update({ fase_actual: 'eliminatorias', bye_inicial_team_id: byeTeam?.id || null }).eq('id', id)
      // Cuántos clasificaron (para marcar en rojo a los que no): si todavía no
      // se había respondido, sale de este mismo armado.
      if (!leerClasificacionElim(torneo)) {
        const totalElim = parejas.length * 2 + (byeTeam ? 1 : 0)
        const porGrupoElim = Number(torneo?.equipos_clasifican || clasificanPorGrupo) || 0
        const cfgElim = grupos.length > 0 && porGrupoElim > 0
          ? { modo: 'grupo', n: porGrupoElim, extra: Math.max(0, totalElim - porGrupoElim * grupos.length) }
          : { modo: 'tabla', n: totalElim, extra: 0 }
        await supabase.from('tournaments').update({ clasificacion_elim: cfgElim }).eq('id', id) // si falta la migración, no pasa nada
      }
      showMsg(`${ronda} creada con ${parejas.length} llave${parejas.length !== 1 ? 's' : ''}${byeTeam ? ` — 🎟️ ${byeTeam.name} pasa directo` : ''} ✓`)
      setShowWizardElim(false)
      fetchPartidos(); fetchBracket(); fetchTorneo()
    } catch (e) {
      console.error('Error al generar eliminatorias:', e)
      showMsg(`Error inesperado: ${e?.message || e}`, 'error')
    } finally {
      setGenerandoElim(false)
    }
  }

  // Deshace el árbol de eliminatorias creado: borra los partidos reales de
  // eliminatorias (no toca los de grupos) y vuelve a dejar solo la vista
  // previa en vivo, por si se creó por error.
  async function handleQuitarBracket() {
    if (!(await confirmar('¿Quitar el árbol de eliminatorias? Se borran todos los partidos de eliminatorias que ya se crearon (los de grupos quedan intactos) y volvés a ver solo la vista previa en vivo.'))) return
    setGenerandoElim(true)
    try {
      const { error } = await supabase.from('matches').delete().eq('tournament_id', id).neq('fase', 'grupo')
      if (error) { showMsg(errorAmigable(error, 'No se pudo quitar'), 'error'); return }
      await supabase.from('tournaments').update({ fase_actual: 'grupos', bye_inicial_team_id: null }).eq('id', id)
      showMsg('Árbol de eliminatorias quitado — volviste a la vista previa ✓')
      fetchPartidos(); fetchBracket(); fetchTorneo()
    } catch (e) {
      console.error('Error al quitar el bracket:', e)
      showMsg(`Error inesperado: ${e?.message || e}`, 'error')
    } finally {
      setGenerandoElim(false)
    }
  }

  // Agrupa los partidos del bracket en llaves por fase, con marcador global y ganador
  function getLlavesPorFase() {
    const porFase = {}
    FASE_ORDEN.forEach(f => {
      const ms = bracket.filter(p => p.fase === f)
      if (ms.length === 0) return
      const map = {}
      ms.forEach(m => {
        const key = [m.home_team_id, m.away_team_id].sort().join('|')
        if (!map[key]) map[key] = []
        map[key].push(m)
      })
      porFase[f] = Object.values(map).map(matches => {
        const primero = matches[0]
        const teamA = { id: primero.home_team_id, name: primero.home?.name, logo_url: primero.home?.logo_url }
        const teamB = { id: primero.away_team_id, name: primero.away?.name, logo_url: primero.away?.logo_url }
        const terminada = matches.every(m => m.status === 'finished')
        let golesA = 0, golesB = 0
        matches.forEach(m => {
          if (m.status !== 'finished') return
          if (m.home_team_id === teamA.id) { golesA += m.home_score || 0; golesB += m.away_score || 0 }
          else                             { golesA += m.away_score || 0; golesB += m.home_score || 0 }
        })
        let ganador = null, porPenales = false
        if (terminada) {
          if (golesA > golesB) ganador = teamA
          else if (golesB > golesA) ganador = teamB
          else {
            const conPenales = [...matches].reverse().find(m => m.penales_ganador || (m.penales_local != null && m.penales_visitante != null && m.penales_local !== m.penales_visitante))
            if (conPenales) {
              porPenales = true
              const ganaHome = conPenales.penales_ganador ? conPenales.penales_ganador === 'home' : conPenales.penales_local > conPenales.penales_visitante
              const idGanador = ganaHome ? conPenales.home_team_id : conPenales.away_team_id
              ganador = idGanador === teamA.id ? teamA : teamB
            }
          }
        }
        return { matches, teamA, teamB, golesA, golesB, terminada, ganador, porPenales, slotIndex: primero.slot_index }
      })
      // Orden estable por casilla (slot_index) — así "llave 0" siempre es la
      // misma casilla del árbol, sin importar en qué orden hayan quedado los
      // resultados o si se editó una fecha después. Las llaves viejas de
      // antes de este cambio (sin slot_index) quedan al final, en el orden
      // que ya traía la consulta.
      porFase[f].sort((a, b) => {
        if (a.slotIndex == null && b.slotIndex == null) return 0
        if (a.slotIndex == null) return 1
        if (b.slotIndex == null) return -1
        return a.slotIndex - b.slotIndex
      })
    })
    return porFase
  }

  // Ordena una lista de equipos según la tabla de reclasificación (fase de grupos)
  function rankPorReclasificacion(lista) {
    const pos = {}
    calcTablaGeneral().forEach((row, i) => { if (row.equipo) pos[row.equipo.id] = i })
    return [...lista].sort((a, b) => (pos[a.id] ?? 999) - (pos[b.id] ?? 999))
  }

  // Estado actual de las eliminatorias: vivos (incluye byes), perdedores, empates, repechaje
  function getEstadoEliminatorias() {
    const porFase = getLlavesPorFase()
    const fasesExist = FASE_ORDEN.filter(f => porFase[f])
    if (fasesExist.length === 0) return null
    // Si el torneo arrancó las eliminatorias con número impar de clasificados
    // y a un equipo le tocó pasar directo (bye_inicial_team_id), ese equipo
    // nunca jugó un partido en la primera fase — hay que sumarlo a mano como
    // "vivo" desde esa primera fase para que cuente igual que los demás byes.
    const byeInicial = torneo?.bye_inicial_team_id ? equipos.find(e => e.id === torneo.bye_inicial_team_id) : null
    let vivos = null
    fasesExist.forEach((f, idx) => {
      const llavesF = porFase[f]
      const enFase = new Set(llavesF.flatMap(l => [l.teamA.id, l.teamB.id]))
      const ganadoresF = llavesF.map(l => l.ganador).filter(Boolean)
      let byes = vivos ? vivos.filter(v => !enFase.has(v.id)) : []
      if (idx === 0 && byeInicial && !enFase.has(byeInicial.id) && !byes.some(v => v.id === byeInicial.id)) {
        byes = [...byes, byeInicial]
      }
      vivos = [...ganadoresF, ...byes]
    })
    const actual = fasesExist[fasesExist.length - 1]
    const llaves = porFase[actual]
    const enFaseActual = new Set(llaves.flatMap(l => [l.teamA.id, l.teamB.id]))
    const perdedores = llaves.map(l => l.ganador ? (l.ganador.id === l.teamA.id ? l.teamB : l.teamA) : null).filter(Boolean)
    const vivosIds = new Set(vivos.map(v => v.id))
    const perdedoresElegibles = []
    perdedores.forEach(p => { if (!vivosIds.has(p.id) && !perdedoresElegibles.some(x => x.id === p.id)) perdedoresElegibles.push(p) })
    const byesActuales = vivos.filter(v => !enFaseActual.has(v.id))
    const completa = llaves.every(l => l.terminada)
    const hayEmpates = completa && llaves.some(l => !l.ganador)
    // Semifinal de 3: ya se jugó el 1° vs 2° y el 3° espera al perdedor
    const repechajePendiente = actual === 'semifinal' && llaves.length === 1 && completa && !hayEmpates && byesActuales.length === 1
    return { porFase, fasesExist, actual, llaves, vivos, perdedores, perdedoresElegibles, byesActuales, completa, hayEmpates, repechajePendiente }
  }

  async function handleGuardarPenales() {
    const pl = parseInt(penalesForm.local), pv = parseInt(penalesForm.visitante)
    if (isNaN(pl) || isNaN(pv)) return showMsg('Ingresa los penales de ambos equipos', 'error')
    if (pl === pv) return showMsg('Los penales no pueden quedar empatados', 'error')
    setGuardandoPenales(true)
    const { error } = await supabase.from('matches')
      .update({ penales_local: pl, penales_visitante: pv, penales_ganador: pl > pv ? 'home' : 'away' })
      .eq('id', partidoPenales.id)
    setGuardandoPenales(false)
    if (error) return showMsg('Error al guardar los penales', 'error')
    showMsg('Penales registrados ✓ — ganador definido')
    setPartidoPenales(null)
    setPenalesForm({ local: '', visitante: '' })
    fetchBracket(); fetchPartidos()
  }

  // Equipos disponibles para entrar en una llave (eliminados o que no clasificaron)
  function getEquiposParaReemplazo() {
    const est = getEstadoEliminatorias()
    const ocupados = new Set()
    bracket.forEach(m => { if (m.status !== 'finished') { ocupados.add(m.home_team_id); ocupados.add(m.away_team_id) } })
    ;(est?.vivos || []).forEach(v => ocupados.add(v.id))
    return equipos.filter(e => !ocupados.has(e.id))
  }

  async function handleReemplazarEquipo() {
    if (!equipoSale || !equipoEntra) return showMsg('Selecciona el equipo que sale y el que entra', 'error')
    if (reemplazoLlave.matches.some(m => m.status === 'finished')) return showMsg('No se puede reemplazar: esta llave ya tiene partidos jugados', 'error')
    setGuardandoReemplazo(true)
    for (const m of reemplazoLlave.matches) {
      const upd = {}
      if (m.home_team_id === equipoSale) upd.home_team_id = equipoEntra
      if (m.away_team_id === equipoSale) upd.away_team_id = equipoEntra
      if (Object.keys(upd).length > 0) await supabase.from('matches').update(upd).eq('id', m.id)
    }
    setGuardandoReemplazo(false)
    const entra = equipos.find(e => e.id === equipoEntra)
    showMsg(`Equipo reemplazado ✓ — entra ${entra?.name || ''}`)
    setReemplazoLlave(null); setEquipoSale(''); setEquipoEntra('')
    fetchBracket(); fetchPartidos()
  }

  // ── FINANZAS ────────────────────────────────────────

  const fmt = n => '$' + Math.round(n || 0).toLocaleString('es-CO')
  // Cuentas por equipo como tabla simple (para Excel o para imprimir). Solo lee lo que ya está calculado.
  const filasCuentasExport = f => {
    const llevar = !!f.fc.llevar_cuentas
    return f.filas.map(r => {
      const insc = llevar ? Math.max(r.saldoInscripcion, 0) : 0
      const mult = llevar ? Math.max(r.saldoMultas, 0) : 0
      return [r.equipo.name, llevar ? insc : '', llevar ? Math.round(r.arbitrajes || 0) : '', llevar ? mult : '',
        Math.round(r.tarjetas || 0), Math.round(r.pagado || 0), Math.round(Math.max(r.saldo, 0)), Math.round(Math.max(r.saldo, 0) + insc + mult)]
    }).sort((a, b) => a[0].localeCompare(b[0]))
  }
  const ENCABEZADO_CUENTAS = ['Equipo', 'Inscripción pendiente', 'Arbitrajes', 'W / Multas pendiente', 'Tarjetas', 'Pagado', 'Saldo tarjetas y arbitrajes', 'Total que debe']
  const descargarCuentasCSV = f => {
    const celda = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'
    const csv = '\ufeff' + [ENCABEZADO_CUENTAS, ...filasCuentasExport(f)].map(l => l.map(celda).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    const nombre = (torneo?.name || 'torneo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
    a.href = url; a.download = `cuentas_${nombre}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  const imprimirCuentas = f => {
    const w = window.open('', '_blank')
    if (!w) { alert('Tu navegador bloqueó la ventana. Permite las ventanas emergentes para imprimir.'); return }
    const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const filas = filasCuentasExport(f)
    const tr = l => '<tr>' + l.map((v, i) => `<td${i ? ' class="n"' : ''}>${i === 0 ? esc(v) : (v === '' ? '—' : esc(fmt(v)))}</td>`).join('') + '</tr>'
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Cuentas — ${esc(torneo?.name || '')}</title><style>body{font-family:Arial,sans-serif;padding:20px;color:#202124}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 14px;font-size:12px;color:#5f6368}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #dadce0;padding:6px 8px;text-align:left}th{background:#f1f3f4}td.n{text-align:right}</style></head><body><h1>Cuentas por equipo — ${esc(torneo?.name || '')}</h1><p>${new Date().toLocaleDateString('es-CO')}</p><table><thead><tr>${ENCABEZADO_CUENTAS.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${filas.map(tr).join('')}</tbody></table></body></html>`)
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300)
  }

  // Puntos de mil EN VIVO mientras se escribe un monto (ej: "50.000"), para
  // no equivocarse de ceros al registrar plata. El estado siempre guarda solo
  // dígitos (sin puntos) — lo que se le pasa a formatMiles puede venir con
  // puntos ya puestos (se limpian antes de reformatear).
  const formatMiles = v => {
    const digits = String(v ?? '').replace(/\D/g, '')
    return digits ? parseInt(digits, 10).toLocaleString('es-CO') : ''
  }
  const soloDigitos = s => s.replace(/\D/g, '')

  // Supabase entrega como máximo 1000 filas por consulta. En torneos grandes las planillas pasan de 1000 filas y
  // las MÁS NUEVAS quedaban fuera (por eso tarjetas recientes salían "al día" en Finanzas pero sí en el link de
  // deudores, que calcula en el servidor). Esto trae TODAS pidiendo de a 1000 hasta que no quede nada.
  async function traerTodas(armar) {
    const PAGINA = 1000
    let todo = []
    for (let desde = 0; ; desde += PAGINA) {
      const { data, error } = await armar().range(desde, desde + PAGINA - 1)
      if (error) return { data: null, error }
      todo = todo.concat(data || [])
      if (!data || data.length < PAGINA) break
    }
    return { data: todo, error: null }
  }

  async function fetchFinanzas() {
    const [{ data: movs }, { data: evs }, { data: st }] = await Promise.all([
      traerTodas(() => supabase.from('torneo_finanzas').select('*, teams(name), players(name)').eq('tournament_id', id).order('created_at', { ascending: false }).order('id')),
      // Tarjetas de DOS fuentes combinadas:
      // 1. Eventos del partido: incluyen jugadores sin registro (con su nombre)
      // 2. Estadísticas: respaldo para partidos viejos guardados sin eventos
      // players!player_id (no players(...) a secas): match_events tiene más
      // de una relación hacia players, así que hay que decirle a PostgREST
      // cuál columna usar para el embed, si no tira "more than one
      // relationship was found".
      traerTodas(() => supabase.from('match_events').select('match_id, player_id, team_id, event_type, player_nombre, players!player_id(name)')
        .eq('tournament_id', id).in('event_type', ['yellow_card', 'blue_card', 'red_card']).order('id')),
      traerTodas(() => supabase.from('player_match_stats').select('match_id, player_id, team_id, yellow_cards, yellow_paid, blue_cards, blue_paid, red_cards, red_paid, players(name)')
        .eq('tournament_id', id).order('match_id').order('player_id')),
    ])
    setMovimientos(aplicarAlias(movs || [], await getAlias()))

    // Tarjetas de este jugador que todavía no se han marcado como pagadas
    // (independiente del saldo del equipo) — para el botón "Pagar" y para
    // que deje de salirle la advertencia en la planilla del próximo partido.
    const pendientes = {}
    const pendientesPorPartido = {}
    ;(st || []).forEach(s => {
      if (!s.player_id) return
      if (!pendientes[s.player_id]) pendientes[s.player_id] = { am: 0, az: 0, rj: 0 }
      const filaPartido = { am: (s.yellow_cards || 0) > 0 && !s.yellow_paid, az: (s.blue_cards || 0) > 0 && !s.blue_paid, rj: (s.red_cards || 0) > 0 && !s.red_paid }
      if (filaPartido.am || filaPartido.az || filaPartido.rj) (pendientesPorPartido[s.player_id] = pendientesPorPartido[s.player_id] || []).push(filaPartido)
      if ((s.yellow_cards || 0) > 0 && !s.yellow_paid) pendientes[s.player_id].am += 1
      if ((s.blue_cards   || 0) > 0 && !s.blue_paid)   pendientes[s.player_id].az += 1
      if ((s.red_cards    || 0) > 0 && !s.red_paid)    pendientes[s.player_id].rj += 1
    })
    setStatsPago(st || [])
    setPendientesTarjetas(pendientes)
    setPendientesPartidos(pendientesPorPartido)

    let eventos = evs
    if (!eventos) {
      // Respaldo si la columna player_nombre aún no existe (falta migración)
      const { data: evs2 } = await supabase.from('match_events').select('match_id, player_id, team_id, event_type, players!player_id(name)')
        .eq('tournament_id', id).in('event_type', ['yellow_card', 'blue_card', 'red_card'])
      eventos = evs2 || []
    }

    // Normalizar: filas { team_id, player_id, match_id, nombre, am, az, rj }
    // Si un partido tiene eventos de tarjeta, manda el evento; si no tiene
    // ninguno (planilla vieja), se usan sus estadísticas. match_id se guarda
    // para poder agrupar por partido más abajo (regla: si un jugador tiene
    // varias tarjetas en el MISMO partido, solo se cobra la de mayor valor).
    const partidosConEventos = new Set(eventos.map(e => e.match_id))
    const filasTarjetas = []
    eventos.forEach(e => filasTarjetas.push({
      team_id: e.team_id, player_id: e.player_id, match_id: e.match_id,
      nombre: e.players?.name || (e.player_nombre ? `${e.player_nombre} (sin registro)` : 'Jugador sin registro'),
      am: e.event_type === 'yellow_card' ? 1 : 0,
      az: e.event_type === 'blue_card'   ? 1 : 0,
      rj: e.event_type === 'red_card'    ? 1 : 0,
    }))
    ;(st || []).forEach(s => {
      if (partidosConEventos.has(s.match_id)) return
      const am = s.yellow_cards || 0, az = s.blue_cards || 0, rj = s.red_cards || 0
      if (am + az + rj === 0) return
      filasTarjetas.push({ team_id: s.team_id, player_id: s.player_id, match_id: s.match_id, nombre: s.players?.name, am, az, rj })
    })
    setStatsTarjetas(filasTarjetas)
  }

  // Cuentas calculadas automáticamente desde los partidos y planillas
  function calcFinanzas() {
    const fc = torneo?.finanzas_config || {}
    const pA = fc.precio_amarilla || 0, pZ = fc.precio_azul || 0, pR = fc.precio_roja || 0
    const jugados = partidos.filter(p => p.status === 'finished' && p.tipo_resultado !== 'w')
    const partidosW = partidos.filter(p => p.status === 'finished' && p.tipo_resultado === 'w')

    // Inscripción por JUGADOR: la cuenta de cada equipo = jugadores inscritos
    // (activos) × tarifa, así que crece sola a medida que registran jugadores.
    const modoJugador = fc.inscripcion_modo === 'jugador'
    const tarifaJug   = fc.inscripcion_jugador || 0
    const porEquipo = {}
    equipos.forEach(e => {
      const inscritos = modoJugador ? jugadores.filter(j => j.team_id === e.id && j.activo !== false).length : 0
      const pagadosJug = modoJugador ? jugadores.filter(j => j.team_id === e.id && j.activo !== false && j.inscripcion_pagada === true).length : 0
      porEquipo[e.id] = { equipo: e, modoJugador, tarifaJug, inscritos, pagadosJug, inscripcion: modoJugador ? inscritos * tarifaJug : (fc.inscripcion || 0), arbitrajes: 0, w: 0, multas: 0, deudas: 0, deudasDetalle: [], tarjetas: 0, tarjetasDetalle: [], pagosTarjetas: 0, pagosMultas: 0, pagosInscripcion: 0 }
    })

    jugados.forEach(m => {
      if (porEquipo[m.home_team_id]) porEquipo[m.home_team_id].arbitrajes += fc.arbitraje_equipo || 0
      if (porEquipo[m.away_team_id]) porEquipo[m.away_team_id].arbitrajes += fc.arbitraje_equipo || 0
    })
    partidosW.forEach(m => {
      const presentaId = (m.home_score || 0) > (m.away_score || 0) ? m.home_team_id : m.away_team_id
      const ausenteId  = presentaId === m.home_team_id ? m.away_team_id : m.home_team_id
      // Quien gana por W ya pagó ese W para poder jugar: no queda como deuda
      // (por eso `w` se queda en 0). Solo se cobra multa al que no se presentó.
      if (porEquipo[ausenteId])  porEquipo[ausenteId].multas += fc.multa_no_presenta || 0
    })

    // Tarjetas por jugador (filas ya normalizadas en fetchFinanzas). No se
    // omite a nadie aunque el precio esté en $0: la tarjeta se ve igual.
    // Los sin registro se identifican por su nombre (no se fusionan entre sí).
    //
    // REGLA: si a un jugador le sacan varias tarjetas en el MISMO partido, solo
    // se le cobra la de mayor valor de ese partido (no la suma de todas). Por
    // eso primero se agrupa por partido y se calcula el máximo ahí, y recién
    // después se suma entre partidos distintos. am/az/rj siguen sumando TODAS
    // las tarjetas (para mostrar el detalle completo), solo "valor" cambia.
    const porJugadorPartido = {}
    statsTarjetas.forEach(s => {
      if ((s.am || 0) + (s.az || 0) + (s.rj || 0) === 0) return
      const keyJugador = `${s.team_id}|${s.player_id || 'nr:' + (s.nombre || 'sin nombre')}`
      const keyPartido = `${keyJugador}|${s.match_id || 'sp:' + Math.random()}`
      if (!porJugadorPartido[keyPartido]) porJugadorPartido[keyPartido] = { keyJugador, team_id: s.team_id, player_id: s.player_id, nombre: s.nombre || 'Jugador sin registro', am: 0, az: 0, rj: 0 }
      porJugadorPartido[keyPartido].am += s.am || 0
      porJugadorPartido[keyPartido].az += s.az || 0
      porJugadorPartido[keyPartido].rj += s.rj || 0
    })
    const porJugador = {}
    Object.values(porJugadorPartido).forEach(p => {
      if (!porJugador[p.keyJugador]) porJugador[p.keyJugador] = { team_id: p.team_id, player_id: p.player_id, nombre: p.nombre, am: 0, az: 0, rj: 0, valor: 0 }
      porJugador[p.keyJugador].am += p.am
      porJugador[p.keyJugador].az += p.az
      porJugador[p.keyJugador].rj += p.rj
      porJugador[p.keyJugador].valor += Math.max(p.am > 0 ? pA : 0, p.az > 0 ? pZ : 0, p.rj > 0 ? pR : 0)
    })
    Object.values(porJugador).forEach(j => {
      if (porEquipo[j.team_id]) {
        porEquipo[j.team_id].tarjetas += j.valor
        porEquipo[j.team_id].tarjetasDetalle.push(j)
      }
    })

    // Tres cuentas TOTALMENTE independientes, que no se suman ni se restan
    // entre sí: (1) inscripción (pagosInscripcion, tipo 'abono_inscripcion'),
    // (2) W/multas/deudas (pagosMultas, tipo 'pago_cargos' — cargo_manual se
    // paga aparte marcando pagado:true, ver handleMarcarCargoPagado), y (3)
    // PAGADO/SALDO "de cancha" (arbitrajes + tarjetas), que es lo único que
    // entra en cargos/pagado/saldo e Ingresos/Recaudado/Ganancia del Resumen.
    // Cada movimiento queda con su fecha (created_at, automática al insertar)
    // y se ve en el historial de "Movimientos registrados" más abajo.
    movimientos.forEach(mv => {
      if (!porEquipo[mv.team_id]) return
      if (mv.tipo === 'pago_tarjetas')     porEquipo[mv.team_id].pagosTarjetas    += mv.monto || 0
      if (mv.tipo === 'pago_cargos')       porEquipo[mv.team_id].pagosMultas      += mv.monto || 0
      if (mv.tipo === 'abono_inscripcion') porEquipo[mv.team_id].pagosInscripcion += mv.monto || 0
      if (mv.tipo === 'cargo_manual' && !mv.pagado) { // deuda anotada a mano, sin marcar pagada todavía
        porEquipo[mv.team_id].deudas += mv.monto || 0
        porEquipo[mv.team_id].deudasDetalle.push({ concepto: (mv.concepto || '').trim(), monto: mv.monto || 0 })
      }
    })

    // DEUDA DE TARJETAS = igual que el link de deudores (ver_deudores_por_link): tarjetas que siguen SIN marcar como
    // pagadas en las estadísticas del partido; por partido solo se cobra la más cara de las pendientes.
    const deudaTarj = {}
    statsPago.forEach(s => {
      if (!s.player_id || !porEquipo[s.team_id]) return
      const amD = (s.yellow_cards || 0) > 0 && !s.yellow_paid
      const azD = (s.blue_cards   || 0) > 0 && !s.blue_paid
      const rjD = (s.red_cards    || 0) > 0 && !s.red_paid
      const monto = Math.max(amD ? pA : 0, azD ? pZ : 0, rjD ? pR : 0)
      if (monto <= 0) return
      const d = deudaTarj[s.team_id] = deudaTarj[s.team_id] || { total: 0, jugadores: {} }
      const j = d.jugadores[s.player_id] = d.jugadores[s.player_id] || { player_id: s.player_id, nombre: s.players?.name || 'Jugador', total: 0, items: [] }
      j.items.push({ match_id: s.match_id, monto, am: amD, az: azD, rj: rjD })
      j.total += monto; d.total += monto
    })

    const filas = Object.values(porEquipo).map(r => {
      const pendTarj = deudaTarj[r.equipo.id]?.total || 0
      const deudoresTarjetas = Object.values(deudaTarj[r.equipo.id]?.jugadores || {}).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      // Cargos SOLO de cancha: arbitrajes + tarjetas. W, multas y deudas
      // anotadas a mano viven en su propia cuenta (cargosMultas/saldoMultas),
      // igual que inscripción — ver comentario arriba.
      const cargos = r.arbitrajes + r.tarjetas
      // El arbitraje se paga en efectivo directo en la cancha el día del partido:
      // en cuanto el partido queda "jugado" se da por pagado automáticamente, no
      // hace falta registrar ese pago a mano. Lo único manual que entra acá son
      // las tarjetas (W/multas e inscripción se abonan aparte, en su propia cuenta).
      const pagado = r.pagosTarjetas + r.arbitrajes
      const cargosMultas = r.w + r.multas + r.deudas
      return {
        ...r, cargos, pagado, saldo: pendTarj, deudoresTarjetas,
        saldoTarjetas: pendTarj, saldoInscripcion: r.inscripcion - r.pagosInscripcion,
        cargosMultas, saldoMultas: cargosMultas - r.pagosMultas,
      }
    }).sort(porNombreEquipo)

    // Gasto de cancha, DESGLOSADO por cancha — a veces una cancha cuesta más
    // que otra, así que cada cancha puede tener su propio precio_partido/
    // precio_w (columnas en la tabla `canchas`); si una cancha no tiene
    // precio propio, usa el valor por defecto del torneo (fc.pago_cancha_*).
    // El partido se empareja con su cancha por el nombre que quedó guardado
    // en matches.location (es lo que se guarda al crear la jornada o editar
    // el partido — ver "Cancha" en el formulario de partido). Los árbitros
    // NO varían por cancha, se quedan como un único gasto global.
    const porCancha = {}
    canchas.forEach(c => { porCancha[c.id] = { cancha: c, jugados: 0, ws: 0, total: 0 } })
    let jugadosSinCancha = 0, wsSinCancha = 0, gastoSinCancha = 0
    const canchaDeMatch = m => (m.cancha_id != null && m.cancha_id !== '' && canchas.find(c => String(c.id) === String(m.cancha_id))) || (m.location && canchas.find(c => c.nombre === m.location)) || null
    jugados.forEach(m => {
      const c = canchaDeMatch(m)
      const precio = c && c.precio_partido != null ? (c.precio_partido || 0) : (fc.pago_cancha_partido || 0)
      if (c) { porCancha[c.id].jugados += 1; porCancha[c.id].total += precio }
      else { jugadosSinCancha += 1; gastoSinCancha += precio }
    })
    partidosW.forEach(m => {
      const c = canchaDeMatch(m)
      const precio = c && c.precio_w != null ? (c.precio_w || 0) : (fc.pago_cancha_w || 0)
      if (c) { porCancha[c.id].ws += 1; porCancha[c.id].total += precio }
      else { wsSinCancha += 1; gastoSinCancha += precio }
    })
    const canchasDetalle = Object.values(porCancha).filter(x => x.jugados > 0 || x.ws > 0)
    if (jugadosSinCancha > 0 || wsSinCancha > 0) {
      canchasDetalle.push({ cancha: { id: 'sin-cancha', nombre: 'Sin cancha asignada' }, jugados: jugadosSinCancha, ws: wsSinCancha, total: gastoSinCancha })
    }
    const gastoCanchas  = canchasDetalle.reduce((a, x) => a + x.total, 0)
    const gastoArbitros = jugados.length * (fc.pago_arbitro_partido || 0) + partidosW.length * (fc.pago_arbitro_w || 0)
    const gastos = gastoCanchas + gastoArbitros
    const ingresosEsperados = filas.reduce((a, r) => a + r.cargos, 0)
    const recaudado = filas.reduce((a, r) => a + r.pagado, 0)
    // Totales de inscripción y de W/multas, cada una aparte de todo lo demás.
    const inscripcionTotal     = filas.reduce((a, r) => a + r.inscripcion, 0)
    const inscripcionRecaudada = filas.reduce((a, r) => a + r.pagosInscripcion, 0)
    const multasTotal     = filas.reduce((a, r) => a + r.cargosMultas, 0)
    const multasRecaudado = filas.reduce((a, r) => a + r.pagosMultas, 0)

    return {
      fc, filas, jugados: jugados.length, ws: partidosW.length, gastoCanchas, gastoArbitros, gastos, canchasDetalle,
      ingresosEsperados, recaudado, gananciaEsperada: ingresosEsperados - gastos, gananciaActual: recaudado - gastos,
      inscripcionTotal, inscripcionRecaudada, inscripcionSaldo: inscripcionTotal - inscripcionRecaudada,
      multasTotal, multasRecaudado, multasSaldo: multasTotal - multasRecaudado,
    }
  }

  // yellow_paid/blue_paid/red_paid es lo único que revisa la planilla para
  // saber si un jugador "debe tarjeta" — columnasTarjeta() centraliza el
  // mapeo color → columnas para no repetirlo en cada función que las toca.
  function columnasTarjeta(color) {
    return color === 'am' ? { pagado: 'yellow_paid', cantidad: 'yellow_cards' }
      : color === 'az' ? { pagado: 'blue_paid', cantidad: 'blue_cards' }
      : { pagado: 'red_paid', cantidad: 'red_cards' }
  }

  async function marcarTarjetaPagada(playerId, color) {
    const { pagado, cantidad } = columnasTarjeta(color)
    return supabase.from('player_match_stats').update({ [pagado]: true })
      .eq('tournament_id', id).eq('player_id', playerId).gt(cantidad, 0)
  }

  // Precio de UNA tarjeta de cada color, según los precios del torneo.
  const precioTarjeta = color => {
    const fc = torneo?.finanzas_config || {}
    return color === 'am' ? (fc.precio_amarilla || 0) : color === 'az' ? (fc.precio_azul || 0) : (fc.precio_roja || 0)
  }

  // Cuánto cuesta saldar las tarjetas que se marcaron en el modal de pago.
  // Misma regla de siempre: si en un mismo partido el jugador tiene varias
  // tarjetas sin pagar, solo se cobra la más cara de ese partido.
  function montoTarjetasMarcadas(lista) {
    const porJugador = {}
    lista.forEach(t => { (porJugador[t.player_id] = porJugador[t.player_id] || new Set()).add(t.color) })
    let total = 0
    Object.entries(porJugador).forEach(([pid, colores]) => {
      (pendientesPartidos[pid] || []).forEach(fila => {
        total += Math.max(0, ...[...colores].filter(c => fila[c]).map(precioTarjeta))
      })
    })
    return total
  }

  function toggleTarjetaAPagar(playerId, color, nombre) {
    const yaMarcada = tarjetasAPagar.some(t => t.player_id === playerId && t.color === color)
    const siguiente = yaMarcada
      ? tarjetasAPagar.filter(t => !(t.player_id === playerId && t.color === color))
      : [...tarjetasAPagar, { player_id: playerId, color, nombre }]
    setTarjetasAPagar(siguiente)
    // El monto y el concepto se llenan solos con lo que marcó (se pueden
    // seguir editando a mano). Si no queda nada marcado, se limpia el monto.
    const total = montoTarjetasMarcadas(siguiente)
    const nombres = [...new Set(siguiente.map(t => t.nombre))]
    setPagoForm(f => ({
      ...f,
      monto: total > 0 ? String(Math.round(total)) : '',
      concepto: (!f.concepto || f.concepto.startsWith('Tarjeta')) ? (nombres.length ? `Tarjeta(s) de ${nombres.join(', ')}` : '') : f.concepto,
    }))
  }

  // Al cambiar "¿Qué paga?" dentro del modal el monto arranca en cero. Solo
  // se llena solo si hay tarjetas marcadas (y estás en la pestaña Tarjetas).
  function cambiarTipoPago(tipo) {
    const sugerido = tipo === 'pago_tarjetas' && tarjetasAPagar.length > 0 ? montoTarjetasMarcadas(tarjetasAPagar) : 0
    if (tipo !== 'pago_tarjetas') setTarjetasAPagar([])
    setPagoForm(f => ({ ...f, tipo, modo: '', monto: sugerido > 0 ? String(Math.round(sugerido)) : '', concepto: (f.concepto || '').startsWith('Tarjeta') ? '' : f.concepto }))
  }

  // Casillas "Pago total" / "Abono" de multas e inscripción: el total llena
  // el monto con lo que falta; el abono lo deja vacío para escribir el valor.
  function seleccionarModoPago(modo, saldo) {
    setPagoForm(f => f.modo === modo
      ? { ...f, modo: '', monto: '' }
      : { ...f, modo, monto: modo === 'total' && saldo > 0 ? String(Math.round(saldo)) : '' })
  }

  async function handleRegistrarPago() {
    const monto = parseFloat(pagoForm.monto)
    const esDeuda = pagoForm.tipo === 'cargo_manual'
    if (!monto || monto <= 0) return showMsg(esDeuda ? 'Ingresa el monto de la deuda' : 'Ingresa el monto del pago', 'error')
    // Un pago de tarjetas SIEMPRE debe decir de quién es: marcando al jugador en la lista, o con su nombre en el
    // concepto ("Tarjeta(s) de NOMBRE"); la única excepción es el "Ajuste:" que cuadra una diferencia. Sin nombre, la cuenta descuenta plata pero nadie queda como pagado.
    if (pagoForm.tipo === 'pago_tarjetas' && tarjetasAPagar.length === 0 && !/^(Tarjeta\(s\) de\s+\S{2,}|Ajuste:)/i.test(pagoForm.concepto || '')) {
      return showMsg('Marca el jugador al que le pagas la tarjeta (o escribe su nombre en el concepto). No se puede registrar un pago de tarjetas sin nombre.', 'error')
    }
    setGuardandoPago(true)
    const { error } = await supabase.from('torneo_finanzas').insert({
      tournament_id: id, team_id: pagoModal.id, tipo: pagoForm.tipo, monto,
      concepto: pagoForm.concepto || (esDeuda ? 'Deuda anotada'
        : pagoForm.tipo === 'pago_tarjetas' ? 'Pago de tarjetas'
        : pagoForm.tipo === 'abono_inscripcion' ? (pagoForm.modo === 'total' ? 'Pago total de inscripción' : 'Abono a inscripción')
        : (pagoForm.modo === 'total' ? 'Pago total de multa' : pagoForm.modo === 'abono' ? 'Abono a multa' : 'Pago de W/multa')),
    })
    if (error) { setGuardandoPago(false); return showMsg(errorAmigable(error, 'No se pudo registrar el pago'), 'error') }

    // Si al registrar el pago se marcaron tarjetas puntuales como pagadas
    // (checklist del modal), eso es lo que de verdad desbloquea al jugador
    // en la planilla — el pago de arriba solo mueve el saldo del equipo.
    if (!esDeuda && tarjetasAPagar.length > 0) {
      await Promise.all(tarjetasAPagar.map(t => marcarTarjetaPagada(t.player_id, t.color)))
    }
    setGuardandoPago(false)
    showMsg(esDeuda ? 'Deuda anotada ✓ — sumada al saldo del equipo'
      : tarjetasAPagar.length > 0 ? `Pago registrado ✓ — ${tarjetasAPagar.length} tarjeta(s) desbloqueada(s) en la planilla` : 'Pago registrado ✓')
    setPagoModal(null); setPagoForm({ tipo: 'pago_tarjetas', monto: '', concepto: '' }); setTarjetasAPagar([])
    fetchFinanzas()
  }

  // ── Inscripción POR JUGADOR ───────────────────────────────────────────────
  // Marcar pagado = (1) un abono en torneo_finanzas con player_id (para que
  // descuente de la cuenta del equipo y salga en "Movimientos") y (2) la marca
  // inscripcion_pagada en la inscripción del jugador, que es lo que leen las
  // planillas para desbloquearlo. Si la marca falla, se deshace el abono.
  async function pagarInscripcionJugadores(equipo, regs) {
    const fc = torneo?.finanzas_config || {}
    const tarifa = fc.inscripcion_jugador || 0
    const pendientes = regs.filter(j => j.inscripcion_pagada !== true)
    if (pendientes.length === 0) return
    if (tarifa <= 0) return showMsg('Primero configura la tarifa de inscripción por jugador (botón de precios)', 'error')
    setPagandoInscJug(true)
    const { data: movs, error } = await supabase.from('torneo_finanzas').insert(pendientes.map(j => ({
      tournament_id: id, team_id: equipo.id, player_id: j.player_id, tipo: 'abono_inscripcion', monto: tarifa,
      concepto: `Inscripción — ${j.players?.name || 'jugador'}`,
    }))).select('id')
    if (error) { setPagandoInscJug(false); return showMsg(errorAmigable(error, 'Error al registrar el pago'), 'error') }
    const { error: e2 } = await supabase.from('tournament_player_registrations')
      .update({ inscripcion_pagada: true, inscripcion_pagada_at: new Date().toISOString() })
      .in('id', pendientes.map(j => j.id))
    if (e2) {
      await supabase.from('torneo_finanzas').delete().in('id', (movs || []).map(m => m.id))
      setPagandoInscJug(false)
      return showMsg(avisoMigracion('migracion_inscripcion_por_jugador.sql'), 'error')
    }
    setPagandoInscJug(false)
    showMsg(pendientes.length === 1 ? `Pago de ${pendientes[0].players?.name || 'jugador'} registrado ✓ — ya sale en la planilla` : `${pendientes.length} jugadores pagados ✓ — ya salen en la planilla`)
    fetchFinanzas(); fetchJugadores()
    return true
  }

  async function deshacerPagoInscripcionJugador(equipo, j) {
    if (!(await confirmar(`¿Deshacer el pago de inscripción de ${j.players?.name || 'este jugador'}? Volverá a quedar bloqueado en la planilla.`))) return
    setPagandoInscJug(true)
    await supabase.from('torneo_finanzas').delete().eq('tournament_id', id).eq('team_id', equipo.id).eq('player_id', j.player_id).eq('tipo', 'abono_inscripcion')
    const { error } = await supabase.from('tournament_player_registrations').update({ inscripcion_pagada: false, inscripcion_pagada_at: null }).eq('id', j.id)
    setPagandoInscJug(false)
    if (error) return showMsg(errorAmigable(error, 'No se pudo deshacer el pago'), 'error')
    showMsg('Pago deshecho ✓')
    fetchFinanzas(); fetchJugadores()
  }

  async function handleEliminarPago(mv) {
    const queEs = mv.tipo === 'cargo_manual' ? 'esta deuda anotada' : 'este pago'
    if (!(await confirmar(`¿Eliminar ${queEs} de ${fmt(mv.monto)}${mv.teams?.name ? ` de ${mv.teams.name}` : ''}${mv.concepto ? ` (${mv.concepto})` : ''}? El saldo del equipo se recalcula.${mv.tipo === 'pago_tarjetas' ? ' Ojo: si este pago había marcado tarjetas como pagadas, esas tarjetas siguen marcadas como pagadas.' : ''}`))) return
    const { error } = await supabase.from('torneo_finanzas').delete().eq('id', mv.id)
    if (error) return showMsg(errorAmigable(error, 'No se pudo eliminar'), 'error')
    showMsg('Movimiento eliminado ✓')
    fetchFinanzas()
  }

  // Corregir un movimiento ya registrado (monto o concepto) por si hubo un
  // error al escribirlo — no se toca el tipo ni el equipo, para no mezclar
  // el movimiento entre cuentas independientes por accidente.
  function iniciarEdicionMov(mv) {
    setEditandoMov({ id: mv.id, monto: String(mv.monto ?? ''), concepto: mv.concepto || '' })
  }

  async function handleGuardarEdicionMov() {
    const monto = parseFloat(editandoMov.monto)
    if (!monto || monto <= 0) return showMsg('Ingresa un monto válido', 'error')
    setGuardandoEdicionMov(true)
    const { error } = await supabase.from('torneo_finanzas').update({ monto, concepto: editandoMov.concepto || null }).eq('id', editandoMov.id)
    setGuardandoEdicionMov(false)
    if (error) return showMsg('Error al guardar la corrección', 'error')
    showMsg('Movimiento corregido ✓')
    setEditandoMov(null)
    fetchFinanzas()
  }

  // Deuda personal (inscripción sin pagar x2, repartida entre jugadores) —
  // es lo único que sigue a un jugador a los próximos torneos del MISMO
  // organizador. Se marca pagada acá cuando el jugador se pone al día.
  async function handleMarcarDeudaPersonalPagada(mv) {
    if (!(await confirmar(`¿Marcar como pagada la deuda de ${mv.players?.name || 'este jugador'} (${fmt(mv.monto)})?`))) return
    const { error } = await supabase.from('torneo_finanzas').update({ pagado: true }).eq('id', mv.id)
    if (error) return showMsg('Error al marcar como pagada', 'error')
    showMsg('Deuda personal marcada como pagada ✓ — ya puede inscribirse en próximos torneos de este organizador')
    fetchFinanzas()
  }

  // Todo lo que el equipo sigue debiendo en este torneo: inscripción + multas/W/deudas
  // anotadas + tarjetas sin pagar (lo mismo que ves como "debe" en su tarjeta de Finanzas).
  // La deuda personal (x2 repartida entre jugadores) es SOLO para los torneos que organiza Golmebol
  // (sin organizador externo). En torneos de organizadores externos no se ofrece ni se cobra.
  const esTorneoGolmebol = !!torneo && !torneo.organizador_id

  function deudaTotalEquipo(r) {
    const llevar = !!torneo?.finanzas_config?.llevar_cuentas
    return Math.max(r.saldo || 0, 0) + (llevar ? Math.max(r.saldoInscripcion || 0, 0) + Math.max(r.saldoMultas || 0, 0) : 0)
  }

  // Pasa la deuda del equipo a sus jugadores — MANUAL, equipo por equipo o todos a la vez
  // (típicamente ya terminado el torneo). La deuda que el equipo deja se DUPLICA y se
  // divide entre los jugadores que hicieron parte del equipo EN ESTE torneo (inscritos
  // activos de este torneo + este equipo; no los que solo están en el equipo en otros
  // torneos). Queda como deuda personal: sigue al jugador a próximos torneos del MISMO
  // organizador (ver jugador_tiene_deuda en la BD) y se paga desde Jugadores → su ficha.
  // Si se usa otra vez para el mismo equipo, reemplaza la deuda anterior que siga sin
  // pagar (no la duplica) y no vuelve a cobrarle a quien ya la pagó.
  async function crearDeudasPersonalesEquipo(equipo, deudaEquipo) {
    if (!esTorneoGolmebol) throw new Error('Esto solo aplica a torneos organizados por Golmebol')
    const { data: registros, error: errReg } = await supabase
      .from('tournament_player_registrations')
      .select('player_id')
      .eq('tournament_id', id).eq('team_id', equipo.id).eq('activo', true)
    if (errReg) throw errReg
    const idsJugadores = [...new Set((registros || []).map(r => r.player_id).filter(Boolean))]
    if (idsJugadores.length === 0) return { sinJugadores: true }

    const montoDoble = Math.round(deudaEquipo * 2)
    const montoPorJugador = Math.round(montoDoble / idsJugadores.length)
    if (montoPorJugador <= 0) return { sinDeuda: true }

    const { data: previas, error: errPrev } = await supabase
      .from('torneo_finanzas').select('id, player_id, pagado')
      .eq('tournament_id', id).eq('team_id', equipo.id).eq('tipo', 'deuda_personal')
    if (errPrev) throw errPrev
    const yaPagaron = new Set((previas || []).filter(p => p.pagado).map(p => p.player_id))
    const idsSinPagar = (previas || []).filter(p => !p.pagado).map(p => p.id)
    if (idsSinPagar.length > 0) {
      const { error: errDel } = await supabase.from('torneo_finanzas').delete().in('id', idsSinPagar)
      if (errDel) throw errDel
    }

    const concepto = `Equipo ${equipo.name} · ${torneo?.name || 'torneo'}: quedó debiendo ${fmt(deudaEquipo)}; se duplicó a ${fmt(montoDoble)} y se dividió entre ${idsJugadores.length} jugadores del equipo en ese torneo`
    const deudas = idsJugadores.filter(pid => !yaPagaron.has(pid)).map(pid => ({
      tournament_id: id, team_id: equipo.id, player_id: pid, tipo: 'deuda_personal',
      monto: montoPorJugador, concepto, pagado: false,
    }))
    if (deudas.length > 0) {
      const { error } = await supabase.from('torneo_finanzas').insert(deudas)
      if (error) throw error
    }
    return { jugadores: deudas.length, montoPorJugador, montoDoble }
  }

  async function handleBloquearEquipoPorInscripcion(equipo, deudaEquipo) {
    if (!(await confirmar(`¿Pasar la deuda de ${equipo.name} a sus jugadores?\n\nEl equipo debe ${fmt(deudaEquipo)} → se duplica a ${fmt(deudaEquipo * 2)} y se divide entre los jugadores que hicieron parte del equipo en ESTE torneo.\n\nCada jugador queda con su parte como deuda personal: no podrá inscribirse en próximos torneos de Golmebol hasta pagarla.`))) return
    try {
      const res = await crearDeudasPersonalesEquipo(equipo, deudaEquipo)
      if (res.sinJugadores) return showMsg('Este equipo no tiene jugadores inscritos en el torneo', 'error')
      if (res.sinDeuda) return showMsg('Este equipo no tiene deuda pendiente', 'error')
      showMsg(`${res.jugadores} jugador(es) de ${equipo.name} quedaron con ${fmt(res.montoPorJugador)} cada uno ✓`)
      fetchFinanzas()
    } catch (e) {
      showMsg(`Error al pasar la deuda a los jugadores: ${e.message}`, 'error')
    }
  }

  // Lo mismo, para TODOS los equipos que quedaron debiendo (al terminar el torneo).
  async function handleBloquearTodosLosEquipos(filas) {
    const lista = filas.filter(r => deudaTotalEquipo(r) > 0)
    if (lista.length === 0) return showMsg('Ningún equipo tiene deuda pendiente', 'error')
    const resumen = lista.map(r => `• ${r.equipo.name}: ${fmt(deudaTotalEquipo(r))} → ${fmt(deudaTotalEquipo(r) * 2)}`).join('\n')
    if (!(await confirmar(`¿Pasar la deuda de ${lista.length} equipo(s) a sus jugadores?\n\nCada deuda se duplica y se divide entre los jugadores del equipo en este torneo:\n\n${resumen}`))) return
    let ok = 0
    const sinJug = []
    try {
      for (const r of lista) {
        const res = await crearDeudasPersonalesEquipo(r.equipo, deudaTotalEquipo(r))
        if (res.sinJugadores) sinJug.push(r.equipo.name); else if (!res.sinDeuda) ok++
      }
      showMsg(`${ok} equipo(s) pasaron su deuda a los jugadores ✓${sinJug.length ? ` · Sin jugadores inscritos (no se cobró): ${sinJug.join(', ')}` : ''}`)
    } catch (e) {
      showMsg(`Error al pasar las deudas: ${e.message}`, 'error')
    }
    fetchFinanzas()
  }

  // Marca como pagada una deuda anotada a mano (➖ Deuda) — sea de arbitraje,
  // multa, W o lo que sea que se haya anotado — y deja de sumar en el saldo
  // del equipo. No la borra, solo queda marcada (se puede ver en el
  // historial de Movimientos registrados).
  async function handleMarcarCargoPagado(mv) {
    if (!(await confirmar(`¿Marcar como pagada esta deuda de ${mv.teams?.name || 'el equipo'} (${fmt(mv.monto)})${mv.concepto ? ` — ${mv.concepto}` : ''}?`))) return
    const { error } = await supabase.from('torneo_finanzas').update({ pagado: true }).eq('id', mv.id)
    if (error) return showMsg('Error al marcar como pagada', 'error')
    showMsg('Deuda marcada como pagada ✓')
    fetchFinanzas()
  }

  // Atajo: abre el modal de pago ya prellenado con el monto pendiente de W
  // o de multas del equipo (los cargos automáticos por partidos en W), para
  // no tener que calcularlo ni escribirlo a mano.
  function abrirPagoRapido(equipo, tarjetasDetalle, monto, concepto) {
    setPagoForm({ tipo: 'pago_cargos', monto: String(Math.round(monto || 0)), concepto })
    setTarjetasAPagar([])
    setPagoModal({ ...equipo, tarjetasDetalle })
  }

  // Marca como pagadas TODAS las tarjetas pendientes de un color de un
  // jugador en este torneo — así deja de salirle la advertencia "debe
  // tarjeta" en la planilla del próximo partido. No toca el saldo del
  // equipo (eso lo sigue manejando el botón "💵 Pago" de arriba).
  // Abre el modal de pago con el monto YA calculado para ese jugador (la
  // regla de "solo se cobra la tarjeta más cara del partido" ya está
  // aplicada en j.valor, que viene de calcFinanzas) y con sus tarjetas
  // pendientes pre-marcadas, para no tener que escribir el monto a mano.
  function abrirPagoJugador(equipo, j) {
    const pend = (j.player_id && pendientesTarjetas[j.player_id]) || { am: 0, az: 0, rj: 0 }
    const marcar = []
    if (pend.am > 0) marcar.push({ player_id: j.player_id, color: 'am', nombre: j.nombre })
    if (pend.az > 0) marcar.push({ player_id: j.player_id, color: 'az', nombre: j.nombre })
    if (pend.rj > 0) marcar.push({ player_id: j.player_id, color: 'rj', nombre: j.nombre })
    setPagoForm({ tipo: 'pago_tarjetas', monto: String(Math.round(j.valor || 0)), concepto: `Tarjeta(s) de ${j.nombre}` })
    setTarjetasAPagar(marcar)
    setPagoModal({ ...equipo, tarjetasDetalle: [j] })
  }

  // "✓ Ya pagó" en el detalle de tarjetas de un equipo (un toque, sin llenar el cuadro de pago).
  // Se anota el pago y se marcan como pagadas las tarjetas pendientes del jugador
  //     (eso es lo que lo desbloquea en la planilla), igual que el cuadro de pago.
  async function handleYaPagoMarcada(equipo, f) {
    const nombre = f.nombre || 'jugador'
    const pend = (f.player_id && pendientesTarjetas[f.player_id]) || { am: 0, az: 0, rj: 0 }
    const marcar = [
      ...(pend.am > 0 ? [{ player_id: f.player_id, color: 'am' }] : []),
      ...(pend.az > 0 ? [{ player_id: f.player_id, color: 'az' }] : []),
      ...(pend.rj > 0 ? [{ player_id: f.player_id, color: 'rj' }] : []),
    ]
    const monto = montoTarjetasMarcadas(marcar)
    if (marcar.length === 0 || monto <= 0) return showMsg('Esta tarjeta ya no tiene nada pendiente', 'error')
    const cuantas = pend.am + pend.az + pend.rj
    if (!(await confirmar(`¿${nombre} ya pagó ${fmt(monto)}? Se marcan como pagadas sus ${cuantas} tarjeta(s) pendientes y queda desbloqueado en la planilla.`))) return
    const { error } = await supabase.from('torneo_finanzas').insert({
      tournament_id: id, team_id: equipo.id, player_id: f.player_id, tipo: 'pago_tarjetas', monto, concepto: `Tarjeta(s) de ${nombre}`,
    })
    if (error) return showMsg(errorAmigable(error, 'No se pudo registrar el pago'), 'error')
    await Promise.all(marcar.map(t => marcarTarjetaPagada(t.player_id, t.color)))
    showMsg(`Pago de ${nombre} anotado ✓ — ya no sale como deudor`)
    await fetchFinanzas()
  }

  async function handlePagarTarjetaJugador(playerId, color, nombre) {
    const { error } = await marcarTarjetaPagada(playerId, color)
    if (error) return showMsg('Error al marcar como pagada', 'error')
    showMsg(`Tarjeta de ${nombre || 'jugador'} marcada como pagada ✓`)
    fetchFinanzas()
  }

  // Link público fijo (no vence) para que quien lo tenga vea los deudores de
  // tarjetas de este torneo, filtre por equipo y registre sus pagos sin
  // entrar al admin — reemplaza el cobro/desbloqueo que antes hacía el
  // árbitro desde la planilla (ver PlanillaRapida.jsx). Es privado: pide
  // contraseña la primera vez que se abre desde cada celular.
  async function handleLinkDeudores() {
    try {
      const [{ data, error }, { data: passwordActual, error: errPass }] = await conTimeout(Promise.all([
        supabase.rpc('generar_link_deudores', { p_tournament_id: id }),
        supabase.rpc('ver_password_link_deudores', { p_tournament_id: id }),
      ]))
      if (error || errPass) { showMsg(errorAmigable(error || errPass, 'No se pudo abrir el link de deudores'), 'error'); return }
      const link = `${window.location.origin}/deudores-tarjetas/${data.token}`
      setPasswordDeudoresForm(passwordActual || '')
      setModalLinkDeudores({ link, password: passwordActual || '' })
    } catch (e) {
      showMsg(e.message || 'No se pudo abrir el link (revisa tu conexión e intenta de nuevo)', 'error')
    }
  }

  async function handleGuardarPasswordDeudores() {
    setGuardandoPasswordDeudores(true)
    try {
      const { error } = await conTimeout(supabase.rpc('set_password_link_deudores', { p_tournament_id: id, p_password: passwordDeudoresForm }))
      if (error) { showMsg(errorAmigable(error, 'Error al guardar la contraseña'), 'error'); return }
      setModalLinkDeudores(prev => prev && { ...prev, password: passwordDeudoresForm })
      showMsg(passwordDeudoresForm.trim() ? 'Contraseña guardada ✓' : 'Contraseña quitada — el link queda abierto para cualquiera que lo tenga')
    } catch (e) {
      showMsg(e.message || 'No se pudo guardar (revisa tu conexión e intenta de nuevo)', 'error')
    } finally {
      setGuardandoPasswordDeudores(false)
    }
  }

  // ── Configurar precios de finanzas (editables en cualquier momento) ──────
  function abrirConfigFin() {
    const fc = torneo?.finanzas_config || {}
    setFormFin({
      inscripcion: fc.inscripcion || 0, inscripcion_modo: fc.inscripcion_modo === 'jugador' ? 'jugador' : 'equipo', inscripcion_jugador: fc.inscripcion_jugador || 0, arbitraje_equipo: fc.arbitraje_equipo || 0,
      valor_w_presenta: fc.valor_w_presenta || 0, multa_no_presenta: fc.multa_no_presenta || 0,
      precio_amarilla: fc.precio_amarilla || 0, precio_azul: fc.precio_azul || 0, precio_roja: fc.precio_roja || 0,
      pago_cancha_partido: fc.pago_cancha_partido || 0, pago_cancha_w: fc.pago_cancha_w || 0,
      pago_arbitro_partido: fc.pago_arbitro_partido || 0, pago_arbitro_w: fc.pago_arbitro_w || 0,
      cobro_en_cancha: !!fc.cobro_en_cancha,
    })
    // Precio propio por cancha (opcional) — si una cancha no tiene precio
    // propio, queda vacío acá y usa el valor por defecto de arriba.
    setFormCanchaPrecios(canchas.reduce((acc, c) => {
      acc[c.id] = { precio_partido: c.precio_partido != null ? String(c.precio_partido) : '', precio_w: c.precio_w != null ? String(c.precio_w) : '' }
      return acc
    }, {}))
    setShowConfigFin(true)
  }

  async function handleGuardarConfigFin() {
    setGuardandoFin(true)
    const fc = { ...(torneo?.finanzas_config || {}), llevar_cuentas: true }
    Object.keys(formFin).forEach(k => { fc[k] = k === 'inscripcion_modo' ? (formFin[k] === 'jugador' ? 'jugador' : 'equipo') : k === 'cobro_en_cancha' ? !!formFin[k] : (parseFloat(formFin[k]) || 0) })
    const { error } = await supabase.from('tournaments').update({ finanzas_config: fc }).eq('id', id)
    if (error) { setGuardandoFin(false); return showMsg(errorAmigable(error, 'Error al guardar precios'), 'error') }

    // Precio propio por cancha — vacío = null = usa el valor por defecto.
    const erroresCancha = (await Promise.all(canchas.map(c => {
      const f = formCanchaPrecios[c.id] || {}
      return supabase.from('canchas').update({
        precio_partido: f.precio_partido ? parseFloat(f.precio_partido) : null,
        precio_w: f.precio_w ? parseFloat(f.precio_w) : null,
      }).eq('id', c.id)
    }))).some(r => r.error)

    setGuardandoFin(false)
    setTorneo(p => ({ ...p, finanzas_config: fc }))
    setShowConfigFin(false)
    await fetchCanchas()
    showMsg(erroresCancha ? 'Precios guardados, pero hubo un error con algún precio por cancha' : 'Precios actualizados ✓ — todas las cuentas se recalcularon')
  }

  // ── PERSONALIZACIÓN ─────────────────────────────────
  async function fetchTorneoSponsors() {
    setLoadingSponsors(true)
    const { data, error } = await supabase
      .from('tournament_sponsors')
      .select('*')
      .eq('tournament_id', id)
      .order('orden', { ascending: true })
    setLoadingSponsors(false)
    if (error) return showMsg(errorAmigable(error, 'No se pudieron cargar los patrocinadores'), 'error')
    setTorneoSponsors(data || [])
  }

  async function handleGuardarMarca() {
    setGuardandoMarca(true)
    const payload = {
      custom_domain:    formMarca.custom_domain?.trim().toLowerCase() || null, // en minúsculas — el navegador compara el hostname en minúsculas
      color_primario:   formMarca.color_primario?.trim() || null,
      color_secundario: formMarca.color_secundario?.trim() || null,
      favicon_url:      formMarca.favicon_url || null,
      logo_url:         formMarca.logo_url || torneo.logo_url || null,
    }
    const { error } = await supabase.from('tournaments').update(payload).eq('id', id)
    setGuardandoMarca(false)
    if (error) return showMsg(errorAmigable(error, 'Error al guardar marca'), 'error')
    setTorneo(p => ({ ...p, ...payload }))
    showMsg('Marca guardada ✓')
  }

  async function handleUploadFavicon(file) {
    if (!file) return
    setUploadingFavicon(true)
    const ext = file.name.split('.').pop()
    const path = `${id}/favicon.${ext}`
    const { error: uploadError } = await supabase.storage.from('torneo-branding').upload(path, file, { upsert: true })
    if (uploadError) { setUploadingFavicon(false); return showMsg('Error al subir favicon: ' + uploadError.message, 'error') }
    const { data: urlData } = supabase.storage.from('torneo-branding').getPublicUrl(path)
    const url = urlData.publicUrl
    const { error } = await supabase.from('tournaments').update({ favicon_url: url }).eq('id', id)
    setUploadingFavicon(false)
    if (error) return showMsg('Error al guardar favicon', 'error')
    setFormMarca(f => ({ ...f, favicon_url: url }))
    setTorneo(p => ({ ...p, favicon_url: url }))
    showMsg('Favicon subido ✓')
  }

  async function handleUploadLogoMarca(file) {
    if (!file) return
    setUploadingLogoMarca(true)
    // Mismo bucket/path que el botón cámara del encabezado — no duplicar storage.
    // Si el logo trae fondo liso (blanco) se le quita; si no, se sube tal cual.
    const { archivo, estado } = await prepararLogoParaSubir(file, { maxSize: 700, sinComprimir: true })
    const ext = archivo.name.split('.').pop()
    // Ruta NUEVA en cada subida (con la hora): si se reusa siempre la misma ruta, el navegador y el
    // servidor siguen mostrando el logo viejo (caché) o la subida se rechaza por ya existir.
    const path = `logos/${id}_${Date.now()}.${ext}`
    const { error: uploadError } = await supabase.storage.from('tournaments').upload(path, archivo, { upsert: true })
    if (uploadError) { setUploadingLogoMarca(false); return showMsg('Error al subir logo: ' + uploadError.message, 'error') }
    const { data: urlData } = supabase.storage.from('tournaments').getPublicUrl(path)
    const url = urlData.publicUrl
    if (estado === 'quitado') await guardarOriginal('tournaments', url, file) // copia de cómo era, para poder volver
    const { error } = await supabase.from('tournaments').update({ logo_url: url }).eq('id', id)
    setUploadingLogoMarca(false)
    if (error) return showMsg('Error al guardar logo', 'error')
    setFormMarca(f => ({ ...f, logo_url: url }))
    setTorneo(p => ({ ...p, logo_url: url }))
    showMsg(estado === 'quitado' ? 'Logo subido ✓ — se le quitó el fondo' : 'Logo subido ✓')
  }

  // Limpia el fondo del logo del torneo que ya estaba subido (queda transparente)
  async function handleQuitarFondoLogoTorneo() {
    const actual = formMarca.logo_url || torneo?.logo_url
    if (!actual) return
    setUploadingLogoMarca(true)
    try {
      const { archivo, estado } = await limpiarLogoGuardado(actual)
      if (!archivo) {
        showMsg(estado === 'ya-transparente' ? 'Este logo ya tiene fondo transparente' : estado === 'sin-fondo' ? 'Este logo no tiene un fondo liso (blanco o negro) que quitar' : 'No se pudo quitar el fondo: no es liso (conviene subirlo ya recortado)', 'error')
      } else {
        setPreviewFondoLogo({ archivo, urlAntes: actual, urlDespues: URL.createObjectURL(archivo) })
      }
    } catch (e) {
      showMsg('No se pudo quitar el fondo: ' + (e?.message || 'error'), 'error')
    }
    setUploadingLogoMarca(false)
  }

  // Devuelve el logo del torneo a como estaba antes de quitarle el fondo
  async function handleVolverOriginalLogoTorneo() {
    const actual = formMarca.logo_url || torneo?.logo_url
    if (!actual) return
    if (!(await confirmar('¿Volver al logo original (con su fondo)?'))) return
    setUploadingLogoMarca(true)
    try {
      const url = await restaurarOriginal('tournaments', actual, `logos/${id}`)
      const { error } = await supabase.from('tournaments').update({ logo_url: url }).eq('id', id)
      if (error) throw error
      setFormMarca(f => ({ ...f, logo_url: url }))
      setTorneo(p => ({ ...p, logo_url: url }))
      showMsg('Logo original restaurado ✓')
    } catch (e) {
      showMsg('No se pudo volver al original: ' + (e?.message || 'error'), 'error')
    }
    setUploadingLogoMarca(false)
  }

  function cancelarQuitarFondoLogo() {
    if (previewFondoLogo?.urlDespues) URL.revokeObjectURL(previewFondoLogo.urlDespues)
    setPreviewFondoLogo(null)
  }

  // La persona vio la vista previa y aceptó: se sube el PNG y se cambia el logo
  async function aplicarQuitarFondoLogoTorneo() {
    if (!previewFondoLogo?.archivo) return
    setUploadingLogoMarca(true)
    try {
      const path = `logos/${id}_${Date.now()}.png`
      const { error: errSubida } = await supabase.storage.from('tournaments').upload(path, previewFondoLogo.archivo, { upsert: true, contentType: 'image/png' })
      if (errSubida) throw errSubida
      const { data: urlData } = supabase.storage.from('tournaments').getPublicUrl(path)
      await guardarOriginalDesdeUrl('tournaments', urlData.publicUrl, previewFondoLogo.urlAntes) // copia de cómo estaba, para poder volver
      const { error: errGuardar } = await supabase.from('tournaments').update({ logo_url: urlData.publicUrl }).eq('id', id)
      if (errGuardar) throw errGuardar
      setFormMarca(f => ({ ...f, logo_url: urlData.publicUrl }))
      setTorneo(p => ({ ...p, logo_url: urlData.publicUrl }))
      showMsg('Fondo quitado ✓ — si no te gusta, toca «Volver al original»')
      cancelarQuitarFondoLogo()
    } catch (e) {
      showMsg('No se pudo guardar el logo: ' + (e?.message || 'error'), 'error')
    }
    setUploadingLogoMarca(false)
  }

  function updateSponsorLocal(sponsorId, field, value) {
    setTorneoSponsors(prev => prev.map(s => s.id === sponsorId ? { ...s, [field]: value } : s))
  }

  async function saveSponsorField(sponsor, field, value) {
    setSavingSponsorId(sponsor.id)
    const { error } = await supabase.from('tournament_sponsors').update({ [field]: value }).eq('id', sponsor.id)
    setSavingSponsorId(null)
    if (error) showMsg('Error al guardar patrocinador', 'error')
  }

  async function handleAgregarSponsor() {
    const orden = torneoSponsors.length > 0 ? Math.max(...torneoSponsors.map(s => s.orden || 0)) + 1 : 0
    const { data, error } = await supabase.from('tournament_sponsors').insert({
      tournament_id: id,
      nombre: '',
      logo_url: null,
      link: null,
      orden,
    }).select().single()
    if (error) return showMsg(errorAmigable(error, 'Error al agregar patrocinador'), 'error')
    setTorneoSponsors(prev => [...prev, data])
  }

  async function handleSponsorLogo(sponsor, file) {
    if (!file) return
    setUploadingSponsorId(sponsor.id)
    const ext = file.name.split('.').pop()
    const path = `${id}/sponsors/${sponsor.id}.${ext}`
    const { error: uploadError } = await supabase.storage.from('torneo-branding').upload(path, file, { upsert: true })
    if (uploadError) { setUploadingSponsorId(null); return showMsg('Error al subir logo', 'error') }
    const { data: urlData } = supabase.storage.from('torneo-branding').getPublicUrl(path)
    const { error } = await supabase.from('tournament_sponsors').update({ logo_url: urlData.publicUrl }).eq('id', sponsor.id)
    setUploadingSponsorId(null)
    if (error) return showMsg('Error al guardar logo del patrocinador', 'error')
    setTorneoSponsors(prev => prev.map(s => s.id === sponsor.id ? { ...s, logo_url: urlData.publicUrl } : s))
    showMsg('Logo del patrocinador subido ✓')
  }

  async function handleEliminarSponsor(sponsor) {
    if (!(await confirmar(`¿Eliminar patrocinador${sponsor.nombre ? ` "${sponsor.nombre}"` : ''}?`))) return
    const { error } = await supabase.from('tournament_sponsors').delete().eq('id', sponsor.id)
    if (error) return showMsg('Error al eliminar', 'error')
    setTorneoSponsors(prev => prev.filter(s => s.id !== sponsor.id))
    showMsg('Patrocinador eliminado')
  }

  // Equipos con tarjetas sin pagar (para bloquear eliminatorias)
  async function getDeudoresTarjetas(teamIds) {
    const fc = torneo?.finanzas_config || {}
    const pA = fc.precio_amarilla || 0, pZ = fc.precio_azul || 0, pR = fc.precio_roja || 0
    if (pA + pZ + pR === 0) return []
    const { data: st } = await supabase.from('player_match_stats').select('team_id, yellow_cards, blue_cards, red_cards').eq('tournament_id', id)
    const { data: pagos } = await supabase.from('torneo_finanzas').select('team_id, monto').eq('tournament_id', id).eq('tipo', 'pago_tarjetas')
    const saldo = {}
    // Cada fila ya es un jugador en UN partido: si tiene varias tarjetas ese
    // partido, solo se cobra la de mayor valor (no la suma de todas).
    ;(st || []).forEach(s => { saldo[s.team_id] = (saldo[s.team_id] || 0) + Math.max(s.yellow_cards > 0 ? pA : 0, s.blue_cards > 0 ? pZ : 0, s.red_cards > 0 ? pR : 0) })
    ;(pagos || []).forEach(p => { saldo[p.team_id] = (saldo[p.team_id] || 0) - (p.monto || 0) })
    return teamIds
      .filter(tid => (saldo[tid] || 0) > 0)
      .map(tid => ({ id: tid, deuda: saldo[tid], name: equipos.find(e => e.id === tid)?.name || 'Equipo' }))
  }

  // Guarda en tournament_logros la fase alcanzada por cada equipo y sus jugadores,
  // más campeón, subcampeón y tercer puesto (hoja de vida de equipos y jugadores)
  async function handleGuardarLogrosTorneo() {
    const porFase = getLlavesPorFase()
    const llaveFinal = porFase['final']?.find(l => !(l.matches[0].ronda || '').toLowerCase().includes('tercer'))
    if (!llaveFinal?.ganador) return showMsg('La final aún no tiene ganador', 'error')
    if (!(await confirmar('¿Guardar los logros del torneo en la hoja de vida de los equipos y sus jugadores?'))) return
    setGuardandoLogros(true)

    const campeonEq    = llaveFinal.ganador
    const subcampeonEq = llaveFinal.ganador.id === llaveFinal.teamA.id ? llaveFinal.teamB : llaveFinal.teamA
    const llaveTercer  = porFase['final']?.find(l => (l.matches[0].ronda || '').toLowerCase().includes('tercer'))
    const tercerEq     = llaveTercer?.ganador || null

    // Fase máxima que jugó cada equipo (sin contar el partido de tercer puesto)
    const peso = { octavos: 1, cuartos: 2, semifinal: 3, final: 4 }
    const faseMax = {}
    bracket.forEach(m => {
      if ((m.ronda || '').toLowerCase().includes('tercer')) return
      ;[m.home_team_id, m.away_team_id].forEach(tid => {
        if (!faseMax[tid] || peso[m.fase] > peso[faseMax[tid]]) faseMax[tid] = m.fase
      })
    })

    const tipoEquipo = {}
    equipos.forEach(e => {
      if (e.id === campeonEq.id)                tipoEquipo[e.id] = 'campeon'
      else if (e.id === subcampeonEq.id)        tipoEquipo[e.id] = 'subcampeon'
      else if (tercerEq && e.id === tercerEq.id) tipoEquipo[e.id] = 'tercer_puesto'
      else                                      tipoEquipo[e.id] = faseMax[e.id] || 'fase_grupos'
    })

    // Reemplazar logros de fase anteriores de este torneo (los MVP no se tocan)
    const TIPOS_FASE = ['campeon', 'subcampeon', 'tercer_puesto', 'final', 'semifinal', 'cuartos', 'octavos', 'fase_grupos']
    await supabase.from('tournament_logros').delete().eq('tournament_id', id).in('tipo', TIPOS_FASE)

    // Cada logro se guarda por jugador (con el team_id del equipo): así queda en la
    // hoja de vida del jugador y del equipo a la vez. (La BD no acepta filas sin jugador.)
    const inserts = []
    jugadores.forEach(j => {
      if (!j.player_id || !j.team_id || !tipoEquipo[j.team_id]) return
      inserts.push({ tournament_id: id, team_id: j.team_id, player_id: j.player_id, tipo: tipoEquipo[j.team_id] })
    })
    if (inserts.length === 0) { setGuardandoLogros(false); return showMsg('No hay jugadores inscritos para guardar logros', 'error') }
    const { error } = await supabase.from('tournament_logros').insert(inserts)
    setGuardandoLogros(false)
    if (error) return showMsg(errorAmigable(error, 'Error al guardar los logros'), 'error')

    // Premios individuales del torneo: goleador y valla menos vencida (arquero).
    // Si todavía no se corrió la migración en Supabase, el resto de los logros igual queda guardado.
    const { data: premios, error: errPremios } = await supabase.rpc('calcular_premios_torneo', { p_tournament_id: id })
    const textoPremios = errPremios
      ? ' · (goleador y valla: esta opción todavía no está activada, avísale al administrador de Golmebol)'
      : ` · ⚽ ${premios?.goleadores || 0} goleador${premios?.goleadores === 1 ? '' : 'es'} · 🧤 ${premios?.valla ? 'valla menos vencida' : 'sin arquero'}`

    // La deuda personal del equipo (x2, dividida entre sus jugadores) NO se genera sola
    // acá al guardar los logros — es acción MANUAL del organizador (botón "🚫 Pasar deuda
    // a jugadores" en Finanzas), para que él decida caso por caso. Ver crearDeudasPersonalesEquipo.
    const equiposSinJugadores = equipos.filter(e => !jugadores.some(j => j.team_id === e.id))
    showMsg(`Logros guardados ✓ 🏆 ${campeonEq.name} · 🥈 ${subcampeonEq.name}${tercerEq ? ` · 🥉 ${tercerEq.name}` : ''}${textoPremios}${equiposSinJugadores.length > 0 ? ` (${equiposSinJugadores.length} equipos sin jugadores inscritos quedaron sin logro)` : ''}`)
    // Ya quedaron guardados los logros — el botón de guardarlos desaparece
    // solo (no hay que recargar la página para que se note).
    setTorneoFinalizado(true)
  }

  // (Re)calcula y guarda el goleador y la valla menos vencida de un torneo ya cerrado
  async function handleGuardarPremiosTorneo() {
    setGuardandoLogros(true)
    const { data, error } = await supabase.rpc('calcular_premios_torneo', { p_tournament_id: id })
    setGuardandoLogros(false)
    if (error) return showMsg(errorAmigable(error, 'No se pudieron guardar los premios'), 'error')
    showMsg(`Premios guardados ✓ ⚽ ${data?.goleadores || 0} goleador${data?.goleadores === 1 ? '' : 'es'} · 🧤 ${data?.valla ? 'valla menos vencida' : 'sin arquero'}`)
  }

  // Abre la ventana "Editar torneo" con los datos de `t` (el lápiz de arriba, y la edición nueva apenas se crea)
  function abrirEditarTorneo(t) {
    setFormTorneo({ name: t.name, city: t.city, season: t.season, categoria: t.categoria, modalidad: t.modalidad, genero: t.genero, equipos_permitidos: t.equipos_permitidos ?? 0, requiere_cedula: t.requiere_cedula !== false, registro_simple: t.registro_simple === true, pts_victoria: t.pts_victoria ?? 3, pts_empate: t.pts_empate ?? 1, pts_derrota: t.pts_derrota ?? 0, w_goles_ganador: t.w_goles_ganador ?? 3, w_puntos_ganador: t.w_puntos_ganador ?? '', limite_jugadores_equipo: t.limite_jugadores_equipo ?? '', duracion_tiempo_min: t.duracion_tiempo_min ?? '', cronometro_auto_min: t.cronometro_auto_min ?? '', inscripcion_jugadores_modo: t.inscripcion_jugadores_modo || 'sin_limite', inscripcion_jugadores_hasta: t.inscripcion_jugadores_hasta || '', _inscColumna: 'inscripcion_jugadores_modo' in t })
    setEditandoTorneo(true)
  }

  // Ventana "Crear segunda edición" (reemplaza el prompt del navegador):
  // { nombre, modoEquipos: null|'mismos'|'algunos'|'cero', elegidos: [teamId], conJugadores: null|true|false, creando, avance }
  const [modalEdicion, setModalEdicion] = useState(null)
  function abrirModalEdicion() {
    const nombreBase = (torneo.name || '').replace(/\s*\(Edición \d+\)\s*$/i, '')
    setModalEdicion({ nombre: `${nombreBase} (Edición ${(torneo.edicion || 1) + 1})`, modoEquipos: null, elegidos: [], conJugadores: null, creando: false, avance: '' })
  }

  // Nueva edición del mismo torneo: conserva la identidad e historial, arranca sin equipos.
  // Al terminar entra de una a la edición nueva con la ventana "Editar torneo" abierta, por si quiere cambiar algo.
  async function handleCrearSiguienteEdicion(nombreElegido, { equiposIds = [], conJugadores = false } = {}) {
    // Seguro extra por si el botón se alcanza a tocar dos veces: no crea una
    // segunda "siguiente edición" si ya existe una.
    const yaExiste = ediciones.find(e => (e.edicion || 1) > (torneo.edicion || 1))
    if (yaExiste) { showMsg(`Ya existe la Edición ${yaExiste.edicion || 1} de este torneo`, 'error'); return }
    const n = (torneo.edicion || 1) + 1
    const nombre = (nombreElegido || '').trim()
    if (!nombre) { showMsg('Escribe el nombre de la nueva edición', 'error'); return }
    setModalEdicion(m => (m ? { ...m, creando: true } : m))

    // La edición nueva arranca con la MISMA configuración de la anterior
    // (escudo, sistema de puntos, cupos, precios/finanzas...) — no hay que
    // cargarla de cero. El organizador la puede cambiar después (precios,
    // cupos, equipos) para esta edición sin afectar el historial viejo.
    let payload = {
      name: nombre, season: torneo.season, city: torneo.city, modalidad: torneo.modalidad,
      categoria: torneo.categoria, genero: torneo.genero, formato: torneo.formato,
      status: 'active', organizador_id: torneo.organizador_id || null,
      premium: false, torneo_padre_id: torneo.torneo_padre_id || torneo.id,
      edicion: n, finanzas_config: torneo.finanzas_config || null,
      logo_url: torneo.logo_url || null,
      color_primario: torneo.color_primario || null, color_secundario: torneo.color_secundario || null,
      favicon_url: torneo.favicon_url || null,
      equipos_permitidos: torneo.equipos_permitidos ?? 0,
      requiere_cedula: torneo.requiere_cedula !== false, registro_simple: torneo.registro_simple === true,
      pts_victoria: torneo.pts_victoria ?? 3, pts_empate: torneo.pts_empate ?? 1, pts_derrota: torneo.pts_derrota ?? 0,
      w_goles_ganador: torneo.w_goles_ganador ?? 3, w_puntos_ganador: torneo.w_puntos_ganador ?? null,
      limite_jugadores_equipo: torneo.limite_jugadores_equipo ?? null, duracion_tiempo_min: torneo.duracion_tiempo_min ?? null, cronometro_auto_min: torneo.cronometro_auto_min ?? null,
      // La edición nueva conserva «inscripción hasta que termine la fase de grupos»; una fecha concreta no se copia (ya sería vieja)
      ...(torneo.inscripcion_jugadores_modo === 'fase_grupos' ? { inscripcion_jugadores_modo: 'fase_grupos' } : {}),
      // La edición nueva usa la misma planilla (salón / fútbol 11) que la anterior.
      planilla_tipo: torneo.planilla_tipo || 'futbol11',
    }
    let { data, error } = await supabase.from('tournaments').insert(payload).select().single()
    // El sistema de puntos y algunos campos son relativamente nuevos: si en
    // este proyecto todavía falta correr su migración, no bloquea la
    // creación de la edición entera — se reintenta sin ese campo puntual.
    const camposOpcionales = ['pts_victoria', 'pts_empate', 'pts_derrota', 'w_goles_ganador', 'w_puntos_ganador', 'limite_jugadores_equipo', 'inscripcion_jugadores_modo', 'duracion_tiempo_min', 'cronometro_auto_min', 'planilla_tipo', 'color_primario', 'color_secundario', 'favicon_url', 'custom_domain']
    while (error && camposOpcionales.some(c => (error.message || '').includes(c))) {
      const campo = camposOpcionales.find(c => (error.message || '').includes(c))
      payload = { ...payload }
      delete payload[campo]
      ;({ data, error } = await supabase.from('tournaments').insert(payload).select().single())
    }
    if (error) { setModalEdicion(m => (m ? { ...m, creando: false } : m)); return showMsg(errorAmigable(error, 'Error al crear la edición'), 'error') }

    // El dominio propio (si tenía uno) se pasa a la edición nueva: así quien
    // entra por ese dominio siempre ve el torneo que se está jugando ahora,
    // no el archivado. No es grave si esto falla — se puede mover a mano
    // desde Personalización.
    // Equipos que pasan a la edición nueva (los que eligió) y, si quiso, con la misma nómina de jugadores.
    // Si algo de esto falla, la edición igual queda creada y se avisa: los equipos se pueden sumar después en «Equipos».
    let avisoEquipos = ''
    if (equiposIds.length > 0) {
      setModalEdicion(m => (m ? { ...m, avance: 'Pasando los equipos…' } : m))
      const filasEq = equipos.filter(e => equiposIds.includes(e.id))
        .map(e => ({ tournament_id: data.id, team_id: e.id, ...(e.nombre_torneo ? { nombre_torneo: e.nombre_torneo } : {}) }))
      let { error: errEq } = await supabase.from('tournament_teams').insert(filasEq)
      if (errEq && /nombre_torneo/.test(errEq.message || '')) {
        ;({ error: errEq } = await supabase.from('tournament_teams').insert(filasEq.map(f => ({ tournament_id: f.tournament_id, team_id: f.team_id }))))
      }
      if (errEq) {
        avisoEquipos = ' ⚠️ No se pudieron pasar los equipos: agrégalos en la pestaña Equipos.'
      } else if (conJugadores) {
        setModalEdicion(m => (m ? { ...m, avance: 'Pasando los jugadores…' } : m))
        const { data: regs, error: errRegs } = await supabase.from('tournament_player_registrations')
          .select('team_id, player_id, activo').eq('tournament_id', torneo.id).in('team_id', equiposIds)
        if (errRegs) {
          avisoEquipos = ' ⚠️ Los equipos pasaron, pero no se pudieron pasar los jugadores: inscríbelos desde cada equipo.'
        } else {
          const vistos = new Set()
          const filasJ = (regs || []).filter(rg => rg.activo !== false && rg.player_id && !vistos.has(rg.player_id) && vistos.add(rg.player_id))
            .map(rg => ({ tournament_id: data.id, team_id: rg.team_id, player_id: rg.player_id, activo: true }))
          let fallidos = 0
          for (let i = 0; i < filasJ.length; i += 200) {
            const lote = filasJ.slice(i, i + 200)
            const { error: errLote } = await supabase.from('tournament_player_registrations').insert(lote)
            if (!errLote) continue
            // Si un jugador no se puede inscribir (vetado, cupo del equipo lleno…), se pasan los demás uno por uno
            for (const fila of lote) {
              const { error: errUno } = await supabase.from('tournament_player_registrations').insert(fila)
              if (errUno) fallidos++
            }
          }
          if (fallidos > 0) avisoEquipos = ` ⚠️ ${fallidos} jugador${fallidos === 1 ? '' : 'es'} no se pudo${fallidos === 1 ? '' : 'ieron'} pasar (vetado o cupo lleno): revísalo en cada equipo.`
        }
      }
    }

    if (torneo.custom_domain) {
      try {
        await supabase.from('tournaments').update({ custom_domain: torneo.custom_domain }).eq('id', data.id)
        await supabase.from('tournaments').update({ custom_domain: null }).eq('id', torneo.id)
      } catch { /* no crítico */ }
    }

    // Este torneo (el que ya terminó) se archiva solo: desaparece de la
    // lista principal de Torneos (para que no se vaya llenando edición tras
    // edición) pero NO se borra ni se toca ningún dato — sigue 100%
    // disponible desde "Ver archivados" en Torneos, o desde el link
    // "Ver ediciones" que va a aparecer en la edición nueva. Si esto falla
    // (por ejemplo si falta la migración), no frena la creación de la
    // edición nueva — pero se avisa claro (antes quedaba solo en la consola,
    // invisible, y el torneo viejo se quedaba sin archivar sin que se notara).
    let faltaMigracionArchivar = false
    try {
      const { error: errArchivar } = await supabase.from('tournaments').update({ archivado: true }).eq('id', torneo.id)
      if (errArchivar) {
        if ((errArchivar.message || '').includes('archivado')) faltaMigracionArchivar = true
        else console.error('No se pudo archivar la edición anterior:', errArchivar)
      }
    } catch { faltaMigracionArchivar = true }
    if (faltaMigracionArchivar) {
      showMsg(`${nombre} creada ✓, pero el torneo anterior no se pudo archivar todavía. Por ahora vas a ver los dos en la lista de Torneos. Avísale al administrador de Golmebol y podrás archivarlo a mano.`, 'error')
    } else {
      showMsg(`${nombre} creada ✓ — con el mismo escudo, sistema de puntos y configuración de ${torneo.name}; el torneo anterior queda guardado con todo su historial.${avisoEquipos}`, avisoEquipos ? 'error' : undefined)
    }
    setModalEdicion(null)
    // editar=1: al cargar la edición nueva se abre sola la ventana "Editar torneo" (ver fetchTorneo)
    navigate(`/admin/torneos/${data.id}?tab=actividad&editar=1`)
    // Solo el estado: setTab también toca la dirección y, llamado justo después de navigate, devolvía al torneo viejo
    setTabState('actividad')
  }

  // Fecha/hora planeada por llave (posición dentro de la ronda) — se puede ir
  // editando en cualquier momento, incluso ANTES de que se sepa qué equipos
  // juegan ahí (columnas "Por definir" del árbol). Así, cuando los equipos
  // avanzan a esa fase, la fecha/hora ya está lista y visible para todos.
  // Se reusa tanto en la vista previa antes de crear el bracket como en las
  // columnas futuras del árbol ya creado.
  function actualizarCalendarioLlave(fase, idx, campo, valor) {
    setPreviewCalendario(prev => {
      const arr = Array.isArray(prev?.[fase]) ? [...prev[fase]] : []
      arr[idx] = { ...(arr[idx] || {}), [campo]: valor }
      return { ...prev, [fase]: arr }
    })
  }

  async function handleGenerarSiguienteRonda() {
    if (generandoRondaRef.current) return
    generandoRondaRef.current = true
    try {
      await handleGenerarSiguienteRondaInterna()
    } finally {
      generandoRondaRef.current = false
    }
  }

  async function handleGenerarSiguienteRondaInterna() {
    const est = getEstadoEliminatorias()
    if (!est) return
    if (est.actual === 'final') return showMsg('El torneo ya está en la final', 'error')
    if (!est.completa) return showMsg('Faltan partidos por jugar en esta ronda', 'error')
    if (est.hayEmpates) return showMsg('Hay llaves empatadas — registra los penales en la planilla', 'error')
    if (!fechaRonda) return showMsg('Selecciona la fecha de la siguiente ronda', 'error')
    setGenerandoRonda(true)

    // Aviso de tarjetas sin pagar — ya no bloquea, solo recuerda que hay
    // que cobrarlas (el admin decide si igual arma la siguiente ronda).
    const deudoresRonda = await getDeudoresTarjetas(est.vivos.map(v => v.id))
    if (deudoresRonda.length > 0) {
      showMsg(`⚠️ Recordatorio: tienen tarjetas sin pagar: ${deudoresRonda.map(d => `${d.name} (${fmt(d.deuda)})`).join(', ')} — registra los pagos en la pestaña Finanzas`, 'error')
    }

    // Por defecto la ronda que se va a crear copia el formato (ida/vuelta o
    // partido único) de la ronda que se acaba de jugar — salvo que haya una
    // excepción puntual configurada para la fase de la ronda NUEVA (ver
    // idaVueltaPorFase), en cuyo caso esa excepción manda.
    const conVueltaCopiada = est.llaves.some(l => l.matches.length > 1)
    const conVueltaParaFase = (fase) => {
      const ov = idaVueltaPorFase?.[fase]
      return ov ? !!ov.activo : conVueltaCopiada
    }
    const baseSinFecha = { tournament_id: id, status: 'scheduled', matchday: null }
    const base = { ...baseSinFecha, played_at: `${fechaRonda}T${horaRonda}:00-05:00` }
    // Si a alguna llave del árbol ya le pusiste fecha/hora puntual (en las
    // columnas "Por definir"), se usa esa — si no, la fecha general de acá arriba.
    const fechaHoraLlave = (fase, idx) => {
      const c = previewCalendario?.[fase]?.[idx]
      return { fecha: c?.fecha || fechaRonda, hora: c?.hora || horaRonda || '08:00' }
    }
    const inserts = []

    // Repechaje de la semifinal de 3: perdedor del 1v2 contra el 3°
    if (est.repechajePendiente) {
      const perdedorSemi = est.perdedores[0]
      const tercero = est.byesActuales[0]
      inserts.push({ ...base, home_team_id: perdedorSemi.id, away_team_id: tercero.id, fase: 'semifinal', ronda: 'Semifinal (repechaje)' })
      const { error } = await supabase.from('matches').insert(inserts)
      if (error) showMsg('Error al generar el repechaje', 'error')
      else showMsg(`Repechaje generado: ${perdedorSemi.name} vs ${tercero.name} — el ganador va a la final ✓`)
      setGenerandoRonda(false); fetchPartidos(); fetchBracket()
      return
    }

    let equiposRonda = [...est.vivos]

    // Semifinal de 3 equipos: 1° vs 2° de la reclasificación, el 3° espera al perdedor
    if (equiposRonda.length === 3) {
      const ordenados = rankPorReclasificacion(equiposRonda)
      inserts.push({ ...base, home_team_id: ordenados[0].id, away_team_id: ordenados[1].id, fase: 'semifinal', ronda: 'Semifinal' })
      if (conVueltaParaFase('semifinal')) inserts.push({ ...base, home_team_id: ordenados[1].id, away_team_id: ordenados[0].id, fase: 'semifinal', ronda: 'Semifinal (vuelta)' })
      const { error } = await supabase.from('matches').insert(inserts)
      if (error) showMsg('Error al generar la semifinal', 'error')
      else showMsg(`Semifinal de 3: ${ordenados[0].name} vs ${ordenados[1].name} — el perdedor jugará repechaje contra ${ordenados[2].name} ✓`)
      setGenerandoRonda(false); fetchPartidos(); fetchBracket()
      return
    }

    // Cantidad impar (mayor a 3): entra un mejor perdedor o el 1° pasa directo
    let agregoMejorPerdedor = false
    if (equiposRonda.length % 2 !== 0) {
      if (modoImpar === 'mejor_perdedor') {
        const mejorPerdedor = rankPorReclasificacion(est.perdedoresElegibles)[0]
        if (!mejorPerdedor) { showMsg('No hay perdedores disponibles para completar el cupo', 'error'); setGenerandoRonda(false); return }
        equiposRonda = rankPorReclasificacion([...equiposRonda, mejorPerdedor])
        agregoMejorPerdedor = true
      } else {
        equiposRonda = rankPorReclasificacion(equiposRonda).slice(1) // el 1° pasa directo
      }
    } else if (est.byesActuales.length > 0) {
      equiposRonda = rankPorReclasificacion(equiposRonda)
    }

    const totalVivos = est.vivos.length + (agregoMejorPerdedor ? 1 : 0)
    const fase  = getFaseValue(totalVivos)
    const ronda = getRondaNombre(totalVivos)
    const conVuelta = conVueltaParaFase(fase)

    let llaveIdx = 0
    for (let i = 0; i + 1 < equiposRonda.length; i += 2) {
      const local = equiposRonda[i], visitante = equiposRonda[i + 1]
      const { fecha, hora } = fechaHoraLlave(fase, llaveIdx)
      const playedAt = `${fecha}T${hora}:00-05:00`
      inserts.push({ ...baseSinFecha, played_at: playedAt, home_team_id: local.id, away_team_id: visitante.id, fase, ronda })
      if (conVuelta) inserts.push({ ...baseSinFecha, played_at: playedAt, home_team_id: visitante.id, away_team_id: local.id, fase, ronda: `${ronda} (vuelta)` })
      llaveIdx++
    }

    // Partido por el tercer puesto (junto con la final)
    if (totalVivos === 2 && crearTercerPuesto && est.perdedoresElegibles.length >= 2) {
      const [t1, t2] = rankPorReclasificacion(est.perdedoresElegibles)
      inserts.push({ ...base, home_team_id: t1.id, away_team_id: t2.id, fase: 'final', ronda: 'Tercer puesto' })
    }

    const { error } = await supabase.from('matches').insert(inserts)
    if (error) showMsg('Error al generar la siguiente ronda', 'error')
    else showMsg(`${ronda} generada ✓ — los ganadores avanzan`)
    setGenerandoRonda(false)
    fetchPartidos(); fetchBracket()
  }

  // Crea el partido de 3°/4° puesto DESPUÉS de que la Final ya existe — cubre
  // el caso en que la Final se creó sola (avance por casilla) sin que el
  // admin hubiera activado "3°/4° puesto" a tiempo en la vista previa. Usa
  // los dos perdedores de semifinal, con casilla 1 (la 0 es la Final) para
  // no chocar con ella.
  async function handleCrearTercerPuestoRetroactivo(perdedorA, perdedorB) {
    if (!fechaRonda) return showMsg('Selecciona una fecha arriba en "Generar siguiente ronda" o pon la fecha de hoy', 'error')
    setGenerandoRonda(true)
    const playedAt = `${fechaRonda}T${horaRonda || '08:00'}:00-05:00`
    const { error } = await supabase.from('matches').insert({
      tournament_id: id, home_team_id: perdedorA.id, away_team_id: perdedorB.id,
      played_at: playedAt, status: 'scheduled', fase: 'final', ronda: 'Tercer puesto', matchday: null, slot_index: 1,
    })
    if (error) showMsg('Error al crear el partido de tercer puesto', 'error')
    else showMsg(`Partido por el 3° y 4° puesto creado ✓: ${perdedorA.name} vs ${perdedorB.name}`)
    setGenerandoRonda(false)
    fetchPartidos(); fetchBracket()
  }

  // Salto automático de la vuelta por diferencia de gol: si una fase tiene
  // configurado un "margen" en idaVueltaPorFase (ej. semifinal con margen=2),
  // apenas se juega la PRIMERA de las dos vueltas de una llave de esa fase
  // con una diferencia de gol igual o mayor a ese margen, se borra la vuelta
  // todavía no jugada — la llave queda decidida con ese único resultado
  // (getLlavesPorFase ya trata una llave con un solo partido jugado como
  // "terminada" sola, sin necesitar más cambios) y el ganador de esa ida pasa
  // directo a la siguiente ronda, sin esperar el segundo partido.
  async function intentarSaltarVueltaPorMargen() {
    if (saltandoVueltaRef.current) return false
    saltandoVueltaRef.current = true
    try {
      const fasesConMargen = FASE_ORDEN.filter(f => idaVueltaPorFase?.[f]?.activo && Number.isFinite(idaVueltaPorFase[f].margen))
      if (fasesConMargen.length === 0) return false

      const porFase = getLlavesPorFase()
      const aBorrar = []
      const resumen = []
      fasesConMargen.forEach(fase => {
        const margen = idaVueltaPorFase[fase].margen
        ;(porFase[fase] || []).forEach(ll => {
          if (ll.matches.length !== 2 || ll.terminada) return
          const jugado = ll.matches.find(m => m.status === 'finished')
          const pendiente = ll.matches.find(m => m.status !== 'finished')
          if (!jugado || !pendiente) return
          if (Math.abs(ll.golesA - ll.golesB) >= margen) {
            aBorrar.push(pendiente.id)
            resumen.push(`${ll.teamA.name} ${ll.golesA}-${ll.golesB} ${ll.teamB.name}`)
          }
        })
      })
      if (aBorrar.length === 0) return false

      const { error } = await supabase.from('matches').delete().in('id', aBorrar)
      if (error) { console.error('Error al saltar la vuelta por diferencia de gol:', error); return false }
      showMsg(`🔁 Diferencia de gol suficiente — se juega sin vuelta: ${resumen.join(', ')} ✓`)
      await Promise.all([fetchPartidos(), fetchBracket()])
      return true
    } finally {
      saltandoVueltaRef.current = false
    }
  }

  useEffect(() => {
    if (bracket.length === 0) return
    // Ya NO se arman partidos solos después de una llave de eliminación
    // directa: la ronda siguiente la programa el organizador (un partido a la
    // vez, o con "Generar siguiente ronda"). Solo queda el salto de la vuelta
    // por diferencia de gol, que se configura a propósito.
    intentarSaltarVueltaPorMargen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bracket])

  // ── TABLA GENERAL ───────────────────────────────────

  function calcTablaGeneral() {
    return computeTablaGeneral(equipos, partidos, { ...torneo, descuentos })
  }

  // Goleadores con los goles del partido en vivo sumados encima (ver
  // mergeGoleadoresConVivo) — así el ranking también se actualiza solo
  // mientras el árbitro va llenando la planilla, sin esperar el guardado final.
  const goleadoresConVivo = mergeGoleadoresConVivo(goleadores, partidos, equipos)

  // ── CALENDARIO ──────────────────────────────────────

  async function handleAgregarCancha() {
    if (!nuevaCancha.trim()) return
    const { data, error } = await supabase.from('canchas').insert({ tournament_id: id, nombre: nuevaCancha.trim(), escenario: nuevaCanchaEscenario.trim() || null }).select().single()
    if (error) return showMsg('Error al agregar cancha', 'error')
    setCanchas(prev => [...prev, data]); setNuevaCancha(''); showMsg('Cancha agregada ✓')
  }

  async function handleEliminarCancha(cancha) {
    if (!(await confirmar(`¿Eliminar cancha "${cancha.nombre}"?`))) return
    await supabase.from('canchas').delete().eq('id', cancha.id)
    setCanchas(prev => prev.filter(x => x.id !== cancha.id)); showMsg('Cancha eliminada')
  }

  // "Crear partido" con grupos: se elige primero el grupo (o intergrupo) y solo salen los equipos que corresponden
  const grupoDeEquipo = teamId => grupoEquipos.find(ge => ge.team_id === teamId)?.grupo_id || null
  const nombreGrupo = gid => grupos.find(g => g.id === gid)?.nombre || ''
  const filtraPorGrupo = grupos.length > 1 && (formPartido.fase || 'grupo') === 'grupo'
  function equiposParaPartido(lado) {
    if (!filtraPorGrupo) return equipos
    if (!tipoPartidoForm) return []
    if (tipoPartidoForm === 'inter') {
      const conGrupo = equipos.filter(e => grupoDeEquipo(e.id))
      if (lado === 'home') return conGrupo
      const gLocal = grupoDeEquipo(formPartido.home_team_id)
      return gLocal ? conGrupo.filter(e => grupoDeEquipo(e.id) !== gLocal) : []
    }
    return equipos.filter(e => grupoDeEquipo(e.id) === tipoPartidoForm)
  }

  // ── ¿CUÁNTOS CLASIFICARON? ─────────────────────────
  const FASES_PIDEN_CLASIF = ['octavos', 'cuartos', 'semifinal', 'final', 'tercer_puesto', 'mejor_perdedor']
  const clasificacionElim = leerClasificacionElim(torneo)
  const hayLlavesElim = bracket.some(m => FASE_ORDEN.includes(m.fase))

  function vistaPreviaClasif(cfg) {
    const ids = idsClasificados(cfg, { grupos, tablaDeGrupo: getTablaGrupo, tablaGeneral: calcTablaGeneral() })
    const enLlaves = new Set(bracket.filter(m => FASE_ORDEN.includes(m.fase)).flatMap(m => [m.home_team_id, m.away_team_id]))
    const pasa = e => ids.has(e.id) || enLlaves.has(e.id)
    return { clasifican: equipos.filter(pasa).length, eliminados: equipos.filter(e => !pasa(e)).map(e => e.name) }
  }

  async function guardarClasificacion(cfg) {
    if (guardandoClasif) return
    setGuardandoClasif(true)
    const cambios = { clasificacion_elim: cfg, ...(cfg.modo === 'grupo' ? { equipos_clasifican: cfg.n } : {}) }
    const { error } = await supabase.from('tournaments').update(cambios).eq('id', id)
    setGuardandoClasif(false)
    const luego = preguntaClasif?.luego
    if (error) {
      const falta = /clasificacion_elim/.test(error.message || '')
      showMsg(falta ? avisoMigracion('migracion_clasificados_eliminatoria.sql') : 'No se pudo guardar. Intenta de nuevo.', 'error')
      if (!falta) return
      // Sin la migración igual se deja crear el partido
      setPreguntaClasif(null)
      if (luego === 'crearPartido') handleCrearPartido({ yaPregunto: true })
      return
    }
    setTorneo(t => ({ ...t, ...cambios }))
    if (cfg.modo === 'grupo') setClasificanPorGrupo(cfg.n)
    setPreguntaClasif(null)
    if (luego === 'crearPartido') handleCrearPartido({ yaPregunto: true })
    else showMsg('Listo ✓ — los que no clasificaron ya salen como eliminados')
  }

  async function handleCrearPartido(opciones) {
    if (!formPartido.home_team_id || !formPartido.away_team_id) return showMsg('Selecciona los dos equipos', 'error')
    if (formPartido.home_team_id === formPartido.away_team_id) return showMsg('Los equipos no pueden ser iguales', 'error')
    if (filtraPorGrupo && tipoPartidoForm) {
      const gl = grupoDeEquipo(formPartido.home_team_id), gv = grupoDeEquipo(formPartido.away_team_id)
      if (tipoPartidoForm === 'inter' && (!gl || !gv || gl === gv)) return showMsg('En un partido intergrupo los equipos deben ser de grupos distintos', 'error')
      if (tipoPartidoForm !== 'inter' && (gl !== tipoPartidoForm || gv !== tipoPartidoForm)) return showMsg('Los dos equipos deben ser del grupo elegido', 'error')
    }
    if (!formPartido.played_at) return showMsg('La fecha es obligatoria', 'error')
    if (canchas.length > 0 && !formPartido.cancha_id) return showMsg('Elige la cancha donde se juega: así los equipos saben a dónde llegar', 'error')
    const esTercero = formPartido.fase === 'tercer_puesto'
    const esMejorPerdedor = formPartido.fase === 'mejor_perdedor'
    const esOtro = formPartido.fase === 'otro' || esMejorPerdedor
    const nombreOtro = esMejorPerdedor ? RONDA_MEJOR_PERDEDOR : (formPartido.nombre_otro ?? '').trim()
    if (esOtro && !nombreOtro) return showMsg('Escribe cómo se llama esta fase (ej: Repechaje, Sétette, Amistoso)', 'error')
    const llaveIdaVuelta = !!formPartido.ida_vuelta && formPartido.fase !== 'grupo'
    if (llaveIdaVuelta && formPartido.vuelta_modo === 'con_fecha' && !formPartido.vuelta_fecha) return showMsg('Pon la fecha del partido de vuelta, o elige "Sin fecha todavía"', 'error')
    // Primer partido de eliminación directa: antes, preguntar cuántos clasificaron
    if (!opciones?.yaPregunto && FASES_PIDEN_CLASIF.includes(formPartido.fase) && !clasificacionElim) {
      setPreguntaClasif({ luego: 'crearPartido' })
      return
    }
    setLoadingPartido(true)
    // Reglas de la llave (opcionales, "avanzado"): solo se guardan si cambian lo normal
    // (global por goles + el que pierde queda eliminado), así lo de siempre no toca la base.
    const reglas = {}
    if (formPartido.fase !== 'grupo') {
      if (llaveIdaVuelta && formPartido.criterio === 'puntos') reglas.criterio = 'puntos'
      if (formPartido.elimina === false) reglas.elimina = false
    }
    const base = {
      tournament_id: id,
      location: formPartido.location || null, cancha_id: formPartido.cancha_id ? String(formPartido.cancha_id) : null, matchday: formPartido.matchday ? parseInt(formPartido.matchday) : null,
      fase: esTercero ? 'final' : esOtro ? 'otra' : (formPartido.fase || 'grupo'), status: 'scheduled',
      ...(Object.keys(reglas).length > 0 ? { config_llave: reglas } : {}),
      arbitro1_id: formPartido.arbitro1_id || null, arbitro2_id: formPartido.arbitro2_id || null, arbitro3_id: formPartido.arbitro3_id || null,
    }
    // Ida y vuelta: crea los DOS partidos de una — la vuelta con los equipos
    // invertidos (el local de ida visita en la vuelta) y sin fecha todavía
    // (se le pone después, cuando se sepa cuándo se juega).
    const conVuelta = llaveIdaVuelta
    const nombreRonda = esTercero ? 'Tercer puesto' : esOtro ? nombreOtro : null
    const fechaVuelta = conVuelta && formPartido.vuelta_modo === 'con_fecha' && formPartido.vuelta_fecha
      ? formPartido.vuelta_fecha + (formPartido.vuelta_hora ? 'T' + formPartido.vuelta_hora : 'T00:00') + ':00-05:00'
      : null
    const inserts = [{
      ...base, home_team_id: formPartido.home_team_id, away_team_id: formPartido.away_team_id,
      played_at: formPartido.played_at + (formPartido.hora ? 'T' + formPartido.hora : 'T00:00') + ':00-05:00',
      ronda: conVuelta ? (esTercero ? 'Tercer puesto (ida)' : esOtro ? `${nombreOtro} (ida)` : 'Ida') : nombreRonda,
    }]
    if (conVuelta) {
      inserts.push({ ...base, home_team_id: formPartido.away_team_id, away_team_id: formPartido.home_team_id, played_at: fechaVuelta, ronda: esTercero ? 'Tercer puesto (vuelta)' : esOtro ? `${nombreOtro} (vuelta)` : 'Vuelta' })
    }
    let { error } = await supabase.from('matches').insert(inserts)
    if (error && (error.message || '').includes('cancha_id')) ({ error } = await supabase.from('matches').insert(inserts.map(({ cancha_id, ...resto }) => resto)))
    // Si todavía no se corrió el SQL de reglas de llave, el partido se crea igual (sin las reglas) y se avisa.
    let sinReglas = false
    if (error && (error.message || '').includes('config_llave')) {
      sinReglas = true
      ;({ error } = await supabase.from('matches').insert(inserts.map(({ config_llave, ...resto }) => resto)))
    }
    if (error) showMsg(esOtro && /fase|check|constraint/i.test(error.message || '') ? 'La base de datos todavía no acepta este tipo de partido: falta correr el SQL de partidos amistosos' : 'Error al crear partido', 'error')
    else {
      showMsg(sinReglas
        ? 'Partido creado ✓, pero las reglas de la llave (global y eliminación) no se guardaron: falta activar esa opción en la base de datos'
        : conVuelta ? (fechaVuelta ? 'Partidos de ida y de vuelta creados ✓' : 'Partido de ida creado ✓ — la vuelta quedó sin fecha, póngale la fecha cuando la sepa') : 'Partido creado ✓')
      setShowFormPartido(false)
      setTipoPartidoForm('')
      setFormPartido({ home_team_id: '', away_team_id: '', played_at: '', hora: '', location: '', cancha_id: '', matchday: '', fase: 'grupo', arbitro1_id: '', arbitro2_id: '', arbitro3_id: '', ida_vuelta: false })
      fetchPartidos()
    }
    setLoadingPartido(false)
  }

  // Borra el partido y todo lo que quedó enganchado a él (estadísticas,
  // MVP, apuestas de Predix, predicciones, historial de ediciones). Cada
  // tabla se intenta por separado y en orden: si alguna no existe en este
  // proyecto o falla, no frena la limpieza de las demás ni el borrado final.
  async function handleEliminarPartidoConfirmado(pid) {
    setEliminandoPartido(true)
    const dependientes = ['player_match_stats', 'predicciones', 'tournament_logros', 'predix_apuestas', 'predix_cruces', 'match_edit_log']
    for (const tabla of dependientes) {
      try { await supabase.from(tabla).delete().eq('match_id', pid) } catch (e) { /* la tabla puede no existir */ }
    }
    const { error } = await supabase.from('matches').delete().eq('id', pid)
    setEliminandoPartido(false)
    setPartidoAEliminar(null)
    if (error) { showMsg('Error al eliminar el partido', 'error'); return }
    fetchPartidos(); fetchBracket(); showMsg('Partido eliminado ✓')
  }

  async function handleGuardarResultado() {
    if (scoreHome === '' || scoreAway === '') return showMsg('Ingresa el marcador', 'error')
    setGuardando(true)
    const local = parseInt(scoreHome), visitante = parseInt(scoreAway)
    const { error } = await supabase.from('matches').update({ home_score: local, away_score: visitante, status: 'finished' }).eq('id', editandoPartido.id)
    if (error) { showMsg('Error al guardar', 'error'); setGuardando(false); return }
    await resolverPrediccionesPartido(editandoPartido.id, local, visitante)
    showMsg('Resultado guardado ✓'); setEditandoPartido(null); setScoreHome(''); setScoreAway(''); fetchPartidos(); fetchBracket()
    setGuardando(false)
  }

  async function handleGuardarTorneo() {
    const numDef = (v, def) => (v === '' || v === null || v === undefined || isNaN(parseInt(v, 10))) ? def : parseInt(v, 10)
    const numOrNull = v => (v === '' || v === null || v === undefined || isNaN(parseInt(v, 10))) ? null : parseInt(v, 10)
    if (formTorneo.inscripcion_jugadores_modo === 'fecha' && !formTorneo.inscripcion_jugadores_hasta) { showMsg('Escribe el último día para inscribir jugadores, o elige otra opción', 'error'); return }
    // Cierre de inscripción de jugadores: solo viaja si se usa (o si el torneo ya tenía la columna)
    const { inscripcion_jugadores_modo: modoInsc0, inscripcion_jugadores_hasta: hastaInsc0, _inscColumna, ...formTorneoBase } = formTorneo
    const modoInsc = modoInsc0 || 'sin_limite'
    const camposInscripcion = (modoInsc !== 'sin_limite' || _inscColumna)
      ? { inscripcion_jugadores_modo: modoInsc, inscripcion_jugadores_hasta: modoInsc === 'fecha' ? (hastaInsc0 || null) : null } : {}
    let payload = { ...formTorneoBase, ...camposInscripcion, pts_victoria: numDef(formTorneo.pts_victoria, 3), pts_empate: numDef(formTorneo.pts_empate, 1), pts_derrota: numDef(formTorneo.pts_derrota, 0), w_goles_ganador: Math.max(0, numDef(formTorneo.w_goles_ganador, 3)), w_puntos_ganador: numOrNull(formTorneo.w_puntos_ganador), limite_jugadores_equipo: numOrNull(formTorneo.limite_jugadores_equipo), duracion_tiempo_min: numOrNull(formTorneo.duracion_tiempo_min), cronometro_auto_min: numOrNull(formTorneo.cronometro_auto_min) === null ? null : Math.max(0, Math.min(120, numOrNull(formTorneo.cronometro_auto_min))) }
    let avisoDegradado = null
    let { data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id')
    if (error && (error.message?.includes('w_goles_ganador') || error.message?.includes('w_puntos_ganador'))) {
      // Falta correr migracion_w_y_descuentos.sql: si el W está en lo normal (3-0, puntos de victoria) no hay nada que perder y no se avisa
      const wNormal = payload.w_goles_ganador === 3 && payload.w_puntos_ganador === null
      const { w_goles_ganador, w_puntos_ganador, ...resto } = payload
      payload = resto
      if (!wNormal) avisoDegradado = 'Torneo actualizado, pero la configuración del W NO se guardó. Avísale al administrador de Golmebol para activarlo'
      ;({ data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id'))
    }
    if (error && (error.message?.includes('pts_victoria') || error.message?.includes('pts_empate') || error.message?.includes('pts_derrota'))) {
      // Falta correr migracion_sistema_puntos.sql en Supabase: se reintenta sin esos 3 campos
      const { pts_victoria, pts_empate, pts_derrota, ...resto } = payload
      payload = resto
      avisoDegradado = 'Torneo actualizado, pero el sistema de puntos NO se guardó. Avísale al administrador de Golmebol para activarlo'
      ;({ data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id'))
    }
    if (error && error.message?.includes('limite_jugadores_equipo')) {
      // Falta correr migracion_limite_jugadores_equipo.sql en Supabase: se reintenta sin ese campo
      const { limite_jugadores_equipo, ...resto } = payload
      payload = resto
      avisoDegradado = 'Torneo actualizado, pero el límite de jugadores por equipo NO se guardó. Avísale al administrador de Golmebol para activarlo'
      ;({ data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id'))
    }
    if (error && error.message?.includes('inscripcion_jugadores')) {
      // Falta correr migracion_inscripcion_jugadores_cierre.sql en Supabase: se reintenta sin esos campos
      const { inscripcion_jugadores_modo, inscripcion_jugadores_hasta, ...resto } = payload
      payload = resto
      avisoDegradado = 'Torneo actualizado, pero la fecha de cierre de inscripción de jugadores NO se guardó. Falta ejecutar migracion_inscripcion_jugadores_cierre.sql en Supabase'
      ;({ data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id'))
    }
    if (error && error.message?.includes('duracion_tiempo_min')) {
      // Falta correr migracion_duracion_tiempo.sql en Supabase: se reintenta sin ese campo
      const { duracion_tiempo_min, ...resto } = payload
      payload = resto
      avisoDegradado = 'Torneo actualizado, pero la duración de cada tiempo NO se guardó. Avísale al administrador de Golmebol para activarlo'
      ;({ data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id'))
    }
    if (error && error.message?.includes('cronometro_auto_min')) {
      // Falta correr migracion_cronometro_automatico.sql en Supabase: se reintenta sin ese campo
      const { cronometro_auto_min, ...resto } = payload
      payload = resto
      if (cronometro_auto_min !== null) avisoDegradado = 'Torneo actualizado, pero el arranque automático del cronómetro NO se guardó. Falta ejecutar migracion_cronometro_automatico.sql en Supabase'
      ;({ data, error } = await supabase.from('tournaments').update(payload).eq('id', id).select('id'))
    }
    if (error) { console.log('ERROR DETALLE (editar torneo):', error); showMsg(errorAmigable(error, 'Error al actualizar torneo'), 'error'); return }
    // Si no hay error pero tampoco vino ninguna fila de vuelta, el update no
    // afectó ninguna fila (típicamente permisos/RLS en Supabase) — evita el
    // falso "guardado ✓" que hacía creer que quedó bien cuando en realidad
    // nunca se escribió en la base de datos.
    if (!data || data.length === 0) {
      showMsg('El torneo no se actualizó: no tienes permiso para editarlo. Si crees que es un error, avísale al administrador.', 'error')
      return
    }
    setTorneo(p => ({ ...p, ...payload })); setEditandoTorneo(false)
    // Los W ya jugados guardan su marcador: se actualizan al nuevo W configurado
    let avisoW = ''
    if ('w_goles_ganador' in payload) {
      const r = await reaplicarMarcadorW(id, payload.w_goles_ganador)
      if (r.cambiados > 0) { avisoW = ` · ${r.cambiados} partido${r.cambiados > 1 ? 's' : ''} por W ahora ${r.cambiados > 1 ? 'quedan' : 'queda'} ${payload.w_goles_ganador}-0`; fetchPartidos() }
      else if (r.error) avisoW = ' · no se pudo actualizar el marcador de los W ya jugados (permisos)'
    }
    showMsg((avisoDegradado || 'Torneo actualizado ✓') + avisoW, avisoDegradado || (avisoW && avisoW.includes('no se pudo')) ? 'error' : 'ok')
  }

  // Abre la edición de un partido (la misma de la lista de partidos)
  function abrirEdicionPartido(m) {
    const { fecha, hora } = playedAtToLocal(m.played_at)
    setFormEditPartido({ played_at: fecha, hora, location: m.location || '', cancha_id: idCanchaDePartido(m), matchday: m.matchday || '', fase: m.fase || 'grupo', arbitro1_id: m.arbitro1_id || '', arbitro2_id: m.arbitro2_id || '', arbitro3_id: m.arbitro3_id || '' })
    setEditandoPartidoForm(m)
  }

  // Si el partido guardó el nombre de la cancha escrito distinto (tildes, "Escenario · Cancha", etc.), lo reconoce
  function canchaPorTexto(txt) {
    const n = normTxt(txt)
    if (!n) return null
    const c = canchas.filter(x => normTxt(x.nombre) === n || normTxt(etiquetaCancha(x)) === n || (normTxt(x.nombre).length >= 4 && n.includes(normTxt(x.nombre))))
    if (c.length === 1) return c[0]
    // Cancha renombrada: otros partidos con el MISMO texto ya tienen su cancha asignada
    const ids = [...new Set(partidos.filter(x => normTxt(x.location) === n && idCanchaDePartido(x)).map(x => idCanchaDePartido(x)))]
    return ids.length === 1 ? (canchas.find(x => String(x.id) === String(ids[0])) || null) : null
  }
  // Si ese día TODOS los demás partidos del torneo se jugaron en una sola cancha, esa es la probable
  function canchaDeEseDia(p) {
    const fecha = playedAtToLocal(p.played_at).fecha
    if (!fecha) return null
    const ids = [...new Set(partidos.filter(x => x.id !== p.id && idCanchaDePartido(x) && playedAtToLocal(x.played_at).fecha === fecha).map(x => idCanchaDePartido(x)))]
    return ids.length === 1 ? (canchas.find(x => String(x.id) === String(ids[0])) || null) : null
  }
  async function usarCanchaDelDia() {
    const lista = partidos.filter(p => !idCanchaDePartido(p) && !p.location && canchaDeEseDia(p))
    if (lista.length === 0) return
    if (!(await confirmar(`¿Usar la cancha de ese día en ${lista.length} partido${lista.length > 1 ? 's' : ''}? A cada uno se le pone la cancha donde se jugaron los demás partidos de su mismo día. Revisa que sea la correcta; puedes cambiarla uno por uno.`))) return
    setAsignandoMasiva(true)
    let fallos = 0
    for (const p of lista) {
      const c = canchaDeEseDia(p)
      let { error } = await supabase.from('matches').update({ location: c.nombre, cancha_id: String(c.id) }).eq('id', p.id)
      if (error && (error.message || '').includes('cancha_id')) ({ error } = await supabase.from('matches').update({ location: c.nombre }).eq('id', p.id))
      if (error) fallos += 1
    }
    setAsignandoMasiva(false)
    showMsg(fallos ? `Se asignaron ${lista.length - fallos}; ${fallos} no se pudieron guardar` : `Cancha del día asignada a ${lista.length} partido${lista.length > 1 ? 's' : ''} ✓`, fallos ? 'error' : 'ok')
    fetchPartidos()
  }
  async function crearCanchaDesdeTexto(texto) {
    const { data, error } = await supabase.from('canchas').insert({ tournament_id: id, nombre: texto.trim(), escenario: null }).select().single()
    if (error) return showMsg('No se pudo crear la cancha', 'error')
    setCanchas(prev => [...prev, data]); showMsg(`Cancha «${texto.trim()}» creada ✓ Los partidos con ese lugar ya quedan ubicados`)
  }
  async function reconocerCanchasEscritas() {
    const lista = partidos.filter(p => !idCanchaDePartido(p) && canchaPorTexto(p.location))
    if (lista.length === 0) return
    if (!(await confirmar(`¿Reconocer la cancha de ${lista.length} partido${lista.length > 1 ? 's' : ''}? Tienen el lugar escrito y coincide con una de tus canchas. Solo se les asigna esa cancha.`))) return
    setAsignandoMasiva(true)
    let fallos = 0
    for (const p of lista) {
      const c = canchaPorTexto(p.location)
      let { error } = await supabase.from('matches').update({ location: c.nombre, cancha_id: String(c.id) }).eq('id', p.id)
      if (error && (error.message || '').includes('cancha_id')) ({ error } = await supabase.from('matches').update({ location: c.nombre }).eq('id', p.id))
      if (error) fallos += 1
    }
    setAsignandoMasiva(false)
    showMsg(fallos ? `Se reconocieron ${lista.length - fallos}; ${fallos} no se pudieron guardar` : `Cancha reconocida en ${lista.length} partido${lista.length > 1 ? 's' : ''} ✓`, fallos ? 'error' : 'ok')
    fetchPartidos()
  }

  // Asigna una misma cancha a todos los partidos que no tienen (grupos y eliminatorias nacen sin cancha)
  async function asignarCanchaASinCancha() {
    const cancha = canchas.find(c => String(c.id) === String(canchaMasiva))
    const ids = partidos.filter(p => !idCanchaDePartido(p)).map(p => p.id)
    if (!cancha || ids.length === 0) return
    if (!(await confirmar(`¿Asignar "${etiquetaCancha(cancha)}" a ${ids.length} partido${ids.length > 1 ? 's' : ''}? Solo cambia los que no tienen cancha. Después puedes ajustar uno por uno.`))) return
    setAsignandoMasiva(true)
    const cambios = { location: cancha.nombre, cancha_id: String(cancha.id) }
    let { error } = await supabase.from('matches').update(cambios).in('id', ids)
    if (error && (error.message || '').includes('cancha_id')) { ({ error } = await supabase.from('matches').update({ location: cancha.nombre }).in('id', ids)) }
    setAsignandoMasiva(false)
    if (error) { showMsg(errorAmigable(error, 'No se pudo asignar la cancha'), 'error'); return }
    setCanchaMasiva(''); showMsg(`Cancha asignada a ${ids.length} partido${ids.length > 1 ? 's' : ''} ✓`); fetchPartidos()
  }

  async function handleGuardarEditPartido() {
    if (!formEditPartido.played_at || !formEditPartido.hora) return showMsg('Fecha y hora son obligatorias', 'error')
    if (canchas.length > 0 && !formEditPartido.cancha_id) return showMsg('Elige la cancha donde se juega: así los equipos saben a dónde llegar', 'error')
    const cambios = {
      played_at: `${formEditPartido.played_at}T${formEditPartido.hora}:00-05:00`,
      location: formEditPartido.location || null, cancha_id: formEditPartido.cancha_id ? String(formEditPartido.cancha_id) : null,
      matchday: formEditPartido.matchday ? parseInt(formEditPartido.matchday) : null,
      fase: formEditPartido.fase || 'grupo',
    }
    let { error } = await supabase.from('matches').update(cambios).eq('id', editandoPartidoForm.id)
    if (error && (error.message || '').includes('cancha_id')) { const { cancha_id, ...sinId } = cambios; ({ error } = await supabase.from('matches').update(sinId).eq('id', editandoPartidoForm.id)) }
    if (error) { showMsg(errorAmigable(error, 'Error al guardar'), 'error'); return }
    showMsg('Partido actualizado ✓'); setEditandoPartidoForm(null); fetchPartidos(); fetchBracket()
  }

  // Cancha exacta (escenario + cancha) de un partido guardado, para precargarla
  // en el formulario de edición ('' si no se puede saber cuál era).
  function idCanchaDePartido(m) {
    const k = claveCanchaPartido(m, canchas)
    return k && k.startsWith('id:') ? k.slice(3) : ''
  }

  // Sorteo + programación automática. Una jornada por semana: con "Programar hasta" se arman varias
  // (una por cada semana hasta esa fecha), sin repetir cruces y sin pasarse del tope de partidos
  // intergrupo por equipo. Los intergrupo sirven para que no queden equipos descansando.
  function generarJornada() {
    setEditJornadaIdx(null)
    if (!configJornada.fecha) return showMsg('Selecciona la fecha de inicio', 'error')
    if (canchas.length === 0) return showMsg('Agrega al menos una cancha', 'error')
    if (equipos.length < 2) return showMsg('Necesitas al menos 2 equipos', 'error')

    // Equipos que el admin marcó para que DESCANSEN en la primera jornada
    const idsDescansan = new Set(configJornada.alguno_descansa ? (configJornada.descansan_ids || []).filter(tid => equipos.some(e => e.id === tid)) : [])
    if (configJornada.alguno_descansa && idsDescansan.size === 0) return showMsg('Marca qué equipos descansan en esta jornada, o elige "Todos juegan"', 'error')
    if (equipos.filter(e => !idsDescansan.has(e.id)).length < 2) return showMsg('Con esos descansos quedan menos de 2 equipos para jugar. Deja marcados menos equipos', 'error')

    const canchasUsadas = canchas.filter(c => (configJornada.cancha_ids || canchas.map(x => x.id)).includes(c.id))
    if (canchasUsadas.length === 0) return showMsg('Selecciona al menos una cancha/escenario para esta jornada', 'error')

    const diasCheck = Array.from(new Set(Object.values(configJornada.dias_por_escenario || {}).flat()))
    if (diasCheck.length === 0) return showMsg('Marca qué días juega cada escenario/cancha', 'error')

    // Cada CANCHA tiene sus propios horarios por día
    function horasDeCanchaEnDia(canchaId, diaKey) {
      return (configJornada.horarios_por_cancha_dia || {})[canchaId]?.[diaKey] || []
    }
    let faltaHorario = false
    for (const c of canchasUsadas) {
      const esc = c.escenario || 'Sin sede'
      const dias = (configJornada.dias_por_escenario || {})[esc] || []
      if (dias.some(dia => horasDeCanchaEnDia(c.id, dia).length === 0)) { faltaHorario = true; break }
    }
    if (faltaHorario) return showMsg('Marca al menos un horario para cada cancha, en cada uno de los días que juega', 'error')

    function canchasDisponiblesEnFecha(fechaIso) {
      const diaKey = DIAS_SEMANA[new Date(fechaIso + 'T00:00:00').getDay()].key
      return canchasUsadas.filter(c => {
        const esc = c.escenario || 'Sin sede'
        const dias = (configJornada.dias_por_escenario || {})[esc] || []
        return dias.includes(diaKey)
      })
    }
    function slotsDeFecha(fechaIso) {
      const diaKey = DIAS_SEMANA[new Date(fechaIso + 'T00:00:00').getDay()].key
      const slots = []
      canchasDisponiblesEnFecha(fechaIso).forEach(c => {
        horasDeCanchaEnDia(c.id, diaKey).forEach(hora => slots.push({ cancha: c, hora }))
      })
      return slots
    }
    const sumarDias = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

    // Cuántas semanas (jornadas) armar: una sola, o una por semana hasta la fecha final
    const fechaIni = configJornada.fecha
    let nSemanas = 1
    if (configJornada.fecha_fin) {
      if (configJornada.fecha_fin < fechaIni) return showMsg('La fecha final no puede ser antes de la fecha de inicio', 'error')
      const dias = Math.round((new Date(configJornada.fecha_fin + 'T00:00:00') - new Date(fechaIni + 'T00:00:00')) / 86400000)
      nSemanas = Math.min(40, Math.floor(dias / 7) + 1)
    }
    const numeroBase = parseInt(configJornada.numero) || (fechas.length + 1)

    // Estado que se va acumulando entre jornadas
    const yaJugaron = new Set()
    partidos.forEach(p => {
      yaJugaron.add(`${p.home_team_id}|${p.away_team_id}`)
      yaJugaron.add(`${p.away_team_id}|${p.home_team_id}`)
    })
    const grupoDe = {}
    grupoEquipos.forEach(ge => { grupoDe[ge.team_id] = ge.grupo_id })
    const hayGrupos = grupos.length > 1
    // Intergrupo: tope por equipo en TODO el torneo (los ya programados cuentan)
    const tope = Math.max(1, parseInt(intergrupoPorEquipo, 10) || 1)
    const interHechos = {}
    if (hayGrupos) {
      partidos.forEach(p => {
        const ga = grupoDe[p.home_team_id], gb = grupoDe[p.away_team_id]
        if (ga && gb && ga !== gb) {
          interHechos[p.home_team_id] = (interHechos[p.home_team_id] || 0) + 1
          interHechos[p.away_team_id] = (interHechos[p.away_team_id] || 0) + 1
        }
      })
    }
    const puedeInter = t => permitirIntergrupo && (interHechos[t.id] || 0) < tope
    const descansosHechos = {}

    // Historiales para repartir días / horas / canchas y que no le toque siempre lo mismo al mismo equipo
    const historialDia = {}
    const sumarHistorialDia = (teamId, diaKey) => {
      if (!teamId || !diaKey) return
      historialDia[teamId] = historialDia[teamId] || {}
      historialDia[teamId][diaKey] = (historialDia[teamId][diaKey] || 0) + 1
    }
    const historialHora = {}
    const sumarHistorial = (teamId, horaStr) => {
      if (!teamId || !horaStr) return
      historialHora[teamId] = historialHora[teamId] || {}
      historialHora[teamId][horaStr] = (historialHora[teamId][horaStr] || 0) + 1
    }
    const historialCancha = {}
    const sumarHistorialCancha = (teamId, claveCancha) => {
      if (!teamId || !claveCancha) return
      historialCancha[teamId] = historialCancha[teamId] || {}
      historialCancha[teamId][claveCancha] = (historialCancha[teamId][claveCancha] || 0) + 1
    }
    partidos.forEach(m => {
      if (!m.played_at) return
      const dk = DIAS_SEMANA[new Date(m.played_at).getDay()].key
      const hs = `${String(new Date(m.played_at).getHours()).padStart(2, '0')}:00`
      const kc = claveCanchaPartido(m, canchas)
      sumarHistorialDia(m.home_team_id, dk); sumarHistorialDia(m.away_team_id, dk)
      sumarHistorial(m.home_team_id, hs); sumarHistorial(m.away_team_id, hs)
      sumarHistorialCancha(m.home_team_id, kc); sumarHistorialCancha(m.away_team_id, kc)
    })

    const resultado = []
    let numeroActual = numeroBase
    let primeraVacia = null
    for (let k = 0; k < nSemanas; k++) {
      const inicioSemana = sumarDias(fechaIni, 7 * k)
      const fechasDisponibles = []
      for (let i = 0; i < 7; i++) {
        const iso = sumarDias(inicioSemana, i)
        if (canchasDisponiblesEnFecha(iso).length > 0) fechasDisponibles.push({ iso, dow: new Date(iso + 'T00:00:00').getDay() })
      }
      if (fechasDisponibles.length === 0) { if (k === 0) primeraVacia = true; continue }

      const juegan = equipos.filter(e => k > 0 || !idsDescansan.has(e.id))
      // Los que más han descansado van primero para que les toque jugar; el resto, al azar
      const eq = [...juegan].sort((a, b) => (descansosHechos[b.id] || 0) - (descansosHechos[a.id] || 0) || Math.random() - 0.5)
      const usados = new Set()
      const pares = []

      // Pasada 1: cruces dentro del mismo grupo (sin repetir)
      for (const a of eq) {
        if (usados.has(a.id)) continue
        const rival = eq.find(b => b.id !== a.id && !usados.has(b.id) && !yaJugaron.has(`${a.id}|${b.id}`) && (!hayGrupos || grupoDe[a.id] === grupoDe[b.id]))
        if (rival) { usados.add(a.id); usados.add(rival.id); pares.push({ local: a, visitante: rival, intergrupo: false }) }
      }
      // Pasada 2: a los que quedaron sin rival se les busca uno de OTRO grupo (sin repetir y sin pasar el tope de intergrupo de ninguno de los dos)
      if (hayGrupos && permitirIntergrupo) {
        for (const a of eq) {
          if (usados.has(a.id) || !puedeInter(a)) continue
          const candidatos = eq.filter(b => b.id !== a.id && !usados.has(b.id) && grupoDe[a.id] !== grupoDe[b.id] && !yaJugaron.has(`${a.id}|${b.id}`) && puedeInter(b))
          if (candidatos.length === 0) continue
          candidatos.sort((x, y) => (interHechos[x.id] || 0) - (interHechos[y.id] || 0))
          const rival = candidatos[0]
          usados.add(a.id); usados.add(rival.id)
          interHechos[a.id] = (interHechos[a.id] || 0) + 1
          interHechos[rival.id] = (interHechos[rival.id] || 0) + 1
          pares.push({ local: a, visitante: rival, intergrupo: true })
        }
      }
      const sobran = eq.filter(e => !usados.has(e.id))

      // Fecha de cada cruce: se reparte entre los días con cupo, el que menos partidos lleve
      const capacidadFecha = {}
      const usoFecha = {}
      fechasDisponibles.forEach(f => { capacidadFecha[f.iso] = slotsDeFecha(f.iso).length; usoFecha[f.iso] = 0 })
      const sinCupoDia = []
      const conFecha = []
      pares.forEach(p => {
        const pool = fechasDisponibles.filter(f => usoFecha[f.iso] < capacidadFecha[f.iso])
        if (pool.length === 0) { sinCupoDia.push(p); return }
        const minUso = Math.min(...pool.map(f => usoFecha[f.iso]))
        const empatadas = pool.filter(f => usoFecha[f.iso] === minUso)
        const pesoDia = f => (historialDia[p.local.id]?.[DIAS_SEMANA[f.dow].key] || 0) + (historialDia[p.visitante.id]?.[DIAS_SEMANA[f.dow].key] || 0)
        const minDia = Math.min(...empatadas.map(pesoDia))
        const elegida = empatadas.filter(f => pesoDia(f) === minDia).sort((a, b) => a.iso.localeCompare(b.iso))[0]
        usoFecha[elegida.iso]++
        sumarHistorialDia(p.local.id, DIAS_SEMANA[elegida.dow].key)
        sumarHistorialDia(p.visitante.id, DIAS_SEMANA[elegida.dow].key)
        conFecha.push({ ...p, fecha: elegida.iso })
      })

      // Cancha + hora de cada cruce, por fecha (cada cancha aporta sus propias horas de ese día)
      const porFecha = {}
      conFecha.forEach(p => { (porFecha[p.fecha] = porFecha[p.fecha] || []).push(p) })
      Object.entries(porFecha).forEach(([fechaIso, lista]) => {
        const libre = {}
        slotsDeFecha(fechaIso).forEach(s => { libre[`${s.cancha.id}|${s.hora}`] = s })
        lista.sort(() => Math.random() - 0.5).forEach(p => {
          const slotsLibres = Object.values(libre)
          if (slotsLibres.length === 0) { p.hora = null; p.cancha = null; p.sinCupo = true; return }
          const elegido = slotsLibres
            .map(s => ({ s, peso:
              (historialHora[p.local.id]?.[s.hora] || 0) + (historialHora[p.visitante.id]?.[s.hora] || 0) +
              (historialCancha[p.local.id]?.[`id:${s.cancha.id}`] || 0) + (historialCancha[p.visitante.id]?.[`id:${s.cancha.id}`] || 0) +
              Math.random() * 0.001 }))
            .sort((a, b) => a.peso - b.peso)[0].s
          delete libre[`${elegido.cancha.id}|${elegido.hora}`]
          p.hora = elegido.hora
          p.cancha = elegido.cancha
          sumarHistorial(p.local.id, elegido.hora)
          sumarHistorial(p.visitante.id, elegido.hora)
          sumarHistorialCancha(p.local.id, `id:${elegido.cancha.id}`)
          sumarHistorialCancha(p.visitante.id, `id:${elegido.cancha.id}`)
        })
      })

      // Los cruces que sí se programaron cuentan como jugados; los que no tuvieron cupo se devuelven (no se pierden)
      conFecha.forEach(p => {
        yaJugaron.add(`${p.local.id}|${p.visitante.id}`)
        yaJugaron.add(`${p.visitante.id}|${p.local.id}`)
      })
      sinCupoDia.forEach(p => {
        if (p.intergrupo) {
          interHechos[p.local.id]--; interHechos[p.visitante.id]--
        }
        sobran.push(p.local, p.visitante)
      })
      if (conFecha.length === 0) continue // esta semana no se pudo armar ningún partido nuevo

      const ordenados = [...conFecha].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.hora || '').localeCompare(b.hora || ''))
      ordenados.forEach(p => resultado.push({ ...p, jn: numeroActual }))
      const idsSinCupo = new Set(sinCupoDia.flatMap(p => [p.local.id, p.visitante.id]))
      sobran.forEach(a => {
        descansosHechos[a.id] = (descansosHechos[a.id] || 0) + 1
        resultado.push({ local: a, visitante: null, descanso: true, jn: numeroActual, semana: inicioSemana, sinDisponibilidad: idsSinCupo.has(a.id) })
      })
      if (k === 0) equipos.filter(e => idsDescansan.has(e.id)).forEach(a => resultado.push({ local: a, visitante: null, descanso: true, descansoElegido: true, jn: numeroActual, semana: inicioSemana }))
      numeroActual++
    }
    if (resultado.length === 0) {
      return showMsg(primeraVacia ? 'Ningún día de esa semana tiene canchas disponibles (revisa los días marcados por escenario)' : 'No se pudo armar ningún cruce nuevo: todos los equipos ya se enfrentaron entre sí (o se llegó al tope de intergrupo)', 'error')
    }
    setJornadaGenerada(resultado)
  }

  function actualizarPartidoJornada(i, cambios) {
    setJornadaGenerada(prev => prev.map((p, idx) => idx === i ? { ...p, ...cambios } : p))
  }

  function handleEliminarParejaJornada(i) {
    const p = jornadaGenerada[i]
    if (!p || p.descanso) return
    setEditJornadaIdx(null)
    const nueva = jornadaGenerada.filter((_, idx) => idx !== i)
    nueva.push({ local: p.local, visitante: null, descanso: true })
    if (p.visitante) nueva.push({ local: p.visitante, visitante: null, descanso: true })
    setJornadaGenerada(nueva)
  }

  async function handleGuardarJornada() {
    if (jornadaGenerada.length === 0) return
    const sinHora = jornadaGenerada.filter(p => !p.descanso && p.visitante && !p.hora)
    if (sinHora.length > 0) return showMsg(`${sinHora.length} partido(s) quedaron sin hora/cancha por falta de cupo ese día — edítalos a mano (✏️ Editar) antes de guardar`, 'error')
    setLoadingPartido(true)
    const base = parseInt(configJornada.numero) || (fechas.length + 1)
    const reales = jornadaGenerada.filter(p => !p.descanso && p.visitante)
    const numeros = [...new Set(reales.map(p => p.jn ?? base))].sort((a, b) => a - b)
    let total = 0
    for (const num of numeros) {
      const delNum = reales.filter(p => (p.jn ?? base) === num)
      // fecha_inicio de la jornada = la más temprana entre sus partidos
      const fechasPartidos = delNum.map(p => p.fecha || configJornada.fecha)
      const fechaInicioJornada = fechasPartidos.reduce((a, b) => a < b ? a : b)
      const { data: fechaData, error: fechaErr } = await supabase.from('fechas').insert({
        tournament_id: id, numero: num, nombre: `Jornada ${num}`, fecha_inicio: fechaInicioJornada,
      }).select().single()
      if (fechaErr) { showMsg(`Error al crear la jornada ${num}${total > 0 ? ` (las anteriores ya se guardaron: ${total} partidos)` : ''}`, 'error'); setLoadingPartido(false); fetchPartidos(); fetchFechas(); return }
      const inserts = delNum.map(p => ({
        tournament_id: id, home_team_id: p.local.id, away_team_id: p.visitante.id,
        played_at: `${p.fecha || configJornada.fecha}T${p.hora || '08:00'}:00-05:00`, location: p.cancha?.nombre || null, cancha_id: p.cancha ? String(p.cancha.id) : null,
        matchday: num, fecha_id: fechaData.id,
        status: 'scheduled', fase: 'grupo',
      }))
      let { error } = await supabase.from('matches').insert(inserts)
      // Falta migracion_cancha_id_partidos.sql: se guarda igual, sin la cancha exacta.
      if (error && (error.message || '').includes('cancha_id')) ({ error } = await supabase.from('matches').insert(inserts.map(({ cancha_id, ...resto }) => resto)))
      if (error) { showMsg(`Error al guardar los partidos de la jornada ${num}`, 'error'); setLoadingPartido(false); fetchPartidos(); fetchFechas(); return }
      total += inserts.length
    }
    showMsg(`${numeros.length > 1 ? `${numeros.length} jornadas creadas` : 'Jornada creada'} con ${total} partidos ✓`)
    salirJornada(); setSubTab('partidos'); fetchPartidos(); fetchFechas()
    setLoadingPartido(false)
  }

  // Arrastrar equipos para intercambiarlos: usa Pointer Events (funciona con
  // mouse Y con dedo en celular) en vez del drag-and-drop nativo HTML5 que
  // no responde al tacto. dragEquipoRef guarda el origen de forma síncrona
  // (no depende del re-render de React) para que el seguimiento del dedo
  // nunca se pierda un frame.
  const dragEquipoRef = useRef(null)

  function iniciarDragEquipo(pi, slot) {
    const equipo = slot === 'local' ? jornadaGenerada[pi].local : jornadaGenerada[pi].visitante
    if (!equipo) return
    dragEquipoRef.current = { pi, slot, equipo }
    setDrag({ pi, slot, equipo })
    setDragOver(null)
  }
  function moverDragEquipo(clientX, clientY) {
    if (!dragEquipoRef.current) return
    const el = document.elementFromPoint(clientX, clientY)
    const slotEl = el?.closest('[data-drop-pi]')
    if (slotEl) setDragOver({ pi: parseInt(slotEl.dataset.dropPi, 10), slot: slotEl.dataset.dropSlot })
    else setDragOver(null)
  }
  function soltarDragEquipo(clientX, clientY) {
    if (!dragEquipoRef.current) return
    const drag = dragEquipoRef.current
    dragEquipoRef.current = null
    const el = document.elementFromPoint(clientX, clientY)
    const slotEl = el?.closest('[data-drop-pi]')
    if (!slotEl) { setDrag(null); setDragOver(null); return }
    ejecutarSwapEquipo(drag, parseInt(slotEl.dataset.dropPi, 10), slotEl.dataset.dropSlot)
  }
  function cancelarDragEquipo() { dragEquipoRef.current = null; setDrag(null); setDragOver(null) }

  function ejecutarSwapEquipo(drag, tpi, tslot) {
    if (drag.pi === tpi && drag.slot === tslot) { setDrag(null); setDragOver(null); return }
    const nueva = jornadaGenerada.map(p => ({ ...p }))
    if ((nueva[tpi].jn ?? null) !== (nueva[drag.pi].jn ?? null)) { showMsg('Solo puedes intercambiar equipos dentro de la misma jornada', 'error'); setDrag(null); setDragOver(null); return }

    // Dos equipos que descansan → crear un partido nuevo entre ellos
    if (drag.pi !== tpi && nueva[tpi].descanso && nueva[drag.pi].descanso) {
      const numPartidos = nueva.filter(p => !p.descanso).length
      const [hIni] = (configJornada.hora_inicio || '08:00').split(':').map(Number)
      const partidoNuevo = {
        local: nueva[tpi].local, visitante: nueva[drag.pi].local, jn: nueva[tpi].jn, fecha: nueva[tpi].semana || configJornada.fecha,
        cancha: canchas.length > 0 ? canchas[numPartidos % canchas.length] : null,
        hora: `${String(hIni + Math.floor(numPartidos / Math.max(canchas.length, 1))).padStart(2, '0')}:00`,
      }
      const sinFilas = nueva.filter((_, idx) => idx !== drag.pi && idx !== tpi)
      const idxPrimerDescanso = sinFilas.findIndex(p => p.descanso)
      if (idxPrimerDescanso === -1) sinFilas.push(partidoNuevo)
      else sinFilas.splice(idxPrimerDescanso, 0, partidoNuevo)
      setJornadaGenerada(sinFilas); setDrag(null); setDragOver(null)
      return
    }

    // Intercambio normal (también entre un partido y un equipo que descansa)
    const dest = tslot === 'local' ? nueva[tpi].local : nueva[tpi].visitante
    if (tslot === 'local') nueva[tpi].local = drag.equipo; else nueva[tpi].visitante = drag.equipo
    if (drag.slot === 'local') nueva[drag.pi].local = dest; else nueva[drag.pi].visitante = dest
    setJornadaGenerada(nueva); setDrag(null); setDragOver(null)
  }

  function vecesEnfrentados(idA, idB) {
    if (!idA || !idB) return 0
    return partidos.filter(p =>
      (p.home_team_id === idA && p.away_team_id === idB) ||
      (p.home_team_id === idB && p.away_team_id === idA)
    ).length
  }


  // Buscar mientras se escribe, pero sin disparar una consulta por cada
  // tecla (eso era lo que hacía parpadear la lista de resultados: se
  // borraba y volvía a aparecer en cada letra). Ahora el texto se actualiza
  // al toque, pero la consulta real espera 300ms de pausa al escribir — y
  // mientras llega, se deja la lista anterior en pantalla en vez de
  // vaciarla, así queda estática y solo se actualiza cuando hay resultado
  // nuevo de verdad.
  function buscarEquipos(q) {
    setBusquedaEquipo(q)
    setMostrarCrearEquipo(false)
    if (busquedaEquipoTimeoutRef.current) clearTimeout(busquedaEquipoTimeoutRef.current)
    if (!q.trim()) { setEquiposDisponibles([]); setLoadingEquipos(false); return }
    busquedaEquipoTimeoutRef.current = setTimeout(() => ejecutarBusquedaEquipos(q), 300)
  }

  async function ejecutarBusquedaEquipos(q) {
    setLoadingEquipos(true)
    // Búsqueda con ficha (nombre o cédula del dueño). Si la función de la base
    // todavía no existe, se usa la búsqueda de antes (solo por nombre).
    const { data: conFicha, error: errFicha } = await buscarEquiposFicha(q, id)
    if (!errFicha) {
      setEquiposDisponibles(conFicha)
    } else {
      const { data } = await supabase.from('teams').select('*').ilike('name', `%${q}%`).limit(10)
      const idsInscritos = equipos.map(e => e.id)
      setEquiposDisponibles((data || []).filter(e => !idsInscritos.includes(e.id)))
    }
    setLoadingEquipos(false)
  }

  // El organizador necesita que Golmebol le habilite cupo de equipos por
  // WhatsApp para este torneo específico (el admin lo sube desde "Editar
  // torneo"). El admin principal nunca tiene este límite.
  function cupoEquiposAlcanzado() {
    if (!esOrganizador) return false
    return equipos.length >= (torneo?.equipos_permitidos || 0)
  }
  function avisarCupoEquipos() {
    showMsg(`Alcanzaste el cupo de equipos habilitado para este torneo (${torneo?.equipos_permitidos || 0}). Escríbenos por el chat de ayuda para que Golmebol te habilite más.`, 'error')
  }

  async function handleAgregarEquipo(equipo) {
    if (agregandoEquipoRef.current) return // ya se está agregando — evita doble clic
    if (cupoEquiposAlcanzado()) return avisarCupoEquipos()
    agregandoEquipoRef.current = true
    try {
      const { error } = await supabase.from('tournament_teams').insert({ tournament_id: id, team_id: equipo.id })
      if (error) return showMsg('Error al agregar equipo', 'error')
      showMsg(`${equipo.name} agregado al torneo ✓`); cerrarModalEquipo(); fetchEquipos()
    } finally {
      agregandoEquipoRef.current = false
    }
  }

  function abrirCrearEquipo() {
    // Si lo que se buscó fue una cédula, va al campo de cédula (no al nombre del equipo)
    const buscoCedula = /^[0-9 .,]+$/.test((busquedaEquipo || '').trim())
    setNuevoEquipoForm({ name: buscoCedula ? '' : busquedaEquipo, city: '', representante_nombre: '', representante_cedula: buscoCedula ? busquedaEquipo.replace(/\D/g, '') : '', representante_telefono: '' })
    setEquiposDeCedula([])
    setPasoCrear('cedula'); setCedulaConsultada(false)
    setPersonaCedulaNuevoEquipo(null)
    setNuevoEquipoLogo(null); setNuevoEquipoLogoPreview(null)
    setMostrarCrearEquipo(true)
    // Si lo que se buscó ya era una cédula, se consulta de una vez
    if (buscoCedula && esCedulaValida(busquedaEquipo)) continuarConCedula(busquedaEquipo)
  }

  // La cédula solo debe tener UN nombre en toda la plataforma. Primero se
  // busca si ya es un jugador/árbitro registrado; si no, si ya es dueño de
  // otro equipo. En cualquier caso se autocompletan nombre y teléfono.
  async function buscarDuenoPorCedulaNuevoEquipo(cedula) {
    const c = (cedula || '').trim()
    if (!c) { setPersonaCedulaNuevoEquipo(null); setEquiposDeCedula([]); return [] }
    // ¿Esa cédula ya es dueña de uno o varios equipos? Se muestran ANTES de
    // pedir el nombre, para escoger el que es (o agregar uno nuevo a esa
    // cédula). Una cédula de relleno (0000000...) no cuenta.
    let lista = []
    if (esCedulaValida(c)) {
      const { data: delDueno } = await buscarEquiposFicha(c.replace(/\D/g, ''), id)
      lista = (delDueno || []).filter(e => e.por_cedula)
    }
    setEquiposDeCedula(lista)
    const persona = await buscarPersonaPorCedula(c)
    if (persona) {
      setPersonaCedulaNuevoEquipo(persona)
      setNuevoEquipoForm(f => ({ ...f, representante_nombre: persona.name || '', representante_telefono: persona.telefono || '' }))
      showMsg(`👤 ${persona.name} ya está registrado en Golmebol — datos completados`)
      return lista
    }
    setPersonaCedulaNuevoEquipo(null)
    const equipo = await buscarDuenoEquipoPorCedula(c)
    if (equipo) {
      setNuevoEquipoForm(f => ({ ...f, representante_nombre: equipo.representante_nombre || '', representante_telefono: equipo.representante_telefono || '' }))
      showMsg(`👤 Dueño encontrado: ${equipo.representante_nombre} — datos completados`)
    }
    return lista
  }

  // PASO 1 de crear equipo: se pide primero la cédula del dueño. Si ya tiene
  // equipos, se muestran para escoger uno (o agregar otro nuevo a esa cédula);
  // si no tiene ninguno, se pasa directo a los datos del equipo.
  async function continuarConCedula(cedulaParam) {
    const c = String(cedulaParam ?? nuevoEquipoForm.representante_cedula ?? '').replace(/\D/g, '')
    if (!c) return showMsg('Escribe la cédula del dueño del equipo', 'error')
    setConsultandoCedula(true)
    try {
      setNuevoEquipoForm(f => ({ ...f, representante_cedula: c }))
      const lista = await buscarDuenoPorCedulaNuevoEquipo(c)
      setCedulaConsultada(true)
      if (lista.length === 0) { setMostrarCrearEquipo(true); setPasoCrear('datos') }
    } finally {
      setConsultandoCedula(false)
    }
  }

  // Sube el escudo de un equipo ya creado: lo comprime (igual que al editar el
  // equipo — una foto de celular pesada hacía fallar la subida sin avisar),
  // le pone una extensión segura y revisa CADA paso. Devuelve { url } o { error }.
  async function subirEscudoEquipo(teamId, file) {
    try {
      const { archivo } = await prepararLogoParaSubir(file, { maxSize: 500 })
      const tipo = archivo.type || ''
      const ext = tipo.includes('png') ? 'png' : tipo.includes('webp') ? 'webp' : tipo.includes('gif') ? 'gif' : 'jpg'
      const path = `logos/${teamId}.${ext}`
      const { error: errSubida } = await supabase.storage.from('teams').upload(path, archivo, { upsert: true, contentType: tipo || 'image/jpeg' })
      if (errSubida) return { error: errSubida.message || 'no se pudo subir la imagen' }
      const { data: urlData } = supabase.storage.from('teams').getPublicUrl(path)
      // .select('id'): si la base de datos ignora el cambio por permisos NO da
      // error, solo devuelve 0 filas — así se detecta en vez de fingir éxito.
      const { data: filas, error: errGuardar } = await supabase.from('teams').update({ logo_url: urlData.publicUrl }).eq('id', teamId).select('id')
      if (errGuardar) return { error: errGuardar.message || 'no se pudo guardar el escudo' }
      if (!filas || !filas.length) return { error: 'sin permiso para editar este equipo' }
      return { url: urlData.publicUrl }
    } catch (e) {
      return { error: e?.message || 'error desconocido' }
    }
  }

  function handleNuevoEquipoLogo(file) {
    if (!file) return
    setNuevoEquipoLogo(file)
    setNuevoEquipoLogoPreview(URL.createObjectURL(file))
  }

  function cerrarModalEquipo() {
    if (busquedaEquipoTimeoutRef.current) clearTimeout(busquedaEquipoTimeoutRef.current)
    setShowAgregarEquipo(false); setBusquedaEquipo(''); setEquiposDisponibles([])
    setMostrarCrearEquipo(false); setNuevoEquipoForm({ name: '', city: '', representante_nombre: '', representante_cedula: '', representante_telefono: '' }); setPersonaCedulaNuevoEquipo(null); setEquiposDeCedula([]); setPasoCrear('cedula'); setCedulaConsultada(false); setModoBusquedaNombre(false)
    setNuevoEquipoLogo(null); setNuevoEquipoLogoPreview(null)
  }

  // Crea el equipo (con su representante y escudo) y lo inscribe en el torneo en el mismo paso
  // Inscribir al torneo un equipo que YA existe (evita duplicarlo y conserva su historia)
  async function usarEquipoExistente(e) {
    if (agregandoEquipoRef.current) return
    if (cupoEquiposAlcanzado()) return avisarCupoEquipos()
    agregandoEquipoRef.current = true
    try {
      const { error } = await supabase.from('tournament_teams').insert({ tournament_id: id, team_id: e.id })
      if (error) return showMsg('No se pudo inscribir (¿ya está en el torneo?)', 'error')
      showMsg(`${e.name} inscrito en el torneo ✓ — se conserva toda su historia`)
      setParecidosCrear([]); cerrarModalEquipo(); fetchEquipos()
    } finally {
      agregandoEquipoRef.current = false
    }
  }

  async function handleCrearEquipoYAgregar(forzar = false) {
    if (creandoEquipoRef.current) return // ya se está creando — evita doble clic
    if (cupoEquiposAlcanzado()) return avisarCupoEquipos()
    if (!nuevoEquipoForm.name.trim())                   return showMsg('El nombre del equipo es obligatorio', 'error')
    if (!nuevoEquipoForm.representante_nombre.trim())   return showMsg('El dueño/representante del equipo es obligatorio', 'error')
    if (!nuevoEquipoForm.representante_cedula.trim())   return showMsg('La cédula del dueño es obligatoria', 'error')
    if (!nuevoEquipoForm.representante_telefono.trim()) return showMsg('El teléfono del dueño es obligatorio', 'error')
    creandoEquipoRef.current = true
    try {
      // Antes de crear: ¿ya existe un equipo con nombre igual o parecido?
      // Crear un duplicado hace que la historia anterior (partidos, palmarés,
      // jugadores) quede huérfana en el equipo viejo.
      if (!forzar) {
        // La cédula ya se revisó en el paso 1 (y si el dueño eligió «otro equipo» no se le vuelve a preguntar): aquí solo se compara el NOMBRE
        const parecidos = await buscarEquiposParecidos(nuevoEquipoForm.name, { torneoId: id })
        if (parecidos.length > 0) { setParecidosCrear(parecidos); return }
      }
      setParecidosCrear([])
      setCreandoEquipo(true)
      // Último chequeo justo antes de guardar: si esta cédula ya está
      // registrada en algún lado, se usa ESE nombre/teléfono para no crear
      // el equipo con la cédula de una persona y el nombre de otra.
      let repNombre = nuevoEquipoForm.representante_nombre.trim(), repTelefono = nuevoEquipoForm.representante_telefono.trim()
      const identidad = await resolverIdentidadPorCedula(nuevoEquipoForm.representante_cedula)
      if (identidad) {
        if (identidad.nombre)   repNombre   = identidad.nombre
        if (identidad.telefono) repTelefono = identidad.telefono
      }
      let { data: nuevo, error } = await supabase.from('teams').insert({
        name: nuevoEquipoForm.name.trim(),
        city: nuevoEquipoForm.city.trim() || null,
        representante_nombre: repNombre,
        representante_cedula: nuevoEquipoForm.representante_cedula.trim(),
        representante_telefono: repTelefono || null,
      }).select().single()
      if (error && (error.message || '').includes('representante_cedula')) {
        // BD sin la migración de la cédula: crear sin ella para no bloquear
        ;({ data: nuevo, error } = await supabase.from('teams').insert({
          name: nuevoEquipoForm.name.trim(), city: nuevoEquipoForm.city.trim() || null,
          representante_nombre: repNombre,
          representante_telefono: repTelefono || null,
        }).select().single())
      }
      if (error) { showMsg('Error al crear el equipo', 'error'); return }
      // ORDEN IMPORTANTE: primero se inscribe el equipo en el torneo y DESPUÉS se
      // sube el escudo. Un organizador solo puede editar un equipo que ya está
      // inscrito en uno de sus torneos (política teams_update); si se actualizaba
      // el escudo antes de inscribirlo, la base de datos ignoraba el cambio sin
      // dar error y el equipo quedaba sin escudo.
      const { error: errorLink } = await supabase.from('tournament_teams').insert({ tournament_id: id, team_id: nuevo.id })
      if (errorLink) { showMsg('Equipo creado pero no se pudo inscribir en el torneo', 'error'); return }
      let errorEscudo = null
      if (nuevoEquipoLogo) {
        const r = await subirEscudoEquipo(nuevo.id, nuevoEquipoLogo)
        if (r.error) { errorEscudo = r.error; console.log('ERROR ESCUDO (crear equipo):', r.error) }
      }
      if (errorEscudo) showMsg(`${nuevo.name} creado e inscrito, pero el escudo NO se pudo subir (${errorEscudo}). Súbelo desde el equipo.`, 'error')
      else showMsg(`${nuevo.name} creado e inscrito en el torneo ✓`)
      limpiarBorrador('draft_crear_equipo_torneo')
      cerrarModalEquipo(); fetchEquipos()
    } finally {
      creandoEquipoRef.current = false
      setCreandoEquipo(false)
    }
  }

  async function handleQuitarEquipo(equipo) {
    if (!(await confirmar(`¿Quitar a ${equipo.name} del torneo?`))) return
    await supabase.from('tournament_teams').delete().eq('tournament_id', id).eq('team_id', equipo.id)
    showMsg(`${equipo.name} quitado del torneo`); fetchEquipos()
  }

  if (loading) return <div style={{ padding: '60px', textAlign: 'center', color: '#9aa0a6' }}>Cargando...</div>
  if (!id || id === 'undefined') return <Navigate to="/admin/torneos" replace/>
  if (!torneo)  return <div style={{ padding: '40px', textAlign: 'center', color: '#9aa0a6' }}>Torneo no encontrado</div>

  const partidosJugados    = partidos.filter(p => p.status === 'finished')
  const partidosPendientes = partidos.filter(p => p.status !== 'finished')

  const fcTorneo           = torneo.finanzas_config || {}
  // La pestaña de cuentas la ve el admin principal siempre, y el organizador
  // cuando marcó «llevar las cuentas» al crear el torneo (o puso precios).
  // Ya no depende de ningún plan: todos los torneos tienen las mismas funciones.
  const finanzasActivas    = esAdminRol || !!fcTorneo.llevar_cuentas || ((fcTorneo.precio_amarilla || 0) + (fcTorneo.precio_azul || 0) + (fcTorneo.precio_roja || 0)) > 0
  function toggleJornada(key) { setAbiertosJornada(prev => ({ ...prev, [key]: !prev[key] })) }

  function agruparPartidosPorJornada(lista) {
    const FASE_L = { grupo:'Fase de Grupos', octavos:'Octavos de Final', cuartos:'Cuartos de Final', semifinal:'Semifinales', tercero:'Tercer Puesto', final:'Final' }
    const FASE_ORDEN = { octavos:1, cuartos:2, semifinal:3, tercero:4, final:5 }
    const grupos = {}
    lista.forEach(p => {
      let key, label, esFase = false, faseOrden = 0
      if (p.fase === 'otra') {
        // Fase con nombre propio (repechaje, sétette, amistoso…): un bloque por nombre
        const nombre = nombreFaseOtra(p.ronda)
        key = `otro_${nombre}`; label = nombre
        esFase = true; faseOrden = 0
      } else if (p.fase && p.fase !== 'grupo') {
        key = `fase_${p.fase}`; label = FASE_L[p.fase]||p.fase
        esFase = true; faseOrden = FASE_ORDEN[p.fase] || 0
      } else if (p.matchday) {
        key = `jornada_${p.matchday}`; label = `Jornada ${p.matchday}`
      } else {
        const f = p.played_at ? new Date(p.played_at).toLocaleDateString('es-CO',{day:'2-digit',month:'long',year:'numeric'}) : 'Sin fecha'
        key = `fecha_${f}`; label = f
      }
      if (!grupos[key]) grupos[key] = { key, label, esFase, faseOrden, partidos:[], fechas:[], minTime: Infinity }
      grupos[key].partidos.push(p)
      if (p.played_at) {
        const t = new Date(p.played_at).getTime()
        if (t < grupos[key].minTime) grupos[key].minTime = t
        const fd = new Date(p.played_at).toLocaleDateString('es-CO',{weekday:'short',day:'2-digit',month:'short'})
        if (!grupos[key].fechas.includes(fd)) grupos[key].fechas.push(fd)
      }
    })
    // Las jornadas se acomodan por fecha y hora real del partido más
    // temprano de cada una (no por el número de jornada) — así si una
    // jornada se reprograma antes que otra, el orden que se ve refleja
    // cuándo se juega de verdad. Las eliminatorias siempre van al final.
    return Object.values(grupos).sort((a,b) => {
      if (a.esFase !== b.esFase) return a.esFase ? 1 : -1
      if (a.esFase && b.esFase) return a.faseOrden - b.faseOrden
      return a.minTime - b.minTime
    })
  }
  const tablaOrdenada      = calcTablaGeneral()

  // Valla menos vencida GLOBAL por equipo: a diferencia de la tabla general
  // (que en fase de grupos ya no cuenta partidos de eliminación directa),
  // los goles en contra acá deben seguir sumando aunque el torneo ya esté
  // en eliminatorias.
  function calcVallaEquipos() {
    return computeVallaEquipos(equipos, partidos, arquerosEquipos)
  }

  const faseActual         = torneo.fase_actual || 'grupos'
  const gruposFinalizados  = faseActual === 'eliminatorias'

  // Partidos de grupos vs eliminatorias
  const partidosGrupos = partidos.filter(p => !p.fase || p.fase === 'grupo')
  const partidosElim   = partidos.filter(p => p.fase && p.fase !== 'grupo')

  return (
    <div>
      {planillaPartido && (
        <PlanillaSegunPartido
          partido={planillaPartido}
          onClose={cerrarPlanilla}
          onGuardarResultado={async (local, visitante) => {
            const { error } = await supabase.from('matches').update({ home_score: local, away_score: visitante, status: 'finished' }).eq('id', planillaPartido.id)
            if (!error) {
              await resolverPrediccionesPartido(planillaPartido.id, local, visitante)
              showMsg('Resultado guardado ✓'); cerrarPlanilla(); fetchPartidos(); fetchBracket()
            }
          }}
        />
      )}

      {modalPartidoAdmin && (
        <ModalPartidoAdmin partido={modalPartidoAdmin} onClose={() => setModalPartidoAdmin(null)}/>
      )}

      {cargaRapidaPartido && (
        <ModalCargaRapidaResultado
          partido={cargaRapidaPartido}
          onClose={() => setCargaRapidaPartido(null)}
          onGuardado={() => { showMsg('Resultado guardado ✓'); fetchPartidos(); fetchBracket() }}
        />
      )}

      {showFlyerProgramacion && <FlyerProgramacion torneo={torneo} equipos={equipos} partidos={partidos} canchas={canchas} onClose={() => setShowFlyerProgramacion(false)}/>}

      {/* Confirmación al eliminar un partido — avisa qué más se borra */}
      {partidoAEliminar && (() => {
        const p = partidoAEliminar
        const esJugadoEliminar = p.status === 'finished'
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
            onClick={e => e.target === e.currentTarget && !eliminandoPartido && setPartidoAEliminar(null)}>
            <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '440px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontWeight: '700', color: '#202124', fontSize: '.95rem' }}>🗑️ Eliminar partido</div>
                <button onClick={() => !eliminandoPartido && setPartidoAEliminar(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
              </div>
              <div style={{ padding: '20px' }}>
                <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '4px' }}>{p.home?.name} vs {p.away?.name}</div>
                {p.played_at && <div style={{ fontSize: '.75rem', color: '#9aa0a6', marginBottom: '16px' }}>📅 {new Date(p.played_at).toLocaleDateString('es-CO',{weekday:'long',day:'2-digit',month:'long'})}</div>}

                <div style={{ background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '10px', padding: '14px 16px' }}>
                  <div style={{ fontSize: '.78rem', fontWeight: '800', color: '#d93025', marginBottom: '8px' }}>Esto es definitivo. Además del partido, también se borra:</div>
                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '.78rem', color: '#5f6368', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {esJugadoEliminar ? (
                      <>
                        <li>El resultado y la planilla (goles, tarjetas, faltas de cada jugador)</li>
                        <li>El MVP del partido, si se marcó alguno</li>
                        <li>Deja de contar en las estadísticas del torneo y ya no se le cobrará arbitraje a los equipos por este partido</li>
                        <li>Las predicciones y apuestas Predix 1x1 que otros jugadores hicieron sobre este partido</li>
                      </>
                    ) : (
                      <>
                        <li>Los árbitros asignados a este partido</li>
                        <li>Las predicciones y apuestas Predix 1x1 que ya se hayan hecho sobre este partido</li>
                      </>
                    )}
                  </ul>
                </div>

                <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
                  <button onClick={() => setPartidoAEliminar(null)} disabled={eliminandoPartido}
                    style={{ flex: 1, padding: '11px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.875rem', fontWeight: '600' }}>
                    Cancelar
                  </button>
                  <button onClick={() => handleEliminarPartidoConfirmado(p.id)} disabled={eliminandoPartido}
                    style={{ flex: 1, padding: '11px', background: '#d93025', border: 'none', borderRadius: '10px', cursor: eliminandoPartido ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '700', opacity: eliminandoPartido ? .7 : 1 }}>
                    {eliminandoPartido ? 'Eliminando...' : 'Sí, eliminar todo'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
      {/* Modal reemplazar equipo en una llave */}
      {reemplazoLlave && (() => {
        const disponibles = getEquiposParaReemplazo()
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
            onClick={e => e.target === e.currentTarget && setReemplazoLlave(null)}>
            <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '440px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>🔄 Reemplazar equipo en la llave</div>
                <button onClick={() => setReemplazoLlave(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
              </div>
              <div style={{ padding: '18px 20px' }}>
                <div style={{ fontSize: '.72rem', color: '#9aa0a6', marginBottom: '14px' }}>
                  Si un equipo clasificado no puede jugar, elige quién sale y qué equipo eliminado entra en su lugar.
                </div>
                <div style={{ fontSize: '.78rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>¿Quién no puede jugar?</div>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                  {[reemplazoLlave.teamA, reemplazoLlave.teamB].map(t => (
                    <button key={t.id} onClick={() => setEquipoSale(t.id)}
                      style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px', padding: '10px', borderRadius: '10px', cursor: 'pointer', border: equipoSale === t.id ? '2px solid #d93025' : '1px solid #dadce0', background: equipoSale === t.id ? '#fce8e6' : '#fff' }}>
                      <div style={{ width: '24px', height: '24px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={t.logo_url} name={t.name} size={24}/></div>
                      <span style={{ fontSize: '.8rem', fontWeight: '600', color: equipoSale === t.id ? '#d93025' : '#202124' }}>{t.name}</span>
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: '.78rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>¿Quién entra en su lugar?</div>
                {disponibles.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#9aa0a6', fontSize: '.8rem', border: '1px dashed #dadce0', borderRadius: '10px', marginBottom: '16px' }}>No hay equipos eliminados disponibles</div>
                ) : (
                  <div style={{ border: '1px solid #e8eaed', borderRadius: '10px', overflow: 'auto', maxHeight: '220px', marginBottom: '16px' }}>
                    {disponibles.map((eq, i) => (
                      <div key={eq.id} onClick={() => setEquipoEntra(eq.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 14px', cursor: 'pointer', borderBottom: i < disponibles.length - 1 ? '1px solid #f1f3f4' : 'none', background: equipoEntra === eq.id ? '#e6f4ea' : '#fff' }}>
                        <div style={{ width: '26px', height: '26px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={eq.logo_url} name={eq.name} size={26}/></div>
                        <span style={{ flex: 1, fontSize: '.8rem', fontWeight: equipoEntra === eq.id ? '700' : '500', color: '#202124' }}>{eq.name}</span>
                        {equipoEntra === eq.id && <span style={{ color: '#1e8e3e', fontWeight: '700' }}>✓</span>}
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button onClick={() => setReemplazoLlave(null)} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cancelar</button>
                  <button onClick={handleReemplazarEquipo} disabled={guardandoReemplazo || !equipoSale || !equipoEntra}
                    style={{ flex: 1, padding: '10px', background: guardandoReemplazo || !equipoSale || !equipoEntra ? '#dadce0' : '#e8710a', border: 'none', borderRadius: '8px', cursor: guardandoReemplazo || !equipoSale || !equipoEntra ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                    {guardandoReemplazo ? 'Guardando...' : 'Reemplazar'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Modal registrar penales (llave empatada) */}
      {partidoPenales && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={e => e.target === e.currentTarget && setPartidoPenales(null)}>
          <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '420px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>🎯 Definir ganador por penales</div>
              <button onClick={() => setPartidoPenales(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
            </div>
            <div style={{ padding: '18px 20px' }}>
              <div style={{ fontSize: '.78rem', color: '#5f6368', marginBottom: '14px', textAlign: 'center' }}>
                {partidoPenales.home?.name} {partidoPenales.home_score} — {partidoPenales.away_score} {partidoPenales.away?.name}
                <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '2px' }}>El partido quedó empatado — ingresa el resultado de la tanda de penales</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                <div>
                  <label style={labelStyle}>Penales {partidoPenales.home?.name} *</label>
                  <input type="number" min="0" value={penalesForm.local} onChange={e => setPenalesForm(f => ({ ...f, local: e.target.value }))} style={{ ...inputStyle, textAlign: 'center', fontWeight: '700', fontSize: '1.1rem' }} placeholder="0"/>
                </div>
                <div>
                  <label style={labelStyle}>Penales {partidoPenales.away?.name} *</label>
                  <input type="number" min="0" value={penalesForm.visitante} onChange={e => setPenalesForm(f => ({ ...f, visitante: e.target.value }))} style={{ ...inputStyle, textAlign: 'center', fontWeight: '700', fontSize: '1.1rem' }} placeholder="0"/>
                </div>
              </div>
              {penalesForm.local !== '' && penalesForm.visitante !== '' && penalesForm.local !== penalesForm.visitante && (
                <div style={{ fontSize: '.78rem', color: '#1e8e3e', fontWeight: '700', textAlign: 'center', marginBottom: '12px' }}>
                  🏆 Ganador: {parseInt(penalesForm.local) > parseInt(penalesForm.visitante) ? partidoPenales.home?.name : partidoPenales.away?.name}
                </div>
              )}
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => setPartidoPenales(null)} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cancelar</button>
                <button onClick={handleGuardarPenales} disabled={guardandoPenales}
                  style={{ flex: 1, padding: '10px', background: guardandoPenales ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: guardandoPenales ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                  {guardandoPenales ? 'Guardando...' : 'Guardar penales'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {msg && (
        <div style={{ position: 'fixed', top: '1rem', left: '50%', transform: 'translateX(-50%)', background: msg.type === 'error' ? '#d93025' : '#1e8e3e', color: '#fff', borderRadius: '8px', padding: '10px 24px', zIndex: 200, fontSize: '.875rem', boxShadow: '0 4px 12px rgba(0,0,0,.2)' }}>
          {msg.text}
        </div>
      )}


      {msg && (
        <div style={{ position: 'fixed', top: '1rem', left: '50%', transform: 'translateX(-50%)', background: msg.type === 'error' ? '#d93025' : '#1e8e3e', color: '#fff', borderRadius: '8px', padding: '10px 24px', zIndex: 200, fontSize: '.875rem', boxShadow: '0 4px 12px rgba(0,0,0,.2)' }}>
          {msg.text}
        </div>
      )}

      {/* Modales resultado / editar torneo / editar partido / agregar equipo */}
      {editandoPartido && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '360px', boxShadow: '0 8px 32px rgba(0,0,0,.2)' }}>
            <div style={{ fontWeight: '600', color: '#202124', fontSize: '1rem', marginBottom: '20px', textAlign: 'center' }}>Ingresar resultado</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
              <div style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ fontWeight: '600', color: '#202124', fontSize: '.875rem', marginBottom: '8px' }}>{editandoPartido.home?.name}</div>
                <input type="number" min="0" value={scoreHome} onChange={e => setScoreHome(e.target.value)} style={{ width: '80px', textAlign: 'center', fontSize: '2rem', fontWeight: '700', padding: '8px', border: '2px solid #1a73e8', borderRadius: '8px', outline: 'none', color: '#202124' }}/>
              </div>
              <div style={{ fontWeight: '700', color: '#9aa0a6', fontSize: '1.2rem' }}>—</div>
              <div style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ fontWeight: '600', color: '#202124', fontSize: '.875rem', marginBottom: '8px' }}>{editandoPartido.away?.name}</div>
                <input type="number" min="0" value={scoreAway} onChange={e => setScoreAway(e.target.value)} style={{ width: '80px', textAlign: 'center', fontSize: '2rem', fontWeight: '700', padding: '8px', border: '2px solid #1a73e8', borderRadius: '8px', outline: 'none', color: '#202124' }}/>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={handleGuardarResultado} disabled={guardando} style={{ flex: 1, padding: '10px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500', opacity: guardando ? .7 : 1 }}>
                {guardando ? 'Guardando...' : 'Guardar resultado'}
              </button>
              <button onClick={() => { setEditandoPartido(null); setScoreHome(''); setScoreAway('') }} style={{ padding: '10px 16px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368' }}><X size={16}/></button>
            </div>
          </div>
        </div>
      )}

      {modalDescuento && (() => {
        const items = descuentos.filter(d => d.team_id === modalDescuento.equipo.id)
        const total = items.reduce((a, d) => a + (Number(d.puntos) || 0), 0)
        return (
          <div onClick={() => setModalDescuento(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 110, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px' }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: '16px', padding: '22px', width: '440px', maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,.25)' }}>
              <div style={{ fontWeight: 700, color: '#202124', fontSize: '1rem' }}>Descontar puntos</div>
              <div style={{ color: '#5f6368', fontSize: '.85rem', margin: '2px 0 14px' }}>{modalDescuento.equipo.name}{items.length > 0 ? ` · ajuste actual: ${total > 0 ? '+' : ''}${total} pts` : ''}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {[{ v: -1, t: '➖ Quitar puntos', c: '#d93025', bg: '#fce8e6' }, { v: 1, t: '➕ Sumar (corregir)', c: '#1e8e3e', bg: '#e6f4ea' }].map(o => (
                    <button key={o.v} type="button" onClick={() => setFormDescuento(f => ({ ...f, signo: o.v }))}
                      style={{ flex: 1, padding: '10px 6px', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '.8rem', border: `2px solid ${formDescuento.signo === o.v ? o.c : '#dadce0'}`, background: formDescuento.signo === o.v ? o.bg : '#fff', color: formDescuento.signo === o.v ? o.c : '#5f6368' }}>{o.t}</button>
                  ))}
                </div>
                <div>
                  <label style={labelStyle}>Cantidad de puntos</label>
                  <input type="number" min="1" inputMode="numeric" value={formDescuento.puntos} onChange={e => setFormDescuento(f => ({ ...f, puntos: e.target.value }))} style={{ ...inputStyle, textAlign: 'center', fontSize: '1.1rem', fontWeight: 700 }} placeholder="Ej: 3"/>
                </div>
                <div>
                  <label style={labelStyle}>Motivo (lo ve todo el público en la tabla)</label>
                  <input value={formDescuento.motivo} onChange={e => setFormDescuento(f => ({ ...f, motivo: e.target.value }))} style={inputStyle} placeholder="Ej: Alineación indebida en la fecha 4" maxLength={120}/>
                </div>
                <button onClick={guardarDescuento} disabled={guardandoDescuento}
                  style={{ background: formDescuento.signo < 0 ? '#d93025' : '#1e8e3e', color: '#fff', border: 'none', borderRadius: '10px', padding: '12px', fontWeight: 800, fontSize: '.9rem', cursor: guardandoDescuento ? 'wait' : 'pointer', opacity: guardandoDescuento ? .7 : 1 }}>
                  {guardandoDescuento ? 'Guardando…' : formDescuento.signo < 0 ? 'Aplicar descuento' : 'Sumar puntos'}
                </button>
              </div>
              {items.length > 0 && (
                <div style={{ marginTop: '18px' }}>
                  <div style={{ fontWeight: 700, color: '#202124', fontSize: '.82rem', marginBottom: '8px' }}>Historial de este equipo</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {items.map(d => (
                      <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', padding: '8px 10px' }}>
                        <span style={{ fontWeight: 800, color: d.puntos < 0 ? '#d93025' : '#1e8e3e', minWidth: 52, fontSize: '.85rem' }}>{d.puntos > 0 ? '+' : ''}{d.puntos} pts</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: '.78rem', color: '#3c4043', wordBreak: 'break-word' }}>
                          {d.motivo}
                          {d.created_at && <span style={{ display: 'block', color: '#9aa0a6', fontSize: '.68rem' }}>{new Date(d.created_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                        </span>
                        <button onClick={() => borrarDescuento(d)} style={{ background: borrarDescuentoId === d.id ? '#d93025' : '#fff', color: borrarDescuentoId === d.id ? '#fff' : '#d93025', border: '1px solid #d93025', borderRadius: '8px', padding: '6px 9px', fontSize: '.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                          {borrarDescuentoId === d.id ? '¿Seguro?' : 'Quitar'}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '6px' }}>Al quitar un descuento los puntos vuelven a la tabla.</div>
                </div>
              )}
              <button onClick={() => setModalDescuento(null)} style={{ marginTop: '16px', width: '100%', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', padding: '10px', fontWeight: 600, color: '#5f6368', cursor: 'pointer' }}>Cerrar</button>
            </div>
          </div>
        )
      })()}
      {editandoTorneo && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '420px', maxWidth: '100%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,.2)' }}>
            <div style={{ fontWeight: '600', color: '#202124', fontSize: '1rem', marginBottom: '20px' }}>Editar torneo</div>
            <div className="gm-stagger" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[{ label: 'Nombre', key: 'name' }, { label: 'Ciudad', key: 'city' }, { label: 'Temporada', key: 'season' }, { label: 'Categoría', key: 'categoria' }].map(f => (
                <div key={f.key}><label style={labelStyle}>{f.label}</label><input value={formTorneo[f.key] || ''} onChange={e => setFormTorneo(p => ({ ...p, [f.key]: e.target.value }))} style={inputStyle}/></div>
              ))}
              <div><label style={labelStyle}>Modalidad</label><select value={formTorneo.modalidad || ''} onChange={e => setFormTorneo(p => ({ ...p, modalidad: e.target.value }))} style={inputStyle}><option value="">Seleccionar...</option>{Array.from({ length: 10 }, (_, i) => `Fútbol ${i + 2}`).map(m => <option key={m}>{m}</option>)}</select></div>
              <div>
                <label style={labelStyle}>Duración de cada tiempo (minutos)</label>
                <input type="number" min="1" value={formTorneo.duracion_tiempo_min ?? ''} onChange={e => setFormTorneo(p => ({ ...p, duracion_tiempo_min: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={inputStyle} placeholder="Automático según modalidad"/>
                <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Lo usa el cronómetro de la planilla del árbitro. Vacío = 20 min (Fútbol 5), 25 min (Fútbol 7) o 45 min (Fútbol 11) según la modalidad de arriba.</div>
              </div>
              <CampoInicioAutomatico valor={formTorneo.cronometro_auto_min ?? ''} onChange={v => setFormTorneo(p => ({ ...p, cronometro_auto_min: v }))}/>
              <div><label style={labelStyle}>Género</label><select value={formTorneo.genero || ''} onChange={e => setFormTorneo(p => ({ ...p, genero: e.target.value }))} style={inputStyle}><option value="">Seleccionar...</option><option>Masculino</option><option>Femenino</option><option>Mixto</option></select></div>
              <div>
                <label style={labelStyle}>Sistema de puntos (victoria / empate / derrota)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input type="number" min="0" value={formTorneo.pts_victoria ?? 3} onChange={e => setFormTorneo(p => ({ ...p, pts_victoria: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={{ ...inputStyle, textAlign: 'center' }} placeholder="Victoria"/>
                  <input type="number" min="0" value={formTorneo.pts_empate ?? 1} onChange={e => setFormTorneo(p => ({ ...p, pts_empate: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={{ ...inputStyle, textAlign: 'center' }} placeholder="Empate"/>
                  <input type="number" min="0" value={formTorneo.pts_derrota ?? 0} onChange={e => setFormTorneo(p => ({ ...p, pts_derrota: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={{ ...inputStyle, textAlign: 'center' }} placeholder="Derrota"/>
                </div>
                <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Cuánto suma cada equipo en la tabla de posiciones según el resultado (ej: 3-1-0 o 2-1-0)</div>
              </div>
              <div>
                <label style={labelStyle}>🏆 Partido ganado por W (el otro equipo no se presentó)<AyudaTermino texto="W: el otro equipo no se presentó, así que el partido se da por ganado sin jugarlo." /></label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <div style={{ flex: 1 }}>
                    <input type="number" min="0" value={formTorneo.w_goles_ganador ?? 3} onChange={e => setFormTorneo(p => ({ ...p, w_goles_ganador: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={{ ...inputStyle, textAlign: 'center' }} placeholder="Goles"/>
                    <div style={{ fontSize: '.66rem', color: '#9aa0a6', marginTop: '3px', textAlign: 'center' }}>Goles del ganador ({formTorneo.w_goles_ganador === '' || formTorneo.w_goles_ganador === undefined ? 3 : formTorneo.w_goles_ganador} - 0)</div>
                  </div>
                  <div style={{ flex: 1 }}>
                    <input type="number" min="0" value={formTorneo.w_puntos_ganador ?? ''} onChange={e => setFormTorneo(p => ({ ...p, w_puntos_ganador: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={{ ...inputStyle, textAlign: 'center' }} placeholder={`Victoria (${formTorneo.pts_victoria === '' ? 3 : (formTorneo.pts_victoria ?? 3)})`}/>
                    <div style={{ fontSize: '.66rem', color: '#9aa0a6', marginTop: '3px', textAlign: 'center' }}>Puntos del ganador (vacío = los de una victoria)</div>
                  </div>
                </div>
              </div>
              {(esOrganizador || esAdminRol) && (
                <div>
                  <label style={labelStyle}>Límite de jugadores por equipo</label>
                  <input type="number" min="1" value={formTorneo.limite_jugadores_equipo ?? ''} onChange={e => setFormTorneo(p => ({ ...p, limite_jugadores_equipo: e.target.value === '' ? '' : parseInt(e.target.value, 10) }))} style={inputStyle} placeholder="Sin límite"/>
                  <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Máximo de jugadores por equipo en este torneo. Vacío = sin límite. Aplica igual para todos los equipos inscritos.</div>
                </div>
              )}
              {(esOrganizador || esAdminRol) && (
                <div>
                  <label style={labelStyle}>Inscripción de jugadores hasta cuándo</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {[
                      ['sin_limite', 'Sin fecha de cierre'],
                      ['fecha', 'Hasta una fecha'],
                      ['fase_grupos', 'Hasta que termine la fase de grupos (se cierra solo al empezar las eliminatorias)'],
                    ].map(([valor, titulo]) => {
                      const activo = (formTorneo.inscripcion_jugadores_modo || 'sin_limite') === valor
                      return (
                        <label key={valor} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '9px 11px', borderRadius: '9px', cursor: 'pointer', border: `1.5px solid ${activo ? '#1a73e8' : '#e8eaed'}`, background: activo ? '#e8f0fe' : '#fff', fontSize: '.82rem', fontWeight: '600', color: '#202124' }}>
                          <input type="radio" name="inscripcion_jugadores_modo_edit" checked={activo} onChange={() => setFormTorneo(p => ({ ...p, inscripcion_jugadores_modo: valor }))} style={{ marginTop: '2px' }}/>
                          <span>{titulo}</span>
                        </label>
                      )
                    })}
                  </div>
                  {formTorneo.inscripcion_jugadores_modo === 'fecha' && (
                    <div style={{ marginTop: '8px' }}>
                      <input type="date" value={formTorneo.inscripcion_jugadores_hasta || ''} onChange={e => setFormTorneo(p => ({ ...p, inscripcion_jugadores_hasta: e.target.value }))} style={inputStyle}/>
                      <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Último día para inscribir (hasta las 11:59 p. m., hora de Colombia).</div>
                    </div>
                  )}
                  <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Los dueños de los equipos inscriben y quitan sus jugadores desde su perfil, sin pasarse del límite de arriba y solo mientras esté abierta. Tú siempre puedes dar un cupo extra.</div>
                </div>
              )}
              {esAdminRol && torneo.organizador_id && (
                <div>
                  <label style={labelStyle}>Cupo de equipos habilitados (organizador)</label>
                  <input type="number" min="0" value={formTorneo.equipos_permitidos ?? 0} onChange={e => setFormTorneo(p => ({ ...p, equipos_permitidos: parseInt(e.target.value) || 0 }))} style={inputStyle}/>
                  <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Cuántos equipos puede crear/agregar el organizador en este torneo. Sube este número cuando pida más por WhatsApp.</div>
                </div>
              )}
              {(esOrganizador || esAdminRol) && (
                <div>
                  <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={formTorneo.requiere_cedula !== false} onChange={e => setFormTorneo(p => ({ ...p, requiere_cedula: e.target.checked }))} style={{ width: '15px', height: '15px', cursor: 'pointer' }}/>
                    Exigir foto de cédula al registrar jugadores
                  </label>
                  <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Si lo desactivas, los jugadores nuevos podrán registrarse en el link público sin subir la foto de la cédula (frontal y trasera).</div>
                </div>
              )}
              {(esOrganizador || esAdminRol) && (
                <div>
                  <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={formTorneo.registro_simple === true} onChange={e => setFormTorneo(p => ({ ...p, registro_simple: e.target.checked }))} style={{ width: '15px', height: '15px', cursor: 'pointer' }}/>
                    Registro simple (solo nombre y cédula, sin confirmación)
                  </label>
                  <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>Para torneos internacionales o de paso: en el link público, los jugadores nuevos solo llenan nombre y cédula — sin teléfono, ciudad, género, fecha de nacimiento, posición, fotos de cédula ni el código de confirmación por WhatsApp.</div>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '20px' }}>
              <button onClick={handleGuardarTorneo} style={{ flex: 1, padding: '10px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500' }}>Guardar</button>
              <button onClick={() => setEditandoTorneo(false)} style={{ padding: '10px 16px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368' }}><X size={16}/></button>
            </div>
          </div>
        </div>
      )}

      {editandoPartidoForm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '420px', maxWidth: '100%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,.2)' }}>
            <div style={{ fontWeight: '600', color: '#202124', fontSize: '1rem', marginBottom: '6px' }}>Editar partido</div>
            <div style={{ fontSize: '.8rem', color: '#5f6368', marginBottom: '20px' }}>{editandoPartidoForm.home?.name} vs {editandoPartidoForm.away?.name}</div>
            <div className="gm-stagger" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
                <div><label style={labelStyle}>Fecha *</label><input type="date" value={formEditPartido.played_at || ''} onChange={e => setFormEditPartido(p => ({ ...p, played_at: e.target.value }))} style={inputStyle}/></div>
                <div><label style={labelStyle}>Hora *</label><input type="time" value={formEditPartido.hora || ''} onChange={e => setFormEditPartido(p => ({ ...p, hora: e.target.value }))} style={inputStyle}/></div>
              </div>
              <div><label style={labelStyle}>Cancha (obligatoria)</label><select value={formEditPartido.cancha_id || ''} onChange={e => { const c = canchas.find(x => String(x.id) === e.target.value); setFormEditPartido(p => ({ ...p, cancha_id: c ? String(c.id) : '', location: c ? c.nombre : '' })) }} style={inputStyle}><option value="">{formEditPartido.location && !formEditPartido.cancha_id ? `${formEditPartido.location} (elige escenario)` : 'Elige la cancha...'}</option>{canchas.map(c => <option key={c.id} value={String(c.id)}>{etiquetaCancha(c)}</option>)}</select></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginLeft: '-10px' }}>
                {(() => {
                  const opts = { fecha: formEditPartido.played_at, hora: formEditPartido.hora, canchaId: formEditPartido.cancha_id, excluirId: editandoPartidoForm.id }
                  return <AvisosRotacion items={[
                    { nombre: editandoPartidoForm.home?.name, a: analizarRotacionEquipo(partidos, editandoPartidoForm.home_team_id, opts, canchas) },
                    { nombre: editandoPartidoForm.away?.name, a: analizarRotacionEquipo(partidos, editandoPartidoForm.away_team_id, opts, canchas) },
                  ]}/>
                })()}
              </div>
              <div><label style={labelStyle}>Jornada #</label><input type="number" value={formEditPartido.matchday || ''} onChange={e => setFormEditPartido(p => ({ ...p, matchday: e.target.value }))} style={inputStyle} placeholder="1"/></div>
              <div><label style={labelStyle}>Fase</label><select value={formEditPartido.fase || 'grupo'} onChange={e => setFormEditPartido(p => ({ ...p, fase: e.target.value }))} style={inputStyle}>{(formEditPartido.fase === 'otra' ? [...FASES, { value: 'otra', label: '✨ Otra fase' }] : FASES).map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></div>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '20px' }}>
              <button onClick={handleGuardarEditPartido} style={{ flex: 1, padding: '10px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500' }}>Guardar cambios</button>
              <button onClick={() => setEditandoPartidoForm(null)} style={{ padding: '10px 16px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368' }}><X size={16}/></button>
            </div>
          </div>
        </div>
      )}

      {showAgregarEquipo && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '24px 20px', width: '440px', maxWidth: 'calc(100vw - 16px)', boxSizing: 'border-box', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div style={{ fontWeight: '600', color: '#202124', fontSize: '1rem' }}>Agregar equipo al torneo</div>
              <button onClick={cerrarModalEquipo} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6' }}><X size={18}/></button>
            </div>

            {!mostrarCrearEquipo && modoBusquedaNombre && (
              <>
                <button onClick={() => { setModoBusquedaNombre(false); setBusquedaEquipo(''); setEquiposDisponibles([]) }} style={{ background: 'none', border: 'none', color: '#1a73e8', fontWeight: 700, fontSize: '.82rem', cursor: 'pointer', padding: '0 0 10px' }}>← Buscar por cédula del dueño</button>
                <input value={busquedaEquipo} onChange={e => buscarEquipos(e.target.value)} placeholder="Nombre del equipo" style={{ ...inputStyle, marginBottom: '12px' }} autoFocus/>
                {!busquedaEquipo.trim() && (
                  <div style={{ background: '#e8f0fe', borderRadius: '10px', padding: '10px 12px', fontSize: '.8rem', color: '#174ea6', lineHeight: 1.45 }}>
                    Escribe el nombre para ver si el equipo <b>ya existe</b> en Golmebol. Si ya jugó otro torneo, usa el mismo: así se guarda toda su historia.
                  </div>
                )}
                {loadingEquipos && equiposDisponibles.length === 0 && <div style={{ textAlign: 'center', color: '#9aa0a6', fontSize: '.875rem', padding: '12px' }}>Buscando...</div>}
                {!loadingEquipos && busquedaEquipo && equiposDisponibles.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '16px 4px' }}>
                    <div style={{ color: '#9aa0a6', fontSize: '.875rem', marginBottom: '12px' }}>No se encontró ningún equipo con eso. Si es un equipo nuevo, créalo.</div>
                    <button onClick={abrirCrearEquipo} style={{ padding: '8px 18px', background: '#1e8e3e', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '600' }}>+ Crear equipo nuevo</button>
                  </div>
                )}
                {equiposDisponibles.length > 0 && (
                  <>
                    <div style={{ fontSize: '.8rem', color: '#5f6368', marginBottom: '10px', lineHeight: 1.4 }}>
                      Mira el <b>escudo</b>, el <b>dueño</b> y los <b>torneos</b> que ya jugó. Si es <b>el mismo equipo</b>, tócalo: así conserva toda su historia.
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
                      {[...equiposDisponibles].sort((a, b) => (a.en_este_torneo ? 1 : 0) - (b.en_este_torneo ? 1 : 0)).map(e => (
                        <FichaEquipo key={e.id} equipo={e}>
                          {e.en_este_torneo || e.desactivado_en_este_torneo ? null : (
                            <button onClick={() => handleAgregarEquipo(e)} style={{ width: '100%', padding: '11px', background: '#1a73e8', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.9rem', fontWeight: '800' }}>✓ Es este equipo — inscribirlo</button>
                          )}
                        </FichaEquipo>
                      ))}
                    </div>
                    <button onClick={abrirCrearEquipo} style={{ width: '100%', padding: '11px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.82rem' }}>Ninguno es mi equipo — crear uno nuevo</button>
                  </>
                )}
              </>
            )}

            {((mostrarCrearEquipo && pasoCrear === 'cedula') || (!mostrarCrearEquipo && !modoBusquedaNombre)) && (
              <div>
                <div style={{ display: 'inline-block', background: '#e8f0fe', color: '#174ea6', borderRadius: '8px', padding: '3px 10px', fontSize: '.72rem', fontWeight: 800, marginBottom: '10px' }}>PASO 1 DE 2</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#202124', marginBottom: '4px' }}>¿Cuál es la cédula del dueño?</div>
                <div style={{ fontSize: '.8rem', color: '#5f6368', marginBottom: '14px', lineHeight: 1.45 }}>
                  Así vemos si el dueño ya tiene equipos en Golmebol, y no se repite ninguno.
                </div>
                <input
                  value={nuevoEquipoForm.representante_cedula}
                  onChange={e => { setNuevoEquipoForm(f => ({ ...f, representante_cedula: e.target.value.replace(/\D/g, '') })); setCedulaConsultada(false); setEquiposDeCedula([]); setPersonaCedulaNuevoEquipo(null) }}
                  onKeyDown={e => { if (e.key === 'Enter') continuarConCedula() }}
                  placeholder="Número de cédula" inputMode="numeric" autoComplete="off" autoFocus
                  style={{ ...inputStyle, fontSize: '1.1rem', fontWeight: 700, letterSpacing: '.5px' }}/>
                {!cedulaConsultada && (
                  <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginTop: '6px' }}>Si no tienes la cédula todavía, escribe 0000000 y sigue.</div>
                )}

                {cedulaConsultada && equiposDeCedula.length > 0 && (
                  <div style={{ marginTop: '14px' }}>
                    <div style={{ fontSize: '.9rem', fontWeight: 800, color: '#202124', marginBottom: '4px' }}>
                      {personaCedulaNuevoEquipo?.name ? `${personaCedulaNuevoEquipo.name} ya tiene` : 'Esta cédula ya tiene'} {equiposDeCedula.length === 1 ? 'este equipo' : `estos ${equiposDeCedula.length} equipos`}
                    </div>
                    <div style={{ fontSize: '.78rem', color: '#5f6368', marginBottom: '10px' }}>¿Es uno de estos? Tócalo. Si es otro equipo distinto, agrégalo abajo.</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {[...equiposDeCedula].sort((a, b) => (a.en_este_torneo ? 1 : 0) - (b.en_este_torneo ? 1 : 0)).map(e => (
                        <FichaEquipo key={e.id} equipo={e}>
                          {e.en_este_torneo || e.desactivado_en_este_torneo ? null : (
                            <button type="button" onClick={() => usarEquipoExistente(e)} disabled={agregandoEquipoRef.current} style={{ width: '100%', padding: '12px', background: '#1e8e3e', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.92rem', fontWeight: '800' }}>✓ Es este equipo — inscribirlo</button>
                          )}
                        </FichaEquipo>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '16px' }}>
                  {cedulaConsultada && equiposDeCedula.length > 0 ? (
                    <button onClick={() => { setMostrarCrearEquipo(true); setPasoCrear('datos') }} style={{ width: '100%', padding: '12px', background: '#fff', border: '2px solid #1a73e8', borderRadius: '10px', cursor: 'pointer', color: '#1a73e8', fontSize: '.9rem', fontWeight: '800' }}>+ Es otro equipo: agregar un equipo nuevo a esta cédula</button>
                  ) : (
                    <button onClick={() => continuarConCedula()} disabled={consultandoCedula || !nuevoEquipoForm.representante_cedula} style={{ width: '100%', padding: '12px', background: '#1e8e3e', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.92rem', fontWeight: '800', opacity: (consultandoCedula || !nuevoEquipoForm.representante_cedula) ? .6 : 1 }}>{consultandoCedula ? 'Buscando...' : 'Continuar →'}</button>
                  )}
                  <button onClick={() => { setParecidosCrear([]); if (modoBusquedaNombre) setMostrarCrearEquipo(false); else cerrarModalEquipo() }} style={{ width: '100%', padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>{modoBusquedaNombre ? 'Volver' : 'Cancelar'}</button>
                  {!cedulaConsultada && (
                    <button onClick={() => { setMostrarCrearEquipo(false); setModoBusquedaNombre(true) }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#5f6368', fontSize: '.8rem', textDecoration: 'underline', padding: '6px' }}>No tengo la cédula: buscar el equipo por nombre</button>
                  )}
                </div>
              </div>
            )}

            {mostrarCrearEquipo && pasoCrear === 'datos' && (
              <div>
                <div style={{ display: 'inline-block', background: '#e8f0fe', color: '#174ea6', borderRadius: '8px', padding: '3px 10px', fontSize: '.72rem', fontWeight: 800, marginBottom: '10px' }}>PASO 2 DE 2</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#202124', marginBottom: '10px' }}>Datos del equipo nuevo</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f1f3f4', borderRadius: '10px', padding: '8px 12px', marginBottom: '14px' }}>
                  <div style={{ flex: 1, minWidth: 0, fontSize: '.8rem', color: '#3c4043' }}>
                    Cédula del dueño: <b>{nuevoEquipoForm.representante_cedula}</b>
                    {equiposDeCedula.length > 0 && <div style={{ fontSize: '.72rem', color: '#1a73e8', marginTop: '2px' }}>Ya tiene {equiposDeCedula.length} {equiposDeCedula.length === 1 ? 'equipo' : 'equipos'} · este será otro más</div>}
                  </div>
                  <button onClick={() => setPasoCrear('cedula')} style={{ background: 'none', border: 'none', color: '#1a73e8', fontWeight: 700, fontSize: '.78rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>Cambiar</button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <label style={{ width: '56px', height: '56px', borderRadius: '10px', border: '2px dashed #dadce0', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0, overflow: 'hidden', background: '#f8f9fa' }}>
                      {nuevoEquipoLogoPreview
                        ? <img src={nuevoEquipoLogoPreview} style={{ width: '100%', height: '100%', objectFit: 'contain' }}/>
                        : <Shield size={22} color="#9aa0a6"/>
                      }
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => handleNuevoEquipoLogo(e.target.files[0])}/>
                    </label>
                    <div>
                      <div style={{ fontSize: '.8rem', fontWeight: '600', color: '#202124' }}>Escudo del equipo</div>
                      <div style={{ fontSize: '.72rem', color: '#9aa0a6' }}>{nuevoEquipoLogoPreview ? 'Imagen seleccionada' : 'Opcional — puedes subirlo después'}</div>
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: '.75rem', color: '#5f6368', display: 'block', marginBottom: '4px' }}>Nombre del equipo *</label>
                    <input value={nuevoEquipoForm.name} onChange={e => setNuevoEquipoForm(f => ({ ...f, name: e.target.value }))} placeholder="Nombre del equipo" style={inputStyle} autoComplete="off" autoFocus/>
                  </div>
                  <div>
                    <label style={{ fontSize: '.75rem', color: '#5f6368', display: 'block', marginBottom: '4px' }}>Ciudad</label>
                    <input value={nuevoEquipoForm.city} onChange={e => setNuevoEquipoForm(f => ({ ...f, city: e.target.value }))} placeholder="Ciudad" style={inputStyle}/>
                  </div>
                  <div>
                    <label style={{ fontSize: '.75rem', color: '#5f6368', display: 'block', marginBottom: '4px' }}>Dueño / representante del equipo *</label>
                    <input value={nuevoEquipoForm.representante_nombre} onChange={e => setNuevoEquipoForm(f => ({ ...f, representante_nombre: e.target.value }))} placeholder="Nombre completo" style={inputStyle}/>
                    {personaCedulaNuevoEquipo && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#e8f0fe', border: '1px solid #aecbfa', borderRadius: '10px', padding: '8px 10px', marginTop: '6px' }}>
                        <span style={{ fontSize: '.78rem', color: '#202124' }}>👤 <strong>{personaCedulaNuevoEquipo.name}</strong> ya está registrado como {rolActualLabel(personaCedulaNuevoEquipo)}</span>
                      </div>
                    )}
                  </div>
                  <div>
                    <label style={{ fontSize: '.75rem', color: '#5f6368', display: 'block', marginBottom: '4px' }}>Teléfono del dueño *</label>
                    <input value={nuevoEquipoForm.representante_telefono} onChange={e => setNuevoEquipoForm(f => ({ ...f, representante_telefono: e.target.value }))} placeholder="300 000 0000" type="tel" style={inputStyle}/>
                  </div>
                </div>
                {parecidosCrear.length > 0 && (
                  <ModalEquipoParecido
                    equipos={parecidosCrear}
                    creando={creandoEquipo}
                    onUsar={usarEquipoExistente}
                    onCrearNuevo={() => handleCrearEquipoYAgregar(true)}
                    onCancelar={() => setParecidosCrear([])}
                  />
                )}
                <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
                  <button onClick={() => handleCrearEquipoYAgregar()} disabled={creandoEquipo} style={{ flex: 1, padding: '12px', background: '#1e8e3e', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.9rem', fontWeight: '800', opacity: creandoEquipo ? .7 : 1 }}>
                    {creandoEquipo ? 'Creando...' : '+ Crear e inscribir en el torneo'}
                  </button>
                  <button onClick={() => { setPasoCrear('cedula'); setParecidosCrear([]) }} style={{ padding: '12px 16px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368' }}>Volver</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <button onClick={() => navigate('/admin/torneos')} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'none', border: '1px solid #dadce0', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', color: '#5f6368', fontSize: '.875rem', marginBottom: '20px' }}>
        <ArrowLeft size={16}/> Volver a torneos
      </button>

      {/* Header torneo — compacto: los conteos (equipos/jugadores/partidos) ya se
          repiten más abajo en la pestaña Actividad y en cada pestaña específica,
          así que aquí solo queda la identidad del torneo (logo, nombre, datos clave). */}
      <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '12px 14px', marginBottom: '16px', boxShadow: '0 1px 3px rgba(0,0,0,.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '9px', background: '#e8f0fe', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
              {torneo.logo_url ? <img src={urlMini(torneo.logo_url, 72)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain' }}/> : <Trophy size={18} color="#1a73e8"/>}
            </div>
            <label style={{ position: 'absolute', bottom: '-4px', right: '-4px', width: '16px', height: '16px', borderRadius: '50%', background: '#1a73e8', border: '2px solid #fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
              <Camera size={8} color="#fff"/>
              <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async e => {
                const file0 = e.target.files[0]; if (!file0) return
                e.target.value = ''
                const { archivo: file, estado: estadoLogo } = await prepararLogoParaSubir(file0, { maxSize: 700, sinComprimir: true })
                const ext = file.name.split('.').pop(), path = `logos/${id}_${Date.now()}.${ext}`
                const { error: errSubida } = await supabase.storage.from('tournaments').upload(path, file, { upsert: true })
                if (errSubida) return showMsg('Error al subir el logo: ' + errSubida.message, 'error')
                const { data: urlData } = supabase.storage.from('tournaments').getPublicUrl(path)
                if (estadoLogo === 'quitado') await guardarOriginal('tournaments', urlData.publicUrl, file0)
                const { error: errGuardar } = await supabase.from('tournaments').update({ logo_url: urlData.publicUrl }).eq('id', id)
                if (errGuardar) return showMsg('Error al guardar el logo: ' + errGuardar.message, 'error')
                setFormMarca(f => ({ ...f, logo_url: urlData.publicUrl }))
                setTorneo(prev => ({ ...prev, logo_url: urlData.publicUrl }))
                showMsg('Logo actualizado ✓')
              }}/>
            </label>
          </div>
          <div style={{ flex: 1, minWidth: '160px' }}>
            <div style={{ fontSize: '1rem', fontWeight: '700', color: '#202124', lineHeight: 1.2, marginBottom: '3px' }}>{torneo.name}</div>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center', fontSize: '.68rem' }}>
              {torneo.season    && <span style={{ color: '#9aa0a6' }}>📅 {torneo.season}</span>}
              {torneo.city      && <span style={{ color: '#9aa0a6' }}>📍 {torneo.city}</span>}
              {torneo.modalidad && <span style={{ color: '#1a73e8', background: '#e8f0fe', borderRadius: '8px', padding: '1px 7px', fontWeight: '600' }}>{torneo.modalidad}</span>}
              {torneo.genero    && <span style={{ color: '#6c35de', background: '#f3e8fd', borderRadius: '8px', padding: '1px 7px', fontWeight: '600' }}>{torneo.genero}</span>}
              {torneo.categoria && <span style={{ color: '#5f6368', background: '#f1f3f4', borderRadius: '8px', padding: '1px 7px', fontWeight: '600' }}>{torneo.categoria}</span>}
              {gruposFinalizados && <span style={{ color: '#1e8e3e', background: '#e6f4ea', borderRadius: '8px', padding: '1px 7px', fontWeight: '700' }}>⚡ Eliminatorias</span>}
              {torneo.archivado && <span style={{ color: '#5f6368', background: '#f1f3f4', borderRadius: '8px', padding: '1px 7px', fontWeight: '700' }}>🗄️ Archivado</span>}
              {torneo.logo_url && (
                <button onClick={handleQuitarFondoLogoTorneo} disabled={uploadingLogoMarca} title="Quitar el fondo del logo del torneo (queda transparente)"
                  style={{ color: '#6c35de', background: '#fff', border: '1px solid #6c35de', borderRadius: '8px', padding: '1px 8px', fontWeight: '700', fontSize: '.68rem', cursor: uploadingLogoMarca ? 'default' : 'pointer', opacity: uploadingLogoMarca ? .6 : 1 }}>
                  ✨ Quitar fondo del logo
                </button>
              )}
              {torneo.logo_url && tieneOriginalLogoTorneo && (
                <button onClick={handleVolverOriginalLogoTorneo} disabled={uploadingLogoMarca} title="Volver al logo como estaba antes de quitarle el fondo"
                  style={{ color: '#5f6368', background: '#fff', border: '1px solid #9aa0a6', borderRadius: '8px', padding: '1px 8px', fontWeight: '700', fontSize: '.68rem', cursor: uploadingLogoMarca ? 'default' : 'pointer', opacity: uploadingLogoMarca ? .6 : 1 }}>
                  ↩️ Volver al original
                </button>
              )}
            </div>
            {ediciones.length > 1 && (
              <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center', fontSize: '.68rem', marginTop: '5px' }}>
                <span style={{ color: '#9aa0a6' }}>Ediciones:</span>
                {ediciones.map(e => (
                  <button key={e.id} onClick={() => e.id !== torneo.id && navigate(`/admin/torneos/${e.id}`)}
                    title={e.archivado ? `${e.name} (archivado)` : e.name}
                    style={{ border: 'none', borderRadius: '8px', padding: '1px 8px', fontWeight: '700', cursor: e.id === torneo.id ? 'default' : 'pointer',
                      background: e.id === torneo.id ? '#1a73e8' : '#f1f3f4', color: e.id === torneo.id ? '#fff' : '#5f6368', opacity: e.archivado && e.id !== torneo.id ? .7 : 1 }}>
                    Ed. {e.edicion || 1}{e.archivado ? ' 🗄️' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={async () => {
              const nuevo = !torneo.archivado
              if (!(await confirmar(nuevo ? `¿Archivar "${torneo.name}"? Desaparece de la lista principal de Torneos (no se borra nada, y se puede desarchivar cuando quieras).` : `¿Desarchivar "${torneo.name}"? Vuelve a aparecer en la lista principal de Torneos.`))) return
              const { error } = await supabase.from('tournaments').update({ archivado: nuevo }).eq('id', torneo.id)
              if (error) return showMsg(avisoMigracion('migracion_archivar_torneos.sql'), 'error')
              setTorneo(prev => ({ ...prev, archivado: nuevo }))
              showMsg(nuevo ? 'Torneo archivado ✓' : 'Torneo desarchivado ✓')
            }}
            title={torneo.archivado ? 'Desarchivar torneo' : 'Archivar torneo (sacarlo de la lista principal, sin borrar nada)'}
            style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', background: 'none', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '14px' }}>
            🗄️
          </button>
          <button onClick={() => abrirEditarTorneo(torneo)}
            title="Editar torneo"
            style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', background: 'none', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368' }}>
            <Pencil size={13}/>
          </button>
        </div>
      </div>

      {/* ── Torneo terminado: botón GRANDE para crear la siguiente edición ──
          Sale cuando ya se jugó la final (el árbol tiene campeón) o cuando ya se guardaron los logros del torneo. */}
      {(() => {
        const est = bracket.length > 0 ? getEstadoEliminatorias() : null
        const llaveFinal = est?.porFase?.final?.find(l => !(l.matches[0].ronda || '').toLowerCase().includes('tercer'))
        const campeonFinal = llaveFinal?.ganador || null
        if (!campeonFinal && !torneoFinalizado) return null
        const siguiente = ediciones.find(e => (e.edicion || 1) > (torneo.edicion || 1))
        const n = (torneo.edicion || 1) + 1
        if (siguiente) {
          return (
            <button type="button" onClick={() => navigate(`/admin/torneos/${siguiente.id}`)}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '14px 18px', marginBottom: 14, background: '#e6f4ea', border: '1px solid #b7e1c4', borderRadius: 14, cursor: 'pointer', color: '#188038', fontSize: '1rem', fontWeight: 800, fontFamily: 'inherit' }}>
              ✅ Ya creaste la {nombreEdicion(siguiente.edicion || n)} — ir ahí <ArrowRight size={18}/>
            </button>
          )
        }
        return (
          <div style={{ marginBottom: 16, borderRadius: 16, padding: isMobile ? '18px 16px' : '22px 24px', background: 'linear-gradient(135deg, #0b0e12 0%, #19202a 100%)', color: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,.18)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: '2.2rem', lineHeight: 1 }}>🏆</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '.75rem', fontWeight: 800, letterSpacing: '.14em', color: '#c8f53c' }}>EL TORNEO YA TERMINÓ</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, lineHeight: 1.25, marginTop: 2 }}>
                  {campeonFinal ? <>Campeón: {campeonFinal.name}</> : '¡Felicitaciones por terminar el torneo!'}
                </div>
              </div>
            </div>
            <div style={{ fontSize: '.92rem', color: 'rgba(255,255,255,.75)', margin: '12px 0 14px', lineHeight: 1.45 }}>
              ¿Arrancamos la siguiente? Se crea con el mismo escudo, colores, sistema de puntos y precios. Este torneo queda guardado con todo su historial.
            </div>
            <button type="button" onClick={abrirModalEdicion}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '18px 20px', background: '#c8f53c', color: '#0b0e12', border: 'none', borderRadius: 14, cursor: 'pointer',
                fontSize: isMobile ? '1.15rem' : '1.25rem', fontWeight: 900, letterSpacing: '.03em', fontFamily: 'inherit', boxShadow: '0 0 0 4px rgba(200,245,60,.18)' }}>
              <Plus size={24} strokeWidth={3}/> CREAR {nombreEdicion(n).toUpperCase()}
            </button>
          </div>
        )
      })()}

      {/* Ventana: crear la siguiente edición */}
      {modalEdicion && (
        <div role="dialog" aria-modal="true" onClick={() => !modalEdicion.creando && setModalEdicion(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 120, display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', padding: isMobile ? 0 : 16 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ background: '#fff', width: 480, maxWidth: '100%', maxHeight: isMobile ? '92vh' : '90vh', overflowY: 'auto', overscrollBehavior: 'contain', borderRadius: isMobile ? '20px 20px 0 0' : 18, padding: isMobile ? '22px 18px calc(22px + env(safe-area-inset-bottom))' : 26, boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
            {(() => {
              const me = modalEdicion
              const n = (torneo.edicion || 1) + 1
              const set = cambios => setModalEdicion(m => ({ ...m, ...cambios }))
              const conEquipos = me.modoEquipos === 'mismos' || me.modoEquipos === 'algunos'
              const cant = me.modoEquipos === 'cero' ? 0 : me.elegidos.length
              const cupo = torneo.equipos_permitidos || 0
              const pasaCupo = esOrganizador && cant > cupo
              const listo = me.nombre.trim() && me.modoEquipos && (me.modoEquipos === 'cero' || (cant > 0 && me.conJugadores !== null)) && !pasaCupo
              const tituloPaso = { fontSize: '.98rem', fontWeight: 800, color: '#202124', margin: '18px 0 8px' }
              const opcion = activo => ({ width: '100%', display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', padding: '13px 14px', marginBottom: 8, borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
                border: activo ? '2px solid #1e8e3e' : '1px solid #dadce0', background: activo ? '#e6f4ea' : '#fff', color: '#202124' })
              const circulo = activo => <span style={{ flexShrink: 0, width: 22, height: 22, borderRadius: '50%', border: activo ? '7px solid #1e8e3e' : '2px solid #9aa0a6', background: '#fff', boxSizing: 'border-box' }}/>
              const elegir = modo => set({ modoEquipos: modo, elegidos: modo === 'mismos' ? equipos.map(e => e.id) : modo === 'algunos' ? [] : [], conJugadores: modo === 'cero' ? null : me.conJugadores })
              const alternar = idEq => set({ elegidos: me.elegidos.includes(idEq) ? me.elegidos.filter(x => x !== idEq) : [...me.elegidos, idEq] })
              const ordenados = [...equipos].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
              return (
                <>
                  <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#202124' }}>🔄 Crear {nombreEdicion(n)}</div>
                  <div style={{ fontSize: '.85rem', color: '#5f6368', marginTop: 4, lineHeight: 1.45 }}>Se copia el escudo, los colores, el sistema de puntos, los precios y las reglas. Este torneo queda guardado con todo su historial.</div>

                  <div style={tituloPaso}>1. Nombre del torneo</div>
                  <input value={me.nombre} onChange={e => set({ nombre: e.target.value })} disabled={me.creando} style={{ ...inputStyle, fontSize: '1.05rem', padding: '12px 14px' }}/>

                  <div style={tituloPaso}>2. ¿Con qué equipos arranca?</div>
                  {[
                    { id: 'mismos', titulo: `Los mismos equipos (${equipos.length})`, texto: 'Pasan todos los equipos de este torneo.' },
                    { id: 'algunos', titulo: 'Algunos equipos', texto: 'Escoges de la lista cuáles siguen.' },
                    { id: 'cero', titulo: 'Desde cero', texto: 'Empieza sin equipos y los agregas después.' },
                  ].filter(o => o.id === 'cero' || equipos.length > 0).map(o => (
                    <button key={o.id} type="button" onClick={() => elegir(o.id)} disabled={me.creando} style={opcion(me.modoEquipos === o.id)}>
                      {circulo(me.modoEquipos === o.id)}
                      <span><span style={{ display: 'block', fontWeight: 800, fontSize: '1rem' }}>{o.titulo}</span><span style={{ display: 'block', fontSize: '.84rem', color: '#5f6368', marginTop: 2 }}>{o.texto}</span></span>
                    </button>
                  ))}

                  {conEquipos && (
                    <>
                      <div style={{ ...tituloPaso, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span>3. Equipos que siguen ({me.elegidos.length})</span>
                        <button type="button" onClick={() => set({ elegidos: me.elegidos.length === equipos.length ? [] : equipos.map(e => e.id) })} disabled={me.creando}
                          style={{ background: 'none', border: 'none', color: '#1a73e8', fontWeight: 700, fontSize: '.85rem', cursor: 'pointer', fontFamily: 'inherit', padding: 4 }}>
                          {me.elegidos.length === equipos.length ? 'Quitar todos' : 'Marcar todos'}
                        </button>
                      </div>
                      <div style={{ border: '1px solid #e8eaed', borderRadius: 12, maxHeight: 260, overflowY: 'auto' }}>
                        {ordenados.map((e, k) => {
                          const marcado = me.elegidos.includes(e.id)
                          return (
                            <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', cursor: 'pointer', borderTop: k ? '1px solid #f1f3f4' : 'none', background: marcado ? '#f6fbf7' : '#fff' }}>
                              <input type="checkbox" checked={marcado} onChange={() => alternar(e.id)} disabled={me.creando} style={{ width: 22, height: 22, accentColor: '#1e8e3e', flexShrink: 0 }}/>
                              <span style={{ width: 30, height: 30, borderRadius: 8, overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={e.logo_url} name={e.name} size={30}/></span>
                              <span style={{ flex: 1, minWidth: 0, fontSize: '.98rem', fontWeight: 700, color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span>
                            </label>
                          )
                        })}
                      </div>
                      <div style={{ fontSize: '.8rem', color: '#5f6368', marginTop: 6 }}>¿Vienen equipos nuevos? Los sumas después en la pestaña <b>Equipos</b>.</div>
                      {pasaCupo && <div style={{ marginTop: 8, padding: '9px 12px', borderRadius: 10, background: '#fce8e6', color: '#c5221f', fontSize: '.85rem', fontWeight: 600 }}>Tu cupo es de {cupo} equipo{cupo === 1 ? '' : 's'}. Quita {cant - cupo} o escríbenos por el chat de ayuda para ampliarlo.</div>}

                      {me.elegidos.length > 0 && (
                        <>
                          <div style={tituloPaso}>4. ¿Y los jugadores?</div>
                          {[
                            { v: true, titulo: 'Con la misma nómina', texto: 'Cada equipo pasa con los jugadores que tiene inscritos.' },
                            { v: false, titulo: 'Solo el equipo, sin jugadores', texto: 'Los jugadores se inscriben otra vez.' },
                          ].map(o => (
                            <button key={String(o.v)} type="button" onClick={() => set({ conJugadores: o.v })} disabled={me.creando} style={opcion(me.conJugadores === o.v)}>
                              {circulo(me.conJugadores === o.v)}
                              <span><span style={{ display: 'block', fontWeight: 800, fontSize: '1rem' }}>{o.titulo}</span><span style={{ display: 'block', fontSize: '.84rem', color: '#5f6368', marginTop: 2 }}>{o.texto}</span></span>
                            </button>
                          ))}
                        </>
                      )}
                    </>
                  )}

                  <button type="button" disabled={me.creando || !listo}
                    onClick={() => handleCrearSiguienteEdicion(me.nombre, { equiposIds: me.modoEquipos === 'cero' ? [] : me.elegidos, conJugadores: me.conJugadores === true })}
                    style={{ width: '100%', marginTop: 18, padding: '16px', background: me.creando || !listo ? '#dadce0' : '#1e8e3e', color: me.creando || !listo ? '#80868b' : '#fff', border: 'none', borderRadius: 12, fontSize: '1.1rem', fontWeight: 900, cursor: me.creando ? 'wait' : listo ? 'pointer' : 'default', fontFamily: 'inherit' }}>
                    {me.creando ? (me.avance || 'Creando…') : `Crear ${nombreEdicion(n)}${cant ? ` con ${cant} equipo${cant === 1 ? '' : 's'}` : ''}`}
                  </button>
                  {!listo && !me.creando && <div style={{ fontSize: '.8rem', color: '#80868b', textAlign: 'center', marginTop: 6 }}>
                    {!me.modoEquipos ? 'Elige con qué equipos arranca' : conEquipos && cant === 0 ? 'Marca al menos un equipo' : conEquipos && me.conJugadores === null ? 'Elige si pasan con jugadores o sin jugadores' : ''}
                  </div>}
                </>
              )
            })()}
            <button type="button" onClick={() => setModalEdicion(null)} disabled={modalEdicion.creando}
              style={{ width: '100%', marginTop: 10, padding: '12px', background: '#fff', color: '#5f6368', border: '1px solid #dadce0', borderRadius: 12, fontSize: '.95rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              ← Volver
            </button>
          </div>
        </div>
      )}

      {/* Tabs: en el orden en que se trabaja. En computador "Más" guarda lo menos usado; en celular todas van en una sola fila que se desliza */}
      {(() => {
        const visibles = TABS.filter(t => (t.id !== 'finanzas' || finanzasActivas) && !(t.id === 'equipos' && esOrganizador && torneoFinalizado) && (t.id !== 'grupos' || mostrarGrupos) && !(t.id === 'estadisticas' && tieneGrupos) && (t.id !== 'eliminatorias' || MOSTRAR_TAB_ELIMINATORIAS))
        const pasosVisibles = visibles.filter(x => x.paso)
        const principales = isMobile ? visibles : visibles.filter(t => !t.mas)
        const secundarias = isMobile ? [] : visibles.filter(t => t.mas)
        const activaEnMas = secundarias.find(t => t.id === tab)
        const botonTab = t => {
          const activa = tab === t.id
          return (
            <button key={t.id} onClick={() => setTab(t.id)} data-tab-activa={activa ? '1' : '0'}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, whiteSpace: 'nowrap', minHeight: isMobile ? '42px' : 'auto', padding: isMobile ? '8px 14px' : '7px 16px', borderRadius: '7px', border: 'none', cursor: 'pointer', fontSize: isMobile ? '.85rem' : '.8rem', fontWeight: activa ? '600' : '500', transition: 'all .15s', background: activa ? '#1a73e8' : 'transparent', color: activa ? '#fff' : '#5f6368' }}>
              {t.paso
                ? <span style={{ width: '20px', height: '20px', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '.68rem', fontWeight: '700', background: activa ? '#fff' : '#e8f0fe', color: '#1a73e8' }}>{pasosVisibles.indexOf(t) + 1}</span>
                : t.icon}
              {t.label}
            </button>
          )
        }
        return (
          <div ref={filaTabsRef} style={{ display: 'flex', gap: '4px', marginBottom: '20px', background: '#fff', border: '1px solid #e8eaed', borderRadius: '10px', padding: '4px', boxShadow: '0 1px 3px rgba(0,0,0,.06)', ...(isMobile ? { overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', maxWidth: '100%' } : { width: 'fit-content', flexWrap: 'wrap', position: 'relative' }) }}>
            {principales.map(botonTab)}
            {secundarias.length > 0 && (
              <div data-menu-mas="1" style={{ position: 'relative' }}>
                <button onClick={() => setMenuMasAbierto(v => !v)} aria-expanded={menuMasAbierto}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 16px', borderRadius: '7px', border: 'none', cursor: 'pointer', fontSize: '.8rem', fontWeight: activaEnMas ? '600' : '500', background: activaEnMas ? '#1a73e8' : 'transparent', color: activaEnMas ? '#fff' : '#5f6368' }}>
                  {activaEnMas ? activaEnMas.label : 'Más'} <ChevronDown size={14}/>
                </button>
                {menuMasAbierto && (
                  <div style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 30, minWidth: '190px', background: '#fff', border: '1px solid #e8eaed', borderRadius: '10px', boxShadow: '0 6px 20px rgba(0,0,0,.14)', padding: '6px' }}>
                    {secundarias.map(t => (
                      <button key={t.id} onClick={() => setTab(t.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '10px 12px', border: 'none', borderRadius: '7px', cursor: 'pointer', fontSize: '.85rem', textAlign: 'left', background: tab === t.id ? '#e8f0fe' : 'transparent', color: tab === t.id ? '#1a73e8' : '#202124', fontWeight: tab === t.id ? '600' : '500' }}>
                        {t.icon} {t.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })()}

      {/* ── TAB ACTIVIDAD ── */}
      {tab === 'actividad' && (() => {
        // Mismos seis pasos de siempre; solo se agrega a qué pestaña lleva cada uno.
        const pasosInicio = [
          { label: 'Registrar Equipos',   done: equipos.length > 0,          tab: 'equipos',       titulo: 'Registra los equipos',      detalle: 'Todavía no hay equipos inscritos. Empieza por registrarlos.', boton: 'Ir a Equipos →' },
          { label: 'Crear Grupos',        done: grupos.length > 0,           tab: 'grupos',        titulo: 'Crea los grupos',           detalle: `Ya tienes ${equipos.length} equipo${equipos.length !== 1 ? 's' : ''}. Falta repartirlos en grupos.`, boton: 'Ir a Grupos →' },
          { label: 'Agregar Canchas',     done: canchas.length > 0,          tab: 'calendario',    titulo: 'Agrega las canchas',        detalle: 'Las necesitas para programar los partidos. Se agregan en Calendario.', boton: 'Ir a Calendario →' },
          { label: 'Crear Partidos',      done: partidos.length > 0,         tab: 'calendario',    titulo: 'Programa los partidos',     detalle: 'Ya tienes lo necesario. Falta crear los partidos del torneo.', boton: 'Ir a Calendario →' },
          { label: 'Ingresar Resultados', done: partidosJugados.length > 0,  tab: 'calendario',    titulo: 'Registra los resultados',   detalle: 'Cuando se juegue un partido, anota su resultado.', boton: 'Ir a Calendario →' },
          { label: 'Fase Eliminatorias',  done: gruposFinalizados,           tab: 'eliminatorias', titulo: 'Arma las eliminatorias',    detalle: 'Cuando termine la fase de grupos, arma las llaves finales.', boton: 'Ir a Eliminatorias →' },
        ]
        const pasosInicioVisibles = pasosInicio.filter(p => (p.tab !== 'grupos' || mostrarGrupos) && (p.tab !== 'eliminatorias' || MOSTRAR_TAB_ELIMINATORIAS))
        const siguiente = pasosInicioVisibles.find(p => !p.done)
        const hechos = pasosInicioVisibles.filter(p => p.done).length
        return (
        <div>
          <div style={{ background: siguiente ? '#e8f0fe' : '#e6f4ea', border: `1px solid ${siguiente ? '#d2e3fc' : '#ceead6'}`, borderRadius: '12px', padding: '18px 20px', marginBottom: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 220px' }}>
              <div style={{ fontSize: '.68rem', fontWeight: '800', letterSpacing: '.08em', color: siguiente ? '#1a73e8' : '#1e8e3e', marginBottom: '4px' }}>{siguiente ? 'SIGUIENTE PASO' : 'TODO LISTO'}</div>
              <div style={{ fontSize: '1.1rem', fontWeight: '700', color: '#202124', marginBottom: '2px' }}>{siguiente ? siguiente.titulo : 'El torneo ya pasó por todos los pasos'}</div>
              <div style={{ fontSize: '.82rem', color: '#5f6368', lineHeight: 1.45 }}>{siguiente ? siguiente.detalle : 'Puedes revisar las estadísticas o las cuentas cuando quieras.'}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
              <span style={{ fontSize: '.78rem', color: '#5f6368', fontWeight: '600' }}>{hechos} de {pasosInicioVisibles.length}</span>
              <button onClick={() => setTab(siguiente ? siguiente.tab : (tieneGrupos ? 'grupos' : 'estadisticas'))}
                style={{ padding: '11px 20px', background: siguiente ? '#1a73e8' : '#1e8e3e', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontWeight: '700', fontSize: '.88rem', minHeight: '44px' }}>
                {siguiente ? siguiente.boton : 'Ver estadísticas →'}
              </button>
            </div>
          </div>
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '20px' }}>
          <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
            <div style={{ fontWeight: '600', color: '#202124', marginBottom: '16px', fontSize: '.9rem' }}>✅ Actividad del torneo</div>
            {pasosInicioVisibles.map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderBottom: i < pasosInicioVisibles.length - 1 ? '1px solid #f1f3f4' : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: item.done ? '#e6f4ea' : '#f1f3f4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {item.done ? <Check size={14} color="#1e8e3e"/> : <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#dadce0' }}/>}
                  </div>
                  <span style={{ fontSize: '.875rem', color: item.done ? '#9aa0a6' : '#202124', textDecoration: item.done ? 'line-through' : 'none' }}>{item.label}</span>
                </div>
                {item.done
                  ? <span style={{ fontSize: '.75rem', fontWeight: '500', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '10px', padding: '2px 10px' }}>Listo</span>
                  : <button onClick={() => setTab(item.tab)} style={{ fontSize: '.78rem', fontWeight: '700', color: '#1a73e8', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', minHeight: '34px' }}>Ir →</button>}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {[
              { label: 'Equipos inscritos',   value: equipos.length,         color: '#1a73e8', bg: '#e8f0fe' },
              { label: 'Grupos creados',       value: grupos.length,          color: '#9955ff', bg: '#f3e8fd' },
              { label: 'Jugadores totales',    value: jugadores.length,       color: '#6c35de', bg: '#f3e8fd' },
              { label: 'Partidos creados',     value: partidos.length,        color: '#e8710a', bg: '#fce8d9' },
              { label: 'Partidos jugados',     value: partidosJugados.length, color: '#1e8e3e', bg: '#e6f4ea' },
            ].map(s => (
              <div key={s.label} style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                <span style={{ fontSize: '.875rem', color: '#5f6368', fontWeight: '500' }}>{s.label}</span>
                <span style={{ fontSize: '1.4rem', fontWeight: '700', color: s.color, background: s.bg, borderRadius: '8px', padding: '2px 14px' }}>{s.value}</span>
              </div>
            ))}
          </div>
        </div>
        </div>
        )
      })()}

      {/* ── TAB GRUPOS ── */}
      {tab === 'grupos' && (
        <div>
          {/* Configuración */}
          {!gruposFinalizados && (
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '20px', marginBottom: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
              {grupos.length > 0 ? (
                <button type="button" onClick={() => setConfigGruposAbierta(v => !v)} aria-expanded={configGruposAbierta}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', minHeight: '28px', marginBottom: configGruposAbierta ? '16px' : 0 }}>
                  <span style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem' }}>⚙️ Configurar grupos <span style={{ fontWeight: '400', color: '#80868b', fontSize: '.75rem' }}>· sortear, regenerar o crear los partidos</span></span>
                  <ChevronDown size={18} color="#5f6368" style={{ flexShrink: 0, transition: 'transform .15s', transform: configGruposAbierta ? 'rotate(180deg)' : 'none' }}/>
                </button>
              ) : (
                <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '16px' }}>⚙️ Configurar grupos</div>
              )}
              <div style={{ display: (grupos.length === 0 || configGruposAbierta) ? 'block' : 'none' }}>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : '1fr 1fr 1fr 1fr', gap: isMobile ? '12px' : '14px', marginBottom: '16px' }}>
                <div>
                  <label style={labelStyle}>Número de grupos</label>
                  <input type="number" min="1" max="8" value={numGrupos} onChange={e => setNumGrupos(parseInt(e.target.value))} style={inputStyle}/>
                </div>
                <div>
                  <label style={labelStyle}>Clasifican por grupo<AyudaTermino texto="Cuántos equipos de cada grupo pasan a la siguiente fase (por ejemplo, los 2 primeros)." /></label>
                  <input type="number" min="1" max="8" value={grupos.length > 0 ? (torneo?.equipos_clasifican || clasificanPorGrupo) : clasificanPorGrupo}
                    disabled={grupos.length > 0} title={grupos.length > 0 ? 'Ya se crearon los grupos con este valor — no se puede cambiar acá' : ''}
                    onChange={e => setClasificanPorGrupo(parseInt(e.target.value))} style={{ ...inputStyle, opacity: grupos.length > 0 ? .65 : 1, cursor: grupos.length > 0 ? 'not-allowed' : 'text' }}/>
                </div>
                <div>
                  <label style={labelStyle}>Fecha partidos grupos</label>
                  <input type="date" value={fechaGrupos} onChange={e => setFechaGrupos(e.target.value)} style={inputStyle}/>
                </div>
                <div>
                  <label style={labelStyle}>Hora inicio</label>
                  <input type="time" value={horaGrupos} onChange={e => setHoraGrupos(e.target.value)} style={inputStyle}/>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button onClick={handleCrearGrupos} disabled={generandoGrupos}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 18px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500', opacity: generandoGrupos ? .7 : 1 }}>
                  <Shuffle size={16}/> {generandoGrupos ? 'Creando...' : grupos.length > 0 ? 'Regenerar grupos (sortea de nuevo)' : 'Crear grupos y sortear equipos'}
                </button>
                {grupos.length > 0 && (
                  <button onClick={handleGenerarPartidosGrupos} disabled={generandoGrupos || !fechaGrupos}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 18px', background: '#1e8e3e', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500', opacity: (!fechaGrupos || generandoGrupos) ? .6 : 1 }}>
                    <Calendar size={16}/> Generar partidos todos vs todos
                  </button>
                )}
              </div>
              {grupos.length > 0 && (
                <div style={{ fontSize: '.74rem', color: '#5f6368', marginTop: '8px', lineHeight: 1.45 }}>
                  "Generar partidos todos vs todos" crea de una vez todos los cruces de cada grupo, empezando en la fecha y hora de arriba. Para programar por jornadas con canchas y horarios, usa la pestaña Calendario.
                </div>
              )}
              {grupos.length > 0 && (
                <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginTop: '10px' }}>
                  🔀 Arrastra un equipo (con el ícono ⋮⋮ a la izquierda de su nombre) y suéltalo sobre otro grupo para moverlo, o toca el botón de mezclar junto al equipo. "Regenerar grupos" vuelve a sortear todo desde cero — no lo uses si ya acomodaste los grupos a mano. Si movés equipos después de haber generado los partidos, volvé a tocar "Generar partidos todos vs todos" para que se actualicen.
                </div>
              )}
              </div>
            </div>
          )}

          {/* Equipos del torneo que todavía no están en ningún grupo (los que se agregaron después de crear los grupos) */}
          {grupos.length > 0 && !gruposFinalizados && (() => {
            const sinGrupo = equipos.filter(e => !grupoEquipos.some(ge => ge.team_id === e.id))
            if (sinGrupo.length === 0) return null
            return (
              <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '12px', padding: '14px 16px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
                  <div style={{ fontWeight: '700', color: '#795548', fontSize: '.9rem' }}>Equipos sin grupo · {sinGrupo.length}</div>
                  <button onClick={handleRepartirSinGrupo}
                    style={{ background: '#fff', border: '1px solid #ffb300', borderRadius: '8px', padding: '7px 12px', cursor: 'pointer', color: '#795548', fontSize: '.75rem', fontWeight: '700' }}>
                    Repartir en los grupos con menos equipos
                  </button>
                </div>
                <div style={{ fontSize: '.72rem', color: '#9aa0a6', marginBottom: '10px' }}>Elige el grupo de cada equipo con los botones, o arrástralo (⋮⋮) y suéltalo sobre el grupo.</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {sinGrupo.map(e => (
                    <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', background: '#fff', borderRadius: '10px', padding: '8px 10px', opacity: dragGrupo?.teamId === e.id ? .35 : 1 }}>
                      <span title="Arrastra a un grupo"
                        onPointerDown={ev => iniciarDragGrupo(ev, e, null)}
                        onPointerMove={moverDragGrupo}
                        onPointerUp={soltarDragGrupo}
                        onPointerCancel={cancelarDragGrupo}
                        style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '26px', height: '30px', cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}>
                        <GripVertical size={15} color="#9aa0a6"/>
                      </span>
                      <div style={{ width: '24px', height: '24px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={e.logo_url} name={e.name} size={24}/></div>
                      <span style={{ flex: '1 1 120px', minWidth: 0, fontWeight: '600', fontSize: '.82rem', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {grupos.map((g, gi) => {
                          const c = COLORES_GRUPO[gi % COLORES_GRUPO.length]
                          return (
                            <button key={g.id} onClick={() => handleMoverEquipoGrupo(e.id, g.id)}
                              style={{ background: `${c}18`, border: `1px solid ${c}`, color: c, borderRadius: '999px', padding: '7px 12px', fontSize: '.74rem', fontWeight: '800', cursor: 'pointer' }}>
                              → {g.nombre}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          {/* Grupos: una tabla por grupo (mismo diseño de Estadísticas). Se puede arrastrar un equipo (⋮⋮) a otro grupo. */}
          {grupos.length > 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 470px), 1fr))', gap: '24px', alignItems: 'start' }}>
              {grupos.map((grupo, gi) => {
                const color = COLORES_GRUPO[gi % COLORES_GRUPO.length]
                const tabla = getTablaGrupo(grupo.id)
                const eqIds = grupoEquipos.filter(ge => ge.grupo_id === grupo.id).map(ge => ge.team_id)
                const sobre = String(grupoSobre) === String(grupo.id)
                const detalleAbierto = !!detalleGrupoAbierto[grupo.id]
                const puedeMover = !gruposFinalizados && grupos.length > 1
                const equipoMoviendo = moviendoEquipoId ? tabla.find(r => r.equipo?.id === moviendoEquipoId)?.equipo : null
                return (
                  <div key={grupo.id} data-drop-grupo={grupo.id}
                    style={{ borderRadius: '14px', padding: sobre ? '8px' : 0, margin: sobre ? '-8px' : 0, outline: sobre ? `2px dashed ${color}` : 'none', background: sobre ? `${color}14` : 'transparent', transition: 'background .12s' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: color, flexShrink: 0 }}/>
                        <span style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem' }}>{grupo.nombre}</span>
                        <span style={{ fontSize: '.72rem', color: '#5f6368', background: '#f1f3f4', borderRadius: '20px', padding: '2px 10px', fontWeight: '600' }}>{eqIds.length} equipos</span>
                      </div>
                      {tabla.length > 0 && (
                        <button onClick={() => setFlyerTabla({ filas: tabla, subtitulo: String(grupo.nombre || '').toUpperCase() })}
                          title="Crear flyer de esta tabla para redes"
                          style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
                          🖼️ Crear flyer
                        </button>
                      )}
                    </div>

                    <TablaPosiciones rows={tabla} vacio="Este grupo no tiene equipos" clasifican={clasificanPorGrupo} onDescontar={abrirDescuento}
                      renderInicioEquipo={row => puedeMover && row.equipo ? (
                        <span title="Arrastra para mover a otro grupo"
                          onPointerDown={e => iniciarDragGrupo(e, row.equipo, grupo.id)}
                          onPointerMove={moverDragGrupo}
                          onPointerUp={soltarDragGrupo}
                          onPointerCancel={cancelarDragGrupo}
                          style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '26px', height: '32px', margin: '-4px 0 -4px -4px', cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', opacity: dragGrupo?.teamId === row.equipo.id ? .35 : 1 }}>
                          <GripVertical size={16} color="#7fb3ff"/>
                        </span>
                      ) : null}
                      renderAccionesEquipo={row => puedeMover && row.equipo ? (
                        <button onClick={e => { e.stopPropagation(); setMoviendoEquipoId(moviendoEquipoId === row.equipo.id ? null : row.equipo.id) }}
                          title="Mover a otro grupo" aria-label={'Mover ' + row.equipo.name + ' a otro grupo'}
                          style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.25)', color: '#fff', borderRadius: 7, minWidth: 30, height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: '0 6px' }}>
                          <Shuffle size={13}/>
                        </button>
                      ) : null}
                    />

                    {equipoMoviendo && (
                      <div onClick={() => setMoviendoEquipoId(null)}
                        style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
                        <div onClick={e => e.stopPropagation()}
                          style={{ background: '#fff', borderRadius: '14px', boxShadow: '0 8px 32px rgba(0,0,0,.3)', overflow: 'hidden', width: '100%', maxWidth: '300px' }}>
                          <div style={{ padding: '14px 18px', borderBottom: '1px solid #f1f3f4', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                            <div style={{ fontSize: '.85rem', fontWeight: '700', color: '#202124' }}>Mover {equipoMoviendo.name}</div>
                            <button onClick={() => setMoviendoEquipoId(null)} aria-label="Cerrar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex', minWidth: '32px', minHeight: '32px', alignItems: 'center', justifyContent: 'center' }}><X size={18}/></button>
                          </div>
                          <div style={{ padding: '6px' }}>
                            {grupos.filter(g => g.id !== grupo.id).map(g => (
                              <button key={g.id} onClick={() => { handleMoverEquipoGrupo(equipoMoviendo.id, g.id); setMoviendoEquipoId(null) }}
                                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 14px', border: 'none', borderRadius: '8px', background: '#fff', cursor: 'pointer', fontSize: '.88rem', color: '#202124', fontWeight: '600', minHeight: '44px' }}>
                                → {g.nombre}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Partidos y goleadores de este grupo: ocultos, se despliegan al tocar */}
                    <button type="button" onClick={() => setDetalleGrupoAbierto(m => ({ ...m, [grupo.id]: !m[grupo.id] }))} aria-expanded={detalleAbierto}
                      style={{ width: '100%', marginTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', background: '#fff', border: '1px solid #e8eaed', borderRadius: '10px', padding: '10px 14px', cursor: 'pointer', color: '#5f6368', fontSize: '.8rem', fontWeight: '600', minHeight: '44px' }}>
                      <span>Ver partidos y goleadores de este grupo</span>
                      <ChevronDown size={18} style={{ flexShrink: 0, transition: 'transform .15s', transform: detalleAbierto ? 'rotate(180deg)' : 'none' }}/>
                    </button>
                    {detalleAbierto && (
                      <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                        {(() => {
                          // Incluye los partidos contra equipos de otro grupo (INTERGRUPO), porque también cuentan en la tabla.
                          const partGrupo = partidos.filter(p => p.fase === 'grupo' && (eqIds.includes(p.home_team_id) || eqIds.includes(p.away_team_id)))
                          return (
                            <div>
                              <div style={{ ...ENCABEZADO_SECCION, marginBottom: '10px' }}>Partidos</div>
                              {partGrupo.length === 0 ? (
                                <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '20px', textAlign: 'center', color: '#9aa0a6', fontSize: '.82rem' }}>Este grupo aún no tiene partidos</div>
                              ) : (
                                <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '4px 12px' }}>
                                  {partGrupo.map(p => {
                                    const inter = !(eqIds.includes(p.home_team_id) && eqIds.includes(p.away_team_id))
                                    return (
                                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0', borderBottom: '1px solid #f1f3f4', flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: '.72rem', color: '#9aa0a6', minWidth: '52px' }}>
                                          {p.played_at ? new Date(p.played_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' }) : '—'}
                                        </span>
                                        <span style={{ flex: '1 1 90px', minWidth: 0, fontSize: '.76rem', color: '#202124', fontWeight: '500', textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.home?.name}</span>
                                        <span style={{ fontWeight: '700', color: '#202124', background: p.status === 'finished' ? '#f1f3f4' : '#e8f0fe', borderRadius: '6px', padding: '2px 8px', fontSize: '.78rem', flexShrink: 0 }}>
                                          {p.status === 'finished' ? `${p.home_score} - ${p.away_score}` : 'vs'}
                                        </span>
                                        <span style={{ flex: '1 1 90px', minWidth: 0, fontSize: '.76rem', color: '#202124', fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.away?.name}</span>
                                        {inter && <span title="Partido contra un equipo de otro grupo" style={{ fontSize: '.58rem', fontWeight: 800, letterSpacing: '.05em', background: '#fff3c4', color: '#7a5b00', borderRadius: '999px', padding: '2px 7px' }}>INTERGRUPO</span>}
                                        {p.status !== 'finished' && (
                                          <button onClick={() => abrirPlanilla(p)} aria-label="Abrir planilla"
                                            style={{ padding: '6px 10px', minHeight: '32px', background: '#1a73e8', border: 'none', borderRadius: '6px', cursor: 'pointer', color: '#fff', fontSize: '.72rem' }}>
                                            ▶
                                          </button>
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          )
                        })()}
                        <div>
                          <div style={{ ...ENCABEZADO_SECCION, marginBottom: '10px' }}>Goleadores del grupo</div>
                          <RankingPoster
                            statLabel="goles" statColor="#ffd54a"
                            vacio="Aún no hay goles en este grupo."
                            rows={getGoleadoresGrupo(grupo.id).map(g => ({
                              id: `${g.player_id}-${g.team_id}`,
                              nombre: g.player_name,
                              foto: g.photo_url,
                              teamName: g.team_name,
                              teamLogo: g.team_logo,
                              valor: g.total_goals,
                              sub: `${g.partidos_jugados} PJ${(g.total_yellow||0)>0?` · 🟨${g.total_yellow}`:''}${(g.total_blue||0)>0?` · 🟦${g.total_blue}`:''}${(g.total_red||0)>0?` · 🟥${g.total_red}`:''}`,
                            }))}
                          />
                        </div>
                        <div>
                          <div style={{ ...ENCABEZADO_SECCION, marginBottom: '10px' }}>Valla menos vencida del grupo</div>
                          {renderVallaTorneo(eqIds)}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div style={{ padding: '48px', textAlign: 'center', color: '#9aa0a6', background: '#fff', borderRadius: '12px', border: '1px solid #e8eaed' }}>
              <Users size={36} style={{ opacity: .3, marginBottom: '8px' }}/>
              <div>Configura y crea los grupos arriba</div>
            </div>
          )}

          {dragGrupo && (
            <div style={{ position: 'fixed', left: dragGrupo.x, top: dragGrupo.y, transform: 'translate(-50%, -130%)', zIndex: 900, pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: '8px', background: '#fff', border: '2px solid #1a73e8', borderRadius: '12px', padding: '8px 12px', boxShadow: '0 8px 24px rgba(0,0,0,.28)', maxWidth: '70vw' }}>
              <div style={{ width: '26px', height: '26px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={dragGrupo.logo} name={dragGrupo.name} size={26}/></div>
              <span style={{ fontWeight: '700', fontSize: '.82rem', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dragGrupo.name}</span>
            </div>
          )}

          {/* Botón finalizar fase de grupos */}
          {grupos.length > 0 && !gruposFinalizados && (
            <div style={{ marginTop: '20px', background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: '600', color: '#795548', fontSize: '.9rem' }}>¿Terminaron todos los partidos de grupos?</div>
                <div style={{ fontSize: '.78rem', color: '#9aa0a6', marginTop: '2px' }}>
                  Clasifican {clasificanPorGrupo} equipo{clasificanPorGrupo > 1 ? 's' : ''} por grupo · {grupos.length * clasificanPorGrupo} clasificados en total
                </div>
              </div>
              <button onClick={handleFinalizarGrupos}
                style={{ padding: '10px 20px', background: '#e8710a', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontWeight: '700', fontSize: '.875rem', flexShrink: 0 }}>
                ⚡ Finalizar fase de grupos →
              </button>
            </div>
          )}

          {/* De todo el torneo: goleadores y valla a la vista; la tabla general (todos los equipos juntos) queda oculta */}
          {grupos.length > 0 && (
            <div style={{ marginTop: '28px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {renderGoleadoresTorneo()}
              {renderVallaTorneo()}
              <div>
                <button type="button" onClick={() => setStatsGeneralAbierta(v => !v)} aria-expanded={statsGeneralAbierta}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', textAlign: 'left', background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '14px 16px', cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,.06)', minHeight: '56px' }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>📊 Tabla general de todos los equipos</span>
                    <span style={{ display: 'block', fontSize: '.74rem', color: '#80868b', marginTop: '2px' }}>Todos los grupos juntos en una sola tabla</span>
                  </span>
                  <ChevronDown size={20} color="#5f6368" style={{ flexShrink: 0, transition: 'transform .15s', transform: statsGeneralAbierta ? 'rotate(180deg)' : 'none' }}/>
                </button>
                {statsGeneralAbierta && <div style={{ marginTop: '14px' }}>{renderTablaGeneral()}</div>}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB CALENDARIO ── */}
      {tab === 'calendario' && (
        <div>
          <style>{ESTILOS_CAL_TORNEO}</style>
          {preguntaClasif && (
            <PreguntaClasificados
              numGrupos={grupos.length}
              maxPorGrupo={grupos.length > 0 ? Math.max(1, ...grupos.map(g => getTablaGrupo(g.id).length)) : 0}
              totalEquipos={equipos.length}
              inicial={clasificacionElim}
              sugeridoN={grupos.length > 0 ? (Number(torneo?.equipos_clasifican || clasificanPorGrupo) || 2) : Math.min(equipos.length, Number(numClasifElim) || 8)}
              vistaPrevia={vistaPreviaClasif}
              guardando={guardandoClasif}
              onGuardar={guardarClasificacion}
              onCerrar={() => { if (!guardandoClasif) setPreguntaClasif(null) }}
            />
          )}
          {!enFlujoCal && (hayLlavesElim || clasificacionElim) && (
            clasificacionElim ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '12px 14px', marginBottom: '12px' }}>
                <span style={{ fontSize: '1.3rem' }} aria-hidden="true">🏁</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: '.9rem', color: '#3c4043', lineHeight: 1.35 }}>Clasificaron <b>{textoClasificacion(clasificacionElim)}</b>. Los demás salen como eliminados.</span>
                <button type="button" onClick={() => setPreguntaClasif({ luego: null })}
                  style={{ flexShrink: 0, minHeight: '44px', padding: '0 14px', borderRadius: '10px', border: '1.5px solid #dadce0', background: '#fff', color: '#1a73e8', fontWeight: 700, fontSize: '.88rem', cursor: 'pointer' }}>Cambiar</button>
              </div>
            ) : (
              <div style={{ background: '#fef7e0', border: '1.5px solid #f9ab00', borderRadius: '12px', padding: '14px', marginBottom: '12px' }}>
                <div style={{ fontSize: '.98rem', fontWeight: 800, color: '#202124' }}>⚠️ Falta un dato: ¿cuántos equipos clasificaron?</div>
                <div style={{ fontSize: '.88rem', color: '#5f6368', marginTop: '4px', lineHeight: 1.4 }}>Así los que no clasificaron salen en rojo como eliminados en la tabla.</div>
                <button type="button" onClick={() => setPreguntaClasif({ luego: null })}
                  style={{ marginTop: '10px', width: '100%', minHeight: '48px', borderRadius: '12px', border: 'none', background: '#1a73e8', color: '#fff', fontWeight: 800, fontSize: '.95rem', cursor: 'pointer' }}>Responder</button>
              </div>
            )
          )}
          {enFlujoCal ? (
            <div className="gcz-flujo">
              <button type="button" className="gcz-back" onClick={() => { setShowFormPartido(false); setSubTab('partidos') }}>
                <ArrowLeft size={18}/> Calendario
              </button>
              <span className="gcz-flujo-t">{subTab === 'jornada' ? 'Armar una jornada completa' : 'Crear un solo partido'}</span>
            </div>
          ) : (
            <>
              {partidos.length === 0 ? (
                <div className="gcz-pasos">
                  <div className="gcz-pasos-t">Así se arma el calendario</div>
                  <div className="gcz-paso">
                    <span className={`gcz-n ${canchas.length > 0 ? 'ok' : ''}`}>{canchas.length > 0 ? '✓' : '1'}</span>
                    <div className="gcz-paso-c">
                      <b>Agrega las canchas</b>
                      <span>{canchas.length > 0 ? `${canchas.length} cancha${canchas.length !== 1 ? 's' : ''} lista${canchas.length !== 1 ? 's' : ''}: dónde se juega.` : 'Dónde se juega (ej. Cancha 1). Agrégalas en el recuadro de abajo.'}</span>
                    </div>
                    {canchas.length > 0 && <button type="button" className="gcz-mini" onClick={() => setCanchasAbiertas(v => !v)}>{canchasAbiertas ? 'Cerrar' : 'Ver'}</button>}
                  </div>
                  <div className="gcz-paso">
                    <span className="gcz-n">2</span>
                    <div className="gcz-paso-c">
                      <b>Programa los partidos</b>
                      <span>Uno por uno, o una jornada completa que el sistema sortea por ti.</span>
                      <div className="gcz-paso-btns">
                        <button type="button" className="gcz-mini azul" onClick={() => { setSubTab('partidos'); setShowFormPartido(true) }}>+ Un solo partido</button>
                        <button type="button" className="gcz-mini azul" onClick={() => { if (canchas.length === 0) { setCanchasAbiertas(true); showMsg('Primero agrega las canchas (paso 1)', 'error') } else setSubTab('jornada') }}>🔀 Jornada completa</button>
                      </div>
                    </div>
                  </div>
                  <div className="gcz-paso">
                    <span className="gcz-n">3</span>
                    <div className="gcz-paso-c">
                      <b>Registra los resultados</b>
                      <span>Cuando se juegue, toca el partido en la lista y escoge “Registrar resultado”.</span>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="gcz-top">
                    <button type="button" className="gcz-chip" onClick={() => setCanchasAbiertas(v => !v)} aria-expanded={canchasAbiertas}><MapPin size={16}/> Canchas ({canchas.length})</button>
                    <button type="button" className="gcz-main" aria-expanded={elegirCrear} onClick={() => setElegirCrear(v => !v)}>
                      <Plus size={18}/> Programar partidos
                    </button>
                  </div>
                  {elegirCrear && (
                    <div className="gcz-menu">
                      <button type="button" className="gcz-fila" onClick={() => { setElegirCrear(false); setSubTab('partidos'); setShowFormPartido(true) }}>
                        <span className="gcz-ico"><Plus size={20}/></span>
                        <span className="gcz-fila-c"><b>Un solo partido</b><span>Tú escoges los equipos, el día, la hora y la cancha.</span></span>
                      </button>
                      {hayLlavesElim ? (
                        <button type="button" className="gcz-fila" style={{ opacity: .55 }} onClick={() => showMsg('Ya empezaron las eliminaciones directas: programa cada partido con "Un solo partido"', 'error')}>
                          <span className="gcz-ico"><Shuffle size={20}/></span>
                          <span className="gcz-fila-c"><b>Una jornada completa</b><span>Ya empezaron las eliminaciones directas: ahora cada partido se programa uno por uno.</span></span>
                        </button>
                      ) : (
                        <button type="button" className="gcz-fila" onClick={() => { setElegirCrear(false); if (canchas.length === 0) { setCanchasAbiertas(true); showMsg('Primero agrega las canchas', 'error') } else setSubTab('jornada') }}>
                          <span className="gcz-ico"><Shuffle size={20}/></span>
                          <span className="gcz-fila-c"><b>Una jornada completa</b><span>El sistema sortea los cruces y los reparte en tus días y canchas.</span></span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              {(canchasAbiertas || canchas.length === 0) && (
          <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '16px 18px', marginBottom: '14px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: (canchasAbiertas || canchas.length === 0) ? '10px' : 0 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: '700', color: '#202124', fontSize: '.95rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MapPin size={16} color="#1a73e8"/> Canchas del torneo
                </div>
                {canchas.length > 0 && !canchasAbiertas && (
                  <div style={{ fontSize: '.76rem', color: '#5f6368', marginTop: '3px' }}>{canchas.length} cancha{canchas.length !== 1 ? 's' : ''}: {canchas.map(c => c.nombre).join(', ')}</div>
                )}
              </div>
              {canchas.length > 0 && (
                <button type="button" onClick={() => setCanchasAbiertas(v => !v)} aria-expanded={canchasAbiertas}
                  style={{ flexShrink: 0, background: '#fff', border: '1px solid #dadce0', borderRadius: '9px', minHeight: '38px', padding: '0 14px', color: '#1a73e8', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
                  {canchasAbiertas ? 'Cerrar' : 'Ver / editar'}
                </button>
              )}
            </div>
            {(canchasAbiertas || canchas.length === 0) && (<>
            <div className="gcz-ayuda">Son los lugares donde se juega. Agrégalos primero: los necesitas para programar los partidos.</div>
            {(() => {
              const grupos_ = {}
              canchas.forEach(c => { const k = c.escenario || 'Sin sede'; (grupos_[k] = grupos_[k] || []).push(c) })
              const entradas = Object.entries(grupos_)
              if (entradas.length === 0) return <div style={{ fontSize: '.8rem', color: '#9aa0a6', marginBottom: '10px' }}>Sin canchas</div>
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
                  {entradas.map(([esc, lista]) => (
                    <div key={esc}>
                      <div style={{ fontSize: '.7rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '4px' }}>🏟️ {esc} · {lista.length} cancha{lista.length !== 1 ? 's' : ''}</div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {lista.map(c => (
                          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#e8f0fe', borderRadius: '20px', padding: '3px 6px 3px 12px' }}>
                            <span style={{ fontSize: '.8rem', color: '#1a73e8' }}>{c.nombre}</span>
                            <button onClick={() => handleEliminarCancha(c)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', fontSize: '.75rem', padding: '0 3px', lineHeight: 1 }}>✕</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })()}
            <div className="gcz-canchas-grid">
              <div>
                <label style={labelStyle}>Sede (opcional)</label>
                <input value={nuevaCanchaEscenario} onChange={e => setNuevaCanchaEscenario(e.target.value)} placeholder="Ej: Centegol" style={inputStyle} onKeyDown={e => e.key === 'Enter' && handleAgregarCancha()}/>
              </div>
              <div>
                <label style={labelStyle}>Nombre de la cancha</label>
                <input value={nuevaCancha} onChange={e => setNuevaCancha(e.target.value)} placeholder="Ej: Cancha 1" style={inputStyle} onKeyDown={e => e.key === 'Enter' && handleAgregarCancha()}/>
              </div>
            </div>
            <button type="button" className="gcz-add" onClick={handleAgregarCancha}>+ Agregar cancha</button>
            </>)}
          </div>
              )}

              {partidos.length > 0 && canchas.length > 0 && (() => {
                const sinCancha = partidos.filter(p => !idCanchaDePartido(p))
                if (sinCancha.length === 0) return null
                return (
                  <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '12px', padding: '12px 14px', margin: '0 0 12px' }}>
                    <div style={{ fontSize: '.86rem', fontWeight: '800', color: '#7a5b00' }}>⚠️ {sinCancha.length} partido{sinCancha.length > 1 ? 's' : ''} sin cancha</div>
                    <div style={{ fontSize: '.76rem', color: '#7a5b00', lineHeight: 1.45, margin: '2px 0 10px' }}>Los equipos no saben dónde llegar y la plata de la cancha no se puede cuadrar. Elige una cancha para todos de una vez, o asígnala uno por uno.</div>
                    {(() => {
                      const rec = sinCancha.filter(p => canchaPorTexto(p.location))
                      if (rec.length === 0) return null
                      return (
                        <div style={{ background: '#e6f4ea', border: '1px solid #b7e1c1', borderRadius: '10px', padding: '10px 12px', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <div style={{ flex: '1 1 200px', fontSize: '.78rem', color: '#137333', lineHeight: 1.4 }}><b>{rec.length} de estos ya tienen el lugar escrito</b> y coincide con una de tus canchas.</div>
                          <button disabled={asignandoMasiva} onClick={reconocerCanchasEscritas} style={{ minHeight: '42px', padding: '0 14px', background: '#1e8e3e', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '800' }}>Reconocer las {rec.length}</button>
                        </div>
                      )
                    })()}
                    {(() => {
                      const textos = {}
                      sinCancha.forEach(p => { const t = (p.location || '').trim(); if (t && !canchaPorTexto(t) && !canchas.some(c => normTxt(c.nombre).startsWith(normTxt(t)))) textos[t] = (textos[t] || 0) + 1 })
                      return Object.entries(textos).map(([t, n]) => (
                        <div key={t} style={{ background: '#e8f0fe', border: '1px solid #c6dafc', borderRadius: '10px', padding: '10px 12px', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <div style={{ flex: '1 1 200px', fontSize: '.78rem', color: '#174ea6', lineHeight: 1.4 }}><b>«{t}»</b> está escrito en {n} partido{n > 1 ? 's' : ''}, pero no es una de tus canchas.</div>
                          <button onClick={() => crearCanchaDesdeTexto(t)} style={{ minHeight: '42px', padding: '0 14px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '800' }}>Crear esa cancha</button>
                        </div>
                      ))
                    })()}
                    {(() => {
                      const dia = sinCancha.filter(p => !p.location && canchaDeEseDia(p))
                      if (dia.length === 0) return null
                      return (
                        <div style={{ background: '#f3e8fd', border: '1px solid #e1c8f7', borderRadius: '10px', padding: '10px 12px', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <div style={{ flex: '1 1 200px', fontSize: '.78rem', color: '#5b2a86', lineHeight: 1.4 }}><b>{dia.length} no tienen lugar anotado</b>, pero ese mismo día los demás partidos se jugaron todos en una sola cancha. Es la probable.</div>
                          <button disabled={asignandoMasiva} onClick={usarCanchaDelDia} style={{ minHeight: '42px', padding: '0 14px', background: '#7b3fc4', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '800' }}>Usar la cancha de ese día ({dia.length})</button>
                        </div>
                      )
                    })()}
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      <select value={canchaMasiva} onChange={e => setCanchaMasiva(e.target.value)} style={{ flex: '1 1 200px', minHeight: '44px', borderRadius: '8px', border: '1px solid #dadce0', padding: '0 10px', fontSize: '.84rem', background: '#fff' }}>
                        <option value="">Elige la cancha...</option>
                        {canchas.map(c => <option key={c.id} value={String(c.id)}>{etiquetaCancha(c)}</option>)}
                      </select>
                      <button disabled={!canchaMasiva || asignandoMasiva} onClick={asignarCanchaASinCancha}
                        style={{ minHeight: '44px', padding: '0 16px', background: '#f9ab00', border: 'none', borderRadius: '8px', cursor: !canchaMasiva || asignandoMasiva ? 'default' : 'pointer', opacity: !canchaMasiva || asignandoMasiva ? .5 : 1, color: '#202124', fontSize: '.84rem', fontWeight: '800' }}>
                        {asignandoMasiva ? 'Asignando...' : `Asignar a los ${sinCancha.length}`}
                      </button>
                    </div>
                    <details>
                      <summary style={{ cursor: 'pointer', fontSize: '.78rem', fontWeight: '700', color: '#1a73e8', minHeight: '36px', display: 'flex', alignItems: 'center' }}>Ver cuáles son</summary>
                      {sinCancha.map(p => {
                        const { fecha, hora } = playedAtToLocal(p.played_at)
                        return (
                          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderTop: '1px solid #ffe9a8' }}>
                            <div style={{ flex: 1, minWidth: 0, fontSize: '.78rem', color: '#202124' }}>
                              <b>{p.home?.name || 'Local'} vs {p.away?.name || 'Visitante'}</b>
                              <div style={{ fontSize: '.7rem', color: '#5f6368' }}>{fecha ? new Date(fecha + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: '2-digit', month: 'short' }) : 'Sin fecha'}{hora ? ` · ${fmtHora12(hora)}` : ''}</div>
                              {p.location && <div style={{ fontSize: '.7rem', color: '#b45309' }}>Quedó escrito: «{p.location}»</div>}
                              {(() => {
                                const otras = [...new Set(partidos.filter(x => x.id !== p.id && idCanchaDePartido(x) && playedAtToLocal(x.played_at).fecha === fecha).map(x => etiquetaCanchaPartido(x, canchas)))]
                                return otras.length > 0 ? <div style={{ fontSize: '.7rem', color: '#5f6368' }}>Ese día también se jugó en: {otras.join(', ')}</div> : null
                              })()}
                            </div>
                            <button onClick={() => abrirEdicionPartido(p)} style={{ minHeight: '38px', padding: '0 12px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#1a73e8', fontSize: '.76rem', fontWeight: '700', flexShrink: 0 }}>Asignar cancha</button>
                          </div>
                        )
                      })}
                    </details>
                  </div>
                )
              })()}
              {partidos.length > 0 && <div className="gcz-hint">Toca un partido para registrar el resultado, crear su flyer o mandarle el link al árbitro.</div>}
            </>
          )}

          {subTab === 'partidos' && (
            <div>
              {showFormPartido && (
                <div className="gpf">
                  <style>{ESTILOS_FORM_PARTIDO}</style>
                  <div className="gpf-head">
                    <b>Nuevo partido</b>
                    <button type="button" className="gpf-x" onClick={() => setShowFormPartido(false)} aria-label="Cerrar"><X size={16}/></button>
                  </div>
                  <div className="gpf-body">
                    <div className="gpf-titulo">¿Qué partido es?</div>
                    <div className="gpf-chips" role="group" aria-label="Fase del partido">
                      {FASES_CREAR.map(f => (
                        <button key={f.value} type="button" className={`gpf-chip ${formPartido.fase === f.value ? 'on' : ''}`}
                          onClick={() => setFormPartido(fp => ({ ...fp, fase: f.value }))}>{NOMBRE_FASE_CHIP[f.value] || f.label}</button>
                      ))}
                    </div>
                    {formPartido.fase === 'mejor_perdedor' && (
                      <div style={{ fontSize: '.8rem', color: '#5f6368', lineHeight: 1.4, background: '#f3f8ff', border: '1px solid #d2e3fc', borderRadius: '10px', padding: '10px 12px' }}>
                        Partido entre equipos que <b>perdieron su llave</b>: el que gana <b>sigue en el torneo</b> y el que pierde queda <b>eliminado</b>.
                      </div>
                    )}
                    {formPartido.fase === 'otro' && (
                      <div>
                        <label style={labelStyle}>¿Cómo se llama esta fase? *</label>
                        <input value={formPartido.nombre_otro ?? ''} onChange={e => setFormPartido(f => ({ ...f, nombre_otro: e.target.value }))} maxLength={40} style={inputStyle} placeholder="Ej: Repechaje, Sétette, Amistoso"/>
                        <div style={{ fontSize: '.72rem', color: '#5f6368', marginTop: '6px', lineHeight: 1.4 }}>
                          Se agrupa en el calendario con este nombre y no suma en la tabla de los grupos. Abajo eliges si es eliminación directa o ida y vuelta.
                        </div>
                      </div>
                    )}
                    <div className="gpf-titulo">Equipos</div>
                    {filtraPorGrupo && (
                      <div>
                        <label style={labelStyle}>¿De qué grupo es el partido? *<AyudaTermino texto="Intergrupo: un partido entre equipos que están en grupos distintos." /></label>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {grupos.map((g, gi) => {
                            const c = COLORES_GRUPO[gi % COLORES_GRUPO.length]
                            const act = tipoPartidoForm === g.id
                            return (
                              <button key={g.id} type="button" onClick={() => { setTipoPartidoForm(g.id); setFormPartido(f => ({ ...f, home_team_id: '', away_team_id: '' })) }}
                                style={{ padding: '9px 16px', borderRadius: '999px', border: `2px solid ${c}`, background: act ? c : '#fff', color: act ? '#fff' : c, fontWeight: '800', fontSize: '.82rem', cursor: 'pointer' }}>
                                {g.nombre}
                              </button>
                            )
                          })}
                          <button type="button" onClick={() => { setTipoPartidoForm('inter'); setFormPartido(f => ({ ...f, home_team_id: '', away_team_id: '' })) }}
                            style={{ padding: '9px 16px', borderRadius: '999px', border: '2px solid #9955ff', background: tipoPartidoForm === 'inter' ? '#9955ff' : '#fff', color: tipoPartidoForm === 'inter' ? '#fff' : '#9955ff', fontWeight: '800', fontSize: '.82rem', cursor: 'pointer' }}>
                            Intergrupo
                          </button>
                        </div>
                        {!tipoPartidoForm && <div style={{ fontSize: '.7rem', color: '#e8710a', marginTop: '6px' }}>Elige primero el grupo (o intergrupo) para que salgan los equipos.</div>}
                      </div>
                    )}
                    <div className="gpf-teams">
                      <div>
                        <label style={labelStyle}>Equipo local *</label>
                        <select value={formPartido.home_team_id} disabled={filtraPorGrupo && !tipoPartidoForm} onChange={e => setFormPartido(f => ({ ...f, home_team_id: e.target.value, away_team_id: tipoPartidoForm === 'inter' ? '' : f.away_team_id }))} style={inputStyle}>
                          <option value="">Seleccionar...</option>{equiposParaPartido('home').map(e => <option key={e.id} value={e.id}>{e.name}{tipoPartidoForm === 'inter' ? ` (${nombreGrupo(grupoDeEquipo(e.id))})` : ''}</option>)}
                        </select>
                        <AvisoMulta monto={multasPorEquipo[formPartido.home_team_id]}/>
                      </div>
                      <div className="gpf-vs">VS</div>
                      <div>
                        <label style={labelStyle}>Equipo visitante *</label>
                        <select value={formPartido.away_team_id} disabled={filtraPorGrupo && (!tipoPartidoForm || (tipoPartidoForm === 'inter' && !formPartido.home_team_id))} onChange={e => setFormPartido(f => ({ ...f, away_team_id: e.target.value }))} style={inputStyle}>
                          <option value="">{tipoPartidoForm === 'inter' && !formPartido.home_team_id ? 'Elige primero el local...' : 'Seleccionar...'}</option>{equiposParaPartido('away').filter(e => e.id !== formPartido.home_team_id).map(e => <option key={e.id} value={e.id}>{e.name}{tipoPartidoForm === 'inter' ? ` (${nombreGrupo(grupoDeEquipo(e.id))})` : ''}</option>)}
                        </select>
                        <AvisoMulta monto={multasPorEquipo[formPartido.away_team_id]}/>
                      </div>
                      {formPartido.home_team_id && formPartido.away_team_id && formPartido.home_team_id !== formPartido.away_team_id && (() => {
                        const yaJugaron = partidos.some(p =>
                          (p.home_team_id === formPartido.home_team_id && p.away_team_id === formPartido.away_team_id) ||
                          (p.home_team_id === formPartido.away_team_id && p.away_team_id === formPartido.home_team_id)
                        )
                        if (!yaJugaron) return null
                        const veces = partidos.filter(p =>
                          (p.home_team_id === formPartido.home_team_id && p.away_team_id === formPartido.away_team_id) ||
                          (p.home_team_id === formPartido.away_team_id && p.away_team_id === formPartido.home_team_id)
                        ).length
                        return (
                          <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '5px', marginTop: '-4px' }}>
                            <span style={{ fontSize: '.72rem', color: '#d93025', fontWeight: '600' }}>
                              ⚠️ Estos equipos ya se enfrentaron {veces} vez{veces > 1 ? 'ces' : ''} en este torneo — puedes continuar igual
                            </span>
                          </div>
                        )
                      })()}
                    </div>
                    <div className="gpf-titulo">Fecha y lugar</div>
                    <div className="gpf-grid2">
                      <div><label style={labelStyle}>Fecha *</label><input type="date" value={formPartido.played_at} onChange={e => setFormPartido(f => ({ ...f, played_at: e.target.value }))} style={inputStyle}/></div>
                      <div><label style={labelStyle}>Hora</label><input type="time" value={formPartido.hora} onChange={e => setFormPartido(f => ({ ...f, hora: e.target.value }))} style={inputStyle}/></div>
                      <div><label style={labelStyle}>Cancha (obligatoria)</label><select value={formPartido.cancha_id || ''} onChange={e => { const c = canchas.find(x => String(x.id) === e.target.value); setFormPartido(f => ({ ...f, cancha_id: c ? String(c.id) : '', location: c ? c.nombre : '' })) }} style={inputStyle}><option value="">Seleccionar...</option>{canchas.map(c => <option key={c.id} value={String(c.id)}>{etiquetaCancha(c)}</option>)}</select></div>
                      <div><label style={labelStyle}>Jornada #</label><input type="number" value={formPartido.matchday} onChange={e => setFormPartido(f => ({ ...f, matchday: e.target.value }))} style={inputStyle} placeholder="1"/></div>
                    </div>
                    {formPartido.home_team_id && formPartido.away_team_id && formPartido.home_team_id !== formPartido.away_team_id && (() => {
                      const opts = { fecha: formPartido.played_at, hora: formPartido.hora, canchaId: formPartido.cancha_id }
                      const eqL = equipos.find(e => e.id === formPartido.home_team_id), eqV = equipos.find(e => e.id === formPartido.away_team_id)
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginLeft: '-10px' }}>
                          <AvisosRotacion items={[
                            { nombre: eqL?.name, a: analizarRotacionEquipo(partidos, formPartido.home_team_id, opts, canchas) },
                            { nombre: eqV?.name, a: analizarRotacionEquipo(partidos, formPartido.away_team_id, opts, canchas) },
                          ]}/>
                        </div>
                      )
                    })()}
                    {formPartido.fase !== 'grupo' && (() => {
                      const idaVuelta = !!formPartido.ida_vuelta
                      const elimina = formPartido.elimina !== false
                      const criterio = formPartido.criterio === 'puntos' ? 'puntos' : 'goles'
                      const vueltaConFecha = formPartido.vuelta_modo === 'con_fecha'
                      const avanzado = formPartido.reglas_abiertas ?? formPartido.fase === 'otro'
                      // Selector de dos opciones, siempre igual (más compacto y claro que tarjetas grandes)
                      const seg = (valor, opciones, onChange) => (
                        <div className="gpf-seg" role="group">
                          {opciones.map(o => <button key={String(o.v)} type="button" className={valor === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>{o.t}</button>)}
                        </div>
                      )
                      const fila = (titulo, control, ayuda) => (
                        <div>
                          <div className="gpf-fila-t">{titulo}</div>
                          {control}
                          {ayuda && <div className="gpf-hint">{ayuda}</div>}
                        </div>
                      )
                      return (
                        <div className="gpf-panel">
                          {fila('¿Cuántos partidos?',
                            seg(idaVuelta, [{ v: false, t: 'Uno solo' }, { v: true, t: 'Ida y vuelta' }], v => setFormPartido(f => ({ ...f, ida_vuelta: v }))),
                            idaVuelta ? 'Se crean dos partidos: la vuelta con los equipos invertidos.' : null)}
                          {idaVuelta && fila('Fecha de la vuelta',
                            seg(vueltaConFecha, [{ v: false, t: 'Después' }, { v: true, t: 'Ponerla ahora' }], v => setFormPartido(f => ({ ...f, vuelta_modo: v ? 'con_fecha' : 'sin_fecha' }))),
                            vueltaConFecha ? null : 'La vuelta se crea sin fecha; se la puede poner después.')}
                          {idaVuelta && vueltaConFecha && (
                            <div className="gpf-grid2">
                              <div><label style={labelStyle}>Fecha de la vuelta *</label><input type="date" value={formPartido.vuelta_fecha || ''} onChange={e => setFormPartido(f => ({ ...f, vuelta_fecha: e.target.value }))} style={inputStyle}/></div>
                              <div><label style={labelStyle}>Hora</label><input type="time" value={formPartido.vuelta_hora || ''} onChange={e => setFormPartido(f => ({ ...f, vuelta_hora: e.target.value }))} style={inputStyle}/></div>
                            </div>
                          )}
                          <div>
                            <button type="button" className="gpf-link" aria-expanded={!!avanzado} onClick={() => setFormPartido(f => ({ ...f, reglas_abiertas: !(f.reglas_abiertas ?? f.fase === 'otro') }))}>
                              Opciones avanzadas {avanzado ? '▴' : '▾'}
                            </button>
                            {avanzado && (
                              <div className="gpf-adv">
                                {fila('Eliminación directa',
                                  seg(elimina, [{ v: true, t: 'Sí' }, { v: false, t: 'No' }], v => setFormPartido(f => ({ ...f, elimina: v }))),
                                  elimina ? 'El que pierda queda eliminado. Si terminan empatados, se define por penales.' : 'El empate es válido: no se piden penales al terminar.')}
                                {idaVuelta && fila('¿Quién avanza?',
                                  seg(criterio, [{ v: 'goles', t: 'Más goles' }, { v: 'puntos', t: 'Más puntos' }], v => setFormPartido(f => ({ ...f, criterio: v }))),
                                  criterio === 'goles' ? 'Se suman los goles de los dos partidos (marcador global).' : 'Cada partido da 3 puntos por ganar y 1 por empatar; avanza quien sume más.')}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })()}
                  </div>
                  <div className="gpf-foot">
                    <button type="button" className="gpf-no" onClick={() => setShowFormPartido(false)}>Cancelar</button>
                    <button type="button" className="gpf-ok" onClick={handleCrearPartido} disabled={loadingPartido}>
                      {loadingPartido ? 'Guardando...' : (formPartido.ida_vuelta && formPartido.fase !== 'grupo') ? 'Crear ida y vuelta' : 'Crear partido'}
                    </button>
                  </div>
                </div>
              )}

              {/* Lista de partidos: la misma del resto de la app (filas compactas, se abren al tocar) */}
              {partidos.length === 0 || showFormPartido ? null : (
                <AdminCalendarioPage
                  torneo={torneo}
                  partidosExternos={partidos}
                  grupoEquipos={grupoEquipos}
                  acciones={{
                    planilla: p => abrirPlanilla(partidos.find(x => x.id === p.id) || p),
                    editar: p => {
                      const m = partidos.find(x => x.id === p.id) || p
                      const { fecha, hora } = playedAtToLocal(m.played_at)
                      setFormEditPartido({ played_at: fecha, hora, location: m.location || '', cancha_id: idCanchaDePartido(m), matchday: m.matchday || '', fase: m.fase || 'grupo', arbitro1_id: m.arbitro1_id || '', arbitro2_id: m.arbitro2_id || '', arbitro3_id: m.arbitro3_id || '' })
                      setEditandoPartidoForm(m)
                    },
                    cargaRapida: p => setCargaRapidaPartido(partidos.find(x => x.id === p.id) || p),
                    eliminar: p => setPartidoAEliminar(partidos.find(x => x.id === p.id) || p),
                  }}/>
              )}
            </div>
          )}

          {subTab === 'jornada' && (
            <div style={{ marginTop: '16px' }}>
              <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '20px', marginBottom: '16px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}><Shuffle size={18} color="#1a73e8"/> Configurar jornada automática</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '14px' }}>
                  <div><label style={labelStyle}>Número de jornada</label><input type="number" value={configJornada.numero} onChange={e => setConfigJornada(f => ({ ...f, numero: e.target.value }))} style={inputStyle} placeholder={fechas.length + 1}/></div>
                  <div><label style={labelStyle}>Fecha inicio *</label><input type="date" value={configJornada.fecha} onChange={e => setConfigJornada(f => ({ ...f, fecha: e.target.value }))} style={inputStyle}/></div>
                </div>
                <div style={{ marginTop: '12px' }}>
                  <label style={labelStyle}>Programar hasta (opcional)</label>
                  <input type="date" min={configJornada.fecha || undefined} value={configJornada.fecha_fin || ''} onChange={e => setConfigJornada(f => ({ ...f, fecha_fin: e.target.value }))} style={inputStyle}/>
                </div>
                <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '6px' }}>Sin fecha final: se arma UNA jornada con los días de esa semana (los que marques abajo). Con fecha final (ej: diciembre): se arma una jornada por cada semana desde la fecha de inicio hasta esa fecha, sin repetir cruces. Si no alcanza el cupo de horarios/canchas, los equipos que sobran quedan descansando.</div>

                <div style={{ marginTop: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={labelStyle}>Escenarios, canchas, días y horarios de cada cancha</label>
                    {Object.keys(configJornada.dias_por_escenario || {}).length > 0 && (
                      <button type="button" onClick={olvidarAjustesJornada} style={{ background: 'none', border: 'none', color: '#1a73e8', fontSize: '.72rem', fontWeight: '700', cursor: 'pointer', padding: '4px 0' }}>Empezar de cero</button>
                    )}
                  </div>
                  {Object.keys(configJornada.dias_por_escenario || {}).length > 0 && <div style={{ fontSize: '.68rem', color: '#9aa0a6', margin: '-2px 0 6px' }}>Se recuerdan para la próxima jornada, no tendrás que marcarlos otra vez.</div>}
                  {(() => {
                    const grupos_ = {}
                    canchas.forEach(c => { const k = c.escenario || 'Sin sede'; (grupos_[k] = grupos_[k] || []).push(c) })
                    const entradas = Object.entries(grupos_)
                    const seleccionadas = configJornada.cancha_ids || canchas.map(c => c.id)
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', border: '1px solid #f1f3f4', borderRadius: '10px', padding: '10px' }}>
                        {entradas.map(([esc, lista]) => {
                          const todasMarcadas = lista.every(c => seleccionadas.includes(c.id))
                          const escSeleccionado = todasMarcadas === true || lista.some(c => seleccionadas.includes(c.id))
                          const diasEsc = (configJornada.dias_por_escenario || {})[esc] || []
                          const canchasEscSeleccionadas = lista.filter(c => seleccionadas.includes(c.id))
                          return (
                            <div key={esc}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '.78rem', fontWeight: '700', color: '#202124', marginBottom: '4px' }}>
                                <input type="checkbox" checked={todasMarcadas} onChange={() => toggleEscenarioJornada(lista)}/>
                                🏟️ {esc} · {lista.length} cancha{lista.length !== 1 ? 's' : ''}
                              </label>
                              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginLeft: '22px' }}>
                                {lista.map(c => (
                                  <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '.75rem', color: '#5f6368' }}>
                                    <input type="checkbox" checked={seleccionadas.includes(c.id)} onChange={() => toggleCanchaJornada(c.id)}/>
                                    {c.nombre}
                                  </label>
                                ))}
                              </div>
                              {escSeleccionado && (
                                <div style={{ marginLeft: '22px', marginTop: '6px' }}>
                                  <div style={{ fontSize: '.68rem', color: diasEsc.length === 0 ? '#e8710a' : '#9aa0a6', marginBottom: '3px' }}>¿Qué días juega {esc}? {diasEsc.length === 0 && '(marca al menos uno)'}</div>
                                  <div style={{ display: 'flex', gap: '4px' }}>
                                    {DIAS_SEMANA_UI.map(d => {
                                      const activo = diasEsc.includes(d.key)
                                      return (
                                        <button key={d.key} onClick={() => toggleDiaEscenario(esc, d.key)} title={d.key}
                                          style={{ width: '26px', height: '26px', borderRadius: '6px', border: activo ? 'none' : '1px solid #dadce0', background: activo ? '#f9ab00' : '#fff', color: activo ? '#fff' : '#9aa0a6', fontSize: '.65rem', fontWeight: '700', cursor: 'pointer' }}>
                                          {d.corta}
                                        </button>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}
                              {/* Horarios de CADA cancha de este escenario, por cada día que
                                  el escenario juega — así una cancha puede tener horas
                                  distintas de otra el mismo día (ej: cancha 1 sábado
                                  7,8,9 / cancha 2 sábado solo 7 y 10). */}
                              {escSeleccionado && diasEsc.length > 0 && (
                                <div style={{ marginLeft: '22px', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                  {canchasEscSeleccionadas.map(c => (
                                    <div key={c.id} style={{ border: '1px solid #f1f3f4', borderRadius: '8px', padding: '8px' }}>
                                      <div style={{ fontSize: '.72rem', fontWeight: '700', color: '#202124', marginBottom: '6px' }}>⏰ Horarios de {c.nombre}</div>
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {diasEsc.map(diaKey => {
                                          const dia = DIAS_SEMANA.find(d => d.key === diaKey)
                                          const marcadas = (configJornada.horarios_por_cancha_dia || {})[c.id]?.[diaKey] || []
                                          return (
                                            <div key={diaKey}>
                                              <div style={{ fontSize: '.68rem', fontWeight: '600', color: marcadas.length === 0 ? '#e8710a' : '#5f6368', marginBottom: '3px' }}>{dia?.label}{marcadas.length === 0 && ' — marca al menos una hora'}</div>
                                              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                                {HORAS_CHIP.map(h => {
                                                  const activo = marcadas.includes(h)
                                                  return (
                                                    <button key={h} onClick={() => toggleHorarioCanchaDia(c.id, diaKey, h)}
                                                      style={{ padding: '3px 7px', borderRadius: '5px', border: activo ? 'none' : '1px solid #dadce0', background: activo ? '#1e8e3e' : '#fff', color: activo ? '#fff' : '#9aa0a6', fontSize: '.68rem', fontWeight: '600', cursor: 'pointer' }}>
                                                      {fmtHora12(h)}
                                                    </button>
                                                  )
                                                })}
                                              </div>
                                            </div>
                                          )
                                        })}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )
                        })}
                        {entradas.length === 0 && <div style={{ fontSize: '.78rem', color: '#9aa0a6' }}>Agrega canchas en la sección "Canchas" primero.</div>}
                      </div>
                    )
                  })()}
                </div>

                <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginTop: '10px' }}>
                  📅 El sorteo reparte los cruces entre esos días de ESA semana (el próximo sábado/domingo/etc que marques desde la fecha de inicio) y los horarios de cada cancha, según la preferencia de cada equipo — cada cancha juega solo en sus propias horas marcadas, aunque otra cancha del mismo escenario tenga horas distintas ese día. Si no alcanza el cupo para todos los cruces, los equipos que sobran quedan descansando (puedes generar otra jornada después para ellos).
                </div>
                {/* ¿Todos juegan o algún equipo descansa en esta jornada? */}
                <div style={{ marginTop: '16px', border: '1px solid #f1f3f4', borderRadius: '10px', padding: '12px' }}>
                  <label style={labelStyle}>¿Quieres que algún equipo descanse en esta jornada?</label>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {[{ v: false, t: 'Todos juegan' }, { v: true, t: 'Algún equipo descansa' }].map(op => {
                      const activo = !!configJornada.alguno_descansa === op.v
                      return (
                        <button key={String(op.v)} type="button" onClick={() => setConfigJornada(f => ({ ...f, alguno_descansa: op.v }))}
                          style={{ padding: '8px 14px', borderRadius: '8px', border: activo ? '2px solid #1a73e8' : '1px solid #dadce0', background: activo ? '#e8f0fe' : '#fff', color: activo ? '#1a73e8' : '#5f6368', fontSize: '.8rem', fontWeight: activo ? '700' : '500', cursor: 'pointer' }}>
                          {activo ? '✓ ' : ''}{op.t}
                        </button>
                      )
                    })}
                  </div>
                  {configJornada.alguno_descansa && (
                    <div style={{ marginTop: '12px' }}>
                      <div style={{ fontSize: '.72rem', color: (configJornada.descansan_ids || []).length === 0 ? '#e8710a' : '#5f6368', marginBottom: '8px' }}>
                        Marca los equipos que NO quieres programar en esta jornada {(configJornada.descansan_ids || []).length === 0 ? '(marca al menos uno)' : `· ${(configJornada.descansan_ids || []).length} descansa${(configJornada.descansan_ids || []).length !== 1 ? 'n' : ''}`}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '6px' }}>
                        {equipos.map(e => {
                          const marcado = (configJornada.descansan_ids || []).includes(e.id)
                          return (
                            <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '6px 8px', borderRadius: '8px', border: marcado ? '1px solid #f9ab00' : '1px solid #e8eaed', background: marcado ? '#fffbf0' : '#fff', fontSize: '.78rem', color: '#202124', minWidth: 0 }}>
                              <input type="checkbox" checked={marcado} onChange={() => setConfigJornada(f => {
                                const ids = f.descansan_ids || []
                                return { ...f, descansan_ids: ids.includes(e.id) ? ids.filter(x => x !== e.id) : [...ids, e.id] }
                              })}/>
                              <span style={{ width: '20px', height: '20px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0, display: 'inline-block' }}><TeamLogo logo_url={e.logo_url} name={e.name} size={20}/></span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
                {grupos.length > 1 && (
                  <div style={{ marginTop: '14px', border: '1px solid #f1f3f4', borderRadius: '10px', padding: '12px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '.8rem', color: '#202124', fontWeight: '600' }}>
                      <input type="checkbox" checked={permitirIntergrupo} onChange={e => setPermitirIntergrupo(e.target.checked)} style={{ width: '18px', height: '18px', cursor: 'pointer' }}/>
                      Permitir partidos intergrupo<AyudaTermino texto="Intergrupo: un partido entre equipos que están en grupos distintos." />
                    </label>
                    {permitirIntergrupo && (
                      <div style={{ marginTop: '10px' }}>
                        <div style={{ fontSize: '.74rem', color: '#5f6368', marginBottom: '6px' }}>Partidos intergrupo por equipo</div>
                        <div style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid #dadce0', borderRadius: '10px', overflow: 'hidden' }}>
                          <button type="button" onClick={() => setIntergrupoPorEquipo(n => Math.max(1, (parseInt(n, 10) || 1) - 1))}
                            style={{ width: '44px', height: '40px', border: 'none', background: '#f8f9fa', cursor: 'pointer', fontSize: '1.2rem', fontWeight: '700', color: '#5f6368' }}>−</button>
                          <div style={{ minWidth: '48px', textAlign: 'center', fontSize: '1rem', fontWeight: '800', color: '#202124' }}>{intergrupoPorEquipo}</div>
                          <button type="button" onClick={() => setIntergrupoPorEquipo(n => Math.min(10, (parseInt(n, 10) || 1) + 1))}
                            style={{ width: '44px', height: '40px', border: 'none', background: '#f8f9fa', cursor: 'pointer', fontSize: '1.2rem', fontWeight: '700', color: '#5f6368' }}>+</button>
                        </div>
                        <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginTop: '8px', lineHeight: 1.45 }}>
                          Para que ningún equipo descanse: si a un equipo no le queda rival de su grupo en la jornada, se le programa uno de otro grupo (sin repetir cruces). Cada equipo jugará como máximo {intergrupoPorEquipo} partido{intergrupoPorEquipo > 1 ? 's' : ''} intergrupo en todo el torneo — los ya programados cuentan. Puede ser incluso su primer partido.
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginTop: '10px' }}>
                  ℹ️ El sorteo evita repetir cruces ya jugados o programados. Si un equipo no tiene rival nuevo, queda descansando.
                </div>
                {(() => {
                  const usadas = canchas.filter(c => (configJornada.cancha_ids || canchas.map(x => x.id)).includes(c.id))
                  let cupos = 0
                  usadas.forEach(c => {
                    const dias = (configJornada.dias_por_escenario || {})[c.escenario || 'Sin sede'] || []
                    dias.forEach(d => { cupos += ((configJornada.horarios_por_cancha_dia || {})[c.id]?.[d] || []).length })
                  })
                  const descansan = configJornada.alguno_descansa ? (configJornada.descansan_ids || []).length : 0
                  const juegan = Math.max(0, equipos.length - descansan)
                  const necesarios = Math.floor(juegan / 2)
                  let semanas = 1
                  if (configJornada.fecha && configJornada.fecha_fin && configJornada.fecha_fin >= configJornada.fecha) {
                    const dd = Math.round((new Date(configJornada.fecha_fin + 'T00:00:00') - new Date(configJornada.fecha + 'T00:00:00')) / 86400000)
                    semanas = Math.min(40, Math.floor(dd / 7) + 1)
                  }
                  const sinDatos = cupos === 0
                  const alcanza = cupos >= necesarios
                  const color = sinDatos ? '#e8710a' : alcanza ? '#1e8e3e' : '#e8710a'
                  return (
                    <div style={{ marginTop: '14px', padding: '10px 12px', borderRadius: '10px', background: sinDatos || !alcanza ? '#fff8e1' : '#e6f4ea', borderLeft: `4px solid ${color}`, fontSize: '.78rem', color: '#202124', lineHeight: 1.45 }}>
                      {sinDatos
                        ? 'Marca los días y horarios de tus canchas para saber cuántos partidos caben por semana.'
                        : alcanza
                          ? <>✓ <b>Alcanza:</b> tus canchas tienen {cupos} horario{cupos !== 1 ? 's' : ''} por semana y se necesitan hasta {necesarios} partido{necesarios !== 1 ? 's' : ''} ({juegan} equipos).{semanas > 1 ? ` Vas a programar ${semanas} semanas.` : ''}</>
                          : <>⚠️ <b>Faltan {necesarios - cupos} horario{necesarios - cupos !== 1 ? 's' : ''} por semana:</b> se necesitan hasta {necesarios} partidos y tus canchas solo tienen {cupos}. Agrega más horarios, canchas o días; si no, algunos partidos quedarán sin hora y tendrás que editarlos a mano.</>}
                    </div>
                  )
                })()}
                <button onClick={generarJornada} style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px', background: '#1a73e8', border: 'none', borderRadius: '8px', padding: '8px 18px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500' }}>
                  <Shuffle size={16}/> Generar jornada aleatoria
                </button>
                <div style={{ fontSize: '.74rem', color: '#5f6368', marginTop: '8px', lineHeight: 1.45 }}>
                  Arma una jornada con tus canchas, días y horarios, y reparte los cruces. Úsala cuando juegas por fechas.
                </div>
              </div>
              {jornadaGenerada.length > 0 && (
                <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem' }}>{new Set(jornadaGenerada.map(p => p.jn ?? 0)).size > 1 ? `${new Set(jornadaGenerada.map(p => p.jn ?? 0)).size} jornadas` : `Jornada ${jornadaGenerada[0]?.jn ?? (configJornada.numero || fechas.length + 1)}`}</div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button onClick={salirJornada} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff', border: '1px solid #fad2cf', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', color: '#d93025', fontSize: '.8rem' }}><X size={14}/> Salir</button>
                      <button onClick={generarJornada} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', color: '#5f6368', fontSize: '.8rem' }}><Shuffle size={14}/> Regenerar</button>
                      <button onClick={handleGuardarJornada} disabled={loadingPartido} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#1e8e3e', border: 'none', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '500', opacity: loadingPartido ? .7 : 1 }}><Check size={14}/> {loadingPartido ? 'Guardando...' : 'Guardar jornada'}</button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {jornadaGenerada.map((p, i) => {
                      const veces = p.descanso ? 0 : vecesEnfrentados(p.local?.id, p.visitante?.id)
                      const nuevaJornada = i === 0 || (jornadaGenerada[i - 1].jn ?? null) !== (p.jn ?? null)
                      const multiples = new Set(jornadaGenerada.map(x => x.jn ?? 0)).size > 1
                      return (
                      <Fragment key={i}>
                      {multiples && nuevaJornada && (
                        <div style={{ margin: i === 0 ? '0 0 2px' : '14px 0 2px', fontWeight: '800', fontSize: '.82rem', color: '#1a73e8', borderBottom: '2px solid #e8f0fe', paddingBottom: '4px' }}>Jornada {p.jn}</div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px 12px', borderRadius: '10px', border: veces > 0 ? '1px solid #f9ab00' : '1px solid #e8eaed', background: p.descanso ? '#f8f9fa' : veces > 0 ? '#fffbf0' : '#fff' }}>
                        {p.descanso ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div data-drop-pi={i} data-drop-slot="local"
                              onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); iniciarDragEquipo(i, 'local') }}
                              onPointerMove={e => moverDragEquipo(e.clientX, e.clientY)}
                              onPointerUp={e => soltarDragEquipo(e.clientX, e.clientY)}
                              onPointerCancel={cancelarDragEquipo}
                              style={{ flex: 1, minWidth: '160px', display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 10px', borderRadius: '8px', cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', opacity: drag?.pi === i && drag?.slot === 'local' ? .4 : 1, border: dragOver?.pi === i && dragOver?.slot === 'local' ? '2px dashed #1a73e8' : '2px solid transparent', background: dragOver?.pi === i && dragOver?.slot === 'local' ? 'rgba(26,115,232,.06)' : 'transparent' }}>
                              <GripVertical size={13} color="#9aa0a6"/>
                              <div style={{ width: '24px', height: '24px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={p.local?.logo_url} name={p.local?.name} size={24}/></div>
                              <span style={{ color: '#9aa0a6', fontSize: '.875rem', fontStyle: 'italic' }}>{p.local?.name} — descansa{p.descansoElegido ? ' (lo marcaste para que descanse)' : p.sinDisponibilidad ? ' (sin cupo de horario/cancha)' : ''}</span>
                            </div>
                            <span style={{ fontSize: '.65rem', color: '#bdbdbd' }}>arrástralo sobre un partido para ponerlo a jugar</span>
                          </div>
                        ) : (
                          <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div data-drop-pi={i} data-drop-slot="local"
                              onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); iniciarDragEquipo(i, 'local') }}
                              onPointerMove={e => moverDragEquipo(e.clientX, e.clientY)}
                              onPointerUp={e => soltarDragEquipo(e.clientX, e.clientY)}
                              onPointerCancel={cancelarDragEquipo}
                              style={{ flex: 1, minWidth: '120px', display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 10px', borderRadius: '8px', cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', opacity: drag?.pi === i && drag?.slot === 'local' ? .4 : 1, border: dragOver?.pi === i && dragOver?.slot === 'local' ? '2px dashed #1a73e8' : '2px solid transparent', background: dragOver?.pi === i && dragOver?.slot === 'local' ? 'rgba(26,115,232,.06)' : 'transparent' }}>
                              <GripVertical size={13} color="#9aa0a6"/>
                              <div style={{ width: '24px', height: '24px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={p.local?.logo_url} name={p.local?.name} size={24}/></div>
                              <div style={{ minWidth: 0 }}><div style={{ fontWeight: '600', color: '#202124', fontSize: '.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.local?.name}</div><div style={{ fontSize: '.65rem', color: '#9aa0a6' }}>Local</div><AvisoMulta monto={multasPorEquipo[p.local?.id]}/></div>
                            </div>
                            <span style={{ fontWeight: '700', color: '#9aa0a6', fontSize: '.75rem', flexShrink: 0 }}>VS</span>
                            <div data-drop-pi={i} data-drop-slot="visitante"
                              onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); iniciarDragEquipo(i, 'visitante') }}
                              onPointerMove={e => moverDragEquipo(e.clientX, e.clientY)}
                              onPointerUp={e => soltarDragEquipo(e.clientX, e.clientY)}
                              onPointerCancel={cancelarDragEquipo}
                              style={{ flex: 1, minWidth: '120px', display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end', padding: '6px 10px', borderRadius: '8px', cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', opacity: drag?.pi === i && drag?.slot === 'visitante' ? .4 : 1, border: dragOver?.pi === i && dragOver?.slot === 'visitante' ? '2px dashed #e8710a' : '2px solid transparent', background: dragOver?.pi === i && dragOver?.slot === 'visitante' ? 'rgba(232,113,10,.06)' : 'transparent' }}>
                              <div style={{ textAlign: 'right', minWidth: 0 }}><div style={{ fontWeight: '600', color: '#202124', fontSize: '.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.visitante?.name}</div><div style={{ fontSize: '.65rem', color: '#9aa0a6' }}>Visitante</div><AvisoMulta monto={multasPorEquipo[p.visitante?.id]} derecha/></div>
                              <div style={{ width: '24px', height: '24px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={p.visitante?.logo_url} name={p.visitante?.name} size={24}/></div>
                              <GripVertical size={13} color="#9aa0a6"/>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              {p.intergrupo && <span style={{ fontSize: '.65rem', color: '#9955ff', background: '#f3e8fd', borderRadius: '10px', padding: '2px 8px', fontWeight: '600' }}>Intergrupo</span>}
                              {editJornadaIdx === i ? (
                                <>
                                  <input type="date" value={p.fecha || configJornada.fecha} onChange={e => actualizarPartidoJornada(i, { fecha: e.target.value })}
                                    style={{ fontSize: '.75rem', padding: '3px 6px', border: '1px solid #dadce0', borderRadius: '6px', color: '#202124' }}/>
                                  <input type="time" value={p.hora || ''} onChange={e => actualizarPartidoJornada(i, { hora: e.target.value })}
                                    style={{ fontSize: '.75rem', padding: '3px 6px', border: '1px solid #dadce0', borderRadius: '6px', color: '#202124' }}/>
                                  <select value={p.cancha ? String(p.cancha.id) : ''} onChange={e => actualizarPartidoJornada(i, { cancha: canchas.find(c => String(c.id) === e.target.value) || null })}
                                    style={{ fontSize: '.75rem', padding: '3px 6px', border: '1px solid #dadce0', borderRadius: '6px', color: '#202124', maxWidth: '140px' }}>
                                    <option value="">Sin cancha</option>
                                    {canchas.map(c => <option key={c.id} value={String(c.id)}>{c.escenario ? `${c.escenario} · ` : ''}{c.nombre}</option>)}
                                  </select>
                                  <button onClick={() => setEditJornadaIdx(null)} title="Listo"
                                    style={{ background: '#1e8e3e', border: 'none', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center' }}>
                                    <Check size={13}/>
                                  </button>
                                </>
                              ) : (
                                <>
                                  {p.fecha && (
                                    <span style={{ fontSize: '.72rem', color: '#5f6368' }}>📅 {new Date(p.fecha + 'T00:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: '2-digit', month: 'short' })}</span>
                                  )}
                                  {p.hora ? (
                                    <span style={{ fontSize: '.72rem', color: '#5f6368' }}>🕐 {fmtHora12(p.hora)}</span>
                                  ) : (
                                    <span style={{ fontSize: '.72rem', color: '#d93025', fontWeight: '700' }}>🕐 Sin hora</span>
                                  )}
                                  <span style={{ fontSize: '.72rem', color: '#1a73e8', background: '#e8f0fe', borderRadius: '10px', padding: '2px 8px' }}>📍 {p.cancha ? `${p.cancha.escenario ? p.cancha.escenario + ' · ' : ''}${p.cancha.nombre}` : 'Sin cancha'}</span>
                                  <button onClick={() => setEditJornadaIdx(i)} title="Editar fecha, horario y cancha"
                                    style={{ background: 'none', border: '1px solid #dadce0', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer', color: '#5f6368', fontSize: '.72rem' }}>
                                    ✏️ Editar
                                  </button>
                                </>
                              )}
                              <button onClick={() => handleEliminarParejaJornada(i)} title="Eliminar partido — ambos equipos pasan a descansar"
                                style={{ background: 'none', border: '1px solid #fad2cf', borderRadius: '6px', padding: '4px', cursor: 'pointer', color: '#d93025', display: 'flex', alignItems: 'center' }}>
                                <X size={13}/>
                              </button>
                          </div>
                          </>
                        )}
                        {!p.descanso && p.sinCoincidencia && (
                          <div style={{ fontSize: '.72rem', color: '#e8710a', fontWeight: '600', paddingLeft: '10px' }}>
                            ⚠️ {p.local?.name} y {p.visitante?.name} no comparten ningún día preferido — se le puso una fecha cualquiera del rango, revisala.
                          </div>
                        )}
                        {!p.descanso && p.sinCupoPreferencia && (
                          <div style={{ fontSize: '.72rem', color: '#5f6368', fontWeight: '600', paddingLeft: '10px' }}>
                            ℹ️ El día preferido de {p.local?.name} y/o {p.visitante?.name} ya no tenía cupo — se programó en otro día disponible.
                          </div>
                        )}
                        {!p.descanso && p.sinHorarioDisponible && (
                          <div style={{ fontSize: '.72rem', color: '#e8710a', fontWeight: '600', paddingLeft: '10px' }}>
                            ⚠️ No había ningún horario libre ese día que cumpliera el "no antes de" de {p.local?.name} y/o {p.visitante?.name} — se le puso el horario disponible más cercano, revisalo.
                          </div>
                        )}
                        {!p.descanso && p.sinCupo && (
                          <div style={{ fontSize: '.72rem', color: '#d93025', fontWeight: '600', paddingLeft: '10px' }}>
                            ⚠️ No alcanzó cupo (horarios × canchas) ese día para este partido — quedó SIN hora ni cancha. Marca más horas para ese día, agrega otra cancha/escenario, o edita el horario acá con "✏️ Editar" para ponerlo en otro momento.
                          </div>
                        )}
                        {veces > 0 && (
                          <div style={{ fontSize: '.72rem', color: '#d93025', fontWeight: '600', paddingLeft: '10px' }}>
                            ⚠️ Estos equipos ya se enfrentaron {veces} {veces > 1 ? 'veces' : 'vez'} en este torneo — puedes dejarlo igual o arrastrar otro equipo
                          </div>
                        )}
                        {!p.descanso && p.visitante && (() => {
                          const opts = { fecha: p.fecha || configJornada.fecha, hora: p.hora || '', canchaId: p.cancha?.id }
                          return <AvisosRotacion items={[
                            { nombre: p.local?.name, a: analizarRotacionEquipo(partidos, p.local?.id, opts, canchas) },
                            { nombre: p.visitante?.name, a: analizarRotacionEquipo(partidos, p.visitante?.id, opts, canchas) },
                          ]}/>
                        })()}
                      </div>
                      </Fragment>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── TAB EQUIPOS ── */}
      {tab === 'equipos' && (esOrganizador && torneoFinalizado ? (
        <div style={{ padding: '48px', textAlign: 'center', color: '#9aa0a6', background: '#fff', borderRadius: '12px', border: '1px solid #e8eaed' }}>
          <Trophy size={36} style={{ opacity: .3, marginBottom: '8px' }}/>
          <div>Este torneo ya finalizó — los equipos y jugadores ya no están disponibles.</div>
        </div>
      ) : (
        <div>
          {esOrganizador && (torneo?.equipos_permitidos || 0) === 0 && (
            <div style={{ background: '#fff8e1', border: '1px solid #ffe08a', borderRadius: '12px', padding: '14px 16px', marginBottom: '14px' }}>
              <div style={{ fontWeight: '700', color: '#7a5600', fontSize: '.9rem', marginBottom: '4px' }}>Tu torneo aún no tiene cupo de equipos</div>
              <div style={{ fontSize: '.82rem', color: '#7a5600', lineHeight: 1.5, marginBottom: '10px' }}>
                Para inscribir equipos, Golmebol debe habilitarte el cupo de este torneo. Escríbenos por el chat de ayuda y te lo activamos.
              </div>
              <button type="button" onClick={() => abrirChatAyuda(`Hola Golmebol! Soy organizador del torneo "${torneo?.name || ''}" y quiero que me habiliten el cupo de equipos.`)}
          style={{ border:'none', cursor:'pointer', fontFamily:'inherit', boxSizing:'border-box', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 16px', background: '#25d366', color: '#fff', borderRadius: '10px', fontWeight: '700', fontSize: '.85rem', textDecoration: 'none' }}>
          Pedir cupo por el chat
        </button>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ fontSize: '.8rem', color: '#9aa0a6' }}>
              {equipos.length} equipo{equipos.length!==1?'s':''} activos
              {esOrganizador && (
                <span style={{ marginLeft: '8px', fontWeight: '600', color: cupoEquiposAlcanzado() ? '#d93025' : '#5f6368' }}>
                  · Cupo {equipos.length}/{torneo?.equipos_permitidos || 0}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {!esOrganizador && (
                <button onClick={() => setVerDesact(!verDesact)}
                  style={{ padding: '6px 14px', background: 'none', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.8rem' }}>
                  {verDesact ? 'Ocultar desactivados' : 'Ver desactivados'}
                </button>
              )}
              {equipos.length > 0 && (
                <button onClick={() => setShowFlyerTorneo(true)}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff', border: '1px solid #1a73e8', borderRadius: '8px', padding: '8px 16px', cursor: 'pointer', color: '#1a73e8', fontSize: '.875rem', fontWeight: '500' }}>
                  <ImageIcon size={16}/> Crear flyer
                </button>
              )}
              <button onClick={() => setShowAgregarEquipo(true)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#1a73e8', border: 'none', borderRadius: '8px', padding: '8px 16px', cursor: 'pointer', color: '#fff', fontSize: '.875rem', fontWeight: '500' }}>
                <Plus size={16}/> Agregar equipo
              </button>
            </div>
          </div>

          {/* Equipos activos */}
          {equipos.length === 0 ? (
            <div style={{ padding: '48px', textAlign: 'center', color: '#9aa0a6', background: '#fff', borderRadius: '12px', border: '1px solid #e8eaed' }}>
              <Shield size={36} style={{ opacity: .3, marginBottom: '8px' }}/><div>No hay equipos inscritos</div>
            </div>
          ) : (
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', boxShadow: '0 1px 3px rgba(0,0,0,.06)', marginBottom: '16px' }}>
              {equipos.map((e, i) => {
                const jugsEquipo = jugadores.filter(j => j.team_id === e.id && j.activo !== false)
                const grupoEq    = grupoEquipos.find(ge => ge.team_id === e.id)
                const grupo      = grupoEq ? grupos.find(g => g.id === grupoEq.grupo_id) : null
                const menuAbierto = menuEquipoId === e.id
                const equipoDiv = (
                  <div style={{ padding: '14px 20px', borderBottom: jugadoresEquipoId!==e.id && i < equipos.length - 1 ? '1px solid #f1f3f4' : 'none', display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '10px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={e.logo_url} name={e.name} size={44}/></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>{e.name}</div>
                        {grupo && <span style={{ fontSize: '.68rem', color: '#9955ff', background: '#f3e8fd', borderRadius: '10px', padding: '1px 8px', fontWeight: '600' }}>{grupo.nombre}</span>}
                      </div>
                      <div style={{ fontSize: '.72rem', color: '#9aa0a6', marginTop: '2px', display: 'flex', gap: '8px' }}>
                        <span>👥 {jugsEquipo.length} jugadores</span>
                        {e.city && <span>📍 {e.city}</span>}
                        {e.modalidad && <span>{e.modalidad}</span>}
                      </div>
                      {jugsEquipo.length === 0 && <div style={{ fontSize: '.7rem', color: '#e8710a', fontWeight: '600', marginTop: '3px' }}>Aún sin jugadores · toca «Link» para que el delegado los inscriba</div>}
                    </div>
                    <button type="button" onClick={() => { setDuracionLinkDias(1); setLinkRegistroEquipo(e); setMenuEquipoId(null) }}
                      title="Enviar el link para que el delegado inscriba a los jugadores de este equipo"
                      style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 13px', minHeight: '38px', borderRadius: '19px', cursor: 'pointer', fontSize: '.78rem', fontWeight: '800', border: jugsEquipo.length === 0 ? 'none' : '1px solid #dadce0', background: jugsEquipo.length === 0 ? '#1a73e8' : '#fff', color: jugsEquipo.length === 0 ? '#fff' : '#1a73e8' }}>
                      🔗 Link
                    </button>
                    {/* Menú 3 puntos */}
                    <div style={{ position: 'relative', flexShrink: 0 }}>
                      <button
                        aria-label={`Opciones de ${e.name}`}
                        onClick={ev => {
                          if (menuAbierto) { setMenuEquipoId(null); return }
                          // Abre hacia abajo si cabe; si no, hacia arriba; siempre dentro de la pantalla (sin tapar la barra de abajo)
                          const r = ev.currentTarget.getBoundingClientRect()
                          const vh = window.innerHeight, vw = window.innerWidth
                          const BARRA_ABAJO = 76, ALTO_MENU = 370
                          const right = Math.max(8, vw - r.right)
                          if (vh - r.bottom - BARRA_ABAJO >= ALTO_MENU) setMenuEquipoPos({ top: r.bottom + 4, right, maxH: vh - r.bottom - BARRA_ABAJO - 4 })
                          else if (r.top - 12 >= ALTO_MENU) setMenuEquipoPos({ bottom: vh - r.top + 4, right, maxH: r.top - 12 })
                          else setMenuEquipoPos({ top: 8, right, maxH: vh - 16 - BARRA_ABAJO })
                          setMenuEquipoId(e.id)
                        }}
                        style={{ background: menuAbierto ? '#e8f0fe' : '#f1f3f4', border: menuAbierto ? '1px solid #1a73e8' : '1px solid #dadce0', borderRadius: '50%', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: menuAbierto ? '#1a73e8' : '#3c4043', touchAction: 'manipulation' }}>
                        <MoreHorizontal size={22} strokeWidth={2.6}/>
                      </button>
                      {menuAbierto && menuEquipoPos && (
                        <>
                        <div onClick={() => setMenuEquipoId(null)} style={{ position: 'fixed', inset: 0, zIndex: 199 }}/>
                        <div style={{ position: 'fixed', right: menuEquipoPos.right, ...(menuEquipoPos.top !== undefined ? { top: menuEquipoPos.top } : { bottom: menuEquipoPos.bottom }), maxHeight: menuEquipoPos.maxH, overflowY: 'auto', background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', boxShadow: '0 8px 30px rgba(0,0,0,.2)', zIndex: 200, minWidth: '230px', padding: '6px 0' }}>
                          {[
                            { titulo: 'Jugadores', ops: [
                              { label: 'Ver jugadores', icon: '👥', action: () => { setJugadoresEquipoId(jugadoresEquipoId===e.id?null:e.id); setMenuEquipoId(null) } },
                              { label: 'Enviar link de registro', icon: '🔗', action: () => { setDuracionLinkDias(1); setLinkRegistroEquipo(e); setMenuEquipoId(null) } },
                            ] },
                            { titulo: 'Documentos e imagen', ops: [
                              { label: 'Planilla del equipo (PDF)', icon: '📄', action: () => { abrirPlanillaEquipo(e); setMenuEquipoId(null) } },
                              { label: 'Poster bienvenida', icon: '🖼️', action: () => { setPosterEquipo(e); setMenuEquipoId(null) } },
                              { label: 'Uniforme', icon: '👕', action: () => { setUniformeEquipo(e); setMenuEquipoId(null) } },
                              { label: 'Descargar escudo', icon: '⬇️', action: () => { descargarEscudo(e); setMenuEquipoId(null) } },
                            ] },
                            { titulo: 'Equipo', ops: [
                              { label: 'Cambiar nombre en este torneo', icon: '🏷️', action: () => { setNombreTorneoForm(e.name || ''); setRenombrarEquipo(e); setMenuEquipoId(null) } },
                              { label: 'Editar equipo (datos generales)', icon: '✏️', action: () => { setMenuEquipoId(null); navigate(`/admin/equipos/${e.id}`) } },
                            ] },
                            { titulo: '', ops: [
                              { label: 'Quitar equipo del torneo', icon: '🚫', action: () => { handleDesactivarEquipo(e); setMenuEquipoId(null) }, color: '#d93025' },
                            ] },
                          ].map((gr, gi) => (
                            <div key={gi} style={{ borderTop: gi > 0 ? '1px solid #f1f3f4' : 'none', marginTop: gi > 0 ? '4px' : 0, paddingTop: gi > 0 ? '4px' : 0 }}>
                              {gr.titulo && <div style={{ padding: '4px 16px 2px', fontSize: '.62rem', fontWeight: '800', letterSpacing: '.08em', color: '#9aa0a6', textTransform: 'uppercase' }}>{gr.titulo}</div>}
                              {gr.ops.map((op, idx) => (
                                <button key={idx} onClick={op.action}
                                  style={{ width: '100%', padding: '9px 16px', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.875rem', color: op.color||'#202124', textAlign: 'left' }}
                                  onMouseEnter={e2 => e2.currentTarget.style.background='#f8f9fa'}
                                  onMouseLeave={e2 => e2.currentTarget.style.background='none'}>
                                  <span>{op.icon}</span>{op.label}
                                </button>
                              ))}
                            </div>
                          ))}
                        </div>
                        </>
                      )}
                    </div>
                  </div>
                )
                return (
                  <Fragment key={e.id}>
                    {equipoDiv}
                    {/* Panel jugadores del equipo */}
                  {jugadoresEquipoId === e.id && (() => {
                    const jugsActivos = jugadores.filter(j => j.team_id === e.id && j.activo !== false)
                    const jugsDesact  = jugadores.filter(j => j.team_id === e.id && j.activo === false)
                    return (
                      <div style={{ borderTop:'1px solid #f1f3f4', background:'#f8f9fa', padding:'12px 20px 14px' }}>
                        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'10px', marginBottom:'10px', flexWrap:'wrap' }}>
                          <div style={{ fontSize:'.72rem', fontWeight:'700', color: torneo?.limite_jugadores_equipo && jugsActivos.length >= torneo.limite_jugadores_equipo ? '#d93025' : '#5f6368' }}>
                            👥 Jugadores de {e.name} · {jugsActivos.length}/{torneo?.limite_jugadores_equipo || '∞'}
                          </div>
                          {/* Agregar jugador directo (busca por cédula o crea uno nuevo),
                              sin necesidad de generar/enviar el link de registro — abre la
                              pestaña "Jugadores" del equipo con ESTE torneo ya elegido, así
                              queda en el equipo y inscrito en este torneo. */}
                          <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                            {jugsActivos.length > 1 && (
                              <button onClick={() => { setSacarVariosEquipoId(sacarVariosEquipoId === e.id ? null : e.id); setSeleccionSacar(new Set()); setSacarConfirmId(null); setJugadorAbiertoId(null) }}
                                style={{ background: sacarVariosEquipoId === e.id ? '#c5221f' : '#fce8e6', border:'none', borderRadius:'6px', padding:'4px 10px', cursor:'pointer', color: sacarVariosEquipoId === e.id ? '#fff' : '#c5221f', fontSize:'.7rem', fontWeight:'700' }}>
                                {sacarVariosEquipoId === e.id ? 'Cancelar' : '🚪 Sacar varios'}
                              </button>
                            )}
                            <button onClick={() => navigate(`/admin/equipos/${e.id}?tab=jugadores&torneo=${id}`)}
                              style={{ background:'#e8f0fe', border:'none', borderRadius:'6px', padding:'4px 10px', cursor:'pointer', color:'#1a73e8', fontSize:'.7rem', fontWeight:'700', display:'flex', alignItems:'center', gap:'4px' }}>
                              <Plus size={11}/> Agregar jugador
                            </button>
                          </div>
                        </div>
                        {sacarVariosEquipoId === e.id && (
                          <div style={{ background:'#fff4f3', border:'1px solid #fad2cf', borderRadius:'10px', padding:'10px 12px', marginBottom:'8px', fontSize:'.8rem', color:'#3c4043', lineHeight:1.4 }}>
                            Toca a los jugadores que quieres sacar y después el botón rojo de abajo. Se conserva todo lo que jugaron.
                          </div>
                        )}
                        {jugsActivos.length === 0 ? (
                          <div style={{ fontSize:'.78rem', color:'#9aa0a6', marginBottom:'8px' }}>Sin jugadores activos</div>
                        ) : (
                          <div style={{ display:'flex', flexDirection:'column', gap:'5px', marginBottom:'10px' }}>
                            {jugsActivos.map(j => {
                              const p = j.players || {}
                              const sancion = sancionDeJugador(j.player_id)
                              const abierto = jugadorAbiertoId === j.id
                              const modoVarios = sacarVariosEquipoId === e.id
                              const marcado = seleccionSacar.has(j.id)
                              const preguntando = sacarConfirmId === j.id
                              return (
                                <div key={j.id} style={{ display:'flex', flexDirection:'column', gap:'0', background:'#fff', borderRadius:'10px', padding:'0', border: sancion ? '1px solid #fad2cf' : (abierto ? '1px solid #aecbfa' : '1px solid #e8eaed'), overflow:'hidden' }}>
                                  {/* Fila compacta: solo foto pequeña + nombre + marcas. Al tocarla se abren
                                      los botones (uno solo abierto a la vez). */}
                                  <div role="button" tabIndex={0} aria-expanded={modoVarios ? undefined : abierto} aria-pressed={modoVarios ? marcado : undefined}
                                    onClick={() => (modoVarios ? alternarSeleccionSacar(j.id) : preguntando ? null : alternarJugador(j.id))}
                                    onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (modoVarios) alternarSeleccionSacar(j.id); else alternarJugador(j.id) } }}
                                    style={{ display:'flex', alignItems:'center', gap:'10px', padding:'10px 12px', minHeight:'48px', cursor:'pointer', background: marcado ? '#fce8e6' : preguntando ? '#fff4f3' : abierto ? '#f4f8ff' : '#fff', WebkitTapHighlightColor:'transparent', touchAction:'manipulation' }}>
                                    {modoVarios && (
                                      <span aria-hidden="true" style={{ width:'26px', height:'26px', borderRadius:'7px', flexShrink:0, border:`2px solid ${marcado ? '#c5221f' : '#bdc1c6'}`, background: marcado ? '#c5221f' : '#fff', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:'900', fontSize:'.9rem' }}>{marcado ? '✓' : ''}</span>
                                    )}
                                    <span style={{ width:'32px', height:'32px', borderRadius:'50%', overflow:'hidden', background:'#f1f3f4', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                                      {p.photo_face_url || p.photo_url
                                        ? <img src={urlMini(p.photo_face_url||p.photo_url, 40)} onError={alFallarMini} loading="lazy" decoding="async" alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
                                        : <span style={{ fontSize:'.9rem' }}>👤</span>}
                                    </span>
                                    <div style={{ flex:1, minWidth:0 }}>
                                      <div style={{ fontSize:'.9rem', fontWeight:'700', color:'#202124', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.name||'—'}</div>
                                      {(p.es_profesional || p.es_exprofesional || p.es_elite || p.es_mayor_35 || p.etiqueta_personalizada || sancion) && (
                                        <div style={{ display:'flex', gap:'4px', flexWrap:'wrap', marginTop:'3px' }}>
                                          {p.es_profesional && <span style={{ fontSize:'.62rem', fontWeight:'800', color:'#fff', background:'#7b3ff2', borderRadius:'8px', padding:'1px 7px' }}>🎓 Profesional</span>}
                                          {p.es_exprofesional && <span style={{ fontSize:'.62rem', fontWeight:'800', color:'#fff', background:'#d97706', borderRadius:'8px', padding:'1px 7px' }}>⚽ Exprofesional</span>}
                                          {p.es_elite && <span style={{ fontSize:'.62rem', fontWeight:'800', color:'#fff', background:'#e6a100', borderRadius:'8px', padding:'1px 7px' }}>⭐ Élite</span>}
                                          {p.es_mayor_35 && <span style={{ fontSize:'.62rem', fontWeight:'800', color:'#fff', background:'#1a73e8', borderRadius:'8px', padding:'1px 7px' }}>+35</span>}
                                          {p.etiqueta_personalizada && <span style={{ fontSize:'.62rem', fontWeight:'800', color:'#3c4043', background:'#e8eaed', borderRadius:'8px', padding:'1px 7px' }}>🏷️ {p.etiqueta_personalizada}</span>}
                                          {sancion && <span style={{ fontSize:'.62rem', fontWeight:'800', color:'#fff', background:'#d93025', borderRadius:'8px', padding:'1px 7px' }}>🚫 Sancionado</span>}
                                        </div>
                                      )}
                                    </div>
                                    {!modoVarios && (preguntando ? (
                                      <span style={{ display:'flex', gap:'6px', flexShrink:0 }} onClick={ev => ev.stopPropagation()}>
                                        <button type="button" disabled={sacando} onClick={() => sacarJugadores([j])}
                                          style={{ minHeight:'38px', padding:'0 12px', borderRadius:'8px', border:'none', background:'#c5221f', color:'#fff', fontSize:'.8rem', fontWeight:'800', cursor:'pointer', opacity: sacando ? .6 : 1 }}>
                                          {sacando ? 'Sacando…' : 'Sí, sacar'}
                                        </button>
                                        <button type="button" onClick={() => setSacarConfirmId(null)}
                                          style={{ minHeight:'38px', padding:'0 10px', borderRadius:'8px', border:'1px solid #dadce0', background:'#fff', color:'#5f6368', fontSize:'.8rem', fontWeight:'700', cursor:'pointer' }}>
                                          No
                                        </button>
                                      </span>
                                    ) : (
                                      <button type="button" aria-label={`Sacar a ${p.name || 'jugador'} del equipo`}
                                        onClick={ev => { ev.stopPropagation(); setSacarConfirmId(j.id); setJugadorAbiertoId(null) }}
                                        style={{ minHeight:'36px', padding:'0 10px', borderRadius:'8px', border:'1px solid #fad2cf', background:'#fff', color:'#c5221f', fontSize:'.76rem', fontWeight:'800', cursor:'pointer', flexShrink:0, touchAction:'manipulation' }}>
                                        🚪 Sacar
                                      </button>
                                    ))}
                                    {!modoVarios && !preguntando && <span aria-hidden="true" style={{ color:'#5f6368', fontSize:'.8rem', flexShrink:0, transform: abierto ? 'rotate(180deg)' : 'none', transition:'transform .15s' }}>▼</span>}
                                  </div>
                                  {preguntando && (
                                    <div style={{ padding:'0 12px 10px', fontSize:'.78rem', color:'#c5221f', fontWeight:'700', background:'#fff4f3' }}>
                                      ¿Sacar a {p.name || 'este jugador'} del equipo? Se conserva todo lo que jugó.
                                    </div>
                                  )}
                                  {abierto && !modoVarios && (
                                  <div style={{ display:'flex', flexDirection:'column', gap:'8px', padding:'4px 12px 12px', borderTop:'1px solid #eef1f6' }}>
                                  {sancion && (
                                    <div style={{ fontSize:'.72rem', color:'#d93025', fontWeight:'600', marginTop:'6px' }}>
                                      🚫 Sancionado{sancion.fecha_fin ? ` hasta ${new Date(sancion.fecha_fin).toLocaleDateString('es-CO')}` : ' (indefinido)'} — {sancion.motivo}
                                    </div>
                                  )}
                                  {/* Acciones del jugador, agrupadas y con una frase que explica qué hace cada una
                                      (mismas acciones y mismas reglas de siempre). */}
                                  {(() => {
                                    const filaAccion = { display:'flex', alignItems:'flex-start', gap:'10px', flexWrap:'wrap', padding:'8px 0', borderTop:'1px solid #f1f3f4' }
                                    const botonBase = { borderRadius:'8px', padding:'9px 12px', cursor:'pointer', fontSize:'.76rem', fontWeight:'700', minWidth:'140px', minHeight:'38px', flexShrink:0, textAlign:'center' }
                                    const explica = { flex:'1 1 180px', fontSize:'.74rem', color:'#5f6368', lineHeight:1.4, paddingTop:'2px' }
                                    return (
                                      <div>
                                        <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', marginTop:'2px' }}>
                                          {[
                                            { id:'marcas',  t:'🏷️ Marcas' },
                                            { id:'foto',    t:'📷 Foto' },
                                            { id:'cambios', t:'🔁 Cambios' },
                                            { id:'salida',  t:'🚪 Salida' },
                                          ].map(o => (
                                            <button key={o.id} type="button" onClick={() => setPestanaJugador(o.id)} aria-pressed={pestanaJugador === o.id}
                                              style={{ flex:'1 1 calc(50% - 6px)', minHeight:'44px', borderRadius:'10px', fontSize:'.84rem', fontWeight:'800', cursor:'pointer', touchAction:'manipulation',
                                                background: pestanaJugador === o.id ? (o.id === 'salida' ? '#c5221f' : '#1a73e8') : '#fff',
                                                color: pestanaJugador === o.id ? '#fff' : '#3c4043',
                                                border: `1.5px solid ${pestanaJugador === o.id ? (o.id === 'salida' ? '#c5221f' : '#1a73e8') : '#dadce0'}` }}>
                                              {o.t}
                                            </button>
                                          ))}
                                        </div>
                                        <div style={{ fontSize:'.78rem', color:'#5f6368', lineHeight:1.45, margin:'8px 0 4px' }}>
                                          {pestanaJugador === 'marcas' && 'Las marcas cuentan qué nivel tiene el jugador. Se ven en la plantilla pública del equipo. Toca el botón de cada una para ponerla o quitarla.'}
                                          {pestanaJugador === 'foto' && 'Cambia la foto de perfil del jugador.'}
                                          {pestanaJugador === 'cambios' && 'Cambios normales: pasarlo a otro equipo o suspenderlo.'}
                                          {pestanaJugador === 'salida' && 'Cuidado: aquí el jugador sale del equipo.'}
                                        </div>
                                        {pestanaJugador === 'marcas' && (
                                          <div style={{ display:'flex', flexDirection:'column', gap:'10px' }}>
                                            {[
                                              { id:'profesional',   icono:'🎓', titulo:'Profesional',   activo: !!p.es_profesional,   color:'#7b3ff2', guardando: nivelGuardandoId === j.player_id,
                                                que:'Juega hoy como profesional: tiene contrato con un club de liga profesional.',
                                                ejemplo:'Ejemplo: está en la plantilla de un equipo de Primera A o Primera B.',
                                                accion: () => marcarNivelJugador(j.player_id, p.name || 'Jugador', p.es_profesional ? 'ninguno' : 'profesional') },
                                              { id:'exprofesional', icono:'⚽', titulo:'Exprofesional', activo: !!p.es_exprofesional, color:'#d97706', guardando: nivelGuardandoId === j.player_id,
                                                que:'Jugó como profesional en el pasado, pero ya no.',
                                                ejemplo:'Ejemplo: estuvo en un club de liga profesional hace unos años y hoy juega por diversión. (No se marca junto con Profesional.)',
                                                accion: () => marcarNivelJugador(j.player_id, p.name || 'Jugador', p.es_exprofesional ? 'ninguno' : 'exprofesional') },
                                              { id:'elite',         icono:'⭐', titulo:'Élite',          activo: !!p.es_elite,         color:'#e6a100', guardando: marcaGuardandoId === j.player_id,
                                                que:'Ha jugado torneos competitivos de alto nivel.',
                                                ejemplo:'Ejemplo: jugó con una selección o en el torneo Mil Ciudades.',
                                                accion: () => guardarMarcaJugador(j.player_id, { es_elite: !p.es_elite }, p.es_elite ? `${p.name || 'Jugador'}: quitado Élite ✓` : `${p.name || 'Jugador'}: marcado Élite ✓`) },
                                              { id:'mayor35',       icono:'+35', titulo:'Mayor de 35',   activo: !!p.es_mayor_35,      color:'#1a73e8', guardando: marcaGuardandoId === j.player_id,
                                                que:'Tiene 35 años o más.',
                                                ejemplo:'Ejemplo: un jugador de 38 años. Sirve para torneos o reglas de veteranos.',
                                                accion: () => guardarMarcaJugador(j.player_id, { es_mayor_35: !p.es_mayor_35 }, p.es_mayor_35 ? `${p.name || 'Jugador'}: quitado Mayor de 35 ✓` : `${p.name || 'Jugador'}: marcado Mayor de 35 ✓`) },
                                            ].map(m => (
                                              <div key={m.id} style={{ border: `1.5px solid ${m.activo ? m.color : '#e8eaed'}`, background: m.activo ? '#fafaff' : '#fff', borderRadius:'12px', padding:'12px' }}>
                                                <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'6px' }}>
                                                  <span style={{ fontSize:'1rem', fontWeight:'800', color:m.color }}>{m.icono}</span>
                                                  <span style={{ fontSize:'1rem', fontWeight:'800', color:'#202124', flex:1 }}>{m.titulo}</span>
                                                  {m.activo && <span style={{ fontSize:'.7rem', fontWeight:'800', color:'#fff', background:m.color, borderRadius:'8px', padding:'2px 8px' }}>PUESTA</span>}
                                                </div>
                                                <div style={{ fontSize:'.86rem', color:'#3c4043', lineHeight:1.45 }}>{m.que}</div>
                                                <div style={{ fontSize:'.8rem', color:'#5f6368', lineHeight:1.45, marginTop:'4px', fontStyle:'italic' }}>{m.ejemplo}</div>
                                                <button type="button" onClick={m.accion} disabled={m.guardando} aria-pressed={m.activo}
                                                  style={{ marginTop:'10px', width:'100%', minHeight:'46px', borderRadius:'10px', fontSize:'.9rem', fontWeight:'800', cursor:'pointer', touchAction:'manipulation', opacity: m.guardando ? .6 : 1,
                                                    background: m.activo ? '#fff' : m.color, color: m.activo ? m.color : '#fff', border: `1.5px solid ${m.color}` }}>
                                                  {m.activo ? `Quitar ${m.titulo}` : `Marcar como ${m.titulo}`}
                                                </button>
                                              </div>
                                            ))}
                                            <div style={{ border:'1.5px solid #e8eaed', background:'#fff', borderRadius:'12px', padding:'12px' }}>
                                              <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'6px' }}>
                                                <span style={{ fontSize:'1rem' }}>🏷️</span>
                                                <span style={{ fontSize:'1rem', fontWeight:'800', color:'#202124', flex:1 }}>Etiqueta propia</span>
                                                {p.etiqueta_personalizada && <span style={{ fontSize:'.7rem', fontWeight:'800', color:'#fff', background:'#5f6368', borderRadius:'8px', padding:'2px 8px' }}>PUESTA</span>}
                                              </div>
                                              <div style={{ fontSize:'.86rem', color:'#3c4043', lineHeight:1.45 }}>Una marca que inventas tú para algo que las otras no cubren (máximo 30 letras).</div>
                                              <div style={{ fontSize:'.8rem', color:'#5f6368', lineHeight:1.45, marginTop:'4px', fontStyle:'italic' }}>Ejemplo: Capitán, Invitado, Refuerzo, Portero estrella.</div>
                                              <input type="text" maxLength={30} placeholder="Escribe la etiqueta aquí"
                                                value={etiquetaBorrador[j.player_id] ?? (p.etiqueta_personalizada || '')}
                                                onChange={ev => setEtiquetaBorrador(prev => ({ ...prev, [j.player_id]: ev.target.value }))}
                                                style={{ width:'100%', minHeight:'46px', marginTop:'10px', border:'1.5px solid #dadce0', borderRadius:'10px', padding:'0 12px', fontSize:'16px', color:'#202124', background:'#fff', boxSizing:'border-box' }}/>
                                              <div style={{ display:'flex', gap:'8px', marginTop:'8px', flexWrap:'wrap' }}>
                                                <button type="button" disabled={marcaGuardandoId === j.player_id}
                                                  onClick={async () => {
                                                    const txt = (etiquetaBorrador[j.player_id] ?? (p.etiqueta_personalizada || '')).trim().slice(0, 30)
                                                    await guardarMarcaJugador(j.player_id, { etiqueta_personalizada: txt || null }, txt ? `${p.name || 'Jugador'}: etiqueta "${txt}" guardada ✓` : `${p.name || 'Jugador'}: etiqueta quitada ✓`)
                                                    setEtiquetaBorrador(prev => { const n = { ...prev }; delete n[j.player_id]; return n })
                                                  }}
                                                  style={{ flex:'1 1 140px', minHeight:'46px', borderRadius:'10px', fontSize:'.9rem', fontWeight:'800', cursor:'pointer', background:'#1e8e3e', border:'1px solid #1e8e3e', color:'#fff' }}>
                                                  Guardar etiqueta
                                                </button>
                                                {p.etiqueta_personalizada && (
                                                  <button type="button" disabled={marcaGuardandoId === j.player_id}
                                                    onClick={async () => {
                                                      await guardarMarcaJugador(j.player_id, { etiqueta_personalizada: null }, `${p.name || 'Jugador'}: etiqueta quitada ✓`)
                                                      setEtiquetaBorrador(prev => { const n = { ...prev }; delete n[j.player_id]; return n })
                                                    }}
                                                    style={{ flex:'1 1 120px', minHeight:'46px', borderRadius:'10px', fontSize:'.9rem', fontWeight:'800', cursor:'pointer', background:'#fff', border:'1px solid #dadce0', color:'#5f6368' }}>
                                                    Quitar
                                                  </button>
                                                )}
                                              </div>
                                            </div>
                                          </div>
                                        )}
                                        {pestanaJugador === 'foto' && (
                                          <div style={{ ...filaAccion, borderTop:'none', paddingTop:'2px' }}>
                                            <label style={{ ...botonBase, width:'100%', minHeight:'48px', background:'#e8f0fe', border:'1px solid #aecbfa', color:'#1a73e8', display:'flex', alignItems:'center', justifyContent:'center', cursor: subiendoFotoId === j.player_id ? 'wait' : 'pointer' }}>
                                              {subiendoFotoId === j.player_id ? 'Subiendo…' : '📷 Elegir foto nueva'}
                                              <input type="file" accept="image/*" disabled={subiendoFotoId === j.player_id} style={{ display:'none' }}
                                                onChange={ev => { const f = ev.target.files?.[0]; ev.target.value = ''; cambiarFotoPerfil(j.player_id, f) }}/>
                                            </label>
                                            <div style={explica}>Toma o elige una foto de la cara del jugador. Se reemplaza la anterior.</div>
                                          </div>
                                        )}
                                        {pestanaJugador === 'cambios' && (<>
                                        <div style={{ fontSize:'.62rem', fontWeight:'800', letterSpacing:'.07em', color:'#5f6368', margin:'10px 0 2px' }}>CAMBIOS NORMALES</div>
                                        {equipos.length > 1 && (
                                          <div style={filaAccion}>
                                            <button onClick={() => setMoviendoJugadorId(moviendoJugadorId === j.id ? null : j.id)}
                                              style={{ ...botonBase, background:'#e8f0fe', border:'1px solid #aecbfa', color:'#1a73e8' }}>
                                              🔁 Mover de equipo
                                            </button>
                                            <div style={explica}>Pasa al jugador a otro equipo del torneo. Sus partidos ya jugados se conservan.</div>
                                          </div>
                                        )}
                                        {sancion ? (
                                          esAdminRol && (
                                            <div style={filaAccion}>
                                              <button onClick={() => handleLevantarSancion(sancion.id)}
                                                style={{ ...botonBase, background:'#e6f4ea', border:'1px solid #ceead6', color:'#1e8e3e' }}>
                                                Levantar sanción
                                              </button>
                                              <div style={explica}>El jugador vuelve a poder jugar.</div>
                                            </div>
                                          )
                                        ) : (
                                          // Suspender: solo el administrador principal (el organizador no tiene este permiso aquí)
                                          esAdminRol && (
                                            <div style={filaAccion}>
                                              <button onClick={() => { setModalSuspender(j); setFormSancion({ motivo:'', meses:'1' }) }}
                                                style={{ ...botonBase, background:'#fef7e0', border:'1px solid #ffcc80', color:'#b06000' }}>
                                                Suspender
                                              </button>
                                              <div style={explica}>No puede jugar hasta que termine la sanción. Sigue en el equipo.</div>
                                            </div>
                                          )
                                        )}
                                        </>)}
                                        {pestanaJugador === 'salida' && (<>
                                        <div style={{ fontSize:'.62rem', fontWeight:'800', letterSpacing:'.07em', color:'#c5221f', margin:'8px 0 2px' }}>SALIDA</div>
                                        <div style={filaAccion}>
                                          <button onClick={async () => {
                                            if (!(await confirmar('¿Sacar a ' + p.name + ' del equipo en este torneo? Ya no hará parte del equipo, pero sus estadísticas se conservan.'))) return
                                            await supabase.from('tournament_player_registrations').update({ activo: false }).eq('id', j.id)
                                            fetchJugadores()
                                          }} style={{ ...botonBase, background:'#fce8e6', border:'1px solid #fad2cf', color:'#c5221f' }}>
                                            Sacar del equipo
                                          </button>
                                          <div style={explica}>Deja de estar activo, pero se conserva todo lo que jugó.</div>
                                        </div>
                                        {/* Distinto de "Sacar del equipo" (que solo desactiva, conservando el
                                            historial): esto BORRA por completo la inscripción y la asociación
                                            con este equipo — pensado para un jugador que se inscribió por
                                            error y hay que corregirlo, no para uno que ya jugó y se retira. */}
                                        {esAdminRol && (<div style={filaAccion}>
                                          <button onClick={async () => {
                                            if (!(await confirmar('¿Eliminar por completo a ' + p.name + ' de ' + e.name + '? Esto borra la inscripción entera (no queda como "desactivado") y su asociación con este equipo. Úsalo solo si se inscribió por error — si ya jugó algún partido, mejor usa "Sacar del equipo".'))) return
                                            await supabase.from('tournament_player_registrations').delete().eq('id', j.id)
                                            await supabase.from('team_players').delete().eq('team_id', e.id).eq('player_id', j.player_id)
                                            fetchJugadores()
                                          }} style={{ ...botonBase, background:'#fce8e6', border:'1px solid #d93025', color:'#c5221f' }}>
                                            Eliminar por error
                                          </button>
                                          <div style={explica}>Borra la inscripción como si nunca se hubiera inscrito. Úsalo solo si fue un error; si ya jugó, mejor "Sacar del equipo".</div>
                                        </div>)}
                                        </>)}
                                      </div>
                                    )
                                  })()}
                                  {pestanaJugador === 'cambios' && moviendoJugadorId === j.id && (
                                    <div style={{ borderTop:'1px solid #f1f3f4', marginTop:'2px', paddingTop:'8px' }}>
                                      <div style={{ fontSize:'.68rem', color:'#5f6368', marginBottom:'6px' }}>¿A qué equipo lo movemos?</div>
                                      <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                                        {equipos.filter(eq => eq.id !== e.id).map(eq => (
                                          <button key={eq.id} onClick={() => handleMoverJugador(j, eq.id)}
                                            style={{ background:'#fff', border:'1px solid #dadce0', borderRadius:'6px', padding:'4px 10px', cursor:'pointer', color:'#202124', fontSize:'.7rem', fontWeight:'600' }}>
                                            {eq.name}
                                          </button>
                                        ))}
                                        <button onClick={() => setMoviendoJugadorId(null)}
                                          style={{ background:'none', border:'none', cursor:'pointer', color:'#9aa0a6', fontSize:'.7rem', padding:'4px 6px' }}>
                                          Cancelar
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                  </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                        {sacarVariosEquipoId === e.id && (
                          <div style={{ position:'sticky', bottom:'10px', zIndex:5, display:'flex', gap:'8px', marginBottom:'12px' }}>
                            <button type="button" disabled={sacando || seleccionSacar.size === 0}
                              onClick={() => sacarJugadores(jugsActivos.filter(j => seleccionSacar.has(j.id)))}
                              style={{ flex:1, minHeight:'50px', borderRadius:'12px', border:'none', background: seleccionSacar.size ? '#c5221f' : '#e8a29c', color:'#fff', fontSize:'.95rem', fontWeight:'800', cursor: seleccionSacar.size ? 'pointer' : 'default', boxShadow:'0 6px 18px rgba(197,34,31,.3)' }}>
                              {sacando ? 'Sacando…' : seleccionSacar.size === 0 ? 'Toca a los que vas a sacar' : `🚪 Sacar ${seleccionSacar.size} ${seleccionSacar.size === 1 ? 'jugador' : 'jugadores'}`}
                            </button>
                            <button type="button" onClick={() => { setSacarVariosEquipoId(null); setSeleccionSacar(new Set()) }}
                              style={{ minHeight:'50px', padding:'0 16px', borderRadius:'12px', border:'1px solid #dadce0', background:'#fff', color:'#5f6368', fontSize:'.9rem', fontWeight:'700', cursor:'pointer' }}>
                              Cancelar
                            </button>
                          </div>
                        )}
                        {jugsDesact.length > 0 && (
                          <div>
                            <div style={{ fontSize:'.68rem', fontWeight:'700', color:'#9aa0a6', marginBottom:'6px', textTransform:'uppercase', letterSpacing:'.05em' }}>🚫 Desactivados</div>
                            <div style={{ display:'flex', flexDirection:'column', gap:'5px' }}>
                              {jugsDesact.map(j => {
                                const p = j.players || {}
                                return (
                                  <div key={j.id} style={{ display:'flex', alignItems:'center', gap:'10px', background:'#fff', borderRadius:'8px', padding:'8px 12px', border:'1px solid #fad2cf', opacity:.75 }}>
                                    <div style={{ width:'32px', height:'32px', borderRadius:'50%', overflow:'hidden', flexShrink:0, background:'#f1f3f4', display:'flex', alignItems:'center', justifyContent:'center' }}>
                                      {p.photo_face_url || p.photo_url
                                        ? <img src={urlMini(p.photo_face_url||p.photo_url, 40)} onError={alFallarMini} loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
                                        : <span style={{ fontSize:'.85rem' }}>👤</span>}
                                    </div>
                                    <div style={{ flex:1, minWidth:0 }}>
                                      <div style={{ fontSize:'.82rem', fontWeight:'600', color:'#9aa0a6' }}>{p.name||'—'}</div>
                                      <div style={{ fontSize:'.65rem', color:'#bdbdbd' }}>Desactivado</div>
                                    </div>
                                    <button onClick={async () => {
                                      await supabase.from('tournament_player_registrations').update({ activo: true }).eq('id', j.id)
                                      fetchJugadores()
                                    }} style={{ background:'#e6f4ea', border:'1px solid #ceead6', borderRadius:'6px', padding:'3px 8px', cursor:'pointer', color:'#1e8e3e', fontSize:'.68rem', flexShrink:0, fontWeight:'600' }}>
                                      Reactivar
                                    </button>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })()}
                  </Fragment>
                )
              })}
            </div>
          )}

          {/* Equipos desactivados */}
          {verDesact && !esOrganizador && (
            <div>
              <div style={{ fontSize: '.78rem', fontWeight: '600', color: '#9aa0a6', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                🚫 Equipos desactivados
              </div>
              <EquiposDesactivadosTorneo torneoId={id} onReactivar={fetchEquipos} showMsg={showMsg}/>
            </div>
          )}

          {/* Recién se sacó a alguien: "Deshacer" por unos segundos por si fue un error */}
          {deshacerSacar && (
            <div role="status" style={{ position:'fixed', left:'50%', bottom:'18px', transform:'translateX(-50%)', zIndex:1200, width:'calc(100% - 32px)', maxWidth:'460px', display:'flex', alignItems:'center', gap:'10px', background:'#202124', color:'#fff', borderRadius:'14px', padding:'12px 14px', boxShadow:'0 10px 30px rgba(0,0,0,.35)' }}>
              <span style={{ flex:1, fontSize:'.9rem', fontWeight:'600', lineHeight:1.35 }}>✓ {deshacerSacar.texto}</span>
              <button type="button" onClick={deshacerSacada}
                style={{ minHeight:'40px', padding:'0 14px', borderRadius:'10px', border:'none', background:'#8ab4f8', color:'#202124', fontSize:'.88rem', fontWeight:'800', cursor:'pointer', flexShrink:0 }}>
                Deshacer
              </button>
            </div>
          )}

          {/* Modales poster y uniforme */}
          {posterEquipo   && <ModalPosterEquipo   equipo={posterEquipo}   onClose={() => setPosterEquipo(null)}/>}
          {uniformeEquipo && <ModalUniformeEquipo equipo={uniformeEquipo} onClose={() => setUniformeEquipo(null)}/>}
          {showFlyerTorneo && <FlyerTorneo torneo={torneo} equipos={equipos} onClose={() => setShowFlyerTorneo(false)}/>}

          {/* Modal suspender jugador — la sanción queda solo para este torneo */}
          {modalSuspender && (
            <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.4)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}
              onClick={e => e.target === e.currentTarget && setModalSuspender(null)}>
              <div style={{ background:'#fff', borderRadius:'16px', padding:'24px', width:'100%', maxWidth:'380px', boxShadow:'0 8px 32px rgba(0,0,0,.2)' }}>
                <div style={{ fontWeight:'700', fontSize:'.95rem', color:'#202124', marginBottom:'4px' }}>🚫 Suspender jugador</div>
                <div style={{ fontSize:'.8rem', color:'#5f6368', marginBottom:'18px' }}>{modalSuspender.players?.name} — solo queda sancionado en este torneo. Para levantar la sanción hay que escribirle a Golmebol.</div>
                <div style={{ marginBottom:'12px' }}>
                  <label style={labelStyle}>Motivo</label>
                  <textarea value={formSancion.motivo} onChange={e => setFormSancion(f => ({ ...f, motivo: e.target.value }))} rows={3} style={{ ...inputStyle, resize:'vertical', fontFamily:'inherit' }} placeholder="Ej: agresión a un árbitro en la jornada 5"/>
                </div>
                <div style={{ marginBottom:'18px' }}>
                  <label style={labelStyle}>Duración</label>
                  <select value={formSancion.meses} onChange={e => setFormSancion(f => ({ ...f, meses: e.target.value }))} style={inputStyle}>
                    <option value="1">1 mes</option>
                    <option value="2">2 meses</option>
                    <option value="3">3 meses</option>
                    <option value="6">6 meses</option>
                    <option value="12">12 meses</option>
                    <option value="0">Indefinida</option>
                  </select>
                </div>
                <div style={{ display:'flex', gap:'8px' }}>
                  <button onClick={() => setModalSuspender(null)} style={{ flex:1, padding:'10px', background:'#fff', border:'1px solid #dadce0', borderRadius:'8px', cursor:'pointer', color:'#5f6368', fontSize:'.85rem' }}>Cancelar</button>
                  <button onClick={handleSuspenderJugador} disabled={suspendiendo} style={{ flex:1, padding:'10px', background: suspendiendo ? '#dadce0' : '#d93025', border:'none', borderRadius:'8px', cursor: suspendiendo?'not-allowed':'pointer', color:'#fff', fontSize:'.85rem', fontWeight:'700' }}>
                    {suspendiendo ? 'Suspendiendo...' : 'Suspender'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ))}

      {/* ── TAB INFORMES ARBITRALES ── */}
      {tab === 'informes' && <InformesArbitrales torneoId={id} partidos={partidos} abrirPartido={searchParams.get('partido')}/>}

      {/* ── TAB ESTADÍSTICAS ── */}
      {tab === 'estadisticas' && renderEstadisticasGenerales()}

      {/* ── TAB ELIMINATORIAS ── */}
      {/* ── TAB ELIMINATORIAS ── */}
      {tab === 'eliminatorias' && (
        <div>
          {/* Iniciar / reconfigurar — este cartel con el botón grande solo sale
              cuando todavía no hay ni siquiera equipos/grupos para armar una
              vista previa. En cuanto hay algo que previsualizar, se muestra
              directamente el árbol en vivo de más abajo (con su propio botón
              para pasar esos partidos a jugar de verdad) y este cartel se oculta,
              para no tener dos formas de arrancar la misma cosa a la vista. */}
          {bracket.length === 0 && !(grupos.length > 0 || equipos.length >= 2) ? (
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '40px 24px', textAlign: 'center', marginBottom: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
              <GitBranch size={40} color="#e8710a" style={{ marginBottom: '10px' }}/>
              <div style={{ fontWeight: '700', color: '#202124', fontSize: '1.05rem', marginBottom: '4px' }}>Eliminaciones directas</div>
              <div style={{ fontSize: '.8rem', color: '#9aa0a6', marginBottom: '18px', maxWidth: '420px', margin: '0 auto 18px' }}>
                Cuando termine la fase de grupos, configura cuántos clasifican, el formato y cómo se arman las llaves. El árbol se va armando solo hasta la final.
              </div>
              <button onClick={abrirWizardElim}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '12px 28px', background: '#e8710a', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.95rem', fontWeight: '700' }}>
                ⚡ Iniciar eliminaciones directas
              </button>
            </div>
          ) : bracket.length > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
              {!bracket.some(m => m.status === 'finished') && (
                <button onClick={handleQuitarBracket}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff', border: '1px solid #fad2cf', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', color: '#d93025', fontSize: '.8rem' }}>
                  🗑️ Quitar árbol (fue un error)
                </button>
              )}
              <button onClick={abrirWizardElim}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', padding: '6px 14px', cursor: 'pointer', color: '#5f6368', fontSize: '.8rem' }}>
                <Shuffle size={13}/> Reconfigurar eliminatorias
              </button>
            </div>
          ) : null}

          {/* Vista previa en vivo — se recalcula sola con cada resultado de grupos */}
          {bracket.length === 0 && (grupos.length > 0 || equipos.length >= 2) && !showWizardElim && (() => {
            const { parejasPreview, totalPreview, columnasPreview } = calcularArbolPreview()
            if (parejasPreview.length === 0 && !byeInicialPreviewLive) return null

            // Cada partido (llave) tiene su propio horario — se guarda por
            // posición dentro de la ronda, no uno solo para toda la ronda
            // (actualizarCalendarioLlave está definida a nivel de componente,
            // se reusa también en el árbol ya creado más abajo).

            return (
              <div style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#d93025' }}/>
                  <span style={{ fontWeight: '700', fontSize: '.85rem', color: '#202124' }}>Vista previa en vivo</span>
                  {previewOrden && (
                    <button onClick={() => setPreviewOrden(null)} style={{ fontSize: '.72rem', color: '#d93025', background: 'none', border: 'none', cursor: 'pointer', fontWeight: '600' }}>
                      ↺ Deshacer orden movido a mano
                    </button>
                  )}
                  {totalPreview >= 4 && (
                    <button onClick={() => setCrearTercerPuesto(v => !v)}
                      style={{ fontSize: '.72rem', fontWeight: '700', cursor: 'pointer', borderRadius: '20px', padding: '3px 10px', color: crearTercerPuesto ? '#1e8e3e' : '#9aa0a6', background: crearTercerPuesto ? '#e6f4ea' : '#f1f3f4', border: crearTercerPuesto ? '1px solid #a8dab5' : '1px solid #dadce0' }}>
                      🥉 {crearTercerPuesto ? 'Se juega el 3° y 4° puesto' : 'Abrir espacio para el 3° y 4° puesto'}
                    </button>
                  )}
                  <button onClick={abrirWizardElim} style={{ marginLeft: 'auto', fontSize: '.72rem', color: '#1a73e8', background: 'none', border: 'none', cursor: 'pointer', fontWeight: '600' }}>
                    ⚙️ Ajustar cupos/formato
                  </button>
                </div>
                <div style={{ fontSize: '.72rem', color: '#9aa0a6', marginBottom: '10px' }}>
                  Así quedaría el árbol si la fase de grupos terminara ahora ({grupos.length > 0 ? `clasifican ${clasificanPorGrupo} por grupo` : `clasifican ${numClasifElim}`}) — se va actualizando solo con cada resultado que cargues. Arrastrá un equipo encima de otro para intercambiar sus puestos en el orden, y ponle fecha/hora a cada llave acá abajo. Cuando ya esté como quieres que se juegue, toca el botón de acá abajo para mandar esos partidos a jugar de verdad, con esas mismas fechas.
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' }}>
                  <button onClick={handleGenerarEliminatorias} disabled={generandoElim}
                    style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 22px', background: generandoElim ? '#dadce0' : '#e8710a', border: 'none', borderRadius: '10px', cursor: generandoElim ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                    <GitBranch size={15}/> {generandoElim ? 'Creando...' : 'Iniciar eliminatorias con esta programación'}
                  </button>
                </div>
                {byeInicialPreviewLive && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', padding: '8px 12px', background: '#e6f4ea', border: '1px solid #a8dab5', borderRadius: '10px' }}>
                    <div style={{ width: '20px', height: '20px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={byeInicialPreviewLive.logo_url} name={byeInicialPreviewLive.name} size={20}/></div>
                    <span style={{ fontSize: '.76rem', fontWeight: '700', color: '#1e8e3e' }}>⏭️ {byeInicialPreviewLive.name} pasa directo a la siguiente ronda sin jugar (número impar de clasificados)</span>
                    <button onClick={abrirWizardElim} style={{ marginLeft: 'auto', fontSize: '.68rem', color: '#1a73e8', background: 'none', border: 'none', cursor: 'pointer', fontWeight: '600' }}>cambiar</button>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '14px', overflowX: 'auto', paddingBottom: '10px', alignItems: 'stretch' }}>
                  {columnasPreview.map((col, ci) => (
                    <div key={ci} style={{ minWidth: '220px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <div style={{ textAlign: 'center', fontSize: '.68rem', fontWeight: '800', color: '#e8710a', letterSpacing: '1.2px', marginBottom: '4px', background: '#fff4e5', borderRadius: '8px', padding: '6px' }}>
                        {getRondaNombre(col.total).toUpperCase()}
                      </div>
                      <div style={{ textAlign: 'center', fontSize: '.6rem', fontWeight: '700', color: col.conVuelta ? '#1a73e8' : '#9aa0a6', marginBottom: '10px' }}>
                        {col.conVuelta ? `🔁 Ida y vuelta${col.margen ? ` · sin vuelta si la ida queda ${col.margen}+` : ''}` : '⚽ Partido único'}
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', gap: '10px' }}>
                        {col.llaves.map((ll, i) => ll ? (
                          <div key={i} style={{ background: '#fffaf3', border: '1.5px dashed #e8710a', borderLeft: '4px dashed #e8710a', borderRadius: '10px', overflow: 'hidden' }}>
                            {[ll.a, ll.b].map((eq, ti) => (
                              <div key={ti} data-prevteam-id={eq?.id}
                                onMouseDown={e => eq && startDragPreview(e, eq)} onTouchStart={e => eq && startDragPreview(e, eq)}
                                style={{
                                  display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', borderBottom: ti === 0 ? '1px solid #f1e0c8' : 'none',
                                  background: sobrePreviewId === String(eq?.id) ? '#ffe0b2' : 'transparent',
                                  cursor: eq ? 'grab' : 'default', touchAction: 'none',
                                  opacity: dragPreview?.team.id === eq?.id ? .25 : 1,
                                }}>
                                <div style={{ width: '20px', height: '20px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={eq?.logo_url} name={eq?.name} size={20}/></div>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontSize: '.78rem', fontWeight: '600', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{eq?.name || '— por definir —'}</div>
                                  {eq?.grupo && <div style={{ fontSize: '.6rem', color: '#9aa0a6' }}>{eq.grupo}</div>}
                                </div>
                                {eq?.posicion && <span style={{ fontSize: '.62rem', color: eq.mejorPerdedor ? '#e8710a' : '#9aa0a6', fontWeight: '700', flexShrink: 0 }}>{eq.mejorPerdedor ? '🎟️' : `#${eq.posicion}`}</span>}
                              </div>
                            ))}
                            <div style={{ display: 'flex', gap: '4px', padding: '6px 8px', background: '#f8f9fa' }}>
                              <input type="date" value={previewCalendario?.[col.fase]?.[i]?.fecha || ''}
                                onChange={e => actualizarCalendarioLlave(col.fase, i, 'fecha', e.target.value)}
                                style={{ flex: 1, minWidth: 0, fontSize: '.62rem', padding: '3px 2px', border: '1px solid #dadce0', borderRadius: '5px', color: '#5f6368' }}/>
                              <input type="time" value={previewCalendario?.[col.fase]?.[i]?.hora || ''}
                                onChange={e => actualizarCalendarioLlave(col.fase, i, 'hora', e.target.value)}
                                style={{ width: '62px', fontSize: '.62rem', padding: '3px 2px', border: '1px solid #dadce0', borderRadius: '5px', color: '#5f6368' }}/>
                            </div>
                          </div>
                        ) : (
                          <div key={i} style={{ border: '2px dashed #b0b6bd', borderRadius: '10px', padding: '10px', textAlign: 'center', color: '#9aa0a6', fontSize: '.72rem', fontWeight: '600', background: '#f1f3f4' }}>
                            {/* Un "Por definir" por cada CUPO de equipo de esta llave (2),
                                no uno solo por partido — para que el conteo de cuadros de
                                esta ronda futura coincida con cuántos equipos van a llegar
                                a jugarla (ej. 8 en cuartos si vienen 16 de octavos). */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '2px' }}>
                              <div>Por definir</div>
                              <div>Por definir</div>
                            </div>
                            <div style={{ display: 'flex', gap: '4px', marginTop: '8px' }}>
                              <input type="date" value={previewCalendario?.[col.fase]?.[i]?.fecha || ''}
                                onChange={e => actualizarCalendarioLlave(col.fase, i, 'fecha', e.target.value)}
                                style={{ flex: 1, minWidth: 0, fontSize: '.62rem', padding: '3px 2px', border: '1px solid #dadce0', borderRadius: '5px', color: '#5f6368', background: '#fff' }}/>
                              <input type="time" value={previewCalendario?.[col.fase]?.[i]?.hora || ''}
                                onChange={e => actualizarCalendarioLlave(col.fase, i, 'hora', e.target.value)}
                                style={{ width: '62px', fontSize: '.62rem', padding: '3px 2px', border: '1px solid #dadce0', borderRadius: '5px', color: '#5f6368', background: '#fff' }}/>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {crearTercerPuesto && totalPreview >= 4 && (
                    <div style={{ minWidth: '150px', display: 'flex', flexDirection: 'column' }}>
                      <div style={{ textAlign: 'center', fontSize: '.68rem', fontWeight: '800', color: '#cd7f32', letterSpacing: '1.2px', marginBottom: '10px', background: '#fff4e5', borderRadius: '8px', padding: '6px' }}>
                        🥉 3° Y 4° PUESTO
                      </div>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}>
                        <div style={{ width: '100%', border: '2px dashed #d4a574', borderRadius: '10px', padding: '18px', textAlign: 'center', color: '#a5732f', fontSize: '.72rem', fontWeight: '700', background: '#fffaf3' }}>
                          Por definir
                        </div>
                      </div>
                    </div>
                  )}
                  <div style={{ minWidth: '150px', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ textAlign: 'center', fontSize: '.68rem', fontWeight: '800', color: '#f9a825', letterSpacing: '1.2px', marginBottom: '10px', background: '#fff8e1', borderRadius: '8px', padding: '6px' }}>
                      🏆 CAMPEÓN
                    </div>
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}>
                      <div style={{ width: '100%', border: '2px dashed #ffd66b', borderRadius: '10px', padding: '18px', textAlign: 'center', color: '#e8b93a', fontSize: '.72rem', fontWeight: '700', background: '#fffaf0' }}>
                        Por definir
                      </div>
                    </div>
                  </div>
                </div>
                {dragPreview && (
                  <div style={{
                    position: 'fixed', left: dragPreview.x - 90, top: dragPreview.y - 20, width: '180px',
                    display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px',
                    background: '#fff', border: '2px solid #e8710a', borderRadius: '10px',
                    boxShadow: '0 6px 18px rgba(0,0,0,.25)', pointerEvents: 'none', zIndex: 3000,
                  }}>
                    <div style={{ width: '20px', height: '20px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}>
                      <TeamLogo logo_url={dragPreview.team.logo_url} name={dragPreview.team.name} size={20}/>
                    </div>
                    <span style={{ fontSize: '.78rem', fontWeight: '700', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dragPreview.team.name}</span>
                  </div>
                )}
              </div>
            )
          })()}

          {/* Asistente de configuración */}
          {showWizardElim && (() => {
            const participantesBase = getParticipantesElim(numClasifElim)
            const esImparInicial = estiloLlaves !== 'manual' && participantesBase.length >= 3 && participantesBase.length % 2 !== 0
            const byeTeam = estiloLlaves !== 'manual' ? getParticipantesConImpar().byeTeam : null
            const participantes = estiloLlaves === 'manual' ? ordenManual : getParticipantesConImpar().participantes
            const mejores = participantes.filter(p => p.mejorPerdedor)
            const parejas = getParejasElim()
            return (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
                onClick={e => e.target === e.currentTarget && setShowWizardElim(false)}>
                <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '640px', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
                  <div style={{ padding: '16px 22px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
                    <div style={{ fontWeight: '700', color: '#202124', fontSize: '.95rem', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <MessageSquare size={16} color="#e8710a"/> ⚡ ¿Cómo se juegan las eliminaciones directas?
                    </div>
                    <button onClick={() => setShowWizardElim(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={20}/></button>
                  </div>
                  <div style={{ flex: 1, overflowY: 'auto', padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: '12px' }}>

                    {/* Chat: contale en texto libre cómo querés que se jueguen y la
                        IA arma la configuración de abajo (mismas variables de
                        siempre) — reemplaza el formulario manual como primer paso. */}
                    {elimChatMsgs.map((m, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                        <div style={{ maxWidth: '85%', padding: '10px 14px', borderRadius: m.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px', background: m.role === 'user' ? '#1a73e8' : '#f1f3f4', color: m.role === 'user' ? '#fff' : '#202124', fontSize: '.82rem', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                          {m.content}
                        </div>
                      </div>
                    ))}
                    {elimChatLoading && (
                      <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                        <div style={{ background: '#f1f3f4', borderRadius: '12px 12px 12px 2px', padding: '10px 16px', fontSize: '.82rem', color: '#9aa0a6', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }}/> Pensando...
                        </div>
                      </div>
                    )}
                    <div ref={elimChatEndRef}/>

                    {/* El cuadro para escribirle sigue disponible AUNQUE ya haya una
                        propuesta lista (elimChatListo) — así, si algo del árbol de
                        abajo salió distinto a lo que pediste, se lo dices acá mismo
                        ("cambia la semifinal a partido único", etc.) y la IA ajusta
                        la MISMA propuesta sin tener que empezar de cero. */}
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input value={elimChatInput} onChange={e => setElimChatInput(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && !e.shiftKey && enviarMensajeElim()}
                        placeholder={elimChatListo ? 'Ej: cambia la semifinal a partido único, o pon la final el 20 de abril...' : 'Ej: que clasifiquen 8, cruzados, y si quedan impares que pase un mejor perdedor más...'}
                        style={{ flex: 1, background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', padding: '9px 14px', fontSize: '.82rem', outline: 'none', color: '#202124' }}
                        disabled={elimChatLoading}/>
                      <button onClick={enviarMensajeElim} disabled={elimChatLoading || !elimChatInput.trim()}
                        style={{ padding: '9px 14px', background: elimChatInput.trim() ? '#1a73e8' : '#f1f3f4', border: 'none', borderRadius: '10px', cursor: elimChatInput.trim() ? 'pointer' : 'not-allowed', color: elimChatInput.trim() ? '#fff' : '#9aa0a6', display: 'flex', alignItems: 'center' }}>
                        <Send size={16}/>
                      </button>
                    </div>
                    {!elimChatListo && (
                      <button onClick={() => setElimChatListo(true)} style={{ alignSelf: 'flex-start', fontSize: '.72rem', color: '#9aa0a6', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
                        Prefiero armarlo manualmente
                      </button>
                    )}

                    {elimChatListo && <div style={{ borderTop: '1px solid #e8eaed', margin: '2px 0 4px' }}/>}

                    {/* Apenas hay una propuesta lista (de la IA o manual), se ve DE UNA
                        el árbol completo — equipos, formato por fase y la excepción de
                        margen si la pediste — en vez de tener que cerrar este chat para
                        recién ahí verlo armado. Los controles de ajuste fino siguen
                        abajo, por si hay que cambiar algo a mano. */}
                    {elimChatListo && (() => {
                      const { parejasPreview, columnasPreview } = calcularArbolPreview()
                      if (parejasPreview.length === 0 && !byeInicialPreviewLive) return null
                      return (
                        <div style={{ marginBottom: '6px' }}>
                          <div style={{ fontSize: '.78rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>🏆 Así va a quedar el árbol:</div>
                          {byeInicialPreviewLive && (
                            <div style={{ marginBottom: '10px', padding: '7px 10px', background: '#e6f4ea', border: '1px solid #a8dab5', borderRadius: '8px' }}>
                              <span style={{ fontSize: '.72rem', fontWeight: '700', color: '#1e8e3e' }}>⏭️ {byeInicialPreviewLive.name} pasa directo (número impar de clasificados)</span>
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: '10px', overflowX: 'auto', paddingBottom: '8px' }}>
                            {columnasPreview.map((col, ci) => (
                              <div key={ci} style={{ minWidth: '140px', flex: 1 }}>
                                <div style={{ textAlign: 'center', fontSize: '.6rem', fontWeight: '800', color: '#e8710a', letterSpacing: '1px', marginBottom: '2px', background: '#fff4e5', borderRadius: '6px', padding: '4px' }}>
                                  {getRondaNombre(col.total).toUpperCase()}
                                </div>
                                <div style={{ textAlign: 'center', fontSize: '.56rem', fontWeight: '700', color: col.conVuelta ? '#1a73e8' : '#9aa0a6', marginBottom: '6px' }}>
                                  {col.conVuelta ? `🔁 Ida y vuelta${col.margen ? ` · sin vuelta si ${col.margen}+` : ''}` : '⚽ Partido único'}
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                                  {col.llaves.map((ll, i) => (
                                    // Un cuadro POR EQUIPO (no uno por partido con los dos
                                    // adentro) — así octavos muestra 16 cuadros, cuartos 8,
                                    // semifinal 4, etc., agrupados de a 2 para ver quién
                                    // juega contra quién, igual que un árbol de verdad.
                                    <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                      {[ll?.a, ll?.b].map((eq, ti) => (
                                        <div key={ti} style={{ background: eq ? '#fffaf3' : '#f1f3f4', border: eq ? '1px solid #e8710a' : '1px dashed #c4c9d0', borderRadius: '7px', padding: '6px 9px', fontSize: '.68rem', fontWeight: '600', color: eq ? '#202124' : '#9aa0a6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {eq?.name || 'Por definir'}
                                        </div>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })()}

                    {/* A partir de acá: ajuste fino de lo que armó la IA (o, si se
                        prefirió lo manual, el mismo formulario de siempre) — se
                        muestra recién cuando ya hay una propuesta lista. */}
                    {elimChatListo && <>
                    {/* 1. Cupos */}
                    <div style={{ marginBottom: '18px' }}>
                      <div style={{ fontSize: '.8rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>1. ¿Cuántos equipos clasifican?</div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch', flexWrap: 'wrap' }}>
                        {[2, 4, 8, 16].map(n => (
                          <button key={n} onClick={() => cambiarCuposElim(n)} disabled={n > equipos.length}
                            style={{ flex: 1, padding: '10px', borderRadius: '10px', cursor: n > equipos.length ? 'not-allowed' : 'pointer', fontWeight: '700', fontSize: '.9rem', border: numClasifElim === n ? '2px solid #e8710a' : '1px solid #dadce0', background: numClasifElim === n ? '#fff4e5' : '#fff', color: n > equipos.length ? '#dadce0' : numClasifElim === n ? '#e8710a' : '#5f6368' }}>
                            {n}
                          </button>
                        ))}
                        <input type="number" min="2" max="16" step="1" value={numClasifElim}
                          onChange={e => { const v = parseInt(e.target.value); if (v >= 2 && v <= 16) cambiarCuposElim(v) }}
                          style={{ ...inputStyle, width: '76px', textAlign: 'center', fontWeight: '700', border: ![2,4,8,16].includes(numClasifElim) ? '2px solid #e8710a' : '1px solid #dadce0' }}/>
                      </div>
                      <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '6px' }}>
                        Puede ser cualquier número, par o impar (ej: 5, 6, 7, 10). Si en una ronda quedan impares, elegís abajo cómo se resuelve.
                      </div>
                      {mejores.length > 0 && (
                        <div style={{ marginTop: '8px', fontSize: '.72rem', color: '#e8710a', background: '#fff4e5', border: '1px solid #ffd8a8', borderRadius: '8px', padding: '8px 12px' }}>
                          🎟️ Los cupos se completan con los mejores de la reclasificación (mejor perdedor): {mejores.map(m => m.name).join(', ')}
                        </div>
                      )}
                      {esImparInicial && (
                        <div style={{ marginTop: '10px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', padding: '10px 12px' }}>
                          <div style={{ fontSize: '.74rem', fontWeight: '700', color: '#202124', marginBottom: '6px' }}>
                            Número impar de clasificados ({participantesBase.length}) — ¿qué hacemos con el que sobra?
                          </div>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '.76rem', color: '#5f6368', marginBottom: '6px', cursor: 'pointer' }}>
                            <input type="radio" checked={modoImpar === 'mejor_perdedor'} onChange={() => setModoImpar('mejor_perdedor')} style={{ cursor: 'pointer' }}/>
                            🎟️ Entra un mejor perdedor más y quedan {participantesBase.length + 1}
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '.76rem', color: '#5f6368', cursor: 'pointer' }}>
                            <input type="radio" checked={modoImpar === 'bye'} onChange={() => setModoImpar('bye')} style={{ cursor: 'pointer' }}/>
                            ⏭️ Un equipo pasa directo a la siguiente ronda y juegan {participantesBase.length - 1}
                          </label>
                          {modoImpar === 'bye' && (
                            <div style={{ marginTop: '8px' }}>
                              <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginBottom: '4px' }}>¿Quién pasa directo?</div>
                              <select value={equipoByeId || byeTeam?.id || ''} onChange={e => setEquipoByeId(e.target.value)} style={{ ...inputStyle, fontSize: '.8rem' }}>
                                {participantesBase.map(eq => (
                                  <option key={eq.id} value={eq.id}>{eq.name}</option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 2. Formato */}
                    <div style={{ marginBottom: '18px' }}>
                      <div style={{ fontSize: '.8rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>2. Formato de cada llave</div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button onClick={() => setIdaVuelta(false)}
                          style={{ flex: 1, padding: '10px', borderRadius: '10px', cursor: 'pointer', fontSize: '.8rem', fontWeight: '600', border: !idaVuelta ? '2px solid #1a73e8' : '1px solid #dadce0', background: !idaVuelta ? '#e8f0fe' : '#fff', color: !idaVuelta ? '#1a73e8' : '#5f6368' }}>
                          Partido único
                        </button>
                        <button onClick={() => setIdaVuelta(true)}
                          style={{ flex: 1, padding: '10px', borderRadius: '10px', cursor: 'pointer', fontSize: '.8rem', fontWeight: '600', border: idaVuelta ? '2px solid #1a73e8' : '1px solid #dadce0', background: idaVuelta ? '#e8f0fe' : '#fff', color: idaVuelta ? '#1a73e8' : '#5f6368' }}>
                          Ida y vuelta
                        </button>
                      </div>
                    </div>

                    {/* 3. Cómo se arman las llaves */}
                    <div style={{ marginBottom: '18px' }}>
                      <div style={{ fontSize: '.8rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>3. ¿Cómo se arman las llaves?</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {[
                          { v: 'consecutivo', t: 'Por reclasificación: 1° vs 2°, 3° vs 4°...', s: 'Según la tabla de reclasificación' },
                          { v: 'cruzado',     t: 'Por reclasificación cruzada: 1° vs último, 2° vs penúltimo...', s: 'El mejor contra el peor' },
                          { v: 'manual',      t: 'Sorteo físico: yo acomodo el orden', s: 'Ordena los equipos según como quedó tu sorteo' },
                        ].map(op => (
                          <button key={op.v} onClick={() => { setEstiloLlaves(op.v); if (op.v === 'manual' && ordenManual.length === 0) setOrdenManual(getParticipantesElim(numClasifElim)) }}
                            style={{ textAlign: 'left', padding: '10px 14px', borderRadius: '10px', cursor: 'pointer', border: estiloLlaves === op.v ? '2px solid #e8710a' : '1px solid #dadce0', background: estiloLlaves === op.v ? '#fff4e5' : '#fff' }}>
                            <div style={{ fontSize: '.8rem', fontWeight: '600', color: estiloLlaves === op.v ? '#e8710a' : '#202124' }}>{op.t}</div>
                            <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '2px' }}>{op.s}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 4. Participantes — en sorteo físico se arma arrastrando */}
                    <div style={{ marginBottom: '18px' }}>
                      <div style={{ fontSize: '.8rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>
                        4. {estiloLlaves === 'manual' ? 'Armá las llaves arrastrando' : 'Participantes'}
                      </div>
                      {estiloLlaves === 'manual' ? (() => {
                        const sinAsignarManual = ordenManual.filter(t => !llavesManuales.some(([a, b]) => a.id === t.id || b.id === t.id))
                        return (
                          <>
                            <SorteoManualDrag
                              pendientes={sinAsignarManual}
                              llaves={llavesManuales}
                              onFormarLlave={handleFormarLlaveManual}
                              onDeshacerLlave={handleDeshacerLlaveManual}
                            />
                            {sinAsignarManual.length === 1 && (
                              <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', background: '#e6f4ea', border: '1px solid #a8dab5', borderRadius: '10px' }}>
                                <span style={{ fontSize: '.72rem', fontWeight: '700', color: '#1e8e3e' }}>⏭️ {sinAsignarManual[0].name} queda solo — pasa directo a la siguiente ronda sin jugar</span>
                              </div>
                            )}
                          </>
                        )
                      })() : (
                        <div style={{ border: '1px solid #e8eaed', borderRadius: '10px', overflow: 'hidden' }}>
                          {participantes.map((eq, i) => (
                            <div key={eq.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 12px', borderBottom: i < participantes.length - 1 ? '1px solid #f1f3f4' : 'none', background: '#fff' }}>
                              <span style={{ fontSize: '.7rem', fontWeight: '700', color: '#fff', background: '#1a73e8', borderRadius: '50%', width: '18px', height: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                              <div style={{ width: '20px', height: '20px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={eq.logo_url} name={eq.name} size={20}/></div>
                              <span style={{ flex: 1, fontSize: '.8rem', fontWeight: '500', color: '#202124' }}>{eq.name}</span>
                              {eq.mejorPerdedor
                                ? <span style={{ fontSize: '.62rem', color: '#e8710a', background: '#fff4e5', borderRadius: '10px', padding: '1px 7px', fontWeight: '600' }}>Mejor perdedor</span>
                                : eq.grupo && <span style={{ fontSize: '.65rem', color: '#9aa0a6' }}>{eq.grupo}</span>}
                            </div>
                          ))}
                          {participantes.length === 0 && <div style={{ padding: '20px', textAlign: 'center', color: '#9aa0a6', fontSize: '.8rem' }}>Sin equipos con partidos aún</div>}
                          {byeTeam && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 12px', background: '#e6f4ea', borderTop: '1px solid #f1f3f4' }}>
                              <span style={{ fontSize: '.62rem', color: '#1e8e3e', background: '#fff', borderRadius: '10px', padding: '1px 7px', fontWeight: '700', flexShrink: 0 }}>⏭️ Pasa directo</span>
                              <div style={{ width: '20px', height: '20px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={byeTeam.logo_url} name={byeTeam.name} size={20}/></div>
                              <span style={{ flex: 1, fontSize: '.8rem', fontWeight: '600', color: '#202124' }}>{byeTeam.name}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 5. Vista previa de llaves */}
                    {(parejas.length > 0 || byeTeam) && (
                      <div style={{ marginBottom: '18px' }}>
                        <div style={{ fontSize: '.8rem', fontWeight: '700', color: '#202124', marginBottom: '8px' }}>5. Así quedan las llaves — {getRondaNombre(parejas.length * 2 + (byeTeam ? 1 : 0))}</div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '8px' }}>
                          {parejas.map(([a, b], i) => (
                            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', padding: '8px 12px' }}>
                              <span style={{ fontSize: '.65rem', fontWeight: '700', color: '#9aa0a6', flexShrink: 0 }}>Llave {i + 1}</span>
                              <span style={{ flex: 1, fontSize: '.75rem', fontWeight: '600', color: '#202124', textAlign: 'right' }}>{a?.name}</span>
                              <span style={{ fontSize: '.68rem', fontWeight: '700', color: '#e8710a' }}>vs</span>
                              <span style={{ flex: 1, fontSize: '.75rem', fontWeight: '600', color: '#202124' }}>{b?.name}</span>
                            </div>
                          ))}
                          {byeTeam && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#e6f4ea', border: '1px solid #a8dab5', borderRadius: '10px', padding: '8px 12px' }}>
                              <span style={{ fontSize: '.65rem', fontWeight: '700', color: '#1e8e3e', flexShrink: 0 }}>⏭️</span>
                              <span style={{ flex: 1, fontSize: '.75rem', fontWeight: '600', color: '#202124' }}>{byeTeam.name}</span>
                              <span style={{ fontSize: '.68rem', fontWeight: '700', color: '#1e8e3e' }}>pasa directo</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 6. Fecha */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginBottom: '10px' }}>
                      <div><label style={labelStyle}>Fecha primeros partidos *</label><input type="date" value={fechaElim} onChange={e => setFechaElim(e.target.value)} style={inputStyle}/></div>
                      <div><label style={labelStyle}>Hora inicio</label><input type="time" value={horaElim} onChange={e => setHoraElim(e.target.value)} style={inputStyle}/></div>
                    </div>

                    {bracket.length > 0 && (
                      <div style={{ fontSize: '.72rem', color: '#d93025', background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '8px', padding: '8px 12px' }}>
                        ⚠️ Ya existe un bracket: al crear uno nuevo se borran los partidos de eliminatorias anteriores.
                      </div>
                    )}
                    </>}
                  </div>
                  <div style={{ padding: '14px 22px', borderTop: '1px solid #e8eaed', display: 'flex', gap: '10px', justifyContent: 'flex-end', flexShrink: 0 }}>
                    <button onClick={() => setShowWizardElim(false)} style={{ padding: '9px 18px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cancelar</button>
                    {elimChatListo && (
                      <button onClick={handleGenerarEliminatorias} disabled={generandoElim}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 22px', background: generandoElim ? '#dadce0' : '#e8710a', border: 'none', borderRadius: '8px', cursor: generandoElim ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                        <GitBranch size={15}/> {generandoElim ? 'Creando...' : 'Crear árbol de eliminatorias'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })()}

          {/* Árbol de eliminatorias */}
          {bracket.length > 0 && (() => {
            const est = getEstadoEliminatorias()
            if (!est) return null
            const { porFase, fasesExist, actual: faseActualElim, llaves: llavesActual, completa: rondaCompleta, hayEmpates, repechajePendiente, vivos } = est
            const llaveFinal = porFase['final']?.find(l => !(l.matches[0].ronda || '').toLowerCase().includes('tercer'))
            const campeon = llaveFinal?.ganador || null
            const subcampeon = campeon ? (llaveFinal.ganador.id === llaveFinal.teamA.id ? llaveFinal.teamB : llaveFinal.teamA) : null
            const llaveTercer = porFase['final']?.find(l => (l.matches[0].ronda || '').toLowerCase().includes('tercer'))
            const tercerPuestoEq = llaveTercer?.ganador || null
            const esImpar = !repechajePendiente && vivos.length % 2 !== 0 && vivos.length > 3
            const proximaEsFinal = !repechajePendiente && vivos.length === 2

            // La Final ya existe (se creó sola por casilla) pero todavía no
            // hay partido de 3°/4° puesto — pasa cuando no se activó a
            // tiempo en la vista previa. Se puede crear igual acá, usando
            // los dos perdedores de la semifinal (la fase justo antes de la final).
            const idxFinalFase = fasesExist.indexOf('final')
            const faseSemi = idxFinalFase > 0 ? fasesExist[idxFinalFase - 1] : null
            const llavesSemi = faseSemi ? porFase[faseSemi] : null
            const semisListas = llavesSemi && llavesSemi.length === 2 && llavesSemi.every(l => l.terminada && l.ganador)
            const perdedoresSemis = semisListas ? llavesSemi.map(l => l.ganador.id === l.teamA.id ? l.teamB : l.teamA) : null
            const faltaTercerPuesto = !!(llaveFinal && !llaveTercer && perdedoresSemis)
            const nombreSiguiente = repechajePendiente
              ? 'repechaje'
              : vivos.length === 3
                ? 'Semifinal (1° vs 2°)'
                : getRondaNombre(esImpar && modoImpar === 'mejor_perdedor' ? vivos.length + 1 : vivos.length)

            // Columnas del árbol: fases jugadas + placeholders, siempre hasta la final.
            // La PRIMERA columna todavía sin jugar guarda también "feeder": las
            // llaves de la columna anterior, para poder mostrar el nombre del
            // equipo que YA se sabe (ganó su llave) aunque el partido real
            // todavía no exista porque falta el rival (que es la otra llave
            // de esa misma pareja).
            // Igual que en la vista previa: cada columna lleva su formato
            // (partido único / ida y vuelta + margen para saltar la vuelta).
            // Las fases YA jugadas muestran el formato real que tuvieron; las
            // fases futuras (todavía "Por definir") muestran lo que les toca
            // según la excepción puntual configurada para esa fase, o si no
            // hay ninguna, el formato de la última fase jugada/calculada.
            const columnas = []
            let n = porFase[fasesExist[0]].length
            let ultimaLlavesReales = null
            let conVueltaAnterior = idaVuelta
            for (let idx = FASE_ORDEN.indexOf(fasesExist[0]); idx < FASE_ORDEN.length; idx++) {
              const f = FASE_ORDEN[idx]
              if (porFase[f]) {
                const conVueltaReal = porFase[f].some(l => l.matches.length > 1)
                columnas.push({ fase: f, llaves: porFase[f], conVuelta: conVueltaReal })
                n = porFase[f].length
                ultimaLlavesReales = porFase[f]
                conVueltaAnterior = conVueltaReal
              } else {
                n = Math.max(Math.floor(n / 2), 1)
                const ovCol = idaVueltaPorFase?.[f]
                const conVueltaCol = ovCol ? !!ovCol.activo : conVueltaAnterior
                const margenCol = (conVueltaCol && ovCol && Number.isFinite(ovCol.margen)) ? ovCol.margen : null
                columnas.push({ fase: f, llaves: Array.from({ length: n }, () => null), feeder: ultimaLlavesReales, conVuelta: conVueltaCol, margen: margenCol })
                ultimaLlavesReales = null // el feeder solo aplica a la primera columna futura
                conVueltaAnterior = conVueltaCol
              }
            }

            return (
              <div>
                {/* Campeón */}
                {campeon && (
                  <div style={{ background: 'linear-gradient(135deg, #fff8e1, #ffecb3)', border: '2px solid #f9a825', borderRadius: '14px', padding: '18px 24px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', justifyContent: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '2rem' }}>🏆</span>
                      <div style={{ width: '44px', height: '44px', borderRadius: '10px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={campeon.logo_url} name={campeon.name} size={44}/></div>
                      <div>
                        <div style={{ fontSize: '.68rem', fontWeight: '800', color: '#e8710a', letterSpacing: '2px' }}>CAMPEÓN DEL TORNEO</div>
                        <div style={{ fontWeight: '900', color: '#202124', fontSize: '1.2rem' }}>{campeon.name}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', justifyContent: 'center', marginTop: '10px', flexWrap: 'wrap' }}>
                      {subcampeon && <span style={{ fontSize: '.8rem', color: '#5f6368', fontWeight: '600' }}>🥈 Subcampeón: {subcampeon.name}</span>}
                      {tercerPuestoEq && <span style={{ fontSize: '.8rem', color: '#5f6368', fontWeight: '600' }}>🥉 Tercer puesto: {tercerPuestoEq.name}</span>}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px', gap: '10px', flexWrap: 'wrap' }}>
                      {torneoFinalizado ? (
                        <>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 22px', background: '#e6f4ea', border: '1px solid #b7e1c4', borderRadius: '10px', color: '#188038', fontSize: '.85rem', fontWeight: '700' }}>
                          ✅ Logros guardados en la hoja de vida de equipos y jugadores
                        </span>
                        <button onClick={handleGuardarPremiosTorneo} disabled={guardandoLogros}
                          title="Calcula quién fue el goleador del torneo y qué arquero tuvo la valla menos vencida, y lo guarda en su hoja de vida"
                          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: guardandoLogros ? 'not-allowed' : 'pointer', color: '#3c4043', fontSize: '.85rem', fontWeight: '700' }}>
                          ⚽🧤 {guardandoLogros ? 'Guardando...' : 'Guardar goleador y valla menos vencida'}
                        </button>
                        </>
                      ) : (
                        <button onClick={handleGuardarLogrosTorneo} disabled={guardandoLogros}
                          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 22px', background: guardandoLogros ? '#dadce0' : '#e8710a', border: 'none', borderRadius: '10px', cursor: guardandoLogros ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                          💾 {guardandoLogros ? 'Guardando...' : 'Guardar logros en la hoja de vida de equipos y jugadores'}
                        </button>
                      )}
                      {(() => {
                        // Si ya se creó una edición siguiente de este torneo, no se
                        // vuelve a mostrar el botón de crear otra (evita duplicados
                        // por error) — en su lugar, un acceso directo a la que ya existe.
                        const siguienteEdicion = ediciones.find(e => (e.edicion || 1) > (torneo.edicion || 1))
                        return siguienteEdicion ? (
                          <button onClick={() => navigate(`/admin/torneos/${siguienteEdicion.id}`)}
                            title="Ya se creó la siguiente edición de este torneo"
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 22px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#3c4043', fontSize: '.85rem', fontWeight: '700' }}>
                            ✅ Ya existe la Edición {siguienteEdicion.edicion || 1} — ir ahí
                          </button>
                        ) : (
                          <button onClick={abrirModalEdicion}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 22px', background: '#6c35de', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                            🔄 Crear siguiente edición
                          </button>
                        )
                      })()}
                    </div>
                    <div style={{ fontSize: '.68rem', color: '#9aa0a6', textAlign: 'center', marginTop: '6px' }}>
                      Guarda campeón, subcampeón, tercer puesto y hasta qué fase llegó cada equipo — en el historial del equipo y de cada uno de sus jugadores
                    </div>
                  </div>
                )}

                {/* Generar siguiente ronda */}
                {rondaCompleta && faseActualElim !== 'final' && (
                  <div style={{ background: hayEmpates ? '#fce8e6' : '#fff8e1', border: `1px solid ${hayEmpates ? '#fad2cf' : '#ffe082'}`, borderRadius: '12px', padding: '14px 18px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <div style={{ flex: 1, minWidth: '220px' }}>
                        <div style={{ fontWeight: '700', color: '#202124', fontSize: '.875rem' }}>
                          {hayEmpates ? '⚠️ Hay llaves empatadas' : repechajePendiente ? '🔁 Toca jugar el repechaje' : `✅ ${FASE_LABEL[faseActualElim]} completada`}
                        </div>
                        <div style={{ fontSize: '.75rem', color: hayEmpates ? '#d93025' : '#9aa0a6', marginTop: '2px' }}>
                          {hayEmpates
                            ? 'Registra los penales en la planilla del partido empatado para definir el ganador'
                            : repechajePendiente
                              ? `${est.perdedores[0]?.name} tiene otra oportunidad: juega contra ${est.byesActuales[0]?.name} por el otro cupo a la final`
                              : vivos.length === 3
                                ? `Quedan 3 equipos: el 1° juega contra el 2° de la reclasificación y el perdedor tendrá repechaje contra ${rankPorReclasificacion(vivos)[2]?.name} — el 3° no tiene esa ventaja`
                                : 'Los ganadores avanzan a la siguiente ronda del árbol'}
                        </div>
                      </div>
                      {!hayEmpates && (
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <input type="date" value={fechaRonda} onChange={e => setFechaRonda(e.target.value)} style={{ ...inputStyle, width: 'auto' }}/>
                          <input type="time" value={horaRonda} onChange={e => setHoraRonda(e.target.value)} style={{ ...inputStyle, width: 'auto' }}/>
                          <button onClick={handleGenerarSiguienteRonda} disabled={generandoRonda || !fechaRonda}
                            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 18px', background: !fechaRonda || generandoRonda ? '#dadce0' : '#e8710a', border: 'none', borderRadius: '8px', cursor: !fechaRonda || generandoRonda ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '700' }}>
                            → {generandoRonda ? 'Generando...' : `Generar ${nombreSiguiente}`}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Cantidad impar: elegir cómo resolver */}
                    {!hayEmpates && esImpar && (
                      <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div style={{ fontSize: '.75rem', fontWeight: '700', color: '#795548' }}>Quedan {vivos.length} equipos (impar). ¿Cómo se resuelve?</div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '.78rem', color: '#5f6368' }}>
                          <input type="radio" checked={modoImpar === 'mejor_perdedor'} onChange={() => setModoImpar('mejor_perdedor')} style={{ cursor: 'pointer' }}/>
                          🎟️ Entra el mejor perdedor de esta ronda ({rankPorReclasificacion(est.perdedoresElegibles)[0]?.name || '—'}) y quedan {vivos.length + 1}
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '.78rem', color: '#5f6368' }}>
                          <input type="radio" checked={modoImpar === 'bye'} onChange={() => setModoImpar('bye')} style={{ cursor: 'pointer' }}/>
                          ⬆️ El 1° de la reclasificación ({rankPorReclasificacion(vivos)[0]?.name || '—'}) pasa directo y los otros {vivos.length - 1} juegan
                        </label>
                      </div>
                    )}

                    {/* Tercer puesto junto con la final */}
                    {!hayEmpates && proximaEsFinal && est.perdedoresElegibles.length >= 2 && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '.78rem', color: '#5f6368', marginTop: '10px' }}>
                        <input type="checkbox" checked={crearTercerPuesto} onChange={e => setCrearTercerPuesto(e.target.checked)} style={{ width: '15px', height: '15px', cursor: 'pointer' }}/>
                        🥉 Crear también el partido por el tercer puesto ({rankPorReclasificacion(est.perdedoresElegibles)[0]?.name} vs {rankPorReclasificacion(est.perdedoresElegibles)[1]?.name})
                      </label>
                    )}
                  </div>
                )}

                {/* La Final ya existe pero falta el partido de 3°/4° puesto —
                    pasa cuando no se activó a tiempo en la vista previa. Se
                    puede crear igual acá, aunque la Final ya se haya jugado. */}
                {faltaTercerPuesto && (
                  <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '12px', padding: '14px 18px', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <div style={{ flex: 1, minWidth: '220px' }}>
                        <div style={{ fontWeight: '700', color: '#202124', fontSize: '.875rem' }}>🥉 Falta el partido por el 3° y 4° puesto</div>
                        <div style={{ fontSize: '.75rem', color: '#9aa0a6', marginTop: '2px' }}>
                          {perdedoresSemis[0]?.name} vs {perdedoresSemis[1]?.name} — los dos perdedores de semifinal
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <input type="date" value={fechaRonda} onChange={e => setFechaRonda(e.target.value)} style={{ ...inputStyle, width: 'auto' }}/>
                        <input type="time" value={horaRonda} onChange={e => setHoraRonda(e.target.value)} style={{ ...inputStyle, width: 'auto' }}/>
                        <button onClick={() => handleCrearTercerPuestoRetroactivo(perdedoresSemis[0], perdedoresSemis[1])} disabled={generandoRonda}
                          style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 18px', background: generandoRonda ? '#dadce0' : '#e8710a', border: 'none', borderRadius: '8px', cursor: generandoRonda ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '700' }}>
                          🥉 {generandoRonda ? 'Creando...' : 'Crear partido de 3° y 4° puesto'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Árbol */}
                <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '12px' }}>🏆 Árbol de eliminatorias</div>
                <div style={{ display: 'flex', gap: '14px', overflowX: 'auto', paddingBottom: '10px', alignItems: 'stretch' }}>
                  {columnas.map(col => (
                    <div key={col.fase} style={{ minWidth: '235px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <div style={{ textAlign: 'center', fontSize: '.7rem', fontWeight: '800', color: '#e8710a', letterSpacing: '1.5px', marginBottom: '4px', background: '#fff4e5', borderRadius: '8px', padding: '6px' }}>
                        {FASE_LABEL[col.fase].toUpperCase()}
                      </div>
                      <div style={{ textAlign: 'center', fontSize: '.6rem', fontWeight: '700', color: col.conVuelta ? '#1a73e8' : '#9aa0a6', marginBottom: '10px' }}>
                        {col.conVuelta ? `🔁 Ida y vuelta${col.margen ? ` · sin vuelta si la ida queda ${col.margen}+` : ''}` : '⚽ Partido único'}
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', gap: '10px' }}>
                        {col.llaves.map((ll, i) => ll ? (
                          <div key={i} onClick={() => {
                            const pend = ll.matches.find(m => m.status !== 'finished')
                            if (pend) abrirPlanilla(pend)
                            else if (ll.terminada && !ll.ganador) { setPenalesForm({ local: '', visitante: '' }); setPartidoPenales(ll.matches[ll.matches.length - 1]) }
                            else setModalPartidoAdmin(ll.matches[ll.matches.length - 1])
                          }}
                            style={{ background: '#fff', border: '1.5px solid #c4c9d0', borderLeft: '4px solid #e8710a', borderRadius: '10px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,.12)', cursor: 'pointer' }}>
                            {(ll.matches[0].ronda || '').toLowerCase().includes('repechaje') && (
                              <div style={{ padding: '3px 12px', background: '#f3e8fd', fontSize: '.62rem', fontWeight: '800', color: '#9955ff', letterSpacing: '1px' }}>🔁 REPECHAJE</div>
                            )}
                            {(ll.matches[0].ronda || '').toLowerCase().includes('tercer') && (
                              <div style={{ padding: '3px 12px', background: '#fff4e5', fontSize: '.62rem', fontWeight: '800', color: '#cd7f32', letterSpacing: '1px' }}>🥉 TERCER PUESTO</div>
                            )}
                            {[{ team: ll.teamA, goles: ll.golesA }, { team: ll.teamB, goles: ll.golesB }].map(({ team, goles }, ti) => {
                              const esGanador  = ll.ganador?.id === team.id
                              const esPerdedor = ll.terminada && ll.ganador && !esGanador
                              return (
                                <div key={ti} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', background: esGanador ? '#e6f4ea' : ti === 1 ? '#f8f9fa' : '#fff', opacity: esPerdedor ? .45 : 1, borderBottom: ti === 0 ? '2px solid #dadce0' : 'none' }}>
                                  <div style={{ width: '24px', height: '24px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={team.logo_url} name={team.name} size={24}/></div>
                                  <span style={{ flex: 1, fontWeight: esGanador ? '800' : '500', color: '#202124', fontSize: '.8rem', textDecoration: esPerdedor ? 'line-through' : 'none' }}>{team.name}</span>
                                  <span style={{ fontWeight: '900', fontSize: '1rem', color: esGanador ? '#1e8e3e' : '#9aa0a6' }}>
                                    {ll.matches.some(m => m.status === 'finished') ? goles : '—'}
                                  </span>
                                  {esGanador && <span style={{ fontSize: '.75rem' }}>✓</span>}
                                </div>
                              )
                            })}
                            <div style={{ padding: '5px 12px', background: '#f8f9fa', fontSize: '.65rem', color: ll.terminada && !ll.ganador ? '#d93025' : '#9aa0a6', fontWeight: ll.terminada && !ll.ganador ? '700' : '400' }}>
                              {!ll.terminada
                                ? `${ll.matches.length > 1 ? 'Ida y vuelta · ' : ''}${ll.matches[0].played_at ? new Date(ll.matches[0].played_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' }) + ' ' + fmtHoraDate(ll.matches[0].played_at) : 'Por jugar'}${ll.matches[0].location ? ' · 📍 ' + ll.matches[0].location : ''} · toca para planilla`
                                : !ll.ganador
                                  ? '⚠️ Empate — toca aquí para registrar los penales'
                                  : `${ll.matches.length > 1 ? `Global ${ll.golesA}-${ll.golesB}` : 'Jugado'}${ll.porPenales ? ' · Penales' : ''}`}
                            </div>
                            {ll.matches.some(m => m.status !== 'finished') && (
                              <div style={{ padding: '5px 10px', background: '#f8f9fa', borderTop: '1px solid #f1f3f4', display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                                {ll.matches.map((m, mi) => m.status !== 'finished' && (
                                  <button key={m.id}
                                    onClick={e => { e.stopPropagation(); const { fecha, hora } = playedAtToLocal(m.played_at); setFormEditPartido({ played_at: fecha, hora, location: m.location || '', cancha_id: idCanchaDePartido(m), matchday: m.matchday || '', fase: m.fase || 'grupo' }); setEditandoPartidoForm(m) }}
                                    style={{ background: '#fff', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 9px', cursor: 'pointer', color: '#5f6368', fontSize: '.65rem' }}>
                                    ✏️ {ll.matches.length > 1 ? (mi === 0 ? 'Ida' : 'Vuelta') : 'Fecha/cancha'}
                                  </button>
                                ))}
                                {!ll.matches.some(m => m.status === 'finished') && (
                                  <button onClick={e => { e.stopPropagation(); setEquipoSale(''); setEquipoEntra(''); setReemplazoLlave(ll) }}
                                    style={{ background: '#fff', border: '1px solid #ffd8a8', borderRadius: '6px', padding: '3px 9px', cursor: 'pointer', color: '#e8710a', fontSize: '.65rem' }}>
                                    🔄 Cambiar equipo
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (() => {
                          // ¿Ya se sabe alguno de los dos equipos de esta casilla? (ganó su
                          // llave en la ronda anterior, aunque el rival todavía no se sepa)
                          const feederA = col.feeder?.[i * 2], feederB = col.feeder?.[i * 2 + 1]
                          const conocidoA = feederA?.terminada && feederA?.ganador ? feederA.ganador : null
                          const conocidoB = feederB?.terminada && feederB?.ganador ? feederB.ganador : null
                          const hayConocido = conocidoA || conocidoB
                          return (
                            <div key={i} style={{ border: '2px dashed #b0b6bd', borderRadius: '10px', padding: '14px', textAlign: 'center', color: '#9aa0a6', fontSize: '.72rem', fontWeight: '600', background: '#f1f3f4' }}>
                              {hayConocido ? (
                                <div style={{ marginBottom: '6px' }}>
                                  {[conocidoA, conocidoB].map((t, ti) => (
                                    <div key={ti} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 2px', justifyContent: 'center' }}>
                                      {t ? (
                                        <>
                                          <div style={{ width: '18px', height: '18px', borderRadius: '4px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={t.logo_url} name={t.name} size={18}/></div>
                                          <span style={{ fontSize: '.74rem', fontWeight: '800', color: '#1e8e3e' }}>{t.name} ✓</span>
                                        </>
                                      ) : (
                                        <span style={{ fontSize: '.68rem', color: '#9aa0a6', fontStyle: 'italic' }}>rival por definir</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                  <div>Por definir</div>
                                  <div>Por definir</div>
                                </div>
                              )}
                              <div style={{ fontSize: '.62rem', fontWeight: '500', color: '#9aa0a6', marginTop: '4px', marginBottom: '4px' }}>
                                Podés ponerle fecha/hora desde ya
                              </div>
                              <div style={{ display: 'flex', gap: '4px' }} onClick={e => e.stopPropagation()}>
                                <input type="date" value={previewCalendario?.[col.fase]?.[i]?.fecha || ''}
                                  onChange={e => actualizarCalendarioLlave(col.fase, i, 'fecha', e.target.value)}
                                  style={{ flex: 1, minWidth: 0, fontSize: '.62rem', padding: '3px 2px', border: '1px solid #dadce0', borderRadius: '5px', color: '#5f6368', background: '#fff' }}/>
                                <input type="time" value={previewCalendario?.[col.fase]?.[i]?.hora || ''}
                                  onChange={e => actualizarCalendarioLlave(col.fase, i, 'hora', e.target.value)}
                                  style={{ width: '62px', fontSize: '.62rem', padding: '3px 2px', border: '1px solid #dadce0', borderRadius: '5px', color: '#5f6368', background: '#fff' }}/>
                              </div>
                            </div>
                          )
                        })())}
                      </div>
                    </div>
                  ))}

                  {/* Columna campeón */}
                  <div style={{ minWidth: '170px', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ textAlign: 'center', fontSize: '.7rem', fontWeight: '800', color: '#f9a825', letterSpacing: '1.5px', marginBottom: '10px', background: '#fff8e1', borderRadius: '8px', padding: '6px' }}>
                      🏆 CAMPEÓN
                    </div>
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}>
                      {campeon ? (
                        <div style={{ width: '100%', background: 'linear-gradient(135deg, #fff8e1, #ffecb3)', border: '2px solid #f9a825', borderRadius: '10px', padding: '14px', textAlign: 'center' }}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '8px', overflow: 'hidden', margin: '0 auto 8px' }}><TeamLogo logo_url={campeon.logo_url} name={campeon.name} size={40}/></div>
                          <div style={{ fontWeight: '900', color: '#202124', fontSize: '.85rem' }}>{campeon.name}</div>
                        </div>
                      ) : (
                        <div style={{ width: '100%', border: '1px dashed #f9a825', borderRadius: '10px', padding: '18px', textAlign: 'center', color: '#f9a825', fontSize: '.72rem', background: '#fffdf5' }}>
                          Por definir
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* ── TAB FINANZAS ── */}
      {tab === 'finanzas' && finanzasActivas && (() => {
        const fin = calcFinanzas()
        const pagosRegistrados = movimientos.filter(m => m.tipo === 'pago_tarjetas' || m.tipo === 'pago_cargos' || m.tipo === 'cargo_manual' || m.tipo === 'abono_inscripcion')
        return (
          <div>
            {/* Configurar precios — editables en cualquier momento */}
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '14px 20px', marginBottom: '16px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>⚙️ Precios del torneo</div>
                  <div style={{ fontSize: '.72rem', color: '#9aa0a6', marginTop: '2px' }}>Tarjetas, inscripción, arbitrajes, multas y gastos — al cambiarlos, todas las cuentas se recalculan solas</div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button onClick={() => showConfigFin ? setShowConfigFin(false) : abrirConfigFin()}
                    style={{ padding: '10px 16px', minHeight: '42px', background: showConfigFin ? '#f1f3f4' : '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: showConfigFin ? '#5f6368' : '#fff', fontSize: '.8rem', fontWeight: '700' }}>
                    {showConfigFin ? 'Cerrar' : '✏️ Modificar precios'}
                  </button>
                </div>
              </div>
              {!showConfigFin && !['precio_amarilla', 'precio_azul', 'precio_roja', 'inscripcion', 'inscripcion_jugador', 'arbitraje_equipo', 'multa_no_presenta', 'pago_cancha_partido', 'pago_arbitro_partido'].some(k => (fin.fc[k] || 0) > 0) && (
                <div style={{ marginTop: '12px', background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '10px', padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '.82rem', color: '#7a5b00', lineHeight: 1.45, flex: '1 1 220px' }}><b>Paso 1: pon los precios.</b> Tarjetas, inscripción, arbitraje y multas. Sin precios las cuentas salen en cero.</div>
                  <button onClick={abrirConfigFin} style={{ padding: '10px 16px', minHeight: '42px', background: '#f9ab00', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#202124', fontSize: '.82rem', fontWeight: '800' }}>Poner los precios</button>
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '8px', marginTop: '12px' }}>
                <button onClick={handleLinkDeudores}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px', padding: '10px 14px', minHeight: '58px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', cursor: 'pointer', textAlign: 'left' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '.82rem', fontWeight: '800', color: '#202124' }}><ExternalLink size={13}/> Cobrar tarjetas por link</span>
                  <span style={{ fontSize: '.72rem', color: '#5f6368', lineHeight: 1.4 }}>Un link público para ver quién debe tarjetas y marcar sus pagos, sin entrar al admin. Al tocar se copia.</span>
                </button>
                <button onClick={() => setModalLinkFinanzas(true)}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px', padding: '10px 14px', minHeight: '58px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', cursor: 'pointer', textAlign: 'left' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '.82rem', fontWeight: '800', color: '#202124' }}><ExternalLink size={13}/> Estado de cuenta para equipos</span>
                  <span style={{ fontSize: '.72rem', color: '#5f6368', lineHeight: 1.4 }}>Cada equipo ve sus movimientos de plata con la cédula de su representante, y tú ves quién ya entró.</span>
                </button>
              </div>
              {showConfigFin && (
                <div style={{ marginTop: '16px' }}>
                  <div style={{ marginBottom: '14px' }}>
                    <div style={{ fontSize: '.7rem', fontWeight: '600', color: '#5f6368', marginBottom: '6px' }}>📝 Cobro de la inscripción</div>
                    <div style={{ display: 'inline-flex', gap: '4px', background: '#f1f3f4', borderRadius: '8px', padding: '3px' }}>
                      {[{ id: 'equipo', t: 'Por equipo' }, { id: 'jugador', t: 'Por jugador' }].map(o => (
                        <button key={o.id} type="button" onClick={() => setFormFin(f => ({ ...f, inscripcion_modo: o.id }))}
                          style={{ padding: '7px 16px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '.78rem', fontWeight: '700', background: (formFin.inscripcion_modo || 'equipo') === o.id ? '#1a73e8' : 'transparent', color: (formFin.inscripcion_modo || 'equipo') === o.id ? '#fff' : '#5f6368' }}>
                          {o.t}
                        </button>
                      ))}
                    </div>
                    {formFin.inscripcion_modo === 'jugador' && (
                      <div style={{ fontSize: '.7rem', color: '#5f6368', marginTop: '6px', lineHeight: 1.4 }}>La cuenta de cada equipo crece con cada jugador inscrito. En la planilla, el jugador queda bloqueado hasta que marques su pago aquí en Finanzas.</div>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
                    {[
                      { k: 'precio_amarilla',      l: '🟨 Tarjeta amarilla' },
                      { k: 'precio_azul',          l: '🟦 Tarjeta azul' },
                      { k: 'precio_roja',          l: '🟥 Tarjeta roja' },
                      formFin.inscripcion_modo === 'jugador'
                        ? { k: 'inscripcion_jugador', l: '📝 Inscripción por JUGADOR' }
                        : { k: 'inscripcion',         l: '📝 Inscripción por equipo' },
                      { k: 'arbitraje_equipo',     l: '🧑‍⚖️ Arbitraje por equipo/partido' },
                      { k: 'multa_no_presenta',    l: '⛔ Multa al que no se presenta' },
                      { k: 'pago_cancha_partido',  l: '🏟️ Gasto cancha por partido (por defecto)' },
                      { k: 'pago_cancha_w',        l: '🏟️ Gasto cancha por W (por defecto)' },
                      { k: 'pago_arbitro_partido', l: '💸 Pago árbitro por partido' },
                      { k: 'pago_arbitro_w',       l: '💸 Pago árbitro por W' },
                    ].map(c => (
                      <div key={c.k}>
                        <label style={{ display: 'block', fontSize: '.7rem', fontWeight: '600', color: '#5f6368', marginBottom: '4px' }}>{c.l}</label>
                        <input type="text" inputMode="numeric" value={formatMiles(formFin[c.k])}
                          onChange={e => setFormFin(f => ({ ...f, [c.k]: soloDigitos(e.target.value) }))}
                          onFocus={e => e.target.select()}
                          placeholder="0"
                          style={{ width: '100%', border: '1.5px solid #dadce0', borderRadius: '8px', padding: '9px 10px', fontSize: '.9rem', fontWeight: '700', color: '#202124', outline: 'none', boxSizing: 'border-box' }}/>
                      </div>
                    ))}
                  </div>

                  <div style={{ marginTop: '18px', paddingTop: '16px', borderTop: '1px solid #f1f3f4' }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={!!formFin.cobro_en_cancha} onChange={e => setFormFin(f => ({ ...f, cobro_en_cancha: e.target.checked }))} style={{ width: 22, height: 22, marginTop: 1, flexShrink: 0 }}/>
                      <span>
                        <span style={{ display: 'block', fontWeight: '800', color: '#202124', fontSize: '.88rem' }}>💵 Los árbitros cobran en la cancha</span>
                        <span style={{ display: 'block', fontSize: '.72rem', color: '#5f6368', lineHeight: 1.4, marginTop: '2px' }}>En la planilla del árbitro sale un botón «Pago transferencia» para tomar la foto del comprobante y escribir el monto. El arbitraje y las tarjetas se suman solos. Te llega un aviso con cada transferencia, el árbitro ve su cuadre del día y tú ves el cuadre por cancha en el menú CUADRE CANCHA. Actívalo solo en los torneos de Golmebol.</span>
                      </span>
                    </label>
                  </div>

                  {canchas.length > 0 && (
                    <div style={{ marginTop: '18px', paddingTop: '16px', borderTop: '1px solid #f1f3f4' }}>
                      <div style={{ fontWeight: '700', color: '#202124', fontSize: '.8rem', marginBottom: '2px' }}>🏟️ Precio por cancha</div>
                      <div style={{ fontSize: '.7rem', color: '#9aa0a6', marginBottom: '10px' }}>Solo si alguna cancha cuesta distinto a las demás — deja vacío para que use el precio por defecto de arriba.</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {canchas.map(c => (
                          <div key={c.id} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr', gap: '8px', alignItems: 'center' }}>
                            <div style={{ fontSize: '.8rem', color: '#202124', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {c.escenario ? `${c.escenario} · ` : ''}{c.nombre}
                            </div>
                            <input type="text" inputMode="numeric" value={formatMiles(formCanchaPrecios[c.id]?.precio_partido)}
                              onChange={e => setFormCanchaPrecios(f => ({ ...f, [c.id]: { ...f[c.id], precio_partido: soloDigitos(e.target.value) } }))}
                              onFocus={e => e.target.select()}
                              placeholder={`Por defecto (${fmt(formFin.pago_cancha_partido || 0)})`}
                              style={{ width: '100%', border: '1.5px solid #dadce0', borderRadius: '8px', padding: '7px 9px', fontSize: '.82rem', fontWeight: '700', color: '#202124', outline: 'none', boxSizing: 'border-box' }}/>
                            <input type="text" inputMode="numeric" value={formatMiles(formCanchaPrecios[c.id]?.precio_w)}
                              onChange={e => setFormCanchaPrecios(f => ({ ...f, [c.id]: { ...f[c.id], precio_w: soloDigitos(e.target.value) } }))}
                              onFocus={e => e.target.select()}
                              placeholder={`W (${fmt(formFin.pago_cancha_w || 0)})`}
                              style={{ width: '100%', border: '1.5px solid #dadce0', borderRadius: '8px', padding: '7px 9px', fontSize: '.82rem', fontWeight: '700', color: '#202124', outline: 'none', boxSizing: 'border-box' }}/>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
                    <button onClick={handleGuardarConfigFin} disabled={guardandoFin}
                      style={{ padding: '10px 22px', background: guardandoFin ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: guardandoFin ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                      {guardandoFin ? 'Guardando...' : '✓ Guardar precios'}
                    </button>
                    <button onClick={() => setShowConfigFin(false)}
                      style={{ padding: '10px 18px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>
                      Cancelar
                    </button>
                  </div>
                  <div style={{ fontSize: '.68rem', color: '#e8710a', marginTop: '10px' }}>
                    ⚠️ Los precios aplican a TODO el torneo (también a las tarjetas y partidos ya jugados) — los pagos ya registrados no se tocan.
                  </div>
                </div>
              )}
            </div>

            {/* Lo importante primero: cuánto falta cobrar, cuánto ya entró y cuánto se gastó.
                Es solo una vista resumida: las cuentas (inscripción, W/multas y tarjetas)
                se siguen calculando aparte, igual que siempre. */}
            {(() => {
              const llevar = !!fin.fc.llevar_cuentas
              const pendiente = r => Math.max(r.saldo, 0) + (llevar ? Math.max(r.saldoInscripcion, 0) + Math.max(r.saldoMultas, 0) : 0)
              const porCobrar = fin.filas.reduce((a, r) => a + pendiente(r), 0)
              const yaRecaudado = fin.recaudado + (llevar ? fin.inscripcionRecaudada + fin.multasRecaudado : 0)
              const deben = fin.filas.filter(r => pendiente(r) > 0).sort(porNombreEquipo)
              const alDia = fin.filas.filter(r => pendiente(r) <= 0)
              // Filtro "Solo multas": equipos con multa / W / deuda anotada sin pagar (en orden alfabético, ya vienen así)
              const conMultas = fin.filas.filter(r => r.saldoMultas > 0)
              const totalMultas = conMultas.reduce((a, r) => a + r.saldoMultas, 0)
              const hayMultas = llevar && fin.multasTotal > 0
              const soloMultas = verSoloMultas && hayMultas
              const lista = soloMultas ? conMultas : deben
              // Qué debe el equipo, concepto por concepto y con su monto.
              const conceptos = r => {
                const lineas = []
                if (llevar && r.saldoInscripcion > 0) {
                  lineas.push({
                    clave: 'insc', etiqueta: '📝 Inscripción', ayuda: 'Lo que le falta pagar al equipo de la inscripción al torneo.', valor: r.saldoInscripcion,
                    detalle: [
                      r.modoJugador ? `${r.inscritos} jugador(es) × ${fmt(r.tarifaJug)} = ${fmt(r.inscripcion)}` : `Total ${fmt(r.inscripcion)}`,
                      r.pagosInscripcion > 0 ? `ya pagó ${fmt(r.pagosInscripcion)}` : null,
                    ].filter(Boolean).join(' · '),
                  })
                }
                if (llevar && r.saldoMultas > 0) {
                  lineas.push({
                    clave: 'multa', etiqueta: etiquetaCuentaMultas(r),
                    ayuda: (r.w + r.multas) > 0
                      ? 'W es cuando un equipo no se presenta al partido. Aquí van esas multas y las deudas que tú anotaste a mano (daños, arbitrajes sin pagar).'
                      : 'Deuda que tú le anotaste a mano a este equipo, con el motivo que escribiste.',
                    valor: r.saldoMultas,
                    detalle: [
                      (r.w + r.multas) > 0 ? `Multa por no presentarse (W): ${fmt(r.w + r.multas)}` : null,
                      ...(r.deudasDetalle || []).map(d => `${d.concepto || 'Deuda sin descripción'}: ${fmt(d.monto)}`),
                      r.pagosMultas > 0 ? `ya pagó ${fmt(r.pagosMultas)}` : null,
                    ].filter(Boolean).join(' · '),
                  })
                }
                if (r.saldo > 0) {
                  lineas.push({
                    clave: 'tarj', etiqueta: '💳 Tarjetas', ayuda: 'Plata de las tarjetas amarillas, azules y rojas, junto con los arbitrajes que el equipo todavía no ha pagado.', valor: r.saldo,
                    detalle: r.pagosTarjetas > 0 ? `ya pagó ${fmt(r.pagosTarjetas)}` : '',
                    jugadores: r.deudoresTarjetas,
                    equipo: r.equipo,
                  })
                }
                return lineas
              }
              // Historial de pagos/deudas de UN equipo, con botón para borrar
              // si hubo un error al registrarlo.
              const historialEquipo = r => {
                const movs = pagosRegistrados.filter(m => m.team_id === r.equipo.id)
                const abierto = !!histEquipos[r.equipo.id]
                const nombreTipo = m => m.tipo === 'cargo_manual' ? 'Deuda anotada' : m.tipo === 'pago_tarjetas' ? 'Pago de tarjetas' : m.tipo === 'abono_inscripcion' ? 'Abono a inscripción' : 'Pago de W/multa'
                return (
                  <div style={{ flexBasis: '100%' }}>
                    <button onClick={() => setHistEquipos(h => ({ ...h, [r.equipo.id]: !h[r.equipo.id] }))} aria-expanded={abierto}
                      style={{ background: 'none', border: 'none', padding: '6px 0', cursor: 'pointer', color: '#1a73e8', fontSize: '.78rem', fontWeight: '700', minHeight: '32px' }}>
                      🧾 {abierto ? 'Ocultar' : 'Ver'} historial de pagos ({movs.length}) {abierto ? '▴' : '▾'}
                    </button>
                    {abierto && (
                      <div style={{ marginTop: '4px', border: '1px solid #e8eaed', borderRadius: '10px', overflow: 'hidden' }}>
                        {movs.length === 0 && <div style={{ padding: '12px', fontSize: '.78rem', color: '#9aa0a6', textAlign: 'center' }}>Este equipo todavía no tiene pagos ni deudas registradas.</div>}
                        {movs.map((m, i) => (
                          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', borderTop: i > 0 ? '1px solid #f1f3f4' : 'none', background: '#fafafa' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '.8rem', fontWeight: '700', color: '#202124' }}>{nombreTipo(m)}</div>
                              <div style={{ fontSize: '.7rem', color: '#5f6368', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {new Date(m.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })}{m.concepto ? ` · ${m.concepto}` : ''}{m.tipo === 'cargo_manual' && m.pagado ? ' · ✓ ya pagada' : ''}
                              </div>
                            </div>
                            <b style={{ fontSize: '.88rem', color: m.tipo === 'cargo_manual' ? '#d93025' : '#1e8e3e', whiteSpace: 'nowrap' }}>{m.tipo === 'cargo_manual' ? '−' : '+'}{fmt(m.monto)}</b>
                            <button onClick={() => handleEliminarPago(m)} title="Eliminar este movimiento (por si te equivocaste)"
                              style={{ background: '#fff', border: '1px solid #fad2cf', borderRadius: '8px', padding: '6px 10px', minHeight: '36px', cursor: 'pointer', color: '#d93025', fontSize: '.74rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                              🗑 Borrar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              }
              const abrirPago = (r, tipoForzado) => {
                const tipo = tipoForzado || (llevar && r.saldoInscripcion > Math.max(r.saldo, 0) && r.saldoInscripcion >= (llevar ? r.saldoMultas : 0)) ? 'abono_inscripcion'
                  : (llevar && r.saldoMultas > Math.max(r.saldo, 0)) ? 'pago_cargos' : 'pago_tarjetas'
                setPagoForm({ tipo, monto: '', concepto: '' }); setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle })
              }
              // "Cobrar" en cada concepto: abre el pago ya listo (con el total que falta en inscripción y multas)
              const abrirPagoConcepto = (r, clave) => {
                const porJugador = r.modoJugador && r.inscritos > 0
                const tipo = clave === 'insc' ? 'abono_inscripcion' : clave === 'multa' ? 'pago_cargos' : 'pago_tarjetas'
                const saldo = clave === 'insc' ? r.saldoInscripcion : clave === 'multa' ? r.saldoMultas : 0
                const total = clave !== 'tarj' && !(clave === 'insc' && porJugador) && saldo > 0
                setPagoForm({ tipo, modo: total ? 'total' : '', monto: total ? String(Math.round(saldo)) : '', concepto: '' })
                setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle })
              }
              const abrirDeuda = r => { setPagoForm({ tipo: 'cargo_manual', monto: '', concepto: '' }); setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle }) }
              return (
                <div style={{ marginBottom: '20px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: '12px', marginBottom: '16px' }}>
                    <div style={{ background: '#fce8e6', borderRadius: '14px', padding: '16px 18px', color: '#a50e0e' }}>
                      <div style={{ fontSize: '.8rem', fontWeight: '700' }}>Por cobrar<AyudaTermino texto="Todo lo que los equipos todavía te deben: inscripción, tarjetas, arbitrajes, multas y deudas anotadas." /></div>
                      <div style={{ fontSize: '1.9rem', fontWeight: '800', marginTop: '4px' }}>{fmt(porCobrar)}</div>
                    </div>
                    <div style={{ background: '#e6f4ea', borderRadius: '14px', padding: '16px 18px', color: '#137333' }}>
                      <div style={{ fontSize: '.8rem', fontWeight: '700' }}>Ya recaudado<AyudaTermino texto="Lo que los equipos ya te pagaron hasta hoy." /></div>
                      <div style={{ fontSize: '1.9rem', fontWeight: '800', marginTop: '4px' }}>{fmt(yaRecaudado)}</div>
                    </div>
                    {llevar && (
                      <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '14px', padding: '16px 18px', color: '#3c4043' }}>
                        <div style={{ fontSize: '.8rem', fontWeight: '700' }}>Gastos (canchas y árbitros)<AyudaTermino texto="Lo que tú pagas por el torneo: el alquiler de las canchas y el pago a los árbitros." /></div>
                        <div style={{ fontSize: '1.9rem', fontWeight: '800', marginTop: '4px' }}>{fmt(fin.gastos)}</div>
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                    <div style={{ fontWeight: '700', color: '#202124', fontSize: '.95rem' }}>¿Quién me debe?</div>
                    {fin.filas.length > 0 && (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button onClick={() => imprimirCuentas(fin)} title="Abre la lista lista para imprimir o guardar como PDF"
                          style={{ minHeight: '40px', padding: '7px 12px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#3c4043', fontSize: '.78rem', fontWeight: '700' }}>📄 PDF / Imprimir</button>
                        <button onClick={() => descargarCuentasCSV(fin)} title="Baja las cuentas en un archivo que abre Excel"
                          style={{ minHeight: '40px', padding: '7px 12px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#3c4043', fontSize: '.78rem', fontWeight: '700' }}>⬇️ Excel</button>
                      </div>
                    )}
                  </div>
                  {llevar && esTorneoGolmebol && (() => {
                    const conDeuda = fin.filas.filter(r => deudaTotalEquipo(r) > 0).sort(porNombreEquipo)
                    if (conDeuda.length === 0) return null
                    return (
                    <details open={torneoFinalizado} style={{ background: '#fff', border: '1px solid #f3c2c0', borderRadius: '12px', padding: '4px 14px', marginBottom: '12px' }}>
                      <summary style={{ cursor: 'pointer', minHeight: '44px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '.86rem', fontWeight: '700', color: '#a30000', listStyle: 'none' }}>
                        🔒 Cerrar cuentas del torneo <span style={{ fontWeight: '500', color: '#5f6368', fontSize: '.76rem' }}>· {torneoFinalizado ? `${conDeuda.length} equipos con deuda` : 'solo cuando termine el torneo'}</span>
                      </summary>
                      <div style={{ fontSize: '.78rem', color: '#5f6368', lineHeight: 1.45, margin: '2px 0 10px' }}>
                        Hazlo <b>solo cuando se acabó el torneo</b>. Lo que cada equipo sigue debiendo se <b>duplica</b> y se <b>divide entre los jugadores que fueron de ese equipo en este torneo</b>. Esa parte les sale como deuda personal en los próximos torneos de Golmebol. No se puede deshacer desde aquí.
                      </div>
                      <div style={{ marginBottom: '10px' }}>
                        {conDeuda.map(r => (
                          <div key={r.equipo.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderTop: '1px solid #f1f3f4' }}>
                            <div style={{ flex: 1, minWidth: 0, fontSize: '.82rem', fontWeight: '600', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.equipo.name}</div>
                            <div style={{ fontSize: '.78rem', color: '#d93025', fontWeight: '700', flexShrink: 0 }}>{fmt(deudaTotalEquipo(r))}</div>
                            <button onClick={() => handleBloquearEquipoPorInscripcion(r.equipo, deudaTotalEquipo(r))}
                              title="Duplica lo que debe este equipo y lo divide entre sus jugadores"
                              style={{ minHeight: '38px', padding: '6px 12px', background: '#fff', border: '1px solid #f3c2c0', borderRadius: '8px', cursor: 'pointer', color: '#a30000', fontSize: '.74rem', fontWeight: '700', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              Pasar a jugadores
                            </button>
                          </div>
                        ))}
                      </div>
                      <button onClick={() => handleBloquearTodosLosEquipos(fin.filas)}
                        style={{ minHeight: '44px', width: '100%', padding: '9px 14px', margin: '0 0 10px', background: '#a30000', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.84rem', fontWeight: '700' }}>
                        🚫 Pasar la deuda de los {conDeuda.length} equipos a sus jugadores
                      </button>
                    </details>
                    )
                  })()}
                  {hayMultas && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                      <button onClick={() => setVerSoloMultas(false)} aria-pressed={!soloMultas}
                        style={{ minHeight: '40px', padding: '8px 16px', borderRadius: '999px', cursor: 'pointer', fontSize: '.82rem', fontWeight: '700', border: soloMultas ? '1px solid #dadce0' : '1px solid #1a73e8', background: soloMultas ? '#fff' : '#e8f0fe', color: soloMultas ? '#5f6368' : '#1a73e8' }}>
                        Todos los que deben ({deben.length})
                      </button>
                      <button onClick={() => setVerSoloMultas(true)} aria-pressed={soloMultas}
                        style={{ minHeight: '40px', padding: '8px 16px', borderRadius: '999px', cursor: 'pointer', fontSize: '.82rem', fontWeight: '700', border: soloMultas ? '1px solid #b45309' : '1px solid #dadce0', background: soloMultas ? '#fef3c7' : '#fff', color: soloMultas ? '#b45309' : '#5f6368' }}>
                        ⛔ Solo multas ({conMultas.length})
                      </button>
                    </div>
                  )}
                  {soloMultas && conMultas.length > 0 && (
                    <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '12px', padding: '12px 16px', marginBottom: '12px', fontSize: '.84rem', color: '#92400e', fontWeight: '700' }}>
                      ⛔ {conMultas.length} {conMultas.length === 1 ? 'equipo debe' : 'equipos deben'} multas · Total por cobrar: {fmt(totalMultas)}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {lista.length === 0 && soloMultas && (
                      <div style={{ background: '#f8fff9', border: '1px solid #ceead6', borderRadius: '12px', padding: '14px 16px', fontSize: '.85rem', color: '#137333', fontWeight: '700' }}>Ningún equipo debe multas ✓</div>
                    )}
                    {lista.length === 0 && !soloMultas && (
                      <div style={{ background: '#f8fff9', border: '1px solid #ceead6', borderRadius: '12px', padding: '14px 16px', fontSize: '.85rem', color: '#137333', fontWeight: '700' }}>Nadie te debe nada por ahora.</div>
                    )}
                    {lista.map(r => {
                      const abierto = !!equiposAbiertos[r.equipo.id]
                      return (
                      <div key={r.equipo.id} style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', overflow: 'hidden' }}>
                        <button onClick={() => setEquiposAbiertos(m => ({ ...m, [r.equipo.id]: !m[r.equipo.id] }))} aria-expanded={abierto}
                          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', minHeight: '56px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: '.92rem', fontWeight: '700', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.equipo.name}</div>
                            <div style={{ fontSize: '.74rem', color: '#5f6368' }}>{soloMultas ? etiquetaCuentaMultas(r).replace(/^\S+\s/, '') : (conceptos(r).length > 1 ? 'Debe por varios conceptos' : 'Debe por un concepto')}</div>
                          </div>
                          <b style={{ color: '#d93025', fontSize: '1.05rem', whiteSpace: 'nowrap' }}>{fmt(soloMultas ? r.saldoMultas : pendiente(r))}</b>
                          <span style={{ color: '#5f6368', fontSize: '.9rem' }}>{abierto ? '▴' : '▾'}</span>
                        </button>
                        {abierto && (
                          <div style={{ borderTop: '1px solid #f1f3f4', padding: '12px 16px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <button onClick={() => abrirPago(r, soloMultas ? 'pago_cargos' : undefined)}
                                style={{ background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 14px', minHeight: '40px', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
                                Registrar pago
                              </button>
                              <button onClick={() => abrirDeuda(r)} title="Anotarle una deuda a este equipo (ej: se fue sin pagar el arbitraje)"
                                style={{ background: '#fff', color: '#d93025', border: '1px solid #fad2cf', borderRadius: '8px', padding: '9px 14px', minHeight: '40px', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
                                ➖ Anotar deuda
                              </button>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {(soloMultas ? conceptos(r).filter(c => c.clave === 'multa') : conceptos(r)).map(c => (
                                <div key={c.clave}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '.84rem', fontWeight: '700', color: '#202124' }}>
                                    <span>{c.etiqueta}{c.ayuda && <AyudaTermino texto={c.ayuda} />}</span>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                      <span style={{ color: '#d93025' }}>{fmt(c.valor)}</span>
                                      <button onClick={() => abrirPagoConcepto(r, c.clave)} title="Registrar el pago de este concepto"
                                        style={{ background: '#e8f0fe', color: '#1a73e8', border: 'none', borderRadius: '8px', padding: '7px 14px', minHeight: '36px', fontSize: '.78rem', fontWeight: '800', cursor: 'pointer' }}>Cobrar</button>
                                    </span>
                                  </div>
                                  {c.detalle && <div style={{ fontSize: '.72rem', color: '#5f6368', marginTop: '1px' }}>{c.detalle}</div>}
                                  {c.clave === 'tarj' && c.jugadores && c.jugadores.length > 0 && (
                                    <DetalleTarjetasEquipo jugadores={c.jugadores} partidos={partidos} onYaPago={j => handleYaPagoMarcada(c.equipo, j)} />
                                  )}
                                </div>
                              ))}
                            </div>
                            {historialEquipo(r)}
                          </div>
                        )}
                      </div>
                      )
                    })}
                    {(soloMultas ? [] : alDia).map(r => {
                      const abierto = !!equiposAbiertos[r.equipo.id]
                      return (
                      <div key={r.equipo.id} style={{ background: '#f8fff9', border: '1px solid #e1f3e5', borderRadius: '12px', overflow: 'hidden' }}>
                        <button onClick={() => setEquiposAbiertos(m => ({ ...m, [r.equipo.id]: !m[r.equipo.id] }))} aria-expanded={abierto}
                          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px', minHeight: '48px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                          <div style={{ flex: 1, minWidth: 0, fontSize: '.88rem', fontWeight: '700', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.equipo.name}</div>
                          <span style={{ fontSize: '.75rem', fontWeight: '700', color: '#137333', background: '#e6f4ea', borderRadius: '999px', padding: '4px 12px' }}>Al día</span>
                          <span style={{ color: '#5f6368', fontSize: '.9rem' }}>{abierto ? '▴' : '▾'}</span>
                        </button>
                        {abierto && (
                          <div style={{ borderTop: '1px solid #e1f3e5', padding: '8px 16px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <button onClick={() => abrirPago(r)}
                                style={{ background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 14px', minHeight: '40px', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
                                Registrar pago
                              </button>
                              <button onClick={() => abrirDeuda(r)}
                                style={{ background: '#fff', color: '#d93025', border: '1px solid #fad2cf', borderRadius: '8px', padding: '9px 14px', minHeight: '40px', fontSize: '.8rem', fontWeight: '700', cursor: 'pointer' }}>
                                ➖ Anotar deuda
                              </button>
                            </div>
                            {historialEquipo(r)}
                          </div>
                        )}
                      </div>
                      )
                    })}
                  </div>
                  <button onClick={() => setVerDetalleFin(v => !v)} aria-expanded={verDetalleFin}
                    style={{ marginTop: '14px', width: '100%', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', padding: '12px', cursor: 'pointer', color: '#1a73e8', fontSize: '.85rem', fontWeight: '700', minHeight: '46px' }}>
                    {verDetalleFin ? 'Ocultar el detalle completo ▴' : 'Ver detalle completo por equipo ▾'}
                  </button>
                </div>
              )
            })()}

            {verDetalleFin && (
            <>
            {/* Resumen */}
            {fin.fc.llevar_cuentas && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                {[
                  { label: '💵 Ingresos esperados', ayuda: 'Todo lo que los equipos deberían pagar en total (tarjetas, arbitrajes, inscripción y multas).', value: fmt(fin.ingresosEsperados), color: '#1a73e8' },
                  { label: '✅ Recaudado', ayuda: 'Lo que los equipos ya pagaron de tarjetas y arbitrajes. La inscripción y las multas van en sus cuadros de abajo.', value: fmt(fin.recaudado), color: '#1e8e3e' },
                  { label: '📤 Gastos', ayuda: 'Lo que tú pagas por el torneo: canchas y árbitros.', value: fmt(fin.gastos), color: '#d93025' },
                  { label: '📈 Ganancia esperada', ayuda: 'Lo que te quedaría si todos los equipos pagaran todo: ingresos esperados menos gastos.', value: fmt(fin.gananciaEsperada), color: '#6c35de' },
                  { label: '💰 Ganancia actual', ayuda: 'Lo que llevas hasta hoy: lo recaudado menos los gastos. Si sale en rojo, todavía has gastado más de lo que ha entrado.', value: fmt(fin.gananciaActual), color: fin.gananciaActual >= 0 ? '#1e8e3e' : '#d93025' },
                ].map(c => (
                  <div key={c.label} style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '14px 16px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                    <div style={{ fontSize: '.72rem', color: '#5f6368', fontWeight: '600', marginBottom: '4px' }}>{c.label}{c.ayuda && <AyudaTermino texto={c.ayuda} />}</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: '800', color: c.color }}>{c.value}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Inscripción y W/Multas — cuentas totalmente aparte, no entran en
                el Resumen de arriba (PAGADO/SALDO es solo arbitrajes+tarjetas)
                ni entre sí. Ver calcFinanzas. */}
            {fin.fc.llevar_cuentas && (fin.inscripcionTotal > 0 || fin.multasTotal > 0) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                {[
                  fin.inscripcionTotal > 0 && { t: '📝 Inscripción', ayuda: 'Lo que pagan los equipos por entrar al torneo. Se abona aparte con el botón Abono.', total: fin.inscripcionTotal, rec: fin.inscripcionRecaudada, falta: fin.inscripcionSaldo, fondo: '#f2ebfd', borde: '#dcc6f7', color: '#6c35de' },
                  fin.multasTotal > 0 && { t: '⛔ W / Multas', ayuda: 'W es cuando un equipo no se presenta. Aquí van esas multas y las deudas que anotaste a mano.', total: fin.multasTotal, rec: fin.multasRecaudado, falta: fin.multasSaldo, fondo: '#fef3c7', borde: '#fcd34d', color: '#b45309' },
                ].filter(Boolean).map(b => (
                  <div key={b.t} style={{ background: b.fondo, border: `1px solid ${b.borde}`, borderRadius: '12px', padding: '14px 16px' }}>
                    <div style={{ fontWeight: '700', color: b.color, fontSize: '.88rem' }}>{b.t}<AyudaTermino texto={b.ayuda} /></div>
                    <div style={{ fontSize: '.7rem', color: '#5f6368', margin: '2px 0 10px' }}>Cuenta aparte: no se mezcla con tarjetas ni arbitrajes</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      {[['Total', b.total, '#202124'], ['Recaudado', b.rec, '#1e8e3e'], ['Falta', b.falta, b.falta > 0 ? '#d93025' : '#1e8e3e']].map(([l, v, c]) => (
                        <div key={l}><div style={{ fontSize: '.68rem', color: '#5f6368', fontWeight: '600' }}>{l}</div><div style={{ fontSize: '1rem', fontWeight: '800', color: c }}>{fmt(v)}</div></div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Gastos detalle — lo que se le paga a canchas y árbitros, con PDF para entregarles */}
            {fin.fc.llevar_cuentas && (() => {
              const liq = armarLiquidaciones({ torneo, partidos, canchas, arbitros: arbitrosAdmin })
              const btnPdf = { minHeight: '40px', padding: '7px 14px', background: '#e8f0fe', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#1a73e8', fontSize: '.78rem', fontWeight: '800', whiteSpace: 'nowrap', flexShrink: 0 }
              const fila = { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid #f1f3f4' }
              return (
              <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '14px 16px', marginBottom: '20px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>💸 Lo que pagas por el torneo<AyudaTermino texto="Se calcula con los partidos ya jugados y los precios que pusiste en Precios del torneo. El PDF de cada fila es para entregarlo a quien recibe ese pago." /></div>
                <div style={{ fontSize: '.74rem', color: '#5f6368', lineHeight: 1.45, margin: '2px 0 8px' }}>Descarga el PDF de cada cancha y de los árbitros: trae cada partido con fecha, hora y valor, y el total.</div>
                <div style={fila}>
                  <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                    <div style={{ fontSize: '.84rem', fontWeight: '700', color: '#202124' }}>🧑‍⚖️ Árbitros (escuela)</div>
                    <div style={{ fontSize: '.72rem', color: '#5f6368' }}>{fin.jugados} jugados{fin.ws > 0 ? ` · ${fin.ws} W` : ''}</div>
                  </div>
                  <div style={{ fontWeight: '800', color: '#202124', fontSize: '.95rem' }}>{fmt(fin.gastoArbitros)}</div>
                  <button disabled={liq.arbitros.filas.length === 0} onClick={() => descargarLiquidacionArbitros(liq.arbitros, torneo)}
                    style={{ ...btnPdf, opacity: liq.arbitros.filas.length === 0 ? .5 : 1 }}>📄 PDF</button>
                </div>
                {liq.canchas.map(x => (
                  <div key={x.id} style={fila}>
                    <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                      <div style={{ fontSize: '.84rem', fontWeight: '700', color: '#202124' }}>🏟️ {x.escenario ? `${x.escenario} · ` : ''}{x.nombre}</div>
                      <div style={{ fontSize: '.72rem', color: '#5f6368' }}>{x.jugados} jugados{x.ws > 0 ? ` · ${x.ws} W` : ''}</div>
                      {x.id === 'sin-cancha' && <div style={{ fontSize: '.72rem', color: '#b45309', fontWeight: '600' }}>⚠️ Estos partidos no tienen cancha. Asígnala en la pestaña Partidos para saber a quién pagar.</div>}
                    </div>
                    <div style={{ fontWeight: '800', color: '#202124', fontSize: '.95rem' }}>{fmt(x.total)}</div>
                    <button onClick={() => descargarLiquidacionCancha(x, torneo)} style={btnPdf}>📄 PDF</button>
                  </div>
                ))}
                <div style={{ ...fila, background: '#f8f9fa', borderRadius: '8px', padding: '10px', marginTop: '6px', borderTop: 'none' }}>
                  <div style={{ flex: 1, fontSize: '.82rem', fontWeight: '700', color: '#202124' }}>Total de gastos</div>
                  <div style={{ fontWeight: '800', color: '#d93025', fontSize: '1rem' }}>{fmt(fin.gastos)}</div>
                </div>
                <details style={{ marginTop: '10px' }}>
                  <summary style={{ cursor: 'pointer', fontSize: '.78rem', fontWeight: '700', color: '#1a73e8', minHeight: '36px', display: 'flex', alignItems: 'center' }}>¿Cómo se manejan las cuentas de los equipos?</summary>
                  <div style={{ fontSize: '.76rem', color: '#5f6368', lineHeight: 1.55, paddingTop: '4px' }}>
                    <b>Arbitrajes:</b> se cobran en efectivo en la cancha y se dan por pagados solos al jugarse el partido.<br/>
                    <b>Tarjetas:</b> las registras tú a mano cuando el equipo paga.<br/>
                    <b>Inscripción y W/Multas:</b> cada una lleva su propia cuenta, aparte.<br/>
                    <b>Pagado y Saldo</b> de la tabla de equipos cuentan solo arbitrajes y tarjetas.
                  </div>
                </details>
              </div>
              )
            })()}

            {/* Inscripción POR JUGADOR: cada equipo con los nombres de quienes todavía deben. Un toque en el nombre = ya pagó y se descuenta de la cuenta del equipo. */}
            {fin.filas.some(r => r.modoJugador && r.inscritos > 0) && (() => {
              const filasJug = fin.filas.filter(r => r.modoJugador && r.inscritos > 0)
              const tarifa = filasJug[0]?.tarifaJug || 0
              const ordenadas = [...filasJug].sort(porNombreEquipo)
              const totalDeben = filasJug.reduce((acc, r) => acc + (r.inscritos - r.pagadosJug), 0)
              return (
                <div style={{ marginBottom: '20px' }}>
                  <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '4px' }}>💵 Inscripciones por jugador</div>
                  <div style={{ fontSize: '.76rem', color: '#5f6368', lineHeight: 1.45, marginBottom: '10px' }}>
                    {totalDeben > 0
                      ? <>Toca el <b>nombre del jugador que ya pagó</b>: se marca como pagado y se descuenta de la cuenta de su equipo ({fmt(tarifa)} c/u). Faltan <b style={{ color: '#d93025' }}>{totalDeben}</b> jugador{totalDeben === 1 ? '' : 'es'} por pagar.</>
                      : <>✓ Todos los jugadores inscritos ya pagaron.</>}
                  </div>
                  {tarifa <= 0 && <div style={{ fontSize: '.76rem', color: '#d93025', marginBottom: '8px' }}>Falta configurar la tarifa por jugador (botón de precios, arriba).</div>}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {ordenadas.map(r => {
                      const regs = jugadores.filter(j => j.team_id === r.equipo.id && j.activo !== false).sort((a, b) => (a.players?.name || '').localeCompare(b.players?.name || ''))
                      const migracionLista = regs.length === 0 || 'inscripcion_pagada' in regs[0]
                      const deben = regs.filter(j => j.inscripcion_pagada !== true)
                      const pagaron = regs.filter(j => j.inscripcion_pagada === true)
                      const abierto = !!inscJugPagadosAbierto[r.equipo.id]
                      return (
                        <div key={r.equipo.id} style={{ background: '#fff', border: `1px solid ${deben.length > 0 ? '#f3c2c0' : '#ceead6'}`, borderRadius: '12px', padding: '12px 14px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <div style={{ width: '28px', height: '28px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={r.equipo.logo_url} name={r.equipo.name} size={28}/></div>
                            <div style={{ flex: 1, minWidth: '140px' }}>
                              <div style={{ fontWeight: '700', fontSize: '.88rem', color: '#202124' }}>{r.equipo.name}</div>
                              <div style={{ fontSize: '.72rem', color: '#5f6368' }}>{pagaron.length} de {regs.length} pagaron · lleva {fmt(pagaron.length * tarifa)} de {fmt(regs.length * tarifa)}</div>
                            </div>
                            {deben.length > 0
                              ? <span style={{ fontSize: '.78rem', fontWeight: '800', color: '#d93025', background: '#fce8e6', borderRadius: '10px', padding: '4px 10px' }}>Debe {fmt(deben.length * tarifa)}</span>
                              : <span style={{ fontSize: '.78rem', fontWeight: '800', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '10px', padding: '4px 10px' }}>✓ Al día</span>}
                          </div>
                          {deben.length > 0 && (
                            <>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                                {deben.map(j => (
                                  <button key={j.id} disabled={pagandoInscJug || !migracionLista || tarifa <= 0} onClick={() => pagarInscripcionJugadores(r.equipo, [j])}
                                    title={`Marcar que ${j.players?.name || 'el jugador'} ya pagó ${fmt(tarifa)}`}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#fff7f6', border: '1px solid #f3c2c0', borderRadius: '10px', padding: '9px 12px', minHeight: '40px', fontSize: '.8rem', fontWeight: '700', color: '#202124', cursor: pagandoInscJug ? 'wait' : 'pointer', opacity: (pagandoInscJug || !migracionLista || tarifa <= 0) ? .6 : 1, textAlign: 'left' }}>
                                    <span style={{ color: '#d93025' }}>○</span> {j.players?.name || 'Jugador'}
                                  </button>
                                ))}
                              </div>
                              {deben.length > 1 && migracionLista && tarifa > 0 && (
                                <button disabled={pagandoInscJug} onClick={() => pagarInscripcionJugadores(r.equipo, regs)}
                                  style={{ marginTop: '10px', background: 'none', border: '1px solid #dcc6f7', color: '#6c35de', borderRadius: '8px', padding: '7px 12px', fontSize: '.72rem', fontWeight: '700', cursor: 'pointer' }}>
                                  Marcar a todos como pagados ({deben.length} · {fmt(deben.length * tarifa)})
                                </button>
                              )}
                            </>
                          )}
                          {!migracionLista && <div style={{ fontSize: '.72rem', color: '#d93025', marginTop: '8px' }}>Por ahora no se pueden marcar pagos por jugador: esta opción todavía no está activada en tu cuenta. Avísale al administrador de Golmebol.</div>}
                          {pagaron.length > 0 && (
                            <div style={{ marginTop: '10px' }}>
                              <button onClick={() => setInscJugPagadosAbierto(o => ({ ...o, [r.equipo.id]: !o[r.equipo.id] }))}
                                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '.72rem', fontWeight: '700', color: '#1e8e3e' }}>
                                {abierto ? '▾' : '▸'} Ya pagaron ({pagaron.length})
                              </button>
                              {abierto && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                                  {pagaron.map(j => (
                                    <div key={j.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.78rem' }}>
                                      <span style={{ flex: 1, minWidth: 0, color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>✓ {j.players?.name || 'Jugador'}</span>
                                      <button disabled={pagandoInscJug} onClick={() => deshacerPagoInscripcionJugador(r.equipo, j)}
                                        style={{ background: 'none', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 8px', fontSize: '.66rem', color: '#5f6368', cursor: 'pointer' }}>Deshacer</button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

            {/* Cuentas por equipo */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
              <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem' }}>💳 Cuentas por equipo</div>
              {fin.filas.length > 0 && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button onClick={() => descargarCuentasCSV(fin)} title="Baja las cuentas en un archivo que abre Excel"
                    style={{ minHeight: '38px', padding: '7px 12px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#3c4043', fontSize: '.76rem', fontWeight: '700' }}>⬇️ Descargar (Excel)</button>
                  <button onClick={() => imprimirCuentas(fin)} title="Abre la tabla lista para imprimir o guardar como PDF"
                    style={{ minHeight: '38px', padding: '7px 12px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#3c4043', fontSize: '.76rem', fontWeight: '700' }}>📄 PDF / Imprimir</button>
                </div>
              )}
            </div>
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', boxShadow: '0 1px 3px rgba(0,0,0,.06)', marginBottom: '20px', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
             <div style={{ minWidth: isMobile ? 0 : '940px' }}>
              {!isMobile && <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.3fr 1fr 1fr 1fr 1fr 1fr 230px', padding: '10px 16px', background: '#f8f9fa', borderBottom: '1px solid #e8eaed', fontSize: '.68rem', fontWeight: '700', color: '#5f6368', gap: '4px' }}>
                <div>EQUIPO</div>
                <div style={{ textAlign: 'right' }}>INSCRIP.</div>
                <div style={{ textAlign: 'right' }}>ARBITRAJES<AyudaTermino texto="Lo que se le cobra a cada equipo por el árbitro de sus partidos." /></div>
                <div style={{ textAlign: 'right' }}>W/MULTAS<AyudaTermino texto="Multas por no presentarse (W) y deudas que anotaste a mano." /></div>
                <div style={{ textAlign: 'right' }}>TARJETAS</div>
                <div style={{ textAlign: 'right' }}>PAGADO<AyudaTermino texto="Lo que el equipo ya pagó de tarjetas y arbitrajes." /></div>
                <div style={{ textAlign: 'right' }}>SALDO<AyudaTermino texto="Lo que todavía debe el equipo en tarjetas y arbitrajes, ya descontado lo que pagó. Si es cero, está al día." /></div>
                <div/>
              </div>}
              {fin.filas.map((r, i) => (
                <div key={r.equipo.id} style={{ borderBottom: i < fin.filas.length - 1 ? '1px solid #f1f3f4' : 'none' }}>
                  {(() => { const sePuedeExpandir = r.tarjetasDetalle.length > 0 || r.w > 0 || r.multas > 0 || r.inscripcion > 0 || (r.modoJugador && r.inscritos > 0); return isMobile ? (() => {
                    const llevarM = !!fin.fc.llevar_cuentas
                    const insc = llevarM ? Math.max(r.saldoInscripcion, 0) : 0
                    const mult = llevarM ? Math.max(r.saldoMultas, 0) : 0
                    const tarj = Math.max(r.saldo, 0)
                    const debe = insc + mult + tarj
                    const abrir = tipo => { setPagoForm({ tipo, monto: '', concepto: '' }); setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle }) }
                    const btn = { flex: '1 1 0', minHeight: '44px', borderRadius: '8px', cursor: 'pointer', fontSize: '.8rem', fontWeight: '700', whiteSpace: 'nowrap' }
                    return (
                    <div style={{ padding: '12px 14px' }}>
                      <div onClick={() => sePuedeExpandir && setEquipoFinAbierto(equipoFinAbierto === r.equipo.id ? null : r.equipo.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: sePuedeExpandir ? 'pointer' : 'default', minHeight: '44px' }}>
                        <div style={{ width: '30px', height: '30px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={r.equipo.logo_url} name={r.equipo.name} size={30}/></div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '.9rem', fontWeight: '700', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.equipo.name}</div>
                          {sePuedeExpandir && <div style={{ fontSize: '.68rem', color: '#9aa0a6' }}>{equipoFinAbierto === r.equipo.id ? 'Toca para cerrar el detalle' : 'Toca para ver el detalle'}</div>}
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontSize: '.64rem', fontWeight: '700', color: '#5f6368' }}>{debe > 0 ? 'DEBE' : ''}</div>
                          <div style={{ fontSize: '1.05rem', fontWeight: '800', color: debe > 0 ? '#d93025' : '#1e8e3e' }}>{debe > 0 ? fmt(debe) : '✓ Al día'}</div>
                        </div>
                        {sePuedeExpandir && <ChevronDown size={16} color="#9aa0a6" style={{ transform: equipoFinAbierto === r.equipo.id ? 'rotate(180deg)' : 'none', flexShrink: 0 }}/>}
                      </div>
                      {debe > 0 && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '4px 0 8px 40px' }}>
                          {insc > 0 && <span style={{ fontSize: '.72rem', background: '#fce8e6', color: '#d93025', borderRadius: '999px', padding: '3px 10px', fontWeight: '600' }}>📝 Inscripción {fmt(insc)}</span>}
                          {mult > 0 && <span style={{ fontSize: '.72rem', background: '#fef3c7', color: '#b45309', borderRadius: '999px', padding: '3px 10px', fontWeight: '600' }}>{etiquetaCuentaMultas(r)} {fmt(mult)}</span>}
                          {tarj > 0 && <span style={{ fontSize: '.72rem', background: '#fce8e6', color: '#d93025', borderRadius: '999px', padding: '3px 10px', fontWeight: '600' }}>💳 Tarjetas {fmt(tarj)}</span>}
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: '6px', marginTop: debe > 0 ? 0 : '6px' }}>
                        <button onClick={() => abrir('pago_tarjetas')} style={{ ...btn, background: '#1a73e8', border: 'none', color: '#fff' }}>💵 Pago</button>
                        <button onClick={() => abrir('cargo_manual')} style={{ ...btn, background: '#fff', border: '1px solid #fad2cf', color: '#d93025' }}>➖ Deuda</button>
                        <button onClick={() => abrir('abono_inscripcion')} style={{ ...btn, background: '#f2ebfd', border: '1px solid #dcc6f7', color: '#6c35de' }}>📝 Abono</button>
                      </div>
                    </div>
                    )
                  })() : (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.3fr 1fr 1fr 1fr 1fr 1fr 230px', padding: '10px 16px', alignItems: 'center', gap: '4px', cursor: sePuedeExpandir ? 'pointer' : 'default' }}
                    onClick={() => sePuedeExpandir && setEquipoFinAbierto(equipoFinAbierto === r.equipo.id ? null : r.equipo.id)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <div style={{ width: '24px', height: '24px', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}><TeamLogo logo_url={r.equipo.logo_url} name={r.equipo.name} size={24}/></div>
                      <span style={{ fontSize: '.8rem', fontWeight: '600', color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.equipo.name}</span>
                      {sePuedeExpandir && <ChevronDown size={13} color="#9aa0a6" style={{ transform: equipoFinAbierto === r.equipo.id ? 'rotate(180deg)' : 'none', flexShrink: 0 }}/>}
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '.78rem', fontWeight: r.saldoInscripcion > 0 ? '700' : '400', color: !fin.fc.llevar_cuentas ? '#5f6368' : r.saldoInscripcion > 0 ? '#d93025' : '#1e8e3e' }}
                      title="Independiente de arbitrajes, W, multas y tarjetas — se abona aparte con el botón 📝 Abono. Clic en el equipo para ver el historial.">
                      {fin.fc.llevar_cuentas ? (r.inscripcion <= 0 ? '—' : r.saldoInscripcion > 0 ? fmt(r.saldoInscripcion) : '✓ Al día') : '—'}
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '.78rem', color: '#5f6368' }} title="Se paga en efectivo en la cancha — se da por pagado automáticamente al jugarse el partido">{fin.fc.llevar_cuentas ? (r.arbitrajes > 0 ? <>{fmt(r.arbitrajes)} <span style={{ color: '#1e8e3e' }}>✓</span></> : fmt(r.arbitrajes)) : '—'}</div>
                    <div style={{ textAlign: 'right', fontSize: '.78rem', fontWeight: r.saldoMultas > 0 ? '700' : '400', color: !fin.fc.llevar_cuentas ? '#5f6368' : r.saldoMultas > 0 ? '#b45309' : '#1e8e3e' }}
                      title={(r.deudas > 0 ? `Incluye ${fmt(r.deudas)} en deudas anotadas a mano — ` : '') + 'Cuenta aparte: no suma ni resta con arbitrajes, tarjetas ni inscripción. Clic en el equipo para ver el historial.'}>
                      {fin.fc.llevar_cuentas ? (r.cargosMultas <= 0 ? '—' : r.saldoMultas > 0 ? fmt(r.saldoMultas) : '✓ Al día') : '—'}
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '.78rem', fontWeight: '700', color: r.saldoTarjetas > 0 ? '#d93025' : '#1e8e3e' }}>{fmt(r.tarjetas)}</div>
                    <div style={{ textAlign: 'right', fontSize: '.78rem', color: '#1e8e3e' }}>{fmt(r.pagado)}</div>
                    <div style={{ textAlign: 'right', fontSize: '.82rem', fontWeight: '800', color: r.saldo > 0 ? '#d93025' : '#1e8e3e' }}>{fmt(r.saldo)}</div>
                    <div style={{ textAlign: 'right', display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end', alignContent: 'center' }}>
                      <button onClick={e => { e.stopPropagation(); setPagoForm({ tipo: 'pago_tarjetas', monto: '', concepto: '' }); setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle }) }}
                        style={{ background: '#1a73e8', border: 'none', borderRadius: '6px', padding: '5px 7px', cursor: 'pointer', color: '#fff', fontSize: '.68rem', fontWeight: '600', whiteSpace: 'nowrap' }}>
                        💵 Pago
                      </button>
                      <button onClick={e => { e.stopPropagation(); setPagoForm({ tipo: 'cargo_manual', monto: '', concepto: '' }); setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle }) }}
                        title="Anotar una deuda del equipo (ej: quedó debiendo arbitraje)"
                        style={{ background: '#fff', border: '1px solid #fad2cf', borderRadius: '6px', padding: '5px 7px', cursor: 'pointer', color: '#d93025', fontSize: '.68rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                        ➖ Deuda
                      </button>
                      <button onClick={e => { e.stopPropagation(); setPagoForm({ tipo: 'abono_inscripcion', monto: '', concepto: '' }); setTarjetasAPagar([]); setPagoModal({ ...r.equipo, tarjetasDetalle: r.tarjetasDetalle }) }}
                        title="Registrar un abono a inscripción — independiente de tarjetas, arbitrajes, W y multas"
                        style={{ background: '#f2ebfd', border: '1px solid #dcc6f7', borderRadius: '6px', padding: '5px 7px', cursor: 'pointer', color: '#6c35de', fontSize: '.68rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                        📝 Abono
                      </button>
                    </div>
                  </div>
                  )})()}
                  {equipoFinAbierto === r.equipo.id && r.modoJugador && r.inscritos > 0 && (() => {
                    const regs = jugadores.filter(j => j.team_id === r.equipo.id && j.activo !== false).sort((a, b) => (a.players?.name || '').localeCompare(b.players?.name || ''))
                    const migracionLista = regs.length === 0 || 'inscripcion_pagada' in regs[0]
                    const pendientes = regs.filter(j => j.inscripcion_pagada !== true)
                    const sueltos = movimientos.filter(m => m.team_id === r.equipo.id && m.tipo === 'abono_inscripcion' && !m.player_id)
                    const totalSueltos = sueltos.reduce((a, m) => a + (m.monto || 0), 0)
                    return (
                    <div style={{ padding: '8px 16px 12px 48px', background: '#fafafa', borderBottom: '1px solid #e8eaed' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                        <div style={{ fontSize: '.65rem', fontWeight: '700', color: '#9aa0a6', flex: 1, minWidth: '180px' }}>
                          INSCRIPCIÓN POR JUGADOR — {r.pagadosJug} de {r.inscritos} pagaron · {fmt(r.tarifaJug)} c/u
                        </div>
                        {pendientes.length > 0 && migracionLista && r.tarifaJug > 0 && (
                          <button disabled={pagandoInscJug} onClick={() => pagarInscripcionJugadores(r.equipo, regs)}
                            style={{ background: '#6c35de', color: '#fff', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '.72rem', fontWeight: '700', cursor: pagandoInscJug ? 'wait' : 'pointer', opacity: pagandoInscJug ? .6 : 1 }}>
                            💵 Pagar todos los pendientes ({pendientes.length} · {fmt(pendientes.length * r.tarifaJug)})
                          </button>
                        )}
                      </div>
                      {r.tarifaJug <= 0 && <div style={{ fontSize: '.72rem', color: '#d93025', marginBottom: '6px' }}>Falta configurar la tarifa por jugador (botón de precios, arriba).</div>}
                      {!migracionLista && <div style={{ fontSize: '.72rem', color: '#d93025', marginBottom: '6px' }}>Por ahora no se pueden marcar pagos por jugador: esta opción todavía no está activada en tu cuenta. Avísale al administrador de Golmebol.</div>}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {regs.map(j => {
                          const pago = j.inscripcion_pagada === true
                          return (
                            <div key={j.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.78rem' }}>
                              <span style={{ flex: 1, minWidth: 0, color: '#202124', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.players?.name || 'Jugador'}</span>
                              {pago ? (
                                <>
                                  <span style={{ fontSize: '.7rem', fontWeight: '700', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '10px', padding: '2px 9px' }}>✓ Pagó {fmt(r.tarifaJug)}</span>
                                  <button disabled={pagandoInscJug} onClick={() => deshacerPagoInscripcionJugador(r.equipo, j)}
                                    style={{ background: 'none', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 8px', fontSize: '.66rem', color: '#5f6368', cursor: 'pointer' }}>Deshacer</button>
                                </>
                              ) : (
                                <>
                                  <span style={{ fontSize: '.7rem', fontWeight: '700', color: '#d93025', background: '#fce8e6', borderRadius: '10px', padding: '2px 9px' }}>Debe {fmt(r.tarifaJug)}</span>
                                  <button disabled={pagandoInscJug || !migracionLista || r.tarifaJug <= 0} onClick={() => pagarInscripcionJugadores(r.equipo, [j])}
                                    style={{ background: '#6c35de', color: '#fff', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '.7rem', fontWeight: '700', cursor: 'pointer', opacity: (pagandoInscJug || !migracionLista || r.tarifaJug <= 0) ? .5 : 1 }}>💵 Pagó</button>
                                </>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      {totalSueltos > 0 && (
                        <div style={{ marginTop: '8px', fontSize: '.7rem', color: '#5f6368', lineHeight: 1.4 }}>
                          Abonos sueltos del equipo: <b style={{ color: '#6c35de' }}>{fmt(totalSueltos)}</b> (bajan la deuda del equipo, pero no desbloquean jugadores: hay que marcar a cada uno).
                        </div>
                      )}
                    </div>
                    )
                  })()}
                  {equipoFinAbierto === r.equipo.id && !r.modoJugador && r.inscripcion > 0 && (() => {
                    const historialInscripcion = movimientos.filter(m => m.team_id === r.equipo.id && m.tipo === 'abono_inscripcion').sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
                    return (
                    <div style={{ padding: '8px 16px 12px 48px', background: '#fafafa', borderBottom: (r.w > 0 || r.multas > 0 || r.tarjetasDetalle.length > 0) ? '1px solid #e8eaed' : 'none' }}>
                      <div style={{ fontSize: '.65rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '6px' }}>
                        INSCRIPCIÓN — {fmt(r.pagosInscripcion)} de {fmt(r.inscripcion)} abonado{r.saldoInscripcion > 0 ? ` · falta ${fmt(r.saldoInscripcion)}` : ' · ✓ al día'}
                      </div>
                      {historialInscripcion.length === 0 ? (
                        <div style={{ fontSize: '.72rem', color: '#9aa0a6' }}>Sin abonos registrados todavía</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {historialInscripcion.map(mv => (
                            <div key={mv.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.75rem', color: '#5f6368' }}>
                              <span style={{ flexShrink: 0, color: '#9aa0a6' }}>{new Date(mv.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })}</span>
                              <span style={{ flex: 1, color: '#202124' }}>{mv.concepto || 'Abono a inscripción'}</span>
                              <span style={{ fontWeight: '700', color: '#6c35de' }}>{fmt(mv.monto)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    )
                  })()}
                  {equipoFinAbierto === r.equipo.id && (r.w > 0 || r.multas > 0) && (() => {
                    // Lo ya pagado (r.pagosMultas, cuenta única de W/multas/deudas)
                    // se descuenta primero del cobro por W y lo que sobra de la
                    // multa — así, en cuanto se registra el pago, cada línea deja
                    // de mostrarse como pendiente en vez de seguir ofreciendo
                    // cobrar lo mismo otra vez.
                    const restanteW = Math.max(0, r.w - r.pagosMultas)
                    const restanteMulta = Math.max(0, r.multas - Math.max(0, r.pagosMultas - r.w))
                    return (
                    <div style={{ padding: '8px 16px 12px 48px', background: '#fafafa', borderBottom: r.tarjetasDetalle.length > 0 ? '1px solid #e8eaed' : 'none' }}>
                      <div style={{ fontSize: '.65rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '6px' }}>CARGOS DE PARTIDOS EN W</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {r.w > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.75rem', color: '#5f6368' }}>
                            <span style={{ flex: 1, color: '#202124' }}>🏆 Cobro por ganar W</span>
                            <span style={{ fontWeight: '700', color: '#d93025' }}>{fmt(r.w)}</span>
                            {restanteW <= 0 ? (
                              <span style={{ color: '#1e8e3e', fontSize: '.68rem', fontWeight: '700' }}>✓ Pagado</span>
                            ) : (
                              <button onClick={() => abrirPagoRapido(r.equipo, r.tarjetasDetalle, restanteW, 'Pago de W')}
                                style={{ background: '#1a73e8', border: 'none', borderRadius: '6px', padding: '3px 8px', cursor: 'pointer', color: '#fff', fontSize: '.68rem', fontWeight: '700' }}>
                                💵 Ya pagó {fmt(restanteW)}
                              </button>
                            )}
                          </div>
                        )}
                        {r.multas > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.75rem', color: '#5f6368' }}>
                            <span style={{ flex: 1, color: '#202124' }}>⛔ Multa por no presentarse</span>
                            <span style={{ fontWeight: '700', color: '#d93025' }}>{fmt(r.multas)}</span>
                            {restanteMulta <= 0 ? (
                              <span style={{ color: '#1e8e3e', fontSize: '.68rem', fontWeight: '700' }}>✓ Pagado</span>
                            ) : (
                              <button onClick={() => abrirPagoRapido(r.equipo, r.tarjetasDetalle, restanteMulta, 'Pago de multa')}
                                style={{ background: '#1a73e8', border: 'none', borderRadius: '6px', padding: '3px 8px', cursor: 'pointer', color: '#fff', fontSize: '.68rem', fontWeight: '700' }}>
                                💵 Ya pagó {fmt(restanteMulta)}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {(() => {
                        const historialMultas = movimientos.filter(m => m.team_id === r.equipo.id && m.tipo === 'pago_cargos').sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
                        if (historialMultas.length === 0) return null
                        return (
                          <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #e8eaed' }}>
                            <div style={{ fontSize: '.62rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '4px' }}>HISTORIAL DE PAGOS</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              {historialMultas.map(mv => (
                                <div key={mv.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.72rem', color: '#5f6368' }}>
                                  <span style={{ flexShrink: 0, color: '#9aa0a6' }}>{new Date(mv.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })}</span>
                                  <span style={{ flex: 1, color: '#202124' }}>{mv.concepto || 'Pago de W/multa'}</span>
                                  <span style={{ fontWeight: '700', color: '#b45309' }}>{fmt(mv.monto)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      })()}
                    </div>
                    )
                  })()}
                  {equipoFinAbierto === r.equipo.id && r.tarjetasDetalle.length > 0 && (
                    <div style={{ padding: '8px 16px 12px 48px', background: '#fafafa' }}>
                      <div style={{ fontSize: '.65rem', fontWeight: '700', color: '#9aa0a6', marginBottom: '6px' }}>TARJETAS POR JUGADOR</div>
                      {r.tarjetasDetalle.map(j => {
                        const pend = (j.player_id && pendientesTarjetas[j.player_id]) || { am: 0, az: 0, rj: 0 }
                        return (
                        <div key={j.player_id || j.nombre} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '.75rem', color: '#5f6368', padding: '3px 0', flexWrap: 'wrap' }}>
                          <span style={{ flex: 1, color: '#202124', minWidth: '90px' }}>{j.nombre}</span>
                          {j.am > 0 && <span>🟨 ×{j.am}</span>}
                          {j.az > 0 && <span>🟦 ×{j.az}</span>}
                          {j.rj > 0 && <span>🟥 ×{j.rj}</span>}
                          <span style={{ fontWeight: '700', color: '#d93025' }}>{fmt(j.valor)}</span>
                          {j.player_id && (pend.am > 0 || pend.az > 0 || pend.rj > 0) && (
                            <button onClick={() => abrirPagoJugador(r.equipo, j)} title="Registrar el pago de este jugador con el monto ya calculado"
                              style={{ background: '#1a73e8', border: 'none', borderRadius: '6px', padding: '3px 8px', cursor: 'pointer', color: '#fff', fontSize: '.68rem', fontWeight: '700' }}>
                              💵 Cobrar {fmt(j.valor)}
                            </button>
                          )}
                          {j.player_id && pend.am > 0 && (
                            <button onClick={() => handlePagarTarjetaJugador(j.player_id, 'am', j.nombre)} title="Marcar tarjetas amarillas como pagadas (quita la advertencia en la planilla)"
                              style={{ background: '#fff8e1', border: '1px solid #f9d874', borderRadius: '6px', padding: '3px 7px', cursor: 'pointer', color: '#8a6d00', fontSize: '.68rem', fontWeight: '700' }}>
                              ✓ Pagar 🟨
                            </button>
                          )}
                          {j.player_id && pend.az > 0 && (
                            <button onClick={() => handlePagarTarjetaJugador(j.player_id, 'az', j.nombre)} title="Marcar tarjetas azules como pagadas (quita la advertencia en la planilla)"
                              style={{ background: '#e8f0fe', border: '1px solid #aac4f7', borderRadius: '6px', padding: '3px 7px', cursor: 'pointer', color: '#1a4fa0', fontSize: '.68rem', fontWeight: '700' }}>
                              ✓ Pagar 🟦
                            </button>
                          )}
                          {j.player_id && pend.rj > 0 && (
                            <button onClick={() => handlePagarTarjetaJugador(j.player_id, 'rj', j.nombre)} title="Marcar tarjetas rojas como pagadas (quita la advertencia en la planilla)"
                              style={{ background: '#fce8e6', border: '1px solid #f3aca4', borderRadius: '6px', padding: '3px 7px', cursor: 'pointer', color: '#a30000', fontSize: '.68rem', fontWeight: '700' }}>
                              ✓ Pagar 🟥
                            </button>
                          )}
                          {j.player_id && pend.am === 0 && pend.az === 0 && pend.rj === 0 && (j.am + j.az + j.rj) > 0 && (
                            <span style={{ color: '#1e8e3e', fontSize: '.68rem', fontWeight: '700' }}>✓ Al día</span>
                          )}
                        </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
              {fin.filas.length === 0 && <div style={{ padding: '32px', textAlign: 'center', color: '#9aa0a6', fontSize: '.875rem' }}>Sin equipos en el torneo</div>}
             </div>
            </div>

            {/* Deudas personales — inscripción sin pagar (x2), repartida entre
                jugadores. Se generan MANUALMENTE con el botón "🚫 Pasar deuda a jugadores" de
                cada equipo, arriba en "Cuentas por equipo" — ya no se crean
                solas al guardar los logros del torneo. Es lo único que sigue
                al jugador a próximos torneos de Golmebol — las
                tarjetas sin pagar no bloquean nada. */}
            {(() => {
              const deudasPersonales = movimientos.filter(m => m.tipo === 'deuda_personal' && !m.pagado)
              if (deudasPersonales.length === 0) return null
              return (
                <div style={{ marginBottom: '20px' }}>
                  <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '10px' }}>🚫 Deudas personales pendientes ({deudasPersonales.length})</div>
                  <div style={{ background: '#fff', border: '1px solid #fad2cf', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                    <div style={{ padding: '10px 16px', background: '#fce8e6', fontSize: '.72rem', color: '#a30000' }}>
                      Bloquean la inscripción del jugador en próximos torneos de Golmebol, hasta que se marquen pagadas.
                    </div>
                    {deudasPersonales.map((mv, i) => (
                      <div key={mv.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 16px', borderBottom: i < deudasPersonales.length - 1 ? '1px solid #f1f3f4' : 'none' }}>
                        <span style={{ flex: 1, fontSize: '.8rem', color: '#202124', fontWeight: '600' }}>{mv.players?.name || 'Jugador'} <span style={{ fontWeight: '400', color: '#5f6368' }}>· {mv.teams?.name || ''}</span></span>
                        <span style={{ fontSize: '.75rem', color: '#5f6368' }}>{mv.concepto}</span>
                        <span style={{ fontSize: '.85rem', fontWeight: '800', color: '#d93025' }}>{fmt(mv.monto)}</span>
                        <button onClick={() => handleMarcarDeudaPersonalPagada(mv)}
                          style={{ background: '#1e8e3e', border: 'none', borderRadius: '6px', padding: '5px 10px', cursor: 'pointer', color: '#fff', fontSize: '.7rem', fontWeight: '700' }}>
                          ✓ Marcar pagada
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}

            </>
            )}

            {/* Movimientos registrados (pagos y deudas) */}
            <div style={{ fontWeight: '600', color: '#202124', fontSize: '.9rem', marginBottom: '10px' }}>🧾 Movimientos registrados</div>
            <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
                         {pagosRegistrados.length === 0 ? (
                <div style={{ padding: '28px', textAlign: 'center', color: '#9aa0a6', fontSize: '.8rem' }}>Aún no hay movimientos — usa los botones 💵 Pago, ➖ Deuda o 📝 Abono de cada equipo</div>
              ) : pagosRegistrados.map((mv, i) => {
                const editando = editandoMov?.id === mv.id
                return (
                <div key={mv.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 16px', borderBottom: i < pagosRegistrados.length - 1 ? '1px solid #f1f3f4' : 'none', opacity: mv.tipo === 'cargo_manual' && mv.pagado && !editando ? .55 : 1, background: editando ? '#f8f9fa' : 'transparent' }}>
                  <span style={{ fontSize: '.75rem', color: '#9aa0a6', flexShrink: 0 }}>{new Date(mv.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })}</span>
                  {editando ? (
                    <>
                      <span style={{ flexShrink: 0, fontSize: '.8rem', color: '#202124', fontWeight: '500' }}>{mv.teams?.name || '—'} ·</span>
                      <input value={editandoMov.concepto} onChange={e => setEditandoMov(f => ({ ...f, concepto: e.target.value }))}
                        placeholder="Concepto" style={{ flex: 1, minWidth: '80px', border: '1.5px solid #dadce0', borderRadius: '6px', padding: '5px 8px', fontSize: '.78rem' }}/>
                      <input type="text" inputMode="numeric" value={formatMiles(editandoMov.monto)} onChange={e => setEditandoMov(f => ({ ...f, monto: soloDigitos(e.target.value) }))}
                        style={{ width: '100px', border: '1.5px solid #dadce0', borderRadius: '6px', padding: '5px 8px', fontSize: '.78rem', fontWeight: '700', textAlign: 'right' }}/>
                      <button onClick={handleGuardarEdicionMov} disabled={guardandoEdicionMov}
                        style={{ background: guardandoEdicionMov ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '6px', padding: '4px 9px', cursor: guardandoEdicionMov ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.7rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                        ✓ Guardar
                      </button>
                      <button onClick={() => setEditandoMov(null)} style={{ background: 'none', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 6px', cursor: 'pointer', color: '#5f6368', display: 'flex' }}><X size={12}/></button>
                    </>
                  ) : (
                    <>
                      <span style={{ flex: 1, fontSize: '.8rem', color: '#202124', fontWeight: '500' }}>{mv.teams?.name || '—'} · {mv.concepto || (mv.tipo === 'cargo_manual' ? 'Deuda anotada' : mv.tipo === 'pago_tarjetas' ? 'Pago de tarjetas' : mv.tipo === 'abono_inscripcion' ? 'Abono a inscripción' : 'Pago de W/multa')}</span>
                      <span style={{ fontSize: '.68rem', color: mv.tipo === 'cargo_manual' ? '#d93025' : mv.tipo === 'pago_tarjetas' ? '#e8710a' : mv.tipo === 'abono_inscripcion' ? '#6c35de' : '#b45309', background: mv.tipo === 'cargo_manual' ? '#fce8e6' : mv.tipo === 'pago_tarjetas' ? '#fff4e5' : mv.tipo === 'abono_inscripcion' ? '#f2ebfd' : '#fef3c7', borderRadius: '10px', padding: '2px 8px' }}>{mv.tipo === 'cargo_manual' ? 'Deuda' : mv.tipo === 'pago_tarjetas' ? 'Tarjetas' : mv.tipo === 'abono_inscripcion' ? 'Inscripción' : 'W/Multas'}</span>
                      {mv.tipo === 'cargo_manual' && mv.pagado && (
                        <span style={{ fontSize: '.68rem', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '10px', padding: '2px 8px', fontWeight: '700' }}>✓ Pagada</span>
                      )}
                      <span style={{ fontSize: '.85rem', fontWeight: '800', color: mv.tipo === 'cargo_manual' && !mv.pagado ? '#d93025' : '#1e8e3e', textDecoration: mv.tipo === 'cargo_manual' && mv.pagado ? 'line-through' : 'none' }}>{mv.tipo === 'cargo_manual' ? '−' : ''}{fmt(mv.monto)}</span>
                      {mv.tipo === 'cargo_manual' && !mv.pagado && (
                        <button onClick={() => handleMarcarCargoPagado(mv)} title="Marcar esta deuda como pagada (ej: ya pagó el arbitraje o la multa que le habían anotado)"
                          style={{ background: '#1e8e3e', border: 'none', borderRadius: '6px', padding: '4px 9px', cursor: 'pointer', color: '#fff', fontSize: '.7rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                          ✓ Ya pagó
                        </button>
                      )}
                      <button onClick={() => iniciarEdicionMov(mv)} title="Corregir el monto o el concepto de este movimiento"
                        style={{ background: 'none', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 6px', cursor: 'pointer', color: '#5f6368', display: 'flex' }}><Pencil size={12}/></button>
                      <button onClick={() => handleEliminarPago(mv)} style={{ background: 'none', border: '1px solid #fad2cf', borderRadius: '6px', padding: '3px 6px', cursor: 'pointer', color: '#d93025', display: 'flex' }}><X size={12}/></button>
                    </>
                  )}
                </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── TAB PERSONALIZACIÓN ── */}
      {tab === 'personalizacion' && (
        <div>
          {/* Marca */}
          <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '16px 20px', marginBottom: '16px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '16px' }}>
              <div>
                <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem', marginBottom: '4px' }}>🎨 Marca</div>
                <div style={{ fontSize: '.72rem', color: '#9aa0a6' }}>Colores, dominio, logo y favicon de este torneo</div>
              </div>
              <a
                href={`/t/${id}`}
                target="_blank"
                rel="noreferrer"
                title="Abre /t/{id} en otra pestaña: la página tal cual la ve el público, con colores, logo y sponsors ya aplicados (aunque el dominio personalizado aún no esté vinculado)"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0, padding: '8px 12px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', color: '#1a73e8', fontSize: '.78rem', fontWeight: '600', textDecoration: 'none', whiteSpace: 'nowrap' }}
              >
                <ExternalLink size={14}/> Ver página pública
              </a>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              {/* Logo — mismo campo que el botón cámara del encabezado */}
              <div>
                <label style={labelStyle}>Logo del torneo</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '56px', height: '56px', borderRadius: '10px', background: '#e8f0fe', border: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                    {formMarca.logo_url || torneo.logo_url
                      ? <img src={formMarca.logo_url || torneo.logo_url} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }}/>
                      : <Trophy size={22} color="#1a73e8"/>}
                  </div>
                  <div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '.75rem', color: '#1a73e8', border: '1px solid #1a73e8', borderRadius: '6px', padding: '6px 12px', cursor: 'pointer' }}>
                      <Upload size={12}/> {uploadingLogoMarca ? 'Subiendo...' : 'Subir logo'}
                      <input type="file" accept="image/*" style={{ display: 'none' }} disabled={uploadingLogoMarca}
                        onChange={e => { handleUploadLogoMarca(e.target.files[0]); e.target.value = '' }}/>
                    </label>
                    {(formMarca.logo_url || torneo.logo_url) && (
                      <button onClick={handleQuitarFondoLogoTorneo} disabled={uploadingLogoMarca}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '6px', fontSize: '.75rem', color: '#6c35de', background: '#fff', border: '1px solid #6c35de', borderRadius: '6px', padding: '6px 12px', cursor: uploadingLogoMarca ? 'default' : 'pointer', opacity: uploadingLogoMarca ? .6 : 1 }}>
                        ✨ Quitar fondo
                      </button>
                    )}
                    {(formMarca.logo_url || torneo.logo_url) && tieneOriginalLogoTorneo && (
                      <button onClick={handleVolverOriginalLogoTorneo} disabled={uploadingLogoMarca}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '6px', fontSize: '.75rem', color: '#5f6368', background: '#fff', border: '1px solid #9aa0a6', borderRadius: '6px', padding: '6px 12px', cursor: uploadingLogoMarca ? 'default' : 'pointer', opacity: uploadingLogoMarca ? .6 : 1 }}>
                        ↩️ Volver al original
                      </button>
                    )}
                    <div style={{ fontSize: '.65rem', color: '#9aa0a6', marginTop: '4px' }}>También desde el encabezado ↑</div>
                  </div>
                </div>
              </div>

            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              <div>
                <label style={labelStyle}>Color primario</label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="color"
                    value={hexValido(formMarca.color_primario, '#1a73e8')}
                    onChange={e => setFormMarca(f => ({ ...f, color_primario: e.target.value }))}
                    style={{ width: '44px', height: '38px', border: '1px solid #dadce0', borderRadius: '8px', padding: '2px', background: '#fff', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <input
                    value={formMarca.color_primario}
                    onChange={e => setFormMarca(f => ({ ...f, color_primario: e.target.value }))}
                    onBlur={e => setFormMarca(f => ({ ...f, color_primario: hexValido(e.target.value, f.color_primario || '#1a73e8') }))}
                    style={inputStyle}
                    placeholder="#1a73e8"
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Color secundario</label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="color"
                    value={hexValido(formMarca.color_secundario, '#202124')}
                    onChange={e => setFormMarca(f => ({ ...f, color_secundario: e.target.value }))}
                    style={{ width: '44px', height: '38px', border: '1px solid #dadce0', borderRadius: '8px', padding: '2px', background: '#fff', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <input
                    value={formMarca.color_secundario}
                    onChange={e => setFormMarca(f => ({ ...f, color_secundario: e.target.value }))}
                    onBlur={e => setFormMarca(f => ({ ...f, color_secundario: hexValido(e.target.value, f.color_secundario || '#202124') }))}
                    style={inputStyle}
                    placeholder="#202124"
                  />
                </div>
              </div>
            </div>

            <button type="button" onClick={() => setVerAvanzadoMarca(v => !v)} aria-expanded={verAvanzadoMarca}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 14px', marginBottom: '16px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', cursor: 'pointer', minHeight: '46px' }}>
              <span style={{ display: 'block', fontSize: '.85rem', fontWeight: '700', color: '#202124' }}>Opciones avanzadas {verAvanzadoMarca ? '▴' : '▾'}</span>
              <span style={{ display: 'block', fontSize: '.72rem', color: '#5f6368', marginTop: '2px' }}>Dominio propio{formMarca.custom_domain ? ` (${formMarca.custom_domain})` : ''} · favicon</span>
            </button>
            {verAvanzadoMarca && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={labelStyle}>Dominio personalizado</label>
                <input
                  value={formMarca.custom_domain}
                  onChange={e => setFormMarca(f => ({ ...f, custom_domain: e.target.value }))}
                  style={inputStyle}
                  placeholder="miclub.com"
                />
                <div style={{ fontSize: '.68rem', color: '#9aa0a6', marginTop: '4px' }}>
                  Ej: miclub.com — después hay que configurar el DNS aparte
                </div>
              </div>

              {/* Favicon */}
              <div>
                <label style={labelStyle}>Favicon</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '56px', height: '56px', borderRadius: '10px', background: '#f8f9fa', border: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                    {formMarca.favicon_url
                      ? <img src={formMarca.favicon_url} alt="favicon" style={{ width: '32px', height: '32px', objectFit: 'contain' }}/>
                      : <ImageIcon size={20} color="#9aa0a6"/>}
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '.75rem', color: '#1a73e8', border: '1px solid #1a73e8', borderRadius: '6px', padding: '6px 12px', cursor: 'pointer' }}>
                    <Upload size={12}/> {uploadingFavicon ? 'Subiendo...' : 'Subir favicon'}
                    <input type="file" accept="image/*" style={{ display: 'none' }} disabled={uploadingFavicon}
                      onChange={e => { handleUploadFavicon(e.target.files[0]); e.target.value = '' }}/>
                  </label>
                </div>
              </div>
              </div>
            )}

            <button onClick={handleGuardarMarca} disabled={guardandoMarca}
              style={{ padding: '10px 22px', background: guardandoMarca ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: guardandoMarca ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
              {guardandoMarca ? 'Guardando...' : '✓ Guardar marca'}
            </button>
          </div>

          {/* Patrocinadores del torneo */}
          <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '12px', padding: '16px 20px', boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
              <div>
                <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>🤝 Patrocinadores del torneo</div>
                <div style={{ fontSize: '.72rem', color: '#9aa0a6', marginTop: '2px' }}>Aparecen en la página pública — distinto de los sponsors de tarjetas de jugador</div>
              </div>
              <button onClick={handleAgregarSponsor}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '600' }}>
                <Plus size={14}/> Agregar patrocinador
              </button>
            </div>

            {loadingSponsors ? (
              <div style={{ textAlign: 'center', color: '#9aa0a6', padding: '32px', fontSize: '.875rem' }}>Cargando...</div>
            ) : torneoSponsors.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#9aa0a6', padding: '28px', fontSize: '.8rem', background: '#f8f9fa', borderRadius: '10px' }}>
                Todavía no hay patrocinadores — agrega el primero
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {torneoSponsors.map(sponsor => (
                  <div key={sponsor.id} style={{ border: '1px solid #e8eaed', borderRadius: '10px', padding: '14px', background: '#fafafa' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '14px', alignItems: 'start' }}>
                      <div>
                        <div style={{ width: '100px', height: '60px', background: '#fff', borderRadius: '8px', border: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: '8px' }}>
                          {sponsor.logo_url
                            ? <img src={sponsor.logo_url} alt={sponsor.nombre || 'sponsor'} style={{ maxWidth: '90px', maxHeight: '52px', objectFit: 'contain' }}/>
                            : <span style={{ fontSize: '.7rem', color: '#9aa0a6' }}>Sin logo</span>}
                        </div>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '.72rem', color: '#1a73e8', border: '1px solid #1a73e8', borderRadius: '6px', padding: '4px 10px', cursor: 'pointer' }}>
                          <Upload size={11}/> {uploadingSponsorId === sponsor.id ? 'Subiendo...' : 'Logo'}
                          <input type="file" accept="image/*" style={{ display: 'none' }} disabled={uploadingSponsorId === sponsor.id}
                            onChange={e => { handleSponsorLogo(sponsor, e.target.files[0]); e.target.value = '' }}/>
                        </label>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
                        <div>
                          <label style={labelStyle}>Nombre</label>
                          <input
                            value={sponsor.nombre || ''}
                            onChange={e => updateSponsorLocal(sponsor.id, 'nombre', e.target.value)}
                            onBlur={e => saveSponsorField(sponsor, 'nombre', e.target.value)}
                            style={inputStyle}
                            placeholder="Nombre del patrocinador"
                          />
                        </div>
                        <div>
                          <label style={labelStyle}>Link</label>
                          <input
                            value={sponsor.link || ''}
                            onChange={e => updateSponsorLocal(sponsor.id, 'link', e.target.value)}
                            onBlur={e => saveSponsorField(sponsor, 'link', e.target.value || null)}
                            style={inputStyle}
                            placeholder="https://..."
                          />
                        </div>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
                          <div style={{ width: '90px' }}>
                            <label style={labelStyle}>Orden</label>
                            <input
                              type="number"
                              value={sponsor.orden ?? 0}
                              onChange={e => updateSponsorLocal(sponsor.id, 'orden', parseInt(e.target.value, 10) || 0)}
                              onBlur={e => saveSponsorField(sponsor, 'orden', parseInt(e.target.value, 10) || 0)}
                              style={inputStyle}
                            />
                          </div>
                          <button onClick={() => handleEliminarSponsor(sponsor)}
                            style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 12px', background: '#fff', border: '1px solid #fad2cf', borderRadius: '8px', cursor: 'pointer', color: '#d93025', fontSize: '.75rem', marginBottom: '1px' }}>
                            <X size={13}/> Eliminar
                          </button>
                          {savingSponsorId === sponsor.id && (
                            <span style={{ fontSize: '.72rem', color: '#9aa0a6', paddingBottom: '10px' }}>Guardando...</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {previewFondoLogo && <ModalQuitarFondo urlAntes={previewFondoLogo.urlAntes} urlDespues={previewFondoLogo.urlDespues} guardando={uploadingLogoMarca} onAplicar={aplicarQuitarFondoLogoTorneo} onCancelar={cancelarQuitarFondoLogo}/>}
      {flyerTabla && <FlyerTablaPosiciones torneo={torneo} filas={flyerTabla.filas} subtitulo={flyerTabla.subtitulo} onClose={() => setFlyerTabla(null)}/>}
      {planillaEquipo && <PlanillaEquipoModal datos={planillaEquipo} onClose={() => setPlanillaEquipo(null)}/>}
      {/* Modal compartir link de registro — elegir cuánto dura antes de vencer */}
      {renombrarEquipo && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={e => e.target === e.currentTarget && setRenombrarEquipo(null)}>
          <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '400px', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 12px 40px rgba(0,0,0,.25)', fontFamily: 'system-ui, sans-serif', WebkitTextSizeAdjust: '100%' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontWeight: '800', color: '#202124', fontSize: '1rem' }}>🏷️ Nombre en este torneo</div>
              <button onClick={() => setRenombrarEquipo(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
            </div>
            <div style={{ padding: '18px 20px' }}>
              <div style={{ background: '#e8f0fe', borderRadius: '10px', padding: '10px 12px', fontSize: '.82rem', color: '#174ea6', lineHeight: 1.45, marginBottom: '14px' }}>
                Este cambio es <b>solo para este torneo</b>. En los demás torneos y en la historia del equipo sigue llamándose <b>«{renombrarEquipo.nombre_base || renombrarEquipo.name}»</b>.
              </div>
              <label style={{ fontSize: '.78rem', color: '#5f6368', display: 'block', marginBottom: '4px' }}>Nombre en este torneo</label>
              <input value={nombreTorneoForm} onChange={e => setNombreTorneoForm(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') guardarNombreEnTorneo() }} placeholder="Nombre del equipo" autoFocus autoComplete="off" style={{ ...inputStyle, fontSize: '1rem', fontWeight: 700 }}/>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '16px' }}>
                <button onClick={() => guardarNombreEnTorneo()} disabled={guardandoNombreT} style={{ width: '100%', padding: '12px', background: '#1e8e3e', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.92rem', fontWeight: '800', opacity: guardandoNombreT ? .7 : 1 }}>{guardandoNombreT ? 'Guardando...' : 'Guardar nombre en este torneo'}</button>
                {renombrarEquipo.nombre_torneo && (
                  <button onClick={() => guardarNombreEnTorneo(true)} disabled={guardandoNombreT} style={{ width: '100%', padding: '11px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem', fontWeight: 600 }}>Volver al nombre de siempre («{renombrarEquipo.nombre_base}»)</button>
                )}
                <button onClick={() => setRenombrarEquipo(null)} style={{ width: '100%', padding: '9px', background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', fontSize: '.82rem' }}>Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {linkRegistroEquipo && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={e => e.target === e.currentTarget && setLinkRegistroEquipo(null)}>
          <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '380px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>🔗 Link de registro — {linkRegistroEquipo.name}</div>
              <button onClick={() => setLinkRegistroEquipo(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
            </div>
            <div style={{ padding: '18px 20px' }}>
              <label style={labelStyle}>¿Cuánto dura antes de vencer?<AyudaTermino texto="Pasado ese tiempo, el link deja de funcionar y hay que generar uno nuevo." /></label>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                {[1, 2, 3].map(d => (
                  <button key={d} onClick={() => setDuracionLinkDias(d)}
                    style={{ flex: 1, padding: '9px', borderRadius: '8px', cursor: 'pointer', fontSize: '.8rem', fontWeight: '700',
                      border: duracionLinkDias === d ? '2px solid #1a73e8' : '1px solid #dadce0',
                      background: duracionLinkDias === d ? '#e8f0fe' : '#fff',
                      color: duracionLinkDias === d ? '#1a73e8' : '#5f6368' }}>
                    {d} día{d > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
              <button onClick={() => handleCopiarLinkRegistroTorneo('whatsapp')}
                style={{ width: '100%', padding: '13px', marginBottom: '10px', background: '#1faa59', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.92rem', fontWeight: '800', minHeight: '46px' }}>
                💬 Enviar por WhatsApp
              </button>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => setLinkRegistroEquipo(null)} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cancelar</button>
                <button onClick={() => handleCopiarLinkRegistroTorneo('copiar')}
                  style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #1e8e3e', borderRadius: '8px', cursor: 'pointer', color: '#1e8e3e', fontSize: '.85rem', fontWeight: '700' }}>
                  🔗 Solo copiar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal registrar pago */}
      {pagoModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={e => e.target === e.currentTarget && setPagoModal(null)}>
          <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '400px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontWeight: '700', color: pagoForm.tipo === 'cargo_manual' ? '#d93025' : '#202124', fontSize: '.9rem' }}>
                {pagoForm.tipo === 'cargo_manual' ? `➖ Anotar deuda — ${pagoModal.name}`
                  : pagoForm.tipo === 'abono_inscripcion' ? `📝 Abono a inscripción — ${pagoModal.name}`
                  : `💵 Registrar pago — ${pagoModal.name}`}
              </div>
              <button onClick={() => setPagoModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
            </div>
            <div style={{ padding: '18px 20px', maxHeight: '80vh', overflowY: 'auto' }}>
              <div style={{ display: 'flex', gap: '4px', background: '#f1f3f4', borderRadius: '10px', padding: '3px', marginBottom: '14px' }}>
                {[['pago', '💵 Registrar pago'], ['deuda', '➖ Anotar deuda']].map(([k, t]) => {
                  const activo = (k === 'deuda') === (pagoForm.tipo === 'cargo_manual')
                  return (
                    <button key={k} aria-pressed={activo}
                      onClick={() => { if (activo) return; setTarjetasAPagar([]); setPagoForm(k === 'deuda' ? { tipo: 'cargo_manual', monto: '', concepto: '' } : { tipo: 'pago_tarjetas', monto: '', concepto: '' }) }}
                      style={{ flex: 1, minHeight: '40px', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '.8rem', fontWeight: '700', background: activo ? '#fff' : 'transparent', color: activo ? (k === 'deuda' ? '#d93025' : '#1a73e8') : '#5f6368', boxShadow: activo ? '0 1px 3px rgba(0,0,0,.15)' : 'none' }}>
                      {t}
                    </button>
                  )
                })}
              </div>
              {pagoForm.tipo === 'cargo_manual' ? (
                <div style={{ marginBottom: '12px', background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '10px', padding: '10px 14px', fontSize: '.75rem', color: '#c5221f', lineHeight: 1.5 }}>
                  Se sumará como <b>cargo pendiente</b> al equipo (sube su saldo en rojo). Ej.: quedó debiendo $10.000 del arbitraje, daño en la cancha, etc.
                </div>
              ) : (
              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>¿Qué paga?<AyudaTermino texto="Tarjetas: pago de tarjetas y arbitrajes. W / Multas: multas por no presentarse y deudas anotadas. Inscripción: el pago de entrada al torneo." /></label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => cambiarTipoPago('pago_tarjetas')}
                    style={{ flex: 1, padding: '9px', borderRadius: '8px', cursor: 'pointer', fontSize: '.78rem', fontWeight: '600', border: pagoForm.tipo === 'pago_tarjetas' ? '2px solid #e8710a' : '1px solid #dadce0', background: pagoForm.tipo === 'pago_tarjetas' ? '#fff4e5' : '#fff', color: pagoForm.tipo === 'pago_tarjetas' ? '#e8710a' : '#5f6368' }}>
                    💳 Tarjetas
                  </button>
                  <button onClick={() => cambiarTipoPago('pago_cargos')}
                    style={{ flex: 1, padding: '9px', borderRadius: '8px', cursor: 'pointer', fontSize: '.78rem', fontWeight: '600', border: pagoForm.tipo === 'pago_cargos' ? '2px solid #b45309' : '1px solid #dadce0', background: pagoForm.tipo === 'pago_cargos' ? '#fef3c7' : '#fff', color: pagoForm.tipo === 'pago_cargos' ? '#b45309' : '#5f6368' }}>
                    ⛔ W / Multas
                  </button>
                  <button onClick={() => cambiarTipoPago('abono_inscripcion')}
                    style={{ flex: 1, padding: '9px', borderRadius: '8px', cursor: 'pointer', fontSize: '.78rem', fontWeight: '600', border: pagoForm.tipo === 'abono_inscripcion' ? '2px solid #6c35de' : '1px solid #dadce0', background: pagoForm.tipo === 'abono_inscripcion' ? '#f2ebfd' : '#fff', color: pagoForm.tipo === 'abono_inscripcion' ? '#6c35de' : '#5f6368' }}>
                    📝 Inscripción
                  </button>
                </div>
              </div>
              )}
              {(() => {
                // Torneo con inscripción POR JUGADOR: en vez de escribir un monto, se marcan los jugadores que pagan.
                const filaJ = pagoForm.tipo === 'abono_inscripcion' && !pagoForm.abonoSuelto
                  ? calcFinanzas().filas.find(r => r.equipo.id === pagoModal.id && r.modoJugador && r.inscritos > 0) : null
                if (!filaJ) return (
                  <>
              {pagoForm.tipo === 'abono_inscripcion' && (
                <div style={{ marginBottom: '12px', background: '#f2ebfd', border: '1px solid #dcc6f7', borderRadius: '10px', padding: '10px 14px', fontSize: '.75rem', color: '#6c35de', lineHeight: 1.5 }}>
                  Este abono es <b>independiente</b> de tarjetas, arbitrajes, W y multas — solo se suma al saldo de inscripción del equipo, con la fecha de hoy.
                </div>
              )}
              {pagoForm.tipo === 'pago_cargos' && (
                <div style={{ marginBottom: '12px', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '10px', padding: '10px 14px', fontSize: '.75rem', color: '#b45309', lineHeight: 1.5 }}>
                  Este pago cubre <b>W y multas</b> (cobro por ganar/perder W, o deudas anotadas a mano) — es una cuenta aparte, no se mezcla con arbitrajes, tarjetas ni inscripción.
                </div>
              )}
              {(pagoForm.tipo === 'pago_cargos' || pagoForm.tipo === 'abono_inscripcion') && (() => {
                const filaEq = calcFinanzas().filas.find(r => r.equipo.id === pagoModal.id)
                const esInsc = pagoForm.tipo === 'abono_inscripcion'
                const saldo = Math.max(0, (esInsc ? filaEq?.saldoInscripcion : filaEq?.saldoMultas) || 0)
                const opciones = [
                  { k: 'total', titulo: esInsc ? 'Pago total de la inscripción' : 'Pago total de la multa', sub: saldo > 0 ? `Debe ${fmt(saldo)}` : 'No debe nada por ahora', off: saldo <= 0 },
                  { k: 'abono', titulo: 'Abono', sub: 'Escribe el valor que entregan', off: false },
                ]
                return (
                  <div style={{ marginBottom: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {opciones.map(o => {
                      const on = pagoForm.modo === o.k
                      return (
                        <label key={o.k} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', minHeight: '48px', borderRadius: '10px', cursor: o.off ? 'not-allowed' : 'pointer', opacity: o.off ? .5 : 1, border: on ? '2px solid #1a73e8' : '1px solid #dadce0', background: on ? '#e8f0fe' : '#fff' }}>
                          <input type="checkbox" checked={on} disabled={o.off} onChange={() => seleccionarModoPago(o.k, saldo)} style={{ width: '18px', height: '18px', flexShrink: 0 }}/>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: 'block', fontSize: '.84rem', fontWeight: '700', color: '#202124' }}>{o.titulo}</span>
                            <span style={{ display: 'block', fontSize: '.72rem', color: '#5f6368' }}>{o.sub}</span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                )
              })()}
              {pagoForm.tipo === 'pago_tarjetas' && (() => {
                // Lista de tarjetas sin pagar de este equipo (de pendientesTarjetas,
                // que sí refleja yellow_paid/blue_paid/red_paid en vivo) — marcar
                // una acá es lo que de verdad la desbloquea en la planilla; el
                // pago en sí solo mueve el saldo del equipo.
                const pendientesDelEquipo = (pagoModal.tarjetasDetalle || []).flatMap(j => {
                  const pend = (j.player_id && pendientesTarjetas[j.player_id]) || { am: 0, az: 0, rj: 0 }
                  const items = []
                  if (pend.am > 0) items.push({ player_id: j.player_id, color: 'am', nombre: j.nombre, emoji: '🟨', cantidad: pend.am })
                  if (pend.az > 0) items.push({ player_id: j.player_id, color: 'az', nombre: j.nombre, emoji: '🟦', cantidad: pend.az })
                  if (pend.rj > 0) items.push({ player_id: j.player_id, color: 'rj', nombre: j.nombre, emoji: '🟥', cantidad: pend.rj })
                  return items
                })
                if (pendientesDelEquipo.length === 0) return null
                return (
                  <div style={{ marginBottom: '12px', background: '#f8f9fa', border: '1px solid #e8eaed', borderRadius: '10px', padding: '10px 12px' }}>
                    <div style={{ fontSize: '.72rem', fontWeight: '700', color: '#5f6368', marginBottom: '8px' }}>¿Qué tarjetas cubre este pago? Al marcar una, el monto se llena solo y el jugador queda desbloqueado en la planilla.</div>
                    {pendientesDelEquipo.map(t => {
                      const marcada = tarjetasAPagar.some(x => x.player_id === t.player_id && x.color === t.color)
                      return (
                        <label key={t.player_id + t.color} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0', cursor: 'pointer', fontSize: '.78rem', color: '#202124' }}>
                          <input type="checkbox" checked={marcada} onChange={() => toggleTarjetaAPagar(t.player_id, t.color, t.nombre)}/>
                          <span style={{ flex: 1, minWidth: 0 }}>{t.emoji} {t.nombre}{t.cantidad > 1 ? ` (x${t.cantidad})` : ''}</span>
                          <b style={{ color: marcada ? '#137333' : '#5f6368', whiteSpace: 'nowrap' }}>{fmt(montoTarjetasMarcadas([t]))}</b>
                        </label>
                      )
                    })}
                  </div>
                )
              })()}
              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>Monto ($) *</label>
                <input type="text" inputMode="numeric" value={formatMiles(pagoForm.monto)} onChange={e => setPagoForm(f => ({ ...f, monto: soloDigitos(e.target.value), modo: f.modo === 'total' ? 'abono' : f.modo }))} style={{ ...inputStyle, fontWeight: '700', fontSize: '1rem' }} placeholder="0" autoFocus/>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={labelStyle}>{pagoForm.tipo === 'pago_tarjetas' ? 'Concepto — debe llevar el nombre del jugador *' : 'Concepto (opcional)'}</label>
                <input value={pagoForm.concepto} onChange={e => setPagoForm(f => ({ ...f, concepto: e.target.value }))} style={inputStyle} placeholder={pagoForm.tipo === 'cargo_manual' ? 'Ej: quedó debiendo arbitraje jornada 3' : pagoForm.tipo === 'abono_inscripcion' ? 'Ej: primer abono de inscripción' : pagoForm.tipo === 'pago_cargos' ? 'Ej: pago de W jornada 3' : 'Ej: Tarjeta(s) de Juan Pérez'}/>
              </div>
              {pagoForm.tipo === 'cargo_manual' && (
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontSize: '.7rem', fontWeight: '600', color: '#5f6368', marginBottom: '6px' }}>Motivo rápido (toca uno)</div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {[
                      { t: '🧑‍⚖️ Arbitraje sin pagar', c: 'Arbitraje sin pagar', m: (torneo?.finanzas_config || {}).arbitraje_equipo },
                      { t: '🏟️ Daño en la cancha', c: 'Daño en la cancha' },
                      { t: '⛔ Multa', c: 'Multa' },
                    ].map(o => (
                      <button key={o.c} onClick={() => setPagoForm(f => ({ ...f, concepto: o.c, monto: !f.monto && o.m > 0 ? String(Math.round(o.m)) : f.monto }))}
                        style={{ minHeight: '36px', padding: '6px 12px', borderRadius: '999px', cursor: 'pointer', fontSize: '.76rem', fontWeight: '700', border: pagoForm.concepto === o.c ? '2px solid #d93025' : '1px solid #dadce0', background: pagoForm.concepto === o.c ? '#fce8e6' : '#fff', color: pagoForm.concepto === o.c ? '#c5221f' : '#3c4043' }}>
                        {o.t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => setPagoModal(null)} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cancelar</button>
                <button onClick={handleRegistrarPago} disabled={guardandoPago}
                  style={{ flex: 1, padding: '10px', background: guardandoPago ? '#dadce0' : pagoForm.tipo === 'cargo_manual' ? '#d93025' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: guardandoPago ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                  {guardandoPago ? 'Guardando...' : pagoForm.tipo === 'cargo_manual' ? '➖ Anotar deuda' : 'Registrar pago'}
                </button>
              </div>
                  </>
                )
                const tarifa = filaJ.tarifaJug || 0
                const regs = jugadores.filter(j => j.team_id === pagoModal.id && j.activo !== false).sort((a, b) => (a.players?.name || '').localeCompare(b.players?.name || ''))
                const migracionLista = regs.length === 0 || 'inscripcion_pagada' in regs[0]
                const deben = regs.filter(j => j.inscripcion_pagada !== true)
                const pagaron = regs.filter(j => j.inscripcion_pagada === true)
                const sel = (pagoForm.selJug || []).filter(rid => deben.some(j => j.id === rid))
                const elegidos = deben.filter(j => sel.includes(j.id))
                const saldoInsc = Math.max(0, filaJ.saldoInscripcion || 0)
                const alternar = rid => setPagoForm(f => { const cur = f.selJug || []; return { ...f, selJug: cur.includes(rid) ? cur.filter(x => x !== rid) : [...cur, rid] } })
                const bloqueado = tarifa <= 0 || !migracionLista
                return (
                  <div>
                    <div style={{ marginBottom: '12px', background: '#f2ebfd', border: '1px solid #dcc6f7', borderRadius: '10px', padding: '10px 14px', fontSize: '.78rem', color: '#4a2a9a', lineHeight: 1.5 }}>
                      Inscripción por jugador: <b>{fmt(tarifa)}</b> c/u · {pagaron.length} de {regs.length} ya pagaron.<br/>
                      Marca <b>quién está pagando ahora</b>: se descuenta de lo que debe el equipo ({saldoInsc > 0 ? <>hoy debe <b style={{ color: '#d93025' }}>{fmt(saldoInsc)}</b></> : <>ya está al día</>}).
                    </div>
                    {tarifa <= 0 && <div style={{ fontSize: '.76rem', color: '#d93025', marginBottom: '8px' }}>Falta configurar la tarifa por jugador (botón de precios, arriba).</div>}
                    {!migracionLista && <div style={{ fontSize: '.76rem', color: '#d93025', marginBottom: '8px' }}>Esta opción todavía no está activada en tu cuenta. Avísale al administrador de Golmebol.</div>}
                    {deben.length > 0 && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
                          <div style={{ fontSize: '.72rem', fontWeight: '700', color: '#5f6368' }}>DEBEN ({deben.length})</div>
                          <button disabled={bloqueado} onClick={() => setPagoForm(f => ({ ...f, selJug: sel.length === deben.length ? [] : deben.map(j => j.id) }))}
                            style={{ background: 'none', border: 'none', cursor: bloqueado ? 'not-allowed' : 'pointer', color: '#6c35de', fontSize: '.72rem', fontWeight: '700', padding: '4px 0' }}>
                            {sel.length === deben.length ? 'Quitar todos' : 'Marcar todos'}
                          </button>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
                          {deben.map(j => {
                            const on = sel.includes(j.id)
                            return (
                              <label key={j.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', minHeight: '46px', borderRadius: '10px', cursor: bloqueado ? 'not-allowed' : 'pointer', border: on ? '2px solid #1e8e3e' : '1px solid #e8eaed', background: on ? '#e6f4ea' : '#fff' }}>
                                <input type="checkbox" checked={on} disabled={bloqueado} onChange={() => alternar(j.id)} style={{ width: '18px', height: '18px', flexShrink: 0 }}/>
                                <span style={{ flex: 1, minWidth: 0, fontSize: '.84rem', fontWeight: '600', color: '#202124', wordBreak: 'break-word' }}>{j.players?.name || 'Jugador'}</span>
                                <span style={{ fontSize: '.78rem', fontWeight: '700', color: on ? '#137333' : '#d93025', whiteSpace: 'nowrap' }}>{fmt(tarifa)}</span>
                              </label>
                            )
                          })}
                        </div>
                      </>
                    )}
                    {pagaron.length > 0 && (
                      <div style={{ marginBottom: '12px' }}>
                        <div style={{ fontSize: '.72rem', fontWeight: '700', color: '#1e8e3e', marginBottom: '6px' }}>YA PAGARON ({pagaron.length})</div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {pagaron.map(j => (
                            <div key={j.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 12px', borderRadius: '8px', background: '#f6fbf7', border: '1px solid #ceead6' }}>
                              <span style={{ color: '#1e8e3e', fontWeight: '800' }}>✓</span>
                              <span style={{ flex: 1, minWidth: 0, fontSize: '.8rem', color: '#3c4043', wordBreak: 'break-word' }}>{j.players?.name || 'Jugador'}</span>
                              <span style={{ fontSize: '.72rem', fontWeight: '700', color: '#1e8e3e', whiteSpace: 'nowrap' }}>Pagó {fmt(tarifa)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {deben.length === 0 && (
                      <div style={{ marginBottom: '12px', background: '#e6f4ea', border: '1px solid #ceead6', borderRadius: '10px', padding: '10px 14px', fontSize: '.8rem', fontWeight: '700', color: '#137333' }}>
                        ✓ Todos los jugadores inscritos ya pagaron.
                      </div>
                    )}
                    {elegidos.length > 0 && (
                      <div style={{ marginBottom: '12px', fontSize: '.8rem', color: '#202124', lineHeight: 1.5 }}>
                        Pagan ahora: <b>{elegidos.length}</b> jugador{elegidos.length === 1 ? '' : 'es'} = <b style={{ color: '#137333' }}>{fmt(elegidos.length * tarifa)}</b><br/>
                        <span style={{ color: '#5f6368' }}>Después de este pago el equipo debe: <b>{fmt(Math.max(0, saldoInsc - elegidos.length * tarifa))}</b></span>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button onClick={() => setPagoModal(null)} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cancelar</button>
                      <button disabled={pagandoInscJug || elegidos.length === 0 || bloqueado}
                        onClick={async () => { if (await pagarInscripcionJugadores(pagoModal, elegidos)) setPagoModal(null) }}
                        style={{ flex: 2, minHeight: '44px', padding: '10px', background: (pagandoInscJug || elegidos.length === 0 || bloqueado) ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: (pagandoInscJug || elegidos.length === 0 || bloqueado) ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700' }}>
                        {pagandoInscJug ? 'Guardando...' : elegidos.length === 0 ? 'Marca quién paga' : `✓ Registrar pago de ${elegidos.length} jugador${elegidos.length === 1 ? '' : 'es'}`}
                      </button>
                    </div>
                    <button onClick={() => setPagoForm(f => ({ ...f, abonoSuelto: true }))}
                      style={{ display: 'block', margin: '12px auto 0', background: 'none', border: 'none', cursor: 'pointer', color: '#80868b', fontSize: '.7rem', textDecoration: 'underline' }}>
                      Anotar un abono suelto (sin marcar jugadores)
                    </button>
                  </div>
                )
              })()}
              {(() => {
                const movsEq = movimientos.filter(m => m.team_id === pagoModal.id && ['pago_tarjetas', 'pago_cargos', 'abono_inscripcion', 'cargo_manual'].includes(m.tipo))
                  .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
                if (movsEq.length === 0) return null
                const nombreMov = m => m.tipo === 'cargo_manual' ? 'Deuda anotada' : m.tipo === 'pago_tarjetas' ? 'Pago de tarjetas' : m.tipo === 'abono_inscripcion' ? 'Abono a inscripción' : 'Pago de W/multa'
                return (
                  <div style={{ marginTop: '18px', borderTop: '1px solid #e8eaed', paddingTop: '12px' }}>
                    <div style={{ fontSize: '.78rem', fontWeight: '800', color: '#202124', marginBottom: '2px' }}>¿Te equivocaste? Quita un pago o una deuda</div>
                    <div style={{ fontSize: '.7rem', color: '#80868b', marginBottom: '8px' }}>Al quitarlo, el saldo del equipo se recalcula solo.</div>
                    <div style={{ border: '1px solid #e8eaed', borderRadius: '10px', overflow: 'hidden' }}>
                      {movsEq.map((m, i) => (
                        <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderTop: i > 0 ? '1px solid #f1f3f4' : 'none' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '.78rem', fontWeight: '700', color: '#202124' }}>{nombreMov(m)} · <span style={{ color: m.tipo === 'cargo_manual' ? '#d93025' : '#1e8e3e' }}>{m.tipo === 'cargo_manual' ? '−' : '+'}{fmt(m.monto)}</span></div>
                            <div style={{ fontSize: '.68rem', color: '#5f6368', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {new Date(m.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })}{m.concepto ? ` · ${m.concepto}` : ''}
                            </div>
                          </div>
                          <button onClick={() => handleEliminarPago(m)}
                            style={{ background: '#fff', border: '1px solid #fad2cf', borderRadius: '8px', padding: '6px 10px', minHeight: '36px', cursor: 'pointer', color: '#d93025', fontSize: '.72rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                            🗑 Quitar
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })()}
            </div>
          </div>
        </div>
      )}
      {modalLinkFinanzas && <LinkFinanzasEquipos torneoId={id} torneoNombre={torneo?.name} onClose={() => setModalLinkFinanzas(false)}/>}
      {modalLinkDeudores && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={e => e.target === e.currentTarget && setModalLinkDeudores(null)}>
          <div style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '420px', overflow: 'hidden', boxShadow: '0 12px 40px rgba(0,0,0,.25)' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontWeight: '700', color: '#202124', fontSize: '.9rem' }}>🔗 Link deudores de tarjetas</div>
              <button onClick={() => setModalLinkDeudores(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9aa0a6', display: 'flex' }}><X size={19}/></button>
            </div>
            <div style={{ padding: '18px 20px' }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={labelStyle}>Link (siempre el mismo — no vence)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input readOnly value={modalLinkDeudores.link} style={{ ...inputStyle, fontSize: '.75rem', color: '#5f6368' }}
                    onFocus={e => e.target.select()}/>
                  <button onClick={() => { navigator.clipboard.writeText(modalLinkDeudores.link); showMsg('Link copiado ✓') }}
                    style={{ padding: '0 14px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.78rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                    Copiar
                  </button>
                </div>
              </div>
              <div style={{ marginBottom: '10px', background: '#fff8e1', border: '1px solid #f9e29d', borderRadius: '10px', padding: '10px 14px', fontSize: '.75rem', color: '#8a6d00', lineHeight: 1.5 }}>
                🔒 El link es privado: pide esta contraseña la <b>primera vez</b> que se abre desde cada celular. Si la dejas en blanco, cualquiera con el link entra sin pedir nada.
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={labelStyle}>Contraseña</label>
                <input value={passwordDeudoresForm} onChange={e => setPasswordDeudoresForm(e.target.value)} style={inputStyle} placeholder="Ej: golmebol2026"
                  autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck="false"/>
                <div style={{ fontSize: '.72rem', color: '#5f6368', marginTop: '4px' }}>Ojo: mayúsculas y minúsculas importan — anótala tal cual queda aquí.</div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => setModalLinkDeudores(null)} style={{ flex: 1, padding: '10px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>Cerrar</button>
                <button onClick={handleGuardarPasswordDeudores} disabled={guardandoPasswordDeudores || passwordDeudoresForm === modalLinkDeudores.password}
                  style={{ flex: 1, padding: '10px', background: guardandoPasswordDeudores ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: guardandoPasswordDeudores ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '700', opacity: passwordDeudoresForm === modalLinkDeudores.password ? .5 : 1 }}>
                  {guardandoPasswordDeudores ? 'Guardando...' : 'Guardar contraseña'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
