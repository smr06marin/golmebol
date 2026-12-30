import { useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Building2, MapPin, ChevronRight, X } from 'lucide-react'
import { FaWhatsapp } from 'react-icons/fa'
import { supabase } from '../lib/supabase'
import { getHours, slotEstado, reservasDeSlot, intervalosSolapan, horasSeguidasLibres, horaFin, todayStr, fmtDate, precioCancha, nombreCancha, fmtMoney, escenarioActivo, sincronizarReservasFijas, proximosDias, esBuscaRivalAbierto, buscaRivalEn, horasBloque, textoPrecioCancha } from '../lib/escenarioHelpers'
import { leerCacheRapido, guardarCacheRapido } from '../lib/cacheRapido'
import { fmtHora12 } from '../lib/horaHelpers'
import LinkReservasVencido, { LINKS_RESERVA_VENCIDOS } from '../components/LinkReservasVencido'

// Tema claro tipo landing page — distinto del resto del portal (que es
// oscuro) porque esta es la página pública que un cliente cualquiera ve
// desde el link de WhatsApp, no un panel interno.
const S = {
  bg: '#f4f6f5', card: '#ffffff', border: '#e7ebe9',
  green: '#22c55e', greenDark: '#16a34a', greenDim: 'rgba(34,197,94,.1)',
  text: '#12181a', text2: '#4b5a56', muted: '#8a9490',
  win: '#16a34a', warn: '#d97706', loss: '#dc2626',
}
const inp = { width:'100%', background:'#fff', border:`1.5px solid ${S.border}`, borderRadius:'10px', padding:'11px 13px', color:S.text, fontSize:'.88rem', outline:'none', boxSizing:'border-box' }
const lbl = { fontSize:'.72rem', fontWeight:'700', color:S.muted, display:'block', marginBottom:'5px', textTransform:'uppercase', letterSpacing:'.05em' }

