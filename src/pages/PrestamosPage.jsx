import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  hoyCol, sumarDias, pesos, fechaLarga, fechaCorta, esDiaCobro, esFestivo, esDomingo,
  siguienteDiaCobro, estadoPrestamo, diasCobroLista,
} from '../lib/prestamosCalc'

// ─────────────────────────────────────────────────────────────────────────────
// golmebol.com/lorena — Cuaderno digital de préstamos
// Solo se entra con correo y contraseña (y el correo debe estar autorizado en prest_admins).
// Cada día se ve la "planilla del día": quién pagó, quién falta y quién está atrasado.
// ─────────────────────────────────────────────────────────────────────────────

const C = {
  fondo: '#f4f1fa', card: '#ffffff', borde: '#e4ddf3', morado: '#5b3fa8', morado2: '#7c5cd6', moradoSuave: '#efe9fb',
  texto: '#1d1530', texto2: '#5d5574', muted: '#8f88a3',
  verde: '#18a058', verdeSuave: '#e3f6ec', rojo: '#d93a3a', rojoSuave: '#fde8e8', ambar: '#c97a00', ambarSuave: '#fff3dc',
}
const ESTADOS = {
  atrasado: { color: C.rojo, fondo: C.rojoSuave, txt: 'Atrasado' },
  pendiente: { color: C.ambar, fondo: C.ambarSuave, txt: 'Falta hoy' },
  aldia: { color: C.verde, fondo: C.verdeSuave, txt: 'Al día' },
  pagado: { color: C.morado, fondo: C.moradoSuave, txt: 'Terminó de pagar' },
  espera: { color: C.texto2, fondo: '#eeeeee', txt: 'Aún no empieza' },
  anulado: { color: C.muted, fondo: '#eeeeee', txt: 'Anulado' },
}
const soloNumero = v => Number(String(v).replace(/[^\d]/g, '')) || 0
const conPuntos = v => { const n = soloNumero(v); return n ? n.toLocaleString('es-CO') : '' }

const caja = { background: C.card, border: `1px solid ${C.borde}`, borderRadius: 18, boxShadow: '0 6px 18px rgba(60,30,120,.06)' }
const input = { width: '100%', height: 52, borderRadius: 14, border: `1.5px solid ${C.borde}`, padding: '0 14px', fontSize: '1.08rem', color: C.texto, background: '#fff', outline: 'none', boxSizing: 'border-box' }
const etiqueta = { display: 'block', fontWeight: 800, fontSize: '.92rem', color: C.texto2, margin: '14px 0 6px' }
const btn = (fondo, color = '#fff') => ({ height: 52, borderRadius: 14, border: 'none', background: fondo, color, fontWeight: 800, fontSize: '1.05rem', cursor: 'pointer', padding: '0 18px' })

