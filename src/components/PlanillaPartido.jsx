import { guardarEnVivo, guardarResultadoPartido } from '../lib/guardarEnVivo'
import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { conPlayers } from '../lib/planillaJugadores'
import { cargarGolesW } from '../lib/puntosTorneo'
import { resolverPrediccionesPartido, anularPrediccionesPartido } from '../lib/predix'
import { X, Printer, Play, Pause, RotateCcw, Minimize2, Maximize2, Move, Edit2 } from 'lucide-react'
import { PLANILLA_ABIERTA_KEY } from '../lib/planillaRecovery'
import { construirDeudaTarjetas, fetchMatchesInfo } from '../lib/tarjetasDeuda'
import { fmtHoraDate } from '../lib/horaHelpers'
import { errorAmigable } from '../lib/mensajesError'
import { comprimirImagen } from '../lib/imageCompress'
import { limpiarStatsObsoletas, borrarStatsDePartido } from '../lib/statsPartido'
import PlanillaPenales, { PreguntaPenales } from './PlanillaPenales'
import { necesitaPreguntarPenales, filasParaGuardar, normalizarGanador, sumarGlobal, criterioLlave, eliminacionDirecta } from '../lib/penales'
import { prepararAlarma, sonarAlarmaUnaVez, detenerVibracion, usePantallaEncendida } from '../lib/alarmaTiempo'
import { useCierreAutomatico, guardarInformeCierreAuto, calcularFinTiempoSnap, registrarPlanillaAbierta } from '../lib/cierreAutomatico'
import { BotonTransferencia } from './CobrosCancha'
import AvisoRojaInforme from './AvisoRojaInforme'

const AZUL = '#1a3a8a'
const ROJO = '#d93025'

// Estilos de la tabla de jugadores — movidos acá afuera (antes vivían
// adentro de PlanillaPartido) porque son constantes fijas, no dependen de
// nada del componente.
const B    = '1px solid #000'
const cell  = { border: B, padding: '2px 3px', fontSize: '9px', textAlign: 'center', verticalAlign: 'middle', color: '#111' }
const cellL = { border: B, padding: '2px 3px', fontSize: '9px', textAlign: 'left',   verticalAlign: 'middle', color: '#111' }
const inp   = { border: 'none', outline: 'none', width: '100%', fontSize: '9px', textAlign: 'center', background: 'transparent', color: '#111' }
const inpL  = { border: 'none', outline: 'none', width: '100%', fontSize: '9px', textAlign: 'left',   background: 'transparent', color: '#111' }

// Puras (sin depender de nada del componente) — se pueden evaluar acá afuera.
function puedeAbrirFalta(fa, key, i) { return i === 0 ? fa[key][0] === null : fa[key][i-1] !== null && fa[key][i] === null }
function puedeAbrirGol(goles, si) { return si === 0 ? goles[0] === null : goles[si-1] !== null && goles[si] === null }

// La planilla física siempre trae 12 casillas por equipo. Las que sobran
// (sin jugador de la nómina) quedan como filas en blanco que el árbitro
// puede llenar a mano con alguien que no está registrado en el sistema
// (id: null) — se identifican por no tener id, y en la fila se puede
// escribir el nombre directamente.
function conRellenoA12(jugs) {
  const base = jugs || []
  const faltan = Math.max(0, 12 - base.length)
  const vacios = Array.from({ length: faltan }).map(() => ({
    id: null, nombre: '', cedula: '', numero: '', faltasPeriodo: [], amarilla: false, azul: false, roja: false,
    posicion_futbol5: '', posicion_futbol7: '', posicion_futbol11: '',
  }))
  return [...base, ...vacios]
}

// Si el organizador registra un jugador nuevo en alguno de los dos equipos
// MIENTRAS esta planilla ya está abierta (ver el useEffect de más abajo que
// escucha tournament_player_registrations en vivo), lo suma a la lista SIN
// tocar nada de lo que el árbitro ya lleva cargado (números, tarjetas,
// faltas): lo mete en la primera fila vacía (id: null) que quede del relleno
// de conRellenoA12, y si ya no quedan filas vacías, lo agrega al final.
// Torneos con inscripción POR JUGADOR: el jugador queda bloqueado (sin número)
// hasta que el organizador marque su pago en Finanzas. Solo se bloquea si la
// columna inscripcion_pagada existe (migración corrida).
function debeInscripcionReg(r, fc) {
  return fc?.inscripcion_modo === 'jugador' && !!r && ('inscripcion_pagada' in r) && r.inscripcion_pagada !== true
}

function fusionarNuevosJugadores(actual, fresco) {
  // Los jugadores que ya estaban conservan todo lo que el árbitro cargó; lo
  // único que se refresca es el aviso de inscripción sin pagar (puede
  // haberse pagado, o venir viejo de un borrador guardado).
  const frescoPorId = new Map(fresco.filter(j => j.id).map(j => [j.id, j]))
  let cambioFlag = false
  const conFlags = actual.map(j => {
    if (!j.id) return j
    const f = frescoPorId.get(j.id)
    if (!f || f.debeInscripcion === undefined || !!j.debeInscripcion === f.debeInscripcion) return j
    cambioFlag = true
    return { ...j, debeInscripcion: f.debeInscripcion }
  })
  if (cambioFlag) actual = conFlags
  const idsActuales = new Set(actual.filter(j => j.id).map(j => j.id))
  const nuevos = fresco.filter(j => j.id && !idsActuales.has(j.id))
  if (nuevos.length === 0) return actual
  const resultado = [...actual]
  const restantes = [...nuevos]
  for (let i = 0; i < resultado.length && restantes.length; i++) {
    if (resultado[i].id === null) resultado[i] = restantes.shift()
  }
  return [...resultado, ...restantes]
}

function FirmaCanvas({ titulo, onSave, onClose }) {
  const canvasRef = useRef(null)
  const drawing = useRef(false)
  useEffect(() => {
    const c = canvasRef.current, ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.lineCap = 'round'
  }, [])
  function getPos(clientX, clientY, c) {
    const r = c.getBoundingClientRect()
    return { x: clientX - r.left, y: clientY - r.top }
  }
  function startAt(x, y) { const c = canvasRef.current, ctx = c.getContext('2d'); drawing.current = true; ctx.beginPath(); ctx.moveTo(x, y) }
  function drawAt(x, y) { if (!drawing.current) return; const c = canvasRef.current, ctx = c.getContext('2d'); ctx.lineTo(x, y); ctx.stroke() }
  function stopDrawing() { drawing.current = false }

  // Listeners táctiles nativos y explícitamente NO pasivos: los handlers sintéticos
  // de React para touchmove pueden quedar pasivos en algunos navegadores Android,
  // haciendo que preventDefault() no funcione y la página haga scroll/zoom en vez
  // de dibujar — eso es lo que hacía fallar la firma a veces.
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    function onTouchStart(e) { e.preventDefault(); const t = e.touches[0]; const p = getPos(t.clientX, t.clientY, c); startAt(p.x, p.y) }
    function onTouchMove(e)  { e.preventDefault(); const t = e.touches[0]; const p = getPos(t.clientX, t.clientY, c); drawAt(p.x, p.y) }
    function onTouchEnd(e)   { e.preventDefault(); stopDrawing() }
    c.addEventListener('touchstart', onTouchStart, { passive: false })
    c.addEventListener('touchmove',  onTouchMove,  { passive: false })
    c.addEventListener('touchend',   onTouchEnd,   { passive: false })
    c.addEventListener('touchcancel', onTouchEnd,  { passive: false })
    return () => {
      c.removeEventListener('touchstart', onTouchStart)
      c.removeEventListener('touchmove',  onTouchMove)
      c.removeEventListener('touchend',   onTouchEnd)
      c.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [])

  function handleMouseDown(e) { const p = getPos(e.clientX, e.clientY, canvasRef.current); startAt(p.x, p.y) }
  function handleMouseMove(e) { const p = getPos(e.clientX, e.clientY, canvasRef.current); drawAt(p.x, p.y) }
  function handleMouseUp() { stopDrawing() }
  function limpiar() { const c = canvasRef.current, ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height) }
  function guardar() { onSave(canvasRef.current.toDataURL('image/png')); onClose() }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: '#fff', borderRadius: '12px', padding: '20px', boxShadow: '0 8px 32px rgba(0,0,0,.3)' }}>
        <div style={{ fontWeight: '600', color: '#202124', marginBottom: '12px', textAlign: 'center', fontSize: '.9rem' }}>✍ Firma: {titulo}</div>
        <canvas ref={canvasRef} width={320} height={120} style={{ border: '2px solid #dadce0', borderRadius: '8px', cursor: 'crosshair', display: 'block', touchAction: 'none' }}
          onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp}/>
        <div style={{ display: 'flex', gap: '8px', marginTop: '12px', justifyContent: 'center' }}>
          <button onClick={limpiar} style={{ padding: '7px 14px', background: '#f1f3f4', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', fontSize: '.85rem' }}>Limpiar</button>
          <button onClick={guardar} style={{ padding: '7px 18px', background: AZUL, border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '600' }}>Guardar</button>
          <button onClick={onClose} style={{ padding: '7px 14px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', fontSize: '.85rem' }}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}

function FirmaSlot({ label, firma, onFirmar }) {
  return (
    <div onClick={onFirmar} title="Click para firmar" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed #9aa0a6', borderRadius: '3px', minWidth: '60px', minHeight: '22px', background: '#fafafa', verticalAlign: 'middle' }}>
      {firma ? <img src={firma} style={{ maxWidth: '60px', maxHeight: '20px', objectFit: 'contain' }}/> : <span style={{ fontSize: '7px', color: '#9aa0a6' }}>✍ Firmar</span>}
    </div>
  )
}

function InputCamiseta({ value, onChange, onDoubleClick, repetido, ocupadoPor, onRechazado }) {
  const ref = useRef(null)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.value = String(value ?? '')
  }, [value])
  function handleChange(e) {
    const val = e.target.value.replace(/\D/g, '').slice(0, 2)
    e.target.value = val
    // Número que ya tiene otro jugador del mismo equipo: NO se deja poner.
    if (val.length === 2 && rechazarSiOcupado(val)) return
    if (val.length === 2 || val.length === 0) onChange(val)
    if (val.length === 2 && ref.current) ref.current.blur() // apenas se completa el número, vuelve a su tamaño normal
  }
  function rechazarSiOcupado(val) {
    const quien = ocupadoPor ? ocupadoPor(val) : null
    if (!quien) return false
    if (ref.current) ref.current.value = String(value ?? '') // vuelve al número que tenía
    if (onRechazado) onRechazado(val, quien)
    return true
  }
  function handleBlur(e) {
    const val = e.target.value.replace(/\D/g, '').slice(0, 2)
    if (val !== '' && rechazarSiOcupado(val)) { setFocused(false); return }
    onChange(val); setFocused(false)
  }
  function handleDoubleClick() { if (ref.current) ref.current.value = ''; onChange(''); onDoubleClick() }
  const bg = !value ? '#fff3cd' : repetido ? '#ff4444' : '#111'
  const color = !value ? '#e8710a' : '#fff'
  return (
    <td style={{ border: '1px solid #000', padding: '1px', background: bg, textAlign: 'center', verticalAlign: 'middle', position: 'relative' }}
      title={repetido ? '⚠ Número repetido' : !value ? 'Número obligatorio' : ''}>
      <input ref={ref} defaultValue={String(value ?? '')} onChange={handleChange} onFocus={() => setFocused(true)} onBlur={handleBlur}
        onDoubleClick={handleDoubleClick} placeholder="N°" maxLength={2} inputMode="numeric"
        style={{
          border: focused ? '2px solid #1a73e8' : 'none', outline: 'none',
          width: focused ? '40px' : '100%', height: focused ? '32px' : 'auto',
          fontSize: focused ? '19px' : '11px', fontWeight: '900', textAlign: 'center',
          background: focused ? '#fff' : 'transparent', color: focused ? '#111' : color,
          position: focused ? 'absolute' : 'static', top: focused ? '50%' : 'auto', left: focused ? '50%' : 'auto',
          transform: focused ? 'translate(-50%, -50%)' : 'none', zIndex: focused ? 60 : 'auto',
          borderRadius: focused ? '7px' : '0', boxShadow: focused ? '0 4px 14px rgba(0,0,0,.4)' : 'none',
          transition: 'all .12s ease',
        }}/>
    </td>
  )
}

// Aviso de "inscripción sin pagar" (torneos con cobro por jugador). Acá no se
// cobra nada: el pago lo marca el organizador en Finanzas y el jugador se
// libera solo.
function ModalInscripcionJugador({ jugador, tarifa, onClose }) {
  return (
    <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 9700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '380px', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: '1.6rem', marginBottom: '4px' }}>💵</div>
        <div style={{ fontWeight: '800', color: '#202124', fontSize: '1.05rem', marginBottom: '4px' }}>{jugador?.nombre || 'Jugador'}</div>
        <div style={{ fontSize: '.82rem', color: '#5f6368', marginBottom: '14px' }}>
          Su inscripción no está pagada. Es solo un aviso: puede salir con su número de camiseta y jugar normal. El pago lo registra el organizador en Finanzas.
        </div>
        {tarifa > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '10px', borderTop: '1px solid #eee', fontWeight: '800', fontSize: '.95rem' }}>
            <span>Cobro por jugador</span><span>${tarifa.toLocaleString('es-CO')}</span>
          </div>
        )}
        <button onClick={onClose} style={{ marginTop: '16px', width: '100%', padding: '11px', borderRadius: '10px', border: 'none', background: '#202124', color: '#fff', fontWeight: '700', cursor: 'pointer' }}>Entendido</button>
      </div>
    </div>
  )
}