export default function ReservarEscenarioPage() {
  const { escenarioId } = useParams()
  // Desde la web del escenario (ej. golmebol.com/elgol) se llega con la cancha, el día y la hora ya escogidos
  const [searchParams] = useSearchParams()
  const horaInicialRef = useRef(searchParams.get('hora') || null)
  const [escenario, setEscenario] = useState(null)
  const [canchas,   setCanchas]   = useState([])
  const [reservas,  setReservas]  = useState([])
  const [loading,   setLoading]   = useState(true)
  const [notFound,  setNotFound]  = useState(false)
  const [cancha,    setCancha]    = useState(() => searchParams.get('cancha') || null)
  const [fecha,     setFecha]     = useState(() => /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get('fecha') || '') ? searchParams.get('fecha') : todayStr())
  const [horaSel,   setHoraSel]   = useState(null)
  const [modalSlot, setModalSlot] = useState(null)
  const [infoSlot,  setInfoSlot]  = useState(null) // { hora, reservas: [...] } — al tocar un horario ya tomado
  const fechasRef = useRef(null)

  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [equipo, setEquipo] = useState('')
  // Todo es de 60 en 60 minutos (nada de 30 ni 90). Si la persona quiere más
  // tiempo elige 2 o 3 horas: se ocupan esos horarios seguidos (solo si están
  // libres) y el valor es el de una hora por la cantidad de horas.
  const [horasSel, setHorasSel] = useState(1)
  // Canchas por bloque (vóley playa, fútbol 11): solo se alquilan por 2 horas
  const canchaObj = canchas.find(c => c.slug === cancha) || null
  const bloque = horasBloque(canchaObj)
  const horasEf = bloque > 1 ? bloque : horasSel
  const duracion = horasEf * 60
  // Buscar rival: el equipo publica "busco rival" (el horario sigue libre para los demás)
  const [buscaRival, setBuscaRival] = useState(false)
  // Unirse como rival de un equipo que lo está buscando (llega de la web con ?rival=<id>)
  const rivalIdRef = useRef(searchParams.get('rival') || null)
  const [unirse, setUnirse] = useState(null)
  const [estadoUnirse, setEstadoUnirse] = useState({ paso: 'idle', msg: '' }) // idle | esperando | ok | error
  const [avisoRival, setAvisoRival] = useState('')
  const [error, setError] = useState('')
  const [estadoEnvio, setEstadoEnvio] = useState('idle') // idle | esperando | ok | timeout | ocupado

  useEffect(() => { fetchTodo() }, [escenarioId])
  useEffect(() => {
    if (!rivalIdRef.current || !reservas.length) return
    const id = rivalIdRef.current
    rivalIdRef.current = null
    const r = reservas.find(x => x.id === id)
    if (r && esBuscaRivalAbierto(r)) abrirUnirse(r)
    else setAvisoRival('Ese equipo ya encontró rival o el horario se ocupó. Mira los otros horarios.')
  }, [reservas])
  useEffect(() => {
    // La primera vez se respeta la hora que venía escogida desde la web del escenario
    if (horaInicialRef.current) { setHoraSel(horaInicialRef.current); horaInicialRef.current = null } else setHoraSel(null)
    setHorasSel(1)
  }, [fecha, cancha])

  async function fetchTodo() {
    // Lo último que se vio de este escenario se pinta DE INMEDIATO (horarios incluidos) y lo nuevo llega detrás.
    // Al reservar se vuelve a comprobar que el horario siga libre, así que un dato viejo nunca produce una reserva doble.
    const clave = 'reservar_' + escenarioId
    const c = leerCacheRapido(clave, 30 * 60 * 1000)
    if (c && c.escenario) {
      setEscenario(c.escenario); setCanchas(c.canchas || []); setReservas(c.reservas || [])
      setCancha(prev => prev || (c.canchas && c.canchas[0] ? c.canchas[0].slug : null))
      setNotFound(false); setLoading(false)
    } else {
      setLoading(true)
    }

    // Todo sale a la vez (antes iba una cosa detrás de otra, incluida la revisión de reservas fijas)
    const [{ data }, { data: cs }, { data: rsvs }] = await Promise.all([
      supabase.from('escenarios').select('*').eq('id', escenarioId).maybeSingle(),
      supabase.from('escenario_canchas').select('*').eq('escenario_id', escenarioId).eq('activa', true).order('orden'),
      // La página pública no lee la tabla (tiene teléfonos): pide solo la ocupación a una función del servidor
      supabase.rpc('escenario_ocupacion', { p_escenario_id: escenarioId }),
    ])
    if (!data) { setNotFound(true); setLoading(false); return }
    setNotFound(false)
    setEscenario(data)
    setCanchas(cs || [])
    setReservas(rsvs || [])
    setCancha(prev => prev || (cs && cs[0] ? cs[0].slug : null))
    setLoading(false)
    guardarCacheRapido(clave, { escenario: data, canchas: cs || [], reservas: rsvs || [] })

    // Las reservas fijas se ponen al día DETRÁS de la pantalla; solo si cambió algo se vuelve a pedir la ocupación
    sincronizarReservasFijas(escenarioId).then(async cambio => {
      if (!cambio) return
      const { data: nuevas } = await supabase.rpc('escenario_ocupacion', { p_escenario_id: escenarioId })
      if (nuevas) setReservas(nuevas)
    }).catch(() => {})
  }

  function abrirSlot() {
    if (!horaSel) return
    setModalSlot(horaSel); setNombre(''); setTelefono(''); setEquipo(''); setError(''); setEstadoEnvio('idle'); setBuscaRival(false)
  }

  function abrirUnirse(r) {
    setUnirse(r); setNombre(''); setTelefono(''); setEquipo(''); setEstadoUnirse({ paso: 'idle', msg: '' })
  }

  // Se guarda primero (la función del servidor revisa que siga libre) y después se abre WhatsApp
  async function handleUnirse(e) {
    e.preventDefault()
    const waUrl = e.currentTarget.href
    if (!nombre.trim() || !telefono.trim() || !equipo.trim()) { setEstadoUnirse({ paso: 'idle', msg: 'Escribe tu nombre, tu WhatsApp y el nombre de tu equipo' }); return }
    setEstadoUnirse({ paso: 'esperando', msg: '' })
    const { error: err } = await supabase.rpc('escenario_unirse_rival', { p_reserva: unirse.id, p_nombre: nombre.trim(), p_telefono: telefono.trim(), p_equipo: equipo.trim() })
    if (err) {
      const m = String(err.message || '')
      setEstadoUnirse({ paso: 'error', msg: /disponible|rival|pas[oó]|reserv/i.test(m) && !/function|schema/i.test(m) ? m : 'No se pudo guardar. Revisa tu conexión e intenta otra vez.' })
      fetchTodo(); return
    }
    fetchTodo()
    setEstadoUnirse({ paso: 'ok', msg: '' })
    if (waUrl) window.open(waUrl, '_blank')
  }

  function cerrarModal() {
    setModalSlot(null); setEstadoEnvio('idle')
  }

  // Antes la reserva NO se guardaba apenas se hacía click: se guardaba solo
  // cuando esta pestaña detectaba (con visibilitychange) que el navegador
  // salió hacia WhatsApp — la idea era evitar reservas de alguien que nunca
  // llegó a abrir WhatsApp. El problema: esa detección puede fallar en
  // silencio en varios celulares (sobre todo iOS), y cuando fallaba, el
  // mensaje SÍ le llegaba al negocio por WhatsApp — hasta lo confirmaban
  // por chat — pero la reserva nunca quedaba guardada acá. El horario
  // seguía viéndose "Disponible" para cualquier otra persona, y terminaba
  // pasando exactamente eso: dos personas con la misma cancha a la misma
  // hora. Ahora la reserva se guarda EN EL CLICK, de forma síncrona y
  // confiable, y solo después de guardarla se abre WhatsApp.
  async function handleReservar(e) {
    e.preventDefault()
    const waUrl = e.currentTarget.href
    if (!nombre.trim()) { setError('Escribe tu nombre'); return }
    if (!telefono.trim()) { setError('Escribe tu número de WhatsApp'); return }
    if (buscaRival && !equipo.trim()) { setError('Escribe el nombre de tu equipo para buscar rival'); return }
    setError('')
    setEstadoEnvio('esperando')

    // Revalidación de último momento: la grilla de horarios se cargó una
    // sola vez al entrar a la página, así que si la persona se demoró
    // llenando el formulario, alguien más pudo haber tomado ese mismo
    // horario mientras tanto.
    const { data: actuales, error: errCheck } = await supabase.rpc('escenario_ocupacion', {
      p_escenario_id: escenario.id, p_cancha: cancha, p_fecha: fecha,
    })
    if (errCheck) { setEstadoEnvio('timeout'); return }
    // Un "busco rival" sin rival no ocupa la cancha: no cuenta como choque
    const chocaConOtra = (actuales || []).some(r =>
      (r.estado === 'aceptada' || r.estado === 'pendiente' || r.estado === 'mantenimiento') && !esBuscaRivalAbierto(r) &&
      intervalosSolapan(modalSlot, duracion, r.hora, r.duracion)
    )
    if (chocaConOtra) { setEstadoEnvio('ocupado'); setHoraSel(null); fetchTodo(); return }
    // Si ya hay otro equipo buscando rival a esa hora, mejor jugar contra ellos
    const otroBuscando = buscaRival ? (actuales || []).find(r => esBuscaRivalAbierto(r) && intervalosSolapan(modalSlot, duracion, r.hora, r.duracion)) : null
    if (otroBuscando) { setEstadoEnvio('idle'); setModalSlot(null); fetchTodo(); abrirUnirse(otroBuscando); return }

    const datos = {
      escenario_id: escenario.id, cancha, fecha, hora: modalSlot, duracion,
      nombre: nombre.trim(), telefono: telefono.trim(), equipo: equipo.trim() || null,
      estado: 'pendiente', pago: 'pendiente', monto: precioCancha(canchas, cancha) * horasEf, monto_pagado: 0,
      ...(buscaRival ? { busca_rival: true } : {}),
    }
    const { error: errInsert } = await supabase.from('escenario_reservas').insert(datos)
    if (errInsert) { setEstadoEnvio('timeout'); return }

    fetchTodo()
    setEstadoEnvio('ok')
    if (waUrl) window.open(waUrl, '_blank')
  }

  // Links de reserva vencidos: no se muestra nada de la cancha ni se puede reservar/pedir
  if (LINKS_RESERVA_VENCIDOS) return <LinkReservasVencido nombre={escenario?.name}/>

  if (loading) return (
    <div style={{ minHeight:'100vh', background:S.bg, display:'flex', alignItems:'center', justifyContent:'center', color:S.muted, fontSize:'.9rem' }}>Cargando...</div>
  )
  if (notFound) return (
    <div style={{ minHeight:'100vh', background:S.bg, display:'flex', alignItems:'center', justifyContent:'center', color:S.muted, fontSize:'.9rem', padding:20, textAlign:'center' }}>Este link de reserva no es válido.</div>
  )
  if (!escenarioActivo(escenario)) return (
    <div style={{ minHeight:'100vh', background:S.bg, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', color:S.muted, fontSize:'.9rem', padding:20, textAlign:'center', gap:'12px' }}>
      <div style={{ fontSize:'2.2rem' }}>🔒</div>
      <div style={{ fontWeight:800, fontSize:'1rem', color:S.text }}>{escenario.name} no está disponible por ahora</div>
      <div style={{ maxWidth:'320px', lineHeight:1.5 }}>Este escenario no está aceptando reservas en este momento. Intentá más tarde o contactá directamente al lugar.</div>
    </div>
  )
  if (canchas.length === 0) return (
    <div style={{ minHeight:'100vh', background:S.bg, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', color:S.muted, fontSize:'.9rem', padding:20, textAlign:'center', gap:'12px' }}>
      <div style={{ fontSize:'2.2rem' }}>⚽</div>
      <div style={{ fontWeight:800, fontSize:'1rem', color:S.text }}>{escenario.name} todavía no tiene canchas configuradas</div>
      <div style={{ maxWidth:'320px', lineHeight:1.5 }}>Volvé a intentar más tarde.</div>
    </div>
  )

  const horas = getHours(escenario, canchaObj) // cada cancha con su horario (fútbol 11: solo de día)
  // Un mes hacia adelante (la web del escenario deja escoger hasta 30 días o cualquier otra fecha)
  const diasBase = proximosDias(31)
  const dias = diasBase.some(d => d.iso === fecha) ? diasBase : [...diasBase, { iso: fecha, etiqueta: fmtDate(fecha).split(' ')[0].replace('.', ''), num: Number(fecha.slice(8)), mes: fmtDate(fecha).split(' ').pop().replace('.', '') }]
  const maxHoras = horaSel ? horasSeguidasLibres(reservas, cancha, fecha, horas, horaSel, 3) : 0
  const rivalSel = horaSel ? buscaRivalEn(reservas, cancha, fecha, horaSel) : null
  const permiteRival = !!canchaObj?.permite_rival
  const precioHora = precioCancha(canchas, cancha)
  const idxSel = horaSel ? horas.findIndex(x => parseInt(x,10) === parseInt(horaSel,10)) : -1
  const waHref = escenario?.whatsapp ? `https://wa.me/${escenario.whatsapp}?text=${encodeURIComponent('Hola, quiero reservar una cancha en ' + escenario.name)}` : null

  return (
    <div style={{ minHeight:'100vh', background:S.bg, fontFamily:'system-ui,sans-serif', color:S.text }}>

      {/* Header */}
      <div style={{ background:'#fff', borderBottom:`1px solid ${S.border}`, position:'sticky', top:0, zIndex:50 }}>
        <div style={{ maxWidth:'1000px', margin:'0 auto', padding:'14px 20px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, minWidth:0 }}>
            {escenario?.logo_url ? (
              <img src={escenario.logo_url} style={{ width:36, height:36, borderRadius:9, objectFit:'cover', flexShrink:0 }}/>
            ) : (
              <div style={{ width:36, height:36, borderRadius:9, background:S.greenDim, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <Building2 size={19} color={S.greenDark}/>
              </div>
            )}
            <div style={{ fontWeight:900, fontSize:'1rem', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{escenario?.name}</div>
          </div>
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer"
              style={{ display:'flex', alignItems:'center', gap:7, border:`1.5px solid ${S.green}`, borderRadius:999, padding:'8px 16px', color:S.greenDark, fontWeight:800, fontSize:'.8rem', textDecoration:'none', whiteSpace:'nowrap', flexShrink:0 }}>
              <FaWhatsapp size={15}/> Quiero chatear con alguien
            </a>
          )}
        </div>
      </div>

      {/* Hero */}
      <div style={{
        position:'relative', padding:'56px 20px 100px', overflow:'hidden',
        ...(escenario?.imagen_fondo_url
          ? { backgroundImage:`linear-gradient(100deg, rgba(7,10,9,.82) 0%, rgba(7,10,9,.35) 60%), url(${escenario.imagen_fondo_url})`, backgroundSize:'cover', backgroundPosition:'center' }
          : { background:'linear-gradient(135deg, #0f1a16, #17231d)' }),
      }}>
        <div style={{ maxWidth:'1000px', margin:'0 auto', color:'#fff' }}>
          {escenario?.city && (
            <div style={{ display:'flex', alignItems:'center', gap:6, fontSize:'.78rem', fontWeight:700, color:'#d6ffe8', marginBottom:14 }}>
              <MapPin size={13}/> {escenario.city}
            </div>
          )}
          <div style={{ fontSize:'2.1rem', fontWeight:900, lineHeight:1.15, maxWidth:520 }}>
            Reserva tu <span style={{ color:S.green }}>cancha</span><br/>en segundos
          </div>
          <div style={{ fontSize:'.85rem', color:'#c9d6d1', marginTop:16 }}>
            Horario: {fmtHora12(String(escenario?.hora_apertura ?? 8).padStart(2,'0')+':00')} – {fmtHora12(String(escenario?.hora_cierre ?? 22).padStart(2,'0')+':00')}
          </div>
        </div>
      </div>

      {/* Tarjeta de reserva — se monta sobre el hero */}
      <div style={{ maxWidth:'1000px', margin:'-64px auto 0', padding:'0 16px 40px', position:'relative' }}>
        <div style={{ background:S.card, borderRadius:20, boxShadow:'0 12px 40px rgba(20,30,25,.12)', padding:'26px 22px', display:'flex', flexDirection:'column', gap:26 }}>

          {avisoRival && (
            <div style={{ background:'rgba(217,119,6,.1)', color:S.warn, borderRadius:12, padding:'10px 14px', fontSize:'.82rem', fontWeight:700, display:'flex', gap:10, alignItems:'center' }}>
              <span style={{ flex:1 }}>{avisoRival}</span>
              <button onClick={() => setAvisoRival('')} style={{ background:'none', border:'none', cursor:'pointer', color:S.warn }}><X size={16}/></button>
            </div>
          )}

          {/* Paso 1: fecha */}
          <div>
            <StepLabel n={1} texto="Elige la fecha"/>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <div ref={fechasRef} style={{ display:'flex', gap:9, overflowX:'auto', paddingBottom:4, scrollbarWidth:'none' }}>
                {dias.map(d => {
                  const sel = d.iso === fecha
                  return (
                    <button key={d.iso} onClick={() => setFecha(d.iso)}
                      style={{ flexShrink:0, minWidth:64, textAlign:'center', padding:'10px 8px', borderRadius:12, cursor:'pointer',
                        border: sel ? `2px solid ${S.green}` : `1.5px solid ${S.border}`, background: sel ? S.greenDim : '#fff' }}>
                      <div style={{ fontSize:'.68rem', fontWeight:700, color: sel ? S.greenDark : S.muted }}>{d.etiqueta}</div>
                      <div style={{ fontSize:'1.15rem', fontWeight:900, color: sel ? S.greenDark : S.text, margin:'2px 0' }}>{d.num}</div>
                      <div style={{ fontSize:'.66rem', color:S.muted }}>{d.mes}</div>
                    </button>
                  )
                })}
              </div>
              <button onClick={() => fechasRef.current?.scrollBy({ left: 160, behavior:'smooth' })}
                style={{ flexShrink:0, width:34, height:34, borderRadius:'50%', border:`1px solid ${S.border}`, background:'#fff', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', color:S.muted }}>
                <ChevronRight size={16}/>
              </button>
            </div>
          </div>

          {/* Paso 2: cancha */}
          <div>
            <StepLabel n={2} texto="Elige la cancha"/>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              {canchas.map(c => {
                const sel = cancha === c.slug
                return (
                  <button key={c.id} onClick={() => setCancha(c.slug)}
                    style={{ flex:'1 1 160px', display:'flex', alignItems:'center', gap:10, padding:'13px 16px', borderRadius:12, cursor:'pointer',
                      border: sel ? `2px solid ${S.green}` : `1.5px solid ${S.border}`, background: sel ? S.greenDim : '#fff' }}>
                    <Building2 size={18} color={sel ? S.greenDark : S.muted}/>
                    <div style={{ textAlign:'left' }}>
                      <div style={{ fontWeight:800, fontSize:'.9rem', color: sel ? S.greenDark : S.text }}>{c.nombre}</div>
                      <div style={{ fontSize:'.72rem', color:S.muted }}>{textoPrecioCancha(c)}{c.incluye ? ` · ${c.incluye}` : ''}</div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Paso 3: hora */}
          <div>
            <StepLabel n={3} texto="Elige la hora"/>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(140px, 1fr))', gap:10 }}>
              {horas.map((h, i) => {
                const est0 = slotEstado(reservas, cancha, fecha, h)
                // Canchas por bloque: solo se puede empezar si caben las 2 horas seguidas
                const noAlcanza = est0 === 'libre' && bloque > 1 && horasSeguidasLibres(reservas, cancha, fecha, horas, h, bloque) < bloque
                const est = noAlcanza ? 'corto' : est0
                const sel = idxSel >= 0 && i >= idxSel && i < idxSel + horasEf
                const libre = est === 'libre'
                const rival = libre ? buscaRivalEn(reservas, cancha, fecha, h) : null
                const color = rival ? S.warn : est === 'libre' ? S.win : est === 'pendiente' ? S.warn : est === 'corto' ? S.muted : S.loss
                const label = rival ? `⚔️ ${rival.equipo || 'Un equipo'} busca rival` : est === 'libre' ? 'Disponible' : est === 'pendiente' ? 'Pendiente' : est === 'corto' ? `No alcanzan ${bloque} h` : 'Ocupado'
                return (
                  <button key={h}
                    onClick={() => {
                      if (est === 'corto') return
                      if (libre) { setHoraSel(h); setHorasSel(1); return }
                      const rs = reservasDeSlot(reservas, cancha, fecha, h)
                      if (rs.length) setInfoSlot({ hora: h, reservas: rs })
                    }}
                    style={{ padding:'12px 10px', borderRadius:12, textAlign:'left', cursor:'pointer',
                      border: sel ? `2px solid ${S.green}` : est === 'ocupado' ? `1.5px solid #f3d3d3` : `1.5px solid ${S.border}`,
                      background: sel ? S.greenDim : est === 'ocupado' ? '#fdf4f4' : '#fff' }}>
                    <div style={{ fontWeight:800, fontSize:'.92rem', color: sel ? S.greenDark : S.text }}>{fmtHora12(h)}</div>
                    <div style={{ display:'flex', alignItems:'center', gap:5, fontSize:'.7rem', color, fontWeight:700, marginTop:3 }}>
                      <span style={{ width:6, height:6, borderRadius:'50%', background:color, display:'inline-block' }}/>
                      <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{label}{!libre && est !== 'corto' && ' · toca para ver'}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* ¿Cuántas horas? — solo aparece cuando ya eligió la hora */}
          {horaSel && rivalSel && (
            <div style={{ border:`2px solid ${S.warn}`, background:'rgba(217,119,6,.07)', borderRadius:14, padding:'14px 16px' }}>
              <div style={{ fontWeight:900, fontSize:'.95rem' }}>⚔️ {rivalSel.equipo || 'Un equipo'} busca rival a esta hora</div>
              <div style={{ fontSize:'.8rem', color:S.text2, marginTop:4, lineHeight:1.45 }}>Si solo tienes tu equipo, juega contra ellos. Si tienes los dos equipos, puedes reservar el horario completo con el botón verde.</div>
              <button type="button" onClick={() => abrirUnirse(rivalSel)}
                style={{ marginTop:12, width:'100%', padding:'13px', borderRadius:12, border:'none', background:S.warn, color:'#fff', fontWeight:900, fontSize:'.9rem', cursor:'pointer' }}>
                ⚔️ Jugar contra {rivalSel.equipo || 'ellos'}
              </button>
            </div>
          )}

          {horaSel && bloque > 1 && (
            <div style={{ fontSize:'.82rem', color:S.text2, background:S.greenDim, borderRadius:12, padding:'10px 14px', fontWeight:700 }}>
              ⏱️ {nombreCancha(canchas, cancha)} se alquila por {bloque} horas: {fmtHora12(horaSel)} a {fmtHora12(horaFin(horaSel, bloque))}{canchaObj?.incluye ? ` · ${canchaObj.incluye}` : ''}
            </div>
          )}

          {horaSel && bloque === 1 && (
            <div>
              <StepLabel n={4} texto="¿Cuántas horas?"/>
              <div style={{ display:'flex', gap:10 }}>
                {[1,2,3].map(n => {
                  const ok = n <= maxHoras
                  const activo = horasSel === n
                  return (
                    <button key={n} type="button" disabled={!ok} onClick={() => setHorasSel(n)}
                      style={{ flex:1, padding:'12px 6px', borderRadius:12, cursor: ok ? 'pointer' : 'not-allowed', fontFamily:'inherit', textAlign:'center',
                        border: activo ? `2px solid ${S.green}` : `1.5px solid ${S.border}`, background: activo ? S.greenDim : '#fff', opacity: ok ? 1 : .4 }}>
                      <div style={{ fontWeight:900, fontSize:'.95rem', color: activo ? S.greenDark : S.text }}>{n} {n === 1 ? 'hora' : 'horas'}</div>
                      {precioHora > 0 && <div style={{ fontSize:'.72rem', color:S.muted, marginTop:2 }}>{fmtMoney(precioHora * n)}</div>}
                    </button>
                  )
                })}
              </div>
              {maxHoras < 3 && (
                <div style={{ fontSize:'.74rem', color:S.muted, marginTop:8 }}>
                  {maxHoras === 1 ? 'Después de esta hora el horario ya está ocupado (o el lugar cierra), por eso solo se puede 1 hora.' : 'Solo hay 2 horas seguidas libres desde esta hora.'}
                </div>
              )}
            </div>
          )}

          {/* CTA */}
          <button onClick={abrirSlot} disabled={!horaSel}
            style={{ width:'100%', padding:'16px', borderRadius:14, border:'none', cursor: horaSel ? 'pointer' : 'not-allowed',
              background: horaSel ? `linear-gradient(135deg, ${S.green}, ${S.greenDark})` : '#e5e9e7', color: horaSel ? '#fff' : S.muted,
              fontWeight:900, fontSize:'.95rem', textAlign:'center', boxShadow: horaSel ? '0 8px 22px rgba(34,197,94,.35)' : 'none' }}>
            {horaSel ? (
              <>{rivalSel ? 'Reservar completa (tengo los dos equipos)' : 'Reservar'} {fmtHora12(horaSel)}{horasEf > 1 ? ` – ${fmtHora12(horaFin(horaSel, horasEf))}` : ''}{precioHora > 0 ? ` · ${fmtMoney(precioHora * horasEf)}` : ''}<div style={{ fontWeight:600, fontSize:'.76rem', marginTop:2, opacity:.9 }}>{nombreCancha(canchas, cancha)} – {fmtDate(fecha)}</div></>
            ) : 'Elige una hora disponible'}
          </button>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, fontSize:'.72rem', color:S.muted, marginTop:-14 }}>
            🔒 Tu reserva está 100% segura
          </div>
        </div>

        {/* Dónde estamos */}
        {escenario?.direccion && (
          <div style={{ background:S.card, borderRadius:20, boxShadow:'0 4px 18px rgba(20,30,25,.06)', padding:'22px', marginTop:20 }}>
            <div style={{ display:'flex', alignItems:'flex-start', gap:12, marginBottom:14 }}>
              <div style={{ width:38, height:38, borderRadius:10, background:S.greenDim, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <MapPin size={18} color={S.greenDark}/>
              </div>
              <div>
                <div style={{ fontWeight:800, fontSize:'.95rem' }}>¿Dónde estamos?</div>
                <div style={{ fontSize:'.82rem', color:S.text2, marginTop:2 }}>{escenario.direccion}</div>
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(escenario.direccion)}`} target="_blank" rel="noreferrer"
                  style={{ fontSize:'.78rem', color:S.greenDark, fontWeight:700, textDecoration:'none' }}>Ver en Google Maps ↗</a>
              </div>
            </div>
            <div style={{ borderRadius:14, overflow:'hidden', border:`1px solid ${S.border}`, height:200 }}>
              <iframe title="Mapa" width="100%" height="100%" style={{ border:0, display:'block' }} loading="lazy"
                src={`https://www.google.com/maps?q=${encodeURIComponent(escenario.direccion)}&output=embed`}/>
            </div>
          </div>
        )}

        {/* Footer CTA — bien visible: horarios especiales / eventos no están
            en la grilla de horas, así que hay que ofrecer WhatsApp directo. */}
        {waHref && (
          <div style={{
            background:'linear-gradient(135deg, #17231d, #0f1a16)', borderRadius:20,
            boxShadow:'0 10px 30px rgba(20,60,40,.25)', padding:'24px', marginTop:20,
            display:'flex', alignItems:'center', gap:18, flexWrap:'wrap',
            border:`1.5px solid ${S.green}`,
          }}>
            <div style={{ width:44, height:44, borderRadius:12, background:'rgba(34,197,94,.18)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
              <FaWhatsapp size={22} color={S.green}/>
            </div>
            <div style={{ flex:'1 1 220px' }}>
              <div style={{ fontWeight:900, fontSize:'1rem', color:'#fff' }}>¿Necesitas algo especial?</div>
              <div style={{ fontSize:'.82rem', color:'#c9d6d1', marginTop:4, lineHeight:1.5 }}>
                Si quieres reservar una cancha <b style={{ color:'#fff' }}>fuera de los horarios publicados</b>, escríbenos.
                Si quieres hacer un <b style={{ color:'#fff' }}>evento</b>, también puedes escribirnos por WhatsApp.
              </div>
            </div>
            <a href={waHref} target="_blank" rel="noreferrer"
              style={{ display:'flex', alignItems:'center', gap:8, background:S.green, borderRadius:12, padding:'13px 22px', color:'#0f1a16', fontWeight:900, fontSize:'.85rem', textDecoration:'none', whiteSpace:'nowrap', boxShadow:'0 6px 18px rgba(34,197,94,.4)' }}>
              <FaWhatsapp size={18}/> Quiero chatear con alguien
            </a>
          </div>
        )}
      </div>

      {infoSlot && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,15,13,.55)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}
          onClick={() => setInfoSlot(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:'18px', padding:'22px', width:'340px', maxWidth:'100%', boxShadow:'0 20px 60px rgba(0,0,0,.25)' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'14px' }}>
              <div style={{ fontWeight:800, fontSize:'.95rem' }}>{nombreCancha(canchas, cancha)} — {fmtHora12(infoSlot.hora)}</div>
              <button onClick={() => setInfoSlot(null)} style={{ background:'none', border:'none', cursor:'pointer', color:S.muted }}><X size={18}/></button>
            </div>
            {infoSlot.reservas.map((r, i) => (
              <div key={i} style={{ padding:'10px 0', borderTop: i > 0 ? `1px solid ${S.border}` : 'none' }}>
                <div style={{ fontWeight:800, fontSize:'.9rem', color:S.text }}>{r.nombre || 'Sin nombre'}</div>
                {r.equipo && <div style={{ fontSize:'.78rem', color:S.text2, marginTop:2 }}>Equipo: {r.equipo}</div>}
                <div style={{ fontSize:'.72rem', color:S.muted, marginTop:2 }}>
                  {fmtHora12(r.hora)} · {Math.max(1, Math.round((r.duracion||60)/60))} {Math.max(1, Math.round((r.duracion||60)/60)) === 1 ? 'hora' : 'horas'} · {r.estado === 'pendiente' ? 'Pendiente de confirmar' : r.estado === 'aceptada' ? 'Confirmada' : r.estado === 'mantenimiento' ? 'Mantenimiento' : r.estado}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {modalSlot && (() => {
        const mensajeWA = (buscaRival ? `Hola, tengo mi equipo y BUSCO RIVAL en la ${nombreCancha(canchas, cancha)}.\n` : `Hola, quiero reservar la ${nombreCancha(canchas, cancha)}.\n`) +
          `Nombre: ${nombre.trim() || '-'}\nWhatsApp: ${telefono.trim() || '-'}\nEquipo: ${equipo.trim() || '-'}\nFecha: ${fmtDate(fecha)}\nHora: ${fmtHora12(modalSlot)}${horasEf > 1 ? ' a ' + fmtHora12(horaFin(modalSlot, horasEf)) : ''}\nDuración: ${horasEf} ${horasEf === 1 ? 'hora' : 'horas'}${precioCancha(canchas,cancha) > 0 ? '\nValor: ' + fmtMoney(precioCancha(canchas,cancha) * horasEf) : ''}`
        const hrefReservar = escenario?.whatsapp ? `https://wa.me/${escenario.whatsapp}?text=${encodeURIComponent(mensajeWA)}` : null
        return (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,15,13,.55)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
          <div style={{ background:'#fff', borderRadius:'18px', padding:'24px', width:'380px', maxWidth:'100%', boxShadow:'0 20px 60px rgba(0,0,0,.25)' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'4px' }}>
              <div style={{ fontWeight:800, fontSize:'1rem' }}>Reservar {nombreCancha(canchas, cancha)}</div>
              <button onClick={cerrarModal} style={{ background:'none', border:'none', cursor:'pointer', color:S.muted }}><X size={18}/></button>
            </div>
            <div style={{ fontSize:'.78rem', color:S.muted, marginBottom:'16px' }}>{fmtDate(fecha)} — {fmtHora12(modalSlot)}{horasEf > 1 ? ` a ${fmtHora12(horaFin(modalSlot, horasEf))}` : ''} · {horasEf} {horasEf === 1 ? 'hora' : 'horas'}{precioCancha(canchas,cancha) > 0 ? ` · ${fmtMoney(precioCancha(canchas,cancha) * horasEf)}` : ''}</div>

            {estadoEnvio === 'ocupado' ? (
              <div style={{ textAlign:'center', padding:'10px 0 4px' }}>
                <div style={{ fontSize:'2rem', marginBottom:8 }}>😕</div>
                <div style={{ fontWeight:800, fontSize:'.95rem', marginBottom:6 }}>Ese horario ya no está disponible</div>
                <div style={{ fontSize:'.8rem', color:S.muted, marginBottom:18 }}>Alguien más reservó {nombreCancha(canchas, cancha)} a esa hora justo antes que tú. Elige otro horario.</div>
                <button onClick={cerrarModal} style={{ width:'100%', padding:'12px', background:S.green, border:'none', borderRadius:'12px', cursor:'pointer', color:'#fff', fontWeight:800, fontSize:'.85rem' }}>Elegir otro horario</button>
              </div>
            ) : estadoEnvio === 'ok' ? (
              <div style={{ textAlign:'center', padding:'10px 0 4px' }}>
                <div style={{ fontSize:'2rem', marginBottom:8 }}>✅</div>
                <div style={{ fontWeight:800, fontSize:'.95rem', marginBottom:6 }}>{buscaRival ? '¡Publicado! Ya estás buscando rival' : '¡Solicitud registrada!'}</div>
                <div style={{ fontSize:'.8rem', color:S.muted, marginBottom:18 }}>{buscaRival
                  ? 'Tu equipo ya sale en la página buscando rival. Cuando otro equipo se una, la cancha te avisa por WhatsApp. Si no le diste enviar al mensaje, hazlo.'
                  : 'Ya quedó pendiente de confirmar. Si no le diste enviar al mensaje en WhatsApp, hazlo para que te confirmen.'}</div>
                <button onClick={cerrarModal} style={{ width:'100%', padding:'12px', background:S.green, border:'none', borderRadius:'12px', cursor:'pointer', color:'#fff', fontWeight:800, fontSize:'.85rem' }}>Listo</button>
              </div>
            ) : estadoEnvio === 'esperando' ? (
              <div style={{ textAlign:'center', padding:'10px 0 4px' }}>
                <div style={{ fontSize:'2rem', marginBottom:8 }}>📲</div>
                <div style={{ fontWeight:800, fontSize:'.95rem', marginBottom:6 }}>Guardando tu reserva...</div>
                <div style={{ fontSize:'.8rem', color:S.muted }}>Ya casi — en un momento se abre WhatsApp para que la confirmes.</div>
              </div>
            ) : (
              <>
                {estadoEnvio === 'timeout' && (
                  <div style={{ background:'rgba(220,38,38,.08)', color:S.loss, borderRadius:8, padding:'8px 12px', fontSize:'.75rem', marginBottom:14, textAlign:'center' }}>
                    No se pudo guardar la reserva. Revisa tu conexión e intenta de nuevo.
                  </div>
                )}
                <div style={{ marginBottom:'12px' }}><label style={lbl}>Nombre *</label><input value={nombre} onChange={e=>setNombre(e.target.value)} style={inp} placeholder="Tu nombre"/></div>
                <div style={{ marginBottom:'12px' }}><label style={lbl}>Número de WhatsApp real para confirmar la reserva *</label><input type="tel" value={telefono} onChange={e=>setTelefono(e.target.value)} style={inp} placeholder="3001234567"/></div>
                {permiteRival && (
                  <div style={{ marginBottom:'14px' }}>
                    <label style={lbl}>¿Tienes los dos equipos?</label>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                      {[[false, '✅ Sí, tengo rival', 'Reservo la cancha'], [true, '⚔️ No, busco rival', 'Solo tengo mi equipo']].map(([v, t, d]) => (
                        <button key={String(v)} type="button" onClick={() => { setBuscaRival(v); setError('') }}
                          style={{ padding:'10px 8px', borderRadius:12, cursor:'pointer', textAlign:'center', fontFamily:'inherit',
                            border: buscaRival === v ? `2px solid ${v ? S.warn : S.green}` : `1.5px solid ${S.border}`, background: buscaRival === v ? (v ? 'rgba(217,119,6,.08)' : S.greenDim) : '#fff' }}>
                          <div style={{ fontWeight:900, fontSize:'.84rem', color:S.text }}>{t}</div>
                          <div style={{ fontSize:'.7rem', color:S.muted, marginTop:2 }}>{d}</div>
                        </button>
                      ))}
                    </div>
                    {buscaRival && (
                      <div style={{ fontSize:'.74rem', color:S.text2, background:'rgba(217,119,6,.08)', borderRadius:10, padding:'9px 11px', marginTop:8, lineHeight:1.45 }}>
                        Tu equipo sale publicado <b>buscando rival</b> en la página y en el flyer. Mientras nadie se una, el horario sigue libre: si un grupo con los dos equipos lo reserva primero, la cancha te avisa por WhatsApp.
                      </div>
                    )}
                  </div>
                )}
                <div style={{ marginBottom:'18px' }}><label style={lbl}>{buscaRival ? 'Nombre de tu equipo *' : 'Equipo (opcional)'}</label><input value={equipo} onChange={e=>setEquipo(e.target.value)} style={inp} placeholder="Nombre del equipo"/></div>
                {error && <div style={{ color:S.loss, fontSize:'.78rem', marginBottom:'14px' }}>{error}</div>}
                <div style={{ fontSize:'.7rem', color:S.muted, marginBottom:'10px', textAlign:'center' }}>Al enviar, tu reserva queda guardada y se abre WhatsApp para que la confirmes con el lugar.</div>
                <a href={hrefReservar} target="_blank" rel="noreferrer" onClick={handleReservar}
                  style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8, width:'100%', padding:'13px', background:S.green, border:'none', borderRadius:'12px', cursor:'pointer', color:'#fff', fontWeight:800, fontSize:'.9rem', textDecoration:'none', boxSizing:'border-box' }}>
                  <FaWhatsapp size={17}/> {buscaRival ? 'Publicar que busco rival' : 'Enviar reserva por WhatsApp'}
                </a>
              </>
            )}
          </div>
        </div>
        )
      })()}

      {unirse && (() => {
        const cU = canchas.find(c => c.slug === unirse.cancha)
        const hU = Math.max(1, Math.round((unirse.duracion || 60) / 60))
        const valorU = (cU?.precio_hora || 0) * hU
        const msgU = `Hola, quiero jugar contra ${unirse.equipo || 'el equipo que busca rival'} en la ${nombreCancha(canchas, unirse.cancha)}.\n` +
          `Fecha: ${fmtDate(unirse.fecha)}\nHora: ${fmtHora12(unirse.hora)}${hU > 1 ? ' a ' + fmtHora12(horaFin(unirse.hora, hU)) : ''}\nNombre: ${nombre.trim() || '-'}\nWhatsApp: ${telefono.trim() || '-'}\nMi equipo: ${equipo.trim() || '-'}`
        const hrefU = escenario?.whatsapp ? `https://wa.me/${escenario.whatsapp}?text=${encodeURIComponent(msgU)}` : null
        const cerrarU = () => { setUnirse(null); setEstadoUnirse({ paso: 'idle', msg: '' }) }
        return (
          <div style={{ position:'fixed', inset:0, background:'rgba(10,15,13,.55)', zIndex:500, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }}>
            <div style={{ background:'#fff', borderRadius:'18px', padding:'24px', width:'380px', maxWidth:'100%', boxShadow:'0 20px 60px rgba(0,0,0,.25)' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'4px' }}>
                <div style={{ fontWeight:900, fontSize:'1.05rem' }}>⚔️ Jugar contra {unirse.equipo || 'ellos'}</div>
                <button onClick={cerrarU} style={{ background:'none', border:'none', cursor:'pointer', color:S.muted }}><X size={18}/></button>
              </div>
              <div style={{ fontSize:'.8rem', color:S.muted, marginBottom:'16px' }}>
                {nombreCancha(canchas, unirse.cancha)} · {fmtDate(unirse.fecha)} · {fmtHora12(unirse.hora)}{hU > 1 ? ` a ${fmtHora12(horaFin(unirse.hora, hU))}` : ''}{valorU > 0 ? ` · Cancha ${fmtMoney(valorU)}` : ''}{cU?.incluye ? ` · ${cU.incluye}` : ''}
              </div>
              {estadoUnirse.paso === 'ok' ? (
                <div style={{ textAlign:'center', padding:'6px 0 2px' }}>
                  <div style={{ fontSize:'2rem', marginBottom:8 }}>🤝</div>
                  <div style={{ fontWeight:800, fontSize:'.95rem', marginBottom:6 }}>¡Partido armado!</div>
                  <div style={{ fontSize:'.8rem', color:S.muted, marginBottom:18 }}>Ya quedaste como rival de {unirse.equipo || 'ese equipo'}. La cancha les confirma a los dos por WhatsApp. Si no le diste enviar al mensaje, hazlo.</div>
                  <button onClick={cerrarU} style={{ width:'100%', padding:'12px', background:S.green, border:'none', borderRadius:'12px', cursor:'pointer', color:'#fff', fontWeight:800, fontSize:'.85rem' }}>Listo</button>
                </div>
              ) : estadoUnirse.paso === 'esperando' ? (
                <div style={{ textAlign:'center', padding:'10px 0 4px' }}>
                  <div style={{ fontSize:'2rem', marginBottom:8 }}>📲</div>
                  <div style={{ fontWeight:800, fontSize:'.95rem' }}>Guardando…</div>
                </div>
              ) : (
                <>
                  {estadoUnirse.msg && (
                    <div style={{ background:'rgba(220,38,38,.08)', color:S.loss, borderRadius:8, padding:'8px 12px', fontSize:'.78rem', marginBottom:14, textAlign:'center', fontWeight:700 }}>{estadoUnirse.msg}</div>
                  )}
                  <div style={{ marginBottom:'12px' }}><label style={lbl}>Tu nombre *</label><input value={nombre} onChange={e=>setNombre(e.target.value)} style={inp} placeholder="Tu nombre"/></div>
                  <div style={{ marginBottom:'12px' }}><label style={lbl}>Tu WhatsApp *</label><input type="tel" value={telefono} onChange={e=>setTelefono(e.target.value)} style={inp} placeholder="3001234567"/></div>
                  <div style={{ marginBottom:'18px' }}><label style={lbl}>Nombre de tu equipo *</label><input value={equipo} onChange={e=>setEquipo(e.target.value)} style={inp} placeholder="Nombre del equipo"/></div>
                  {estadoUnirse.paso === 'error' ? (
                    <button onClick={cerrarU} style={{ width:'100%', padding:'13px', background:'#fff', border:`1.5px solid ${S.border}`, borderRadius:'12px', cursor:'pointer', color:S.text, fontWeight:800, fontSize:'.88rem' }}>Ver otros horarios</button>
                  ) : (
                    <a href={hrefU} target="_blank" rel="noreferrer" onClick={handleUnirse}
                      style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8, width:'100%', padding:'13px', background:S.warn, border:'none', borderRadius:'12px', cursor:'pointer', color:'#fff', fontWeight:900, fontSize:'.9rem', textDecoration:'none', boxSizing:'border-box' }}>
                      ⚔️ Unirme como rival
                    </a>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })()}
    </div>
  )
}

function StepLabel({ n, texto }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:9, marginBottom:14 }}>
      <div style={{ width:24, height:24, borderRadius:'50%', background:S.green, color:'#fff', fontWeight:900, fontSize:'.75rem', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>{n}</div>
      <div style={{ fontWeight:800, fontSize:'.95rem' }}>{texto}</div>
    </div>
  )
}