// ═══════════════════════ Entrada con correo y contraseña ═══════════════════════
function Entrar({ onListo }) {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [ver, setVer] = useState(false)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  async function entrar(e) {
    e.preventDefault()
    setError(''); setCargando(true)
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password: clave })
    setCargando(false)
    if (err) { setError('Correo o contraseña incorrectos.'); return }
    onListo()
  }
  return (
    <div style={{ minHeight: '100vh', background: C.fondo, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
      <form onSubmit={entrar} style={{ ...caja, width: '100%', maxWidth: 400, padding: '28px 22px' }}>
        <div style={{ width: 58, height: 58, borderRadius: 18, background: C.morado, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem', fontWeight: 900 }}>$</div>
        <h1 style={{ margin: '16px 0 4px', fontSize: '1.7rem', color: C.texto }}>Préstamos</h1>
        <div style={{ color: C.texto2 }}>Entra con tu correo y contraseña.</div>
        <label style={etiqueta}>Correo</label>
        <input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} style={input} placeholder="tucorreo@gmail.com"/>
        <label style={etiqueta}>Contraseña</label>
        <div style={{ position: 'relative' }}>
          <input type={ver ? 'text' : 'password'} autoComplete="current-password" required value={clave} onChange={e => setClave(e.target.value)} style={{ ...input, paddingRight: 86 }}/>
          <button type="button" onClick={() => setVer(v => !v)} style={{ position: 'absolute', right: 8, top: 8, height: 36, borderRadius: 10, border: 'none', background: C.moradoSuave, color: C.morado, fontWeight: 800, padding: '0 12px', cursor: 'pointer' }}>{ver ? 'Ocultar' : 'Ver'}</button>
        </div>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={cargando} style={{ ...btn(C.morado), width: '100%', marginTop: 20, opacity: cargando ? .6 : 1 }}>{cargando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  )
}

// ═══════════════════════ Ventana (modal) sencilla ═══════════════════════
function Ventana({ titulo, onCerrar, children }) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(20,10,40,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto', background: C.fondo, borderRadius: '24px 24px 0 0', padding: '18px 18px calc(24px + env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: '1.35rem', color: C.texto, flex: 1 }}>{titulo}</h2>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ width: 44, height: 44, borderRadius: 14, border: 'none', background: '#fff', color: C.texto, fontSize: '1.4rem', fontWeight: 800, cursor: 'pointer' }}>×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ═══════════════════════ Nuevo préstamo ═══════════════════════
function NuevoPrestamo({ clientes, deudaDe, onCerrar, onGuardado, onRenovar }) {
  const hoy = hoyCol()
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [monto, setMonto] = useState('')
  const [pct, setPct] = useState('32')
  const [cuota, setCuota] = useState('')
  const [fechaP, setFechaP] = useState(hoy)
  const [inicio, setInicio] = useState(siguienteDiaCobro(hoy))
  const [nota, setNota] = useState('')
  const [yaPago, setYaPago] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const antiguo = fechaP < hoy

  const existente = clientes.find(c => c.nombre.trim().toLowerCase() === nombre.trim().toLowerCase())
  const m = soloNumero(monto), q = soloNumero(cuota), pc = Number(pct) || 0
  const total = Math.round(m * (1 + pc / 100))
  const dias = q ? Math.ceil(total / q) : 0
  let fin = null
  if (dias) { let d = esDiaCobro(inicio) ? inicio : siguienteDiaCobro(inicio); for (let i = 1; i < dias; i++) d = siguienteDiaCobro(d); fin = d }

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (!nombre.trim()) return setError('Escribe el nombre del cliente.')
    if (!m) return setError('Escribe cuánto le prestaste.')
    if (!q) return setError('Escribe la cuota diaria acordada.')
    setGuardando(true)
    let clienteId = existente?.id
    if (!clienteId) {
      const { data, error: err } = await supabase.from('prest_clientes').insert({ nombre: nombre.trim(), telefono: telefono.trim() || null }).select('id').single()
      if (err) { setGuardando(false); return setError('No se pudo guardar el cliente. Intenta otra vez.') }
      clienteId = data.id
    }
    const { data: nuevo, error: err2 } = await supabase.from('prest_prestamos').insert({
      cliente_id: clienteId, monto: m, interes_pct: pc, cuota_diaria: q, fecha_prestamo: fechaP, fecha_inicio: inicio, nota: nota.trim() || null,
    }).select('id').single()
    if (err2) { setGuardando(false); return setError('No se pudo guardar el préstamo. Intenta otra vez.') }
    // Cliente antiguo: lo que ya había pagado antes de pasarlo a la app queda como un solo pago de ayer
    const previo = soloNumero(yaPago)
    if (antiguo && previo > 0 && nuevo?.id) {
      const ayer = sumarDias(hoy, -1)
      await supabase.from('prest_pagos').insert({
        prestamo_id: nuevo.id, fecha: ayer < fechaP ? fechaP : ayer, valor: Math.min(previo, total),
        medios: [{ medio: 'anterior', valor: Math.min(previo, total) }], nota: 'Pagado antes de pasarlo a la app',
      })
    }
    setGuardando(false)
    onGuardado()
  }

  return (
    <Ventana titulo="Nuevo préstamo" onCerrar={onCerrar}>
      <form onSubmit={guardar}>
        <label style={etiqueta}>1. Cliente</label>
        <input list="prest-clientes" value={nombre} onChange={e => setNombre(e.target.value)} style={input} placeholder="Nombre del cliente"/>
        <datalist id="prest-clientes">{clientes.map(c => <option key={c.id} value={c.nombre}/>)}</datalist>
        {nombre.trim() && <div style={{ marginTop: 6, fontSize: '.88rem', fontWeight: 700, color: existente ? C.verde : C.morado }}>{existente ? 'Cliente que ya existe' : 'Cliente nuevo'}</div>}
        {existente && deudaDe(existente.id) && (
          <div style={{ marginTop: 10, padding: 12, borderRadius: 14, background: C.ambarSuave, color: C.ambar, fontWeight: 700 }}>
            Todavía debe {pesos(deudaDe(existente.id).saldo)}. Si le vas a prestar otra vez, haz una renovación: se descuenta lo que debe y le entregas el resto.
            <button type="button" onClick={() => onRenovar(deudaDe(existente.id).prestamo.id)} style={{ ...btn(C.morado), width: '100%', height: 44, marginTop: 8, fontSize: '.98rem' }}>🔄 Hacer renovación</button>
          </div>
        )}
        {!existente && nombre.trim() && (<>
          <label style={etiqueta}>Celular (opcional)</label>
          <input inputMode="tel" value={telefono} onChange={e => setTelefono(e.target.value)} style={input}/>
        </>)}

        <label style={etiqueta}>2. ¿Cuánto le prestaste?</label>
        <input inputMode="numeric" value={conPuntos(monto)} onChange={e => setMonto(e.target.value)} style={{ ...input, fontSize: '1.3rem', fontWeight: 800 }} placeholder="100.000"/>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={etiqueta}>Interés %</label>
            <input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value.replace(/[^\d.]/g, ''))} style={input}/>
          </div>
          <div>
            <label style={etiqueta}>3. Cuota diaria</label>
            <input inputMode="numeric" value={conPuntos(cuota)} onChange={e => setCuota(e.target.value)} style={{ ...input, fontWeight: 800 }} placeholder="5.000"/>
          </div>
        </div>
        <PlazoChips total={total} onCuota={setCuota}/>

        {m > 0 && (
          <div style={{ ...caja, marginTop: 14, padding: 14, display: 'grid', gap: 6 }}>
            <Fila t="Prestado" v={pesos(m)}/>
            <Fila t={`Interés (${pc}%)`} v={pesos(total - m)}/>
            <Fila t="Total a pagar" v={pesos(total)} fuerte/>
            {q > 0 && <Fila t="Termina de pagar en" v={`${dias} días de cobro`}/>}
            {fin && <Fila t="Fecha aproximada" v={fechaLarga(fin)}/>}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={etiqueta}>Fecha del préstamo</label>
            <input type="date" value={fechaP} onChange={e => { setFechaP(e.target.value); if (e.target.value) setInicio(siguienteDiaCobro(e.target.value)) }} style={input}/>
          </div>
          <div>
            <label style={etiqueta}>Primer día de cobro</label>
            <input type="date" value={inicio} onChange={e => setInicio(e.target.value)} style={input}/>
          </div>
        </div>
        {antiguo && (
          <div style={{ ...caja, marginTop: 14, padding: 14, borderColor: C.morado2 }}>
            <div style={{ fontWeight: 900, color: C.morado }}>Cliente antiguo</div>
            <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 4 }}>
              Si ya te había pagado antes de pasarlo a la app, escribe el total que te ha pagado hasta hoy. Así no sale como atrasado.
              (También puedes dejarlo en 0 y registrar cada pago viejo con su fecha y hora.)
            </div>
            <label style={etiqueta}>Lo que ya te ha pagado</label>
            <input inputMode="numeric" value={conPuntos(yaPago)} onChange={e => setYaPago(e.target.value)} style={{ ...input, fontWeight: 800 }} placeholder="0"/>
            {m > 0 && soloNumero(yaPago) > 0 && <div style={{ marginTop: 6, fontWeight: 800, color: C.morado }}>Le faltaría: {pesos(Math.max(0, total - soloNumero(yaPago)))}</div>}
          </div>
        )}
        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input}/>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.morado), width: '100%', marginTop: 18, opacity: guardando ? .6 : 1 }}>{guardando ? 'Guardando…' : 'Guardar préstamo'}</button>
      </form>
    </Ventana>
  )
}

// ═══════════════════════ Plazo: sugerir la cuota según los días ═══════════════════════
function PlazoChips({ total, onCuota }) {
  if (!total) return null
  return (
    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
      {[30, 33].map(d => {
        const q = Math.ceil(total / d / 100) * 100
        return <button key={d} type="button" onClick={() => onCuota(String(q))} style={{ height: 34, borderRadius: 10, border: 'none', background: C.moradoSuave, color: C.morado, fontWeight: 800, padding: '0 10px', cursor: 'pointer', fontSize: '.85rem' }}>{d} días · {pesos(q)}</button>
      })}
    </div>
  )
}

