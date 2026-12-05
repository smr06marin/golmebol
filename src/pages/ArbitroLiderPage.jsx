import { useEffect, useState, useRef } from 'react'
import { PantallaCargando } from '../components/PantallaCargando'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { LogOut, ChevronDown, ChevronUp, Shield, Plus, X, Upload, Check, AlertTriangle, CheckCircle, ClipboardList, Circle, MapPin, User, Trophy, FileText, CreditCard, Key, Pencil, CheckSquare, Square, Smartphone, Crown, PartyPopper, Zap } from 'lucide-react'
import PlanillaSegunPartido from '../components/PlanillaSegunPartido'
import InformeSolo from '../components/planillaRapida/InformeSolo'
import { PaginaPanel, EncabezadoPanel, Saludo, G } from '../components/PanelUI'
import { fmtHoraDate } from '../lib/horaHelpers'
import { useEstadoUI, useRestaurarScroll } from '../hooks/useEstadoUI'
import { clasificarTorneos } from '../lib/torneosCoordinador'
import { traerPartidosLivianos } from '../lib/partidosLivianos'

const inp ={ width:'100%', background:'#161616', border:'1px solid #2a2a2a', borderRadius:'8px', padding:'8px 12px', color:'#ffffff', fontSize:'.875rem', outline:'none', boxSizing:'border-box' }
const lbl = { fontSize:'.75rem', fontWeight:'500', color:'#8a8a8a', display:'block', marginBottom:'4px' }

const TABS = [
  { id:'sin_asignar', label:'Sin árbitro',   icon:AlertTriangle },
  { id:'asignados',   label:'Asignados',      icon:CheckCircle },
  { id:'jugados',     label:'Jugados',        icon:ClipboardList },
  { id:'arbitros',    label:'Árbitros',       icon:Circle },
]

function rolActualLabel(p) {
  const esArbitro = p.es_arbitro || p.rol === 'arbitro'
  const esJugador = p.rol === 'jugador' || !esArbitro
  if (esArbitro && esJugador) return p.es_arbitro_lider ? 'jugador y coordinador de árbitros' : 'jugador y árbitro'
  if (esArbitro) return p.es_arbitro_lider ? 'coordinador de árbitros' : 'árbitro'
  return 'jugador'
}

// Error de la base de datos en palabras simples (antes salía el mensaje técnico en inglés)
function mensajeError(e) {
  const m = String(e?.message || '')
  if (/function .*lider_|Could not find the function|does not exist/i.test(m)) return 'Falta activar esta opción en el sistema. Avísale al administrador de Golmebol.'
  if (/row-level security|permission denied/i.test(m)) return 'No tienes permiso para hacer esto. Avísale al administrador de Golmebol.'
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sin conexión. Revisa tu internet e intenta otra vez.'
  return m || 'No se pudo guardar. Intenta otra vez.'
}

function ModalNuevoArbitro({ onClose, onCreado }) {
  const [form,     setForm]     = useState({ name:'', numero_cedula:'', telefono:'', city:'' })
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')
  const [fotoFile, setFotoFile] = useState(null)

  // Flujo "cédula primero": lo primero que se pide es la cédula para
  // revisar si esa persona ya existe en Golmebol antes de pedir el resto.
  const [cedulaBuscar,       setCedulaBuscar]       = useState('')
  const [buscandoCedula,     setBuscandoCedula]     = useState(false)
  const [personaEncontrada,  setPersonaEncontrada]  = useState(null)
  const [mostrarCamposNuevo, setMostrarCamposNuevo] = useState(false)

  async function handleBuscarCedula() {
    if (!cedulaBuscar.trim()) return setError('Ingresa la cédula')
    setError('')
    setBuscandoCedula(true)
    const { data } = await supabase.from('players').select('*').eq('numero_cedula', cedulaBuscar.trim()).maybeSingle()
    if (data) setPersonaEncontrada(data)
    else { setMostrarCamposNuevo(true); setForm(f => ({ ...f, numero_cedula: cedulaBuscar.trim() })) }
    setBuscandoCedula(false)
  }

  async function handleConfirmarPersonaEncontrada() {
    const existente = personaEncontrada
    if (existente.es_arbitro || existente.rol === 'arbitro') {
      setError(`${existente.name} ya está registrado como árbitro con esta cédula`)
      return
    }
    setLoading(true)
    // Por la función de la base de datos (solo la puede usar el árbitro líder): las reglas de la tabla de
    // jugadores no le dejan cambiar fichas directamente (ver migracion_lider_crea_arbitros.sql)
    const { data: actualizado, error: errUpd } = await supabase.rpc('lider_habilitar_arbitro', { p_player_id: existente.id })
    setLoading(false)
    if (errUpd) { setError(mensajeError(errUpd)); return }
    onCreado(actualizado); onClose()
  }

  async function handleGuardar() {
    if (!form.name || !form.numero_cedula) return setError('Nombre y cédula son obligatorios')
    setLoading(true)
    // Gratis: queda activo de inmediato, sin membresía ni vencimiento. Solo le
    // falta entrar con su cédula en /jugador/login y crear su contraseña.
    // Se crea por una función de la base de datos que solo puede usar el árbitro líder (antes se escribía
    // directo en la tabla de jugadores y salía "new row violates row-level security policy").
    const { data, error: err } = await supabase.rpc('lider_crear_arbitro', {
      p_nombre: form.name, p_cedula: form.numero_cedula, p_telefono: form.telefono || '', p_ciudad: form.city || '',
    })
    if (err) { setError(mensajeError(err)); setLoading(false); return }
    if (fotoFile && data?.id) {
      const path = `fotos/${data.id}.${fotoFile.name.split('.').pop()}`
      const { error: upErr } = await supabase.storage.from('players').upload(path, fotoFile, { upsert:true })
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('players').getPublicUrl(path)
        await supabase.rpc('lider_foto_arbitro', { p_player_id: data.id, p_photo_url: urlData.publicUrl })
      }
    }
    onCreado(data); onClose()
  }

  // Paso 1: solo se pide la cédula
  if (!personaEncontrada && !mostrarCamposNuevo) {
    return (
      <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.7)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
        <div style={{ background:'#161616', borderRadius:'16px', padding:'28px', width:'400px', border:'1px solid #2a2a2a' }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px' }}>
            <div style={{ fontWeight:'700', fontSize:'1rem', color:'#ffffff' }}>Nuevo árbitro</div>
            <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#8a8a8a' }}><X size={18}/></button>
          </div>
          <div style={{ fontSize:'.78rem', color:'#8a8a8a', marginBottom:'16px' }}>Primero escribe su número de cédula — así revisamos si ya está registrado en Golmebol.</div>
          <div><label style={lbl}>Cédula *</label><input value={cedulaBuscar} onChange={e=>setCedulaBuscar(e.target.value)} onKeyDown={e => e.key==='Enter' && handleBuscarCedula()} style={inp} placeholder="Número de cédula" autoFocus/></div>
          {error && <div style={{ color:'#d93025', fontSize:'.8rem', marginTop:'10px' }}>{error}</div>}
          <div style={{ display:'flex', gap:'8px', marginTop:'16px' }}>
            <button onClick={handleBuscarCedula} disabled={buscandoCedula} style={{ flex:1, padding:'10px', background:'#1a73e8', border:'none', borderRadius:'8px', cursor:'pointer', color:'#fff', fontWeight:'700', opacity:buscandoCedula?.7:1 }}>
              {buscandoCedula?'Buscando...':'Buscar'}
            </button>
            <button onClick={onClose} style={{ padding:'10px 16px', background:'none', border:'1px solid #2a2a2a', borderRadius:'8px', cursor:'pointer', color:'#8a8a8a' }}>Cancelar</button>
          </div>
        </div>
      </div>
    )
  }

  // Paso 2a: ya existe alguien con esa cédula
  if (personaEncontrada) {
    return (
      <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.7)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
        <div style={{ background:'#161616', borderRadius:'16px', padding:'28px', width:'420px', border:'1px solid #2a2a2a' }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px' }}>
            <div style={{ fontWeight:'700', fontSize:'1rem', color:'#ffffff' }}>Ya está registrado en Golmebol</div>
            <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#8a8a8a' }}><X size={18}/></button>
          </div>
          <div style={{ background:'rgba(0,221,208,.06)', border:'1px solid rgba(0,221,208,.2)', borderRadius:'10px', padding:'14px', marginBottom:'16px', display:'flex', alignItems:'center', gap:'12px' }}>
            <div style={{ width:'46px', height:'46px', borderRadius:'50%', overflow:'hidden', background:'#2a2a2a', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
              {personaEncontrada.photo_face_url||personaEncontrada.photo_url ? <img src={personaEncontrada.photo_face_url||personaEncontrada.photo_url} style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <User size={19} color="#8a8a8a"/>}
            </div>
            <div>
              <div style={{ fontWeight:'700', color:'#ffffff', fontSize:'.95rem' }}>{personaEncontrada.name}</div>
              <div style={{ fontSize:'.75rem', color:'#8a8a8a', marginTop:'2px', display:'flex', alignItems:'center', gap:'4px' }}><CreditCard size={11}/> {personaEncontrada.numero_cedula} · actualmente <strong style={{ color:'#6fcf3d' }}>{rolActualLabel(personaEncontrada)}</strong></div>
            </div>
          </div>
          <div style={{ fontSize:'.82rem', color:'#ffffff', marginBottom:'16px' }}>
            ¿Es <strong>{personaEncontrada.name}</strong> la persona que estás registrando? Si confirmas, también quedará habilitado como <strong>árbitro</strong>, con los mismos datos y la misma cuenta/contraseña para entrar a los dos portales.
          </div>
          {error && <div style={{ color:'#d93025', fontSize:'.8rem', marginBottom:'10px' }}>{error}</div>}
          <div style={{ display:'flex', gap:'8px' }}>
            <button onClick={handleConfirmarPersonaEncontrada} disabled={loading} style={{ flex:1, padding:'10px', background:'#1a73e8', border:'none', borderRadius:'8px', cursor:'pointer', color:'#fff', fontWeight:'700', opacity:loading?.7:1 }}>
              {loading?'Guardando...':'✓ Sí, también como árbitro'}
            </button>
            <button onClick={() => { setPersonaEncontrada(null); setCedulaBuscar(''); setError('') }} style={{ padding:'10px 16px', background:'none', border:'1px solid #2a2a2a', borderRadius:'8px', cursor:'pointer', color:'#8a8a8a' }}>No, buscar otra</button>
          </div>
        </div>
      </div>
    )
  }

  // Paso 2b: no existe — se completa el resto del formulario
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.7)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
      <div style={{ background:'#161616', borderRadius:'16px', padding:'28px', width:'420px', border:'1px solid #2a2a2a', maxHeight:'90vh', overflowY:'auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px' }}>
          <div style={{ fontWeight:'700', fontSize:'1rem', color:'#ffffff' }}>Nuevo árbitro</div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#8a8a8a' }}><X size={18}/></button>
        </div>
        <div style={{ fontSize:'.78rem', color:'#8a8a8a', marginBottom:'16px', display:'flex', alignItems:'center', gap:'5px' }}><AlertTriangle size={12}/> No hay nadie registrado con la cédula <strong style={{ color:'#ffffff' }}>{form.numero_cedula}</strong>. Completa sus datos para crearlo.</div>
        <div style={{ textAlign:'center', marginBottom:'16px' }}>
          <label style={{ cursor:'pointer' }}>
            <input type="file" accept="image/*" onChange={e=>setFotoFile(e.target.files[0])} style={{ display:'none' }}/>
            <div style={{ width:'70px', height:'70px', borderRadius:'50%', overflow:'hidden', background:'#2a2a2a', border:`2px dashed ${fotoFile?'#6fcf3d':'#2a3a4a'}`, margin:'0 auto', display:'flex', alignItems:'center', justifyContent:'center' }}>
              {fotoFile ? <img src={URL.createObjectURL(fotoFile)} style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <Upload size={22} color="#8a8a8a"/>}
            </div>
            <div style={{ fontSize:'.68rem', color:'#8a8a8a', marginTop:'4px' }}>Foto del árbitro</div>
          </label>
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap:'10px', marginBottom:'16px' }}>
          <div><label style={lbl}>Nombre *</label><input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} style={inp} placeholder="Nombre completo"/></div>
          <div><label style={lbl}>Cédula *</label><input value={form.numero_cedula} disabled style={{...inp, background:'#131e2e', color:'#8a8a8a'}}/></div>
          <div><label style={lbl}>Teléfono</label><input value={form.telefono} onChange={e=>setForm(f=>({...f,telefono:e.target.value}))} style={inp} placeholder="Teléfono"/></div>
          <div><label style={lbl}>Ciudad</label><input value={form.city} onChange={e=>setForm(f=>({...f,city:e.target.value}))} style={inp} placeholder="Ciudad"/></div>
        </div>
        <div style={{ background:'rgba(0,221,208,.06)', border:'1px solid rgba(0,221,208,.15)', borderRadius:'8px', padding:'10px 12px', marginBottom:'14px', fontSize:'.75rem', color:'#8a8a8a' }}>
          <b style={{ color:'#6fcf3d' }}>{form.numero_cedula||'cédula'}@golmebol.com</b> · <Key size={10} style={{verticalAlign:'-1px'}}/> <b style={{ color:'#6fcf3d' }}>{form.numero_cedula||'cédula'}</b>
        </div>
        {error && <div style={{ color:'#d93025', fontSize:'.8rem', marginBottom:'10px' }}>{error}</div>}
        <div style={{ display:'flex', gap:'8px' }}>
          <button onClick={handleGuardar} disabled={loading} style={{ flex:1, padding:'10px', background:'#1a73e8', border:'none', borderRadius:'8px', cursor:'pointer', color:'#fff', fontWeight:'700', opacity:loading?.7:1 }}>
            {loading?'Creando...':'Crear árbitro'}
          </button>
          <button onClick={onClose} style={{ padding:'10px 16px', background:'none', border:'1px solid #2a2a2a', borderRadius:'8px', cursor:'pointer', color:'#8a8a8a' }}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}

