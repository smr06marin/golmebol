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
function NuevoPrestamo({ clientes, onCerrar, onGuardado }) {
  const hoy = hoyCol()
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [monto, setMonto] = useState('')
  const [pct, setPct] = useState('32')
  const [cuota, setCuota] = useState('')
  const [fechaP, setFechaP] = useState(hoy)
  const [inicio, setInicio] = useState(siguienteDiaCobro(hoy))
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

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
    const { error: err2 } = await supabase.from('prest_prestamos').insert({
      cliente_id: clienteId, monto: m, interes_pct: pc, cuota_diaria: q, fecha_prestamo: fechaP, fecha_inicio: inicio, nota: nota.trim() || null,
    })
    setGuardando(false)
    if (err2) return setError('No se pudo guardar el préstamo. Intenta otra vez.')
    onGuardado()
  }

  return (
    <Ventana titulo="Nuevo préstamo" onCerrar={onCerrar}>
      <form onSubmit={guardar}>
        <label style={etiqueta}>1. Cliente</label>
        <input list="prest-clientes" value={nombre} onChange={e => setNombre(e.target.value)} style={input} placeholder="Nombre del cliente"/>
        <datalist id="prest-clientes">{clientes.map(c => <option key={c.id} value={c.nombre}/>)}</datalist>
        {nombre.trim() && <div style={{ marginTop: 6, fontSize: '.88rem', fontWeight: 700, color: existente ? C.verde : C.morado }}>{existente ? 'Cliente que ya existe' : 'Cliente nuevo'}</div>}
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
        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input}/>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.morado), width: '100%', marginTop: 18, opacity: guardando ? .6 : 1 }}>{guardando ? 'Guardando…' : 'Guardar préstamo'}</button>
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

// ═══════════════════════ Registrar / editar un pago ═══════════════════════
function VentanaPago({ prestamo, cliente, fecha, pago, onCerrar, onGuardado }) {
  const [valor, setValor] = useState(pago ? String(pago.valor) : String(prestamo.cuota_diaria))
  const [dia, setDia] = useState(pago ? pago.fecha : fecha)
  const [nota, setNota] = useState(pago?.nota || '')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  async function guardar(e) {
    e.preventDefault()
    const v = soloNumero(valor)
    if (!v) return setError('Escribe el valor que pagó.')
    setGuardando(true)
    const fila = { valor: v, fecha: dia, nota: nota.trim() || null }
    const { error: err } = pago
      ? await supabase.from('prest_pagos').update(fila).eq('id', pago.id)
      : await supabase.from('prest_pagos').insert({ ...fila, prestamo_id: prestamo.id })
    setGuardando(false)
    if (err) return setError('No se pudo guardar. Intenta otra vez.')
    onGuardado()
  }
  async function borrar() {
    if (!window.confirm(`¿Borrar el pago de ${pesos(pago.valor)} del ${fechaLarga(pago.fecha)}? Queda guardado en el historial.`)) return
    setGuardando(true)
    const { error: err } = await supabase.from('prest_pagos').delete().eq('id', pago.id)
    setGuardando(false)
    if (err) return setError('No se pudo borrar.')
    onGuardado()
  }
  return (
    <Ventana titulo={pago ? 'Corregir pago' : 'Registrar pago'} onCerrar={onCerrar}>
      <div style={{ color: C.texto2, fontWeight: 700 }}>{cliente?.nombre}</div>
      <form onSubmit={guardar}>
        <label style={etiqueta}>Valor que pagó</label>
        <input inputMode="numeric" autoFocus value={conPuntos(valor)} onChange={e => setValor(e.target.value)} style={{ ...input, fontSize: '1.4rem', fontWeight: 900 }}/>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {[1, 2, 3].map(n => (
            <button key={n} type="button" onClick={() => setValor(String(prestamo.cuota_diaria * n))} style={{ ...btn(C.moradoSuave, C.morado), height: 40, fontSize: '.95rem' }}>{n === 1 ? 'Cuota' : `${n} cuotas`} · {pesos(prestamo.cuota_diaria * n)}</button>
          ))}
        </div>
        <label style={etiqueta}>Día del pago</label>
        <input type="date" value={dia} onChange={e => setDia(e.target.value)} style={input}/>
        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input}/>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.verde), width: '100%', marginTop: 18, opacity: guardando ? .6 : 1 }}>{guardando ? 'Guardando…' : pago ? 'Guardar cambio' : 'Guardar pago'}</button>
        {pago && <button type="button" onClick={borrar} disabled={guardando} style={{ ...btn('#fff', C.rojo), width: '100%', marginTop: 10, border: `1.5px solid ${C.rojo}` }}>Borrar este pago</button>}
      </form>
    </Ventana>
  )
}