// Detalle de qué tarjeta(s) sin pagar tiene un jugador — se abre al hacer
// click en el aviso "⚠️ DEBE TARJETA" o en la casilla bloqueada del número
// de camiseta. Se actualiza solo (y se cierra solo si ya pagó) por la
// suscripción en tiempo real a player_match_stats.
function ModalDeudaTarjeta({ jugador, items, equiposNombre, onClose, onDesbloquear }) {
  const total = items.reduce((sum, it) => sum + (it.monto || 0), 0)
  // Paso 1: botón «Ya pagó — desbloquear». Paso 2: confirmar que el dinero sí se recibió.
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  async function desbloquear() {
    if (enviando) return
    setEnviando(true); setError('')
    const r = await onDesbloquear(jugador)
    setEnviando(false)
    if (!r?.ok) { setError(r?.error || 'No se pudo desbloquear. Intenta de nuevo.'); setConfirmando(false) }
    // Si salió bien, la planilla se actualiza sola y este cuadro se cierra
  }
  const iconoTipo = { Amarilla: '🟨', Azul: '🟦', Roja: '🟥' }
  const colorTipo = { Amarilla: '#c46200', Azul: '#1a56c7', Roja: '#d93025' }
  return (
    <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 9700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '380px', maxHeight: '90vh', overflowY: 'auto', overscrollBehavior: 'contain', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: '1.6rem', marginBottom: '4px' }}>⚠️</div>
        <div style={{ fontWeight: '800', color: '#202124', fontSize: '1.05rem', marginBottom: '4px' }}>{jugador?.nombre || 'Jugador'}</div>
        <div style={{ fontSize: '.82rem', color: '#5f6368', marginBottom: '14px' }}>
          Debe tarjeta(s) sin pagar de partidos anteriores de este torneo. No puede salir con número de camiseta en esta planilla hasta ponerse al día.
        </div>
        {items.length === 0 ? (
          <div style={{ fontSize: '.85rem', color: '#5f6368', fontStyle: 'italic' }}>Sin detalle disponible.</div>
        ) : items.map((it, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '9px 0', borderBottom: '1px solid #eee' }}>
            <div>
              <span style={{ fontWeight: '800', color: colorTipo[it.tipo] || '#202124', fontSize: '.88rem' }}>
                {(it.tiposDelPartido || [it.tipo]).map(t => iconoTipo[t] || '🃏').join(' ')} {(it.tiposDelPartido || [it.tipo]).join(' + ')}
              </span>
              {it.tiposDelPartido?.length > 1 && (
                <div style={{ fontSize: '.68rem', color: '#5f6368' }}>Varias en el mismo partido — se cobra solo la de mayor valor</div>
              )}
              {(it.home_team_id || it.away_team_id) && (
                <div style={{ fontSize: '.72rem', color: '#5f6368', marginTop: '2px' }}>
                  {equiposNombre?.[it.home_team_id] || '?'} vs {equiposNombre?.[it.away_team_id] || '?'}
                  {it.fecha ? ' · ' + new Date(it.fecha).toLocaleDateString('es-CO') : ''}
                </div>
              )}
            </div>
            {it.monto > 0 && <div style={{ fontWeight: '800', fontSize: '.88rem', color: '#202124', whiteSpace: 'nowrap' }}>${it.monto.toLocaleString('es-CO')}</div>}
          </div>
        ))}
        {total > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', paddingTop: '10px', fontWeight: '800', fontSize: '.95rem' }}>
            <span>Total a pagar</span><span>${total.toLocaleString('es-CO')}</span>
          </div>
        )}
        {onDesbloquear && items.length > 0 && (
          <div style={{ marginTop: '16px' }}>
            {error && <div style={{ background: '#fce8e6', color: '#b3261e', borderRadius: '8px', padding: '9px 11px', fontSize: '.8rem', fontWeight: '600', marginBottom: '10px' }}>{error}</div>}
            {!confirmando ? (
              <button onClick={() => { setError(''); setConfirmando(true) }}
                style={{ width: '100%', padding: '14px', background: '#188038', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: '800', fontSize: '.98rem', cursor: 'pointer' }}>
                Ya pagó — desbloquear
              </button>
            ) : (
              <div style={{ background: '#e6f4ea', border: '1px solid #a8dab5', borderRadius: '10px', padding: '12px' }}>
                <div style={{ fontWeight: '800', color: '#0d652d', fontSize: '.9rem', marginBottom: '4px' }}>
                  ¿Ya recibiste {total > 0 ? '$' + total.toLocaleString('es-CO') : 'el pago'} de {jugador?.nombre || 'este jugador'}?
                </div>
                <div style={{ fontSize: '.75rem', color: '#3c4043', marginBottom: '10px' }}>Se anota el pago en Finanzas del torneo y el jugador queda desbloqueado.</div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button disabled={enviando} onClick={() => setConfirmando(false)}
                    style={{ flex: 1, padding: '12px', background: '#fff', color: '#3c4043', border: '1px solid #dadce0', borderRadius: '9px', fontWeight: '700', fontSize: '.85rem', cursor: 'pointer' }}>No, volver</button>
                  <button disabled={enviando} onClick={desbloquear}
                    style={{ flex: 1.4, padding: '12px', background: '#188038', color: '#fff', border: 'none', borderRadius: '9px', fontWeight: '800', fontSize: '.85rem', cursor: enviando ? 'wait' : 'pointer', opacity: enviando ? .7 : 1 }}>
                    {enviando ? 'Guardando…' : 'Sí, ya me pagó'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <button onClick={onClose} style={{ marginTop: '12px', width: '100%', padding: '11px', background: '#1a3a8a', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: '700', fontSize: '.9rem', cursor: 'pointer' }}>
          Entendido
        </button>
      </div>
    </div>
  )
}

function ModalMVP({ jugadoresLocal, jugadoresVisitante, partido, mvpGuardado, onGuardar, onSaltear }) {
  const [equipo,  setEquipo]  = useState('')
  const [numero,  setNumero]  = useState('')
  const [jugador, setJugador] = useState(null)
  const [error,   setError]   = useState('')

  useEffect(() => {
    if (mvpGuardado) {
      const jug = [...jugadoresLocal, ...jugadoresVisitante].find(j => j.id === mvpGuardado)
      if (jug) setJugador(jug)
    }
  }, [mvpGuardado])

  function handleNumero(e) {
    const val = e.target.value.replace(/\D/g, '').slice(0, 2)
    setNumero(val); setError('')
    if (val && equipo) {
      const jugs = equipo === 'local' ? jugadoresLocal : jugadoresVisitante
      setJugador(jugs.find(j => String(j.numero) === val) || null)
    } else setJugador(null)
  }
  function handleEquipo(e) { setEquipo(e.target.value); setNumero(''); setJugador(null); setError('') }
  function handleGuardar() {
    if (!equipo)  { setError('Selecciona el equipo'); return }
    if (!numero)  { setError('Ingresa el número de camiseta'); return }
    if (!jugador) { setError('No se encontró ese número en el equipo'); return }
    if (!jugador.id) { setError('Ese jugador no está registrado en el sistema — no puede ser MVP'); return }
    onGuardar(jugador.id)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '100%', maxWidth: '420px', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div style={{ fontSize: '2rem', marginBottom: '8px' }}>⭐</div>
          <div style={{ fontWeight: '700', color: '#202124', fontSize: '1.1rem' }}>MVP del partido</div>
          <div style={{ fontSize: '.78rem', color: '#5f6368', marginTop: '4px' }}>{partido.home?.name} vs {partido.away?.name}</div>
          <div style={{ fontSize: '.72rem', color: '#d93025', marginTop: '6px', fontWeight: '600' }}>* Obligatorio para guardar el resultado</div>
        </div>
        {mvpGuardado && jugador && (
          <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '10px', padding: '10px 14px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '1.2rem' }}>⭐</span>
            <div><div style={{ fontSize: '.78rem', color: '#795548', fontWeight: '700' }}>MVP ya guardado</div><div style={{ fontSize: '.85rem', color: '#202124', fontWeight: '600' }}>{jugador.nombre} · #{jugador.numero}</div></div>
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={{ fontSize: '.78rem', fontWeight: '500', color: '#5f6368', display: 'block', marginBottom: '5px' }}>Equipo</label>
            <select value={equipo} onChange={handleEquipo} style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #dadce0', borderRadius: '8px', fontSize: '.9rem', color: '#202124', outline: 'none', background: '#fff' }}>
              <option value="">Seleccionar equipo...</option>
              <option value="local">{partido.home?.name}</option>
              <option value="visitante">{partido.away?.name}</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: '.78rem', fontWeight: '500', color: '#5f6368', display: 'block', marginBottom: '5px' }}>Número de camiseta</label>
            <input value={numero} onChange={handleNumero} placeholder="Ej: 10" inputMode="numeric" maxLength={2} disabled={!equipo}
              style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #dadce0', borderRadius: '8px', fontSize: '1.2rem', fontWeight: '700', color: '#202124', outline: 'none', boxSizing: 'border-box', background: !equipo ? '#f8f9fa' : '#fff' }}/>
          </div>
          <div style={{ minHeight: '44px', background: jugador ? '#e6f4ea' : numero && equipo ? '#fce8e6' : '#f8f9fa', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '10px', border: `1px solid ${jugador ? '#ceead6' : numero && equipo ? '#fad2cf' : '#e8eaed'}` }}>
            {jugador ? (
              <><span style={{ fontSize: '1.4rem' }}>✅</span><div><div style={{ fontWeight: '700', color: '#1e8e3e', fontSize: '.95rem' }}>{jugador.nombre}</div><div style={{ fontSize: '.72rem', color: '#5f6368' }}>Camiseta #{jugador.numero}</div></div></>
            ) : numero && equipo ? (
              <><span style={{ fontSize: '1.4rem' }}>❌</span><div style={{ fontSize: '.82rem', color: '#d93025' }}>No se encontró camiseta #{numero}</div></>
            ) : (
              <div style={{ fontSize: '.78rem', color: '#9aa0a6' }}>El nombre del jugador aparecerá aquí</div>
            )}
          </div>
          {error && <div style={{ background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '8px', padding: '8px 12px', fontSize: '.78rem', color: '#d93025' }}>{error}</div>}
          <button onClick={handleGuardar} disabled={!jugador}
            style={{ padding: '12px', background: !jugador ? '#dadce0' : '#1a73e8', border: 'none', borderRadius: '10px', cursor: !jugador ? 'not-allowed' : 'pointer', color: !jugador ? '#9aa0a6' : '#fff', fontWeight: '700', fontSize: '.95rem' }}>
            ⭐ Guardar MVP y resultado
          </button>
          {/* Ya no existe "guardar sin MVP": el resultado NO se guarda hasta
              elegir el MVP. Este botón solo vuelve a la planilla para revisar
              los jugadores y recordar quién fue. */}
          <button onClick={onSaltear} style={{ padding: '11px', background: 'none', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.82rem', fontWeight: '600' }}>
            ← Volver a ver la planilla
          </button>
          <div style={{ fontSize: '.68rem', color: '#9aa0a6', textAlign: 'center' }}>El resultado no se guarda hasta que elijas el MVP</div>
        </div>
      </div>
    </div>
  )
}

function ModalSeleccionArquero({ nombreEquipo, jugadores, onSeleccionar }) {
  const disponibles = jugadores.filter(j => j.numero !== '' && j.numero !== null && j.numero !== undefined)
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '380px', maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
        <div style={{ textAlign: 'center', marginBottom: '14px' }}>
          <div style={{ fontSize: '2rem', marginBottom: '6px' }}>🧤</div>
          <div style={{ fontWeight: '800', color: '#202124', fontSize: '1.05rem' }}>Arquero obligatorio</div>
          <div style={{ fontSize: '.82rem', color: '#5f6368', marginTop: '4px', fontWeight: '600' }}>{nombreEquipo}</div>
          <div style={{ fontSize: '.72rem', color: '#d93025', marginTop: '8px', fontWeight: '600' }}>Selecciona quién arranca en el arco. No se puede anotar nada de este equipo sin esto.</div>
        </div>
        <div style={{ overflowY: 'auto', flex: 1, border: '1px solid #e8eaed', borderRadius: '10px' }}>
          {disponibles.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', fontSize: '.8rem', color: '#9aa0a6' }}>Primero asigna los números de camiseta para poder elegir el arquero.</div>
          ) : disponibles.map(j => (
            <div key={j.id || j.numero} onClick={() => onSeleccionar(j)}
              style={{ padding: '12px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', borderBottom: '1px solid #f1f3f4' }}
              onMouseEnter={e => e.currentTarget.style.background = '#f8f9fa'}
              onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
              <span style={{ fontWeight: '800', color: '#111', minWidth: '32px', background: '#e8f0fe', borderRadius: '6px', textAlign: 'center', padding: '4px 6px', fontSize: '.9rem' }}>#{j.numero}</span>
              <span style={{ fontSize: '.9rem', color: '#202124', fontWeight: '600' }}>{j.nombre || 'Sin nombre'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ModalEspecial({ tipo, partido, onConfirmar, onCancelar }) {
  const esW = tipo === 'w'
  const [golesW, setGolesW] = useState(3)
  useEffect(() => {
    if (!partido?.tournament_id) return
    let vivo = true
    cargarGolesW(partido.tournament_id).then(g => { if (vivo) setGolesW(g) })
    return () => { vivo = false }
  }, [partido?.tournament_id])
  const [equipoGana, setEquipoGana] = useState('')
  const [foto, setFoto] = useState(null)
  const [fotoPreview, setFotoPreview] = useState(null)
  function handleFoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setFoto(file)
    setFotoPreview(URL.createObjectURL(file))
  }
  function handleConfirmar() {
    if (esW && (!equipoGana || !foto)) return
    onConfirmar({ tipo, equipoGana: esW ? equipoGana : null, foto: esW ? foto : null })
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '100%', maxWidth: '400px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div style={{ fontSize: '2rem', marginBottom: '8px' }}>{esW ? '🏆' : '❌'}</div>
          <div style={{ fontWeight: '700', color: '#202124', fontSize: '1.1rem' }}>{esW ? 'Partido por W' : 'Partido Desierto'}</div>
          <div style={{ fontSize: '.82rem', color: '#5f6368', marginTop: '8px', lineHeight: 1.5 }}>
            {esW ? 'Un equipo no se presentó. El equipo que SÍ asistió gana ' + golesW + ' a 0.' : 'Ninguno de los dos equipos se presentó. El partido queda anulado.'}
          </div>
        </div>
        <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: '10px', padding: '12px 14px', marginBottom: '16px' }}>
          <div style={{ fontSize: '.78rem', color: '#795548', fontWeight: '700', marginBottom: '4px' }}>⚠️ Predicciones</div>
          <div style={{ fontSize: '.75rem', color: '#795548' }}>Este partido <b>no contará</b> para las predicciones.</div>
        </div>
        {esW && (
          <div style={{ marginBottom: '16px' }}>
            <label style={{ fontSize: '.78rem', fontWeight: '600', color: '#5f6368', display: 'block', marginBottom: '8px' }}>¿Qué equipo SÍ se presentó?</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={() => setEquipoGana('local')} style={{ flex: 1, padding: '10px', border: `2px solid ${equipoGana === 'local' ? '#1e8e3e' : '#dadce0'}`, borderRadius: '8px', cursor: 'pointer', background: equipoGana === 'local' ? '#e6f4ea' : '#fff', color: equipoGana === 'local' ? '#1e8e3e' : '#5f6368', fontWeight: equipoGana === 'local' ? '700' : '400', fontSize: '.82rem' }}>{partido.home?.name}</button>
              <button onClick={() => setEquipoGana('visitante')} style={{ flex: 1, padding: '10px', border: `2px solid ${equipoGana === 'visitante' ? '#1e8e3e' : '#dadce0'}`, borderRadius: '8px', cursor: 'pointer', background: equipoGana === 'visitante' ? '#e6f4ea' : '#fff', color: equipoGana === 'visitante' ? '#1e8e3e' : '#5f6368', fontWeight: equipoGana === 'visitante' ? '700' : '400', fontSize: '.82rem' }}>{partido.away?.name}</button>
            </div>
          </div>
        )}
        {esW && (
          <div style={{ marginBottom: '16px' }}>
            <label style={{ fontSize: '.78rem', fontWeight: '600', color: '#5f6368', display: 'block', marginBottom: '8px' }}>📸 Foto del equipo que se presentó</label>
            {fotoPreview ? (
              <div style={{ position: 'relative' }}>
                <img src={fotoPreview} alt="Foto del equipo" style={{ width: '100%', maxHeight: '220px', objectFit: 'cover', borderRadius: '10px', border: '1px solid #dadce0' }}/>
                <label style={{ display: 'block', marginTop: '8px', textAlign: 'center', padding: '9px', background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', cursor: 'pointer', color: '#1a73e8', fontWeight: '600', fontSize: '.8rem' }}>
                  Cambiar foto
                  <input type="file" accept="image/*" onChange={handleFoto} style={{ display: 'none' }}/>
                </label>
              </div>
            ) : (
              <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', padding: '20px', border: '2px dashed #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368' }}>
                <span style={{ fontSize: '1.6rem' }}>📷</span>
                <span style={{ fontSize: '.8rem', fontWeight: '600' }}>Tomar foto o subir de galería</span>
                <input type="file" accept="image/*" onChange={handleFoto} style={{ display: 'none' }}/>
              </label>
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={handleConfirmar} disabled={esW && (!equipoGana || !foto)}
            style={{ flex: 1, padding: '11px', background: esW && (!equipoGana || !foto) ? '#dadce0' : esW ? '#1e8e3e' : '#d93025', border: 'none', borderRadius: '10px', cursor: esW && (!equipoGana || !foto) ? 'not-allowed' : 'pointer', color: '#fff', fontWeight: '700', fontSize: '.875rem' }}>
            Confirmar
          </button>
          <button onClick={onCancelar} style={{ padding: '11px 16px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.875rem' }}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}

// Lista de camisetas para elegir jugador (goles, faltas acumuladas,
// capitán). Se define ACÁ AFUERA (no adentro de PlanillaPartido) a propósito:
// si quedara anidada dentro del componente, React la trataría como un tipo
// de componente NUEVO en cada render del padre (el cronómetro cambia el
// estado "segundos" cada segundo mientras corre) y la desmontaría/montaría
// de nuevo constantemente — eso es lo que hacía que la ventana de elegir
// jugador "se subiera sola" y no dejara hacer scroll hasta el último de la
// lista (se perdía el scroll cada vez que el padre volvía a renderizar).
function DropdownCamisetas({ jugs, dropKey, onSelect, equipo, excluir = [], dropdownOpen, setDropdownOpen, colorLocal, colorVisitante, partido }) {
  if (dropdownOpen !== dropKey) return null
  const usados = new Set((excluir || []).filter(n => n !== '' && n !== null && n !== undefined).map(String))
  const jugsConNumero = jugs.filter(j => j.numero !== '' && j.numero !== null && j.numero !== undefined && !usados.has(String(j.numero)))
  const arriba = equipo !== 'visitante'
  return (
    <>
      {/* Fondo oscuro: enfoca la lista y al tocarlo se cierra */}
      <div onClick={e => { e.stopPropagation(); setDropdownOpen(null) }}
        style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 9490 }}/>
      {/* Ocupa casi toda la altura de la pantalla (top y bottom chiquitos en
          vez de un maxHeight fijo) para que la lista completa de jugadores
          entre sin tener que hacer scroll para ver los últimos. */}
      <div onClick={e => e.stopPropagation()}
        style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)',
          top: '14px', bottom: '14px',
          zIndex: 9500, background: '#fff', border: '1px solid #dadce0', borderRadius: '14px',
          boxShadow: '0 12px 40px rgba(0,0,0,.45)', width: 'min(92vw, 340px)',
          overflowY: 'auto', WebkitOverflowScrolling: 'touch', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '10px 14px', background: arriba ? colorLocal : colorVisitante, color: '#fff', fontWeight: 800, fontSize: '.82rem', position: 'sticky', top: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{arriba ? partido.home?.name : partido.away?.name}</span>
          <span onClick={() => setDropdownOpen(null)} style={{ cursor: 'pointer', fontWeight: 900, padding: '0 4px' }}>✕</span>
        </div>
        {jugsConNumero.length === 0 && <div style={{ padding: '16px', fontSize: '.85rem', color: '#9aa0a6', textAlign: 'center' }}>Sin números disponibles</div>}
        {jugsConNumero.map(j => (
          <div key={j.numero} onClick={() => onSelect(j.numero)}
            style={{ padding: '13px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '12px', borderBottom: '1px solid #f1f3f4' }}
            onMouseEnter={e => e.currentTarget.style.background = '#f8f9fa'}
            onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
            <span style={{ fontWeight: 900, color: '#111', minWidth: '44px', background: '#e8f0fe', borderRadius: '8px', textAlign: 'center', padding: '6px 4px', fontSize: '1.05rem' }}>#{j.numero}</span>
            <span style={{ fontSize: '.92rem', color: '#111', fontWeight: 600 }}>{j.nombre}</span>
          </div>
        ))}
      </div>
    </>
  )
}

// SlotGol/SlotFalta/SlotSeleccion — también afuera del componente por la
// misma razón que DropdownCamisetas (ver comentario ahí arriba): si
// quedaran anidadas adentro de PlanillaPartido, el cronómetro (que cambia
// "segundos" cada segundo) las recrearía como componente nuevo en cada
// render y React las desmontaría/montaría sin parar, rompiendo el scroll
// de la tabla de jugadores — sobre todo notorio en Android. `ctx` trae lo
// que antes tomaban directo del closure del componente (ver más abajo,
// donde se arma `ctx` adentro de PlanillaPartido).
function SlotGol({ equipo, slotIdx, goles, jugs, colorEquipo, ctx }) {
  const { dropdownOpen, setDropdownOpen, colorLocal, colorVisitante, partido, intentarAccionConArquero, equipoTieneArquero, eliminarGol, registrarGol } = ctx
  const gol = goles[slotIdx], num = slotIdx + 1, dropKey = `gol-${equipo}-${slotIdx}`
  const ul = goles.reduce((l, g, i) => g !== null ? i : l, -1), esUl = ul === slotIdx
  const puedeClic = puedeAbrirGol(goles, slotIdx)
  return (
    <td style={{ border: B, padding: '1px 2px', position: 'relative', verticalAlign: 'middle', background: gol ? (gol.periodo === 2 ? ROJO + '45' : AZUL + '45') : (colorEquipo || '#1a3a8a') + '30' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1px' }}>
        <span style={{ fontSize: '8px', color: '#111', minWidth: '9px', fontWeight: '700' }}>{num}</span>
        {gol ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '1px', flex: 1 }} onDoubleClick={() => { if (esUl) eliminarGol(equipo, slotIdx) }} title={esUl ? 'Doble click para eliminar' : ''}>
            <span style={{ fontWeight: '900', fontSize: '10px', color: '#111' }}>#{gol.numero}</span>
            <span style={{ fontSize: '8px', color: '#111' }}>{gol.minuto}</span>
            {esUl && <span style={{ marginLeft: 'auto', color: '#aaa', fontSize: '6px' }}>2x✕</span>}
          </div>
        ) : puedeClic ? (
          <div style={{ flex: 1, position: 'relative' }} onClick={e => { e.stopPropagation(); intentarAccionConArquero(equipo, () => setDropdownOpen(dropdownOpen === dropKey ? null : dropKey)) }}>
            <span style={{ fontSize: '9px', color: equipoTieneArquero(equipo) ? '#555' : '#ccc', cursor: 'pointer', fontWeight: '700' }}>+N°</span>
            <DropdownCamisetas jugs={jugs} dropKey={dropKey} equipo={equipo} onSelect={n => registrarGol(equipo, slotIdx, n)}
              dropdownOpen={dropdownOpen} setDropdownOpen={setDropdownOpen} colorLocal={colorLocal} colorVisitante={colorVisitante} partido={partido}/>
          </div>
        ) : <span style={{ fontSize: '7px', color: '#bbb' }}>—</span>}
      </div>
    </td>
  )
}

function SlotFalta({ equipo, per, i, faltasAcum, jugs, ctx }) {
  const { dropdownOpen, setDropdownOpen, colorLocal, colorVisitante, partido, periodo, setAvisoPeriodo, intentarAccionConArquero, eliminarFaltaAcum, registrarFaltaAcum } = ctx
  const key = `p${per}`, val = faltasAcum[key][i], dropKey = `falta-${equipo}-p${per}-${i}`
  // En el 2do tiempo las casillas del 1er tiempo quedan BLOQUEADAS
  const bloqueadaPorPeriodo = per < periodo
  const puedeClic = !bloqueadaPorPeriodo && puedeAbrirFalta(faltasAcum, key, i)
  return (
    <td style={{ border: B, padding: '2px 1px', position: 'relative', textAlign: 'center', verticalAlign: 'middle', background: val !== null ? (per === 1 ? '#ddeeff' : '#ffdddd') : bloqueadaPorPeriodo ? '#e0e0e0' : puedeClic ? '#f8f9fa' : '#f1f3f4', cursor: 'pointer' }}
      onClick={e => { e.stopPropagation(); if (bloqueadaPorPeriodo && val === null) { setAvisoPeriodo(true); return } if (puedeClic && val === null) intentarAccionConArquero(equipo, () => setDropdownOpen(dropdownOpen === dropKey ? null : dropKey)) }}
      onDoubleClick={e => { e.stopPropagation(); if (val !== null) { if (bloqueadaPorPeriodo) { setAvisoPeriodo(true); return } eliminarFaltaAcum(equipo, per, i) } }}
      title={val !== null ? 'Doble click para eliminar' : ''}>
      {val !== null ? <span style={{ fontWeight: '700', color: '#111', fontSize: '9px' }}>{val}<span style={{ fontSize: '6px', color: '#aaa' }}>2x</span></span>
        : puedeClic ? <span style={{ color: '#555', fontSize: '9px' }}>+</span>
        : <span style={{ color: bloqueadaPorPeriodo ? '#999' : '#ccc', fontSize: '8px' }}>{bloqueadaPorPeriodo ? '🔒' : '—'}</span>}
      <DropdownCamisetas jugs={jugs} dropKey={dropKey} equipo={equipo} onSelect={n => registrarFaltaAcum(equipo, per, i, n)}
        dropdownOpen={dropdownOpen} setDropdownOpen={setDropdownOpen} colorLocal={colorLocal} colorVisitante={colorVisitante} partido={partido}/>
    </td>
  )
}

function SlotSeleccion({ equipo, i, valores, setArr, jugs, dropKeyPrefix, ultimaCol, ctx }) {
  const { dropdownOpen, setDropdownOpen, colorLocal, colorVisitante, partido, intentarAccionConArquero, registrarSeleccion, eliminarSeleccion } = ctx
  const val = valores[i], dropKey = `${dropKeyPrefix}-${equipo}-${i}`
  const puedeClic = i === 0 ? valores[0] === '' : valores[i - 1] !== '' && valores[i] === ''
  return (
    <div style={{ flex: 1, borderRight: ultimaCol ? 'none' : B, padding: '2px', textAlign: 'center', position: 'relative', cursor: 'pointer', background: val ? '#e6f4ea' : puedeClic ? '#f8f9fa' : '#f1f3f4' }}
      onClick={e => { e.stopPropagation(); if (puedeClic && !val) intentarAccionConArquero(equipo, () => setDropdownOpen(dropdownOpen === dropKey ? null : dropKey)) }}
      onDoubleClick={e => { e.stopPropagation(); if (val) eliminarSeleccion(setArr, i) }}
      title={val ? 'Doble click para borrar' : ''}>
      {val ? <span style={{ fontWeight: '700', color: '#111', fontSize: '9px' }}>#{val}</span>
        : puedeClic ? <span style={{ color: '#555', fontSize: '9px' }}>+</span>
        : <span style={{ color: '#ccc', fontSize: '8px' }}>—</span>}
      {/* excluir={valores}: un número ya elegido en esta lista no vuelve a salir */}
      <DropdownCamisetas jugs={jugs} dropKey={dropKey} equipo={equipo} excluir={valores} onSelect={n => registrarSeleccion(setArr, valores, i, n)}
        dropdownOpen={dropdownOpen} setDropdownOpen={setDropdownOpen} colorLocal={colorLocal} colorVisitante={colorVisitante} partido={partido}/>
    </div>
  )
}


// Números de camiseta repetidos dentro de un mismo equipo. Los goles, faltas y tarjetas se asignan POR NÚMERO, así que
// con dos jugadores con el mismo número el gol se le cuenta a los dos (y las estadísticas suman de más).
function numerosRepetidos(jugadores, equipo) {
  const porNumero = {}
  ;(jugadores || []).forEach(j => {
    const n = String(j?.numero ?? '').trim()
    if (!n) return
    ;(porNumero[n] = porNumero[n] || []).push((j.nombre || 'Jugador sin nombre').trim())
  })
  return Object.entries(porNumero).filter(([, nombres]) => nombres.length > 1)
    .map(([numero, nombres]) => ({ equipo: equipo || '', numero, nombres }))
}
export default function PlanillaPartido({ partido, onClose, onGuardarResultado, oculta = false }) {
  // Mientras la planilla está abierta se esconden el título y el menú de abajo del panel y el botón de Ayuda:
  // la planilla ocupa toda la pantalla (así su botón de «Atrás» y la ✕ nunca quedan tapados). Ver index.css.
  useEffect(() => {
    if (oculta) return undefined
    document.body.classList.add('gm-planilla-abierta')
    return () => document.body.classList.remove('gm-planilla-abierta')
  }, [oculta])
  const [loading,            setLoading]            = useState(true)
  const [arbitrosTorneo,     setArbitrosTorneo]     = useState([])
  const [arbitroInput1,      setArbitroInput1]      = useState('')
  const [arbitroInput2,      setArbitroInput2]      = useState('')
  const [showSuggest1,       setShowSuggest1]       = useState(false)
  const [showSuggest2,       setShowSuggest2]       = useState(false)
  const [jugadoresLocal,     setJugadoresLocal]     = useState([])
  const [jugadoresVisitante, setJugadoresVisitante] = useState([])
  const [torneo,             setTorneo]             = useState(null)
  const [guardandoDB,        setGuardandoDB]        = useState(false)
  const [isOnline,           setIsOnline]           = useState(navigator.onLine)
  const [hayDatosLocales,    setHayDatosLocales]    = useState(false)
  const [arbitrosReg,        setArbitrosReg]        = useState([])
  const [hayCambios,         setHayCambios]         = useState(false)
  const [showMVP,            setShowMVP]            = useState(false)
  // Penales: eliminatoria empatada → se pregunta si se definió por penales antes de pedir el MVP.
  const [preguntaPenales,    setPreguntaPenales]    = useState(false)
  const [mostrarPenales,     setMostrarPenales]     = useState(false)
  const [penalesDeclinado,   setPenalesDeclinado]   = useState(false)
  const [tandaPenales,       setTandaPenales]       = useState(null) // { kicks, penalesLocal, penalesVisitante, ganador }
  const [mvpId,              setMvpId]              = useState('')
  const [showEspecial,       setShowEspecial]       = useState(null)
  const [logEdicion,         setLogEdicion]         = useState([]) // historial de ediciones después de cerrada
  const [deudaDetalle,       setDeudaDetalle]       = useState({}) // player_id -> [{tipo, cantidad, monto, fecha, home_team_id, away_team_id}]
  const [equiposNombre,      setEquiposNombre]      = useState({}) // team_id -> name (para mostrar rival en el detalle de deuda)
  const torneoFcRef = useRef(null) // finanzas_config del torneo (para refrescar el bloqueo por inscripción sin re-crear callbacks)
  const [modalInscripcionJugador, setModalInscripcionJugador] = useState(null) // jugador clickeado: inscripción por jugador sin pagar
  const [modalDeudaJugador,  setModalDeudaJugador]  = useState(null) // jugador clickeado para ver detalle de tarjeta(s) sin pagar

  const [hubopenales,      setHuboPenales]      = useState(false)
  const [penalesGanador,   setPenalesGanador]   = useState('')
  const [penalesLocal,     setPenalesLocal]     = useState('')
  const [penalesVisitante, setPenalesVisitante] = useState('')

  const [colorLocal,     setColorLocal]     = useState('#1a3a8a')
  const [colorVisitante, setColorVisitante] = useState('#d93025')
  const [periodo,          setPeriodo]          = useState(1)
  const [segundos,         setSegundos]         = useState(0)
  const [corriendo,        setCorriendo]        = useState(false)
  const [miniCrono,        setMiniCrono]        = useState(true)
  const [tiempoAgotado,    setTiempoAgotado]    = useState(false)
  const [finTiempoEn,      setFinTiempoEn]      = useState(null) // cuándo terminó el 2.º tiempo (epoch ms): de ahí corren los 5 min del cierre automático
  const [tiempoExtra,      setTiempoExtra]      = useState(0)
  const [duracionMinutos,  setDuracionMinutos]  = useState(20)
  const [editandoDuracion, setEditandoDuracion] = useState(false)
  const [duracionInput,    setDuracionInput]    = useState('20')

  const timerRef  = useRef(null)
  const syncTimerRef = useRef(null) // debounce de la sincronización con el servidor
  const inicioEpochRef = useRef(null) // ancla de hora real: si el celular se bloquea o el árbitro cambia de app y el navegador frena el setInterval, al volver se recalcula el tiempo real transcurrido en vez de quedar atrasado
  const ultimoGuardadoSegRef = useRef(0) // último "segundos" que se alcanzó a guardar (evita depender de un múltiplo exacto de 8, que se puede saltar si el navegador frena el timer en 2do plano)
  const registroSimpleEnCursoRef = useRef(new Set()) // nombres ya en proceso/hechos de registro en vivo, para no duplicar el jugador
  const [cronoPos, setCronoPos] = useState({ x: typeof window !== 'undefined' ? window.innerWidth - 320 : 200, y: 20 })
  const dragStart = useRef(null)

  const [golesLocal,      setGolesLocal]      = useState(Array(24).fill(null))
  const [golesVisitante,  setGolesVisitante]  = useState(Array(24).fill(null))
  // Marcador que el partido ya tenía guardado cuando se cargó SIN goleadores (carga rápida con "escribir marcador"):
  // la planilla no tiene a quién ponerle esos goles, pero el resultado no debe verse ni guardarse como 0-0.
  const [marcadorCargado, setMarcadorCargado] = useState({ l: 0, v: 0 })
  // Ida y vuelta: si este partido tiene "hermano" (mismo torneo, misma fase,
  // mismos dos equipos) y ese hermano ya se jugó, se muestra el marcador
  // GLOBAL sumando los goles de ambos partidos — así el árbitro y los
  // equipos ven en vivo quién está clasificando en este momento.
  const [partidoHermano, setPartidoHermano] = useState(null)
  const [faltasAcumLocal, setFaltasAcumLocal] = useState({ p1: Array(5).fill(null), p2: Array(5).fill(null) })
  const [faltasAcumVis,   setFaltasAcumVis]   = useState({ p1: Array(5).fill(null), p2: Array(5).fill(null) })
  const [dropdownOpen,    setDropdownOpen]    = useState(null)
  const [tiroInicial,     setTiroInicial]     = useState(null)
  // Tiempo (timeout) pedido por cada equipo en cada periodo — distinto del
  // saque inicial. Se marca con doble click (igual que las tarjetas) y
  // queda la hora del cronómetro en la que se marcó. A diferencia del saque
  // inicial, acá SÍ pueden pedir tiempo los dos equipos en el mismo periodo
  // (no son mutuamente excluyentes), así que cada equipo tiene su propia
  // marca dentro del mismo objeto del periodo.
  const [tiempoP1,        setTiempoP1]        = useState({ local: false, visitante: false }) // { local: false|hora, visitante: false|hora }
  const [tiempoP2,        setTiempoP2]        = useState({ local: false, visitante: false })

  const [finalistasLocal, setFinalistasLocal] = useState(Array(5).fill(''))
  const [finalistasVis,   setFinalistasVis]   = useState(Array(5).fill(''))
  const [ingresosLocal,   setIngresosLocal]   = useState(Array(7).fill(''))
  const [ingresosVis,     setIngresosVis]     = useState(Array(7).fill(''))

  const [firmaModal, setFirmaModal] = useState(null)
  const [firmas,     setFirmas]     = useState({ capitanLocal: null, capitanVisitante: null, arbitro1: null, arbitro2: null, anotador: null })
  const [capitanes,  setCapitanes]  = useState({ local: '', visitante: '' }) // N° de camiseta del capitán
  // Alarma de fin de tiempo: pita y vibra SIN PARAR hasta que le den "Parar"
  const [alarmaActiva, setAlarmaActiva] = useState(false)
  const alarmaRef = useRef(null)
  const alarmaDisparoRef = useRef(false) // ya sonó la alarma de "tiempo cumplido" de este tiempo
  // Con el cronómetro corriendo la pantalla no se apaga: si el celular se bloquea, el navegador congela la planilla y no podría avisar que se cumplió el tiempo.
  usePantallaEncendida(corriendo)
  // true si el partido YA tenía estadísticas guardadas cuando se abrió esta
  // planilla (o sea, esto es una edición, no el primer guardado) — se usa
  // para no descontar dos veces el contador de sanciones automáticas.
  const yaJugadoRef = useRef(false)
  // Aviso al tocar casillas del 1er tiempo estando en el 2do
  const [avisoPeriodo, setAvisoPeriodo] = useState(false)
  // Informe del partido (obligatorio con roja o partido terminado antes de tiempo)
  const [showInforme,      setShowInforme]      = useState(null) // { motivo, continuar:'mvp'|null, continuarEspecial:info|null }
  const [informeTipo,      setInformeTipo]      = useState('')
  const [avisoRojaInforme, setAvisoRojaInforme] = useState(false)   // aviso grande: hubo roja → falta el informe
  const [informeTexto,     setInformeTexto]     = useState('')
  const [informeGuardado,  setInformeGuardado]  = useState(false)
  const [guardandoInforme, setGuardandoInforme] = useState(false)
  const [dictando,         setDictando]         = useState(false)
  const recVozRef = useRef(null)
  // Modo árbitro solo: interfaz simplificada de celular (botones grandes para
  // gol/tarjetas/faltas) para cuando NO hay planillador. Usa los mismos datos
  // y reglas que la planilla completa.
  const [modoRapido, setModoRapido] = useState(false)
  const [avisoFirmas,    setAvisoFirmas]    = useState(null) // árbitros que faltan por firmar
  const [avisoAcumulado, setAvisoAcumulado] = useState(null) // jugador que completó sus faltas

  const CUERPO_ROLES = ['TECNICO', 'A. TECNICO', 'MASAJISTA', 'MEDICO', 'P. FISICO']
  const [cuerpoLocal, setCuerpoLocal] = useState(CUERPO_ROLES.map(r => ({ rol: r, nombre: '', ci: '', firma: null, amarilla: false, azul: false, roja: false })))
  const [cuerpoVis,   setCuerpoVis]   = useState(CUERPO_ROLES.map(r => ({ rol: r, nombre: '', ci: '', firma: null, amarilla: false, azul: false, roja: false })))

  const [arbitro1,         setArbitro1]         = useState('')
  const [arbitro2,         setArbitro2]         = useState('')
  const [arbitro3,         setArbitro3]         = useState('')
  // Arqueros del partido (obligatorio)
  const [arqueroLocal,     setArqueroLocal]     = useState(null) // { id, numero, name }
  const [arqueroVis,       setArqueroVis]       = useState(null)
  const [histArquerosLocal,setHistArquerosLocal]= useState([])   // [{id,numero,name,orden}]
  const [histArquerosVis,  setHistArquerosVis]  = useState([])
  const [avisoArqueroFaltante, setAvisoArqueroFaltante] = useState(null) // nombre del equipo sin arquero al intentar anotar
  const arqueroSalienteRef = useRef({ local: null, visitante: null })
  const [anotador,         setAnotador]         = useState('')
  const [cronometroNombre, setCronometroNombre] = useState('')
  const [observaciones,    setObservaciones]    = useState('')
  const [horaInicio1,      setHoraInicio1]      = useState('')
  const [horaFin1,         setHoraFin1]         = useState('')
  const [horaInicio2,      setHoraInicio2]      = useState('')
  const [horaFin2,         setHoraFin2]         = useState('')

  const localKey     = `planilla_${partido.id}`
  const cacheJugsKey = `planilla_jugs_${partido.tournament_id}_${partido.id}`
  const arbitrosKey  = `arbitros_torneo_${partido.tournament_id}`
  const limiteSegundos = duracionMinutos * 60 + tiempoExtra * 60

  // Snapshot completo de la planilla (datos + cronómetro) para poder
  // continuar exactamente igual desde OTRO celular si el que la estaba
  // llenando se daña/apaga. snapshotAt permite recalcular cuántos segundos
  // han pasado realmente si el cronómetro seguía corriendo.
  function construirSnap() {
    return {
      jugadoresLocal, jugadoresVisitante, golesLocal, golesVisitante, faltasAcumLocal, faltasAcumVis,
      finalistasLocal, finalistasVis, ingresosLocal, ingresosVis, cuerpoLocal, cuerpoVis,
      arbitro1, arbitro2, arbitro3, anotador, cronometroNombre, observaciones,
      horaInicio1, horaFin1, horaInicio2, horaFin2, tiroInicial, tiempoP1, tiempoP2, colorLocal, colorVisitante,
      duracionMinutos, mvpId, huboPenales: hubopenales, penalesGanador, penalesLocal, penalesVisitante,
      periodo, segundos, corriendo, tiempoAgotado, finTiempoEn, tiempoExtra,
      arqueroLocal, arqueroVis, histArquerosLocal, histArquerosVis,
      firmas, capitanes, informeTexto, informeTipo, informeGuardado, modoRapido,
      savedAt: new Date().toISOString(), pendienteSync: true,
    }
  }

  // Ref que siempre apunta a la versión MÁS RECIENTE de construirSnap(). Hace
  // falta porque el guardado periódico del cronómetro (recalcular/
  // alCambiarVisibilidad, más abajo) vive dentro de un efecto que solo se
  // recrea cuando cambian corriendo/límite/tiempoAgotado — si mientras tanto
  // se marca un gol o una falta sin tocar el cronómetro, ese guardado
  // periódico seguía usando un construirSnap() viejo (de closure) que no
  // incluía el gol nuevo, y lo subía así pisando el borrador bueno: el gol
  // "desaparecía" al recargar (ej. al volver de otra app en el celular).
  const construirSnapRef = useRef(construirSnap)
  construirSnapRef.current = construirSnap

  // Sube el snapshot a Supabase (matches.live_state) para que cualquier otro
  // celular asignado a este partido pueda retomarlo tal cual. No bloquea la
  // interfaz ni rompe nada si falla (ej. sin internet): es solo un respaldo.
  function sincronizarRemoto(snap, { inmediato = false } = {}) {
    // Un partido ya cerrado no deja borradores en la base: al abrir su planilla para revisarla se autoguardaba un
    // borrador (vacío) que después tapaba los datos reales. Si se edita, los cambios solo cuentan al "Guardar resultado".
    if (partido.status === 'finished') return
    clearTimeout(syncTimerRef.current)
    const subir = () => {
      guardarEnVivo(partido.id, 'completa', snap, snap.savedAt)
    }
    if (inmediato) subir()
    else syncTimerRef.current = setTimeout(subir, 1500)
  }

  // Aplica un snapshot (local o del servidor) al estado de la planilla. Si el
  // cronómetro seguía corriendo, se le suma el tiempo real transcurrido desde
  // que se guardó, para que al retomar desde otro celular el reloj muestre lo
  // que realmente debería marcar en este momento, no lo último que se guardó.
  function aplicarSnap(snap, defaultDur) {
    setJugadoresLocal(conRellenoA12(snap.jugadoresLocal)); setJugadoresVisitante(conRellenoA12(snap.jugadoresVisitante))
    setGolesLocal(snap.golesLocal || Array(24).fill(null)); setGolesVisitante(snap.golesVisitante || Array(24).fill(null))
    setFaltasAcumLocal(snap.faltasAcumLocal || { p1: Array(5).fill(null), p2: Array(5).fill(null) })
    setFaltasAcumVis(snap.faltasAcumVis || { p1: Array(5).fill(null), p2: Array(5).fill(null) })
    setFinalistasLocal(snap.finalistasLocal || Array(5).fill('')); setFinalistasVis(snap.finalistasVis || Array(5).fill(''))
    setIngresosLocal(snap.ingresosLocal || Array(7).fill('')); setIngresosVis(snap.ingresosVis || Array(7).fill(''))
    setCuerpoLocal(snap.cuerpoLocal || CUERPO_ROLES.map(r => ({ rol: r, nombre: '', ci: '', firma: null, amarilla: false, azul: false, roja: false })))
    setCuerpoVis(snap.cuerpoVis || CUERPO_ROLES.map(r => ({ rol: r, nombre: '', ci: '', firma: null, amarilla: false, azul: false, roja: false })))
    setArbitro1(snap.arbitro1 || ''); setArbitroInput1(snap.arbitro1 || '')
    setArbitro2(snap.arbitro2 || ''); setArbitroInput2(snap.arbitro2 || '')
    if (snap.arbitro3) setArbitro3(snap.arbitro3)
    // Firmas y capitanes: se restauran para que no se pierdan al reabrir
    if (snap.firmas) setFirmas(prev => ({ ...prev, ...snap.firmas }))
    if (snap.capitanes) setCapitanes(snap.capitanes)
    if (snap.informeTexto) setInformeTexto(snap.informeTexto)
    if (snap.informeTipo) setInformeTipo(snap.informeTipo)
    if (snap.informeGuardado) setInformeGuardado(true)
    if (snap.modoRapido) setModoRapido(true)
    setAnotador(snap.anotador || ''); setCronometroNombre(snap.cronometroNombre || ''); setObservaciones(snap.observaciones || '')
    setHoraInicio1(snap.horaInicio1 || ''); setHoraFin1(snap.horaFin1 || ''); setHoraInicio2(snap.horaInicio2 || ''); setHoraFin2(snap.horaFin2 || '')
    setTiroInicial(snap.tiroInicial || null); setColorLocal(snap.colorLocal || '#1a3a8a'); setColorVisitante(snap.colorVisitante || '#d93025')
    // Compatibilidad con snapshots viejos donde tiempoP1/P2 todavía tenían
    // la forma { equipo, hora } (un solo equipo a la vez) en vez de
    // { local, visitante } (cada equipo por separado).
    const normalizarTiempo = v => !v ? { local: false, visitante: false } : v.equipo ? { local: v.equipo === 'local' ? v.hora : false, visitante: v.equipo === 'visitante' ? v.hora : false } : { local: v.local || false, visitante: v.visitante || false }
    setTiempoP1(normalizarTiempo(snap.tiempoP1)); setTiempoP2(normalizarTiempo(snap.tiempoP2))
    if (snap.mvpId) setMvpId(snap.mvpId)
    // Arqueros ya marcados: se restauran para no volver a pedirlos.
    // (snapshots viejos no traen estos campos — en ese caso no se toca nada)
    if (snap.arqueroLocal) setArqueroLocal(snap.arqueroLocal)
    if (snap.arqueroVis)   setArqueroVis(snap.arqueroVis)
    if (snap.histArquerosLocal?.length) setHistArquerosLocal(snap.histArquerosLocal)
    if (snap.histArquerosVis?.length)   setHistArquerosVis(snap.histArquerosVis)
    if (snap.huboPenales) setHuboPenales(snap.huboPenales); if (snap.penalesGanador) setPenalesGanador(snap.penalesGanador)
    if (snap.penalesLocal) setPenalesLocal(snap.penalesLocal); if (snap.penalesVisitante) setPenalesVisitante(snap.penalesVisitante)
    const dur = snap.duracionMinutos || defaultDur
    setDuracionMinutos(dur); setDuracionInput(String(dur))

    if (snap.periodo) setPeriodo(snap.periodo)
    const extra = typeof snap.tiempoExtra === 'number' ? snap.tiempoExtra : 0
    setTiempoExtra(extra)
    let segs = typeof snap.segundos === 'number' ? snap.segundos : 0
    if (snap.corriendo && snap.savedAt) {
      const transcurrido = Math.floor((Date.now() - new Date(snap.savedAt).getTime()) / 1000)
      if (transcurrido > 0) segs += transcurrido
    }
    // (si el tiempo ya se cumplió y no lo cerraron, sigue corriendo en EXTRA)
    setCorriendo(!!snap.corriendo && !snap.tiempoAgotado); if (snap.tiempoAgotado) setTiempoAgotado(true)
    { const fin = calcularFinTiempoSnap(snap, { limiteSegundos: dur * 60 + extra * 60 }); if (fin) setFinTiempoEn(fin) }
    setSegundos(segs)

    setHayDatosLocales(true)
  }

  useEffect(() => {
    const on = () => setIsOnline(true), off = () => setIsOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  // Marca en localStorage qué partido está abierto, para poder reabrir esta
  // misma planilla automáticamente si el navegador recarga la página o mata
  // la pestaña (ej. al pasar a WhatsApp y volver). Se borra al cerrar normal.
  useEffect(() => {
    try { localStorage.setItem(PLANILLA_ABIERTA_KEY, JSON.stringify({ id: partido.id })) } catch(e) {}
    return () => { try { localStorage.removeItem(PLANILLA_ABIERTA_KEY) } catch(e) {} }
  }, [partido.id])

  // Bloquear el zoom (pinch/gotas de lluvia) mientras la planilla está abierta.
  // Se restaura el viewport original al cerrar para no afectar al resto de la web.
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]')
    const original = meta ? meta.getAttribute('content') : null
    if (meta) meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no')
    return () => { if (meta) meta.setAttribute('content', original || 'width=device-width, initial-scale=1.0') }
  }, [])

  // Pantalla completa real: oculta la barra de direcciones/menú del navegador en
  // celular mientras la planilla está abierta. Si el navegador no lo soporta (ej.
  // iOS Safari) simplemente no pasa nada — el fondo blanco de borde a borde ya
  // tapa el resto de la página igual.
  useEffect(() => {
    try { document.documentElement.requestFullscreen?.().catch(() => {}) } catch (e) {}
    return () => { try { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}) } catch (e) {} }
  }, [])

  // Baja la marca de agua "Creada por GOLMEBOL" al fondo mientras esta
  // planilla está abierta (arriba tapa el header) — ver index.css.
  useEffect(() => {
    document.body.classList.add('gm-planilla-abierta')
    return () => { document.body.classList.remove('gm-planilla-abierta') }
  }, [])

  // Si el cronómetro se pausa por cualquier vía (botón pausa, reset, cambio de
  // periodo, tiempo agotado, etc.) se limpia el ancla de hora real para que al
  // reanudar se recalcule desde el segundo actual, no desde un punto viejo.
  useEffect(() => { if (!corriendo) inicioEpochRef.current = null }, [corriendo])

  // Torneos de "registro simple" (los internacionales): apenas un jugador
  // sin registro queda con nombre + número puestos en la planilla (no hace
  // falta esperar a "guardar" al final del partido), se crea de una en
  // Golmebol y queda inscrito en el equipo/torneo — así ya sale identificado
  // (no como "Jugador #n") en todo lo que se vea EN VIVO mientras se juega.
  // Debounced 1.2s para no disparar un insert por cada tecla mientras el
  // árbitro está escribiendo el nombre.
  useEffect(() => {
    if (!torneo?.registro_simple) return
    const timer = setTimeout(() => {
      const registrarSiFalta = async (jugadores, setJugadores, team_id) => {
        for (const j of jugadores) {
          const nombre = (j.nombre || '').trim()
          const numero = (j.numero ?? '').toString().trim()
          if (j.id || !nombre || !numero) continue
          const key = `${team_id}|${nombre.toLowerCase()}`
          if (registroSimpleEnCursoRef.current.has(key)) continue
          registroSimpleEnCursoRef.current.add(key)
          try {
            const { data: nuevo, error } = await supabase.from('players')
              .insert({ name: nombre, activo_membresia: true, fecha_registro: new Date().toISOString() })
              .select().single()
            if (error || !nuevo) { registroSimpleEnCursoRef.current.delete(key); continue }
            await supabase.from('team_players').insert({ team_id, player_id: nuevo.id, activo: true })
            await supabase.from('tournament_player_registrations').insert({ tournament_id: partido.tournament_id, team_id, player_id: nuevo.id, activo: true })
            setJugadores(prev => prev.map(jj => (!jj.id && (jj.nombre || '').trim().toLowerCase() === nombre.toLowerCase() && (jj.numero ?? '').toString().trim() === numero) ? { ...jj, id: nuevo.id } : jj))
          } catch { registroSimpleEnCursoRef.current.delete(key) /* sigue sin registro, se reintenta en el guardado final */ }
        }
      }
      registrarSiFalta(jugadoresLocal, setJugadoresLocal, partido.home_team_id)
      registrarSiFalta(jugadoresVisitante, setJugadoresVisitante, partido.away_team_id)
    }, 1200)
    return () => clearTimeout(timer)
  }, [jugadoresLocal, jugadoresVisitante, torneo?.registro_simple, partido.home_team_id, partido.away_team_id, partido.tournament_id])

  // El cronómetro se ancla a la hora real (Date.now), no a "ir sumando 1 cada
  // segundo": así, si el celular se bloquea o el árbitro cambia de app y el
  // navegador frena el setInterval, al volver (visibilitychange/focus) se
  // recalcula el tiempo real transcurrido en vez de quedar atrasado o parado.
  useEffect(() => {
    if (!corriendo) return
    if (inicioEpochRef.current == null) inicioEpochRef.current = Date.now() - segundos * 1000
    // si se retoma un tiempo que ya iba en EXTRA, no vuelve a sonar la alarma
    alarmaDisparoRef.current = segundos >= limiteSegundos

    function recalcular() {
      const elapsed = Math.floor((Date.now() - inicioEpochRef.current) / 1000)
      const next = elapsed
      setSegundos(next)
      // Al cumplirse el tiempo el reloj NO se detiene: sigue corriendo en EXTRA y
      // suena la alarma (pita y vibra hasta que la paren). El árbitro cierra el
      // tiempo con el botón grande IR AL DESCANSO / FINALIZAR PARTIDO.
      if (next >= limiteSegundos && !alarmaDisparoRef.current) {
        alarmaDisparoRef.current = true
        iniciarAlarma()
      }
      // Cada ~8s con el reloj corriendo (o al toque si el navegador se saltó
      // algún tick por estar en 2do plano) se guarda también en el servidor,
      // para que si este celular se apaga, otro pueda retomar el cronómetro
      // calculando cuánto tiempo real pasó desde el último guardado.
      // OJO: se le pisa "segundos" con `next` a mano — construirSnap() viene
      // de un closure de este mismo efecto que puede haber quedado con un
      // valor de "segundos" viejo (el de cuando arrancó a correr), así que
      // usarlo tal cual guardaba un tiempo atrasado en el snapshot.
      if (!loading && next - ultimoGuardadoSegRef.current >= 8) {
        ultimoGuardadoSegRef.current = next
        const snap = { ...construirSnapRef.current(), segundos: next }
        try { localStorage.setItem(localKey, JSON.stringify(snap)) } catch(e) {}
        sincronizarRemoto(snap)
      }
      return next
    }

    // Al pasar a 2do plano (por ejemplo al abrir WhatsApp) puede que el
    // navegador mate la pestaña ahí mismo, sin darle tiempo al siguiente tick
    // del intervalo — por eso, justo en ese momento, se fuerza un guardado YA
    // (sin esperar el umbral de 8s) con el tiempo más fresco posible.
    function alCambiarVisibilidad() {
      const next = recalcular()
      if (document.hidden && !loading) {
        ultimoGuardadoSegRef.current = next
        const snap = { ...construirSnapRef.current(), segundos: next }
        try { localStorage.setItem(localKey, JSON.stringify(snap)) } catch(e) {}
        sincronizarRemoto(snap, { inmediato: true })
      }
    }

    timerRef.current = setInterval(recalcular, 1000)
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    window.addEventListener('focus', recalcular)
    window.addEventListener('pageshow', recalcular)
    window.addEventListener('pagehide', alCambiarVisibilidad)
    return () => {
      clearInterval(timerRef.current)
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      window.removeEventListener('focus', recalcular)
      window.removeEventListener('pageshow', recalcular)
      window.removeEventListener('pagehide', alCambiarVisibilidad)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corriendo, limiteSegundos, tiempoAgotado])

  // Al arrancar o pausar el cronómetro, guardar de inmediato (sin esperar el
  // debounce) para que el estado corriendo/pausado quede reflejado ya mismo.
  useEffect(() => {
    if (loading) return
    const snap = construirSnap()
    try { localStorage.setItem(localKey, JSON.stringify(snap)) } catch(e) {}
    sincronizarRemoto(snap, { inmediato: true })
  }, [corriendo])

  useEffect(() => {
    if (loading) return
    setHayCambios(true)
    const snap = construirSnap()
    try { localStorage.setItem(localKey, JSON.stringify(snap)) } catch(e) {}
    sincronizarRemoto(snap)
  }, [jugadoresLocal, jugadoresVisitante, golesLocal, golesVisitante, faltasAcumLocal, faltasAcumVis, finalistasLocal, finalistasVis, ingresosLocal, ingresosVis, cuerpoLocal, cuerpoVis, arbitro1, arbitro2, anotador, cronometroNombre, observaciones, horaInicio1, horaFin1, horaInicio2, horaFin2, tiroInicial, colorLocal, colorVisitante, duracionMinutos, mvpId, hubopenales, penalesGanador, penalesLocal, penalesVisitante, periodo, tiempoExtra, arqueroLocal, arqueroVis, histArquerosLocal, histArquerosVis, firmas, capitanes, informeTexto, informeTipo, informeGuardado, modoRapido, finTiempoEn])

  useEffect(() => { fetchTodo() }, [])

  // Busca el otro partido de la llave (ida ↔ vuelta) — mismo torneo, misma
  // fase (nunca en fase de grupos, ahí cada partido cuenta por separado) y
  // los mismos dos equipos, sin importar el orden local/visitante.
  useEffect(() => {
    if (!partido?.fase || partido.fase === 'grupo' || !partido.home_team_id || !partido.away_team_id) { setPartidoHermano(null); return }
    let cancelado = false
    supabase.from('matches')
      .select('id, home_team_id, away_team_id, home_score, away_score, status')
      .eq('tournament_id', partido.tournament_id)
      .eq('fase', partido.fase)
      .neq('id', partido.id)
      .or(`and(home_team_id.eq.${partido.away_team_id},away_team_id.eq.${partido.home_team_id}),and(home_team_id.eq.${partido.home_team_id},away_team_id.eq.${partido.away_team_id})`)
      .then(({ data }) => { if (!cancelado) setPartidoHermano((data || []).find(m => m.status === 'finished') || null) })
    return () => { cancelado = true }
  }, [partido?.id, partido?.tournament_id, partido?.fase, partido?.home_team_id, partido?.away_team_id])

  // Marcador GLOBAL de la llave (goles propios del partido que se está
  // jugando + los del hermano ya jugado), en términos de local/visitante de
  // ESTE partido — si el hermano tenía los equipos invertidos (lo normal en
  // la vuelta), se invierten sus goles antes de sumarlos.
  const globalLlave = (() => {
    if (!partidoHermano) return null
    const invertido = partidoHermano.home_team_id === partido.away_team_id
    const otroLocal     = invertido ? (partidoHermano.away_score || 0) : (partidoHermano.home_score || 0)
    const otroVisitante = invertido ? (partidoHermano.home_score || 0) : (partidoHermano.away_score || 0)
    return sumarGlobal({ criterio: criterioLlave(partido), propioLocal: golesLocal.filter(Boolean).length, propioVis: golesVisitante.filter(Boolean).length, otroLocal, otroVis: otroVisitante })
  })()

  // Si un admin registra el pago de una tarjeta desde otro lado (o desde otro
  // celular) mientras esta planilla está abierta, hay que "liberar" al
  // jugador acá mismo en vivo — sin refrescar la página completa, para no
  // perder lo que el árbitro ya venía llenando (goles, faltas, otros
  // números de camiseta, etc). Solo se toca debeTarjeta/deudaDetalle.
  const refetchDeudaTarjetas = useCallback(async () => {
    if (!partido?.tournament_id) return
    const fc = torneo?.finanzas_config
    if (!fc) return // torneo aún no cargado (o no cobra tarjetas, no hay nada que refrescar)
    const { data } = await supabase.from('player_match_stats')
      .select('player_id, match_id, yellow_cards, yellow_paid, blue_cards, blue_paid, red_cards, red_paid')
      .eq('tournament_id', partido.tournament_id)
    const matchesInfo = await fetchMatchesInfo((data || []).map(s => s.match_id))
    const { idsDebenTarjeta, detallePorJugador, idsEquipos } = construirDeudaTarjetas(data, fc, matchesInfo)
    setDeudaDetalle(detallePorJugador)
    if (idsEquipos.size > 0) {
      supabase.from('teams').select('id,name').in('id', [...idsEquipos]).then(({ data: eq }) => {
        if (eq) setEquiposNombre(prev => { const m = { ...prev }; eq.forEach(t => { m[t.id] = t.name }); return m })
      })
    }
    setJugadoresLocal(prev => prev.map(j => j.id ? { ...j, debeTarjeta: idsDebenTarjeta.has(j.id) } : j))
    setJugadoresVisitante(prev => prev.map(j => j.id ? { ...j, debeTarjeta: idsDebenTarjeta.has(j.id) } : j))
    // Si el jugador que estaba viendo el modal de deuda ya pagó, cerrarlo solo.
    setModalDeudaJugador(prev => (prev && !idsDebenTarjeta.has(prev.id)) ? null : prev)
  }, [partido?.tournament_id, torneo?.finanzas_config])

  // El árbitro cobró la tarjeta en la cancha: marca las tarjetas como pagadas y anota el pago en Finanzas
  // (función segura en Supabase: migracion_arbitro_desbloquea_tarjetas.sql). Devuelve { ok } o { ok:false, error }.
  async function desbloquearTarjetaJugador(jug) {
    if (!jug?.id || !partido?.id) return { ok: false, error: 'No se pudo identificar al jugador.' }
    const { error } = await supabase.rpc('desbloquear_tarjetas_en_planilla', { p_match_id: partido.id, p_player_id: jug.id })
    if (error) {
      if (/ya no tiene tarjetas pendientes/i.test(error.message || '')) { await refetchDeudaTarjetas(); return { ok: true } }
      return { ok: false, error: errorAmigable(error, 'No se pudo desbloquear al jugador') }
    }
    await refetchDeudaTarjetas()
    return { ok: true }
  }

  useEffect(() => {
    if (!partido?.tournament_id) return
    const channel = supabase
      .channel(`planilla-deuda-tarjetas-${partido.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'player_match_stats', filter: `tournament_id=eq.${partido.tournament_id}` }, () => {
        refetchDeudaTarjetas()
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [partido?.tournament_id, refetchDeudaTarjetas])

  // Si el organizador registra (o inscribe) un jugador nuevo en alguno de
  // los dos equipos MIENTRAS esta planilla ya está abierta, se suma solo a
  // la lista en vivo (ver fusionarNuevosJugadores) — antes esto solo pasaba
  // en Planilla Rápida; acá (la planilla completa que usa el admin o el
  // árbitro cuando hay planillador dedicado) no había nada escuchando estos
  // cambios, así que el jugador recién registrado no aparecía hasta cerrar
  // y volver a abrir la planilla.
  const refetchRosterNuevos = useCallback(async () => {
    if (!partido?.tournament_id || partido.status === 'finished' || yaJugadoRef.current) return
    const [jugsL, jugsV, sancionesDB] = await Promise.all([
      conPlayers(supabase.from('tournament_player_registrations').select('*').eq('tournament_id', partido.tournament_id).eq('team_id', partido.home_team_id).eq('activo', true), 'id,name,numero_cedula,posicion_futbol5,posicion_futbol7,posicion_futbol11,foto_cambiar_tarjeta,foto_cambiar_perfil,foto_cambiar_cedula_frontal,foto_cambiar_cedula_trasera'),
      conPlayers(supabase.from('tournament_player_registrations').select('*').eq('tournament_id', partido.tournament_id).eq('team_id', partido.away_team_id).eq('activo', true), 'id,name,numero_cedula,posicion_futbol5,posicion_futbol7,posicion_futbol11,foto_cambiar_tarjeta,foto_cambiar_perfil,foto_cambiar_cedula_frontal,foto_cambiar_cedula_trasera'),
      supabase.from('sanciones').select('player_id, fecha_fin, partidos_pendientes').eq('activa', true).or(`tournament_id.eq.${partido.tournament_id},tournament_id.is.null`),
    ])
    const hoyIso = new Date().toISOString()
    const idsSancionados = new Set((sancionesDB?.data || [])
      .filter(s => (!s.fecha_fin || s.fecha_fin > hoyIso) && (s.partidos_pendientes === null || s.partidos_pendientes === undefined || s.partidos_pendientes > 0))
      .map(s => s.player_id))
    const tieneFotoPendiente = (p) => !!(p?.foto_cambiar_tarjeta || p?.foto_cambiar_perfil || p?.foto_cambiar_cedula_frontal || p?.foto_cambiar_cedula_trasera)
    const mapJug = (data) => (data || [])
      .filter(r => !idsSancionados.has(r.players?.id))
      .map(r => ({ id: r.players?.id, nombre: r.players?.name || '', cedula: r.players?.numero_cedula || '', numero: '', faltasPeriodo: [], amarilla: false, azul: false, roja: false, posicion_futbol5: r.players?.posicion_futbol5 || '', posicion_futbol7: r.players?.posicion_futbol7 || '', posicion_futbol11: r.players?.posicion_futbol11 || '', debeTarjeta: false, debeFoto: tieneFotoPendiente(r.players), debeInscripcion: torneoFcRef.current ? debeInscripcionReg(r, torneoFcRef.current) : undefined }))
    setJugadoresLocal(prev => fusionarNuevosJugadores(prev, mapJug(jugsL.data)))
    setJugadoresVisitante(prev => fusionarNuevosJugadores(prev, mapJug(jugsV.data)))
  }, [partido?.tournament_id, partido?.home_team_id, partido?.away_team_id, partido?.status])

  useEffect(() => {
    if (!partido?.tournament_id || partido.status === 'finished') return
    const channel = supabase
      .channel(`planilla-completa-roster-${partido.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_player_registrations', filter: `tournament_id=eq.${partido.tournament_id}` }, () => {
        refetchRosterNuevos()
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [partido?.tournament_id, partido?.status, refetchRosterNuevos])

  // Inscripción por JUGADOR: se revisa al abrir y cada 10 s (y al volver a la
  // app) si ya marcaron el pago de alguien en Finanzas — el realtime puede no
  // estar habilitado, y un borrador viejo puede traer el bloqueo desactualizado.
  useEffect(() => { torneoFcRef.current = torneo?.finanzas_config || null }, [torneo])
  const modoInscJugador = torneo?.finanzas_config?.inscripcion_modo === 'jugador'
  useEffect(() => {
    if (!modoInscJugador || !partido?.tournament_id || partido.status === 'finished') return
    refetchRosterNuevos()
    const t = setInterval(refetchRosterNuevos, 10000)
    const alVolver = () => { if (document.visibilityState === 'visible') refetchRosterNuevos() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [modoInscJugador, partido?.tournament_id, partido?.status, refetchRosterNuevos])

  useEffect(() => {
    const close = () => setDropdownOpen(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [])

  useEffect(() => {
    try { const stored = localStorage.getItem(arbitrosKey); if (stored) setArbitrosTorneo(JSON.parse(stored)) } catch(e) {}
    // Cargar árbitros registrados en BD y arqueros
    ;(async () => {
      const { data } = await supabase.from('jugadores_basico').select('id,name,photo_face_url,photo_url').or('rol.eq.arbitro,es_arbitro.eq.true').order('name')
      setArbitrosReg(data || [])
      // Precargar arqueros si ya fueron guardados
      const { data: arqData } = await supabase.from('partido_arqueros').select('*').eq('match_id', partido.id).order('orden')
      if (arqData && arqData.length > 0) {
        const arqLocales = arqData.filter(a => a.team_id === partido.home_team_id)
        const arqVises   = arqData.filter(a => a.team_id === partido.away_team_id)
        // prev || ...: si el snapshot de autoguardado ya restauró un arquero
        // (más reciente), no se pisa con lo que haya guardado en la BD.
        // Los arqueros SIN registro se restauran con su nombre y número.
        const mapArq = a => a.player_id
          ? { id: a.player_id, orden: a.orden }
          : { id: undefined, name: a.player_nombre || '', numero: a.numero || '', orden: a.orden }
        if (arqLocales.length > 0) {
          const ultimo = arqLocales[arqLocales.length-1]
          setArqueroLocal(prev => prev || mapArq(ultimo))
          setHistArquerosLocal(prev => prev.length > 0 ? prev : arqLocales.map(mapArq))
        }
        if (arqVises.length > 0) {
          const ultimo = arqVises[arqVises.length-1]
          setArqueroVis(prev => prev || mapArq(ultimo))
          setHistArquerosVis(prev => prev.length > 0 ? prev : arqVises.map(mapArq))
        }
      }
      // Precargar árbitros asignados al partido SIEMPRE que el campo esté
      // vacío (antes solo se hacía si no había borrador local, y los árbitros
      // asignados por la coordinadora no salían automáticamente). prev || ...:
      // si la planilla ya tiene un nombre puesto, no se pisa.
      if (partido.arbitro1_id) { const a = (data||[]).find(x=>x.id===partido.arbitro1_id); if(a) { setArbitro1(prev => prev || a.name); setArbitroInput1(prev => prev || a.name) } }
      if (partido.arbitro2_id) { const a = (data||[]).find(x=>x.id===partido.arbitro2_id); if(a) { setArbitro2(prev => prev || a.name); setArbitroInput2(prev => prev || a.name) } }
      // El 3er árbitro que asigna la coordinadora (Asistente 2) es, en la
      // práctica, quien anota el partido — pero en la planilla impresa no
      // hay una casilla "Árbitro 3" separada, solo "Anotador". Por eso su
      // nombre se precarga ahí (no solo en el campo arbitro3, que no se
      // muestra en ningún lado): si no, el 3ro asignado nunca aparecía.
      if (partido.arbitro3_id) { const a = (data||[]).find(x=>x.id===partido.arbitro3_id); if(a) { setArbitro3(prev => prev || a.name); setAnotador(prev => prev || a.name) } }
    })()
  }, [])

  // Si el torneo tiene configurada su propia duración de tiempo (campo
  // "Duración de cada tiempo" al crear/editar el torneo), esa manda sobre
  // el valor por defecto de la modalidad — así un Fútbol 7 que el
  // organizador quiera jugar a 20 minutos, por ejemplo, no queda forzado a 25.
  function getDefaultDuracion(torneo) {
    const propia = Number(torneo?.duracion_tiempo_min)
    if (propia > 0) return propia
    const modalidad = torneo?.modalidad
    if (modalidad === 'Fútbol 5') return 20
    if (modalidad === 'Fútbol 7') return 25
    if (modalidad === 'Fútbol 11') return 45
    return 20
  }

  function guardarArbitroLocal(nombre) {
    if (!nombre.trim()) return
    try {
      const stored = localStorage.getItem(arbitrosKey)
      const lista  = stored ? JSON.parse(stored) : []
      if (!lista.includes(nombre.trim())) {
        const nueva = [...lista, nombre.trim()].slice(-20)
        localStorage.setItem(arbitrosKey, JSON.stringify(nueva))
        setArbitrosTorneo(nueva)
      }
    } catch(e) {}
  }

  async function fetchTodo() {
    // Restauro INSTANTÁNEO desde el borrador de este celular, sin esperar la
    // red — para que abrir la planilla sea inmediato (el árbitro solo tiene el
    // celular en la mano unos segundos). El snapshot guardado ya trae todo lo
    // necesario (jugadores, goles, cronómetro, etc.), así que se puede mostrar
    // de una. La sincronización con la base de datos (jugadores nuevos,
    // eventos guardados desde otro celular, etc.) sigue pasando exactamente
    // igual que antes, solo que ahora en 2do plano sin bloquear la pantalla.
    let localSnapInstant = null
    try {
      const local = localStorage.getItem(localKey)
      localSnapInstant = local ? JSON.parse(local) : null
    } catch (e) {}
    if (localSnapInstant && localSnapInstant.pendienteSync) {
      aplicarSnap(localSnapInstant, 20)
      setLoading(false)
    } else {
      setLoading(true)
    }

    if (!navigator.onLine) {
      try {
        const snap = localStorage.getItem(localKey)
        const cache = localStorage.getItem(cacheJugsKey)
        if (snap) {
          aplicarSnap(JSON.parse(snap), 20)
        } else if (cache) {
          const c = JSON.parse(cache)
          setJugadoresLocal(conRellenoA12(c.jugadoresLocal)); setJugadoresVisitante(conRellenoA12(c.jugadoresVisitante))
          setTorneo(c.torneo || null)
          const dur = c.duracion || 20; setDuracionMinutos(dur); setDuracionInput(String(dur))
        }
      } catch(e) {}
      setLoading(false); return
    }

    const [jugsL, jugsV, torn, eventos, statsDB, logrosDB, liveDB, editLogDB, sancionesDB, tarjetasDB] = await Promise.all([
      conPlayers(supabase.from('tournament_player_registrations').select('*').eq('tournament_id', partido.tournament_id).eq('team_id', partido.home_team_id).eq('activo', true), 'id,name,numero_cedula,posicion_futbol5,posicion_futbol7,posicion_futbol11,foto_cambiar_tarjeta,foto_cambiar_perfil,foto_cambiar_cedula_frontal,foto_cambiar_cedula_trasera'),
      conPlayers(supabase.from('tournament_player_registrations').select('*').eq('tournament_id', partido.tournament_id).eq('team_id', partido.away_team_id).eq('activo', true), 'id,name,numero_cedula,posicion_futbol5,posicion_futbol7,posicion_futbol11,foto_cambiar_tarjeta,foto_cambiar_perfil,foto_cambiar_cedula_frontal,foto_cambiar_cedula_trasera'),
      supabase.from('tournaments').select('*').eq('id', partido.tournament_id).single(),
      supabase.from('match_events').select('*').eq('match_id', partido.id).order('created_at', { ascending: true }),
      conPlayers(supabase.from('player_match_stats').select('*').eq('match_id', partido.id), 'id,name,numero_cedula,posicion_futbol5,posicion_futbol7,posicion_futbol11,foto_cambiar_tarjeta,foto_cambiar_perfil,foto_cambiar_cedula_frontal,foto_cambiar_cedula_trasera'),
      supabase.from('tournament_logros').select('*').eq('match_id', partido.id).eq('tipo', 'mvp').maybeSingle(),
      // Snapshot que haya dejado guardado OTRO celular (árbitro/admin) llenando esta misma planilla
      supabase.from('matches').select('live_state, live_state_updated_at, firmas, capitan_local, capitan_visitante').eq('id', partido.id).maybeSingle(),
      // Historial de ediciones hechas DESPUÉS de que la planilla ya estaba cerrada
      supabase.from('match_edit_log').select('*').eq('match_id', partido.id).order('edited_at', { ascending: false }),
      // Jugadores sancionados: no se les deja aparecer en la planilla de este torneo
      supabase.from('sanciones').select('player_id, fecha_fin, partidos_pendientes').eq('activa', true).or(`tournament_id.eq.${partido.tournament_id},tournament_id.is.null`),
      // Tarjetas sin pagar (de este torneo): para avisarle al árbitro en la planilla
      // (con match_id para poder traer aparte los datos del partido y mostrar
      // el detalle: qué tarjeta, de qué partido/rival, y cuánto se debe)
      supabase.from('player_match_stats').select('player_id, match_id, yellow_cards, yellow_paid, blue_cards, blue_paid, red_cards, red_paid').eq('tournament_id', partido.tournament_id),
    ])
    setLogEdicion(editLogDB?.data || [])

    // Filtrar jugadores sancionados (sanción de este torneo, o global) — no
    // pueden salir como opción en la planilla mientras dure la sanción.
    // (Si tiene partidos_pendientes en 0, ya cumplió la sanción automática.)
    const hoyIso = new Date().toISOString()
    const idsSancionados = new Set((sancionesDB?.data || [])
      .filter(s => (!s.fecha_fin || s.fecha_fin > hoyIso) && (s.partidos_pendientes === null || s.partidos_pendientes === undefined || s.partidos_pendientes > 0))
      .map(s => s.player_id))
    if (idsSancionados.size > 0) {
      if (jugsL.data) jugsL.data = jugsL.data.filter(r => !idsSancionados.has(r.players?.id))
      if (jugsV.data) jugsV.data = jugsV.data.filter(r => !idsSancionados.has(r.players?.id))
    }

    // Jugadores que deben alguna tarjeta de este torneo (solo si el torneo
    // cobra por tarjetas) — se les muestra un aviso chiquito en la planilla,
    // y al hacer click ven el detalle (qué tarjeta, de qué partido, cuánto).
    const fcTorneoDeuda = torn.data?.finanzas_config || {}
    const matchesInfoDeuda = await fetchMatchesInfo((tarjetasDB?.data || []).map(s => s.match_id))
    const { idsDebenTarjeta, detallePorJugador, idsEquipos } = construirDeudaTarjetas(tarjetasDB?.data, fcTorneoDeuda, matchesInfoDeuda)
    setDeudaDetalle(detallePorJugador)
    if (idsEquipos.size > 0) {
      supabase.from('teams').select('id,name').in('id', [...idsEquipos]).then(({ data }) => {
        if (data) setEquiposNombre(prev => { const m = { ...prev }; data.forEach(t => { m[t.id] = t.name }); return m })
      })
    }

    // Firmas y capitanes guardados en la BD (de un guardado anterior). Se
    // aplican primero: si el borrador (snapshot) trae unos más recientes,
    // los pisará más abajo al restaurarse.
    if (liveDB?.data?.firmas) setFirmas(prev => ({ ...prev, ...liveDB.data.firmas }))
    if (liveDB?.data?.capitan_local || liveDB?.data?.capitan_visitante) {
      setCapitanes(prev => ({ local: prev.local || liveDB.data.capitan_local || '', visitante: prev.visitante || liveDB.data.capitan_visitante || '' }))
    }

    const evs = eventos.data || [], stats = statsDB.data || [], yaJugado = stats.length > 0, torneoData = torn.data
    yaJugadoRef.current = yaJugado
    if (logrosDB.data?.player_id) setMvpId(logrosDB.data.player_id)

    // Aviso visible para el árbitro si el jugador tiene alguna foto marcada
    // por el admin como "debe cambiarla" (tarjeta, perfil o cédula).
    const tieneFotoPendiente = (p) => !!(p?.foto_cambiar_tarjeta || p?.foto_cambiar_perfil || p?.foto_cambiar_cedula_frontal || p?.foto_cambiar_cedula_trasera)

    const mapJug = (data) => (data || []).map(r => ({ id: r.players?.id, nombre: r.players?.name || '', cedula: r.players?.numero_cedula || '', numero: '', faltasPeriodo: [], amarilla: false, azul: false, roja: false, posicion_futbol5: r.players?.posicion_futbol5 || '', posicion_futbol7: r.players?.posicion_futbol7 || '', posicion_futbol11: r.players?.posicion_futbol11 || '', debeTarjeta: idsDebenTarjeta.has(r.players?.id), debeFoto: tieneFotoPendiente(r.players), debeInscripcion: debeInscripcionReg(r, torneoData?.finanzas_config) }))

    let jugsLocalBase, jugsVisBase
    if (yaJugado) {
      const sL = stats.filter(s => s.team_id === partido.home_team_id)
      const sV = stats.filter(s => s.team_id === partido.away_team_id)
      jugsLocalBase = sL.map(s => ({ id: s.player_id, nombre: s.players?.name || '', cedula: s.players?.numero_cedula || '', numero: s.numero_camiseta || '', faltasPeriodo: [], amarilla: s.yellow_cards > 0, azul: s.blue_cards > 0, roja: s.red_cards > 0, posicion_futbol5: s.players?.posicion_futbol5 || '', posicion_futbol7: s.players?.posicion_futbol7 || '', posicion_futbol11: s.players?.posicion_futbol11 || '', debeTarjeta: idsDebenTarjeta.has(s.player_id), debeFoto: tieneFotoPendiente(s.players) }))
      jugsVisBase   = sV.map(s => ({ id: s.player_id, nombre: s.players?.name || '', cedula: s.players?.numero_cedula || '', numero: s.numero_camiseta || '', faltasPeriodo: [], amarilla: s.yellow_cards > 0, azul: s.blue_cards > 0, roja: s.red_cards > 0, posicion_futbol5: s.players?.posicion_futbol5 || '', posicion_futbol7: s.players?.posicion_futbol7 || '', posicion_futbol11: s.players?.posicion_futbol11 || '', debeTarjeta: idsDebenTarjeta.has(s.player_id), debeFoto: tieneFotoPendiente(s.players) }))
    } else { jugsLocalBase = mapJug(jugsL.data); jugsVisBase = mapJug(jugsV.data) }

    const golesLocRec = Array(24).fill(null), golesVisRec = Array(24).fill(null)
    let slotL = 0, slotV = 0
    evs.filter(e => e.event_type === 'goal').forEach(e => {
      const esLocal = e.team_id === partido.home_team_id
      const jugs = esLocal ? jugsLocalBase : jugsVisBase
      const jugador = jugs.find(j => j.id === e.player_id)
      const gol = { numero: jugador?.numero || 0, minuto: e.minute || '', periodo: e.periodo || 1 }
      if (esLocal && slotL < 24) { golesLocRec[slotL] = gol; slotL++ }
      else if (!esLocal && slotV < 24) { golesVisRec[slotV] = gol; slotV++ }
    })

    // Partido ya cerrado con marcador pero sin goleadores anotados (ej. cargado con la carga rápida en modo
    // "escribir marcador"): se conserva ese marcador en vez de mostrar 0-0 y pisarlo al guardar.
    try {
      const { data: mRow } = await supabase.from('matches').select('home_score, away_score, status').eq('id', partido.id).maybeSingle()
      if (mRow?.status === 'finished') {
        const mL = Number(mRow.home_score) || 0, mV = Number(mRow.away_score) || 0
        if (mL > golesLocRec.filter(Boolean).length || mV > golesVisRec.filter(Boolean).length) setMarcadorCargado({ l: mL, v: mV })
      }
    } catch (e) {}

    const fAL = { p1: Array(5).fill(null), p2: Array(5).fill(null) }
    const fAV = { p1: Array(5).fill(null), p2: Array(5).fill(null) }
    evs.filter(e => e.event_type === 'falta_acum').forEach(e => {
      const esLocal = e.team_id === partido.home_team_id
      const jugs = esLocal ? jugsLocalBase : jugsVisBase
      const jugador = jugs.find(j => j.id === e.player_id)
      if (!jugador) return
      const fa = esLocal ? fAL : fAV, key = `p${e.periodo || 1}`, slot = fa[key].indexOf(null)
      if (slot >= 0) fa[key][slot] = jugador.numero
    })

    if (yaJugado) {
      const applyTarjetas = (jugs, statsArr) => jugs.map(j => { const s = statsArr.find(st => st.player_id === j.id); if (!s) return j; return { ...j, amarilla: s.yellow_cards > 0, azul: s.blue_cards > 0, roja: s.red_cards > 0, faltasPeriodo: Array(s.fouls || 0).fill(1) } })
      jugsLocalBase = applyTarjetas(jugsLocalBase, stats.filter(s => s.team_id === partido.home_team_id))
      jugsVisBase   = applyTarjetas(jugsVisBase,   stats.filter(s => s.team_id === partido.away_team_id))

      // Jugadores SIN registro con tarjetas: reconstruirlos desde los eventos.
      // No tienen fila de estadísticas, así que al reabrir la planilla cerrada
      // desaparecían — y al volver a guardar, sus tarjetas se borraban de la
      // base de datos (el guardado reinserta los eventos desde lo visible).
      evs.filter(e => !e.player_id && e.player_nombre && ['yellow_card', 'blue_card', 'red_card'].includes(e.event_type)).forEach(e => {
        const lista = e.team_id === partido.home_team_id ? jugsLocalBase : e.team_id === partido.away_team_id ? jugsVisBase : null
        if (!lista) return
        let j = lista.find(x => !x.id && (x.nombre || '').trim() === e.player_nombre)
        if (!j) {
          j = { id: undefined, nombre: e.player_nombre, cedula: '', numero: '', faltasPeriodo: [], amarilla: false, azul: false, roja: false }
          lista.push(j)
        }
        if (e.event_type === 'yellow_card') j.amarilla = true
        if (e.event_type === 'blue_card')   j.azul = true
        if (e.event_type === 'red_card')    j.roja = true
      })

      // Restaurar el TIEMPO de cada tarjeta (guardado en el evento): antes al
      // reabrir la planilla solo quedaba un chulo ✓ en vez del minuto.
      const aplicarMinutos = (jugs, team_id) => jugs.map(j => {
        const propios = evs.filter(e => e.team_id === team_id
          && ['yellow_card', 'blue_card', 'red_card'].includes(e.event_type)
          && (j.id ? e.player_id === j.id : (!e.player_id && (e.player_nombre || '') === (j.nombre || '').trim())))
        if (propios.length === 0) return j
        const minuto = t => propios.find(e => e.event_type === t)?.minute
        return { ...j,
          amarilla: j.amarilla ? (minuto('yellow_card') || j.amarilla) : j.amarilla,
          azul:     j.azul     ? (minuto('blue_card')   || j.azul)     : j.azul,
          roja:     j.roja     ? (minuto('red_card')    || j.roja)     : j.roja,
        }
      })
      jugsLocalBase = aplicarMinutos(jugsLocalBase, partido.home_team_id)
      jugsVisBase   = aplicarMinutos(jugsVisBase,   partido.away_team_id)
    }
    jugsLocalBase = conRellenoA12(jugsLocalBase)
    jugsVisBase   = conRellenoA12(jugsVisBase)

    // Elegir el snapshot más reciente entre el de ESTE celular (localStorage)
    // y el que haya dejado guardado OTRO celular en el servidor (matches.live_state).
    // Así, si el celular que llenaba la planilla se dañó, cualquier otro árbitro
    // asignado o el admin puede entrar y sigue exactamente donde iba.
    let restaurado = false
    try {
      const local = localStorage.getItem(localKey)
      let localSnap  = local ? JSON.parse(local) : null
      let remoteSnap = liveDB?.data?.live_state || null
      // Un borrador SIN goles no puede tapar un partido que en la base SÍ tiene goles guardados: ese borrador vacío
      // se creó al abrir la planilla de un partido ya cerrado (se autoguarda al abrirla) y desde entonces la
      // mostraba vacía aunque los datos estuvieran bien. Se descarta y se usan los datos reales.
      if (evs.some(e => e.event_type === 'goal')) {
        const sinGoles = sn => !!sn && !(sn.golesLocal || []).some(Boolean) && !(sn.golesVisitante || []).some(Boolean)
        if (sinGoles(localSnap))  { localSnap = null;  try { localStorage.removeItem(localKey) } catch (e) {} }
        if (sinGoles(remoteSnap)) { remoteSnap = null }
      }
      const localTime  = localSnap?.pendienteSync ? new Date(localSnap.savedAt || 0).getTime() : -1
      const remoteTime = remoteSnap ? new Date(liveDB.data.live_state_updated_at || remoteSnap.savedAt || 0).getTime() : -1
      if (localTime >= 0 || remoteTime >= 0) {
        const ganador = remoteTime > localTime ? remoteSnap : localSnap
        aplicarSnap(ganador, getDefaultDuracion(torneoData))
        // Si el snapshot que ganó vino del servidor, lo guardamos también aquí
        // para que este celular quede sincronizado desde ya.
        if (ganador === remoteSnap) { try { localStorage.setItem(localKey, JSON.stringify(remoteSnap)) } catch(e) {} }
        restaurado = true
      }
    } catch(e) {}

    if (!restaurado) {
      setJugadoresLocal(jugsLocalBase); setJugadoresVisitante(jugsVisBase)
      setGolesLocal(yaJugado ? golesLocRec : Array(24).fill(null))
      setGolesVisitante(yaJugado ? golesVisRec : Array(24).fill(null))
      if (yaJugado) { setFaltasAcumLocal(fAL); setFaltasAcumVis(fAV) }
      const dur = getDefaultDuracion(torneoData); setDuracionMinutos(dur); setDuracionInput(String(dur))
    }

    setTorneo(torneoData)
    try { localStorage.setItem(cacheJugsKey, JSON.stringify({ jugadoresLocal: jugsLocalBase, jugadoresVisitante: jugsVisBase, torneo: torneoData, duracion: getDefaultDuracion(torneoData), savedAt: new Date().toISOString() })) } catch(e) {}
    setLoading(false)
  }

  // ── GUARDAR EN DB ─────────────────────────────────────────────────────────
  // esEspecial: { tipo: 'w'|'desierto', equipoGana: 'local'|'visitante'|null }
  // mvpIdFinal: id del jugador MVP (viene del modal)
  async function guardarEnDB(esEspecial = null, mvpIdFinal = null) {
    // No se guarda con números repetidos en un mismo equipo (W o desierto no anotan jugadores, no aplica).
    if (!esEspecial) {
      const repetidos = [...numerosRepetidos(jugadoresLocal, partido.home?.name), ...numerosRepetidos(jugadoresVisitante, partido.away?.name)]
      if (repetidos.length > 0) {
        alert('⚠️ NO SE GUARDÓ: hay números de camiseta repetidos.\n\n' +
          repetidos.map(r => `• ${r.equipo}: el #${r.numero} lo tienen ${r.nombres.join(' y ')}`).join('\n') +
          '\n\nCada jugador de un equipo debe tener un número distinto. Corrígelo en la columna N° y vuelve a guardar.')
        return
      }
    }
    setGuardandoDB(true)

    // Si el partido YA estaba cerrado (finalizado) antes de este guardado, es una
    // reedición posterior al cierre: queda registrado quién y cuándo la hizo.
    if (partido.status === 'finished') {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        let editorName = user?.email || 'Desconocido'
        if (user?.id) {
          const { data: pRow } = await supabase.from('players').select('name').eq('user_id', user.id).maybeSingle()
          if (pRow?.name) editorName = pRow.name
        }
        await supabase.from('match_edit_log').insert({
          match_id: partido.id, editor_user_id: user?.id || null,
          editor_name: editorName, editor_email: user?.email || null,
        })
      } catch (e) { console.error('No se pudo registrar la edición post-cierre:', e) }
    }

    let golesLocalTotal, golesVisTotal, tipoPartido = null
    let fotoWUrl = null
    if (esEspecial) {
      tipoPartido = esEspecial.tipo
      const golesGanaW = esEspecial.tipo === 'w' ? await cargarGolesW(partido.tournament_id) : 0
      golesLocalTotal = esEspecial.tipo === 'w' && esEspecial.equipoGana === 'local' ? golesGanaW : 0
      golesVisTotal   = esEspecial.tipo === 'w' && esEspecial.equipoGana === 'visitante' ? golesGanaW : 0
      // Foto del equipo que sí se presentó (partido por W) — se sube antes de
      // actualizar el partido para poder guardar la URL de una vez.
      if (esEspecial.foto) {
        try {
          const liviana = await comprimirImagen(esEspecial.foto)
          const path = `partidos_w/${partido.id}_${Date.now()}.jpg`
          const { error: errFoto } = await supabase.storage.from('teams').upload(path, liviana, { upsert: true, contentType: 'image/jpeg' })
          if (!errFoto) {
            const { data: urlData } = supabase.storage.from('teams').getPublicUrl(path)
            fotoWUrl = urlData.publicUrl
          } else {
            console.error('No se pudo subir la foto del equipo (W):', errFoto.message)
          }
        } catch (e) { console.error('No se pudo subir la foto del equipo (W):', e.message) }
      }
    } else {
      golesLocalTotal = Math.max(golesLocal.filter(Boolean).length, marcadorCargado.l)
      golesVisTotal   = Math.max(golesVisitante.filter(Boolean).length, marcadorCargado.v)
    }

    // Torneos de "registro simple" (los internacionales): un jugador SIN
    // registro en la planilla queda creado e inscrito de una en el equipo y
    // el torneo (sin cédula) — así sus goles/tarjetas de este partido sí
    // cuentan en goleadores/récords, no solo en el resultado. Se muta el
    // objeto ya existente en jugadoresLocal/jugadoresVisitante (en vez de
    // reasignar el array) para que todo el resto de guardarEnDB, que lee
    // esos mismos arrays más abajo, vea el id nuevo sin más cambios.
    if (torneo?.registro_simple) {
      const registrarSiFalta = async (jugadores, team_id) => {
        for (const j of jugadores) {
          if (j.id || !(j.nombre || '').trim()) continue
          try {
            const { data: nuevo, error: errNuevo } = await supabase.from('players')
              .insert({ name: j.nombre.trim(), activo_membresia: true, fecha_registro: new Date().toISOString() })
              .select().single()
            if (errNuevo || !nuevo) continue
            await supabase.from('team_players').insert({ team_id, player_id: nuevo.id, activo: true })
            await supabase.from('tournament_player_registrations').insert({ tournament_id: partido.tournament_id, team_id, player_id: nuevo.id, activo: true })
            j.id = nuevo.id
          } catch { /* si falla, el jugador sigue sin registro (como antes) */ }
        }
      }
      await registrarSiFalta(jugadoresLocal, partido.home_team_id)
      await registrarSiFalta(jugadoresVisitante, partido.away_team_id)
    }

    const eventosGolLocal = golesLocal.filter(Boolean).map(g => { const jugador = jugadoresLocal.find(j => String(j.numero) === String(g.numero)); return { match_id: partido.id, tournament_id: partido.tournament_id, team_id: partido.home_team_id, player_id: jugador?.id || null, event_type: 'goal', minute: g.minuto, periodo: g.periodo } })
    const eventosGolVis   = golesVisitante.filter(Boolean).map(g => { const jugador = jugadoresVisitante.find(j => String(j.numero) === String(g.numero)); return { match_id: partido.id, tournament_id: partido.tournament_id, team_id: partido.away_team_id, player_id: jugador?.id || null, event_type: 'goal', minute: g.minuto, periodo: g.periodo } })

    const eventosTarjetas = []
    const procesarTarjetas = (jugadores, team_id) => jugadores.forEach(j => {
      if (!j.amarilla && !j.azul && !j.roja) return
      // Jugadores SIN registro también: la tarjeta queda con player_id nulo y
      // el nombre escrito en la planilla, para que las finanzas la cobren.
      if (!j.id && !(j.nombre || '').trim()) return
      const base = { match_id: partido.id, tournament_id: partido.tournament_id, team_id, player_id: j.id || null, player_nombre: j.id ? null : (j.nombre || '').trim() }
      // El minuto de la tarjeta (tiempo del cronómetro al marcarla) se guarda
      // en el evento para poder mostrarlo siempre al reabrir la planilla
      if (j.amarilla) eventosTarjetas.push({ ...base, event_type: 'yellow_card', periodo, minute: typeof j.amarilla === 'string' ? j.amarilla : null })
      if (j.azul)    eventosTarjetas.push({ ...base, event_type: 'blue_card', periodo, minute: typeof j.azul === 'string' ? j.azul : null })
      if (j.roja)    eventosTarjetas.push({ ...base, event_type: 'red_card', periodo, minute: typeof j.roja === 'string' ? j.roja : null })
    })
    procesarTarjetas(jugadoresLocal, partido.home_team_id)
    procesarTarjetas(jugadoresVisitante, partido.away_team_id)

    const eventosFaltas = []
    ;['p1','p2'].forEach(key => {
      const per = key === 'p1' ? 1 : 2
      faltasAcumLocal[key].filter(Boolean).forEach(numero => { const j = jugadoresLocal.find(jj => String(jj.numero) === String(numero)); if (j?.id) eventosFaltas.push({ match_id: partido.id, tournament_id: partido.tournament_id, team_id: partido.home_team_id, player_id: j.id, event_type: 'falta_acum', periodo: per }) })
      faltasAcumVis[key].filter(Boolean).forEach(numero => { const j = jugadoresVisitante.find(jj => String(jj.numero) === String(numero)); if (j?.id) eventosFaltas.push({ match_id: partido.id, tournament_id: partido.tournament_id, team_id: partido.away_team_id, player_id: j.id, event_type: 'falta_acum', periodo: per }) })
    })

    // Errores de guardado: antes se ignoraban en silencio y el árbitro creía
    // que había guardado cuando en realidad el partido nunca pasó a "jugado".
    const erroresGuardado = []

    await supabase.from('match_events').delete().eq('match_id', partido.id)
    const todosEventos = [...eventosGolLocal, ...eventosGolVis, ...eventosTarjetas, ...eventosFaltas]
    if (todosEventos.length > 0) {
      let { error: errEv } = await supabase.from('match_events').insert(todosEventos)
      if (errEv && (errEv.message || '').includes('player_nombre')) {
        // La BD aún no tiene la columna (falta migración): reintentar sin ella
        ;({ error: errEv } = await supabase.from('match_events').insert(todosEventos.map(({ player_nombre, ...e }) => e)))
      }
      if (errEv) erroresGuardado.push('Eventos: ' + errEv.message)
    }

    const updatePartido = { home_score: golesLocalTotal, away_score: golesVisTotal, status: 'finished', live_state: null, live_state_updated_at: null, firmas, capitan_local: capitanes.local || null, capitan_visitante: capitanes.visitante || null }
    // Actualizar árbitros si se cambiaron en la planilla
    const arb1Obj = arbitrosReg.find(a => a.name === arbitro1)
    const arb2Obj = arbitrosReg.find(a => a.name === arbitro2)
    const arb3Obj = arbitrosReg.find(a => a.name === arbitro3)
    if (arbitro1) { updatePartido.arbitro1 = arbitro1; if(arb1Obj) updatePartido.arbitro1_id = arb1Obj.id }
    if (arbitro2) { updatePartido.arbitro2 = arbitro2; if(arb2Obj) updatePartido.arbitro2_id = arb2Obj.id }
    if (arbitro3) { updatePartido.arbitro3 = arbitro3; if(arb3Obj) updatePartido.arbitro3_id = arb3Obj.id }
    if (tipoPartido) updatePartido.tipo_resultado = tipoPartido
    if (fotoWUrl) updatePartido.foto_w_url = fotoWUrl
    if (hubopenales) { updatePartido.penales_local = parseInt(penalesLocal) || 0; updatePartido.penales_visitante = parseInt(penalesVisitante) || 0; updatePartido.penales_ganador = normalizarGanador(penalesGanador) }
    // El partido se marca como JUGADO al FINAL (ver finalizarPartido() más abajo): primero se guardan eventos,
    // arqueros y estadísticas. Así, si el guardado se corta a la mitad (sin señal, app en segundo plano), el partido
    // NO queda cerrado con las estadísticas vacías: sigue pendiente y se puede volver a guardar.
    const finalizarPartido = async () => {
  let { error: errPartido } = await guardarResultadoPartido(partido.id, updatePartido)
      // Si la BD no tiene alguna columna opcional (falta una migración), se quita
      // esa columna y se reintenta: el RESULTADO nunca se debe quedar sin subir
      // por un dato secundario (nombres de árbitros, firmas, capitanes, foto W...).
      const columnasOpcionales = ['firmas', 'capitan_local', 'capitan_visitante', 'arbitro1', 'arbitro2', 'arbitro3', 'foto_w_url']
      let reintentos = 0
      while (errPartido && reintentos < 3) {
        const msgErr = errPartido.message || ''
        const faltantes = columnasOpcionales.filter(c => msgErr.includes(`'${c}'`))
        if (faltantes.length === 0) break
        faltantes.forEach(c => delete updatePartido[c])
        ;({ error: errPartido } = await guardarResultadoPartido(partido.id, updatePartido))
        reintentos++
      }
      if (errPartido) erroresGuardado.push('Resultado: ' + errPartido.message)
    }

    // Guardar arqueros del partido — TAMBIÉN los sin registro (con su nombre
    // y número escritos), para que al reabrir no vuelva a pedir arquero
    await supabase.from('partido_arqueros').delete().eq('match_id', partido.id)
    const arqRows = []
    const pushArq = (a, team_id) => {
      if (a?.id) arqRows.push({ match_id: partido.id, team_id, player_id: a.id, orden: a.orden || 1 })
      else if ((a?.name || '').trim()) arqRows.push({ match_id: partido.id, team_id, player_id: null, player_nombre: a.name.trim(), numero: a.numero != null ? String(a.numero) : null, orden: a.orden || 1 })
    }
    histArquerosLocal.forEach(a => pushArq(a, partido.home_team_id))
    histArquerosVis.forEach(a =>   pushArq(a, partido.away_team_id))
    const yaEnHist = (hist, a) => hist.some(h => (h.id && h.id === a.id) || (!h.id && !a.id && (h.name || '') === (a.name || '')))
    if (arqueroLocal && !yaEnHist(histArquerosLocal, arqueroLocal)) pushArq({ ...arqueroLocal, orden: 1 }, partido.home_team_id)
    if (arqueroVis   && !yaEnHist(histArquerosVis,   arqueroVis))   pushArq({ ...arqueroVis,   orden: 1 }, partido.away_team_id)
    if (arqRows.length > 0) {
      let { error: errArq } = await supabase.from('partido_arqueros').insert(arqRows)
      if (errArq && ((errArq.message || '').includes('player_nombre') || (errArq.message || '').includes('null value'))) {
        // BD sin migración: guardar al menos los arqueros registrados
        ;({ error: errArq } = await supabase.from('partido_arqueros').insert(arqRows.filter(r => r.player_id).map(({ player_nombre, numero, ...r }) => r)))
      }
    }

    // Marcar si gol fue hecho siendo arquero (marcador_fue_arquero)
    // Arquero local que mete gol → es gol de jugador
    // Jugador de campo que tapó → sus goles recibidos son de arquero
    const todosArquerosLocalIds = new Set([...histArquerosLocal.map(a=>a.id), arqueroLocal?.id].filter(Boolean))
    const todosArquerosVisIds   = new Set([...histArquerosVis.map(a=>a.id),   arqueroVis?.id].filter(Boolean))

    const calcResultado = (gF, gC) => gF > gC ? 'win' : gF === gC ? 'draw' : 'loss'
    const statsRows = []
    // Cuenta como "jugó" cualquier jugador al que se le haya anotado el
    // número de camiseta en la planilla (esté o no marcado explícitamente en
    // iniciales/ingresos) — así como el arquero, o cualquiera con gol,
    // tarjeta o falta registrada.
    const procesarStats = (jugadores, goles, team_id, esLocal, iniciales, ingresos) => {
      const gF = esLocal ? golesLocalTotal : golesVisTotal
      const gC = esLocal ? golesVisTotal   : golesLocalTotal
      const arqueroIds = esLocal ? todosArquerosLocalIds : todosArquerosVisIds
      // El arquero actual (último) recibe todos los GC
      const arqueroActualId = esLocal ? arqueroLocal?.id : arqueroVis?.id
      jugadores.forEach(j => {
        if (!j.id || !j.numero) return
        const esArqueroEnEstePartido = arqueroIds.has(j.id)
        const esArqueroActual        = j.id === arqueroActualId
        const golesAnotados          = goles.filter(g => g && String(g.numero) === String(j.numero)).length
        // GC solo al arquero actual (o último que tapó)
        const golesRecibidos         = esArqueroActual ? gC : 0
        statsRows.push({
          match_id: partido.id, tournament_id: partido.tournament_id,
          player_id: j.id, team_id, numero_camiseta: j.numero,
          goals_scored: golesAnotados,
          goals_conceded: golesRecibidos,
          fue_arquero: esArqueroEnEstePartido,
          own_goals: 0, yellow_cards: j.amarilla ? 1 : 0, blue_cards: j.azul ? 1 : 0,
          red_cards: j.roja ? 1 : 0, fouls: (j.faltasPeriodo || []).length,
          team_result: tipoPartido === 'desierto' ? 'draw' : calcResultado(gF, gC)
        })
      })
    }
    procesarStats(jugadoresLocal, golesLocal, partido.home_team_id, true, finalistasLocal, ingresosLocal)
    procesarStats(jugadoresVisitante, golesVisitante, partido.away_team_id, false, finalistasVis, ingresosVis)
    if (statsRows.length > 0) {
      const { error: errStats } = await supabase.from('player_match_stats').upsert(statsRows, { onConflict: 'match_id,player_id' })
      if (errStats) erroresGuardado.push('Estadísticas: ' + errStats.message)
      else await limpiarStatsObsoletas(partido.id, statsRows.map(r => r.player_id))
    } else if (tipoPartido) {
      // W o desierto sin nadie anotado: nadie jugó, se limpian estadísticas de un guardado previo.
      await borrarStatsDePartido(partido.id)
    }

    // Recién ahora (eventos, arqueros y estadísticas ya guardados) se marca el partido como jugado.
    // Si algo anterior falló, el partido NO se cierra y la planilla queda como borrador para reintentar.
    if (erroresGuardado.length === 0) await finalizarPartido()
    if (erroresGuardado.length > 0) {
      setGuardandoDB(false)
      alert('⚠️ NO SE PUDO GUARDAR EL RESULTADO:\n\n' + erroresGuardado.join('\n') + '\n\nEl partido NO se cerró y tus datos siguen guardados como borrador. Intenta de nuevo con buena señal, o avisa al administrador con este mensaje.')
      return
    }

    // Sanción automática por tarjeta roja: mínimo 1 fecha de suspensión, sin
    // que el organizador tenga que hacer nada. Si quiere suspenderlo más
    // tiempo, eso sí lo hace él a mano (como ya funcionaba).
    try {
      const equiposPartido = [partido.home_team_id, partido.away_team_id].filter(Boolean)
      // Solo la primera vez que se guarda este partido como jugado se
      // descuenta 1 fecha a las sanciones automáticas pendientes de estos
      // equipos (evita descontar de más si se edita el partido después).
      if (!yaJugadoRef.current && equiposPartido.length > 0) {
        const { data: pendientes } = await supabase.from('sanciones').select('id, partidos_pendientes')
          .eq('activa', true).not('partidos_pendientes', 'is', null).gt('partidos_pendientes', 0).in('team_id', equiposPartido)
        for (const s of (pendientes || [])) {
          const restante = (s.partidos_pendientes || 1) - 1
          await supabase.from('sanciones').update({ partidos_pendientes: restante, activa: restante > 0 }).eq('id', s.id)
        }
      }
      const conRoja = statsRows.filter(r => r.red_cards > 0)
      if (conRoja.length > 0) {
        const { data: yaExisten } = await supabase.from('sanciones').select('player_id').eq('match_id', partido.id).in('player_id', conRoja.map(r => r.player_id))
        const idsConSancion = new Set((yaExisten || []).map(s => s.player_id))
        const nuevasSanciones = conRoja.filter(r => !idsConSancion.has(r.player_id)).map(r => ({
          player_id: r.player_id, team_id: r.team_id, tournament_id: partido.tournament_id, match_id: partido.id,
          motivo: 'Tarjeta roja automática (mínimo 1 fecha) — el organizador puede extenderla desde el torneo',
          activa: true, partidos_pendientes: 1, fecha_fin: null,
        }))
        if (nuevasSanciones.length > 0) await supabase.from('sanciones').insert(nuevasSanciones)
      }
    } catch (e) { console.error('sanción automática roja:', e) }

    // MVP
    const mvpFinal = mvpIdFinal || mvpId
    if (mvpFinal) {
      // Borrar MVP anterior del partido si existe
      await supabase.from('tournament_logros').delete()
        .eq('match_id', partido.id).eq('tipo', 'mvp')
      // Insertar nuevo MVP
      await supabase.from('tournament_logros').insert({
        player_id:     mvpFinal,
        tournament_id: partido.tournament_id,
        match_id:      partido.id,
        tipo:          'mvp',
      })
    }

    // Predicciones — puntos por resultado, marcador exacto y goleador del
    // partido (lógica compartida en src/lib/predix.js)
    if (!tipoPartido) {
      await resolverPrediccionesPartido(partido.id, golesLocalTotal, golesVisTotal)
    } else {
      await anularPrediccionesPartido(partido.id)
    }

    // Si algo crítico falló, NO se cierra la planilla ni se borra el borrador:
    // se muestra el error para reintentar (o avisar al administrador).
    if (erroresGuardado.length > 0) {
      setGuardandoDB(false)
      alert('⚠️ NO SE PUDO GUARDAR EL RESULTADO:\n\n' + erroresGuardado.join('\n') + '\n\nLa planilla NO se cerró y tus datos siguen guardados como borrador. Intenta de nuevo con buena señal, o avisa al administrador con este mensaje.')
      return
    }

    // Detalle de cada cobro de la tanda (de aquí salen los penales atajados del
    // arquero). Si falta la migración, el partido igual queda guardado y se avisa.
    let avisoPenales = ''
    if (tandaPenales?.kicks?.length && !tipoPartido) {
      await supabase.from('partido_penales').delete().eq('match_id', partido.id)
      const { error: errPen } = await supabase.from('partido_penales').insert(
        filasParaGuardar(partido.id, partido.tournament_id, tandaPenales.kicks, { local: partido.home_team_id, visitante: partido.away_team_id }))
      if (errPen) avisoPenales = '⚠️ El resultado y el marcador de penales SÍ se guardaron, pero el detalle de cada cobro NO (' + errPen.message + '). Avisa al organizador: falta ejecutar la migración de penales en Supabase.'
    }

    try { localStorage.removeItem(localKey) } catch(e) {}
    setHayDatosLocales(false)
    setGuardandoDB(false)
    if (avisoPenales) alert(avisoPenales)
    onGuardarResultado(golesLocalTotal, golesVisTotal)
    onClose()
  }

  // Árbitros del partido que aún no han firmado la planilla.
  // La firma del árbitro PRINCIPAL es SIEMPRE obligatoria (aunque el nombre
  // esté vacío); la del árbitro 2 lo es apenas tenga nombre asignado.
  function firmasFaltantes() {
    const faltan = []
    if (!firmas.arbitro1) faltan.push(arbitro1 || 'Árbitro principal')
    if (arbitro2 && !firmas.arbitro2) faltan.push(arbitro2)
    return faltan
  }

  function handleCerrar() {
    // El botón "⏸ Suspender" SOLO guarda lo llenado hasta ahora como borrador
    // (localStorage + snapshot remoto en vivo), para que al volver a entrar
    // aparezca tal cual quedó (números, goles, etc.). No exige firma ni MVP,
    // y NO sube resultado ni marca el partido como jugado — eso solo pasa al
    // tocar "💾 Guardar resultado". Si el cronómetro seguía corriendo se
    // pausa antes de guardar, para que el tiempo restante quede correcto al
    // retomar el partido (si no, al reabrirlo se extrapolaría como si
    // hubiera seguido corriendo todo el tiempo que estuvo cerrada la app).
    // Partido ya jugado que se está revisando/editando: solo se sale (no se
    // guarda borrador ni se toca el resultado que ya estaba guardado).
    if (partido.status === 'finished') {
      if (!window.confirm('Vas a salir de la planilla.\n\nEl resultado que ya estaba guardado no se cambia (los cambios que no hayas guardado se pierden).\n\n¿Salir?')) return
      onClose()
      return
    }
    if (corriendo) setCorriendo(false)
    // pausado:true → para que este partido deje de salir en "en vivo" en la
    // pantalla de inicio hasta que el árbitro vuelva a entrar y siga jugando
    // (al reabrir la planilla, el próximo guardado automático ya no manda
    // este campo, así que vuelve a aparecer en vivo solo).
    const snap = { ...construirSnap(), corriendo: false, pausado: true }
    try { localStorage.setItem(localKey, JSON.stringify(snap)) } catch (e) {}
    sincronizarRemoto(snap, { inmediato: true })
    onClose()
  }

  // Flujo: botón guardar → modal MVP → guardar todo
  async function handleClickGuardar() {
    // Planilla YA cerrada que se está reeditando: antes este botón solo
    // cerraba sin guardar NADA — los cambios del coordinador (tarjetas
    // agregadas, correcciones) se perdían en silencio. Ahora pregunta y
    // vuelve a guardar todo (queda registrado quién editó y cuándo).
    if (partido.status === 'finished' && mvpId) {
      const ok = window.confirm('Esta planilla ya estaba cerrada.\n\n¿Guardar los cambios que hiciste? Quedará registrado quién la editó.')
      if (!ok) return
      await guardarEnDB(null, mvpId)
      return
    }
    // Arquero obligatorio de ambos equipos antes de guardar
    if (!arqueroLocal) { setAvisoArqueroFaltante(partido.home?.name); return }
    if (!arqueroVis)   { setAvisoArqueroFaltante(partido.away?.name); return }
    // La firma de los árbitros que pitaron es obligatoria antes de guardar
    const faltan = firmasFaltantes()
    if (faltan.length > 0) { setAvisoFirmas(faltan); return }
    // Con tarjeta roja el informe del partido es OBLIGATORIO antes de guardar
    const hayRoja = [...jugadoresLocal, ...jugadoresVisitante].some(j => j.roja)
    if (hayRoja && !informeGuardado) {
      if (!informeTipo) setInformeTipo('roja')
      setAvisoRojaInforme(true)      // primero el aviso GRANDE; su botón abre el informe
      return
    }
    abrirMVP()
  }

  // Último paso antes del MVP: si es una eliminatoria que quedó empatada (global,
  // si es la vuelta de una llave) y todavía no se anotaron penales, se pregunta.
  function abrirMVP() {
    const empate = necesitaPreguntarPenales({
      fase: partido.fase,
      golesLocal: golesLocal.filter(Boolean).length,
      golesVis: golesVisitante.filter(Boolean).length,
      globalLlave,
      eliminacion: eliminacionDirecta(partido),
    })
    if (empate && !tandaPenales && !hubopenales && !penalesDeclinado) { setPreguntaPenales(true); return }
    setShowMVP(true)
  }

  // ── Cierre automático: 5 min después de terminar el partido sin que nadie cierre la planilla ──
  // Se guarda todo como está, SIN MVP (y sin exigir firmas ni arquero) y queda un informe que lo explica.
  // Si es una eliminatoria empatada que necesita la tanda de penales, no se cierra sola.
  const guardandoAutoRef = useRef(false)
  async function cierreAutomatico() {
    if (guardandoAutoRef.current || guardandoDB || partido.status === 'finished') return
    try {
      const { data: m } = await supabase.from('matches').select('status').eq('id', partido.id).maybeSingle()
      if (m?.status === 'finished') { onClose(); return } // otro celular ya la cerró
    } catch { /* sin señal: se intenta igual */ }
    const empate = necesitaPreguntarPenales({
      fase: partido.fase,
      golesLocal: golesLocal.filter(Boolean).length,
      golesVis: golesVisitante.filter(Boolean).length,
      globalLlave,
      eliminacion: eliminacionDirecta(partido),
    })
    if (empate && !tandaPenales && !hubopenales && !penalesDeclinado) return
    guardandoAutoRef.current = true
    const hayRoja = [...jugadoresLocal, ...jugadoresVisitante].some(j => j.roja)
    await guardarInformeCierreAuto({ partidoId: partido.id, tournamentId: partido.tournament_id, hayRoja: hayRoja && !informeGuardado })
    setShowMVP(false)
    await guardarEnDB(null, null)
    guardandoAutoRef.current = false
  }
  useEffect(() => registrarPlanillaAbierta(partido?.id), [partido?.id])
  useCierreAutomatico({ activo: !loading && partido.status !== 'finished' && periodo === 2 && !!finTiempoEn, finTiempoEn, onVencido: cierreAutomatico })
  // El plazo corre desde que se cumple el tiempo del 2.º tiempo (o desde que el árbitro lo da por terminado)
  const pasoElLimite = periodo === 2 && (tiempoAgotado || segundos >= limiteSegundos)
  useEffect(() => {
    if (!pasoElLimite) { if (finTiempoEn != null) setFinTiempoEn(null); return }
    if (finTiempoEn == null && partido.status !== 'finished') setFinTiempoEn(Date.now() - Math.max(0, segundos - limiteSegundos) * 1000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pasoElLimite])

  async function handleGuardarMVP(playerId) {
    setShowMVP(false)
    setMvpId(playerId)
    await guardarEnDB(null, playerId)
  }

  async function handleConfirmarEspecial(info) {
    setShowEspecial(null)
    // También aquí la firma de los árbitros es OBLIGATORIA (antes el guardado
    // por W/Desierto se saltaba este control)
    const faltanFirmas = firmasFaltantes()
    if (faltanFirmas.length > 0) { setAvisoFirmas(faltanFirmas); return }
    // Partido terminado antes de tiempo / no jugado (W o desierto):
    // el informe de lo que pasó es OBLIGATORIO antes de guardar
    if (!informeGuardado) {
      if (!informeTipo) setInformeTipo('terminado_antes')
      setShowInforme({ motivo: 'especial', continuarEspecial: info })
      return
    }
    await guardarEnDB(info, null)
  }

  // ── INFORME DEL PARTIDO (dictado por voz o escrito) ──────────────────────
  function toggleDictado() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) { alert('Este navegador no soporta dictado por voz — escribe el informe con el teclado.'); return }
    if (dictando) { try { recVozRef.current?.stop() } catch(e) {}; setDictando(false); return }
    const rec = new SR()
    rec.lang = 'es-CO'; rec.continuous = true; rec.interimResults = false
    rec.onresult = e => {
      let t = ''
      for (let i = e.resultIndex; i < e.results.length; i++) t += e.results[i][0].transcript
      if (t.trim()) setInformeTexto(prev => (prev ? prev.trim() + ' ' : '') + t.trim())
    }
    rec.onend   = () => setDictando(false)
    rec.onerror = () => setDictando(false)
    recVozRef.current = rec
    try { rec.start(); setDictando(true) } catch(e) { setDictando(false) }
  }

  async function guardarInforme() {
    if (!informeTipo) { alert('Selecciona el motivo del informe'); return }
    if ((informeTexto || '').trim().length < 10) { alert('Escribe o dicta el informe (mínimo unas palabras) — es obligatorio.'); return }
    setGuardandoInforme(true)
    try { recVozRef.current?.stop() } catch(e) {}
    setDictando(false)
    let creadoPor = null
    try {
      const { data: { user } } = await supabase.auth.getUser()
      creadoPor = user?.email || null
      if (user?.id) {
        const { data: pRow } = await supabase.from('players').select('name').eq('user_id', user.id).maybeSingle()
        if (pRow?.name) creadoPor = pRow.name
      }
    } catch(e) {}
    const { error } = await supabase.from('match_informes').insert({
      match_id: partido.id, tournament_id: partido.tournament_id,
      tipo: informeTipo, descripcion: informeTexto.trim(), creado_por: creadoPor,
    })
    setGuardandoInforme(false)
    if (error) { console.error('[Golmebol] guardar informe', error); alert('No se pudo guardar el informe. Revisa la señal e intenta de nuevo.'); return }
    setInformeGuardado(true)
    const pendiente = showInforme
    setShowInforme(null)
    if (pendiente?.continuarEspecial) await guardarEnDB(pendiente.continuarEspecial, null)
    else if (pendiente?.continuar === 'mvp') abrirMVP()
  }

  function formatTiempo(s) { return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}` }

  // ── ARQUERO OBLIGATORIO ──────────────────────────────────────────────────
  function seleccionarArquero(equipo, jugador) {
    const saliente = arqueroSalienteRef.current[equipo]
    const nuevoArq = { id: jugador.id, numero: jugador.numero, name: jugador.nombre || jugador.name }
    const setArq  = equipo === 'local' ? setArqueroLocal : setArqueroVis
    const setHist = equipo === 'local' ? setHistArquerosLocal : setHistArquerosVis
    setArq(nuevoArq)
    setHist(prev => {
      if (saliente && saliente.id !== jugador.id) {
        const base = prev.length > 0 ? prev : [{ ...saliente, orden: 1 }]
        if (base.some(a => a.id === jugador.id)) return base
        return [...base, { ...nuevoArq, orden: base.length + 1 }]
      }
      if (prev.length === 0) return [{ ...nuevoArq, orden: 1 }]
      return prev
    })
    arqueroSalienteRef.current[equipo] = null
  }
  // Doble click al arquero ya marcado: lo borra y obliga a elegir uno nuevo (popup)
  function liberarArquero(equipo) {
    const actual = equipo === 'local' ? arqueroLocal : arqueroVis
    arqueroSalienteRef.current[equipo] = actual
    if (equipo === 'local') setArqueroLocal(null); else setArqueroVis(null)
  }
  function equipoTieneArquero(equipo) { return equipo === 'local' ? !!arqueroLocal : !!arqueroVis }
  function intentarAccionConArquero(equipo, accion) {
    if (!equipoTieneArquero(equipo)) { setAvisoArqueroFaltante(equipo === 'local' ? partido.home?.name : partido.away?.name); return }
    accion()
  }

  const [avisoNumero, setAvisoNumero] = useState(null)
  const updateJugador = useCallback((equipo, idx, campo, valor) => {
    const s = equipo === 'local' ? setJugadoresLocal : setJugadoresVisitante
    s(prev => {
      // Segunda barrera: jamás guardar un número que otro del mismo equipo ya tiene.
      if (campo === 'numero' && valor !== '' && valor != null &&
          prev.some((j, i) => i !== idx && j.numero !== '' && j.numero != null && Number(j.numero) === Number(valor))) return prev
      return prev.map((j, i) => i === idx ? { ...j, [campo]: valor } : j)
    })
  }, [])

  // Nombre del jugador del mismo equipo que ya tiene ese número (o null si está libre)
  function numeroOcupadoPor(equipo, numero, idxActual) {
    if (numero === '' || numero == null) return null
    const jugs = equipo === 'local' ? jugadoresLocal : jugadoresVisitante
    const otro = jugs.find((j, i) => i !== idxActual && j.numero !== '' && j.numero != null && Number(j.numero) === Number(numero))
    return otro ? (otro.nombre || otro.name || 'otro jugador') : null
  }
  function rechazarNumero(equipo, numero, quien) {
    setAvisoNumero({ numero, quien, equipo: equipo === 'local' ? partido.home?.name : partido.away?.name })
  }
  useEffect(() => {
    if (!avisoNumero) return
    const t = setTimeout(() => setAvisoNumero(null), 4500)
    return () => clearTimeout(t)
  }, [avisoNumero])

  function numeroRepetido(equipo, numero, idxActual) {
    if (numero === '' || numero === null || numero === undefined) return false
    const jugs = equipo === 'local' ? jugadoresLocal : jugadoresVisitante
    return jugs.some((j, i) => i !== idxActual && String(j.numero) === String(numero) && String(numero) !== '')
  }

  function addFaltaAJugador(equipo, numero) {
    const s = equipo === 'local' ? setJugadoresLocal : setJugadoresVisitante
    s(prev => prev.map(j => {
      if (String(j.numero) !== String(numero)) return j
      const fp = [...(j.faltasPeriodo || []), periodo]
      // Al completar 5 faltas personales: aviso emergente + vibración
      if (fp.length === 5) {
        setAvisoAcumulado({ nombre: j.nombre || `Jugador #${numero}`, numero })
        try { if (navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]) } catch(e) {}
      }
      return { ...j, faltasPeriodo: fp }
    }))
  }
  function quitarFaltaDeJugador(equipo, numero, per) {
    const s = equipo === 'local' ? setJugadoresLocal : setJugadoresVisitante
    s(prev => prev.map(j => { if (String(j.numero) !== String(numero)) return j; const fp = [...(j.faltasPeriodo || [])]; const idx = fp.indexOf(per); if (idx >= 0) fp.splice(idx, 1); return { ...j, faltasPeriodo: fp } }))
  }
  function registrarGol(equipo, slotIdx, numero) {
    const goles = equipo === 'local' ? golesLocal : golesVisitante
    if (slotIdx > 0 && goles[slotIdx - 1] === null) return
    const gol = { numero, minuto: formatTiempo(segundos), periodo }
    if (equipo === 'local') setGolesLocal(prev => { const n = [...prev]; n[slotIdx] = gol; return n })
    else setGolesVisitante(prev => { const n = [...prev]; n[slotIdx] = gol; return n })
    setDropdownOpen(null)
  }
  function eliminarGol(equipo, slotIdx) {
    const ul = (equipo === 'local' ? golesLocal : golesVisitante).reduce((l, g, i) => g !== null ? i : l, -1)
    if (slotIdx !== ul) return
    if (equipo === 'local') setGolesLocal(prev => { const n = [...prev]; n[slotIdx] = null; return n })
    else setGolesVisitante(prev => { const n = [...prev]; n[slotIdx] = null; return n })
  }
  function registrarFaltaAcum(equipo, per, slotIdx, numero) {
    const key = `p${per}`, fa = equipo === 'local' ? faltasAcumLocal : faltasAcumVis
    if (slotIdx > 0 && fa[key][slotIdx - 1] === null) return
    if (equipo === 'local') setFaltasAcumLocal(prev => { const arr = [...prev[key]]; arr[slotIdx] = numero; return { ...prev, [key]: arr } })
    else setFaltasAcumVis(prev => { const arr = [...prev[key]]; arr[slotIdx] = numero; return { ...prev, [key]: arr } })
    addFaltaAJugador(equipo, numero); setDropdownOpen(null)
  }
  function eliminarFaltaAcum(equipo, per, slotIdx) {
    const key = `p${per}`, fa = equipo === 'local' ? faltasAcumLocal : faltasAcumVis
    const numero = fa[key][slotIdx]; if (numero === null) return
    quitarFaltaDeJugador(equipo, numero, per)
    if (equipo === 'local') setFaltasAcumLocal(prev => { const arr = [...prev[key]]; arr[slotIdx] = null; return { ...prev, [key]: arr } })
    else setFaltasAcumVis(prev => { const arr = [...prev[key]]; arr[slotIdx] = null; return { ...prev, [key]: arr } })
  }
  // Arrastre del cronómetro: funciona tocando/clickeando en CUALQUIER parte del
  // widget (no solo en una barrita específica). Se distingue de un tap/click sobre
  // un botón interno (Play, Minimizar, etc.) con un umbral de movimiento: si el dedo
  // no se mueve más de unos px, se deja pasar el click normal; si se mueve, se
  // considera arrastre y se mueve el cronómetro, bloqueando el click para que no
  // se dispare por error el botón que quedó debajo del dedo.
  function onDragStart(e) {
    const t = e.touches ? e.touches[0] : e
    dragStart.current = { mx: t.clientX, my: t.clientY, ox: cronoPos.x, oy: cronoPos.y, moved: false }
    if (e.touches) {
      window.addEventListener('touchmove', onDrag, { passive: false })
      window.addEventListener('touchend', onDragEnd)
      window.addEventListener('touchcancel', onDragEnd)
    } else {
      window.addEventListener('mousemove', onDrag)
      window.addEventListener('mouseup', onDragEnd)
    }
  }
  function onDrag(e) {
    if (!dragStart.current) return
    const t = e.touches ? e.touches[0] : e
    const dx = t.clientX - dragStart.current.mx, dy = t.clientY - dragStart.current.my
    if (!dragStart.current.moved && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) dragStart.current.moved = true
    if (dragStart.current.moved) {
      if (e.touches) e.preventDefault()
      setCronoPos({ x: dragStart.current.ox + dx, y: dragStart.current.oy + dy })
    }
  }
  function onDragEnd() {
    if (dragStart.current?.moved) {
      // Hubo arrastre real: se traga el próximo click (o el actual, si ya se
      // disparó) para que no le pegue por accidente al botón que quedó debajo.
      const bloquear = ev => { ev.stopPropagation(); ev.preventDefault() }
      window.addEventListener('click', bloquear, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', bloquear, { capture: true }), 400)
    }
    dragStart.current = null
    window.removeEventListener('mousemove', onDrag); window.removeEventListener('mouseup', onDragEnd)
    window.removeEventListener('touchmove', onDrag); window.removeEventListener('touchend', onDragEnd); window.removeEventListener('touchcancel', onDragEnd)
  }
  // ── ALARMA DE FIN DE TIEMPO (no para hasta que la paren) ────────────────
  function iniciarAlarma() {
    if (oculta || alarmaRef.current) return // oculta = la abrió el vigilante del cierre automático: sin sonido
    sonarAlarmaUnaVez()
    alarmaRef.current = setInterval(sonarAlarmaUnaVez, 2200)
    setAlarmaActiva(true)
  }
  function pararAlarma() {
    clearInterval(alarmaRef.current); alarmaRef.current = null
    setAlarmaActiva(false)
    detenerVibracion()
  }
  useEffect(() => () => { clearInterval(alarmaRef.current); detenerVibracion() }, [])

  function iniciarPeriodo2() { pararAlarma(); setCorriendo(false); setSegundos(0); setTiempoAgotado(false); setTiempoExtra(0); setPeriodo(2) }
  // Botón grande: se da por terminado el tiempo (con su EXTRA) → descanso (1er
  // periodo) o fin del partido (2do). El reloj se detiene en el segundo exacto.
  function terminarTiempo() {
    const exacto = (corriendo && inicioEpochRef.current != null) ? Math.floor((Date.now() - inicioEpochRef.current) / 1000) : segundos
    pararAlarma()
    setSegundos(exacto)
    setCorriendo(false)
    setTiempoAgotado(true)
  }
  // Se tocó el botón por error: el reloj sigue corriendo en EXTRA desde donde iba.
  function seguirJugando() { pararAlarma(); setTiempoAgotado(false); setCorriendo(true) }
  function confirmarDuracion() {
    const val = parseInt(duracionInput)
    if (!isNaN(val) && val > 0 && val <= 90) { setDuracionMinutos(val); setSegundos(0); setTiempoAgotado(false); setTiempoExtra(0); setCorriendo(false) }
    setEditandoDuracion(false)
  }

  const golesLocalTotal = Math.max(golesLocal.filter(Boolean).length, marcadorCargado.l)
  const golesVisTotal   = Math.max(golesVisitante.filter(Boolean).length, marcadorCargado.v)
  const numRepetidos = [...numerosRepetidos(jugadoresLocal, partido.home?.name), ...numerosRepetidos(jugadoresVisitante, partido.away?.name)]
  const hayGolesSinAutor = golesLocalTotal > golesLocal.filter(Boolean).length || golesVisTotal > golesVisitante.filter(Boolean).length
  const fecha    = partido.played_at ? new Date(partido.played_at).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
  const hora     = partido.played_at ? fmtHoraDate(partido.played_at) : ''
  const etapaNombre = partido.matchday ? `Jornada ${partido.matchday}` : ''
  const progreso = Math.min(segundos / limiteSegundos, 1)
  const enExtra  = !tiempoAgotado && segundos >= limiteSegundos
  const cronoBg  = tiempoAgotado ? '#b71c1c' : enExtra ? '#b45309' : periodo === 1 ? AZUL : ROJO
  // BOTÓN DE CIERRE DE TIEMPO — vive DENTRO del cronómetro (antes era un botón flotante aparte
  // que el árbitro no encontraba). Según el momento dice:
  //   · tiempo cumplido (reloj en EXTRA): IR AL DESCANSO (1er periodo) / FINALIZAR PARTIDO (2do)
  //   · ya en descanso:                   INICIAR 2DO PERIODO
  //   · partido terminado:                GUARDAR RESULTADO
  const accionCierre = enExtra
    ? { txt: periodo === 1 ? '⏸ IR AL DESCANSO' : '🏁 FINALIZAR PARTIDO', bg: periodo === 1 ? '#e8710a' : '#1a73e8', fn: terminarTiempo, off: false }
    : tiempoAgotado
      ? { txt: periodo === 1 ? '▶ INICIAR 2DO PERIODO' : '💾 GUARDAR RESULTADO', bg: '#1e8e3e', fn: periodo === 1 ? iniciarPeriodo2 : handleClickGuardar, off: periodo === 2 && (guardandoDB || !isOnline) }
      : null
  const textoReloj = enExtra
    ? <><span style={{ fontSize: '.45em', letterSpacing: '.14em', color: '#ffe066', marginRight: '.3em', fontFamily: 'system-ui,sans-serif', verticalAlign: 'middle' }}>EXTRA</span>+{formatTiempo(segundos - limiteSegundos)}</>
    : formatTiempo(segundos)

  // Casillas INICIALES e INGRESOS: mismo comportamiento que Faltas Acumulativas
  // (se hunden en orden y al click aparece la lista de jugadores del equipo).
  function registrarSeleccion(setArr, valores, i, numero) {
    if (i > 0 && valores[i - 1] === '') return
    setArr(prev => { const n = [...prev]; n[i] = numero; return n })
    setDropdownOpen(null)
  }
  function eliminarSeleccion(setArr, i) {
    setArr(prev => { const n = [...prev]; n[i] = ''; return n })
  }

  // SlotGol/SlotFalta/SlotSeleccion viven AFUERA del componente (ver arriba
  // de PlanillaPartido) por la misma razón que DropdownCamisetas: si quedaran
  // anidadas acá adentro, React las trataría como un componente nuevo en
  // cada render (el cronómetro cambia "segundos" cada segundo mientras
  // corre) y las desmontaría/montaría de nuevo sin parar — eso rompía el
  // scroll de toda la tabla de jugadores en Android (se "subía sola" y no
  // dejaba ver lo de abajo). `ctx` les pasa lo que antes tomaban directo del
  // closure del componente.
  const ctx = {
    dropdownOpen, setDropdownOpen, colorLocal, colorVisitante, partido,
    periodo, setAvisoPeriodo,
    intentarAccionConArquero, equipoTieneArquero,
    eliminarGol, registrarGol,
    eliminarFaltaAcum, registrarFaltaAcum,
    registrarSeleccion, eliminarSeleccion,
  }

  function TablaJugadores({ jugs, equipo, goles, colorEquipo }) {
    return (
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <colgroup>
          <col style={{ width: '55px' }}/><col style={{ width: '90px' }}/><col style={{ width: '24px' }}/>
          <col style={{ width: '12px' }}/><col style={{ width: '12px' }}/><col style={{ width: '12px' }}/><col style={{ width: '12px' }}/><col style={{ width: '12px' }}/>
          <col style={{ width: '26px' }}/><col style={{ width: '20px' }}/><col style={{ width: '20px' }}/>
          <col style={{ width: '20px' }}/><col style={{ width: '20px' }}/><col style={{ width: '26px' }}/>
        </colgroup>
        <thead>
          <tr style={{ background: '#ddd' }}>
            <th style={{ ...cell, fontSize: '8px', color: '#111' }}>DOCUMENTO N°</th>
            <th style={{ ...cellL, fontSize: '8px', color: '#111' }}>NOMBRE Y APELLIDO</th>
            <th style={{ ...cell, fontSize: '8px', color: '#111' }}>N°</th>
            <th style={{ ...cell, fontSize: '7px', color: '#111' }}>1</th><th style={{ ...cell, fontSize: '7px', color: '#111' }}>2</th>
            <th style={{ ...cell, fontSize: '7px', color: '#111' }}>3</th><th style={{ ...cell, fontSize: '7px', color: '#111' }}>4</th>
            <th style={{ ...cell, fontSize: '7px', color: '#111' }}>5</th>
            <th style={{ ...cell, fontSize: '7px', background: '#ffcc00', color: '#111' }}>AMARILLA</th>
            <th style={{ ...cell, fontSize: '7px', background: '#aaddff', color: '#111' }}>AZUL</th>
            <th style={{ ...cell, fontSize: '7px', background: '#ffaaaa', color: '#111' }}>ROJA</th>
            <th style={{ ...cell, fontSize: '7px', color: '#111' }}>1°P.</th>
            <th style={{ ...cell, fontSize: '7px', color: '#111' }}>2°P.</th>
            <th style={{ ...cell, fontSize: '7px', fontWeight: '700', color: '#111' }}>TOTAL</th>
          </tr>
        </thead>
        <tbody>
          {jugs.map((j, idx) => {
            const g1 = goles.filter(g => g && String(g.numero) === String(j.numero) && g.periodo === 1).length
            const g2 = goles.filter(g => g && String(g.numero) === String(j.numero) && g.periodo === 2).length
            const faltas = j.faltasPeriodo || []
            const repetido = numeroRepetido(equipo, j.numero, idx)
            const esPortero = j.posicion_futbol5 === 'Portero' || j.posicion_futbol7 === 'Portero' || j.posicion_futbol11 === 'Portero'
            const esMVP = j.id && j.id === mvpId
            const arqueroActual   = equipo === 'local' ? arqueroLocal : arqueroVis
            // Un jugador sin registro (sin id) también puede ser arquero: se
            // identifica por su número y nombre escritos en la planilla.
            const esArqueroActual = !!arqueroActual && (
              (j.id && arqueroActual.id === j.id) ||
              (!j.id && !arqueroActual.id && (arqueroActual.name || '').trim() === (j.nombre || '').trim())
            )
            const hayArqueroEquipo = !!arqueroActual
            const sinRegistro = !j.id
            const tieneNombreEscrito = sinRegistro && (j.nombre || '').trim() !== ''
            return (
              <tr key={idx} style={{ height: '19px', background: esMVP ? '#fff8e1' : esArqueroActual ? '#c8f7d4' : tieneNombreEscrito ? '#ffe6c2' : 'transparent' }}>
                <td style={cell}>
                  {sinRegistro
                    ? <span style={{ ...inp, display: 'block', color: tieneNombreEscrito ? '#c46200' : '#bbb', fontWeight: '700', fontStyle: 'italic' }}>{tieneNombreEscrito ? 'Sin registro' : ''}</span>
                    : <span style={{ ...inp, display: 'block' }}>{j.cedula}</span>}
                </td>
                <td style={{ ...cellL, background: esMVP ? '#fff59d' : esArqueroActual ? '#a8f0c0' : tieneNombreEscrito ? '#ffdca6' : (colorEquipo || '#1a3a8a') + '35' }}>
                  {esArqueroActual && <div style={{ fontSize: '6px', fontWeight: '800', lineHeight: 1, color: '#1e8e3e' }}>ARQUERO TITULAR</div>}
                  {sinRegistro && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                      <input value={j.nombre} onChange={e => updateJugador(equipo, idx, 'nombre', e.target.value)}
                        placeholder="Jugador sin registrar..." style={{ ...inpL, fontSize: '11px', fontWeight: '700', color: '#111', width: '100%' }}/>
                      {/* Un jugador sin registro también puede marcarse como arquero */}
                      {tieneNombreEscrito && !hayArqueroEquipo && (
                        <button onClick={() => { if (!j.numero) { alert('Primero escribe su número de camiseta para poder marcarlo como arquero 🧤'); return } seleccionarArquero(equipo, j) }}
                          title="Marcar como arquero titular" style={{ background: '#fff3cd', border: '1px solid #f9a825', borderRadius: '3px', cursor: 'pointer', fontSize: '12px', padding: '0 3px', lineHeight: 1.4, flexShrink: 0 }}>🧤</button>
                      )}
                      {esArqueroActual && (
                        <button onClick={() => liberarArquero(equipo)} title="Cambiar de arquero" style={{ background: '#fff', border: '1px solid #1e8e3e', borderRadius: '3px', cursor: 'pointer', fontSize: '8px', padding: '0 3px', color: '#1e8e3e', flexShrink: 0 }}>🔄</button>
                      )}
                    </div>
                  )}
                  <span style={{ ...inpL, fontSize: '11px', display: sinRegistro ? 'none' : 'flex', alignItems: 'center', gap: '4px', fontWeight: '700', color: '#111' }}>{j.nombre}
                    {esArqueroActual && <button onClick={() => liberarArquero(equipo)} title="Cambiar de arquero" style={{ background: '#fff', border: '1px solid #1e8e3e', borderRadius: '3px', cursor: 'pointer', fontSize: '8px', padding: '0 3px', color: '#1e8e3e' }}>🔄 cambiar</button>}
                    {esArqueroActual ? '' : ' '}
                  </span>
                  {esPortero && <span style={{ fontSize: '6px', color: '#1a73e8', fontWeight: '700' }}> (portero natural)</span>}
                  {esMVP     && <span style={{ fontSize: '6px', color: '#e8710a', fontWeight: '700' }}> ⭐MVP</span>}
                  {j.debeTarjeta && <span onClick={() => setModalDeudaJugador(j)} title="Click para ver qué tarjeta debe" style={{ display: 'inline-block', marginLeft: '3px', fontSize: '6px', fontWeight: '800', color: '#fff', background: '#d93025', borderRadius: '4px', padding: '1px 4px', cursor: 'pointer' }}>⚠️ DEBE TARJETA</span>}
                  {j.debeInscripcion && <span onClick={() => setModalInscripcionJugador(j)} title="Inscripción sin pagar — click para ver el detalle" style={{ display: 'inline-block', marginLeft: '3px', fontSize: '6px', fontWeight: '800', color: '#fff', background: '#e8710a', borderRadius: '4px', padding: '1px 4px', cursor: 'pointer' }}>💵 INSCRIPCIÓN SIN PAGAR</span>}
                  {j.debeFoto && <span title="El admin marcó una de sus fotos (tarjeta, perfil o cédula) para cambiar" style={{ display: 'inline-block', marginLeft: '3px', fontSize: '6px', fontWeight: '800', color: '#fff', background: '#e8710a', borderRadius: '4px', padding: '1px 4px' }}>📸 CAMBIAR FOTO</span>}
                </td>
                {(hayArqueroEquipo || sinRegistro) ? (
                  j.debeTarjeta ? (
                    <td onClick={() => setModalDeudaJugador(j)} title="Debe tarjeta sin pagar — no puede registrar número hasta ponerse al día. Click para ver el detalle." style={{ ...cell, background: '#ffd6d6', padding: '1px', cursor: 'pointer' }}>
                      {j.numero ? <span style={{ fontSize: '9px', fontWeight: '800', color: '#d93025' }}>{j.numero} 🔒</span> : <span style={{ fontSize: '12px' }}>🔒</span>}
                    </td>
                  ) : (
                    <InputCamiseta value={j.numero} onChange={val => updateJugador(equipo, idx, 'numero', val)} onDoubleClick={() => updateJugador(equipo, idx, 'numero', '')} repetido={repetido}
                      ocupadoPor={val => numeroOcupadoPor(equipo, val, idx)} onRechazado={(val, quien) => rechazarNumero(equipo, val, quien)}/>
                  )
                ) : (
                  <td style={{ ...cell, background: '#fff3cd', padding: '1px' }}>
                    <button onClick={() => seleccionarArquero(equipo, j)} title="Marcar como arquero titular" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '14px', padding: '2px', lineHeight: 1 }}>🧤</button>
                  </td>
                )}
                {[0,1,2,3,4].map(n => {
                  const tF = faltas.length > n
                  const per = faltas[n]
                  const esUltima = tF && n === faltas.length - 1
                  // Casilla siguiente vacía: solo se habilita para marcar la falta
                  // personal A MANO cuando ya no hay espacio en la tabla de Faltas
                  // Acumulativas del equipo en el periodo actual (sus 5 casillas
                  // llenas) — antes de eso, las faltas se cargan por esa tabla.
                  const faltasAcumEquipo = equipo === 'local' ? faltasAcumLocal : faltasAcumVis
                  const acumuladorLleno = faltasAcumEquipo[`p${periodo}`].every(v => v !== null)
                  const esProxima = !tF && n === faltas.length && String(j.numero) !== ''
                  const puedeAgregar = esProxima && acumuladorLleno
                  return (
                    <td key={n}
                      onDoubleClick={() => {
                        if (esUltima && String(j.numero) !== '') { quitarFaltaDeJugador(equipo, j.numero, per); return }
                        if (puedeAgregar) intentarAccionConArquero(equipo, () => addFaltaAJugador(equipo, j.numero))
                      }}
                      title={esUltima ? 'Doble click para borrar esta falta' : puedeAgregar ? 'Doble click para marcar falta personal' : esProxima ? 'Primero se llenan las 5 faltas acumulativas del equipo' : ''}
                      style={{ ...cell, background: tF ? (per === 2 ? ROJO : AZUL) : 'transparent', cursor: (esUltima || puedeAgregar) ? 'pointer' : 'default' }}>
                      {tF && <span style={{ color: '#fff', fontWeight: '800' }}>P</span>}
                    </td>
                  )
                })}
                <td title={j.amarilla ? 'Doble click para quitar' : 'Doble click para marcar con el tiempo del cronómetro'}
                  style={{ ...cell, background: j.amarilla ? '#ffcc00' : 'transparent', cursor: 'pointer' }}
                  onDoubleClick={() => { if (j.amarilla) updateJugador(equipo, idx, 'amarilla', false); else intentarAccionConArquero(equipo, () => updateJugador(equipo, idx, 'amarilla', formatTiempo(segundos))) }}>
                  <span style={{ color: j.amarilla ? '#111' : 'transparent', fontSize: '6.5px', fontWeight: '800' }}>{typeof j.amarilla === 'string' ? j.amarilla : j.amarilla ? '✓' : '·'}</span>
                </td>
                <td title={j.azul ? 'Doble click para quitar' : 'Doble click para marcar con el tiempo del cronómetro'}
                  style={{ ...cell, background: j.azul ? '#4488ff' : 'transparent', cursor: 'pointer' }}
                  onDoubleClick={() => { if (j.azul) updateJugador(equipo, idx, 'azul', false); else intentarAccionConArquero(equipo, () => updateJugador(equipo, idx, 'azul', formatTiempo(segundos))) }}>
                  <span style={{ color: j.azul ? '#fff' : 'transparent', fontSize: '6.5px', fontWeight: '800' }}>{typeof j.azul === 'string' ? j.azul : j.azul ? '✓' : '·'}</span>
                </td>
                <td title={j.roja ? 'Doble click para quitar' : 'Doble click para marcar con el tiempo del cronómetro'}
                  style={{ ...cell, background: j.roja ? '#dd2211' : 'transparent', cursor: 'pointer' }}
                  onDoubleClick={() => { if (j.roja) updateJugador(equipo, idx, 'roja', false); else intentarAccionConArquero(equipo, () => updateJugador(equipo, idx, 'roja', formatTiempo(segundos))) }}>
                  <span style={{ color: j.roja ? '#fff' : 'transparent', fontSize: '6.5px', fontWeight: '800' }}>{typeof j.roja === 'string' ? j.roja : j.roja ? '✓' : '·'}</span>
                </td>
                <td style={{ ...cell, color: '#111', fontWeight: '700' }}>{g1||''}</td>
                <td style={{ ...cell, color: '#111', fontWeight: '700' }}>{g2||''}</td>
                <td style={{ ...cell, background: (g1+g2) ? '#eaff00' : 'transparent', color: '#111', fontWeight: '900' }}>{(g1+g2)||''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }

  function ParteInferior({ equipo, jugs, faltasAcum, cuerpo, setCuerpo, goles, finalistas, setFinalistas, ingresos, setIngresos, colorEquipo }) {
    return (
      <div style={{ width: '100%' }}>
        <div style={{ display: 'flex', width: '100%', borderTop: B }}>
          <div style={{ flex: '0 0 50%', borderRight: B }}>
            <div style={{ background: '#ddd', borderBottom: B, padding: '2px 4px', fontWeight: '700', fontSize: '9px', textAlign: 'center', color: '#111' }}>FALTAS ACUMULATIVAS</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
              <tbody>
                <tr>
                  <td style={{ ...cell, border: 'none', borderRight: B, fontWeight: '700', color: '#111', fontSize: '8px', background: '#eef', width: '24px' }}>1°P.</td>
                  {[0,1,2,3,4].map(i => <SlotFalta key={i} equipo={equipo} per={1} i={i} faltasAcum={faltasAcum} jugs={jugs} ctx={ctx}/>)}
                  <td style={{ ...cell, border: 'none', borderLeft: B, borderRight: B, fontWeight: '700', color: '#111', fontSize: '8px', background: '#fee', width: '24px' }}>2°P.</td>
                  {[0,1,2,3,4].map(i => <SlotFalta key={i} equipo={equipo} per={2} i={i} faltasAcum={faltasAcum} jugs={jugs} ctx={ctx}/>)}
                </tr>
              </tbody>
            </table>
            <div style={{ borderTop: B, padding: '3px 6px', background: '#f9f9f9' }}>
              <span style={{ fontSize: '8px', fontWeight: '700', marginRight: '6px', color: '#111' }}>SAQUE INICIAL:</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer', marginRight: '8px' }}>
                <input type="radio" name={`tiro-${equipo}`} checked={tiroInicial === 'local'} onChange={() => setTiroInicial('local')} style={{ accentColor: AZUL, width: '10px', height: '10px' }}/>
                <span style={{ color: '#111', fontWeight: '600', fontSize: '8px' }}>Local</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer' }}>
                <input type="radio" name={`tiro-${equipo}`} checked={tiroInicial === 'visitante'} onChange={() => setTiroInicial('visitante')} style={{ accentColor: ROJO, width: '10px', height: '10px' }}/>
                <span style={{ color: '#111', fontWeight: '600', fontSize: '8px' }}>Visitante</span>
              </label>
            </div>
            <div style={{ borderTop: B, padding: '3px 6px', background: '#f9f9f9', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '8px', fontWeight: '700', color: '#111' }}>TIEMPO:</span>
              {[{ per: 1, val: tiempoP1, set: setTiempoP1 }, { per: 2, val: tiempoP2, set: setTiempoP2 }].map(({ per, val, set }) => {
                const marcado = val?.[equipo] || false
                const colorEq = equipo === 'local' ? AZUL : ROJO
                return (
                  <label key={per}
                    title={marcado ? 'Doble click para quitar' : 'Doble click para marcar el tiempo pedido, con la hora del cronómetro'}
                    onDoubleClick={() => set(prev => ({ ...prev, [equipo]: marcado ? false : formatTiempo(segundos) }))}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer', padding: '2px 6px', borderRadius: '4px', border: `1px solid ${marcado ? colorEq : '#ccc'}`, background: marcado ? colorEq : '#fff' }}>
                    <span style={{ fontWeight: '700', fontSize: '7px', color: marcado ? '#fff' : '#555' }}>{per}°P</span>
                    <span style={{ fontWeight: '800', fontSize: '7.5px', color: marcado ? '#fff' : '#999' }}>{marcado || '—'}</span>
                  </label>
                )
              })}
            </div>
          </div>
          <div style={{ flex: '0 0 50%' }}>
            <div style={{ background: '#ddd', borderBottom: B, padding: '2px 4px', fontWeight: '700', fontSize: '9px', textAlign: 'center', color: '#111' }}>INICIALES</div>
            <div style={{ display: 'flex', borderBottom: B }}>
              {[0,1,2,3,4].map(i => (
                <SlotSeleccion key={i} equipo={equipo} i={i} valores={finalistas} setArr={setFinalistas} jugs={jugs} dropKeyPrefix="inicial" ultimaCol={i === 4} ctx={ctx}/>
              ))}
            </div>
            <div style={{ background: '#ddd', borderBottom: B, padding: '2px 4px', fontWeight: '700', fontSize: '9px', textAlign: 'center', color: '#111' }}>INGRESOS</div>
            <div style={{ display: 'flex' }}>
              {[0,1,2,3,4,5,6].map(i => (
                <SlotSeleccion key={i} equipo={equipo} i={i} valores={ingresos} setArr={setIngresos} jugs={jugs} dropKeyPrefix="ingreso" ultimaCol={i === 6} ctx={ctx}/>
              ))}
            </div>
          </div>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', borderTop: B }}>
          <colgroup>
            <col style={{ width: '16%' }}/><col style={{ width: '7%' }}/><col style={{ width: '11%' }}/>
            <col style={{ width: '5%' }}/><col style={{ width: '5%' }}/><col style={{ width: '5%' }}/>
            <col style={{ width: '13%' }}/><col style={{ width: '13%' }}/><col style={{ width: '13%' }}/><col style={{ width: '13%' }}/>
          </colgroup>
          <thead>
            <tr style={{ background: '#ddd' }}>
              <th style={{ ...cell, textAlign: 'left', fontSize: '8px', color: '#111' }}>CUERPO TÉCNICO</th>
              <th style={{ ...cell, fontSize: '7px', color: '#111' }}>C.I. N°</th>
              <th style={{ ...cell, fontSize: '7px', color: '#111' }}>FIRMA</th>
              <th style={{ ...cell, fontSize: '7px', background: '#ffcc00', color: '#111' }}>AM</th>
              <th style={{ ...cell, fontSize: '7px', background: '#aaddff', color: '#111' }}>AZ</th>
              <th style={{ ...cell, fontSize: '7px', background: '#ffaaaa', color: '#111' }}>RJ</th>
              <th colSpan={4} style={{ ...cell, fontWeight: '700', fontSize: '8px', background: colorEquipo || '#1a3a8a', color: '#fff' }}>GOLES AUTOR, MINUTO</th>
            </tr>
          </thead>
          <tbody>
            {[0,1,2,3,4].map(rowIdx => {
              const m = cuerpo[rowIdx], cfk = `cuerpo-${equipo}-${rowIdx}`
              return (
                <tr key={rowIdx} style={{ height: '22px' }}>
                  <td style={cellL}>
                    <span style={{ color: '#111', fontWeight: '700', fontSize: '7px' }}>{m.rol} </span>
                    <input value={m.nombre} onChange={e => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,nombre:e.target.value}:mm))} onDoubleClick={() => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,nombre:''}:mm))} style={{ ...inpL, fontSize: '8px', color: '#111' }} placeholder="Nombre..."/>
                  </td>
                  <td style={cell}><input value={m.ci} onChange={e => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,ci:e.target.value}:mm))} onDoubleClick={() => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,ci:''}:mm))} style={{ ...inp, color: '#111' }} placeholder="C.I."/></td>
                  <td style={{ ...cell, padding: '1px' }}>
                    <FirmaSlot label={m.rol} firma={m.firma} onFirmar={() => setFirmaModal(cfk)}/>
                    {firmaModal === cfk && <FirmaCanvas titulo={m.rol} onSave={img => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,firma:img}:mm))} onClose={() => setFirmaModal(null)}/>}
                  </td>
                  <td title="Doble click para marcar/quitar" style={{ ...cell, background: m.amarilla?'#ffcc00':'transparent', cursor:'pointer' }} onDoubleClick={() => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,amarilla:!mm.amarilla}:mm))}><span style={{ color: m.amarilla?'#111':'transparent' }}>✓</span></td>
                  <td title="Doble click para marcar/quitar" style={{ ...cell, background: m.azul?'#4488ff':'transparent', cursor:'pointer' }} onDoubleClick={() => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,azul:!mm.azul}:mm))}><span style={{ color: m.azul?'#fff':'transparent' }}>✓</span></td>
                  <td title="Doble click para marcar/quitar" style={{ ...cell, background: m.roja?'#dd2211':'transparent', cursor:'pointer' }} onDoubleClick={() => setCuerpo(prev => prev.map((mm,i) => i===rowIdx?{...mm,roja:!mm.roja}:mm))}><span style={{ color: m.roja?'#fff':'transparent' }}>✓</span></td>
                  {[0,1,2,3].map(ci => <SlotGol key={ci} equipo={equipo} slotIdx={rowIdx*4+ci} goles={goles} jugs={jugs} colorEquipo={colorEquipo} ctx={ctx}/>)}
                </tr>
              )
            })}
            <tr style={{ height: '20px' }}>
              <td colSpan={6} style={cell}></td>
              {[20,21,22,23].map(si => <SlotGol key={si} equipo={equipo} slotIdx={si} goles={goles} jugs={jugs} colorEquipo={colorEquipo} ctx={ctx}/>)}
            </tr>
          </tbody>
        </table>
      </div>
    )
  }

  if (loading) return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: '#fff', borderRadius: '12px', padding: '32px 48px', textAlign: 'center' }}>
        <div style={{ fontSize: '1rem', fontWeight: '600', color: '#202124' }}>Cargando planilla...</div>
      </div>
    </div>
  )

  const suggestFiltro1 = arbitrosTorneo.filter(a => a.toLowerCase().includes(arbitroInput1.toLowerCase()) && a !== arbitroInput1)
  const suggestFiltro2 = arbitrosTorneo.filter(a => a.toLowerCase().includes(arbitroInput2.toLowerCase()) && a !== arbitroInput2)

  return (
    <>
      <style>{`
        @media print { body * { visibility: hidden; } #planilla-print, #planilla-print * { visibility: visible; } #planilla-print { position: fixed; left: 0; top: 0; width: 100%; zoom: 0.68; } .no-print { display: none !important; } }
        @keyframes parpadeo { 0%,100%{opacity:1} 50%{opacity:.3} }
      `}</style>

      {firmaModal && firmaModal.startsWith('principal-') && (
        <FirmaCanvas titulo={firmaModal.replace('principal-', '')} onSave={img => setFirmas(prev => ({ ...prev, [firmaModal.replace('principal-', '')]: img }))} onClose={() => setFirmaModal(null)}/>
      )}

      {preguntaPenales && !mostrarPenales && (
        <PreguntaPenales
          nombreLocal={partido.home?.name} nombreVis={partido.away?.name}
          marcadorTexto={`${golesLocal.filter(Boolean).length} - ${golesVisitante.filter(Boolean).length}`}
          onSi={() => setMostrarPenales(true)}
          onNo={() => { setPreguntaPenales(false); setPenalesDeclinado(true); setShowMVP(true) }}
          onCerrar={() => setPreguntaPenales(false)}
        />
      )}
      {preguntaPenales && mostrarPenales && (
        <PlanillaPenales
          nombreLocal={partido.home?.name} nombreVis={partido.away?.name}
          jugadoresLocal={jugadoresLocal} jugadoresVisitante={jugadoresVisitante}
          arqueroLocal={arqueroLocal} arqueroVis={arqueroVis}
          onConfirmar={t => {
            setTandaPenales(t); setHuboPenales(true)
            setPenalesLocal(String(t.penalesLocal)); setPenalesVisitante(String(t.penalesVisitante))
            setPenalesGanador(t.ganador === 'home' ? 'local' : 'visitante')
            setMostrarPenales(false); setPreguntaPenales(false); setShowMVP(true)
          }}
          onCerrar={() => setMostrarPenales(false)}
        />
      )}
      {showMVP && (
        <ModalMVP jugadoresLocal={jugadoresLocal} jugadoresVisitante={jugadoresVisitante} partido={partido} mvpGuardado={mvpId} onGuardar={handleGuardarMVP} onSaltear={() => setShowMVP(false)}/>
      )}

      {showEspecial && (
        <ModalEspecial tipo={showEspecial} partido={partido} onConfirmar={handleConfirmarEspecial} onCancelar={() => setShowEspecial(null)}/>
      )}

      {avisoNumero && (
        <div className="no-print" onClick={() => setAvisoNumero(null)} style={{ position: 'fixed', top: '14px', left: '50%', transform: 'translateX(-50%)', zIndex: 9800, background: '#d93025', color: '#fff', padding: '12px 16px', borderRadius: '12px', boxShadow: '0 8px 24px rgba(0,0,0,.45)', maxWidth: '92vw', width: '360px', fontSize: '.88rem', fontWeight: '700', lineHeight: 1.35, textAlign: 'center' }}>
          🚫 El N° {avisoNumero.numero} ya lo tiene {avisoNumero.quien}{avisoNumero.equipo ? ` en ${avisoNumero.equipo}` : ''}. Escribe otro número.
        </div>
      )}
      {modalInscripcionJugador && (() => {
        // Se cierra solo en cuanto el organizador marca el pago en Finanzas.
        const actual = [...jugadoresLocal, ...jugadoresVisitante].find(x => x.id === modalInscripcionJugador.id)
        if (!actual?.debeInscripcion) return null
        return <ModalInscripcionJugador jugador={actual} tarifa={torneo?.finanzas_config?.inscripcion_jugador || 0} onClose={() => setModalInscripcionJugador(null)}/>
      })()}
      {modalDeudaJugador && (
        <ModalDeudaTarjeta jugador={modalDeudaJugador} items={deudaDetalle[modalDeudaJugador.id] || []} equiposNombre={equiposNombre} onClose={() => setModalDeudaJugador(null)} onDesbloquear={desbloquearTarjetaJugador}/>
      )}

      {/* Aviso: faltan firmas de los árbitros para poder cerrar/guardar */}
      {avisoFirmas && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 9600, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '100%', maxWidth: '380px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '8px' }}>✍</div>
            <div style={{ fontWeight: '800', color: '#d93025', fontSize: '1rem', marginBottom: '8px' }}>⛔ NO SE PUEDE GUARDAR</div>
            <div style={{ fontSize: '.85rem', color: '#5f6368', marginBottom: '10px' }}>
              Falta <b>obligatoriamente</b> la firma de los árbitros que pitaron el partido. La planilla no se puede guardar sin ella.
            </div>
            <div style={{ background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '10px', padding: '10px 14px', marginBottom: '18px' }}>
              <div style={{ fontSize: '.7rem', fontWeight: '700', color: '#d93025', marginBottom: '4px' }}>FALTA LA FIRMA DE:</div>
              {avisoFirmas.map((n, i) => (
                <div key={i} style={{ fontSize: '.9rem', fontWeight: '700', color: '#202124' }}>🧑‍⚖️ {n}</div>
              ))}
            </div>
            <button onClick={() => setAvisoFirmas(null)}
              style={{ width: '100%', padding: '12px', background: '#1a73e8', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.9rem', fontWeight: '700' }}>
              Ir a firmar
            </button>
          </div>
        </div>
      )}

      {/* Aviso: jugador completó sus faltas personales */}
      {avisoAcumulado && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 9600, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '28px', width: '100%', maxWidth: '380px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.5)', border: '3px solid #d93025' }}>
            <div style={{ fontSize: '2.4rem', marginBottom: '8px' }}>🚨</div>
            <div style={{ fontWeight: '900', color: '#d93025', fontSize: '1.05rem', marginBottom: '8px', letterSpacing: '.03em' }}>JUGADOR ACUMULADO</div>
            <div style={{ fontSize: '1rem', fontWeight: '800', color: '#202124', marginBottom: '6px' }}>
              #{avisoAcumulado.numero} · {avisoAcumulado.nombre}
            </div>
            <div style={{ fontSize: '.85rem', color: '#5f6368', marginBottom: '18px' }}>
              Completó sus <b>5 faltas personales</b>.
            </div>
            <button onClick={() => setAvisoAcumulado(null)}
              style={{ width: '100%', padding: '12px', background: '#d93025', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.9rem', fontWeight: '700' }}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* Aviso: intentaron llenar una casilla del 1er tiempo estando en el 2do */}
      {avisoPeriodo && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 9700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '26px', width: '100%', maxWidth: '360px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '8px' }}>🔒</div>
            <div style={{ fontWeight: '800', color: '#d93025', fontSize: '1rem', marginBottom: '8px' }}>Estás en el 2do tiempo</div>
            <div style={{ fontSize: '.85rem', color: '#5f6368', marginBottom: '18px' }}>
              Las casillas del <b>1er tiempo</b> quedaron bloqueadas. Tienes que llenar las del <b>2do tiempo</b>.
            </div>
            <button onClick={() => setAvisoPeriodo(false)}
              style={{ width: '100%', padding: '12px', background: '#1a73e8', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.9rem', fontWeight: '700' }}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {avisoRojaInforme && (
        <AvisoRojaInforme
          expulsados={[...jugadoresLocal.filter(j => j.roja).map(j => ({ numero: j.numero, nombre: j.nombre, equipo: partido.home?.name })), ...jugadoresVisitante.filter(j => j.roja).map(j => ({ numero: j.numero, nombre: j.nombre, equipo: partido.away?.name }))]}
          onEntendido={() => { setAvisoRojaInforme(false); setShowInforme({ motivo: 'roja', continuar: 'mvp' }) }}/>
      )}

      {/* INFORME DEL PARTIDO — obligatorio con roja o partido terminado antes */}
      {showInforme && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: '#fff', zIndex: 9800, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ maxWidth: '560px', margin: '0 auto', padding: '20px 18px 40px' }}>
            <div style={{ textAlign: 'center', marginBottom: '16px' }}>
              <div style={{ fontSize: '2.2rem', marginBottom: '6px' }}>📝</div>
              <div style={{ fontWeight: '900', color: '#202124', fontSize: '1.15rem' }}>Informe del partido</div>
              <div style={{ fontSize: '.78rem', color: '#5f6368', marginTop: '4px' }}>{partido.home?.name} vs {partido.away?.name}</div>
              {showInforme.motivo !== 'otro' && (
                <div style={{ marginTop: '10px', background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '10px', padding: '10px 14px', fontSize: '.8rem', color: '#d93025', fontWeight: '700' }}>
                  {showInforme.motivo === 'roja' ? '🟥 Hay tarjeta roja: el informe es OBLIGATORIO para poder guardar.' : '⏱️ El partido no se completó: el informe es OBLIGATORIO para poder guardar.'}
                </div>
              )}
            </div>

            <div style={{ fontSize: '.78rem', fontWeight: '700', color: '#5f6368', marginBottom: '6px' }}>Motivo</div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '16px' }}>
              {[{ id: 'roja', t: '🟥 Tarjeta roja' }, { id: 'terminado_antes', t: '⏱️ Terminado antes de tiempo' }, { id: 'otro', t: '📝 Otro' }].map(op => (
                <button key={op.id} onClick={() => setInformeTipo(op.id)}
                  style={{ padding: '9px 14px', borderRadius: '20px', border: `2px solid ${informeTipo === op.id ? '#1a73e8' : '#dadce0'}`, background: informeTipo === op.id ? '#e8f0fe' : '#fff', color: informeTipo === op.id ? '#1a73e8' : '#5f6368', fontSize: '.82rem', fontWeight: '700', cursor: 'pointer' }}>
                  {op.t}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <div style={{ fontSize: '.78rem', fontWeight: '700', color: '#5f6368' }}>¿Qué pasó? (escribe o dicta)</div>
              <button onClick={toggleDictado}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', borderRadius: '20px', border: 'none', cursor: 'pointer', background: dictando ? '#d93025' : '#1a73e8', color: '#fff', fontWeight: '800', fontSize: '.82rem', animation: dictando ? 'parpadeo 1s infinite' : 'none' }}>
                {dictando ? '⏹ Parar dictado' : '🎤 Hablar'}
              </button>
            </div>
            <textarea value={informeTexto} onChange={e => setInformeTexto(e.target.value)}
              placeholder={'Ej: Al minuto 12 del segundo tiempo el jugador #7 recibió tarjeta roja por...\n\nToca 🎤 Hablar y dicta el informe con tu voz.'}
              style={{ width: '100%', minHeight: '180px', border: '2px solid #dadce0', borderRadius: '12px', padding: '14px', fontSize: '1rem', lineHeight: 1.5, color: '#202124', outline: 'none', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit' }}/>
            {dictando && <div style={{ fontSize: '.75rem', color: '#d93025', fontWeight: '700', marginTop: '6px' }}>🎙️ Escuchando... habla claro y cerca del celular. Lo que digas se va escribiendo arriba.</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '20px' }}>
              <button onClick={guardarInforme} disabled={guardandoInforme}
                style={{ padding: '14px', background: guardandoInforme ? '#dadce0' : '#1e8e3e', border: 'none', borderRadius: '12px', cursor: guardandoInforme ? 'not-allowed' : 'pointer', color: '#fff', fontWeight: '800', fontSize: '1rem' }}>
                {guardandoInforme ? 'Guardando...' : '✓ Guardar informe y continuar'}
              </button>
              <button onClick={() => { try { recVozRef.current?.stop() } catch(e) {}; setDictando(false); setShowInforme(null) }}
                style={{ padding: '11px', background: 'none', border: '1px solid #dadce0', borderRadius: '12px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem', fontWeight: '600' }}>
                ← Volver a la planilla{showInforme.motivo !== 'otro' ? ' (sin el informe no se puede guardar)' : ''}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aviso corto: intentaron anotar algo de un equipo sin arquero marcado */}
      {avisoArqueroFaltante && (
        <div className="no-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 9700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '26px', width: '100%', maxWidth: '360px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '8px' }}>🧤</div>
            <div style={{ fontWeight: '800', color: '#d93025', fontSize: '1rem', marginBottom: '8px' }}>Falta marcar el arquero</div>
            <div style={{ fontSize: '.85rem', color: '#5f6368', marginBottom: '18px' }}>
              No puedes anotar datos de <b>{avisoArqueroFaltante}</b> sin marcar antes quién es su arquero titular.
            </div>
            <button onClick={() => setAvisoArqueroFaltante(null)}
              style={{ width: '100%', padding: '12px', background: '#1a73e8', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.9rem', fontWeight: '700' }}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* (Antiguo popup obligatorio de arquero eliminado: ahora se marca con el guante 🧤 en la columna N°) */}
      {/* Popup obligatorio: se muestra solo mientras un equipo tenga jugadores numerados pero sin arquero asignado */}
      {false && !arqueroLocal && jugadoresLocal.some(j => j.numero) && (
        <ModalSeleccionArquero nombreEquipo={partido.home?.name} jugadores={jugadoresLocal} onSeleccionar={j => seleccionarArquero('local', j)}/>
      )}
      {false && arqueroLocal && !arqueroVis && jugadoresVisitante.some(j => j.numero) && (
        <ModalSeleccionArquero nombreEquipo={partido.away?.name} jugadores={jugadoresVisitante} onSeleccionar={j => seleccionarArquero('visitante', j)}/>
      )}

      {/* Botón flotante rojo: SOLO cierra la planilla (con la misma confirmación
          de cambios sin guardar que el botón "✕ Cerrar" de la barra superior).
          NO guarda — para guardar está el botón verde "💾 Guardar resultado". */}
      <button onClick={handleCerrar} className="no-print"
        style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 9998, width: '52px', height: '52px', borderRadius: '50%', background: '#d93025', border: '3px solid #fff', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(0,0,0,.5)' }}>
        <X size={22}/>
      </button>

      {/* CRONÓMETRO */}
      <div onMouseDown={onDragStart} onTouchStart={onDragStart}
        style={{ position: 'fixed', left: cronoPos.x, top: cronoPos.y, zIndex: 9999, background: cronoBg, borderRadius: miniCrono ? (accionCierre ? '26px' : '50px') : '20px', boxShadow: '0 8px 32px rgba(0,0,0,.5)', minWidth: miniCrono ? (accionCierre ? '210px' : '150px') : '310px', userSelect: 'none', touchAction: 'none', cursor: 'grab' }}>
        <div style={{ padding: miniCrono?'8px 12px':'10px 16px 4px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Move size={miniCrono?12:14} color="rgba(255,255,255,.6)"/>
            {!miniCrono && <span style={{ fontSize: '10px', color: 'rgba(255,255,255,.9)', fontWeight: '600' }}>{tiempoAgotado ? (periodo===1 ? '⏸ DESCANSO' : '🏁 FIN DEL PARTIDO') : enExtra ? '⏱ TIEMPO CUMPLIDO · EXTRA' : periodo===1 ? '1ER PERIODO' : '2DO PERIODO'}{torneo?.modalidad && ` · ${torneo.modalidad}`}</span>}
          </div>
          <button onClick={() => setMiniCrono(!miniCrono)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,.8)', display: 'flex' }}>{miniCrono?<Maximize2 size={12}/>:<Minimize2 size={12}/>}</button>
        </div>
        {!miniCrono && <div style={{ margin: '0 16px 4px', height: '4px', background: 'rgba(255,255,255,.2)', borderRadius: '2px' }}><div style={{ height: '100%', width: `${progreso * 100}%`, background: tiempoAgotado ? '#ff5555' : '#fff', borderRadius: '2px', transition: 'width .5s' }}/></div>}
        {miniCrono ? (
          <div style={{ padding: '2px 12px 10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '1.5rem', fontWeight: '900', color: '#fff', fontFamily: 'monospace', animation: tiempoAgotado || enExtra ? 'parpadeo 1s infinite' : 'none' }}>{textoReloj}</span>
            {alarmaActiva ? (
              <button onClick={pararAlarma} style={{ background: '#fff', border: 'none', borderRadius: '14px', padding: '4px 10px', cursor: 'pointer', color: '#b71c1c', fontWeight: '900', fontSize: '.72rem', animation: 'parpadeo 1s infinite' }}>🔕 PARAR</button>
            ) : (
              <button onClick={() => { prepararAlarma(); if (!tiempoAgotado) setCorriendo(!corriendo) }} style={{ background: 'rgba(255,255,255,.2)', border: 'none', borderRadius: '50%', width: '28px', height: '28px', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{corriendo?<Pause size={14}/>:<Play size={14}/>}</button>
            )}
          </div>
        ) : (
          <div style={{ padding: '0 16px 14px' }}>
            <div style={{ fontSize: '4rem', fontWeight: '900', color: '#fff', fontFamily: 'monospace', textAlign: 'center', lineHeight: 1, textShadow: '0 2px 8px rgba(0,0,0,.3)', animation: tiempoAgotado || enExtra ? 'parpadeo 1s infinite' : 'none' }}>{textoReloj}</div>
            <div style={{ textAlign: 'center', marginTop: '6px' }}>
              {editandoDuracion ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                  <input type="number" min="1" max="90" value={duracionInput} onChange={e => setDuracionInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') confirmarDuracion(); if (e.key === 'Escape') setEditandoDuracion(false) }} autoFocus style={{ width: '50px', textAlign: 'center', fontWeight: '700', fontSize: '.9rem', borderRadius: '6px', border: 'none', padding: '3px 6px', color: '#111' }}/>
                  <span style={{ color: 'rgba(255,255,255,.8)', fontSize: '11px' }}>min/periodo</span>
                  <button onClick={confirmarDuracion} style={{ background: 'rgba(255,255,255,.9)', border: 'none', borderRadius: '6px', padding: '3px 8px', cursor: 'pointer', color: cronoBg, fontWeight: '700', fontSize: '11px' }}>✓</button>
                  <button onClick={() => setEditandoDuracion(false)} style={{ background: 'rgba(255,255,255,.2)', border: 'none', borderRadius: '6px', padding: '3px 8px', cursor: 'pointer', color: '#fff', fontSize: '11px' }}>✕</button>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '11px', color: 'rgba(255,255,255,.7)' }}>{duracionMinutos} min/periodo</span>
                  <button onClick={() => { setDuracionInput(String(duracionMinutos)); setEditandoDuracion(true) }} style={{ background: 'rgba(255,255,255,.15)', border: '1px solid rgba(255,255,255,.3)', borderRadius: '6px', padding: '2px 7px', cursor: 'pointer', color: 'rgba(255,255,255,.85)', fontSize: '10px', display: 'flex', alignItems: 'center', gap: '3px' }}><Edit2 size={9}/> Cambiar</button>
                </div>
              )}
            </div>
            {tiempoAgotado ? (
              <div style={{ marginTop: '10px' }}>
                <div style={{ textAlign: 'center', color: '#fff', fontWeight: '700', fontSize: '.85rem', marginBottom: '8px' }}>{periodo===1 ? '⏸ Descanso (fin del 1er periodo)' : '🏁 Fin del partido'}</div>
                {alarmaActiva && (
                  <button onClick={pararAlarma} style={{ width: '100%', marginBottom: '8px', padding: '12px', background: '#fff', border: 'none', borderRadius: '12px', cursor: 'pointer', color: '#b71c1c', fontSize: '1rem', fontWeight: '900', animation: 'parpadeo 1s infinite', letterSpacing: '.05em' }}>
                    🔕 PARAR ALARMA
                  </button>
                )}
                <button onClick={seguirJugando} style={{ width: '100%', padding: '6px', background: 'rgba(255,255,255,.2)', border: '1px solid rgba(255,255,255,.4)', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.78rem', fontWeight: '600' }}>↩ Seguir jugando (EXTRA)</button>
              </div>
            ) : (
              <div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '10px', justifyContent: 'center' }}>
                  <button onClick={() => { prepararAlarma(); setCorriendo(!corriendo) }} style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 18px', background: corriendo?'rgba(255,255,255,.25)':'rgba(255,255,255,.9)', border: 'none', borderRadius: '10px', cursor: 'pointer', color: corriendo?'#fff':cronoBg, fontSize: '.85rem', fontWeight: '700' }}>
                    {corriendo?<><Pause size={16}/> Pausar</>:<><Play size={16}/> {segundos>0?'Continuar':'Iniciar'}</>}
                  </button>
                  <button onClick={() => { pararAlarma(); setCorriendo(false); setSegundos(0); setTiempoAgotado(false); setTiempoExtra(0) }} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '8px 12px', background: 'rgba(255,255,255,.2)', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.8rem' }}><RotateCcw size={14}/> Reset</button>
                </div>
                <div style={{ textAlign: 'center', marginTop: '6px', fontSize: '9px', color: 'rgba(255,255,255,.7)' }}>{enExtra ? 'Tiempo cumplido · el reloj sigue en EXTRA' : <>Restante: {formatTiempo(Math.max(0, limiteSegundos - segundos))}</>}{tiempoExtra > 0 && <span style={{ color: '#ffdd44' }}> (+{tiempoExtra}' extra)</span>}</div>
                {periodo===1 && !enExtra && <button onClick={iniciarPeriodo2} style={{ width: '100%', marginTop: '8px', padding: '7px', background: 'rgba(0,0,0,.3)', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '700' }}>→ Saltar a 2do Periodo</button>}
              </div>
            )}
            <div style={{ textAlign: 'center', marginTop: '8px', fontSize: '1.4rem', fontWeight: '900', color: '#fff' }}>{golesLocalTotal} — {golesVisTotal}</div>
            <div style={{ textAlign: 'center', fontSize: '9px', color: 'rgba(255,255,255,.7)' }}>{partido.home?.name} vs {partido.away?.name}</div>
            {globalLlave && (
              <div style={{ textAlign: 'center', marginTop: '6px' }}>
                <div style={{ background: 'rgba(0,0,0,.25)', borderRadius: '8px', padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '8px', color: '#ffdd44', fontWeight: '800', letterSpacing: '.04em' }}>GLOBAL (ida+vuelta)</span>
                  <span style={{ fontSize: '.85rem', fontWeight: '900', color: '#fff' }}>{globalLlave.local} — {globalLlave.visitante}</span>
                </div>
              </div>
            )}
          </div>
        )}
        {accionCierre && (
          <div style={{ padding: miniCrono ? '0 10px 10px' : '0 16px 14px' }}>
            <button className="no-print" onClick={accionCierre.fn} disabled={accionCierre.off}
              style={{ width: '100%', padding: miniCrono ? '12px 8px' : '16px 10px', border: '2px solid #fff', borderRadius: '14px', cursor: accionCierre.off ? 'not-allowed' : 'pointer', color: '#fff', fontSize: miniCrono ? '.9rem' : '1.05rem', fontWeight: '900', letterSpacing: '.02em', background: accionCierre.bg, boxShadow: '0 4px 14px rgba(0,0,0,.4)', opacity: accionCierre.off ? .6 : 1, touchAction: 'manipulation' }}>
              {accionCierre.txt}
            </button>
          </div>
        )}
      </div>

      {/* Pantalla completa: sin overlay oscuro, sin márgenes ni bordes redondeados,
          para que no se alcance a ver ni un pedacito del menú/cabezote de la página
          de atrás — la planilla tapa TODO el viewport de borde a borde. */}
      <div style={{ position: 'fixed', inset: 0, background: '#fff', zIndex: 300, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', overflowY: 'auto', touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
        <div style={{ background: '#fff', width: '100%', maxWidth: '980px', minHeight: '100%' }}>

          {/* Barra superior */}
          <div className="no-print" style={{ position: 'sticky', top: 0, zIndex: 20, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid #e8eaed', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <button onClick={handleCerrar} title="Salir de la planilla — si el partido no estaba terminado queda pendiente (se guarda un borrador) para seguir después"
                style={{ padding:'7px 14px', background:'#fff', border:'1px solid #9aa0a6', borderRadius:'8px', cursor:'pointer', color:'#202124', fontSize:'.85rem', fontWeight:'800', minHeight:'36px' }}>
                ‹ Atrás
              </button>
              <span style={{ fontWeight: '600', color: '#202124', fontSize: '.875rem' }}>📋 {partido.home?.name} vs {partido.away?.name}</span>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              {!isOnline && <span style={{ fontSize: '.75rem', color: '#e8710a', background: '#fff3e0', borderRadius: '6px', padding: '4px 10px', fontWeight: '500', border: '1px solid #ffe0b2' }}>📵 Sin internet</span>}
              {isOnline && hayDatosLocales && <span style={{ fontSize: '.75rem', color: '#1e8e3e', background: '#e6f4ea', borderRadius: '6px', padding: '4px 10px', fontWeight: '500', border: '1px solid #ceead6' }}>🔄 Datos locales</span>}
              {mvpId && <span style={{ fontSize: '.75rem', color: '#e8710a', background: '#fff8e1', borderRadius: '6px', padding: '4px 10px', fontWeight: '600', border: '1px solid #ffe082' }}>⭐ MVP: {[...jugadoresLocal, ...jugadoresVisitante].find(j => j.id === mvpId)?.nombre || '...'}</span>}
              <BotonTransferencia partido={partido} torneo={torneo}/>
              <button onClick={() => { if (!informeTipo) setInformeTipo('otro'); setShowInforme({ motivo: 'otro' }) }} style={{ padding: '6px 12px', background: informeGuardado ? '#1e8e3e' : '#7b1fa2', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.78rem', fontWeight: '700' }}>{informeGuardado ? '✓ Informe' : '📝 Informe'}</button>
              <button onClick={() => setShowEspecial('w')} style={{ padding: '6px 12px', background: '#e8710a', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.78rem', fontWeight: '700' }}>🏆 Por W</button>
              <button onClick={() => setShowEspecial('desierto')} style={{ padding: '6px 12px', background: '#5f6368', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.78rem', fontWeight: '700' }}>❌ Desierto</button>
              <button onClick={handleClickGuardar} disabled={guardandoDB || !isOnline}
                style={{ padding: '6px 14px', background: guardandoDB || !isOnline ? '#9aa0a6' : '#1e8e3e', border: 'none', borderRadius: '8px', cursor: guardandoDB || !isOnline ? 'not-allowed' : 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '600' }}>
                {guardandoDB ? 'Guardando...' : !isOnline ? '📵 Sin internet' : '💾 Guardar resultado'}
              </button>
              <button onClick={() => window.print()} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 14px', background: '#1a73e8', border: 'none', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '.8rem', fontWeight: '500' }}><Printer size={13}/> Imprimir</button>
            </div>
          </div>

          {/* Aviso: esta planilla ya estaba cerrada y fue reeditada — queda quién y cuándo */}
          {partido.status === 'finished' && logEdicion.length > 0 && (
            <div className="no-print" style={{ padding: '10px 16px', background: '#fce8e6', borderBottom: '1px solid #fad2cf' }}>
              <div style={{ fontSize: '.75rem', fontWeight: '700', color: '#d93025', marginBottom: '4px' }}>⚠️ Planilla cerrada editada después del cierre:</div>
              {logEdicion.map(l => (
                <div key={l.id} style={{ fontSize: '.72rem', color: '#8c1d18' }}>
                  {l.editor_name} · {new Date(l.edited_at).toLocaleDateString('es-CO',{day:'2-digit',month:'short',year:'numeric'})} {fmtHoraDate(l.edited_at)}
                </div>
              ))}
            </div>
          )}

          {/* Estado del arquero obligatorio — se marca tocando el nombre en la tabla de cada equipo */}
          <div className="no-print" style={{ padding: '10px 16px', background: '#fffde7', borderBottom: '1px solid #ffe082', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '.78rem', fontWeight: '700', color: '#f57f17' }}>🧤 Arquero obligatorio:</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '.72rem', color: '#5f6368', fontWeight: '600' }}>{partido.home?.name}:</span>
              {arqueroLocal
                ? <span style={{ fontSize: '.75rem', color: '#1e8e3e', fontWeight: '700' }}>✓ #{arqueroLocal.numero} {arqueroLocal.name}</span>
                : <span style={{ fontSize: '.72rem', color: '#d93025', fontWeight: '700' }}>⚠️ Sin marcar — toca el nombre en la tabla</span>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '.72rem', color: '#5f6368', fontWeight: '600' }}>{partido.away?.name}:</span>
              {arqueroVis
                ? <span style={{ fontSize: '.75rem', color: '#1e8e3e', fontWeight: '700' }}>✓ #{arqueroVis.numero} {arqueroVis.name}</span>
                : <span style={{ fontSize: '.72rem', color: '#d93025', fontWeight: '700' }}>⚠️ Sin marcar — toca el nombre en la tabla</span>}
            </div>
            {(!arqueroLocal || !arqueroVis) && (
              <span style={{ fontSize: '.7rem', color: '#d93025', fontWeight: '600' }}>No se pueden anotar goles, faltas ni tarjetas del equipo sin arquero marcado</span>
            )}
          </div>

          {numRepetidos.length > 0 && (
            <div className="no-print" style={{ padding: '10px 16px', background: '#fce8e6', borderBottom: '1px solid #f5b5ae', fontSize: '.76rem', color: '#a50e0e', fontWeight: '700', lineHeight: 1.5 }}>
              ⚠️ Número de camiseta repetido — no se podrá guardar así:
              {numRepetidos.map((r, i) => <div key={i} style={{ fontWeight: '600' }}>• {r.equipo}: el #{r.numero} lo tienen {r.nombres.join(' y ')}</div>)}
            </div>
          )}

          {/* Penales */}
          <div className="no-print" style={{ padding: '8px 16px', background: '#f8f9fa', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '.8rem', fontWeight: '600', color: '#202124' }}>
              <input type="checkbox" checked={hubopenales} onChange={e => setHuboPenales(e.target.checked)} style={{ width: '15px', height: '15px', accentColor: '#1a73e8' }}/>
              ⚽ Hubo penales
            </label>
            {hubopenales && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '.75rem', color: '#5f6368' }}>{partido.home?.name}:</span>
                  <input type="number" min="0" value={penalesLocal} onChange={e => setPenalesLocal(e.target.value)} style={{ width: '40px', textAlign: 'center', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 6px', fontSize: '.85rem', fontWeight: '700' }}/>
                </div>
                <span style={{ fontWeight: '700', color: '#5f6368' }}>—</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '.75rem', color: '#5f6368' }}>{partido.away?.name}:</span>
                  <input type="number" min="0" value={penalesVisitante} onChange={e => setPenalesVisitante(e.target.value)} style={{ width: '40px', textAlign: 'center', border: '1px solid #dadce0', borderRadius: '6px', padding: '3px 6px', fontSize: '.85rem', fontWeight: '700' }}/>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <span style={{ fontSize: '.75rem', color: '#5f6368' }}>Ganador:</span>
                  <button onClick={() => setPenalesGanador('local')} style={{ padding: '4px 10px', border: `2px solid ${penalesGanador === 'local' ? '#1e8e3e' : '#dadce0'}`, borderRadius: '6px', cursor: 'pointer', background: penalesGanador === 'local' ? '#e6f4ea' : '#fff', color: penalesGanador === 'local' ? '#1e8e3e' : '#5f6368', fontSize: '.75rem', fontWeight: penalesGanador === 'local' ? '700' : '400' }}>{partido.home?.name}</button>
                  <button onClick={() => setPenalesGanador('visitante')} style={{ padding: '4px 10px', border: `2px solid ${penalesGanador === 'visitante' ? '#1e8e3e' : '#dadce0'}`, borderRadius: '6px', cursor: 'pointer', background: penalesGanador === 'visitante' ? '#e6f4ea' : '#fff', color: penalesGanador === 'visitante' ? '#1e8e3e' : '#5f6368', fontSize: '.75rem', fontWeight: penalesGanador === 'visitante' ? '700' : '400' }}>{partido.away?.name}</button>
                </div>
              </>
            )}
            <div style={{ marginLeft: 'auto', fontSize: '.7rem', color: '#9aa0a6' }}>💡 <b>Doble click</b> para borrar · Goles/faltas: doble click en el último para eliminar, o en la casilla vacía para agregar a mano</div>
          </div>

          <div id="planilla-print" style={{ padding: '10px', fontFamily: 'Arial, sans-serif' }}>
            <div style={{ textAlign: 'center', marginBottom: '4px', borderBottom: '2px solid #000', paddingBottom: '3px' }}>
              <div style={{ fontWeight: '900', fontSize: '12px', letterSpacing: '2px', color: '#111' }}>GOLMEBOL</div>
              <div style={{ fontWeight: '700', fontSize: '9px', color: '#111' }}>PLANILLA OFICIAL DE REGISTRO DE JUEGO</div>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '3px' }}>
              <tbody>
                <tr>
                  <td style={cellL}><b>CAMPEONATO:</b> {torneo?.name||''}</td>
                  <td style={cellL}><b>CATEGORÍA:</b> {torneo?.categoria||''}</td>
                  <td style={cellL}><b>ETAPA:</b> {etapaNombre}</td>
                </tr>
                <tr>
                  <td style={cellL}><b>CIUDAD:</b> {torneo?.city||''}</td>
                  <td style={cellL}><b>FECHA:</b> {fecha}</td>
                  <td style={cellL}><b>CANCHA:</b> {partido.location||''}</td>
                </tr>
                <tr>
                  <td colSpan={3} style={cell}>
                    <b>1°P</b> H.I.:<input value={horaInicio1} onChange={e=>setHoraInicio1(e.target.value)} style={{...inp,width:'34px',display:'inline',borderBottom:'1px solid #000'}}/> H.F.:<input value={horaFin1} onChange={e=>setHoraFin1(e.target.value)} style={{...inp,width:'34px',display:'inline',borderBottom:'1px solid #000'}}/>
                    &nbsp;<b>2°P</b> H.I.:<input value={horaInicio2} onChange={e=>setHoraInicio2(e.target.value)} style={{...inp,width:'34px',display:'inline',borderBottom:'1px solid #000'}}/> H.F.:<input value={horaFin2} onChange={e=>setHoraFin2(e.target.value)} style={{...inp,width:'34px',display:'inline',borderBottom:'1px solid #000'}}/>
                    &nbsp;<b>HORA:</b> {hora}&nbsp;<b>SAQUE INICIAL:</b> <span style={{ fontWeight:'700',color:'#111' }}>{tiroInicial==='local'?partido.home?.name:tiroInicial==='visitante'?partido.away?.name:'—'}</span>
                    {(tiempoP1?.local || tiempoP1?.visitante || tiempoP2?.local || tiempoP2?.visitante) && (() => {
                      const desc = (v) => [v?.local && `${partido.home?.name} (${v.local})`, v?.visitante && `${partido.away?.name} (${v.visitante})`].filter(Boolean).join(', ')
                      const partes = [{ p: '1°P', v: tiempoP1 }, { p: '2°P', v: tiempoP2 }].filter(x => x.v?.local || x.v?.visitante)
                      return <>&nbsp;<b>TIEMPO:</b> <span style={{ fontWeight:'700',color:'#111' }}>{partes.map(x => `${x.p}: ${desc(x.v)}`).join(' · ')}</span></>
                    })()}
                    {hubopenales && penalesGanador && <>&nbsp;<b>PENALES:</b> <span style={{ fontWeight:'700',color:'#1a73e8' }}>{partido.home?.name} {penalesLocal} — {penalesVisitante} {partido.away?.name} · 🏆 {penalesGanador==='local'?partido.home?.name:partido.away?.name}</span></>}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* EQUIPO LOCAL */}
            <div style={{ border: '2px solid #000', marginBottom: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 5px', alignItems: 'center', borderBottom: B, background: colorLocal + '30' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ fontWeight: '900', fontSize: '10px', color: '#111' }}>EQUIPO LOCAL: {partido.home?.name?.toUpperCase()}</div>
                  <label className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '7px', color: '#555' }}>
                    <span>Uniforme:</span>
                    <input type="color" value={colorLocal} onChange={e => setColorLocal(e.target.value)} style={{ width: '22px', height: '14px', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer', padding: '0' }}/>
                  </label>
                </div>
                <div style={{ fontSize: '9px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: '#111', position: 'relative' }} onClick={e => { e.stopPropagation(); setDropdownOpen(dropdownOpen === 'capitan-local' ? null : 'capitan-local') }}>
                    <b>CAPITÁN N°:</b> <span style={{ display: 'inline-block', minWidth: '24px', borderBottom: '1px solid #000', fontWeight: '900', cursor: 'pointer', textAlign: 'center', background: capitanes.local ? '#e6f4ea' : '#fff3cd' }}>{capitanes.local ? `#${capitanes.local}` : '+'}</span>
                    <DropdownCamisetas jugs={jugadoresLocal} dropKey="capitan-local" equipo="local" onSelect={n => { setCapitanes(prev => ({ ...prev, local: n })); setDropdownOpen(null) }}
                      dropdownOpen={dropdownOpen} setDropdownOpen={setDropdownOpen} colorLocal={colorLocal} colorVisitante={colorVisitante} partido={partido}/>
                  </span>
                  <span style={{ color: '#111' }}><b>FIRMA:</b></span>
                  <FirmaSlot label="Capitán Local" firma={firmas.capitanLocal} onFirmar={() => setFirmaModal('principal-capitanLocal')}/>
                </div>
              </div>
              {/* Se invocan como función normal (no como <Componente/>) porque están
                  definidas dentro de este mismo componente y se recrean en cada
                  render (cada segundo, por el cronómetro). Usarlas como JSX hacía
                  que React las desmontara y remontara cada segundo, perdiendo el
                  foco justo cuando alguien estaba escribiendo un número de camiseta
                  o un nombre — por eso "no dejaba escribir" con el cronómetro corriendo. */}
              {TablaJugadores({ jugs: jugadoresLocal, equipo: 'local', goles: golesLocal, colorEquipo: colorLocal })}
              {ParteInferior({ equipo: 'local', jugs: jugadoresLocal, faltasAcum: faltasAcumLocal, cuerpo: cuerpoLocal, setCuerpo: setCuerpoLocal, goles: golesLocal, finalistas: finalistasLocal, setFinalistas: setFinalistasLocal, ingresos: ingresosLocal, setIngresos: setIngresosLocal, colorEquipo: colorLocal })}
            </div>

            {/* EQUIPO VISITANTE */}
            <div style={{ border: '2px solid #000', marginBottom: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 5px', alignItems: 'center', borderBottom: B, background: colorVisitante + '30' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ fontWeight: '900', fontSize: '10px', color: '#111' }}>EQUIPO VISITANTE: {partido.away?.name?.toUpperCase()}</div>
                  <label className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '7px', color: '#555' }}>
                    <span>Uniforme:</span>
                    <input type="color" value={colorVisitante} onChange={e => setColorVisitante(e.target.value)} style={{ width: '22px', height: '14px', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer', padding: '0' }}/>
                  </label>
                </div>
                <div style={{ fontSize: '9px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: '#111', position: 'relative' }} onClick={e => { e.stopPropagation(); setDropdownOpen(dropdownOpen === 'capitan-visitante' ? null : 'capitan-visitante') }}>
                    <b>CAPITÁN N°:</b> <span style={{ display: 'inline-block', minWidth: '24px', borderBottom: '1px solid #000', fontWeight: '900', cursor: 'pointer', textAlign: 'center', background: capitanes.visitante ? '#e6f4ea' : '#fff3cd' }}>{capitanes.visitante ? `#${capitanes.visitante}` : '+'}</span>
                    <DropdownCamisetas jugs={jugadoresVisitante} dropKey="capitan-visitante" equipo="visitante" onSelect={n => { setCapitanes(prev => ({ ...prev, visitante: n })); setDropdownOpen(null) }}
                      dropdownOpen={dropdownOpen} setDropdownOpen={setDropdownOpen} colorLocal={colorLocal} colorVisitante={colorVisitante} partido={partido}/>
                  </span>
                  <span style={{ color: '#111' }}><b>FIRMA:</b></span>
                  <FirmaSlot label="Capitán Visitante" firma={firmas.capitanVisitante} onFirmar={() => setFirmaModal('principal-capitanVisitante')}/>
                </div>
              </div>
              {TablaJugadores({ jugs: jugadoresVisitante, equipo: 'visitante', goles: golesVisitante, colorEquipo: colorVisitante })}
              {ParteInferior({ equipo: 'visitante', jugs: jugadoresVisitante, faltasAcum: faltasAcumVis, cuerpo: cuerpoVis, setCuerpo: setCuerpoVis, goles: golesVisitante, finalistas: finalistasVis, setFinalistas: setFinalistasVis, ingresos: ingresosVis, setIngresos: setIngresosVis, colorEquipo: colorVisitante })}
            </div>

            {/* ÁRBITROS Y RESULTADO */}
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                <tr>
                  <td style={{ ...cellL, width: '30%', position: 'relative' }}>
                    <b>ÁRBITRO 1:</b>
                    <select value={arbitro1} onChange={e => { setArbitro1(e.target.value); setArbitroInput1(e.target.value) }} style={{ ...inpL, width:'140px', display:'inline', borderBottom:'1px solid #000', marginLeft:'3px', background:'transparent' }}>
                          <option value="">-- Seleccionar --</option>
                          {arbitrosReg.map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                          <option value="__otro__">Otro (escribir)</option>
                        </select>
                        {(arbitro1 === '__otro__' || (arbitro1 && !arbitrosReg.find(a => a.name === arbitro1))) && (
                          <input value={arbitroInput1} onChange={e => { setArbitroInput1(e.target.value); setArbitro1(e.target.value) }} placeholder="Nombre árbitro..." style={{ ...inpL, width:'120px', display:'inline', borderBottom:'1px solid #000', marginLeft:'3px' }}/>
                        )}
                    {showSuggest1 && suggestFiltro1.length > 0 && (
                      <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 500, background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,.15)', minWidth: '180px', maxHeight: '120px', overflowY: 'auto' }}>
                        {suggestFiltro1.map((a, i) => <div key={i} onClick={() => { setArbitroInput1(a); setArbitro1(a); setShowSuggest1(false) }} style={{ padding: '5px 10px', cursor: 'pointer', fontSize: '9px', borderBottom: '1px solid #f1f3f4' }} onMouseEnter={e => e.currentTarget.style.background = '#f8f9fa'} onMouseLeave={e => e.currentTarget.style.background = '#fff'}>{a}</div>)}
                      </div>
                    )}
                    <div style={{ display:'flex', alignItems:'center', gap:'4px', marginTop:'3px' }}>
                      <span style={{ fontSize:'8px', color:'#111' }}>FIRMA:</span>
                      <FirmaSlot label="Árbitro 1" firma={firmas.arbitro1} onFirmar={() => setFirmaModal('principal-arbitro1')}/>
                    </div>
                  </td>
                  <td style={{ ...cellL, width: '30%', position: 'relative' }}>
                    <b>ÁRBITRO 2:</b>
                    <select value={arbitro2} onChange={e => { setArbitro2(e.target.value); setArbitroInput2(e.target.value) }} style={{ ...inpL, width:'140px', display:'inline', borderBottom:'1px solid #000', marginLeft:'3px', background:'transparent' }}>
                          <option value="">-- Seleccionar --</option>
                          {arbitrosReg.map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                          <option value="__otro__">Otro (escribir)</option>
                        </select>
                        {(arbitro2 === '__otro__' || (arbitro2 && !arbitrosReg.find(a => a.name === arbitro2))) && (
                          <input value={arbitroInput2} onChange={e => { setArbitroInput2(e.target.value); setArbitro2(e.target.value) }} placeholder="Nombre árbitro..." style={{ ...inpL, width:'120px', display:'inline', borderBottom:'1px solid #000', marginLeft:'3px' }}/>
                        )}
                    {showSuggest2 && suggestFiltro2.length > 0 && (
                      <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 500, background: '#fff', border: '1px solid #dadce0', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,.15)', minWidth: '180px', maxHeight: '120px', overflowY: 'auto' }}>
                        {suggestFiltro2.map((a, i) => <div key={i} onClick={() => { setArbitroInput2(a); setArbitro2(a); setShowSuggest2(false) }} style={{ padding: '5px 10px', cursor: 'pointer', fontSize: '9px', borderBottom: '1px solid #f1f3f4' }} onMouseEnter={e => e.currentTarget.style.background = '#f8f9fa'} onMouseLeave={e => e.currentTarget.style.background = '#fff'}>{a}</div>)}
                      </div>
                    )}
                    <div style={{ display:'flex', alignItems:'center', gap:'4px', marginTop:'3px' }}>
                      <span style={{ fontSize:'8px', color:'#111' }}>FIRMA:</span>
                      <FirmaSlot label="Árbitro 2" firma={firmas.arbitro2} onFirmar={() => setFirmaModal('principal-arbitro2')}/>
                    </div>
                  </td>
                  <td rowSpan={2} style={{ ...cell, textAlign:'center', background:'#f1f3f4', width:'20%' }}>
                    <div style={{ fontSize:'10px', fontWeight:'700', color:'#111' }}>RESULTADO FINAL</div>
                    <div style={{ fontSize:'26px', fontWeight:'900' }}>
                      <span style={{ color:colorLocal }}>{golesLocalTotal}</span>
                      <span style={{ color:'#9aa0a6', margin:'0 4px' }}>—</span>
                      <span style={{ color:colorVisitante }}>{golesVisTotal}</span>
                    </div>
                    {hubopenales && penalesGanador && <div style={{ fontSize:'8px', color:'#1a73e8', fontWeight:'700' }}>Penales: {penalesLocal} — {penalesVisitante}<br/>🏆 {penalesGanador==='local'?partido.home?.name:partido.away?.name}</div>}
                    <div style={{ fontSize:'8px', color:'#5f6368' }}>{partido.home?.name} vs {partido.away?.name}</div>
                    {hayGolesSinAutor && <div style={{ fontSize:'8px', color:'#b06000', fontWeight:'700', marginTop:'3px', lineHeight:1.3 }}>Marcador cargado sin goleadores. Se conserva así al guardar.</div>}
                    {mvpId && <div style={{ marginTop:'4px', fontSize:'8px', color:'#e8710a', fontWeight:'700' }}>⭐ MVP: {[...jugadoresLocal, ...jugadoresVisitante].find(j => j.id === mvpId)?.nombre || ''}</div>}
                  </td>
                </tr>
                <tr>
                  <td style={cellL}>
                    <b>ANOTADOR:</b>
                    <select value={arbitrosReg.find(a=>a.name===anotador)?.id||'__texto__'} onChange={e=>{
                      if(e.target.value==='__texto__') return
                      if(e.target.value==='__libre__') { setAnotador(''); return }
                      const arb=arbitrosReg.find(a=>a.id===e.target.value); if(arb) setAnotador(arb.name)
                    }} style={{...inpL,width:'90px',display:'inline',borderBottom:'1px solid #000',background:'transparent'}}>
                      <option value="__texto__">{anotador||'Seleccionar...'}</option>
                      <option value="__libre__">✏️ Escribir nombre</option>
                      {arbitrosReg.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                    {(!anotador||!arbitrosReg.find(a=>a.name===anotador))&&<input value={anotador} onChange={e=>setAnotador(e.target.value)} style={{...inpL,width:'80px',display:'inline',borderBottom:'1px solid #000',marginLeft:'2px'}} placeholder="Nombre..."/>}
                    <div style={{ display:'flex', alignItems:'center', gap:'4px', marginTop:'3px' }}>
                      <span style={{ fontSize:'8px', color:'#111' }}>FIRMA:</span>
                      <FirmaSlot label="Anonotador" firma={firmas.anotador} onFirmar={() => setFirmaModal('principal-anotador')}/>
                    </div>
                  </td>
                  <td style={cellL}>
                    <b>CRONÓMETRO:</b> <input value={cronometroNombre} onChange={e=>setCronometroNombre(e.target.value)} style={{...inpL,width:'80px',display:'inline',borderBottom:'1px solid #000'}}/><br/>
                    <b>OBS:</b> <input value={observaciones} onChange={e=>setObservaciones(e.target.value)} style={{...inpL,borderBottom:'1px solid #000'}}/>
                  </td>
                </tr>
              </tbody>
            </table>
            <div style={{ textAlign:'right', fontSize:'7px', color:'#9aa0a6', marginTop:'3px' }}>GOLMEBOL — {new Date().toLocaleDateString('es-CO')}</div>
          </div>
        </div>
      </div>
    </>
  )
}