function CardPartido({ partido, arbitros, onGuardarAsignacion, modoVer, onEditarPlanilla, onCambiarPlanilla, onSubirInforme }) {
  const [abierto, setAbierto] = useState(false)
  // Selector propio en vez de <select> nativo: en algunos celulares (Oppo/
  // ColorOS) abrir el select del sistema sobre esta página oscura dejaba la
  // pantalla en negro. campo actualmente desplegado: 'arbitro1_id' | ... | null
  const [pickerCampo, setPickerCampo] = useState(null)
  // Selección local: los árbitros elegidos NO se guardan de inmediato — solo
  // al presionar "Listo". Antes cada click guardaba en la BD al instante y el
  // partido se pasaba a "Asignados" con un solo árbitro elegido, sin dar
  // tiempo a completar los otros dos.
  const [seleccion, setSeleccion] = useState({ arbitro1_id: partido.arbitro1_id, arbitro2_id: partido.arbitro2_id, arbitro3_id: partido.arbitro3_id })
  const [guardando, setGuardando] = useState(false)
  const p = partido

  useEffect(() => {
    if (abierto) setSeleccion({ arbitro1_id: p.arbitro1_id, arbitro2_id: p.arbitro2_id, arbitro3_id: p.arbitro3_id })
  }, [abierto])
  const esJugado = p.status === 'finished'
  const arb1 = arbitros.find(a=>a.id===p.arbitro1_id)
  const arb2 = arbitros.find(a=>a.id===p.arbitro2_id)
  const arb3 = arbitros.find(a=>a.id===p.arbitro3_id)
  const tieneArbitro = !!(p.arbitro1_id || p.arbitro2_id || p.arbitro3_id)

  return (
    <div style={{
      background:'linear-gradient(180deg, #131e2e 0%, #101a28 100%)',
      border:`1px solid ${!tieneArbitro&&!esJugado?'rgba(232,113,10,.35)':'#1c2937'}`,
      borderRadius:'16px', marginBottom:'10px', overflow:'hidden',
      boxShadow: !tieneArbitro&&!esJugado ? '0 2px 10px rgba(232,113,10,.08)' : '0 2px 8px rgba(0,0,0,.18)',
    }}>
      {/* Encabezado: fecha + torneo/jornada */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px 0' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap' }}>
          <span style={{ fontSize:'.62rem', fontWeight:'700', color:'#6fcf3d', background:'rgba(0,221,208,.08)', borderRadius:'20px', padding:'2px 9px' }}>{p.tournaments?.name}</span>
          {p.matchday && <span style={{ fontSize:'.62rem', color:'#8a8a8a', fontWeight:'600' }}>Jornada {p.matchday}</span>}
          {p.fase && p.fase!=='grupo' && <span style={{ fontSize:'.62rem', color:'#f9a825', fontWeight:'700' }}>{p.fase.toUpperCase()}</span>}
        </div>
        <div style={{ textAlign:'right', flexShrink:0 }}>
          {p.played_at ? (
            <div style={{ fontSize:'.68rem', color:'#8a8a8a', fontWeight:'600' }}>
              {new Date(p.played_at).toLocaleDateString('es-CO',{day:'2-digit',month:'short'})} · {fmtHoraDate(p.played_at)}
            </div>
          ) : <div style={{ fontSize:'.65rem', color:'#8a8a8a' }}>Sin fecha</div>}
        </div>
      </div>

      {/* Partido */}
      <div style={{ display:'flex', alignItems:'center', gap:'10px', padding:'12px 14px' }}>
        <div style={{ flex:1, display:'flex', alignItems:'center', gap:'7px', justifyContent:'flex-end', minWidth:0 }}>
          {p.home?.logo_url && <img src={p.home.logo_url} style={{ width:'24px', height:'24px', objectFit:'contain', flexShrink:0 }}/>}
          <span style={{ fontSize:'.85rem', fontWeight:'700', color:'#ffffff', textAlign:'right', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.home?.name}</span>
        </div>
        <div style={{ fontWeight:'900', fontSize: esJugado?'.95rem':'.72rem', color: esJugado?'#ffffff':'#8a8a8a', background:'#1c2937', padding:'4px 10px', borderRadius:'8px', flexShrink:0, letterSpacing:'.03em' }}>
          {esJugado ? `${p.home_score}-${p.away_score}` : 'VS'}
        </div>
        <div style={{ flex:1, display:'flex', alignItems:'center', gap:'7px', minWidth:0 }}>
          <span style={{ fontSize:'.85rem', fontWeight:'700', color:'#ffffff', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.away?.name}</span>
          {p.away?.logo_url && <img src={p.away.logo_url} style={{ width:'24px', height:'24px', objectFit:'contain', flexShrink:0 }}/>}
        </div>
      </div>

      {/* Pie: ubicación / árbitros asignados + acción */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'10px', padding:'10px 14px', borderTop:'1px solid #1c2937', background:'rgba(0,0,0,.15)' }}>
        <div style={{ display:'flex', flexDirection:'column', gap:'3px', minWidth:0 }}>
          {p.location && <span style={{ fontSize:'.68rem', color:'#8a8a8a', display:'flex', alignItems:'center', gap:'3px' }}><MapPin size={10}/> {p.location}</span>}
          {tieneArbitro && !esJugado && (
            <span style={{ fontSize:'.68rem', color:'#1e8e3e', fontWeight:'600', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', display:'flex', alignItems:'center', gap:'3px' }}><CheckCircle size={10}/> {[arb1?.name,arb2?.name,arb3?.name].filter(Boolean).join(' · ')}</span>
          )}
          {p.planilla_tipo === 'futbol11' && !esJugado && (
            <span style={{ fontSize:'.65rem', color:'#f9a825', fontWeight:'700', display:'flex', alignItems:'center', gap:'3px' }}><Zap size={10}/> Planilla Fútbol 11</span>
          )}
          {!tieneArbitro && !esJugado && <span style={{ fontSize:'.68rem', color:'#e8710a', fontWeight:'600', display:'flex', alignItems:'center', gap:'3px' }}><AlertTriangle size={10}/> Sin árbitro asignado</span>}
        </div>

        {!esJugado && (
          <button onClick={()=>setAbierto(!abierto)}
            style={{
              background: abierto ? '#1a73e8' : (!tieneArbitro ? 'linear-gradient(135deg,#e8710a,#f9a825)' : 'rgba(30,142,62,.12)'),
              border: abierto ? 'none' : (!tieneArbitro ? 'none' : '1px solid #1e8e3e'),
              borderRadius:'10px', padding:'8px 14px', cursor:'pointer',
              color: abierto ? '#fff' : (!tieneArbitro ? '#161616' : '#1e8e3e'),
              fontSize:'.75rem', fontWeight:'800', flexShrink:0, display:'flex', alignItems:'center', gap:'5px',
              boxShadow: !tieneArbitro && !abierto ? '0 2px 8px rgba(232,113,10,.35)' : 'none',
              transition:'transform .1s',
            }}>
            {abierto ? <ChevronUp size={13}/> : <ChevronDown size={13}/>}
            {!tieneArbitro ? 'Asignar' : 'Cambiar'}
          </button>
        )}
        {esJugado && onEditarPlanilla && (
          <button onClick={()=>onEditarPlanilla(p)}
            style={{ background:'none', border:'1px solid #2a2a2a', borderRadius:'10px', padding:'8px 14px', cursor:'pointer', color:'#8a8a8a', fontSize:'.75rem', fontWeight:'700', flexShrink:0, display:'flex', alignItems:'center', gap:'5px' }}>
<Pencil size={12}/> Editar planilla
          </button>
        )}
        {esJugado && onSubirInforme && (
          <button onClick={()=>onSubirInforme(p)}
            style={{ background:'rgba(249,168,37,.1)', border:'1px solid rgba(249,168,37,.5)', borderRadius:'10px', padding:'8px 14px', cursor:'pointer', color:'#f9a825', fontSize:'.75rem', fontWeight:'700', flexShrink:0, display:'flex', alignItems:'center', gap:'5px' }}>
            📝 Subir informe
          </button>
        )}
      </div>

      {/* Panel asignación */}
      {abierto && !esJugado && (
        <div style={{ borderTop:'1px solid #1c2937', padding:'14px', background:'#161616' }}>
          <div style={{ fontSize:'.65rem', fontWeight:'700', color:'#8a8a8a', marginBottom:'10px', textTransform:'uppercase', letterSpacing:'.08em', display:'flex', alignItems:'center', gap:'5px' }}><Circle size={9} color="#f9a825" fill="#f9a825"/> Asignar árbitros</div>

          {onCambiarPlanilla && (
            <div style={{ marginBottom:'12px' }}>
              <div style={{ fontSize:'.62rem', fontWeight:'700', color:'#8a8a8a', marginBottom:'6px', textTransform:'uppercase', letterSpacing:'.08em' }}>Planilla que llenan los árbitros</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px' }}>
                {[
                  { tipo:'salon',    titulo:'Fútbol de salón', sub:'Planilla profesional' },
                  { tipo:'futbol11', titulo:'Fútbol 11',       sub:'Hoja de papel' },
                ].map(op => {
                  const activa = (p.planilla_tipo || 'salon') === op.tipo
                  return (
                    <button key={op.tipo} onClick={()=>{ if (!activa) onCambiarPlanilla(p.id, op.tipo) }}
                      style={{ display:'flex', alignItems:'center', gap:'8px', textAlign:'left', padding:'9px 10px',
                        background: activa ? 'rgba(249,168,37,.12)' : '#1c2937', border:`1px solid ${activa?'#f9a825':'#2a3a4a'}`, borderRadius:'9px', cursor: activa ? 'default' : 'pointer' }}>
                      {activa ? <CheckSquare size={17} color="#f9a825"/> : <Square size={17} color="#8a8a8a"/>}
                      <span style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontSize:'.75rem', fontWeight:'700', color: activa?'#f9a825':'#ffffff' }}>{op.titulo}</div>
                        <div style={{ fontSize:'.62rem', color:'#8a8a8a' }}>{op.sub}</div>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'8px' }}>
            {[
              { campo:'arbitro1_id', label:'Principal' },
              { campo:'arbitro2_id', label:'Asistente 1' },
              { campo:'arbitro3_id', label:'Asistente 2' },
            ].map(({campo,label})=>{
              const val = seleccion[campo]
              const seleccionado = arbitros.find(a=>a.id===val)
              const desplegado   = pickerCampo === campo
              return (
              <div key={campo}>
                <div style={{ fontSize:'.6rem', color:'#8a8a8a', marginBottom:'4px', fontWeight:'600' }}>{label}</div>
                <button type="button" onClick={()=>setPickerCampo(desplegado?null:campo)}
                  style={{ width:'100%', background: desplegado?'#1a73e8':'#1c2937', border:`1px solid ${desplegado?'#1a73e8':val?'#6fcf3d':'#2a3a4a'}`, borderRadius:'8px', padding:'7px 8px', color: desplegado?'#fff':val?'#6fcf3d':'#a9bccb', fontSize:'.72rem', cursor:'pointer', boxSizing:'border-box', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', textAlign:'left' }}>
                  {seleccionado ? seleccionado.name : 'Sin asignar'} {desplegado?'▲':'▼'}
                </button>
              </div>
              )
            })}
          </div>
          {/* Lista de árbitros del campo desplegado (reemplaza al select nativo).
              Sin scroll interno: en algunos celulares (Oppo) el scroll dentro de
              cajas no responde — se muestra completa y se usa el scroll normal
              de la página. */}
          {pickerCampo && (
            <div style={{ marginTop:'10px', background:'#131e2e', border:'1px solid #2a3a4a', borderRadius:'10px' }}>
              <button type="button" onClick={()=>{ setSeleccion(s=>({...s,[pickerCampo]:null})); setPickerCampo(null) }}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 12px', background:'none', border:'none', borderBottom:'1px solid #1c2937', cursor:'pointer', color:'#8a8a8a', fontSize:'.78rem' }}>
                — Sin asignar
              </button>
              {arbitros.map(a=>{
                const actual = seleccion[pickerCampo] === a.id
                return (
                <button key={a.id} type="button" onClick={()=>{ setSeleccion(s=>({...s,[pickerCampo]:a.id})); setPickerCampo(null) }}
                  style={{ display:'flex', alignItems:'center', gap:'8px', width:'100%', textAlign:'left', padding:'9px 12px', background: actual?'rgba(0,221,208,.08)':'none', border:'none', borderBottom:'1px solid #1c2937', cursor:'pointer', color: actual?'#6fcf3d':'#ffffff', fontSize:'.78rem', fontWeight: actual?'700':'500' }}>
                  <div style={{ width:'24px', height:'24px', borderRadius:'50%', overflow:'hidden', background:'#1c2937', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:'.7rem' }}>
                    {(a.photo_face_url||a.photo_url) ? <img src={a.photo_face_url||a.photo_url} style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <Circle size={12} color="#f9a825" fill="#f9a825"/>}
                  </div>
                  <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{a.name}</span>
                  {actual && <Check size={13}/>}
                </button>
                )
              })}
            </div>
          )}
          <button onClick={async()=>{ setGuardando(true); const guardado = await onGuardarAsignacion(p.id, seleccion); setGuardando(false); if (guardado !== false) { setAbierto(false); setPickerCampo(null) } }} disabled={guardando}
            style={{ marginTop:'12px', width:'100%', padding:'9px', background:'#1a73e8', border:'none', borderRadius:'8px', cursor:'pointer', color:'#fff', fontSize:'.78rem', fontWeight:'700', display:'flex', alignItems:'center', justifyContent:'center', gap:'5px', opacity:guardando?.7:1 }}>
            <Check size={13}/> {guardando ? 'Guardando...' : 'Listo'}
          </button>
        </div>
      )}
    </div>
  )
}

function ModalReclamoLider({ partido, arbitros, onClose, onGuardar }) {
  const [arbitroId, setArbitroId] = useState('')
  const [tipo,      setTipo]      = useState('tecnico')
  const [desc,      setDesc]      = useState('')
  const [loading,   setLoading]   = useState(false)

  const arbsPartido = [partido.arbitro1_id, partido.arbitro2_id, partido.arbitro3_id]
    .filter(Boolean).map(aid => arbitros.find(a=>a.id===aid)).filter(Boolean)

  async function handleGuardar() {
    if (!arbitroId || !desc.trim()) return
    setLoading(true)
    await onGuardar(partido, arbitroId, tipo, desc)
    setLoading(false)
  }

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.75)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
      <div style={{ background:'#161616', borderRadius:'16px', padding:'24px', width:'100%', maxWidth:'440px', border:'1px solid rgba(217,48,37,.4)' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'14px' }}>
          <div>
            <div style={{ fontWeight:'700', color:'#ffffff', fontSize:'.95rem', display:'flex', alignItems:'center', gap:'6px' }}><AlertTriangle size={14}/> Registrar reclamo</div>
            <div style={{ fontSize:'.72rem', color:'#8a8a8a', marginTop:'2px' }}>
              {partido.home?.name} vs {partido.away?.name}
              {partido.played_at && ` · ${new Date(partido.played_at).toLocaleDateString('es-CO',{day:'2-digit',month:'short'})}`}
            </div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'#8a8a8a' }}><X size={18}/></button>
        </div>

        {/* Árbitros del partido */}
        <div style={{ marginBottom:'12px' }}>
          <label style={{ fontSize:'.75rem', fontWeight:'600', color:'#8a8a8a', display:'block', marginBottom:'6px' }}>Árbitro reclamado *</label>
          {arbsPartido.length > 0 ? (
            <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
              {arbsPartido.map(a=>(
                <button key={a.id} onClick={()=>setArbitroId(a.id)}
                  style={{ padding:'7px 14px', borderRadius:'8px', border:`1px solid ${arbitroId===a.id?'#d93025':'#2a2a2a'}`, background:arbitroId===a.id?'rgba(217,48,37,.15)':'transparent', color:arbitroId===a.id?'#d93025':'#8a8a8a', cursor:'pointer', fontSize:'.82rem', fontWeight:'600' }}>
                  {a.name}
                </button>
              ))}
            </div>
          ) : (
            <div>
              <div style={{ fontSize:'.75rem', color:'#e8710a', marginBottom:'8px', display:'flex', alignItems:'center', gap:'5px' }}><AlertTriangle size={12}/> Este partido no tiene árbitros asignados — selecciona de la lista:</div>
              <select value={arbitroId} onChange={e=>setArbitroId(e.target.value)}
                style={{ width:'100%', background:'#161616', border:'1px solid #2a2a2a', borderRadius:'8px', padding:'8px 12px', color:'#ffffff', fontSize:'.875rem', outline:'none' }}>
                <option value="">Seleccionar árbitro...</option>
                {arbitros.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}
        </div>

        {/* Tipo */}
        <div style={{ marginBottom:'12px' }}>
          <label style={{ fontSize:'.75rem', fontWeight:'600', color:'#8a8a8a', display:'block', marginBottom:'6px' }}>Tipo de reclamo</label>
          <div style={{ display:'flex', gap:'6px' }}>
            {[{id:'tecnico',label:'Técnico'},{id:'disciplinario',label:'Disciplinario'},{id:'comportamiento',label:'Comportamiento'}].map(t=>(
              <button key={t.id} onClick={()=>setTipo(t.id)}
                style={{ flex:1, padding:'6px', borderRadius:'7px', border:`1px solid ${tipo===t.id?'#e8710a':'#2a2a2a'}`, background:tipo===t.id?'rgba(232,113,10,.15)':'transparent', color:tipo===t.id?'#e8710a':'#8a8a8a', cursor:'pointer', fontSize:'.68rem', fontWeight:'600' }}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Descripción */}
        <div style={{ marginBottom:'16px' }}>
          <label style={{ fontSize:'.75rem', fontWeight:'600', color:'#8a8a8a', display:'block', marginBottom:'4px' }}>Descripción *</label>
          <textarea value={desc} onChange={e=>setDesc(e.target.value)} rows={3}
            style={{ width:'100%', background:'#161616', border:'1px solid #2a2a2a', borderRadius:'8px', padding:'8px 12px', color:'#ffffff', fontSize:'.875rem', outline:'none', resize:'vertical', boxSizing:'border-box' }}
            placeholder="Describe el reclamo en detalle..."/>
        </div>

        <div style={{ fontSize:'.72rem', color:'#8a8a8a', marginBottom:'12px', background:'rgba(232,113,10,.06)', border:'1px solid rgba(232,113,10,.15)', borderRadius:'7px', padding:'8px 10px' }}>
<Smartphone size={11} style={{verticalAlign:'-2px', marginRight:'3px'}}/>El árbitro recibirá una notificación de este reclamo
        </div>

        <div style={{ display:'flex', gap:'8px' }}>
          <button onClick={handleGuardar} disabled={loading||!arbitroId||!desc.trim()}
            style={{ flex:1, padding:'10px', background:'#d93025', border:'none', borderRadius:'8px', cursor:'pointer', color:'#fff', fontWeight:'700', opacity:loading||!arbitroId||!desc.trim()?.5:1 }}>
            {loading?'Registrando...':'Registrar reclamo'}
          </button>
          <button onClick={onClose} style={{ padding:'10px 14px', background:'none', border:'1px solid #2a2a2a', borderRadius:'8px', cursor:'pointer', color:'#8a8a8a' }}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}

// ── Menú de torneos ─────────────────────────────────────────────────────────
// Menú visual de torneos del coordinador: arriba "Dirijo / No dirijo / Todos" y debajo un cuadro por torneo con
// su LOGO. Tocar un logo muestra solo los partidos de ese torneo (volver a tocarlo, o "Todos", los muestra todos).
function LogoTorneo({ url, name, size = 54 }) {
  const iniciales = (name || '?').split(/\s+/).filter(Boolean).map(w => w[0]).join('').substring(0, 2).toUpperCase()
  return (
    <div style={{ width:size, height:size, borderRadius:Math.round(size*.28), background:'#fff', overflow:'hidden', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
      {url
        ? <img src={url} alt="" loading="lazy" decoding="async" style={{ width:'100%', height:'100%', objectFit:'contain', padding:Math.round(size*.07) }}/>
        : <span style={{ fontSize:size*.34, fontWeight:900, color:'#1a3a8a' }}>{iniciales}</span>}
    </div>
  )
}

function MenuTorneos({ grupos, grupo, onGrupo, opciones, valor, totalTodos, onCambiar }) {
  return (
    <div style={{ marginBottom:'14px' }}>
      {/* Dirijo / No dirijo / Todos */}
      <div role="tablist" aria-label="Qué torneos ver" style={{ display:'flex', gap:'4px', background:'#161616', border:'1px solid #2a2a2a', borderRadius:'14px', padding:'4px', marginBottom:'12px' }}>
        {grupos.map(g => {
          const activo = grupo === g.id
          return (
            <button key={g.id} role="tab" aria-selected={activo} onClick={() => onGrupo(g.id)}
              style={{ flex:1, minWidth:0, padding:'9px 4px', borderRadius:'10px', border:'none', cursor:'pointer', fontFamily:'inherit', background:activo ? g.color : 'transparent', color:activo ? '#0b0f17' : '#9fb6cc', fontWeight:800, fontSize:'.76rem', lineHeight:1.15, WebkitTapHighlightColor:'transparent' }}>
              {g.label}
              <span style={{ display:'block', fontSize:'.62rem', fontWeight:700, opacity:.8, marginTop:'2px' }}>{g.n} {g.n === 1 ? 'torneo' : 'torneos'}</span>
            </button>
          )
        })}
      </div>

      {opciones.length === 0 ? (
        <div style={{ textAlign:'center', color:'#8a8a8a', fontSize:'.8rem', padding:'18px 12px', background:'#161616', border:'1px solid #2a2a2a', borderRadius:'12px', lineHeight:1.45 }}>
          {grupo === 'dirijo' ? 'No tienes torneos con partidos. Mira «No dirijo» o «Todos».' : 'No hay torneos con partidos en este grupo.'}
        </div>
      ) : (
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(96px, 1fr))', gap:'8px' }}>
          {/* Todos los torneos del grupo */}
          <button onClick={() => onCambiar('')} aria-pressed={!valor}
            style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:'6px', padding:'10px 6px 9px', borderRadius:'14px', cursor:'pointer', fontFamily:'inherit', background:!valor ? 'rgba(249,168,37,.14)' : '#161616', border:`1.5px solid ${!valor ? '#f9a825' : '#2a2a2a'}`, WebkitTapHighlightColor:'transparent' }}>
            <div style={{ width:54, height:54, borderRadius:15, background:'#2a2a2a', display:'flex', alignItems:'center', justifyContent:'center' }}><Trophy size={24} color="#f9a825"/></div>
            <div style={{ fontSize:'.7rem', fontWeight:800, color:'#ffffff', lineHeight:1.2 }}>Todos</div>
            <span style={{ fontSize:'.66rem', fontWeight:800, color:'#0b0f17', background:'#f9a825', borderRadius:'9px', padding:'1px 8px' }}>{totalTodos} por jugar</span>
          </button>
          {opciones.map(o => {
            const activo = valor === o.id
            return (
              <button key={o.id} onClick={() => onCambiar(activo ? '' : o.id)} aria-pressed={activo}
                style={{ position:'relative', display:'flex', flexDirection:'column', alignItems:'center', gap:'6px', padding:'10px 6px 9px', borderRadius:'14px', cursor:'pointer', fontFamily:'inherit', minWidth:0, background:activo ? 'rgba(249,168,37,.14)' : '#161616', border:`1.5px solid ${activo ? '#f9a825' : '#2a2a2a'}`, boxShadow:activo ? '0 0 0 3px rgba(249,168,37,.14)' : 'none', opacity:o.vencido && !activo ? .75 : 1, WebkitTapHighlightColor:'transparent' }}>
                <LogoTorneo url={o.logo} name={o.name}/>
                <div style={{ width:'100%', fontSize:'.68rem', fontWeight:700, color:'#ffffff', lineHeight:1.2, display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden', overflowWrap:'anywhere', minHeight:'1.6em' }}>{o.name}</div>
                <div style={{ display:'flex', gap:'4px', alignItems:'center', justifyContent:'center' }}>
                  <span title="Sin jugar" style={{ fontSize:'.66rem', fontWeight:800, color:'#ffb066', background:'rgba(232,113,10,.16)', borderRadius:'9px', padding:'1px 7px' }}>{o.n} <span style={{ fontWeight:600, opacity:.8 }}>por jugar</span></span>
                </div>
                <span title="Jugados" style={{ fontSize:'.62rem', fontWeight:700, color:'#7fb2ff' }}>{o.j} jugado{o.j === 1 ? '' : 's'}</span>
                {o.tag && <span style={{ fontSize:'.54rem', fontWeight:800, color:'#f9a825', background:'rgba(249,168,37,.12)', border:'1px solid rgba(249,168,37,.4)', borderRadius:'7px', padding:'1px 6px', textTransform:'uppercase', letterSpacing:'.03em', whiteSpace:'nowrap' }}>{o.tag}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function ArbitroLiderPage() {
  const navigate   = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [lider,    setLider]    = useState(null)
  const [partidos, setPartidos] = useState([])
  const [arbitros, setArbitros] = useState([])
  // Pestaña y torneo escogidos se recuerdan: si el celular recarga la página al volver de WhatsApp, no hay que volver a escogerlos.
  const [tab,      setTab]      = useEstadoUI('gm_ui_lider_tab', 'sin_asignar')
  const [loading,  setLoading]  = useState(true)
  const [showNuevo,setShowNuevo]= useState(false)
  const [msg,      setMsg]      = useState(null)
  const [uploading,setUploading]= useState(null)
  const [busqArb,      setBusqArb]      = useState('')
  const [torneoFiltro, setTorneoFiltro] = useEstadoUI('gm_ui_lider_torneo', '')
  const [modalRec,     setModalRec]     = useState(null)
  const [modalResetArb, setModalResetArb] = useState(null)   // árbitro al que se le va a reiniciar la contraseña
  const [reseteando,    setReseteando]    = useState(false)
  const [reclamosMap,  setReclamosMap]  = useState({})
  const [planillaPartido, setPlanillaPartido] = useState(null)
  const [informePartido, setInformePartido] = useState(null)   // partido ya cerrado al que se le sube SOLO el informe
  // Qué torneos ve este coordinador (ver lib/torneosCoordinador.js)
  const [torneosInfo, setTorneosInfo] = useState(null)   // { [id]: { status, archivado } } (null = no se pudo leer)
  const [misTorneos,  setMisTorneos]  = useState(null)   // Set de torneos que ya manejó (null = falta correr la migración)
  const [soltados,    setSoltados]    = useState(new Set()) // torneos que marcó «Ya no lo dirijo»
  const [grupoTorneos, setGrupoTorneos] = useEstadoUI('gm_ui_lider_grupo', 'dirijo') // dirijo | nodirijo | todos
  // Dentro de un torneo: qué botón se tocó (por jugar / jugados) y en qué escenario/cancha. Va atado al torneo para reiniciarse solo al cambiar de torneo
  const [selTorneo, setSelTorneo] = useState({ t:'', est:'', sede:'' })
  useRestaurarScroll('gm_ui_lider_scroll', !loading)
  const liderRef = useRef(null) // para refrescar en segundo plano sin depender del closure del efecto

  function abrirPlanilla(p) {
    reclamarTorneo(p.tournament_id)
    setPlanillaPartido(p)
    // Copia liviana del partido para poder reabrir la planilla DE INMEDIATO
    // si el celular recarga la página, sin esperar la red — la planilla misma
    // ya trae su propio borrador guardado.
    try { localStorage.setItem(`planilla_partido_shell_${p.id}`, JSON.stringify(p)) } catch (e) {}
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('planilla', p.id); return n }, { replace: true })
  }
  function cerrarPlanilla() {
    if (planillaPartido) { try { localStorage.removeItem(`planilla_partido_shell_${planillaPartido.id}`) } catch (e) {} }
    setPlanillaPartido(null)
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete('planilla'); return n }, { replace: true })
    refrescarSilencioso() // sin pantalla de "Cargando...": la lista se actualiza por detrás
  }

  useEffect(() => {
    const matchId = searchParams.get('planilla')
    if (matchId) {
      // Restauro instantáneo desde la copia local; la consulta de abajo solo
      // reconfirma en 2do plano.
      try {
        const cached = localStorage.getItem(`planilla_partido_shell_${matchId}`)
        if (cached) setPlanillaPartido(JSON.parse(cached))
      } catch (e) {}

      supabase.from('matches')
        .select('*, tournaments(id,name,modalidad), home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)')
        .eq('id', matchId).single()
        .then(({ data }) => {
          if (data) {
            setPlanillaPartido(data)
            try { localStorage.setItem(`planilla_partido_shell_${matchId}`, JSON.stringify(data)) } catch (e) {}
          }
        })
    }
    fetchTodo()
    // Al volver de otra app (WhatsApp, etc.) NO se debe mostrar la pantalla de
    // carga completa ni revalidar sesión por red — eso puede fallar justo al
    // reconectar y expulsar al líder al login sin motivo, borrando de paso lo
    // que tuviera abierto (una planilla, un formulario). Ver refrescarSilencioso.
    function onPageShow(e) { if (e.persisted) refrescarSilencioso() }
    function onVisibility() { if (document.visibilityState === 'visible') refrescarSilencioso() }
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pageshow', onPageShow)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  async function fetchTodo() {
    setLoading(true)
    // La sesión se lee del propio teléfono (getSession): getUser() iba a la red en cada entrada.
    const { data:{ session } } = await supabase.auth.getSession()
    const user = session?.user
    if (!user) { navigate('/jugador/login'); return }
    // Perfil, partidos, torneos, reclamos y árbitros salen TODOS A LA VEZ (antes eran ~8 consultas una detrás de otra).
    const pPerfil = supabase.from('players').select('*').eq('user_id', user.id).single()
    const liderIdP = pPerfil.then(r => r.data?.id || null, () => null)
    const [{ data:p }] = await Promise.all([pPerfil, fetchPartidos(liderIdP), fetchArbitros()])
    if (!p||!p.es_arbitro_lider) { navigate('/jugador/login'); return }
    setLider(p)
    liderRef.current = p
    setLoading(false)
  }

  // Refresco en segundo plano (al volver de otra app): sin pantalla de carga
  // y sin revalidar sesión por red.
  async function refrescarSilencioso() {
    if (!liderRef.current) return
    await Promise.all([fetchPartidos(), fetchArbitros()])
  }

  async function fetchPartidos(liderIdP = Promise.resolve(liderRef.current?.id || null)) {
    // Lo que no depende de lo demás sale a la vez: estado de los torneos, torneos que ya manejó este coordinador y reclamos.
    const pTorneos = (async () => {
      let r = await supabase.from('tournaments').select('id, status, archivado')
      if (r.error) r = await supabase.from('tournaments').select('id, status') // sin la columna archivado
      return r
    })()
    const pMios = liderIdP.then(async id => {
      if (!id) return null
      let r = await supabase.from('torneo_coordinadores').select('tournament_id, dirige').eq('coordinador_id', id)
      if (r.error && /dirige/i.test(r.error.message || '')) r = await supabase.from('torneo_coordinadores').select('tournament_id').eq('coordinador_id', id) // falta correr migracion_torneo_coordinadores_dirige.sql
      return r
    })
    const pReclamos = supabase.from('arbitro_reclamos').select('match_id, estado, arbitro_id, registrado_por')

    // Los partidos de torneos finalizados o archivados NO se muestran nunca (ver clasificarTorneos): ya no se descargan,
    // y era la parte más pesada de la entrada (todo el historial de todos los torneos).
    const rT = await pTorneos
    let abiertos = null
    if (!rT.error) {
      const ids = (rT.data||[]).filter(t => !(t.status === 'finished' || t.archivado)).map(t => t.id)
      if (ids.length <= 300) abiertos = ids
    }
    // Sin firmas ni planillas completas (ver partidosLivianos.js)
    const q = traerPartidosLivianos('tournaments(id,name,modalidad,logo_url), home:home_team_id(id,name,logo_url), away:away_team_id(id,name,logo_url)',
      b => { const x = b.order('played_at', { ascending: true }); return abiertos ? x.in('tournament_id', abiertos) : x })
    const [{ data }, rC, { data: recs }] = await Promise.all([q, pMios, pReclamos])

    setPartidos(data||[])
    setTorneoFiltro(f => (f && !(data||[]).some(p => p.tournament_id === f)) ? '' : f) // el torneo recordado ya no tiene partidos
    // Si algo de esto falla, no se oculta nada: mejor ver de más que quedarse sin torneos.
    if (!rT.error) setTorneosInfo(Object.fromEntries((rT.data||[]).map(t => [t.id, { status: t.status, archivado: !!t.archivado }])))
    if (rC) {
      setMisTorneos(rC.error ? null : new Set((rC.data||[]).filter(r => r.dirige !== false).map(r => r.tournament_id)))
      if (!rC.error) setSoltados(new Set((rC.data||[]).filter(r => r.dirige === false).map(r => r.tournament_id)))
    }
    const rm = {}
    ;(recs||[]).forEach(r => { if (!rm[r.match_id]) rm[r.match_id] = []; rm[r.match_id].push(r) })
    setReclamosMap(rm)
  }

  async function fetchArbitros() {
    const { data } = await supabase.from('players').select('id,name,photo_url,photo_face_url,activo_membresia,fecha_vencimiento,numero_cedula,telefono')
      .or('rol.eq.arbitro,es_arbitro.eq.true').order('name')
    // La lista sale de una; los conteos de partidos por árbitro llegan por detrás (no frenan la entrada).
    setArbitros(prev => {
      const previo = new Map(prev.map(a => [a.id, a.stats]))
      return (data||[]).map(a => ({ ...a, stats: previo.get(a.id) || { total:0, jugados:0 } }))
    })
    cargarStatsArbitros()
  }

  // Cuántos partidos ha tenido cada árbitro (de todos los torneos). Solo se piden los partidos que tienen árbitro.
  async function cargarStatsArbitros() {
    const { data: stats } = await supabase.from('matches').select('arbitro1_id,arbitro2_id,arbitro3_id,status')
      .or('arbitro1_id.not.is.null,arbitro2_id.not.is.null,arbitro3_id.not.is.null')
    const countMap = {}
    ;(stats||[]).forEach(m=>{
      [m.arbitro1_id,m.arbitro2_id,m.arbitro3_id].filter(Boolean).forEach(aid=>{
        if (!countMap[aid]) countMap[aid]={total:0,jugados:0}
        countMap[aid].total++
        if (m.status==='finished') countMap[aid].jugados++
      })
    })
    setArbitros(prev => prev.map(a => ({ ...a, stats: countMap[a.id] || { total:0, jugados:0 } })))
  }

  // Anota que este coordinador maneja el torneo (asignó árbitros, abrió una planilla, etc.).
  // Si la tabla aún no existe (migración sin correr) no pasa nada.
  async function reclamarTorneo(tournamentId) {
    const yo = liderRef.current
    if (!yo || !tournamentId) return
    if (misTorneos && misTorneos.has(tournamentId)) return true
    let { error } = await supabase.from('torneo_coordinadores')
      .upsert({ tournament_id: tournamentId, coordinador_id: yo.id, dirige: true }, { onConflict: 'tournament_id,coordinador_id' })
    if (error && /dirige/i.test(error.message || '')) // falta correr migracion_torneo_coordinadores_dirige.sql: se guarda como antes
      ({ error } = await supabase.from('torneo_coordinadores').upsert({ tournament_id: tournamentId, coordinador_id: yo.id }, { onConflict: 'tournament_id,coordinador_id', ignoreDuplicates: true }))
    if (!error) {
      setMisTorneos(prev => new Set([...(prev || []), tournamentId]))
      setSoltados(prev => { if (!prev.has(tournamentId)) return prev; const n = new Set(prev); n.delete(tournamentId); return n })
    }
    return !error
  }

  // Botón «Yo lo dirijo»
  async function marcarComoMio(tournamentId, nombre) {
    const ok = await reclamarTorneo(tournamentId)
    if (ok) showMsgFn(`OK|Ahora diriges ${nombre || 'este torneo'}`)
    else showMsgFn('No se pudo marcar el torneo. Revisa tu conexión (o que la migración de coordinadores esté corrida)', 'err')
  }

  // Botón «Ya no lo dirijo»: el torneo pasa a «Torneos que no dirijo» (queda guardado, no se vuelve a meter solo
  // a menos que asignes árbitros, abras una planilla o toques «Yo lo dirijo»).
  async function soltarTorneo(tournamentId, nombre) {
    const yo = liderRef.current
    if (!yo || !tournamentId) return
    const { error } = await supabase.from('torneo_coordinadores')
      .upsert({ tournament_id: tournamentId, coordinador_id: yo.id, dirige: false }, { onConflict: 'tournament_id,coordinador_id' })
    if (error) {
      showMsgFn(/dirige/i.test(error.message || '') ? 'Falta correr migracion_torneo_coordinadores_dirige.sql en Supabase para poder soltar torneos' : 'No se pudo guardar. Revisa tu conexión', 'err', 7000)
      return
    }
    setSoltados(prev => new Set([...prev, tournamentId]))
    setMisTorneos(prev => { if (!prev) return prev; const n = new Set(prev); n.delete(tournamentId); return n })
    showMsgFn(`OK|Ya no diriges ${nombre || 'este torneo'} — lo encuentras en «Torneos que no dirijo»`)
  }

  // La tabla de partidos solo deja editar al dueño del torneo, así que el coordinador guarda por una
  // función de la base con su propio permiso (migracion_asignar_arbitros.sql): guarda los árbitros y
  // avisa a los que quedaron asignados. Antes el guardado directo era rechazado por la base SIN dar error:
  // el "Listo" parecía funcionar y el partido volvía a salir "Sin árbitro". Ahora se verifica y se avisa.
  const faltaFuncion = e => !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|schema cache|does not exist/i.test(e.message || ''))

  // Cambia un partido en pantalla al instante (sin esperar a la base ni recargar todo).
  function parchePartido(matchId, campos) {
    setPartidos(prev => prev.map(p => p.id === matchId ? { ...p, ...campos } : p))
  }

  // Guarda al instante en pantalla (el partido pasa a "Asignados" y el panel se cierra ya) y manda el
  // guardado a la base en segundo plano. Si la base lo rechaza, se devuelve todo como estaba y se avisa.
  // Antes se esperaba a guardar Y a recargar partidos, torneos, coordinadores y reclamos uno tras otro.
  function handleGuardarAsignacion(matchId, seleccion) {
    const a1 = seleccion.arbitro1_id || null, a2 = seleccion.arbitro2_id || null, a3 = seleccion.arbitro3_id || null
    const antes = partidos.find(p => p.id === matchId)
    if (!antes) return false
    const previos = { arbitro1_id: antes.arbitro1_id, arbitro2_id: antes.arbitro2_id, arbitro3_id: antes.arbitro3_id }
    const nuevos = { arbitro1_id: a1, arbitro2_id: a2, arbitro3_id: a3 }
    const idsAntes = Object.values(previos).filter(Boolean), idsDespues = Object.values(nuevos).filter(Boolean)
    const ajustarConteo = (quitar, poner) => setArbitros(prev => prev.map(a => {
      const d = (poner.filter(x => x === a.id).length) - (quitar.filter(x => x === a.id).length)
      return d ? { ...a, stats: { ...a.stats, total: Math.max(0, (a.stats?.total || 0) + d) } } : a
    }))
    parchePartido(matchId, nuevos)
    ajustarConteo(idsAntes, idsDespues)
    ;(async () => {
      let ok = false, avisados = 0, detalle = ''
      const { data, error } = await supabase.rpc('asignar_arbitros_partido', { p_match_id: matchId, p_arbitro1: a1, p_arbitro2: a2, p_arbitro3: a3 })
      if (!error) { ok = true; avisados = data?.avisados || 0 }
      else if (faltaFuncion(error)) {
        // Función aún no creada en la base: guardado directo, pero comprobando que de verdad guardó
        const { data: filas, error: err2 } = await supabase.from('matches').update(nuevos).eq('id', matchId).select('id')
        if (err2) detalle = err2.message
        else if (!filas || filas.length === 0) detalle = 'la base no permite guardar (falta correr migracion_asignar_arbitros.sql)'
        else ok = true
      } else detalle = error.message
      if (!ok) {
        parchePartido(matchId, previos)
        ajustarConteo(idsDespues, idsAntes)
        showMsgFn('No se guardó la asignación: ' + detalle, 'error', 7000)
        return
      }
      reclamarTorneo(antes.tournament_id)
      showMsgFn(avisados > 0 ? `Árbitros asignados — ${avisados} avisado${avisados === 1 ? '' : 's'}` : 'Árbitros asignados')
    })()
    return true
  }

  // Planilla que llenan los árbitros de un partido: 'salon' (profesional) o 'futbol11' (hoja de papel).
  function handleCambiarPlanilla(matchId, tipo) {
    const antes = partidos.find(p => p.id === matchId)
    if (!antes) return
    const previo = antes.planilla_tipo || null
    parchePartido(matchId, { planilla_tipo: tipo })
    ;(async () => {
      let ok = false, detalle = ''
      const { error } = await supabase.rpc('marcar_planilla_tipo', { p_match_id: matchId, p_tipo: tipo })
      if (!error) ok = true
      else if (faltaFuncion(error)) detalle = 'falta correr migracion_planilla_papel.sql en Supabase'
      else detalle = error.message
      if (!ok) { parchePartido(matchId, { planilla_tipo: previo }); showMsgFn('No se guardó el cambio: ' + detalle, 'error', 7000); return }
      reclamarTorneo(antes.tournament_id)
    })()
  }

  // Árbitro que olvidó su contraseña: queda igual a su cédula y debe cambiarla al entrar.
  // Se hace en una función del servidor (reset-arbitro-password) que revisa que quien pide sea coordinador o admin.
  async function handleResetArbitro(arb) {
    setReseteando(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('https://obvlyexpbbdhxwijjqyd.supabase.co/functions/v1/reset-arbitro-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({ player_id: arb.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 404) showMsgFn('No se pudo reiniciar: la función "reset-arbitro-password" aún no está publicada en Supabase (Edge Functions).', 'error', 9000)
      else if (!res.ok || data.error) showMsgFn('No se pudo reiniciar: ' + (data.error || data.message || `error ${res.status}`), 'error', 7000)
      else showMsgFn(`Contraseña de ${arb.name} reiniciada: ahora es su cédula`, 'ok', 5000)
    } catch (e) {
      showMsgFn('No se pudo reiniciar: ' + (e?.message || 'sin conexión'), 'error', 7000)
    }
    setReseteando(false)
    setModalResetArb(null)
  }

  async function handleActivar(arb) {
    // Los árbitros son gratis: sin membresía ni fecha de vencimiento. Si ya
    // tiene cuenta creada, basta con marcarlo activo; si no, se le crea con
    // una contraseña inicial (puede cambiarla luego con su cédula).
    try {
      if (arb.user_id) {
        await supabase.from('players').update({ activo_membresia:true, fecha_vencimiento:null }).eq('id',arb.id)
      } else {
        const email = `${arb.numero_cedula}@golmebol.com`
        const { data:authData, error:authErr } = await supabase.auth.signUp({ email, password:String(arb.numero_cedula), options:{ data:{player_id:arb.id,rol:'arbitro'} } })
        if (authErr) throw authErr
        await supabase.from('players').update({ user_id:authData.user?.id, activo_membresia:true, fecha_vencimiento:null, primer_ingreso:true }).eq('id',arb.id)
      }
      showMsgFn('OK|Acceso activado (gratis)'); fetchArbitros()
    } catch(e) { showMsgFn('Error: '+e.message,'error') }
  }

  async function handleFoto(arb, file) {
    if (!file) return
    setUploading(arb.id)
    const path = `fotos/${arb.id}.${file.name.split('.').pop()}`
    const {error} = await supabase.storage.from('players').upload(path,file,{upsert:true})
    if (!error) {
      const {data:u} = supabase.storage.from('players').getPublicUrl(path)
      await supabase.rpc('lider_foto_arbitro', { p_player_id: arb.id, p_photo_url: u.publicUrl })
      fetchArbitros()
    }
    setUploading(null)
  }

  function showMsgFn(text,type='ok',ms=3000) { setMsg({text,type}); setTimeout(()=>setMsg(null),ms) }

  async function registrarReclamo(partido, arbitroId, tipo, desc) {
    if (!arbitroId || !desc.trim()) return
    // Insertar reclamo
    const { data: rec } = await supabase.from('arbitro_reclamos').insert({
      match_id: partido.id, arbitro_id: arbitroId, descripcion: desc,
      tipo, estado: 'abierto', registrado_por: lider?.id,
    }).select().single()
    // Notificar al árbitro
    const arb = arbitros.find(a=>a.id===arbitroId)
    if (arb) {
      await supabase.from('notificaciones').insert({
        player_id: arbitroId,
        titulo: 'Reclamo registrado',
        mensaje: `Se registró un reclamo en el partido ${partido.home?.name} vs ${partido.away?.name}. Tipo: ${tipo}. "${desc}"`,
        tipo: 'reclamo',
        referencia_id: rec?.id,
      })
    }
    reclamarTorneo(partido.tournament_id)
    showMsgFn('Reclamo registrado — árbitro notificado')
    setModalRec(null)
    fetchPartidos()
  }

  if (loading) return <PantallaCargando/>

  // Solo torneos que este coordinador maneja y torneos nuevos que aún no inician
  const clasif = clasificarTorneos({
    partidos, torneosInfo, misTorneos, soltados, yoId: lider?.id,
    reclamos: Object.values(reclamosMap).flat(),
  })
  // Dirijo = los que ya manejó + los nuevos que aún no inician · No dirijo = en curso con otro coordinador · Todos = los dos
  const grupoDe = c => (c === 'ajeno' ? 'nodirijo' : (c === 'mio' || c === 'nuevo') ? 'dirijo' : null)
  const nTorneosGrupo = g => Object.keys(clasif).filter(t => { const gr = grupoDe(clasif[t]); return gr && (g === 'todos' || g === gr) }).length
  const gruposMenu = [
    { id:'dirijo',   label:'Torneos que dirijo',    color:'#f9a825', n:nTorneosGrupo('dirijo') },
    { id:'nodirijo', label:'Torneos que no dirijo', color:'#7fb2ff', n:nTorneosGrupo('nodirijo') },
    { id:'todos',    label:'Todos',                 color:'#8fe3a0', n:nTorneosGrupo('todos') },
  ]
  const visible = p => { const gr = grupoDe(clasif[p.tournament_id]); return !!gr && (grupoTorneos === 'todos' || grupoTorneos === gr) }
  const partidosVis = partidos.filter(visible)

  // Filtrar por torneo (si el recordado ya no se muestra, vale "todos")
  const filtroVigente = torneoFiltro && partidosVis.some(p => p.tournament_id === torneoFiltro) ? torneoFiltro : ''
  const partsFiltrados = filtroVigente ? partidosVis.filter(p=>p.tournament_id===filtroVigente) : partidosVis

  const sinAsignar = partsFiltrados.filter(p=>p.status!=='finished'&&!p.arbitro1_id&&!p.arbitro2_id&&!p.arbitro3_id)
  const asignados  = partsFiltrados.filter(p=>p.status!=='finished'&&(p.arbitro1_id||p.arbitro2_id||p.arbitro3_id))
  const jugados    = partsFiltrados.filter(p=>p.status==='finished')
  const pendTodos  = partsFiltrados.filter(p=>p.status!=='finished')

  const torneos = [...new Map(partidosVis.map(p=>[p.tournament_id,p.tournaments])).values()]

  // Opciones del selector: solo torneos con partidos en la pestaña actual
  // Un cuadro por torneo, igual en todas las pestañas: cuántos partidos le faltan por jugar (n) y cuántos ya se jugaron (j).
  const inicioHoy = new Date(); inicioHoy.setHours(0,0,0,0)
  const opcionesTorneo = torneos.map(t => {
    const todos = partidosVis.filter(p => p.tournament_id === t.id)
    const pend = todos.filter(p => p.status !== 'finished')
    const fechas = pend.map(p => p.played_at).filter(Boolean).sort()
    // la fecha del próximo partido sin jugar (>= hoy); si todos están vencidos, el último
    const proximas = fechas.filter(f => new Date(f) >= inicioHoy)
    const fecha = proximas[0] || fechas[fechas.length-1] || null
    return { id:t.id, name:t.name, logo:t.logo_url, n:pend.length, j:todos.length - pend.length, fecha, vencido: !!pend.length && !proximas.length && !!fechas.length,
             tag: clasif[t.id]==='ajeno' ? 'no dirijo' : clasif[t.id]==='nuevo' ? 'nuevo' : (grupoTorneos==='todos' ? 'dirijo' : '') }
  })
  .filter(o => o.n + o.j > 0)
  .sort((a,b) => {
    if ((a.n > 0) !== (b.n > 0)) return a.n > 0 ? -1 : 1 // los que ya no tienen partidos por jugar, al final
    if (a.vencido !== b.vencido) return a.vencido ? 1 : -1 // primero los que tienen partido próximo; los vencidos después
    return (new Date(a.fecha||8.64e15) - new Date(b.fecha||8.64e15)) || a.name.localeCompare(b.name)
  })
  const totalTab = partidosVis.filter(p => p.status !== 'finished').length

  // Tarjeta de un partido jugado (con sus reclamos y el botón de reclamo)
  const renderJugado = p => {
              const tieneReclamo = reclamosMap[p.id]?.length > 0
              const recAbierto   = reclamosMap[p.id]?.some(r=>r.estado==='abierto')
              const tieneArbitro = p.arbitro1_id||p.arbitro2_id||p.arbitro3_id
              return (
                <div key={p.id} style={{ marginBottom:'8px', borderRadius:'12px', overflow:'hidden', border:`1px solid ${recAbierto?'rgba(217,48,37,.5)':tieneReclamo?'rgba(217,48,37,.2)':'#2a2a2a'}`, background:recAbierto?'rgba(217,48,37,.05)':'transparent' }}>
                  <CardPartido partido={p} arbitros={arbitros} onGuardarAsignacion={handleGuardarAsignacion} onEditarPlanilla={abrirPlanilla} onSubirInforme={setInformePartido}/>
                  <div style={{ padding:'6px 14px 10px', borderTop:'0.5px solid #2a2a2a', display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px' }}>
                      <div style={{ display:'flex', gap:'5px', flexWrap:'wrap', flex:1 }}>
                        {(reclamosMap[p.id]||[]).map((r,i)=>{
                          const arb = arbitros.find(a=>a.id===r.arbitro_id)
                          return <span key={i} style={{ fontSize:'.62rem', color:r.estado==='abierto'?'#d93025':r.estado==='resuelto'?'#1e8e3e':'#8a8a8a', background:r.estado==='abierto'?'rgba(217,48,37,.1)':'rgba(122,154,181,.08)', borderRadius:'5px', padding:'2px 7px', display:'inline-flex', alignItems:'center', gap:'3px' }}><AlertTriangle size={9}/> {arb?.name?.split(' ')[0]||'Árb.'} · {r.estado}</span>
                        })}
                      </div>
                      <button onClick={()=>setModalRec(p)} style={{ padding:'4px 10px', background:'none', border:'1px solid #d93025', borderRadius:'7px', cursor:'pointer', color:'#d93025', fontSize:'.72rem', fontWeight:'700', flexShrink:0, display:'flex', alignItems:'center', gap:'4px' }}><AlertTriangle size={11}/> Reclamo</button>
                    </div>
                </div>
              )
  }

  // Con un torneo escogido (tocando su logo) se ven TODOS sus partidos juntos: primero los que faltan por jugar y después los jugados
  const vistaTorneo = tab !== 'arbitros' && !!filtroVigente
  const tData = vistaTorneo ? partsFiltrados : []
  const torneoSinJugar = tData.filter(p => p.status !== 'finished')
  const torneoJugados = tData.filter(p => p.status === 'finished')

  const tabData = {
    sin_asignar: { lista:sinAsignar, color:'#e8710a', empty:'Todos los partidos tienen árbitro asignado' },
    asignados:   { lista:asignados,  color:'#1e8e3e', empty:'Sin partidos asignados pendientes' },
    jugados:     { lista:jugados,    color:'#1a73e8', empty:'Sin partidos jugados' },
    arbitros:    { lista:null,       color:'#f9a825', empty:'' },
  }

  return (
    <PaginaPanel>
      {msg && <div style={{ position:'fixed', top:'20px', right:'20px', zIndex:600, padding:'12px 20px', background:msg.type==='ok'?'#e6f4ea':'#fce8e6', color:msg.type==='ok'?'#1e8e3e':'#d93025', borderRadius:'10px', fontWeight:'600', fontSize:'.875rem', boxShadow:'0 4px 16px rgba(0,0,0,.3)' }}>{msg.text.replace('OK|','')}</div>}
      {/* Modal reclamo */}
      {modalResetArb && (
        <div onClick={()=>!reseteando&&setModalResetArb(null)} style={{ position:'fixed', inset:0, zIndex:700, background:'rgba(0,0,0,.65)', display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:'#161616', border:'1px solid #2a2a2a', borderRadius:'14px', padding:'20px', width:'100%', maxWidth:'360px' }}>
            <div style={{ fontWeight:'800', color:'#fff', fontSize:'1rem', marginBottom:'8px', display:'flex', alignItems:'center', gap:'6px' }}><Key size={16}/> Reiniciar contraseña</div>
            <div style={{ color:'#9fb6cc', fontSize:'.84rem', lineHeight:1.5, marginBottom:'16px' }}>
              La contraseña de <b style={{color:'#fff'}}>{modalResetArb.name}</b> volverá a ser su cédula{modalResetArb.numero_cedula ? <> (<b style={{color:'#fff'}}>{modalResetArb.numero_cedula}</b>)</> : ''}. Al entrar, la app le pedirá crear una nueva.
            </div>
            <div style={{ display:'flex', gap:'8px' }}>
              <button onClick={()=>setModalResetArb(null)} disabled={reseteando}
                style={{ flex:1, padding:'10px', background:'none', border:'1px solid #3a5470', borderRadius:'10px', color:'#9fb6cc', fontWeight:'700', fontSize:'.85rem', cursor:'pointer' }}>Cancelar</button>
              <button onClick={()=>handleResetArbitro(modalResetArb)} disabled={reseteando}
                style={{ flex:1, padding:'10px', background:'#1a73e8', border:'none', borderRadius:'10px', color:'#fff', fontWeight:'700', fontSize:'.85rem', cursor:reseteando?'not-allowed':'pointer', opacity:reseteando?.7:1 }}>{reseteando?'Reiniciando...':'Sí, reiniciar'}</button>
            </div>
          </div>
        </div>
      )}

      {modalRec && (
        <ModalReclamoLider
          partido={modalRec}
          arbitros={arbitros}
          onClose={()=>setModalRec(null)}
          onGuardar={registrarReclamo}
        />
      )}

      {showNuevo && <ModalNuevoArbitro onClose={()=>setShowNuevo(false)} onCreado={()=>{ showMsgFn('Árbitro creado'); fetchArbitros() }}/>}

      {informePartido && (
        <div style={{ position:'fixed', inset:0, zIndex:9600, overflowY:'auto', background:'#0a0a0a' }}>
          <InformeSolo partido={informePartido} onVolver={() => setInformePartido(null)}/>
        </div>
      )}

      {planillaPartido && (
        // Fútbol de salón (profesional) por defecto en cuentas de árbitro; Fútbol 11 (hoja de papel) si el coordinador la eligió
        <PlanillaSegunPartido
          contexto="arbitro"
          partido={planillaPartido}
          onClose={cerrarPlanilla}
          onGuardarResultado={() => {}}
        />
      )}

      <EncabezadoPanel nombre={lider?.name} rol={lider?.genero === 'Femenino' ? 'Coordinadora de árbitros' : 'Coordinador de árbitros'}
        icono={<Crown size={22} color={G.gold}/>} usuario={lider} actual="arbitro_lider"
        onLogout={async()=>{ await supabase.auth.signOut(); navigate('/jugador/login') }}/>

      <div style={{ maxWidth:'700px', margin:'0 auto', padding:'22px 16px' }}>

        <Saludo nombre={lider?.name?.split(' ')[0] || ''} texto="Toca un número para ver esos partidos"/>

        {/* Resumen en 4 tarjetas */}
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', marginBottom:'18px' }}>
          {[
            { label:'Sin árbitro', value:sinAsignar.length, color:'#e8710a', bg:'rgba(232,113,10,.1)', border:'rgba(232,113,10,.3)', icon:AlertTriangle, tab:'sin_asignar' },
            { label:'Asignados',   value:asignados.length,  color:'#1e8e3e', bg:'rgba(30,142,62,.1)',  border:'rgba(30,142,62,.3)',  icon:CheckCircle, tab:'asignados' },
            { label:'Jugados',     value:jugados.length,    color:'#1a73e8', bg:'rgba(26,115,232,.1)', border:'rgba(26,115,232,.3)', icon:ClipboardList, tab:'jugados' },
            { label:'Árbitros',    value:arbitros.length,   color:'#f9a825', bg:'rgba(249,168,37,.1)', border:'rgba(249,168,37,.3)', icon:Circle, tab:'arbitros' },
          ].map(s=>(
            <div key={s.tab} onClick={()=>{ setTab(s.tab); setTorneoFiltro('') }}
              style={{ background:tab===s.tab?s.bg:'#161616', border:`1px solid ${tab===s.tab?s.border:'#2a2a2a'}`, borderRadius:'16px', padding:'16px 12px', textAlign:'center', cursor:'pointer', transition:'all .15s' }}>
              <div style={{ marginBottom:'2px', display:'flex', justifyContent:'center' }}><s.icon size={20} color={s.color}/></div>
              <div style={{ fontSize:'2.3rem', fontWeight:'900', color:s.color, lineHeight:1, letterSpacing:'-.02em', margin:'4px 0' }}>{s.value}</div>
              <div style={{ fontSize:'.95rem', color:'#c9c9c9', fontWeight:700 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Menú de torneos con logo (solo para las pestañas de partidos): tocar un logo muestra los partidos de ese torneo */}
        {tab !== 'arbitros' && (
          <MenuTorneos grupos={gruposMenu} grupo={grupoTorneos} onGrupo={g => { setGrupoTorneos(g); setTorneoFiltro('') }}
            opciones={opcionesTorneo} valor={filtroVigente} totalTodos={totalTab} onCambiar={setTorneoFiltro}/>
        )}

        {/* Botón para marcar si diriges o no el torneo escogido (con un toque en su logo arriba) */}
        {tab !== 'arbitros' && filtroVigente && (clasif[filtroVigente] === 'ajeno' || clasif[filtroVigente] === 'mio' || clasif[filtroVigente] === 'nuevo') && (() => {
          const op = opcionesTorneo.find(o => o.id === filtroVigente)
          const dirijo = clasif[filtroVigente] !== 'ajeno'
          return (
            <div style={{ display:'flex', alignItems:'center', gap:'10px', marginBottom:'14px', padding:'10px 12px', background:'#161616', border:`1px solid ${dirijo ? 'rgba(249,168,37,.35)' : '#2a4766'}`, borderRadius:'14px' }}>
              <LogoTorneo url={op?.logo} name={op?.name} size={40}/>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:'.78rem', fontWeight:800, color:'#ffffff', lineHeight:1.2, overflowWrap:'anywhere' }}>{op?.name || 'Torneo'}</div>
                <div style={{ fontSize:'.66rem', color:dirijo ? '#f9a825' : '#7fb2ff', fontWeight:700, marginTop:'2px' }}>{dirijo ? '👑 Lo dirijo' : 'Lo dirige otro coordinador'}</div>
              </div>
              {dirijo ? (
                <button onClick={() => soltarTorneo(filtroVigente, op?.name)}
                  style={{ flexShrink:0, background:'rgba(217,48,37,.12)', border:'1px solid #d93025', borderRadius:'10px', padding:'10px 12px', color:'#ff8a80', fontSize:'.76rem', fontWeight:800, cursor:'pointer', fontFamily:'inherit' }}>
                  Ya no lo dirijo
                </button>
              ) : (
                <button onClick={() => marcarComoMio(filtroVigente, op?.name)}
                  style={{ flexShrink:0, background:'#f9a825', border:'none', borderRadius:'10px', padding:'10px 14px', color:'#0b0f17', fontSize:'.76rem', fontWeight:900, cursor:'pointer', fontFamily:'inherit' }}>
                  👑 Yo lo dirijo
                </button>
              )}
            </div>
          )
        })()}
        {tab !== 'arbitros' && !filtroVigente && opcionesTorneo.length > 0 && (
          <div style={{ fontSize:'.68rem', color:'#6b829a', textAlign:'center', margin:'-4px 0 12px' }}>Toca el logo de un torneo para ver sus partidos y marcar si lo diriges o no.</div>
        )}

        {/* Torneo escogido: SOLO dos botones (Por jugar / Jugados); al tocar uno salen los filtros por escenario/cancha y sus partidos */}
        {vistaTorneo && (() => {
          const est  = selTorneo.t === filtroVigente ? selTorneo.est : ''
          const sede = (selTorneo.t === filtroVigente && selTorneo.est === est) ? selTorneo.sede : ''
          const lista = est === 'pend' ? torneoSinJugar : est === 'jug' ? torneoJugados : []
          const claveSede = p => (p.location || '').trim().toLowerCase() || '__sin'
          const sedes = []
          lista.forEach(p => {
            const k = claveSede(p)
            const f = sedes.find(x => x.k === k)
            if (f) f.n++
            else sedes.push({ k, label:(p.location || '').trim() || 'Sin escenario', n:1 })
          })
          sedes.sort((x, y) => (x.k === '__sin') - (y.k === '__sin') || x.label.localeCompare(y.label))
          const sedeVigente = sedes.some(x => x.k === sede) ? sede : ''
          const visibles = sedeVigente === '' ? lista : lista.filter(p => claveSede(p) === sedeVigente)
          const elegirEst = e => setSelTorneo({ t:filtroVigente, est: est === e ? '' : e, sede:'' })
          const botones = [
            { id:'pend', label:'Por jugar', n:torneoSinJugar.length, color:'#e8710a', bg:'rgba(232,113,10,.12)', border:'rgba(232,113,10,.45)' },
            { id:'jug',  label:'Jugados',   n:torneoJugados.length,  color:'#4d94ff', bg:'rgba(26,115,232,.12)', border:'rgba(26,115,232,.45)' },
          ]
          return (
            <div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', marginBottom:'12px' }}>
                {botones.map(b => {
                  const act = est === b.id
                  return (
                    <button key={b.id} onClick={() => elegirEst(b.id)}
                      style={{ background:act ? b.bg : '#161616', border:`2px solid ${act ? b.color : '#2a2a2a'}`, borderRadius:'14px', padding:'14px 8px', cursor:'pointer', fontFamily:'inherit', textAlign:'center', WebkitTapHighlightColor:'transparent' }}>
                      <div style={{ fontSize:'1.7rem', fontWeight:900, color:b.color, lineHeight:1 }}>{b.n}</div>
                      <div style={{ fontSize:'.82rem', fontWeight:800, color:act ? '#fff' : '#9fb6cc', marginTop:'4px' }}>{b.label}</div>
                    </button>
                  )
                })}
              </div>

              {!est && (
                <div style={{ fontSize:'.7rem', color:'#6b829a', textAlign:'center', margin:'2px 0 12px' }}>Toca «Por jugar» o «Jugados» para ver los partidos.</div>
              )}

              {est && sedes.length > 0 && (
                <div style={{ display:'flex', gap:'7px', flexWrap:'wrap', marginBottom:'12px' }}>
                  {[{ k:'', label:'Todos', n:lista.length, todos:true }, ...sedes].map(x => {
                    const act = x.todos ? sedeVigente === '' : sedeVigente === x.k
                    return (
                      <button key={x.todos ? '__todos' : 's_' + x.k} onClick={() => setSelTorneo({ t:filtroVigente, est, sede:x.k })}
                        style={{ display:'inline-flex', alignItems:'center', gap:'6px', background:act ? '#f9a825' : '#161616', border:`1px solid ${act ? '#f9a825' : '#2a4766'}`, color:act ? '#0b0f17' : '#cfe0f1', borderRadius:'999px', padding:'8px 13px', fontSize:'.76rem', fontWeight:800, cursor:'pointer', fontFamily:'inherit', maxWidth:'100%', WebkitTapHighlightColor:'transparent' }}>
                        {!x.todos && <MapPin size={12}/>}
                        <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{x.label}</span>
                        <span style={{ fontSize:'.68rem', fontWeight:900, background:act ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.08)', borderRadius:'8px', padding:'0 7px' }}>{x.n}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {est && visibles.length === 0 && (
                <div style={{ textAlign:'center', padding:'22px', background:'#161616', borderRadius:'12px', border:'1px solid #2a2a2a', color:'#8a8a8a', fontSize:'.8rem' }}>
                  {est === 'pend' ? 'No hay partidos por jugar aquí' : 'Todavía no se ha jugado ningún partido aquí'}
                </div>
              )}
              {est === 'pend' && visibles.map(p => <CardPartido key={p.id} partido={p} arbitros={arbitros} onGuardarAsignacion={handleGuardarAsignacion} onCambiarPlanilla={handleCambiarPlanilla}/>)}
              {est === 'jug' && [...visibles].reverse().map(renderJugado)}
            </div>
          )
        })()}

        {/* Tab Sin árbitro */}
        {!vistaTorneo && tab==='sin_asignar' && (
          <div>
            {sinAsignar.length===0 ? (
              <div style={{ textAlign:'center', padding:'48px', background:'#161616', borderRadius:'12px', border:'1px solid #2a2a2a', color:'#1e8e3e' }}>
                <div style={{ marginBottom:'8px', display:'flex', justifyContent:'center' }}><PartyPopper size={26}/></div>
                <div style={{ fontWeight:'700' }}>Todos los partidos tienen árbitro</div>
              </div>
            ) : sinAsignar.map(p=><CardPartido key={p.id} partido={p} arbitros={arbitros} onGuardarAsignacion={handleGuardarAsignacion} onCambiarPlanilla={handleCambiarPlanilla}/>)}
          </div>
        )}

        {/* Tab Asignados */}
        {!vistaTorneo && tab==='asignados' && (
          <div>
            {asignados.length===0 ? (
              <div style={{ textAlign:'center', padding:'48px', background:'#161616', borderRadius:'12px', border:'1px solid #2a2a2a', color:'#8a8a8a' }}>
                <div style={{ marginBottom:'8px', display:'flex', justifyContent:'center' }}><ClipboardList size={26}/></div>
                <div>Sin partidos asignados</div>
              </div>
            ) : asignados.map(p=><CardPartido key={p.id} partido={p} arbitros={arbitros} onGuardarAsignacion={handleGuardarAsignacion} onCambiarPlanilla={handleCambiarPlanilla}/>)}
          </div>
        )}

        {/* Tab Jugados */}
        {!vistaTorneo && tab==='jugados' && (
          <div>
            {jugados.length===0 ? (
              <div style={{ textAlign:'center', padding:'48px', background:'#161616', borderRadius:'12px', border:'1px solid #2a2a2a', color:'#8a8a8a' }}>
                <div style={{ marginBottom:'8px', display:'flex', justifyContent:'center' }}><ClipboardList size={26}/></div>
                <div>Sin partidos jugados</div>
              </div>
            ) : [...jugados].reverse().map(renderJugado)}
          </div>
        )}

        {/* Tab Árbitros */}
        {tab==='arbitros' && (
          <div>
            {/* flexWrap: antes esta fila era más ancha que la pantalla del celular
                y los botones de la derecha quedaban cortados e inalcanzables */}
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'14px', flexWrap:'wrap', gap:'8px' }}>
              <input value={busqArb} onChange={e=>setBusqArb(e.target.value)} placeholder="Buscar árbitro..."
                style={{...inp, maxWidth:'220px'}}/>
              <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                <button onClick={()=>navigate('/arbitro/ranking')}
                  style={{ display:'flex', alignItems:'center', gap:'5px', background:'rgba(249,168,37,.1)', border:'1px solid rgba(249,168,37,.3)', borderRadius:'8px', padding:'7px 12px', cursor:'pointer', color:'#f9a825', fontSize:'.78rem', fontWeight:'700' }}>
<Trophy size={13}/> Ranking
                </button>
                <button onClick={()=>navigate('/arbitro/encuestas')}
                  style={{ display:'flex', alignItems:'center', gap:'5px', background:'rgba(26,115,232,.1)', border:'1px solid rgba(26,115,232,.3)', borderRadius:'8px', padding:'7px 12px', cursor:'pointer', color:'#1a73e8', fontSize:'.78rem', fontWeight:'700' }}>
                  <FileText size={13}/> Encuestas
                </button>
                <button onClick={()=>setShowNuevo(true)}
                  style={{ display:'flex', alignItems:'center', gap:'6px', background:'#1a73e8', border:'none', borderRadius:'8px', padding:'8px 14px', cursor:'pointer', color:'#fff', fontSize:'.82rem', fontWeight:'700' }}>
                  <Plus size={14}/> Nuevo
                </button>
              </div>
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:'8px' }}>
              {arbitros.filter(a=>a.name.toLowerCase().includes(busqArb.toLowerCase())).map(a=>{
                const activo = !!a.user_id // todos los árbitros son gratis y siempre activos
                return (
                  <div key={a.id} style={{ background:'#161616', border:'1px solid #2a2a2a', borderRadius:'12px', padding:'12px 14px', display:'flex', alignItems:'center', gap:'12px' }}>
                    <label style={{ cursor:'pointer', flexShrink:0, position:'relative' }}>
                      <input type="file" accept="image/*" style={{ display:'none' }} onChange={e=>handleFoto(a,e.target.files[0])}/>
                      <div style={{ width:'42px', height:'42px', borderRadius:'50%', overflow:'hidden', background:'#2a2a2a', border:`2px solid ${activo?'#6fcf3d':'#2a3a4a'}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                        {uploading===a.id?<span style={{ fontSize:'.6rem' }}>...</span>
                          :a.photo_face_url||a.photo_url?<img src={a.photo_face_url||a.photo_url} style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
                          :<User size={17} color="#8a8a8a"/>}
                      </div>
                      <div style={{ position:'absolute', bottom:0, right:0, width:'14px', height:'14px', background:'#1a73e8', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center' }}>
                        <Upload size={7} color="#fff"/>
                      </div>
                    </label>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div onClick={()=>navigate(`/arbitro/perfil/${a.id}`)}
                        style={{ fontWeight:'700', fontSize:'.88rem', color:'#6fcf3d', cursor:'pointer', textDecoration:'underline', textDecorationColor:'rgba(0,221,208,.3)' }}>{a.name}</div>
                      <div style={{ fontSize:'.68rem', color:'#8a8a8a', marginTop:'2px', display:'flex', gap:'8px' }}>
                        <span style={{display:'inline-flex',alignItems:'center',gap:'3px'}}><ClipboardList size={10}/> {a.stats.total} asig.</span>
                        <span style={{ color:'#1e8e3e', display:'inline-flex',alignItems:'center',gap:'3px' }}><CheckCircle size={10}/> {a.stats.jugados} pitados</span>
                        {a.numero_cedula && <span style={{display:'inline-flex',alignItems:'center',gap:'3px'}}><CreditCard size={10}/> {a.numero_cedula}</span>}
                      </div>
                    </div>
                    <div style={{ textAlign:'right', flexShrink:0 }}>
                      {!a.user_id?(
                        <button onClick={()=>handleActivar(a)} style={{ padding:'5px 10px', background:'#1a73e8', border:'none', borderRadius:'7px', cursor:'pointer', color:'#fff', fontSize:'.72rem', fontWeight:'700' }}>Activar</button>
                      ):activo?(
                        <div>
                          <div style={{ fontSize:'.7rem', color:'#1e8e3e', fontWeight:'700', display:'flex', alignItems:'center', gap:'3px', justifyContent:'flex-end' }}><CheckCircle size={10}/> Activo</div>
                          <div style={{ fontSize:'.6rem', color:'#8a8a8a' }}>gratis</div>
                        </div>
                      ):null}
                      {a.user_id && (
                        <button onClick={()=>setModalResetArb(a)} title="Si olvidó su contraseña"
                          style={{ marginTop:'5px', padding:'4px 9px', background:'none', border:'1px solid #3a5470', borderRadius:'7px', cursor:'pointer', color:'#9fb6cc', fontSize:'.68rem', fontWeight:'600', display:'inline-flex', alignItems:'center', gap:'4px' }}>
                          <Key size={10}/> Reiniciar clave
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </PaginaPanel>
  )
}