// ═══════════════════════ Renovación ═══════════════════════
// Presta un valor nuevo: de ahí se descuenta lo que todavía debe (el préstamo viejo queda pagado)
// y se le entrega el resto. El préstamo nuevo empieza a contar los días otra vez desde cero.
function VentanaRenovar({ prestamo, cliente, saldo, onCerrar, onGuardado }) {
  const hoy = hoyCol()
  const [monto, setMonto] = useState('')
  const [pct, setPct] = useState(String(Number(prestamo.interes_pct) || 32))
  const [cuota, setCuota] = useState('')
  const [inicio, setInicio] = useState(siguienteDiaCobro(hoy))
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const m = soloNumero(monto), q = soloNumero(cuota), pc = Number(pct) || 0
  const total = Math.round(m * (1 + pc / 100))
  const entrega = m - saldo
  const dias = q ? Math.ceil(total / q) : 0
  let fin = null
  if (dias) { let d = esDiaCobro(inicio) ? inicio : siguienteDiaCobro(inicio); for (let i = 1; i < dias; i++) d = siguienteDiaCobro(d); fin = d }

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (!m) return setError('Escribe el valor del nuevo préstamo.')
    if (m < saldo) return setError(`El nuevo préstamo tiene que ser de al menos ${pesos(saldo)} (lo que todavía debe).`)
    if (!q) return setError('Escribe la cuota diaria.')
    if (!window.confirm(`Renovar a ${cliente?.nombre}:\n\nNuevo préstamo ${pesos(m)}\nSe descuenta lo que debe ${pesos(saldo)}\nLe entregas ${pesos(entrega)}\n\n¿Confirmar?`)) return
    setGuardando(true)
    const { data, error: err } = await supabase.rpc('prest_renovar', { p_anterior: prestamo.id, p_monto: m, p_interes: pc, p_cuota: q, p_inicio: inicio, p_nota: nota.trim() || null })
    setGuardando(false)
    if (err) return setError(err.message?.includes('mayor') ? `El nuevo préstamo tiene que ser mayor a lo que debe.` : 'No se pudo renovar. Intenta otra vez.')
    onGuardado(data, entrega)
  }

  return (
    <Ventana titulo={`🔄 Renovar · ${cliente?.nombre || ''}`} onCerrar={onCerrar}>
      <div style={{ ...caja, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: saldo ? C.rojo : C.borde }}>
        <span style={{ color: C.texto2, fontWeight: 700 }}>Todavía debe</span>
        <span style={{ fontWeight: 900, fontSize: '1.4rem', color: saldo ? C.rojo : C.verde }}>{pesos(saldo)}</span>
      </div>
      <form onSubmit={guardar}>
        <label style={etiqueta}>1. ¿De cuánto es el nuevo préstamo?</label>
        <input inputMode="numeric" autoFocus value={conPuntos(monto)} onChange={e => setMonto(e.target.value)} style={{ ...input, fontSize: '1.3rem', fontWeight: 800 }} placeholder="200.000"/>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={etiqueta}>Interés %</label>
            <input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value.replace(/[^\d.]/g, ''))} style={input}/>
          </div>
          <div>
            <label style={etiqueta}>2. Cuota diaria</label>
            <input inputMode="numeric" value={conPuntos(cuota)} onChange={e => setCuota(e.target.value)} style={{ ...input, fontWeight: 800 }} placeholder="8.000"/>
          </div>
        </div>
        <PlazoChips total={total} onCuota={setCuota}/>

        {m > 0 && (
          <div style={{ ...caja, marginTop: 14, padding: 14, display: 'grid', gap: 6 }}>
            <Fila t="Nuevo préstamo" v={pesos(m)}/>
            <Fila t="Se descuenta lo que debe" v={`− ${pesos(saldo)}`} color={C.rojo}/>
            <div style={{ borderTop: `1px dashed ${C.borde}`, margin: '4px 0' }}/>
            <Fila t="Le entregas" v={pesos(Math.max(0, entrega))} fuerte color={entrega >= 0 ? C.verde : C.rojo}/>
            <div style={{ borderTop: `1px dashed ${C.borde}`, margin: '4px 0' }}/>
            <Fila t={`Interés (${pc}%) sobre ${pesos(m)}`} v={pesos(total - m)}/>
            <Fila t="Total a pagar (empieza de cero)" v={pesos(total)} fuerte/>
            {q > 0 && <Fila t="Paga en" v={`${dias} días de cobro`}/>}
            {fin && <Fila t="Termina aprox." v={fechaLarga(fin)}/>}
          </div>
        )}

        <label style={etiqueta}>Primer día de cobro</label>
        <input type="date" value={inicio} onChange={e => setInicio(e.target.value)} style={input}/>
        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input}/>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.morado), width: '100%', marginTop: 18, opacity: guardando ? .6 : 1 }}>{guardando ? 'Renovando…' : 'Renovar préstamo'}</button>
      </form>
    </Ventana>
  )
}

function Fila({ t, v, fuerte, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: fuerte ? '1.12rem' : '1rem' }}>
      <span style={{ color: C.texto2 }}>{t}</span>
      <span style={{ fontWeight: fuerte ? 900 : 700, color: color || C.texto, textAlign: 'right' }}>{v}</span>
    </div>
  )
}