// ═══════════════════════ Detalle de un préstamo (pagos, días e historial) ═══════════════════════
function textoCambio(h) {
  const a = h.antes, d = h.despues
  if (h.tabla === 'prest_pagos') {
    if (h.accion === 'crear') return `Pago de ${pesos(d?.valor)} (${fechaCorta(d?.fecha)})`
    if (h.accion === 'borrar') return `Borró el pago de ${pesos(a?.valor)} (${fechaCorta(a?.fecha)})`
    const cambios = []
    if (a?.valor !== d?.valor) cambios.push(`${pesos(a?.valor)} → ${pesos(d?.valor)}`)
    if (a?.fecha !== d?.fecha) cambios.push(`${fechaCorta(a?.fecha)} → ${fechaCorta(d?.fecha)}`)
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

function Detalle({ prestamo, cliente, pagos, fecha, onCerrar, onPago, onCambio }) {
  const e = estadoPrestamo(prestamo, pagos, fecha)
  const [historial, setHistorial] = useState(null)
  const [editando, setEditando] = useState(false)
  const [cuota, setCuota] = useState(String(prestamo.cuota_diaria))
  const [nota, setNota] = useState(prestamo.nota || '')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vivo = true
    supabase.from('prest_historial').select('*').eq('prestamo_id', prestamo.id).order('fecha', { ascending: false }).limit(80)
      .then(({ data }) => { if (vivo) setHistorial(data || []) })
    return () => { vivo = false }
  }, [prestamo.id, pagos.length])

  // Días de cobro: verde si con lo pagado ya alcanza ese día, rojo si no
  const dias = diasCobroLista(prestamo.fecha_inicio, fecha)
  const pagadoTotal = e.pagado
  const ordenados = [...pagos].sort((a, b) => (b.fecha + b.created_at).localeCompare(a.fecha + a.created_at))

  async function guardarCambios() {
    setGuardando(true)
    await supabase.from('prest_prestamos').update({ cuota_diaria: soloNumero(cuota) || prestamo.cuota_diaria, nota: nota.trim() || null }).eq('id', prestamo.id)
    setGuardando(false); setEditando(false); onCambio()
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
        <button type="button" onClick={onPago} style={{ ...btn(C.verde), width: '100%', marginTop: 12 }}>+ Registrar pago</button>
      )}

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Días de cobro</h3>
      <div style={{ color: C.muted, fontSize: '.85rem', marginBottom: 8 }}>Verde: ese día quedó cubierto · Rojo: no alcanzó. (No cuentan domingos ni festivos.)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {dias.length === 0 && <span style={{ color: C.muted }}>Todavía no empieza a cobrar ({fechaLarga(prestamo.fecha_inicio)}).</span>}
        {dias.map((d, i) => {
          const ok = pagadoTotal >= Math.min(e.total, e.cuota * (i + 1))
          return <span key={d} style={{ padding: '6px 9px', borderRadius: 10, fontSize: '.85rem', fontWeight: 800, background: ok ? C.verdeSuave : C.rojoSuave, color: ok ? C.verde : C.rojo }}>{fechaCorta(d)}</span>
        })}
      </div>

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Pagos ({pagos.length})</h3>
      <div style={{ display: 'grid', gap: 6 }}>
        {ordenados.length === 0 && <span style={{ color: C.muted }}>Sin pagos todavía.</span>}
        {ordenados.map(p => (
          <button key={p.id} type="button" onClick={() => onPago(p)} style={{ ...caja, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 800, color: C.texto }}>{fechaLarga(p.fecha)}</span>
              {p.nota && <span style={{ display: 'block', color: C.muted, fontSize: '.85rem' }}>{p.nota}</span>}
            </span>
            <span style={{ fontWeight: 900, color: C.verde, fontSize: '1.08rem' }}>{pesos(p.valor)}</span>
            <span style={{ color: C.morado, fontWeight: 800, fontSize: '.85rem' }}>Corregir</span>
          </button>
        ))}
      </div>

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Datos del préstamo</h3>
      {!editando ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setEditando(true)} style={btn(C.moradoSuave, C.morado)}>Cambiar cuota o nota</button>
          {prestamo.estado !== 'anulado' && <button type="button" onClick={anular} style={{ ...btn('#fff', C.rojo), border: `1.5px solid ${C.rojo}` }}>Anular préstamo</button>}
        </div>
      ) : (
        <div style={{ ...caja, padding: 14 }}>
          <label style={{ ...etiqueta, marginTop: 0 }}>Cuota diaria</label>
          <input inputMode="numeric" value={conPuntos(cuota)} onChange={ev => setCuota(ev.target.value)} style={input}/>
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
  const [guardandoId, setGuardandoId] = useState(null)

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

  async function pagoRapido(p) {
    setGuardandoId(p.id)
    await supabase.from('prest_pagos').insert({ prestamo_id: p.id, fecha, valor: p.cuota_diaria })
    await cargar()
    setGuardandoId(null)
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
                    <div style={{ fontWeight: 900, fontSize: '1.15rem', lineHeight: 1.15 }}>{c?.nombre || 'Cliente'}</div>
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
                    <button type="button" disabled={guardandoId === p.id || fecha < p.fecha_inicio} onClick={() => pagoRapido(p)} style={{ ...btn(C.verde), flex: 1, height: 48, opacity: guardandoId === p.id || fecha < p.fecha_inicio ? .5 : 1 }}>{guardandoId === p.id ? 'Guardando…' : `Pagó ${pesos(p.cuota_diaria)}`}</button>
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

      {verNuevo && <NuevoPrestamo clientes={clientes} onCerrar={() => setVerNuevo(false)} onGuardado={() => { setVerNuevo(false); cargar() }}/>}
      {detalle && !pagoAbierto && (
        <Detalle prestamo={detalle} cliente={porCliente[detalle.cliente_id]} pagos={pagosDe[detalle.id] || []} fecha={fecha}
          onCerrar={() => setDetalleId(null)} onCambio={cargar}
          onPago={pago => setPagoAbierto({ prestamoId: detalle.id, pago: pago?.id ? pago : null })}/>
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