// ═══════════════════════ Medios de pago ═══════════════════════
const MEDIOS = [
  { k: 'efectivo', t: 'Efectivo', color: '#18a058', icono: '💵' },
  { k: 'nequi', t: 'Nequi', color: '#d6006f', icono: '📱' },
  { k: 'daviplata', t: 'Daviplata', color: '#e3001b', icono: '📲' },
  { k: 'llave', t: 'Llave', color: '#1f5bd6', icono: '🔑' },
]
const MEDIO_TXT = { efectivo: 'Efectivo', nequi: 'Nequi', daviplata: 'Daviplata', llave: 'Llave', anterior: 'Pagado antes', renovacion: 'Renovación' }
const horaAhora = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit' })
function horaBonita(h) {
  if (!h) return ''
  const [hh, mm] = String(h).split(':').map(Number)
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'a. m.' : 'p. m.'}`
}
const textoMedios = medios => (medios || []).filter(m => Number(m.valor) > 0).map(m => `${MEDIO_TXT[m.medio] || m.medio} ${pesos(m.valor)}`).join(' · ')

// ═══════════════════════ Registrar / editar un pago ═══════════════════════
// Se escoge el día y la hora en que pagó (sirve para pasar pagos viejos) y cómo pagó.
// Se puede dividir: parte en efectivo, parte en Nequi, etc.
function VentanaPago({ prestamo, cliente, fecha, pago, onCerrar, onGuardado }) {
  const inicial = () => {
    const m = Object.fromEntries(MEDIOS.map(x => [x.k, '']))
    if (pago) {
      const lista = pago.medios?.length ? pago.medios : [{ medio: 'efectivo', valor: pago.valor }]
      lista.forEach(x => { if (m[x.medio] !== undefined) m[x.medio] = String(x.valor); else m.efectivo = String(soloNumero(m.efectivo) + Number(x.valor)) })
    }
    return m
  }
  const [montos, setMontos] = useState(inicial)
  const [dia, setDia] = useState(pago ? pago.fecha : fecha)
  const [hora, setHora] = useState(pago ? (pago.hora || '').slice(0, 5) : (fecha === hoyCol() ? horaAhora() : ''))
  const [nota, setNota] = useState(pago?.nota || '')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const total = MEDIOS.reduce((s, x) => s + soloNumero(montos[x.k]), 0)
  const poner = (k, v) => setMontos(m => ({ ...m, [k]: v }))
  const usados = MEDIOS.filter(x => soloNumero(montos[x.k]) > 0)

  async function guardar(e) {
    e.preventDefault()
    if (!total) return setError('Escribe cuánto pagó en al menos un medio.')
    if (!dia) return setError('Escoge el día en que pagó.')
    setGuardando(true)
    const fila = {
      valor: total, fecha: dia, hora: hora || null, nota: nota.trim() || null,
      medios: MEDIOS.filter(x => soloNumero(montos[x.k]) > 0).map(x => ({ medio: x.k, valor: soloNumero(montos[x.k]) })),
    }
    const { error: err } = pago
      ? await supabase.from('prest_pagos').update(fila).eq('id', pago.id)
      : await supabase.from('prest_pagos').insert({ ...fila, prestamo_id: prestamo.id })
    setGuardando(false)
    if (err) return setError('No se pudo guardar. Intenta otra vez.')
    onGuardado()
  }
  async function borrar() {
    if (!window.confirm(`¿Borrar el pago de ${pesos(pago.valor)} del ${fechaLarga(pago.fecha)}?`)) return
    setGuardando(true)
    const { error: err } = await supabase.from('prest_pagos').delete().eq('id', pago.id)
    setGuardando(false)
    if (err) return setError('No se pudo borrar.')
    onGuardado()
  }
  return (
    <Ventana titulo={pago ? 'Corregir pago' : 'Registrar pago'} onCerrar={onCerrar}>
      <div style={{ color: C.texto2, fontWeight: 700 }}>{cliente?.nombre} · cuota {pesos(prestamo.cuota_diaria)}</div>
      <form onSubmit={guardar}>
        <label style={etiqueta}>1. ¿Qué día y a qué hora pagó?</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
          <input type="date" value={dia} max={hoyCol()} onChange={e => setDia(e.target.value)} style={input}/>
          <input type="time" value={hora} onChange={e => setHora(e.target.value)} style={input}/>
        </div>
        <div style={{ color: C.muted, fontSize: '.82rem', marginTop: 4 }}>Si es un pago viejo, pon la fecha y la hora en que te pagó.</div>

        <label style={etiqueta}>2. ¿Cómo pagó? (puedes dividirlo)</label>
        <div style={{ display: 'grid', gap: 8 }}>
          {MEDIOS.map(x => {
            const v = montos[x.k]
            const activo = soloNumero(v) > 0
            return (
              <div key={x.k} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fff', border: `1.5px solid ${activo ? x.color : C.borde}`, borderRadius: 14, padding: '6px 6px 6px 12px' }}>
                <span style={{ fontSize: '1.3rem' }}>{x.icono}</span>
                <span style={{ fontWeight: 800, color: activo ? x.color : C.texto, width: 84 }}>{x.t}</span>
                <input inputMode="numeric" value={conPuntos(v)} onChange={e => poner(x.k, e.target.value)} placeholder="0"
                  style={{ ...input, height: 46, flex: 1, minWidth: 0, fontWeight: 800, textAlign: 'right', border: 'none', background: C.fondo }}/>
                <button type="button" onClick={() => setMontos({ ...Object.fromEntries(MEDIOS.map(m => [m.k, ''])), [x.k]: String(prestamo.cuota_diaria) })}
                  style={{ height: 46, borderRadius: 12, border: 'none', background: C.moradoSuave, color: C.morado, fontWeight: 800, padding: '0 10px', cursor: 'pointer', fontSize: '.85rem', whiteSpace: 'nowrap' }}>Cuota</button>
              </div>
            )
          })}
        </div>

        <div style={{ ...caja, marginTop: 12, padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ color: C.texto2, fontWeight: 700 }}>Total del pago{usados.length > 1 ? ` (${usados.length} medios)` : ''}</span>
          <span style={{ fontWeight: 900, fontSize: '1.4rem', color: C.verde }}>{pesos(total)}</span>
        </div>

        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input} placeholder="Ej: lo dejó con el hijo"/>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.verde), width: '100%', marginTop: 18, opacity: guardando ? .6 : 1 }}>{guardando ? 'Guardando…' : pago ? 'Guardar cambio' : `Guardar pago de ${pesos(total)}`}</button>
        {pago && <button type="button" onClick={borrar} disabled={guardando} style={{ ...btn('#fff', C.rojo), width: '100%', marginTop: 10, border: `1.5px solid ${C.rojo}` }}>Borrar este pago</button>}
      </form>
    </Ventana>
  )
}

// ═══════════════════════ Pago rápido: un toque = cuota en ese medio ═══════════════════════
function PagoRapido({ prestamo, cliente, fecha, onCerrar, onGuardado, onDividir }) {
  const [guardando, setGuardando] = useState(null)
  const [error, setError] = useState('')
  const esHoy = fecha === hoyCol()
  async function pagar(medio) {
    setGuardando(medio); setError('')
    const fila = { prestamo_id: prestamo.id, fecha, hora: esHoy ? horaAhora() : null, valor: Number(prestamo.cuota_diaria), medios: [{ medio, valor: Number(prestamo.cuota_diaria) }] }
    const { data, error: err } = await supabase.from('prest_pagos').insert(fila).select('id').single()
    setGuardando(null)
    if (err) return setError('No se pudo guardar. Intenta otra vez.')
    onGuardado(data?.id, medio)
  }
  return (
    <Ventana titulo={`¿Cómo pagó ${cliente?.nombre?.split(' ')[0] || ''}?`} onCerrar={onCerrar}>
      <div style={{ ...caja, padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: C.texto2, fontWeight: 700 }}>Cuota · {esHoy ? `hoy ${horaBonita(horaAhora())}` : fechaLarga(fecha)}</span>
        <span style={{ fontWeight: 900, fontSize: '1.4rem', color: C.verde }}>{pesos(prestamo.cuota_diaria)}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
        {MEDIOS.map(x => (
          <button key={x.k} type="button" disabled={!!guardando} onClick={() => pagar(x.k)}
            style={{ height: 76, borderRadius: 16, border: `2px solid ${x.color}`, background: '#fff', color: x.color, fontWeight: 900, fontSize: '1.15rem', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, opacity: guardando && guardando !== x.k ? .45 : 1 }}>
            <span style={{ fontSize: '1.4rem' }}>{x.icono}</span>{guardando === x.k ? 'Guardando…' : x.t}
          </button>
        ))}
      </div>
      {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
      <button type="button" onClick={onDividir} style={{ ...btn(C.moradoSuave, C.morado), width: '100%', marginTop: 12 }}>Otro valor, otra fecha o dividir el pago</button>
    </Ventana>
  )
}

// ═══════════════════════ Detalle de un préstamo (pagos, días e historial) ═══════════════════════
function textoCambio(h) {
  const a = h.antes, d = h.despues
  if (h.tabla === 'prest_pagos') {
    const cuando = x => `${fechaCorta(x?.fecha)}${x?.hora ? ' ' + horaBonita(x.hora) : ''}`
    if (h.accion === 'crear') return `Pago de ${pesos(d?.valor)} (${cuando(d)})${d?.medios?.length ? ' · ' + textoMedios(d.medios) : ''}`
    if (h.accion === 'borrar') return `Borró el pago de ${pesos(a?.valor)} (${cuando(a)})`
    const cambios = []
    if (Number(a?.valor) !== Number(d?.valor)) cambios.push(`${pesos(a?.valor)} → ${pesos(d?.valor)}`)
    if (a?.fecha !== d?.fecha || a?.hora !== d?.hora) cambios.push(`${cuando(a)} → ${cuando(d)}`)
    if (JSON.stringify(a?.medios || []) !== JSON.stringify(d?.medios || [])) cambios.push(`medio: ${textoMedios(d?.medios) || '—'}`)
    return `Corrigió un pago: ${cambios.join(' · ') || 'nota'}`
  }
  if (h.accion === 'crear') return `Préstamo de ${pesos(d?.monto)} · cuota ${pesos(d?.cuota_diaria)}`
  const cambios = []
  if (a?.cuota_diaria !== d?.cuota_diaria) cambios.push(`cuota ${pesos(a?.cuota_diaria)} → ${pesos(d?.cuota_diaria)}`)
  if (a?.monto !== d?.monto) cambios.push(`préstamo ${pesos(a?.monto)} → ${pesos(d?.monto)}`)
  if (a?.estado !== d?.estado) cambios.push(`estado: ${a?.estado} → ${d?.estado}`)
  if (a?.fecha_inicio !== d?.fecha_inicio) cambios.push(`inicio ${fechaCorta(a?.fecha_inicio)} → ${fechaCorta(d?.fecha_inicio)}`)
  if (a?.nota !== d?.nota) cambios.push('nota')
  return `Préstamo: ${cambios.join(' · ') || 'editado'}`
}

function Detalle({ prestamo, cliente, pagos, fecha, onCerrar, onPago, onCambio, onRenovar }) {
  const e = estadoPrestamo(prestamo, pagos, fecha)
  const [historial, setHistorial] = useState(null)
  const [editando, setEditando] = useState(false)
  const [cuota, setCuota] = useState(String(prestamo.cuota_diaria))
  const [nota, setNota] = useState(prestamo.nota || '')
  const [inicio, setInicio] = useState(prestamo.fecha_inicio)
  const [guardando, setGuardando] = useState(false)
  const [borrando, setBorrando] = useState(null)

  useEffect(() => {
    let vivo = true
    supabase.from('prest_historial').select('*').eq('prestamo_id', prestamo.id).order('fecha', { ascending: false }).limit(80)
      .then(({ data }) => { if (vivo) setHistorial(data || []) })
    return () => { vivo = false }
  }, [prestamo.id, pagos.length])

  // Días de cobro: verde si con lo pagado ya alcanza ese día, rojo si no
  const dias = diasCobroLista(prestamo.fecha_inicio, fecha)
  const pagadoTotal = e.pagado
  const ordenados = [...pagos].sort((a, b) => (b.fecha + (b.hora || '') + b.created_at).localeCompare(a.fecha + (a.hora || '') + a.created_at))
  const porMedio = {}
  pagos.forEach(p => (p.medios?.length ? p.medios : [{ medio: 'efectivo', valor: p.valor }]).forEach(m => { porMedio[m.medio] = (porMedio[m.medio] || 0) + Number(m.valor) }))

  async function guardarCambios() {
    setGuardando(true)
    await supabase.from('prest_prestamos').update({ cuota_diaria: soloNumero(cuota) || prestamo.cuota_diaria, nota: nota.trim() || null, fecha_inicio: inicio || prestamo.fecha_inicio }).eq('id', prestamo.id)
    setGuardando(false); setEditando(false); onCambio()
  }
  async function borrarPago(p) {
    if (!window.confirm(`¿Borrar el pago de ${pesos(p.valor)} del ${fechaLarga(p.fecha)}${p.hora ? ' a las ' + horaBonita(p.hora) : ''}?`)) return
    setBorrando(p.id)
    await supabase.from('prest_pagos').delete().eq('id', p.id)
    setBorrando(null); onCambio()
  }
  async function anular() {
    if (!window.confirm('¿Anular este préstamo? Ya no saldrá en la planilla. Queda en el historial.')) return
    await supabase.from('prest_prestamos').update({ estado: 'anulado' }).eq('id', prestamo.id)
    onCambio(); onCerrar()
  }

  return (
    <Ventana titulo={cliente?.nombre || 'Préstamo'} onCerrar={onCerrar}>
      <Chip tipo={e.tipo} e={e}/>
      <div style={{ ...caja, padding: 14, marginTop: 12, display: 'grid', gap: 6 }}>
        {prestamo.renovacion_de && (
          <div style={{ padding: '8px 10px', borderRadius: 12, background: C.moradoSuave, color: C.morado, fontWeight: 700, fontSize: '.9rem' }}>
            🔄 Renovación: se descontaron {pesos(Number(prestamo.monto) - Number(prestamo.entregado ?? prestamo.monto))} que debía y le entregaste {pesos(prestamo.entregado ?? prestamo.monto)}
          </div>
        )}
        <Fila t="Prestado" v={`${pesos(prestamo.monto)} · ${fechaCorta(prestamo.fecha_prestamo)}`}/>
        <Fila t={`Interés (${Number(prestamo.interes_pct)}%)`} v={pesos(e.interes)}/>
        <Fila t="Total a pagar" v={pesos(e.total)}/>
        <Fila t="Cuota diaria" v={pesos(e.cuota)}/>
        <Fila t="Ya pagó" v={pesos(e.pagado)} color={C.verde}/>
        <Fila t="Le falta" v={pesos(e.saldo)} fuerte color={e.saldo ? C.morado : C.verde}/>
        {e.fin && <Fila t="Termina aprox." v={fechaLarga(e.fin)}/>}
        <Barra pagado={e.pagado} total={e.total}/>
      </div>

      {prestamo.estado !== 'anulado' && (
        <div style={{ display: 'grid', gridTemplateColumns: e.saldo > 0 ? '1fr 1fr' : '1fr', gap: 8, marginTop: 12 }}>
          {e.saldo > 0 && <button type="button" onClick={onPago} style={btn(C.verde)}>+ Registrar pago</button>}
          <button type="button" onClick={onRenovar} style={btn(C.morado)}>🔄 Renovar</button>
        </div>
      )}

      <h3 style={{ margin: '20px 0 4px', color: C.texto }}>Historial de pagos ({pagos.length})</h3>
      {Object.keys(porMedio).length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {Object.entries(porMedio).map(([m, v]) => <span key={m} style={{ padding: '4px 10px', borderRadius: 999, background: '#fff', border: `1px solid ${C.borde}`, fontSize: '.82rem', fontWeight: 800, color: C.texto2 }}>{MEDIO_TXT[m] || m}: {pesos(v)}</span>)}
        </div>
      )}
      <div style={{ display: 'grid', gap: 8 }}>
        {ordenados.length === 0 && <span style={{ color: C.muted }}>Sin pagos todavía.</span>}
        {ordenados.map(p => (
          <div key={p.id} style={{ ...caja, padding: '12px 14px', opacity: borrando === p.id ? .4 : 1 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, color: C.texto }}>{fechaLarga(p.fecha).replace(/^./, l => l.toUpperCase())}</div>
                <div style={{ color: C.texto2, fontSize: '.88rem', marginTop: 2 }}>{p.hora ? horaBonita(p.hora) : 'Sin hora'} · {textoMedios(p.medios) || `Efectivo ${pesos(p.valor)}`}</div>
                {p.nota && <div style={{ color: C.muted, fontSize: '.85rem', marginTop: 2 }}>{p.nota}</div>}
              </div>
              <div style={{ fontWeight: 900, color: C.verde, fontSize: '1.15rem' }}>{pesos(p.valor)}</div>
            </div>
            {p.medios?.some(m => m.medio === 'renovacion') ? (
              <div style={{ marginTop: 8, color: C.morado, fontWeight: 700, fontSize: '.85rem' }}>🔄 Se pagó con la renovación (no es plata recibida)</div>
            ) : (
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button type="button" onClick={() => onPago(p)} style={{ ...btn(C.moradoSuave, C.morado), height: 40, fontSize: '.9rem', flex: 1 }}>Corregir</button>
              <button type="button" onClick={() => borrarPago(p)} disabled={!!borrando} style={{ ...btn('#fff', C.rojo), height: 40, fontSize: '.9rem', flex: 1, border: `1.5px solid ${C.rojo}` }}>🗑 Borrar</button>
            </div>
            )}
          </div>
        ))}
      </div>

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Días de cobro</h3>
      <div style={{ color: C.muted, fontSize: '.85rem', marginBottom: 8 }}>Verde: ese día quedó cubierto · Rojo: no alcanzó. (No cuentan domingos ni festivos.)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {dias.length === 0 && <span style={{ color: C.muted }}>Todavía no empieza a cobrar ({fechaLarga(prestamo.fecha_inicio)}).</span>}
        {dias.map((d, i) => {
          const ok = pagadoTotal >= Math.min(e.total, e.cuota * (i + 1))
          return <span key={d} style={{ padding: '6px 9px', borderRadius: 10, fontSize: '.85rem', fontWeight: 800, background: ok ? C.verdeSuave : C.rojoSuave, color: ok ? C.verde : C.rojo }}>{fechaCorta(d)}</span>
        })}
      </div>

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Datos del préstamo</h3>
      {!editando ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setEditando(true)} style={btn(C.moradoSuave, C.morado)}>Cambiar cuota, fecha o nota</button>
          {prestamo.estado !== 'anulado' && <button type="button" onClick={anular} style={{ ...btn('#fff', C.rojo), border: `1.5px solid ${C.rojo}` }}>Anular préstamo</button>}
        </div>
      ) : (
        <div style={{ ...caja, padding: 14 }}>
          <label style={{ ...etiqueta, marginTop: 0 }}>Cuota diaria</label>
          <input inputMode="numeric" value={conPuntos(cuota)} onChange={ev => setCuota(ev.target.value)} style={input}/>
          <label style={etiqueta}>Primer día de cobro</label>
          <input type="date" value={inicio} onChange={ev => setInicio(ev.target.value)} style={input}/>
          <label style={etiqueta}>Nota</label>
          <input value={nota} onChange={ev => setNota(ev.target.value)} style={input}/>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" onClick={guardarCambios} disabled={guardando} style={{ ...btn(C.morado), flex: 1 }}>Guardar</button>
            <button type="button" onClick={() => setEditando(false)} style={btn('#fff', C.texto)}>Cancelar</button>
          </div>
        </div>
      )}

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Historial de cambios</h3>
      <div style={{ display: 'grid', gap: 4 }}>
        {historial === null && <span style={{ color: C.muted }}>Cargando…</span>}
        {historial?.map(h => (
          <div key={h.id} style={{ padding: '8px 0', borderBottom: `1px solid ${C.borde}` }}>
            <div style={{ fontWeight: 700, color: C.texto }}>{textoCambio(h)}</div>
            <div style={{ color: C.muted, fontSize: '.8rem' }}>{new Date(h.fecha).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' })} · {h.usuario}</div>
          </div>
        ))}
      </div>
    </Ventana>
  )
}

function Barra({ pagado, total }) {
  const p = total ? Math.min(100, (pagado / total) * 100) : 0
  return (
    <div style={{ height: 10, borderRadius: 99, background: C.moradoSuave, overflow: 'hidden', marginTop: 4 }}>
      <div style={{ width: `${p}%`, height: '100%', background: `linear-gradient(90deg, ${C.morado2}, ${C.verde})`, borderRadius: 99 }}/>
    </div>
  )
}

function Chip({ tipo, e }) {
  const s = ESTADOS[tipo]
  let txt = s.txt
  if (tipo === 'atrasado') txt = `Debe ${e.diasAtraso} ${e.diasAtraso === 1 ? 'día' : 'días'} · ${pesos(e.atraso)}`
  if (tipo === 'pendiente') txt = `Falta la cuota de hoy · ${pesos(e.faltaHoy)}`
  if (tipo === 'aldia' && e.adelanto > 0) txt = `Al día · adelantado ${pesos(e.adelanto)}`
  return <span style={{ display: 'inline-block', padding: '6px 12px', borderRadius: 999, background: s.fondo, color: s.color, fontWeight: 900, fontSize: '.92rem' }}>{txt}</span>
}

// ═══════════════════════ Página ═══════════════════════
export default function PrestamosPage() {
  const [sesion, setSesion] = useState(undefined) // undefined = cargando
  const [acceso, setAcceso] = useState(null)
  const [clientes, setClientes] = useState([])
  const [prestamos, setPrestamos] = useState([])
  const [pagos, setPagos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [fecha, setFecha] = useState(hoyCol())
  const [filtro, setFiltro] = useState('todos')
  const [buscar, setBuscar] = useState('')
  const [verNuevo, setVerNuevo] = useState(false)
  const [detalleId, setDetalleId] = useState(null)
  const [pagoAbierto, setPagoAbierto] = useState(null) // { prestamoId, pago? }
  const [rapidoId, setRapidoId] = useState(null)
  const [renovarId, setRenovarId] = useState(null)
  const [deshacer, setDeshacer] = useState(null) // { id, texto }

  useEffect(() => {
    document.title = 'Préstamos'
    supabase.auth.getSession().then(({ data }) => setSesion(data.session || null))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_ev, s) => setSesion(s || null))
    return () => subscription.unsubscribe()
  }, [])

  const emailSesion = sesion?.user?.email || null
  useEffect(() => {
    if (!emailSesion) return
    let vivo = true
    supabase.rpc('prest_es_admin').then(({ data }) => { if (vivo) setAcceso({ email: emailSesion, ok: !!data }) })
    return () => { vivo = false }
  }, [emailSesion])
  const tieneAcceso = acceso && acceso.email === emailSesion ? acceso.ok : null

  const cargar = useCallback(async () => {
    const [c, p, g] = await Promise.all([
      supabase.from('prest_clientes').select('*').order('nombre'),
      supabase.from('prest_prestamos').select('*').neq('estado', 'anulado').order('created_at'),
      supabase.from('prest_pagos').select('*').order('fecha'),
    ])
    setClientes(c.data || []); setPrestamos(p.data || []); setPagos(g.data || [])
    setCargando(false)
  }, [])
  useEffect(() => {
    if (!tieneAcceso) return
    Promise.resolve().then(cargar)
  }, [tieneAcceso, cargar])

  const porCliente = useMemo(() => Object.fromEntries(clientes.map(c => [c.id, c])), [clientes])
  const pagosDe = useMemo(() => {
    const m = {}
    pagos.forEach(p => { (m[p.prestamo_id] ||= []).push(p) })
    return m
  }, [pagos])

  const deudaDe = useCallback(clienteId => {
    const hoy = hoyCol()
    const activos = prestamos.filter(p => p.cliente_id === clienteId && p.estado === 'activo')
      .map(p => ({ prestamo: p, saldo: estadoPrestamo(p, pagosDe[p.id] || [], hoy).saldo }))
      .filter(x => x.saldo > 0)
    return activos[activos.length - 1] || null
  }, [prestamos, pagosDe])

  // Préstamos que salen en la planilla del día elegido
  const filas = useMemo(() => prestamos
    .filter(p => p.fecha_prestamo <= fecha)
    .map(p => ({ p, c: porCliente[p.cliente_id], e: estadoPrestamo(p, pagosDe[p.id] || [], fecha) }))
    // los que terminaron de pagar antes de ese día no salen (salvo que paguen ese día)
    .filter(f => f.e.tipo !== 'pagado' || f.e.pagadoDia > 0 || filtro === 'pagados'),
  [prestamos, porCliente, pagosDe, fecha, filtro])

  const resumen = useMemo(() => {
    const r = { atrasados: 0, deudaAtraso: 0, pendientes: 0, faltaHoy: 0, cobradoDia: 0, pagaronDia: 0, prestadoActivo: 0, porCobrar: 0 }
    filas.forEach(({ e, p }) => {
      if (e.tipo === 'atrasado') { r.atrasados++; r.deudaAtraso += e.atraso }
      if (e.faltaHoy > 0) { r.pendientes++; r.faltaHoy += e.faltaHoy }
      if (e.pagadoDia > 0) { r.pagaronDia++; r.cobradoDia += e.pagadoDia }
      if (e.saldo > 0) { r.prestadoActivo += Number(p.monto); r.porCobrar += e.saldo }
    })
    return r
  }, [filas])

  const ORDEN = { atrasado: 0, pendiente: 1, aldia: 2, espera: 3, pagado: 4 }
  const visibles = filas
    .filter(f => filtro === 'todos' || (filtro === 'atrasados' && f.e.tipo === 'atrasado') || (filtro === 'pendientes' && f.e.faltaHoy > 0) || (filtro === 'aldia' && f.e.tipo === 'aldia') || (filtro === 'pagados' && f.e.tipo === 'pagado') || (filtro === 'pagaron' && f.e.pagadoDia > 0))
    .filter(f => !buscar.trim() || (f.c?.nombre || '').toLowerCase().includes(buscar.trim().toLowerCase()))
    .sort((a, b) => (ORDEN[a.e.tipo] - ORDEN[b.e.tipo]) || (b.e.atraso - a.e.atraso) || (a.c?.nombre || '').localeCompare(b.c?.nombre || ''))

  useEffect(() => {
    if (!deshacer) return
    const t = setTimeout(() => setDeshacer(null), 12000)
    return () => clearTimeout(t)
  }, [deshacer])
  async function deshacerPago() {
    const d = deshacer
    setDeshacer(null)
    if (!d?.id) return
    await supabase.from('prest_pagos').delete().eq('id', d.id)
    cargar()
  }

  if (sesion === undefined) return <div style={{ minHeight: '100vh', background: C.fondo }}/>
  if (!sesion) return <Entrar onListo={() => {}}/>
  if (tieneAcceso === null) return <div style={{ minHeight: '100vh', background: C.fondo, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted }}>Cargando…</div>
  if (tieneAcceso === false) {
    return (
      <div style={{ minHeight: '100vh', background: C.fondo, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
        <div style={{ ...caja, maxWidth: 400, padding: 24, textAlign: 'center' }}>
          <h2 style={{ marginTop: 0, color: C.texto }}>Esta cuenta no tiene acceso</h2>
          <div style={{ color: C.texto2 }}>{sesion.user?.email}</div>
          <button type="button" onClick={() => supabase.auth.signOut()} style={{ ...btn(C.morado), width: '100%', marginTop: 18 }}>Entrar con otra cuenta</button>
        </div>
      </div>
    )
  }

  const esHoy = fecha === hoyCol()
  const noCobra = !esDiaCobro(fecha)
  const detalle = detalleId && prestamos.find(p => p.id === detalleId)
  const prestamoPago = pagoAbierto && prestamos.find(p => p.id === pagoAbierto.prestamoId)

  return (
    <div style={{ minHeight: '100vh', background: C.fondo, color: C.texto, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", paddingBottom: 110 }}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '0 14px' }}>
        {/* Encabezado */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 0 10px' }}>
          <div style={{ width: 44, height: 44, borderRadius: 14, background: C.morado, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem', fontWeight: 900 }}>$</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 900, fontSize: '1.35rem' }}>Préstamos</div>
            <div style={{ color: C.muted, fontSize: '.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sesion.user?.email}</div>
          </div>
          <button type="button" onClick={() => supabase.auth.signOut()} style={{ ...btn('#fff', C.texto2), height: 42, border: `1px solid ${C.borde}`, fontSize: '.9rem' }}>Salir</button>
        </div>

        {/* Día de la planilla */}
        <div style={{ ...caja, padding: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" aria-label="Día anterior" onClick={() => setFecha(sumarDias(fecha, -1))} style={{ ...btn(C.moradoSuave, C.morado), width: 48, padding: 0, fontSize: '1.4rem' }}>‹</button>
          <label style={{ flex: 1, textAlign: 'center', position: 'relative', cursor: 'pointer' }}>
            <div style={{ fontSize: '.78rem', fontWeight: 800, color: C.morado, letterSpacing: '.08em' }}>{esHoy ? 'PLANILLA DE HOY' : 'PLANILLA DEL DÍA'}</div>
            <div style={{ fontWeight: 900, fontSize: '1.12rem' }}>{fechaLarga(fecha).replace(/^./, l => l.toUpperCase())}</div>
            <input type="date" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}/>
          </label>
          <button type="button" aria-label="Día siguiente" onClick={() => setFecha(sumarDias(fecha, 1))} style={{ ...btn(C.moradoSuave, C.morado), width: 48, padding: 0, fontSize: '1.4rem' }}>›</button>
        </div>
        {!esHoy && <button type="button" onClick={() => setFecha(hoyCol())} style={{ ...btn('transparent', C.morado), height: 36, fontSize: '.92rem', marginTop: 4 }}>Volver a hoy</button>}
        {noCobra && (
          <div style={{ marginTop: 10, padding: '10px 14px', borderRadius: 14, background: C.moradoSuave, color: C.morado, fontWeight: 700 }}>
            {esDomingo(fecha) ? 'Domingo' : esFestivo(fecha) ? 'Festivo' : ''}: este día no se cobra cuota ni cuenta como atraso.
          </div>
        )}

        {/* Avisos */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 12 }}>
          <Aviso activo={filtro === 'atrasados'} onClick={() => setFiltro(filtro === 'atrasados' ? 'todos' : 'atrasados')} color={C.rojo} fondo={C.rojoSuave} num={resumen.atrasados} txt="Atrasados" valor={pesos(resumen.deudaAtraso)}/>
          <Aviso activo={filtro === 'pendientes'} onClick={() => setFiltro(filtro === 'pendientes' ? 'todos' : 'pendientes')} color={C.ambar} fondo={C.ambarSuave} num={resumen.pendientes} txt={esHoy ? 'Faltan hoy' : 'Faltaron'} valor={pesos(resumen.faltaHoy)}/>
          <Aviso activo={filtro === 'pagaron'} onClick={() => setFiltro(filtro === 'pagaron' ? 'todos' : 'pagaron')} color={C.verde} fondo={C.verdeSuave} num={resumen.pagaronDia} txt="Pagaron" valor={pesos(resumen.cobradoDia)}/>
        </div>
        <div style={{ ...caja, marginTop: 8, padding: '12px 14px', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: C.texto2 }}>Prestado activo <b style={{ color: C.texto }}>{pesos(resumen.prestadoActivo)}</b></span>
          <span style={{ color: C.texto2 }}>Por cobrar <b style={{ color: C.morado }}>{pesos(resumen.porCobrar)}</b></span>
        </div>

        {/* Buscar y filtros */}
        <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar cliente…" style={{ ...input, marginTop: 12 }}/>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginTop: 8, paddingBottom: 4 }}>
          {[['todos', 'Todos'], ['atrasados', 'Atrasados'], ['pendientes', 'Faltan'], ['aldia', 'Al día'], ['pagaron', 'Pagaron'], ['pagados', 'Terminaron']].map(([k, t]) => (
            <button key={k} type="button" onClick={() => setFiltro(k)} style={{ flexShrink: 0, height: 38, padding: '0 14px', borderRadius: 999, border: `1.5px solid ${filtro === k ? C.morado : C.borde}`, background: filtro === k ? C.morado : '#fff', color: filtro === k ? '#fff' : C.texto2, fontWeight: 800, cursor: 'pointer' }}>{t}</button>
          ))}
        </div>

        {/* Planilla */}
        <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
          {cargando && <div style={{ color: C.muted, textAlign: 'center', padding: 30 }}>Cargando…</div>}
          {!cargando && visibles.length === 0 && (
            <div style={{ ...caja, padding: 24, textAlign: 'center', color: C.texto2 }}>
              {prestamos.length === 0 ? 'Todavía no hay préstamos. Toca "Nuevo préstamo" para empezar.' : 'No hay clientes en esta lista.'}
            </div>
          )}
          {visibles.map(({ p, c, e }) => (
            <div key={p.id} style={{ ...caja, padding: 14, borderLeft: `6px solid ${ESTADOS[e.tipo].color}` }}>
              <button type="button" onClick={() => setDetalleId(p.id)} style={{ all: 'unset', display: 'block', width: '100%', cursor: 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 900, fontSize: '1.15rem', lineHeight: 1.15 }}>{c?.nombre || 'Cliente'}{p.renovacion_de && <span style={{ marginLeft: 8, verticalAlign: 'middle', padding: '2px 8px', borderRadius: 999, background: C.moradoSuave, color: C.morado, fontSize: '.72rem', fontWeight: 900 }}>🔄 RENOVÓ</span>}</div>
                    <div style={{ marginTop: 6 }}><Chip tipo={e.tipo} e={e}/></div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '.75rem', color: C.muted, fontWeight: 800 }}>LE FALTA</div>
                    <div style={{ fontWeight: 900, fontSize: '1.2rem', color: C.morado }}>{pesos(e.saldo)}</div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 10, fontSize: '.82rem' }}>
                  <Dato t="Prestó" v={pesos(p.monto)}/>
                  <Dato t={`Interés ${Number(p.interes_pct)}%`} v={pesos(e.interes)}/>
                  <Dato t="Total" v={pesos(e.total)}/>
                  <Dato t="Cuota" v={pesos(e.cuota)}/>
                </div>
                <Barra pagado={e.pagado} total={e.total}/>
              </button>
              {e.saldo > 0 && (
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  {e.pagadoDia > 0 ? (
                    <div style={{ flex: 1, height: 48, borderRadius: 14, background: C.verdeSuave, color: C.verde, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✓ Pagó {pesos(e.pagadoDia)}</div>
                  ) : (
                    <button type="button" disabled={fecha < p.fecha_inicio || fecha > hoyCol()} onClick={() => setRapidoId(p.id)} style={{ ...btn(C.verde), flex: 1, height: 48, opacity: fecha < p.fecha_inicio || fecha > hoyCol() ? .5 : 1 }}>{`Pagó ${pesos(p.cuota_diaria)}`}</button>
                  )}
                  <button type="button" onClick={() => setPagoAbierto({ prestamoId: p.id })} style={{ ...btn(C.moradoSuave, C.morado), height: 48, fontSize: '.95rem' }}>Otro valor</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Botón fijo: nuevo préstamo */}
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '10px 14px calc(12px + env(safe-area-inset-bottom))', background: 'linear-gradient(180deg, rgba(244,241,250,0), rgba(244,241,250,.96) 35%)' }}>
        <button type="button" onClick={() => setVerNuevo(true)} style={{ ...btn(C.morado), width: '100%', maxWidth: 640, margin: '0 auto', display: 'block', height: 56, fontSize: '1.12rem', boxShadow: '0 10px 26px rgba(91,63,168,.35)' }}>+ Nuevo préstamo</button>
      </div>

      {rapidoId && prestamos.find(p => p.id === rapidoId) && (() => {
        const pr = prestamos.find(p => p.id === rapidoId)
        return (
          <PagoRapido prestamo={pr} cliente={porCliente[pr.cliente_id]} fecha={fecha} onCerrar={() => setRapidoId(null)}
            onDividir={() => { setRapidoId(null); setPagoAbierto({ prestamoId: pr.id }) }}
            onGuardado={(id, medio) => { setRapidoId(null); setDeshacer({ id, texto: `${porCliente[pr.cliente_id]?.nombre?.split(' ')[0] || 'Pago'}: ${pesos(pr.cuota_diaria)} en ${MEDIO_TXT[medio]}` }); cargar() }}/>
        )
      })()}

      {/* Aviso para deshacer un pago hecho por error */}
      {deshacer && (
        <div style={{ position: 'fixed', left: 14, right: 14, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 60, maxWidth: 612, margin: '0 auto', background: C.texto, color: '#fff', borderRadius: 16, padding: '10px 10px 10px 16px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 12px 30px rgba(0,0,0,.3)' }}>
          <span style={{ flex: 1, fontWeight: 700 }}>✓ {deshacer.texto}</span>
          {deshacer.id ? <button type="button" onClick={deshacerPago} style={{ ...btn('#fff', C.rojo), height: 42, fontSize: '.95rem' }}>Deshacer</button>
            : <button type="button" onClick={() => setDeshacer(null)} style={{ ...btn('transparent', '#fff'), height: 42, fontSize: '.95rem' }}>OK</button>}
        </div>
      )}

      {verNuevo && <NuevoPrestamo clientes={clientes} deudaDe={deudaDe} onCerrar={() => setVerNuevo(false)} onGuardado={() => { setVerNuevo(false); cargar() }}
        onRenovar={id => { setVerNuevo(false); setRenovarId(id) }}/>}
      {renovarId && prestamos.find(p => p.id === renovarId) && (() => {
        const pr = prestamos.find(p => p.id === renovarId)
        const saldo = estadoPrestamo(pr, pagosDe[pr.id] || [], hoyCol()).saldo
        return (
          <VentanaRenovar prestamo={pr} cliente={porCliente[pr.cliente_id]} saldo={saldo} onCerrar={() => setRenovarId(null)}
            onGuardado={async (nuevoId, entrega) => {
              setRenovarId(null); setDetalleId(null)
              await cargar()
              setDeshacer({ id: null, texto: `Renovado. Le entregas ${pesos(Math.max(0, entrega))}` })
              if (nuevoId) setDetalleId(nuevoId)
            }}/>
        )
      })()}
      {detalle && !pagoAbierto && !renovarId && (
        <Detalle prestamo={detalle} cliente={porCliente[detalle.cliente_id]} pagos={pagosDe[detalle.id] || []} fecha={fecha}
          onCerrar={() => setDetalleId(null)} onCambio={cargar}
          onPago={pago => setPagoAbierto({ prestamoId: detalle.id, pago: pago?.id ? pago : null })}
          onRenovar={() => setRenovarId(detalle.id)}/>
      )}
      {prestamoPago && (
        <VentanaPago prestamo={prestamoPago} cliente={porCliente[prestamoPago.cliente_id]} fecha={fecha} pago={pagoAbierto.pago}
          onCerrar={() => setPagoAbierto(null)} onGuardado={() => { setPagoAbierto(null); cargar() }}/>
      )}
    </div>
  )
}

function Aviso({ activo, onClick, color, fondo, num, txt, valor }) {
  return (
    <button type="button" onClick={onClick} style={{ border: `2px solid ${activo ? color : 'transparent'}`, background: fondo, borderRadius: 16, padding: '10px 6px', cursor: 'pointer', textAlign: 'center' }}>
      <div style={{ fontWeight: 900, fontSize: '1.7rem', color, lineHeight: 1 }}>{num}</div>
      <div style={{ fontWeight: 800, color, fontSize: '.85rem', marginTop: 4 }}>{txt}</div>
      <div style={{ fontWeight: 700, color: C.texto2, fontSize: '.78rem', marginTop: 2 }}>{valor}</div>
    </button>
  )
}

function Dato({ t, v }) {
  return (
    <div style={{ background: C.fondo, borderRadius: 10, padding: '6px 6px', textAlign: 'center' }}>
      <div style={{ color: C.muted, fontWeight: 700, fontSize: '.72rem' }}>{t}</div>
      <div style={{ fontWeight: 800, color: C.texto }}>{v}</div>
    </div>
  )
}
