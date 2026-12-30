import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { descargarPdfDelDia } from '../lib/prestamosPdf'
import { horarioCobro, telefonoWa, linkWhatsApp, mensajeCobro, cuotasVencidas, mensajeRecibo } from '../lib/prestamosCobro'
import {
  hoyCol, sumarDias, pesos, fechaLarga, fechaCorta, esDiaCobro, esFestivo, esDomingo,
  siguienteDiaCobro, estadoPrestamo, fechaFinEstimada, moraPendiente, sumarMeses, proximoDiaSemana, usaDiaFijo, textoFrecuencia, DIAS_SEMANA, DIAS_PLURAL, FRECUENCIAS, frecuenciaDe, sugerencia, cronograma,
} from '../lib/prestamosCalc'

// ─────────────────────────────────────────────────────────────────────────────
// golmebol.com/jugador/prestamos — Cuaderno digital de préstamos
// Se entra como jugador (cédula + contraseña de Golmebol). Solo las cédulas autorizadas en prest_admins
// (como 1094887694@golmebol.com) ven el botón y pueden abrir esta página.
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

// Error de guardado entendible: si falta correr la actualización en Supabase, lo dice
function msgGuardado(err, base) {
  const m = String(err?.message || '')
  if (/column .* does not exist|could not find .* column|schema cache/i.test(m)) return `${base}: falta correr la última versión de migracion_prestamos_lorena.sql en Supabase.`
  if (/violates check constraint/i.test(m)) return `${base}: falta correr la última versión de migracion_prestamos_lorena.sql en Supabase (o hay un valor no permitido).`
  if (/permission|policy|row-level/i.test(m)) return `${base}: esta cuenta no tiene permiso.`
  return `${base}. ${m ? '(' + m + ')' : 'Intenta otra vez.'}`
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
  const [frec, setFrec] = useState('diario')
  const [num, setNum] = useState('')
  const [diaCobro, setDiaCobro] = useState(null)
  const [fechaP, setFechaP] = useState(hoy)
  const [inicio, setInicio] = useState(primerCobro(hoy, 'diario'))
  const [nota, setNota] = useState('')
  const [yaPago, setYaPago] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const antiguo = fechaP < hoy

  const existente = clientes.find(c => c.nombre.trim().toLowerCase() === nombre.trim().toLowerCase())
  const m = soloNumero(monto), q = soloNumero(cuota), pc = Number(pct) || 0
  const total = Math.round(m * (1 + pc / 100))
  const plan = cronograma({ total, cuota_diaria: q, frecuencia: frec, num_cuotas: frec === 'diario' ? null : soloNumero(num), fecha_inicio: inicio, dia_cobro: usaDiaFijo(frec) ? diaCobro : null })
  const fin = plan.length ? plan[plan.length - 1].fecha : null

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (!nombre.trim()) return setError('Escribe el nombre del cliente.')
    if (!m) return setError('Escribe cuánto le prestaste.')
    if (!q) return setError('Escribe la cuota acordada.')
    if (frec !== 'diario' && !soloNumero(num)) return setError(`Escribe cuántas ${FRECUENCIAS[frec].cadaPl} son.`)
    if (frec !== 'diario' && plan.reduce((a, x) => a + x.valor, 0) < total) return setError(`Con esas cuotas no alcanza a pagar los ${pesos(total)}. Sube la cuota o el número de ${FRECUENCIAS[frec].cadaPl}.`)
    setGuardando(true)
    let clienteId = existente?.id
    if (!clienteId) {
      const { data, error: err } = await supabase.from('prest_clientes').insert({ nombre: nombre.trim(), telefono: telefono.trim() || null }).select('id').single()
      if (err) { setGuardando(false); return setError(msgGuardado(err, 'No se pudo guardar el cliente')) }
      clienteId = data.id
    }
    const { data: nuevo, error: err2 } = await supabase.from('prest_prestamos').insert({
      cliente_id: clienteId, monto: m, interes_pct: pc, cuota_diaria: q, frecuencia: frec, num_cuotas: frec === 'diario' ? null : soloNumero(num), dia_cobro: usaDiaFijo(frec) ? diaCobro : null,
      fecha_prestamo: fechaP, fecha_inicio: inicio, nota: nota.trim() || null,
    }).select('id').single()
    if (err2) { setGuardando(false); return setError(msgGuardado(err2, 'No se pudo guardar el préstamo')) }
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
            <label style={etiqueta}>Fecha del préstamo</label>
            <input type="date" value={fechaP} onChange={e => { setFechaP(e.target.value); if (e.target.value) setInicio(primerCobro(e.target.value, frec)) }} style={input}/>
          </div>
        </div>

        <PlanPago monto={monto} pct={pc} frec={frec} setFrec={setFrec} cuota={cuota} setCuota={setCuota} num={num} setNum={setNum} inicio={inicio} setInicio={setInicio} fechaBase={fechaP} diaCobro={diaCobro} setDiaCobro={setDiaCobro}/>

        {m > 0 && (
          <div style={{ ...caja, marginTop: 14, padding: 14, display: 'grid', gap: 6 }}>
            <Fila t="Prestado" v={pesos(m)}/>
            <Fila t={`Interés (${pc}%)`} v={pesos(total - m)}/>
            <Fila t="Total a pagar" v={pesos(total)} fuerte/>
            {fin && <Fila t="Termina aprox." v={fechaLarga(fin)}/>}
          </div>
        )}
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

// ═══════════════════════ Forma de pago + recordatorio de precios ═══════════════════════
// El recordatorio sugiere los valores de siempre, pero todo se puede cambiar (se negocia con el cliente).
const primerCobro = (base, frec) => {
  const d = frec === 'diario' ? sumarDias(base, 1) : frec === 'mensual' ? sumarMeses(base, 1) : sumarDias(base, FRECUENCIAS[frec].dias)
  return esDiaCobro(d) ? d : siguienteDiaCobro(d)
}
function textoPlan(plan, frec) {
  if (!plan.length) return ''
  if (frec === 'diario') {
    const ult = plan[plan.length - 1]
    return ult.valor !== plan[0].valor && plan.length > 1
      ? `${plan.length - 1} días de ${pesos(plan[0].valor)} y el último de ${pesos(ult.valor)}`
      : `${plan.length} días de ${pesos(plan[0].valor)}`
  }
  const f = FRECUENCIAS[frec]
  const iguales = plan.filter(x => x.valor === plan[0].valor).length
  if (iguales === plan.length) return `${plan.length} ${plan.length === 1 ? f.cada : f.cadaPl} de ${pesos(plan[0].valor)}`
  const ult = plan[plan.length - 1]
  return `${plan.length - 1} ${plan.length - 1 === 1 ? f.cada : f.cadaPl} de ${pesos(plan[0].valor)} y la última de ${pesos(ult.valor)}`
}

function SelectorFrecuencia({ frec, onCambio }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, background: '#fff', border: `1px solid ${C.borde}`, borderRadius: 14, padding: 5 }}>
      {Object.entries(FRECUENCIAS).map(([k, f]) => (
        <button key={k} type="button" onClick={() => onCambio(k)}
          style={{ height: 44, borderRadius: 10, border: 'none', background: frec === k ? C.morado : 'transparent', color: frec === k ? '#fff' : C.texto2, fontWeight: 800, fontSize: '.92rem', cursor: 'pointer', padding: 0 }}>{f.t}</button>
      ))}
    </div>
  )
}

// Día fijo de la semana para cobrar (semanal / quincenal)
function SelectorDiaFijo({ dia, onCambio }) {
  const opciones = [[null, 'Sin día fijo'], [1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb']]
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {opciones.map(([v, t]) => {
        const act = (dia == null || dia === '') ? v == null : Number(dia) === v
        return (
          <button key={t} type="button" onClick={() => onCambio(v)}
            style={{ height: 40, padding: '0 12px', borderRadius: 999, border: `1.5px solid ${act ? C.morado : C.borde}`, background: act ? C.morado : '#fff', color: act ? '#fff' : C.texto2, fontWeight: 800, cursor: 'pointer' }}>{t}</button>
        )
      })}
    </div>
  )
}

// Bloque reutilizable: forma de pago, recordatorio, cuota, # de cuotas y el plan que queda
function PlanPago({ monto, pct, frec, setFrec, cuota, setCuota, num, setNum, inicio, setInicio, fechaBase, paso = 3, diaCobro = null, setDiaCobro = () => {} }) {
  const m = soloNumero(monto)
  const sug = sugerencia(m, pct)
  const f = FRECUENCIAS[frec]
  const s = sug[frec]
  const plan = cronograma({ total: sug.total, cuota_diaria: soloNumero(cuota), frecuencia: frec, num_cuotas: frec === 'diario' ? null : soloNumero(num), fecha_inicio: inicio, dia_cobro: usaDiaFijo(frec) ? diaCobro : null })
  const cambiar = k => {
    setFrec(k)
    setNum(k === 'diario' ? '' : String(sugerencia(m, pct)[k].num))
    setInicio(primerCobro(fechaBase, k))
    if (m) setCuota(String(sugerencia(m, pct)[k].cuota))
  }
  const usar = () => { setCuota(String(s.cuota)); if (frec !== 'diario') setNum(String(s.num)) }
  const usando = m > 0 && soloNumero(cuota) === s.cuota && (frec === 'diario' || soloNumero(num) === s.num)
  const recordatorio = frec === 'diario'
    ? `${pesos(s.cuota)} diarios (${s.num} días)`
    : frec === 'semanal'
      ? `4 semanas de ${pesos(s.cuota)} y la última de ${pesos(s.ultima)}`
      : frec === 'quincenal' ? `2 quincenas de ${pesos(s.cuota)}` : `1 pago de ${pesos(s.cuota)} al mes`
  return (
    <>
      <label style={etiqueta}>{paso ? `${paso}. ` : ''}¿Cómo va a pagar?</label>
      <SelectorFrecuencia frec={frec} onCambio={cambiar}/>

      {m > 0 && (
        <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 14, background: C.ambarSuave, display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: '1.3rem' }}>💡</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, color: C.ambar, fontSize: '.78rem', letterSpacing: '.06em' }}>RECORDATORIO · POR {pesos(m)}</div>
            <div style={{ fontWeight: 800, color: C.texto }}>{recordatorio}</div>
          </div>
          {usando
            ? <span style={{ color: C.verde, fontWeight: 900, fontSize: '.9rem' }}>✓ Usando</span>
            : <button type="button" onClick={usar} style={{ ...btn(C.ambar), height: 38, fontSize: '.9rem', padding: '0 12px' }}>Usar</button>}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: frec === 'diario' ? '1fr' : '1.4fr 1fr', gap: 10 }}>
        <div>
          <label style={etiqueta}>Cuota {frec === 'diario' ? 'diaria' : f.t.toLowerCase()} (se puede negociar)</label>
          <input inputMode="numeric" value={conPuntos(cuota)} onChange={e => setCuota(e.target.value)} style={{ ...input, fontWeight: 800, fontSize: '1.15rem' }} placeholder={m ? conPuntos(String(s.cuota)) : '0'}/>
        </div>
        {frec !== 'diario' && (
          <div>
            <label style={etiqueta}># de {f.cadaPl}</label>
            <input inputMode="numeric" value={num} onChange={e => setNum(e.target.value.replace(/[^\d]/g, ''))} style={{ ...input, fontWeight: 800, fontSize: '1.15rem' }}/>
          </div>
        )}
      </div>
      {usaDiaFijo(frec) && (<>
        <label style={etiqueta}>¿Se le cobra un día fijo?</label>
        <SelectorDiaFijo dia={diaCobro} onCambio={v => { setDiaCobro(v); if (v != null) setInicio(proximoDiaSemana(sumarDias(fechaBase, frec === 'semanal' ? 5 : 12), v)) }}/>
        {diaCobro != null && <div style={{ marginTop: 6, color: C.texto2, fontWeight: 700 }}>Se cobra {frec === 'semanal' ? `todos ${DIAS_PLURAL[diaCobro]}` : `${DIAS_PLURAL[diaCobro]}, uno sí y uno no (cada 2 semanas)`}</div>}
      </>)}
      {plan.length > 0 && (
        <div style={{ marginTop: 8, fontWeight: 700, color: C.morado }}>
          Queda: {textoPlan(plan, frec)} · termina {fechaCorta(plan[plan.length - 1].fecha)}
          {frec !== 'diario' && plan.reduce((a, x) => a + x.valor, 0) < sug.total && <span style={{ color: C.rojo }}> · ¡faltan {pesos(sug.total - plan.reduce((a, x) => a + x.valor, 0))}!</span>}
        </div>
      )}
      <label style={etiqueta}>Primer {frec === 'diario' ? 'día de cobro' : 'pago'}</label>
      <input type="date" value={inicio} onChange={e => setInicio(e.target.value)} style={input}/>
    </>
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
  const [frec, setFrec] = useState(frecuenciaDe(prestamo))
  const [num, setNum] = useState(frecuenciaDe(prestamo) === 'diario' ? '' : String(prestamo.num_cuotas || sugerencia(0)[frecuenciaDe(prestamo)].num))
  const [diaCobro, setDiaCobro] = useState(prestamo.dia_cobro ?? null)
  const [inicio, setInicio] = useState(primerCobro(hoy, frecuenciaDe(prestamo)))
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const m = soloNumero(monto), q = soloNumero(cuota), pc = Number(pct) || 0
  const total = Math.round(m * (1 + pc / 100))
  const entrega = m - saldo
  const plan = cronograma({ total, cuota_diaria: q, frecuencia: frec, num_cuotas: frec === 'diario' ? null : soloNumero(num), fecha_inicio: inicio, dia_cobro: usaDiaFijo(frec) ? diaCobro : null })
  const fin = plan.length ? plan[plan.length - 1].fecha : null

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (!m) return setError('Escribe el valor del nuevo préstamo.')
    if (m < saldo) return setError(`El nuevo préstamo tiene que ser de al menos ${pesos(saldo)} (lo que todavía debe).`)
    if (!q) return setError('Escribe la cuota.')
    if (frec !== 'diario' && plan.reduce((a, x) => a + x.valor, 0) < total) return setError(`Con esas cuotas no alcanza a pagar los ${pesos(total)}.`)
    if (!window.confirm(`Renovar a ${cliente?.nombre}:\n\nNuevo préstamo ${pesos(m)}\nSe descuenta lo que debe ${pesos(saldo)}\nLe entregas ${pesos(entrega)}\n\n¿Confirmar?`)) return
    setGuardando(true)
    const { data, error: err } = await supabase.rpc('prest_renovar', { p_anterior: prestamo.id, p_monto: m, p_interes: pc, p_cuota: q, p_inicio: inicio, p_nota: nota.trim() || null, p_frecuencia: frec, p_num_cuotas: frec === 'diario' ? null : soloNumero(num), p_dia_cobro: usaDiaFijo(frec) ? diaCobro : null })
    setGuardando(false)
    if (err) return setError(err.message?.includes('mayor') ? `El nuevo préstamo tiene que ser mayor a lo que debe.` : msgGuardado(err, 'No se pudo renovar'))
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
        <label style={etiqueta}>Interés %</label>
        <input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value.replace(/[^\d.]/g, ''))} style={input}/>
        <PlanPago monto={monto} pct={pc} frec={frec} setFrec={setFrec} cuota={cuota} setCuota={setCuota} num={num} setNum={setNum} inicio={inicio} setInicio={setInicio} fechaBase={hoy} paso={2} diaCobro={diaCobro} setDiaCobro={setDiaCobro}/>

        {m > 0 && (
          <div style={{ ...caja, marginTop: 14, padding: 14, display: 'grid', gap: 6 }}>
            <Fila t="Nuevo préstamo" v={pesos(m)}/>
            <Fila t="Se descuenta lo que debe" v={`− ${pesos(saldo)}`} color={C.rojo}/>
            <div style={{ borderTop: `1px dashed ${C.borde}`, margin: '4px 0' }}/>
            <Fila t="Le entregas" v={pesos(Math.max(0, entrega))} fuerte color={entrega >= 0 ? C.verde : C.rojo}/>
            <div style={{ borderTop: `1px dashed ${C.borde}`, margin: '4px 0' }}/>
            <Fila t={`Interés (${pc}%) sobre ${pesos(m)}`} v={pesos(total - m)}/>
            <Fila t="Total a pagar (empieza de cero)" v={pesos(total)} fuerte/>
            {plan.length > 0 && <Fila t="Paga" v={textoPlan(plan, frec)}/>}
            {fin && <Fila t="Termina aprox." v={fechaLarga(fin)}/>}
          </div>
        )}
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
function VentanaPago({ prestamo, cliente, fecha, pago, cuotaSugerida, onCerrar, onGuardado }) {
  const cuotaBoton = Number(cuotaSugerida || prestamo.cuota_diaria)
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
      <div style={{ color: C.texto2, fontWeight: 700 }}>{cliente?.nombre} · cuota {FRECUENCIAS[frecuenciaDe(prestamo)].t.toLowerCase()} {pesos(cuotaBoton)}</div>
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
                <button type="button" onClick={() => setMontos({ ...Object.fromEntries(MEDIOS.map(m => [m.k, ''])), [x.k]: String(cuotaBoton) })}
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
function PagoRapido({ prestamo, cliente, fecha, valor, onCerrar, onGuardado, onDividir }) {
  const [guardando, setGuardando] = useState(null)
  const [error, setError] = useState('')
  const esHoy = fecha === hoyCol()
  async function pagar(medio) {
    setGuardando(medio); setError('')
    const fila = { prestamo_id: prestamo.id, fecha, hora: esHoy ? horaAhora() : null, valor: Number(valor), medios: [{ medio, valor: Number(valor) }] }
    const { data, error: err } = await supabase.from('prest_pagos').insert(fila).select('id').single()
    setGuardando(null)
    if (err) return setError('No se pudo guardar. Intenta otra vez.')
    onGuardado(data?.id, medio)
  }
  return (
    <Ventana titulo={`¿Cómo pagó ${cliente?.nombre?.split(' ')[0] || ''}?`} onCerrar={onCerrar}>
      <div style={{ ...caja, padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ color: C.texto2, fontWeight: 700 }}>Cuota · {esHoy ? `hoy ${horaBonita(horaAhora())}` : fechaLarga(fecha)}</span>
        <span style={{ fontWeight: 900, fontSize: '1.4rem', color: C.verde }}>{pesos(valor)}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
        {MEDIOS.map(x => (
          <button key={x.k} type="button" disabled={!!guardando} onClick={() => pagar(x.k)}
            style={{ height: 76, borderRadius: 16, border: `2px solid ${x.color}`, background: '#fff', color: x.color, fontWeight: 900, fontSize: '1.15rem', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, opacity: guardando && guardando !== x.k ? .45 : 1 }}>
            <span style={{ fontSize: '1.4rem' }}>{x.icono}</span>{guardando === x.k ? 'Guardando…' : x.t}
          </button>
        ))}
      </div>
      <button type="button" disabled={!!guardando} onClick={onDividir}
        style={{ width: '100%', height: 64, marginTop: 10, borderRadius: 16, border: `2px dashed ${C.morado}`, background: C.moradoSuave, color: C.morado, fontWeight: 900, fontSize: '1.1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <span style={{ fontSize: '1.3rem' }}>➗</span> Pagó en dos (ej: efectivo + Nequi)
      </button>
      {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
      <button type="button" onClick={onDividir} style={{ ...btn('transparent', C.texto2), width: '100%', marginTop: 6, fontSize: '.95rem', textDecoration: 'underline' }}>Pagó otro valor o en otra fecha</button>
    </Ventana>
  )
}

// ═══════════════════════ Detalle de un préstamo (pagos, días e historial) ═══════════════════════
function textoCambio(h) {
  const a = h.antes, d = h.despues
  if (h.tabla === 'prest_acuerdos') return h.accion === 'borrar' ? `📅 Quitó la fecha acordada (${fechaCorta(a?.fecha_cobro)})` : `📅 Se le cobra el ${fechaCorta(d?.fecha_cobro)}${d?.nota ? ' · ' + d.nota : ''}`
  if (h.tabla === 'prest_ubicaciones') return h.accion === 'borrar' ? `📍 Borró la ubicación "${a?.nombre}"` : `📍 ${h.accion === 'crear' ? 'Marcó' : 'Cambió'} la ubicación "${d?.nombre}"`
  if (h.tabla === 'prest_recargos') {
    if (h.accion === 'crear') return `⏰ Interés por retraso: +${pesos(d?.valor)} (${d?.pct}% × ${d?.dias} días sobre ${pesos(d?.base)})${d?.nota ? ' · ' + d.nota : ''}`
    if (h.accion === 'borrar') return `Quitó el interés por retraso de ${pesos(a?.valor)}`
    return `Cambió el interés por retraso: ${pesos(a?.valor)} → ${pesos(d?.valor)}`
  }
  if (h.tabla === 'prest_cobros') return `💬 Se le envió cobro por WhatsApp (${fechaCorta(d?.fecha || a?.fecha)})`
  if (h.tabla === 'prest_no_pagos') {
    if (h.accion === 'crear') return `✗ Marcado: NO pagó (${fechaCorta(d?.fecha)})${d?.nota ? ' · ' + d.nota : ''}`
    return `Quitó el "no pagó" del ${fechaCorta(a?.fecha)}`
  }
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
  if (h.accion === 'crear') return `Préstamo de ${pesos(d?.monto)} · ${FRECUENCIAS[frecuenciaDe(d)].t.toLowerCase()} ${pesos(d?.cuota_diaria)}${d?.renovacion_de ? ' (renovación)' : ''}`
  const cambios = []
  if (a?.dia_cobro !== d?.dia_cobro) cambios.push(`día fijo: ${d?.dia_cobro != null ? DIAS_SEMANA[d.dia_cobro] : 'ninguno'}`)
  if (a?.num_cuotas !== d?.num_cuotas) cambios.push(`cuotas ${a?.num_cuotas ?? '—'} → ${d?.num_cuotas ?? '—'}`)
  if (a?.cuota_diaria !== d?.cuota_diaria) cambios.push(`cuota ${pesos(a?.cuota_diaria)} → ${pesos(d?.cuota_diaria)}`)
  if (a?.monto !== d?.monto) cambios.push(`préstamo ${pesos(a?.monto)} → ${pesos(d?.monto)}`)
  if (a?.estado !== d?.estado) cambios.push(`estado: ${a?.estado} → ${d?.estado}`)
  if (a?.fecha_inicio !== d?.fecha_inicio) cambios.push(`inicio ${fechaCorta(a?.fecha_inicio)} → ${fechaCorta(d?.fecha_inicio)}`)
  if (a?.nota !== d?.nota) cambios.push('nota')
  return `Préstamo: ${cambios.join(' · ') || 'editado'}`
}

function Detalle({ prestamo, cliente, pagos, noPagos = [], fecha, onCerrar, onPago, onCambio, onRenovar, onCobrar, onMora, onUbicaciones, numUbicaciones = 0, onEditar, onRecibo }) {
  const e = estadoPrestamo(prestamo, pagos, fecha)
  const [historial, setHistorial] = useState(null)
  const [borrando, setBorrando] = useState(null)

  useEffect(() => {
    let vivo = true
    supabase.from('prest_historial').select('*').eq('prestamo_id', prestamo.id).order('fecha', { ascending: false }).limit(80)
      .then(({ data }) => { if (vivo) setHistorial(data || []) })
    return () => { vivo = false }
  }, [prestamo.id, pagos.length])

  // Calendario de cuotas: verde = cubierta, rojo = vencida sin cubrir, gris = todavía no toca
  const f = FRECUENCIAS[e.frec]
  const pagadoTotal = e.pagado
  let acumPlan = 0
  const cuotas = e.plan.map(x => { acumPlan += x.valor; return { ...x, ok: pagadoTotal >= acumPlan, vencida: x.fecha < fecha, hoy: x.fecha === fecha } })
  const visibles = e.frec === 'diario' ? cuotas.filter(x => x.fecha <= fecha) : cuotas

  const ordenados = [...pagos].sort((a, b) => (b.fecha + (b.hora || '') + b.created_at).localeCompare(a.fecha + (a.hora || '') + a.created_at))
  const porMedio = {}
  pagos.forEach(p => (p.medios?.length ? p.medios : [{ medio: 'efectivo', valor: p.valor }]).forEach(m => { porMedio[m.medio] = (porMedio[m.medio] || 0) + Number(m.valor) }))

  async function borrarPago(p) {
    if (!window.confirm(`¿Borrar el pago de ${pesos(p.valor)} del ${fechaLarga(p.fecha)}${p.hora ? ' a las ' + horaBonita(p.hora) : ''}?`)) return
    setBorrando(p.id)
    await supabase.from('prest_pagos').delete().eq('id', p.id)
    setBorrando(null); onCambio()
  }
  // Eliminar cliente: el préstamo queda anulado (sale de la planilla, la ruta, los cobros y el PDF).
  // No se borra de la base: el registro queda guardado por si se necesita revisar.
  const [confirmarBorrar, setConfirmarBorrar] = useState(false)
  const [borrandoCliente, setBorrandoCliente] = useState(false)
  async function anular() {
    setBorrandoCliente(true)
    const { error } = await supabase.from('prest_prestamos').update({ estado: 'anulado' }).eq('id', prestamo.id)
    setBorrandoCliente(false)
    if (error) { window.alert('No se pudo eliminar. Revisa el internet e intenta otra vez.'); return }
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
        <Fila t="Total a pagar" v={pesos(e.totalBase)}/>
        {e.totalRecargos > 0 && <Fila t="Interés por retraso" v={`+ ${pesos(e.totalRecargos)}`} color={C.rojo}/>}
        {e.vence && <Fila t="Debía terminar" v={fechaLarga(e.vence)} color={e.vencido ? C.rojo : C.texto}/>}
        <Fila t="Forma de pago" v={`${textoFrecuencia(prestamo)} · ${textoPlan(e.plan.filter(x => !x.recargo), e.frec)}`}/>
        {e.proxima && e.frec !== 'diario' && <Fila t="Próximo pago" v={`${pesos(e.proxima.valor)} · ${fechaCorta(e.proxima.fecha)}`} color={C.morado}/>}
        <Fila t="Ya pagó" v={pesos(e.pagado)} color={C.verde}/>
        <Fila t="Le falta" v={pesos(e.saldo)} fuerte color={e.saldo ? C.morado : C.verde}/>
        {e.fin && <Fila t="Termina aprox." v={fechaLarga(e.fin)}/>}
        <Barra pagado={e.pagado} total={e.total}/>
      </div>

      {prestamo.estado !== 'anulado' && (<>
        <div style={{ display: 'grid', gridTemplateColumns: e.saldo > 0 ? '1fr 1fr' : '1fr', gap: 8, marginTop: 12 }}>
          {e.saldo > 0 && <button type="button" onClick={onPago} style={btn(C.verde)}>+ Registrar pago</button>}
          <button type="button" onClick={onRenovar} style={btn(C.morado)}>🔄 Renovar</button>
        </div>
        {e.saldo > 0 && <button type="button" onClick={onCobrar} style={{ ...btn('#25d366'), width: '100%', marginTop: 8 }}>💬 Enviar cobro por WhatsApp</button>}
      </>)}
      <button type="button" onClick={onUbicaciones} style={{ ...btn('#fff', C.morado), width: '100%', marginTop: 8, border: `1.5px solid ${C.morado}` }}>📍 {numUbicaciones ? `Ubicaciones (${numUbicaciones}) · cómo llegar` : 'Marcar ubicación del cliente'}</button>
      {fecha === hoyCol() && <AvisoMora mora={moraPendiente(prestamo, pagos, fecha)} onAplicar={onMora}/>}
      {(prestamo.recargos || []).length > 0 && (<>
        <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Intereses por retraso</h3>
        <div style={{ display: 'grid', gap: 6 }}>
          {prestamo.recargos.map(rg => (
            <div key={rg.id} style={{ ...caja, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800 }}>{fechaCorta(rg.fecha)} · {rg.pct}% × {rg.dias} días</div>
                <div style={{ color: C.muted, fontSize: '.82rem' }}>Sobre {pesos(rg.base)}{rg.nota ? ' · ' + rg.nota : ''}</div>
              </div>
              <b style={{ color: C.rojo }}>+{pesos(rg.valor)}</b>
              <button type="button" aria-label="Quitar interés" onClick={async () => {
                if (!window.confirm(`¿Quitar el interés por retraso de ${pesos(rg.valor)}? Queda en el historial.`)) return
                await supabase.from('prest_recargos').delete().eq('id', rg.id); onCambio()
              }} style={{ ...btn('#fff', C.rojo), height: 36, width: 36, padding: 0, border: `1px solid ${C.rojo}` }}>🗑</button>
            </div>
          ))}
        </div>
      </>)}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '20px 0 4px' }}>
        <h3 style={{ margin: 0, color: C.texto, flex: 1 }}>Historial de pagos ({pagos.length})</h3>
        {pagos.length > 0 && <button type="button" onClick={() => onRecibo()} style={{ ...btn('#25d366'), height: 38, fontSize: '.88rem', padding: '0 12px' }}>🧾 Enviar recibo</button>}
      </div>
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
              <button type="button" aria-label="Enviar recibo de este pago" onClick={() => onRecibo(p.id)} style={{ ...btn('#25d366'), height: 40, fontSize: '.9rem', padding: '0 12px' }}>🧾</button>
              <button type="button" onClick={() => onPago(p)} style={{ ...btn(C.moradoSuave, C.morado), height: 40, fontSize: '.9rem', flex: 1 }}>Corregir</button>
              <button type="button" onClick={() => borrarPago(p)} disabled={!!borrando} style={{ ...btn('#fff', C.rojo), height: 40, fontSize: '.9rem', flex: 1, border: `1.5px solid ${C.rojo}` }}>🗑 Borrar</button>
            </div>
            )}
          </div>
        ))}
      </div>

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>{e.frec === 'diario' ? 'Días de cobro' : `Cuotas ${f.t.toLowerCase()}es`}</h3>
      <div style={{ color: C.muted, fontSize: '.85rem', marginBottom: 8 }}>Verde: cubierta · Rojo: vencida sin pagar · ✗: marcado "no pagó"{e.frec !== 'diario' ? ' · Gris: todavía no toca' : ''}. (Domingos y festivos no cuentan.)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {visibles.length === 0 && <span style={{ color: C.muted }}>Todavía no empieza a cobrar ({fechaLarga(prestamo.fecha_inicio)}).</span>}
        {visibles.map(x => {
          const col = x.ok ? [C.verdeSuave, C.verde] : (x.vencida || (e.frec === 'diario' && x.hoy)) ? [C.rojoSuave, C.rojo] : x.hoy ? [C.ambarSuave, C.ambar] : ['#eeeeee', C.texto2]
          return (
            <span key={x.n} style={{ padding: '6px 9px', borderRadius: 10, fontSize: '.85rem', fontWeight: 800, background: col[0], color: col[1] }}>
              {x.recargo ? `Mora ${fechaCorta(x.fecha)} · ${pesos(x.valor)}` : e.frec === 'diario' ? fechaCorta(x.fecha) : `${x.n}ª · ${fechaCorta(x.fecha)} · ${pesos(x.valor)}`}{noPagos.some(m => m.fecha === x.fecha) ? ' ✗' : ''}
            </span>
          )
        })}
      </div>

      <h3 style={{ margin: '20px 0 8px', color: C.texto }}>Editar</h3>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={onEditar} style={{ ...btn(C.morado), flex: 1 }}>✏️ Editar todo</button>
      </div>
      <div style={{ color: C.muted, fontSize: '.82rem', marginTop: 6 }}>Nombre, celular, valor, interés, forma de pago, día de recogida, fechas y nota. Antes de guardar te muestra qué cambia.</div>

      {prestamo.estado !== 'anulado' && (
        <div style={{ marginTop: 18, padding: 14, borderRadius: 14, border: `1.5px solid ${C.rojo}`, background: confirmarBorrar ? C.rojoSuave : '#fff' }}>
          {!confirmarBorrar ? (
            <>
              <button type="button" onClick={() => setConfirmarBorrar(true)} style={{ ...btn('#fff', C.rojo), border: `1.5px solid ${C.rojo}`, width: '100%' }}>🗑️ Eliminar cliente</button>
              <div style={{ color: C.muted, fontSize: '.82rem', marginTop: 6 }}>Para quitar de la lista a un cliente que se creó por error o que ya no va. Sale de la planilla, de la ruta y de los cobros.</div>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 800, color: C.rojo, fontSize: '1rem' }}>¿Eliminar a {cliente?.nombre || 'este cliente'}?</div>
              <div style={{ color: C.texto, fontSize: '.92rem', marginTop: 6, lineHeight: 1.45 }}>
                {e.saldo > 0 ? <>Todavía debe <b>{pesos(e.saldo)}</b>. </> : null}
                Ya no va a salir en la planilla, la ruta, los cobros ni el PDF. <b>No se puede deshacer desde aquí.</b>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button type="button" onClick={() => setConfirmarBorrar(false)} disabled={borrandoCliente} style={{ ...btn('#fff', C.texto), border: `1.5px solid ${C.borde || '#ddd'}`, flex: 1 }}>Cancelar</button>
                <button type="button" onClick={anular} disabled={borrandoCliente} style={{ ...btn(C.rojo), flex: 1 }}>{borrandoCliente ? 'Eliminando…' : 'Sí, eliminar'}</button>
              </div>
            </>
          )}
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
  const fq = FRECUENCIAS[e.frec || 'diario']
  if (tipo === 'atrasado') txt = `Debe ${e.cuotasAtraso} ${e.cuotasAtraso === 1 ? fq.cada : fq.cadaPl} · ${pesos(e.atraso)}`
  if (tipo === 'pendiente' && e.frec !== 'diario') txt = `Hoy le toca pagar · ${pesos(e.faltaHoy)}`
  if (tipo === 'aldia' && e.frec !== 'diario' && e.proxima && !e.adelanto) txt = `Al día · próximo ${fechaCorta(e.proxima.fecha)} ${pesos(e.proxima.valor)}`
  if (tipo === 'pendiente' && e.frec === 'diario') txt = `Falta la cuota de hoy · ${pesos(e.faltaHoy)}`
  if (tipo === 'aldia' && e.adelanto > 0) txt = `Al día · adelantado ${pesos(e.adelanto)}`
  return <span style={{ display: 'inline-block', padding: '6px 12px', borderRadius: 999, background: s.fondo, color: s.color, fontWeight: 900, fontSize: '.92rem' }}>{txt}</span>
}

// ═══════════════════════ Ejercicio (calculadora para el cliente: NO guarda nada) ═══════════════════════
function CajaPlan({ titulo, color, children }) {
  return (
    <div style={{ ...caja, padding: '14px 16px', borderLeft: `6px solid ${color}` }}>
      <div style={{ fontWeight: 900, color, fontSize: '.85rem', letterSpacing: '.08em' }}>{titulo}</div>
      {children}
    </div>
  )
}
const MONTOS_COMUNES = [50000, 100000, 150000, 200000, 250000, 300000, 400000, 500000, 600000]
function Ejercicio({ onCerrar }) {
  const [monto, setMonto] = useState('100000')
  const [pct, setPct] = useState('32')
  const [verTabla, setVerTabla] = useState(false)
  const [verAjuste, setVerAjuste] = useState(false) // el % queda escondido: el cliente puede estar viendo la pantalla
  const [aviso, setAviso] = useState('')
  const m = soloNumero(monto)
  const s = sugerencia(m, pct)
  const finDiario = m ? fechaFinEstimada(siguienteDiaCobro(hoyCol()), s.diario.num) : null

  const texto = [
    `Préstamo de ${pesos(m)}`,
    `Total a pagar: ${pesos(s.total)}`,
    '',
    `• Diario: ${pesos(s.diario.cuota)} (${s.diario.num} días, de lunes a sábado)`,
    `• Semanal: 4 semanas de ${pesos(s.semanal.cuota)} y la última de ${pesos(s.semanal.ultima)}`,
    `• Quincenal: 2 quincenas de ${pesos(s.quincenal.cuota)}`,
    `• Mensual: 1 pago de ${pesos(s.mensual.cuota)} al mes`,
  ].join('\n')
  async function compartir() {
    try {
      if (navigator.share) { await navigator.share({ text: texto }); return }
      await navigator.clipboard.writeText(texto)
      setAviso('Copiado. Pégalo en WhatsApp.')
    } catch { /* canceló */ }
  }
  return (
    <Ventana titulo="🧮 Ejercicio" onCerrar={onCerrar}>
      <div style={{ padding: '8px 12px', borderRadius: 12, background: C.moradoSuave, color: C.morado, fontWeight: 700, fontSize: '.9rem' }}>Es solo para explicarle al cliente. No se guarda ni suma nada.</div>
      <label style={etiqueta}>¿Cuánto quiere prestar?</label>
      <input inputMode="numeric" value={conPuntos(monto)} onChange={e => setMonto(e.target.value)} style={{ ...input, fontSize: '1.5rem', fontWeight: 900 }}/>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginTop: 8, paddingBottom: 4 }}>
        {MONTOS_COMUNES.map(v => (
          <button key={v} type="button" onClick={() => setMonto(String(v))}
            style={{ flexShrink: 0, height: 38, padding: '0 12px', borderRadius: 999, border: `1.5px solid ${m === v ? C.morado : C.borde}`, background: m === v ? C.morado : '#fff', color: m === v ? '#fff' : C.texto2, fontWeight: 800, cursor: 'pointer' }}>{v / 1000}k</button>
        ))}
      </div>
      {verAjuste ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
          <span style={{ color: C.texto2, fontWeight: 700 }}>Interés %</span>
          <input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value.replace(/[^\d.]/g, ''))} style={{ ...input, width: 90, height: 44 }}/>
          <button type="button" onClick={() => setVerAjuste(false)} style={{ ...btn('transparent', C.texto2), height: 44, fontSize: '.9rem' }}>Ocultar</button>
        </div>
      ) : (
        <button type="button" onClick={() => setVerAjuste(true)} style={{ ...btn('transparent', C.muted), height: 32, fontSize: '.82rem', padding: 0, marginTop: 6 }}>⚙️ Ajustar</button>
      )}

      {m > 0 && (
        <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          <div style={{ ...caja, padding: '14px 16px', display: 'grid', gap: 6 }}>
            <Fila t="Le presto" v={pesos(m)}/>
            <Fila t="Interés" v={pesos(s.interes)}/>
            <Fila t="Total a pagar" v={pesos(s.total)} fuerte color={C.morado}/>
          </div>
          <CajaPlan titulo="DIARIO" color={C.verde}>
            <div style={{ fontWeight: 900, fontSize: '1.6rem', color: C.texto }}>{pesos(s.diario.cuota)} <span style={{ fontSize: '1rem', color: C.texto2 }}>cada día</span></div>
            <div style={{ color: C.texto2 }}>{s.diario.num} días de cobro (lunes a sábado, sin festivos){finDiario ? ` · si empieza mañana termina el ${fechaCorta(finDiario)}` : ''}</div>
          </CajaPlan>
          <CajaPlan titulo="SEMANAL · 5 SEMANAS" color={C.morado2}>
            <div style={{ fontWeight: 900, fontSize: '1.3rem', color: C.texto }}>4 semanas de {pesos(s.semanal.cuota)}</div>
            <div style={{ fontWeight: 900, fontSize: '1.3rem', color: C.texto }}>+ la última de {pesos(s.semanal.ultima)}</div>
          </CajaPlan>
          <CajaPlan titulo="QUINCENAL · 2 QUINCENAS" color={C.ambar}>
            <div style={{ fontWeight: 900, fontSize: '1.3rem', color: C.texto }}>2 quincenas de {pesos(s.quincenal.cuota)}</div>
            {s.quincenal.ultima !== s.quincenal.cuota && <div style={{ color: C.texto2 }}>(la segunda de {pesos(s.quincenal.ultima)})</div>}
          </CajaPlan>
          <CajaPlan titulo="MENSUAL · 1 MES" color={C.morado}>
            <div style={{ fontWeight: 900, fontSize: '1.3rem', color: C.texto }}>1 pago de {pesos(s.mensual.cuota)}</div>
            <div style={{ color: C.texto2 }}>al mes de hacer el préstamo</div>
          </CajaPlan>
          <button type="button" onClick={compartir} style={{ ...btn(C.morado), width: '100%' }}>Enviar esta cuenta al cliente</button>
          {aviso && <div style={{ color: C.verde, fontWeight: 800, textAlign: 'center' }}>{aviso}</div>}
        </div>
      )}

      <button type="button" onClick={() => setVerTabla(v => !v)} style={{ ...btn('#fff', C.morado), width: '100%', marginTop: 14, border: `1.5px solid ${C.borde}` }}>{verTabla ? 'Ocultar' : 'Ver'} tabla de precios</button>
      {verTabla && (
        <div style={{ ...caja, marginTop: 10, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.88rem' }}>
            <thead>
              <tr style={{ background: C.moradoSuave, color: C.morado }}>
                {['Presta', 'Diario', 'Semanal (4 + última)', 'Quincenal', 'Mensual'].map(t => <th key={t} style={{ padding: '8px 6px', textAlign: 'left' }}>{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {MONTOS_COMUNES.map(v => {
                const x = sugerencia(v, pct)
                return (
                  <tr key={v} onClick={() => setMonto(String(v))} style={{ borderTop: `1px solid ${C.borde}`, cursor: 'pointer', background: v === m ? C.verdeSuave : 'transparent' }}>
                    <td style={{ padding: '8px 6px', fontWeight: 900 }}>{pesos(v)}</td>
                    <td style={{ padding: '8px 6px' }}>{pesos(x.diario.cuota)}</td>
                    <td style={{ padding: '8px 6px' }}>{pesos(x.semanal.cuota)} · {pesos(x.semanal.ultima)}</td>
                    <td style={{ padding: '8px 6px' }}>{pesos(x.quincenal.cuota)}</td>
                    <td style={{ padding: '8px 6px' }}>{pesos(x.mensual.cuota)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Ventana>
  )
}

// ═══════════════════════ Cobrar por WhatsApp ═══════════════════════
// Abre el chat de cada cliente con el mensaje ya escrito (WhatsApp no permite enviarlo solo).
// Respeta la ley de cobranza: horario permitido y máximo un mensaje por día a cada cliente.
const CLAVE_DATOS_TRANSF = 'prest_datos_transferencia_v2'
const CLAVE_DATOS_TRANSF_VIEJA = 'prest_datos_transferencia'
// Número de Daviplata para que los clientes transfieran
const DAVIPLATA = '312 720 2681'
// Toma lo que estaba guardado en el celular y deja el Daviplata con el número nuevo
function leerDatosTransferencia() {
  try {
    const guardado = localStorage.getItem(CLAVE_DATOS_TRANSF)
    if (guardado != null) return guardado
    const viejo = (localStorage.getItem(CLAVE_DATOS_TRANSF_VIEJA) || '').trim()
    let v
    if (!viejo) v = `Daviplata ${DAVIPLATA}`
    else if (/daviplata/i.test(viejo)) v = viejo.replace(/(daviplata\D*)\d[\d .-]{7,}\d/i, `$1${DAVIPLATA}`)
    else v = `${viejo} · Daviplata ${DAVIPLATA}`
    localStorage.setItem(CLAVE_DATOS_TRANSF, v)
    return v
  } catch { return `Daviplata ${DAVIPLATA}` }
}
function VentanaCobro({ items, fecha, cobros, onCerrar, onCambio }) {
  const [datos, setDatos] = useState(leerDatosTransferencia)
  const [telefonos, setTelefonos] = useState({})
  const [abierto, setAbierto] = useState(items.length === 1 ? items[0].p.id : null)
  const [enviando, setEnviando] = useState(null)
  const horario = horarioCobro()
  const esHoy = fecha === hoyCol()
  const guardarDatos = v => { setDatos(v); try { localStorage.setItem(CLAVE_DATOS_TRANSF, v) } catch { /* sin almacenamiento */ } }
  const enviadoHoy = id => cobros.find(x => x.prestamo_id === id && x.fecha === hoyCol())

  async function enviar({ p, c, e }) {
    const tel = telefonos[c.id] ?? c.telefono ?? ''
    if (!telefonoWa(tel)) { setAbierto(p.id); return }
    setEnviando(p.id)
    // Si escribió el celular aquí, se guarda en el cliente para la próxima
    if ((c.telefono || '') !== tel) await supabase.from('prest_clientes').update({ telefono: tel }).eq('id', c.id)
    const texto = mensajeCobro({ cliente: c, p, e, fecha, datosTransferencia: datos })
    window.open(linkWhatsApp(tel, texto), '_blank', 'noopener')
    await supabase.from('prest_cobros').insert({ prestamo_id: p.id, fecha: hoyCol(), mensaje: texto })
    setEnviando(null)
    onCambio()
  }

  return (
    <Ventana titulo={items.length === 1 ? `💬 Cobrar a ${items[0].c?.nombre?.split(' ')[0] || ''}` : `💬 Cobrar por WhatsApp (${items.length})`} onCerrar={onCerrar}>
      {!horario.ok && (
        <div style={{ padding: '12px 14px', borderRadius: 14, background: C.rojoSuave, color: C.rojo, fontWeight: 700, marginBottom: 10 }}>
          ⏰ {horario.motivo} (Ley 2300 de 2023). Puedes ver los mensajes, pero se envían en el horario permitido.
        </div>
      )}
      {!esHoy && <div style={{ padding: '10px 12px', borderRadius: 12, background: C.ambarSuave, color: C.ambar, fontWeight: 700, marginBottom: 10 }}>Estás viendo otro día: el mensaje sale con las cuentas de {fechaCorta(fecha)}.</div>}
      <label style={{ ...etiqueta, marginTop: 0 }}>Tus datos para que te transfieran (opcional)</label>
      <input value={datos} onChange={e => guardarDatos(e.target.value)} style={input} placeholder="Ej: Nequi 300 123 4567 · Llave @lorena"/>
      <div style={{ color: C.muted, fontSize: '.82rem', marginTop: 4 }}>Sale en todos los mensajes. Se guarda en este celular.</div>

      <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
        {items.map(({ p, c, e }) => {
          const ya = enviadoHoy(p.id)
          const tel = telefonos[c.id] ?? c.telefono ?? ''
          const sinTel = !telefonoWa(tel)
          const vencidas = cuotasVencidas(e, fecha)
          const f = FRECUENCIAS[e.frec]
          return (
            <div key={p.id} style={{ ...caja, padding: 14, borderLeft: `6px solid ${e.tipo === 'atrasado' ? C.rojo : C.ambar}` }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: '1.08rem' }}>{c?.nombre}</div>
                  <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 2 }}>
                    {vencidas.length ? <b style={{ color: C.rojo }}>Atrasado {vencidas.length} {vencidas.length === 1 ? f.cada : f.cadaPl} · {pesos(e.atraso)}</b> : <b style={{ color: C.ambar }}>Falta la cuota de hoy</b>}
                    {' · '}debe {pesos(e.saldo)}
                  </div>
                </div>
                <button type="button" onClick={() => setAbierto(abierto === p.id ? null : p.id)} style={{ ...btn(C.moradoSuave, C.morado), height: 36, fontSize: '.85rem', padding: '0 10px' }}>{abierto === p.id ? 'Ocultar' : 'Ver mensaje'}</button>
              </div>
              {(sinTel || abierto === p.id) && (
                <>
                  <label style={etiqueta}>Celular de WhatsApp</label>
                  <input inputMode="tel" value={tel} onChange={ev => setTelefonos(t => ({ ...t, [c.id]: ev.target.value.replace(/[^\d ]/g, '') }))} style={input} placeholder="300 123 4567"/>
                </>
              )}
              {abierto === p.id && (
                <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '.88rem', background: '#e7f8ee', border: '1px solid #c7ebd6', borderRadius: 14, padding: 12, marginTop: 10, color: C.texto }}>
                  {mensajeCobro({ cliente: c, p, e, fecha, datosTransferencia: datos })}
                </pre>
              )}
              <div style={{ marginTop: 10 }}>
                {ya ? (
                  <div style={{ height: 48, borderRadius: 14, background: C.verdeSuave, color: C.verde, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    ✓ Ya se le escribió hoy · {new Date(ya.created_at).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' })}
                  </div>
                ) : (
                  <button type="button" disabled={!horario.ok || enviando === p.id || sinTel} onClick={() => enviar({ p, c, e })}
                    style={{ ...btn('#25d366'), width: '100%', height: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: !horario.ok || sinTel ? .45 : 1 }}>
                    💬 {sinTel ? 'Escribe el celular' : enviando === p.id ? 'Abriendo…' : 'Enviar por WhatsApp'}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <div style={{ color: C.muted, fontSize: '.8rem', marginTop: 12, lineHeight: 1.4 }}>
        Se abre WhatsApp con el mensaje listo: solo toca enviar y vuelve aquí para el siguiente. Por la ley de cobranza, a cada cliente se le escribe máximo una vez al día.
      </div>
    </Ventana>
  )
}

// ═══════════════════════ Interés por retraso (mora) ═══════════════════════
// Si ya venció y todavía debe: 2 % diario (días de cobro) sobre lo que debe. Se suma solo al aprobarlo.
function AvisoMora({ mora, onAplicar }) {
  if (!mora) return null
  return (
    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 14, background: C.rojoSuave, border: `1.5px solid ${C.rojo}`, display: 'flex', alignItems: 'center', gap: 10 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 900, color: C.rojo, fontSize: '.92rem' }}>⏰ Venció el {fechaCorta(mora.vence)} · {mora.diasVencido} {mora.diasVencido === 1 ? 'día' : 'días'} de retraso</div>
        <div style={{ color: C.texto, fontSize: '.86rem', marginTop: 2 }}>Interés {mora.pct}% × {mora.dias} {mora.dias === 1 ? 'día' : 'días'} sobre {pesos(mora.base)} = <b>{pesos(mora.valor)}</b></div>
      </div>
      <button type="button" onClick={onAplicar} style={{ ...btn(C.rojo), height: 42, fontSize: '.92rem', padding: '0 12px' }}>Aplicar</button>
    </div>
  )
}

function VentanaMora({ prestamo, cliente, mora, onCerrar, onGuardado }) {
  const [pct, setPct] = useState(String(mora.pct))
  const [valor, setValor] = useState(String(mora.valor))
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const cambiarPct = v => {
    const limpio = v.replace(/[^\d.]/g, '')
    setPct(limpio)
    setValor(String(Math.round((mora.base * (Number(limpio) || 0) / 100 * mora.dias) / 100) * 100))
  }
  async function aplicar(e) {
    e.preventDefault()
    const v = soloNumero(valor)
    if (!v) return setError('Escribe el valor del interés.')
    setGuardando(true)
    const { error: err } = await supabase.from('prest_recargos').insert({
      prestamo_id: prestamo.id, desde: mora.desde, hasta: mora.hasta, dias: mora.dias, pct: Number(pct) || 0, base: mora.base, valor: v, nota: nota.trim() || null,
    })
    setGuardando(false)
    if (err) return setError('No se pudo aplicar. Intenta otra vez.')
    onGuardado()
  }
  return (
    <Ventana titulo={`⏰ Interés por retraso · ${cliente?.nombre?.split(' ')[0] || ''}`} onCerrar={onCerrar}>
      <div style={{ ...caja, padding: 14, display: 'grid', gap: 6 }}>
        <Fila t="Debía terminar de pagar" v={fechaLarga(mora.vence)}/>
        <Fila t="Días de retraso a cobrar" v={`${mora.dias} (${fechaCorta(mora.desde)} a ${fechaCorta(mora.hasta)})`}/>
        <Fila t="Lo que debe" v={pesos(mora.base)}/>
      </div>
      <form onSubmit={aplicar}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
          <div>
            <label style={etiqueta}>% diario</label>
            <input inputMode="decimal" value={pct} onChange={e => cambiarPct(e.target.value)} style={input}/>
          </div>
          <div>
            <label style={etiqueta}>Interés a sumar</label>
            <input inputMode="numeric" value={conPuntos(valor)} onChange={e => setValor(e.target.value)} style={{ ...input, fontWeight: 900, fontSize: '1.2rem', color: C.rojo }}/>
          </div>
        </div>
        <div style={{ marginTop: 8, color: C.texto2, fontWeight: 700 }}>Le quedaría debiendo: <b style={{ color: C.morado }}>{pesos(mora.base + soloNumero(valor))}</b></div>
        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input} placeholder="Ej: se negoció la mitad"/>
        {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.rojo), width: '100%', marginTop: 16, opacity: guardando ? .6 : 1 }}>{guardando ? 'Aplicando…' : `Sumar ${pesos(soloNumero(valor))} a la deuda`}</button>
        <div style={{ color: C.muted, fontSize: '.8rem', marginTop: 8 }}>Queda en el historial. Si fue un error se puede quitar desde el detalle del cliente.</div>
      </form>
    </Ventana>
  )
}

// ═══════════════════════ Ubicaciones del cliente ═══════════════════════
// Una o varias (casa, trabajo, negocio…) para que cualquiera que vaya a recoger sepa llegar.
// Cada una: punto GPS o link de Google Maps + dirección + descripción (ej: casa de rejas blancas, 2º piso).
const TIPOS_UBIC = ['Casa', 'Trabajo', 'Negocio', 'Otra']
function coordsDeTexto(t) {
  const s = String(t || '')
  const m = s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/[?&](?:q|query|destination|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/)
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null
}
const esLink = t => /^https?:\/\//i.test(String(t || '').trim())
function linkMapa(u) {
  if (u.lat != null && u.lng != null) return `https://www.google.com/maps/dir/?api=1&destination=${u.lat},${u.lng}`
  if (esLink(u.link)) return u.link.trim()
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((u.direccion || '') + ' Armenia Quindío')}`
}
function textoCompartir(cliente, u) {
  return [
    `📍 *${cliente?.nombre || 'Cliente'}* · ${u.nombre}`,
    u.direccion ? `🏠 ${u.direccion}` : null,
    u.nota ? `👀 ${u.nota}` : null,
    cliente?.telefono ? `📞 ${cliente.telefono}` : null,
    `🧭 ${linkMapa(u)}`,
  ].filter(Boolean).join('\n')
}

// Formulario para marcar una ubicación nueva o especificar/corregir una que ya existe
function FormUbicacion({ cliente, ubic, onListo, onCancelar }) {
  const [nombre, setNombre] = useState(ubic?.nombre || 'Casa')
  const [coords, setCoords] = useState(ubic?.lat != null ? { lat: ubic.lat, lng: ubic.lng } : null)
  const [precision, setPrecision] = useState(null)
  const [link, setLink] = useState(ubic?.link || '')
  const [direccion, setDireccion] = useState(ubic?.direccion || '')
  const [nota, setNota] = useState(ubic?.nota || '')
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  function usarMiUbicacion() {
    setError('')
    if (!navigator.geolocation) return setError('Este celular no deja usar la ubicación.')
    setBuscando(true)
    navigator.geolocation.getCurrentPosition(
      pos => { setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }); setPrecision(Math.round(pos.coords.accuracy)); setBuscando(false) },
      err => { setBuscando(false); setError(err.code === 1 ? 'Diste "no permitir" la ubicación. Actívala en el navegador e intenta otra vez.' : 'No se pudo tomar la ubicación. Sal a un lugar abierto e intenta otra vez.') },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }
  async function guardar(e) {
    e.preventDefault()
    const c = coords || coordsDeTexto(link)
    if (!c && !link.trim() && !direccion.trim()) return setError('Marca el punto con "Estoy aquí", pega un link de Google Maps o escribe la dirección.')
    setGuardando(true)
    const fila = {
      nombre: nombre.trim() || 'Ubicación', lat: c?.lat ?? null, lng: c?.lng ?? null,
      link: link.trim() || null, direccion: direccion.trim() || null, nota: nota.trim() || null,
    }
    const { error: err } = ubic
      ? await supabase.from('prest_ubicaciones').update(fila).eq('id', ubic.id)
      : await supabase.from('prest_ubicaciones').insert({ ...fila, cliente_id: cliente.id })
    setGuardando(false)
    if (err) return setError('No se pudo guardar. Intenta otra vez.')
    onListo()
  }

  return (
    <form onSubmit={guardar} style={{ ...caja, padding: 14, marginTop: 12, borderColor: C.morado2 }}>
      <div style={{ fontWeight: 900, color: C.morado }}>{ubic ? `Especificar "${ubic.nombre}"` : 'Nueva ubicación'}</div>

      <label style={etiqueta}>1. ¿Qué lugar es?</label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {TIPOS_UBIC.map(t => {
          const act = t === 'Otra' ? !TIPOS_UBIC.slice(0, 3).includes(nombre) : nombre === t
          return (
            <button key={t} type="button" onClick={() => setNombre(t === 'Otra' ? '' : t)}
              style={{ height: 38, padding: '0 14px', borderRadius: 999, border: `1.5px solid ${act ? C.morado : C.borde}`, background: act ? C.morado : '#fff', color: act ? '#fff' : C.texto2, fontWeight: 800, cursor: 'pointer' }}>{t}</button>
          )
        })}
      </div>
      {!TIPOS_UBIC.slice(0, 3).includes(nombre) && <input value={nombre} onChange={e => setNombre(e.target.value)} style={{ ...input, marginTop: 8 }} placeholder="Ej: Donde la mamá"/>}

      <label style={etiqueta}>2. Marcar el punto en el mapa</label>
      <button type="button" onClick={usarMiUbicacion} disabled={buscando}
        style={{ ...btn(coords ? C.verde : C.morado), width: '100%', height: 54, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {buscando ? 'Buscando…' : coords ? `✓ Punto marcado${precision ? ` (±${precision} m)` : ''} · tocar para volver a marcar` : '📍 Estoy aquí: usar mi ubicación'}
      </button>
      <div style={{ color: C.muted, fontSize: '.82rem', margin: '6px 0' }}>Úsalo cuando estés en el lugar. O pega el link que te mande el cliente:</div>
      <input value={link} onChange={e => setLink(e.target.value)} style={input} placeholder="Link de Google Maps (opcional)"/>

      <label style={etiqueta}>3. Especificar</label>
      <input value={direccion} onChange={e => setDireccion(e.target.value)} style={input} placeholder="Dirección: Ej: Mz 6 Casa 8, barrio La Patria"/>
      <textarea value={nota} onChange={e => setNota(e.target.value)} rows={3}
        style={{ ...input, height: 'auto', padding: '12px 14px', marginTop: 8, resize: 'vertical', fontFamily: 'inherit' }}
        placeholder="Descripción: Ej: casa de rejas blancas, segundo piso, timbre de abajo"/>

      {error && <div style={{ marginTop: 10, color: C.rojo, fontWeight: 700 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit" disabled={guardando} style={{ ...btn(C.verde), flex: 1 }}>{guardando ? 'Guardando…' : 'Guardar ubicación'}</button>
        {onCancelar && <button type="button" onClick={onCancelar} style={btn('#fff', C.texto)}>Cancelar</button>}
      </div>
    </form>
  )
}

function VentanaUbicaciones({ cliente, ubicaciones, onCerrar, onCambio }) {
  const [editando, setEditando] = useState(ubicaciones.length === 0 ? 'nueva' : null) // 'nueva' | id
  async function borrar(u) {
    if (!window.confirm(`¿Borrar la ubicación "${u.nombre}" de ${cliente.nombre}?`)) return
    await supabase.from('prest_ubicaciones').delete().eq('id', u.id)
    onCambio()
  }
  async function compartir(u) {
    const texto = textoCompartir(cliente, u)
    try {
      if (navigator.share) { await navigator.share({ text: texto }); return }
    } catch { return }
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')
  }
  const listo = () => { setEditando(null); onCambio() }

  return (
    <Ventana titulo={`📍 Ubicaciones · ${cliente?.nombre || ''}`} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        {ubicaciones.map(u => editando === u.id ? (
          <FormUbicacion key={u.id} cliente={cliente} ubic={u} onListo={listo} onCancelar={() => setEditando(null)}/>
        ) : (
          <div key={u.id} style={{ ...caja, padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <span style={{ fontSize: '1.5rem' }}>📍</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 900, fontSize: '1.08rem' }}>{u.nombre}</div>
                {u.direccion && <div style={{ color: C.texto, fontWeight: 700, marginTop: 2 }}>🏠 {u.direccion}</div>}
                {u.nota && <div style={{ color: C.texto2, marginTop: 2 }}>👀 {u.nota}</div>}
                <div style={{ color: C.muted, fontSize: '.78rem', marginTop: 4 }}>
                  {u.lat != null ? 'Punto exacto (GPS)' : u.link ? 'Link de Google Maps' : 'Solo dirección escrita'}{u.creado_por ? ` · la marcó ${u.creado_por.replace('@golmebol.com', '')}` : ''}
                </div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
              <a href={linkMapa(u)} target="_blank" rel="noopener noreferrer" style={{ ...btn(C.morado), height: 44, fontSize: '.95rem', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>🧭 Cómo llegar</a>
              <button type="button" onClick={() => compartir(u)} style={{ ...btn('#25d366'), height: 44, fontSize: '.95rem' }}>📤 Enviar a quien recoge</button>
              <button type="button" onClick={() => setEditando(u.id)} style={{ ...btn(C.moradoSuave, C.morado), height: 42, fontSize: '.92rem' }}>✏️ Especificar</button>
              <button type="button" onClick={() => borrar(u)} style={{ ...btn('#fff', C.rojo), height: 42, fontSize: '.92rem', border: `1px solid ${C.rojo}` }}>🗑 Borrar</button>
            </div>
          </div>
        ))}
        {ubicaciones.length === 0 && editando !== 'nueva' && <div style={{ color: C.muted }}>Todavía no tiene ubicaciones.</div>}
      </div>

      {editando === 'nueva'
        ? <FormUbicacion cliente={cliente} onListo={listo} onCancelar={ubicaciones.length ? () => setEditando(null) : null}/>
        : <button type="button" onClick={() => setEditando('nueva')} style={{ ...btn(C.morado), width: '100%', marginTop: 12 }}>+ Marcar {ubicaciones.length ? 'otra ' : ''}ubicación</button>}
    </Ventana>
  )
}

// ═══════════════════════ Cuándo se le cobra (fecha que dice el cliente) ═══════════════════════
// Si un cliente atrasado dice "venga el viernes", se anota y sale en la ruta de ese día (no antes).
function VentanaAcuerdo({ prestamo, cliente, acuerdo, onCerrar, onCambio }) {
  const hoy = hoyCol()
  const [dia, setDia] = useState(acuerdo && acuerdo.fecha_cobro >= hoy ? acuerdo.fecha_cobro : '')
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  // próximos 8 días (sin domingos ni festivos)
  const opciones = []
  for (let d = hoy; opciones.length < 8; d = sumarDias(d, 1)) if (esDiaCobro(d)) opciones.push(d)
  const DSEM = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
  const etiquetaDia = d => d === hoy ? 'Hoy' : d === sumarDias(hoy, 1) ? 'Mañana' : `${DSEM[new Date(d + 'T12:00:00Z').getUTCDay()]} ${Number(d.slice(8))}`
  async function guardar(e) {
    e.preventDefault()
    if (!dia) return setError('Escoge el día que dijo el cliente.')
    setGuardando(true)
    const { error: err } = await supabase.from('prest_acuerdos').insert({ prestamo_id: prestamo.id, fecha_cobro: dia, nota: nota.trim() || null })
    setGuardando(false)
    if (err) return setError('No se pudo guardar. Intenta otra vez.')
    onCambio(); onCerrar()
  }
  async function quitar() {
    await supabase.from('prest_acuerdos').delete().eq('id', acuerdo.id)
    onCambio(); onCerrar()
  }
  return (
    <Ventana titulo={`📅 ¿Cuándo se le cobra a ${cliente?.nombre?.split(' ')[0] || ''}?`} onCerrar={onCerrar}>
      {acuerdo && acuerdo.fecha_cobro >= hoy && (
        <div style={{ padding: '10px 12px', borderRadius: 14, background: C.moradoSuave, color: C.morado, fontWeight: 800 }}>
          Ahora: se le cobra el {fechaLarga(acuerdo.fecha_cobro)}{acuerdo.nota ? ` · ${acuerdo.nota}` : ''}
        </div>
      )}
      <form onSubmit={guardar}>
        <label style={etiqueta}>Día que dijo el cliente</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
          {opciones.map(d => (
            <button key={d} type="button" onClick={() => setDia(d)}
              style={{ height: 46, borderRadius: 12, border: `1.5px solid ${dia === d ? C.morado : C.borde}`, background: dia === d ? C.morado : '#fff', color: dia === d ? '#fff' : C.texto, fontWeight: 800, cursor: 'pointer' }}>{etiquetaDia(d)}</button>
          ))}
        </div>
        <label style={etiqueta}>U otra fecha</label>
        <input type="date" min={hoy} value={dia} onChange={e => setDia(e.target.value)} style={input}/>
        <label style={etiqueta}>Nota (opcional)</label>
        <input value={nota} onChange={e => setNota(e.target.value)} style={input} placeholder="Ej: después de las 5, le pagan el viernes"/>
        {error && <div style={{ marginTop: 10, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="submit" disabled={guardando} style={{ ...btn(C.morado), width: '100%', marginTop: 14 }}>{guardando ? 'Guardando…' : dia ? `Cobrarle el ${fechaCorta(dia)}` : 'Guardar'}</button>
        {acuerdo && acuerdo.fecha_cobro >= hoy && <button type="button" onClick={quitar} style={{ ...btn('#fff', C.rojo), width: '100%', marginTop: 8, border: `1.5px solid ${C.rojo}` }}>Quitar fecha acordada</button>}
        <div style={{ color: C.muted, fontSize: '.82rem', marginTop: 8 }}>Hasta ese día no sale en la ruta. Ese día sale primero con "Dijo que pagaba hoy".</div>
      </form>
    </Ventana>
  )
}

// Texto de la ruta del día para mandarlo por WhatsApp a quien va a recoger
function textoRuta(fecha, ruta, ubicaciones) {
  const lineas = [`🛵 *Ruta de cobro · ${fechaLarga(fecha)}*`, `${ruta.length} ${ruta.length === 1 ? 'cliente' : 'clientes'}`, '']
  ruta.forEach(({ c, e, motivo }, i) => {
    const cobrar = e.vencido ? e.saldo : e.atraso + e.faltaHoy
    lineas.push(`*${i + 1}. ${c?.nombre || 'Cliente'}* — cobrar ${pesos(cobrar)}`)
    lineas.push(`   ${motivo}${c?.telefono ? ` · 📞 ${c.telefono}` : ''}`)
    ubicaciones.filter(u => u.cliente_id === c?.id).forEach(u => {
      lineas.push(`   📍 ${u.nombre}${u.direccion ? ': ' + u.direccion : ''}${u.nota ? ' (' + u.nota + ')' : ''}`)
      lineas.push(`   ${linkMapa(u)}`)
    })
    lineas.push('')
  })
  return lineas.join('\n')
}

// ═══════════════════════ Editar todo (cliente y préstamo) ═══════════════════════
// Con cuidado: primero se editan los campos, luego se revisa la lista "antes → después"
// y solo se guarda después de marcar que se revisó. Todo queda en el historial.
function VentanaEditar({ prestamo, cliente, pagos, clientes, onCerrar, onGuardado }) {
  const [paso, setPaso] = useState('editar') // editar | revisar
  const [nombre, setNombre] = useState(cliente?.nombre || '')
  const [telefono, setTelefono] = useState(cliente?.telefono || '')
  const [monto, setMonto] = useState(String(Number(prestamo.monto)))
  const [pct, setPct] = useState(String(Number(prestamo.interes_pct)))
  const [frec, setFrec] = useState(frecuenciaDe(prestamo))
  const [cuota, setCuota] = useState(String(Number(prestamo.cuota_diaria)))
  const [num, setNum] = useState(prestamo.num_cuotas ? String(prestamo.num_cuotas) : '')
  const [diaCobro, setDiaCobro] = useState(prestamo.dia_cobro ?? null)
  const [fechaP, setFechaP] = useState(prestamo.fecha_prestamo)
  const [inicio, setInicio] = useState(prestamo.fecha_inicio)
  const [nota, setNota] = useState(prestamo.nota || '')
  const [revisado, setRevisado] = useState(false)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  const m = soloNumero(monto), q = soloNumero(cuota), pc = Number(pct) || 0
  const nuevo = {
    ...prestamo, monto: m, interes_pct: pc, total: Math.round(m * (1 + pc / 100)), cuota_diaria: q, frecuencia: frec,
    num_cuotas: frec === 'diario' ? null : soloNumero(num), dia_cobro: usaDiaFijo(frec) ? diaCobro : null,
    fecha_prestamo: fechaP, fecha_inicio: inicio, nota: nota.trim() || null,
  }
  const hoy = hoyCol()
  const antesE = estadoPrestamo(prestamo, pagos, hoy)
  const despuesE = estadoPrestamo(nuevo, pagos, hoy)
  const planNuevo = cronograma(nuevo)
  const txtFrec = p => textoFrecuencia(p)

  // Lista de cambios (solo lo que cambió)
  const cambios = []
  const agregar = (campo, antes, despues, grave = false) => { if (String(antes ?? '') !== String(despues ?? '')) cambios.push({ campo, antes: antes || '—', despues: despues || '—', grave }) }
  agregar('Nombre', cliente?.nombre, nombre.trim())
  agregar('Celular', cliente?.telefono, telefono.trim())
  agregar('Préstamo', pesos(prestamo.monto), pesos(m), true)
  agregar('Interés', `${Number(prestamo.interes_pct)}%`, `${pc}%`, true)
  agregar('Forma de pago', txtFrec(prestamo), txtFrec(nuevo), true)
  agregar('Cuota', pesos(prestamo.cuota_diaria), pesos(q), true)
  if (frec !== 'diario' || frecuenciaDe(prestamo) !== 'diario') agregar('# de cuotas', prestamo.num_cuotas, nuevo.num_cuotas)
  agregar('Fecha del préstamo', fechaCorta(prestamo.fecha_prestamo), fechaCorta(fechaP))
  agregar('Primer cobro', fechaCorta(prestamo.fecha_inicio), fechaCorta(inicio))
  agregar('Nota', prestamo.nota, nota.trim())

  function revisar() {
    setError('')
    if (!nombre.trim()) return setError('El nombre no puede quedar vacío.')
    if (!m) return setError('Escribe el valor del préstamo.')
    if (!q) return setError('Escribe la cuota.')
    if (frec !== 'diario' && !soloNumero(num)) return setError(`Escribe cuántas ${FRECUENCIAS[frec].cadaPl} son.`)
    if (frec !== 'diario' && planNuevo.reduce((s, x) => s + x.valor, 0) < nuevo.total) return setError(`Con esas cuotas no alcanza para los ${pesos(nuevo.total)}.`)
    if (!cambios.length) return setError('No cambiaste nada.')
    setRevisado(false); setPaso('revisar')
  }
  async function guardar() {
    setGuardando(true); setError('')
    if (nombre.trim() !== (cliente?.nombre || '') || telefono.trim() !== (cliente?.telefono || '')) {
      const { error: e1 } = await supabase.from('prest_clientes').update({ nombre: nombre.trim(), telefono: telefono.trim() || null }).eq('id', cliente.id)
      if (e1) { setGuardando(false); return setError('No se pudo guardar el cliente. No se cambió nada del préstamo.') }
    }
    const { error: e2 } = await supabase.from('prest_prestamos').update({
      monto: nuevo.monto, interes_pct: nuevo.interes_pct, cuota_diaria: nuevo.cuota_diaria, frecuencia: nuevo.frecuencia,
      num_cuotas: nuevo.num_cuotas, dia_cobro: nuevo.dia_cobro, fecha_prestamo: nuevo.fecha_prestamo, fecha_inicio: nuevo.fecha_inicio, nota: nuevo.nota,
    }).eq('id', prestamo.id)
    setGuardando(false)
    if (e2) return setError(msgGuardado(e2, 'No se pudo guardar el préstamo'))
    onGuardado()
  }

  const otroConEseNombre = nombre.trim() && clientes.some(c => c.id !== cliente?.id && c.nombre.trim().toLowerCase() === nombre.trim().toLowerCase())

  if (paso === 'revisar') {
    return (
      <Ventana titulo="Revisa los cambios" onCerrar={onCerrar}>
        <div style={{ color: C.texto2, marginBottom: 10 }}>Esto es lo que va a cambiar. Si algo está mal, vuelve a editar.</div>
        <div style={{ display: 'grid', gap: 8 }}>
          {cambios.map(cb => (
            <div key={cb.campo} style={{ ...caja, padding: '10px 12px', borderLeft: `5px solid ${cb.grave ? C.ambar : C.morado2}` }}>
              <div style={{ fontWeight: 800, color: C.texto2, fontSize: '.85rem' }}>{cb.campo}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                <span style={{ color: C.rojo, textDecoration: 'line-through' }}>{cb.antes}</span>
                <span style={{ color: C.muted }}>→</span>
                <b style={{ color: C.verde }}>{cb.despues}</b>
              </div>
            </div>
          ))}
        </div>
        {(antesE.total !== despuesE.total || antesE.saldo !== despuesE.saldo || cambios.some(cb => cb.grave)) && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 14, background: C.ambarSuave }}>
            <div style={{ fontWeight: 900, color: C.ambar }}>⚠️ Esto cambia las cuentas del cliente</div>
            <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
              <Fila t="Total a pagar" v={`${pesos(antesE.total)} → ${pesos(despuesE.total)}`}/>
              <Fila t="Le falta" v={`${pesos(antesE.saldo)} → ${pesos(despuesE.saldo)}`}/>
              <Fila t="Plan" v={textoPlan(planNuevo, frec)}/>
              <div style={{ color: C.texto2, fontSize: '.85rem' }}>Los pagos que ya hizo ({pesos(antesE.pagado)}) se mantienen. Los días atrasados se recalculan con el plan nuevo.</div>
            </div>
          </div>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, padding: 12, borderRadius: 14, background: '#fff', border: `1.5px solid ${revisado ? C.verde : C.borde}`, cursor: 'pointer', fontWeight: 800 }}>
          <input type="checkbox" checked={revisado} onChange={e => setRevisado(e.target.checked)} style={{ width: 22, height: 22 }}/>
          Revisé los cambios y están bien
        </label>
        {error && <div style={{ marginTop: 10, color: C.rojo, fontWeight: 700 }}>{error}</div>}
        <button type="button" disabled={!revisado || guardando} onClick={guardar} style={{ ...btn(C.verde), width: '100%', marginTop: 12, opacity: !revisado || guardando ? .5 : 1 }}>{guardando ? 'Guardando…' : `Guardar ${cambios.length} ${cambios.length === 1 ? 'cambio' : 'cambios'}`}</button>
        <button type="button" onClick={() => setPaso('editar')} style={{ ...btn('#fff', C.texto), width: '100%', marginTop: 8, border: `1px solid ${C.borde}` }}>← Volver a editar</button>
      </Ventana>
    )
  }

  return (
    <Ventana titulo={`✏️ Editar · ${cliente?.nombre || ''}`} onCerrar={onCerrar}>
      <div style={{ padding: '8px 12px', borderRadius: 12, background: C.moradoSuave, color: C.morado, fontWeight: 700, fontSize: '.9rem' }}>
        Cambia lo que necesites. Antes de guardar te muestro todo lo que va a cambiar.
      </div>

      <h3 style={{ margin: '16px 0 0', color: C.texto }}>Cliente</h3>
      <label style={etiqueta}>Nombre</label>
      <input value={nombre} onChange={e => setNombre(e.target.value)} style={input}/>
      {otroConEseNombre && <div style={{ marginTop: 6, color: C.ambar, fontWeight: 700, fontSize: '.88rem' }}>Ojo: ya hay otro cliente con ese nombre.</div>}
      <label style={etiqueta}>Celular</label>
      <input inputMode="tel" value={telefono} onChange={e => setTelefono(e.target.value.replace(/[^\d ]/g, ''))} style={input} placeholder="300 123 4567"/>

      <h3 style={{ margin: '20px 0 0', color: C.texto }}>Préstamo</h3>
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
        <div>
          <label style={etiqueta}>Valor prestado</label>
          <input inputMode="numeric" value={conPuntos(monto)} onChange={e => setMonto(e.target.value)} style={{ ...input, fontWeight: 800 }}/>
        </div>
        <div>
          <label style={etiqueta}>Interés %</label>
          <input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value.replace(/[^\d.]/g, ''))} style={input}/>
        </div>
      </div>
      <label style={etiqueta}>Fecha del préstamo</label>
      <input type="date" value={fechaP} onChange={e => e.target.value && setFechaP(e.target.value)} style={input}/>

      <PlanPago monto={monto} pct={pc} frec={frec} setFrec={setFrec} cuota={cuota} setCuota={setCuota} num={num} setNum={setNum}
        inicio={inicio} setInicio={setInicio} fechaBase={fechaP} paso={null} diaCobro={diaCobro} setDiaCobro={setDiaCobro}/>

      <label style={etiqueta}>Nota</label>
      <input value={nota} onChange={e => setNota(e.target.value)} style={input}/>

      {error && <div style={{ marginTop: 12, color: C.rojo, fontWeight: 700 }}>{error}</div>}
      <button type="button" onClick={revisar} style={{ ...btn(C.morado), width: '100%', marginTop: 16 }}>Revisar cambios ({cambios.length})</button>
      <button type="button" onClick={onCerrar} style={{ ...btn('#fff', C.texto), width: '100%', marginTop: 8, border: `1px solid ${C.borde}` }}>Cancelar sin cambiar nada</button>
    </Ventana>
  )
}

// ═══════════════════════ Página ═══════════════════════
// ═══════════════════════ Gastos y ganancias del mes ═══════════════════════
// Ganancia por intereses = la parte de cada pago que es interés (o recargo), no el capital.
// Ganancia libre = intereses − gastos. Aparte, cuánta plata entró y salió de verdad en el mes.
const CATEG_GASTO = [
  { k: 'gasolina', t: 'Gasolina', icono: '⛽', ej: 'Ej: tanqueada moto' },
  { k: 'compras', t: 'Compras', icono: '🛒', ej: 'Ej: cuaderno, recarga' },
  { k: 'otros', t: 'Otros', icono: '📦', ej: 'Ej: arreglo moto' },
]
const CATEG_TXT = Object.fromEntries(CATEG_GASTO.map(c => [c.k, c]))
const MESES_NOM = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const nombreMes = m => { const [a, n] = m.split('-').map(Number); return `${MESES_NOM[n - 1]} ${a}` }
const moverMes = (m, d) => { const [a, n] = m.split('-').map(Number); const t = a * 12 + (n - 1) + d; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}` }
const MEDIO_NO_CAJA = new Set(['anterior', 'renovacion'])

function resumenMes(mes, prestamos, pagos, gastos) {
  const enMes = f => String(f || '').slice(0, 7) === mes
  const porId = new Map(prestamos.map(p => [p.id, p]))
  let cobrado = 0, intereses = 0
  pagos.forEach(pg => {
    if (!enMes(pg.fecha)) return
    const p = porId.get(pg.prestamo_id)
    if (!p) return
    const medios = Array.isArray(pg.medios) && pg.medios.length ? pg.medios : [{ medio: 'efectivo', valor: pg.valor }]
    const antes = medios.filter(m => m.medio === 'anterior').reduce((s, m) => s + Number(m.valor || 0), 0)
    cobrado += medios.filter(m => !MEDIO_NO_CAJA.has(m.medio)).reduce((s, m) => s + Number(m.valor || 0), 0)
    const monto = Number(p.monto) || 0
    const total = (Number(p.total) || monto) + (p.recargos || []).reduce((s, r) => s + Number(r.valor || 0), 0)
    const valor = Math.max(0, Number(pg.valor || 0) - antes) // lo pagado antes de la app no cuenta en este mes
    if (total > 0) intereses += valor * (total - monto) / total
  })
  const prestadoLista = prestamos.filter(p => enMes(p.fecha_prestamo))
  const prestado = prestadoLista.reduce((s, p) => s + Number(p.entregado ?? p.monto ?? 0), 0)
  const delMes = gastos.filter(g => enMes(g.fecha))
  const totalGastos = delMes.reduce((s, g) => s + Number(g.valor || 0), 0)
  const porCateg = Object.fromEntries(CATEG_GASTO.map(c => [c.k, delMes.filter(g => g.categoria === c.k).reduce((s, g) => s + Number(g.valor || 0), 0)]))
  return {
    cobrado: Math.round(cobrado), intereses: Math.round(intereses), prestado, numPrestamos: prestadoLista.length,
    gastos: totalGastos, porCateg, lista: [...delMes].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.created_at || '').localeCompare(a.created_at || '')),
    libre: Math.round(intereses) - totalGastos, caja: Math.round(cobrado) - prestado - totalGastos,
  }
}

function FilaConta({ icono, texto, valor, signo, color, fuerte }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${C.borde}` }}>
      <span style={{ width: 26, textAlign: 'center', fontSize: '1.1rem' }}>{icono}</span>
      <span style={{ flex: 1, color: C.texto2, fontWeight: fuerte ? 800 : 600 }}>{texto}</span>
      <span style={{ fontWeight: 900, color: color || C.texto, fontSize: fuerte ? '1.1rem' : '1rem', whiteSpace: 'nowrap' }}>{signo}{pesos(Math.abs(valor))}</span>
    </div>
  )
}

function VentanaContabilidad({ prestamos, pagos, gastos, sinTabla, onCerrar, onCambio }) {
  const [mes, setMes] = useState(hoyCol().slice(0, 7))
  const [form, setForm] = useState(false)
  const [valor, setValor] = useState('')
  const [categoria, setCategoria] = useState('gasolina')
  const [fechaG, setFechaG] = useState(hoyCol())
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [borrar, setBorrar] = useState(null)
  const r = useMemo(() => resumenMes(mes, prestamos, pagos, gastos), [mes, prestamos, pagos, gastos])
  const esteMes = mes === hoyCol().slice(0, 7)

  async function guardar() {
    const v = soloNumero(valor)
    if (!v) return setError('Escribe cuánto fue el gasto')
    setGuardando(true); setError('')
    const { error: err } = await supabase.from('prest_gastos').insert({ fecha: fechaG, categoria, valor: v, nota: nota.trim() || null })
    setGuardando(false)
    if (err) return setError(msgGuardado(err, 'No se pudo guardar el gasto'))
    setValor(''); setNota(''); setForm(false); setMes(fechaG.slice(0, 7))
    onCambio()
  }
  async function eliminar(id) {
    const { error: err } = await supabase.from('prest_gastos').delete().eq('id', id)
    setBorrar(null)
    if (err) return setError(msgGuardado(err, 'No se pudo borrar el gasto'))
    onCambio()
  }

  return (
    <Ventana titulo="📊 Gastos y ganancias" onCerrar={onCerrar}>
      {sinTabla && (
        <div style={{ padding: 12, borderRadius: 14, background: C.ambarSuave, color: C.ambar, fontWeight: 700, fontSize: '.9rem', margin: '6px 0 10px' }}>
          Para anotar gastos falta correr la última versión de migracion_prestamos_lorena.sql en Supabase.
        </div>
      )}
      <div style={{ ...caja, padding: 8, display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <button type="button" aria-label="Mes anterior" onClick={() => setMes(moverMes(mes, -1))} style={{ ...btn(C.moradoSuave, C.morado), width: 48, padding: 0, fontSize: '1.4rem' }}>‹</button>
        <div style={{ flex: 1, textAlign: 'center', fontWeight: 900, fontSize: '1.15rem' }}>{nombreMes(mes)}{esteMes ? <div style={{ fontSize: '.75rem', color: C.muted, fontWeight: 700 }}>este mes</div> : null}</div>
        <button type="button" aria-label="Mes siguiente" onClick={() => setMes(moverMes(mes, 1))} disabled={esteMes} style={{ ...btn(C.moradoSuave, C.morado), width: 48, padding: 0, fontSize: '1.4rem', opacity: esteMes ? .35 : 1 }}>›</button>
      </div>

      {/* Ganancia libre */}
      <div style={{ ...caja, padding: 16, marginTop: 12, textAlign: 'center', background: r.libre >= 0 ? C.verdeSuave : C.rojoSuave, borderColor: r.libre >= 0 ? '#bfe6cf' : '#f5c2c2' }}>
        <div style={{ fontWeight: 800, color: C.texto2, fontSize: '.9rem' }}>Ganancia libre del mes</div>
        <div style={{ fontWeight: 900, fontSize: '2.2rem', color: r.libre >= 0 ? C.verde : C.rojo, lineHeight: 1.15 }}>{r.libre < 0 ? '−' : ''}{pesos(Math.abs(r.libre))}</div>
        <div style={{ color: C.texto2, fontSize: '.85rem' }}>Intereses ganados {pesos(r.intereses)} − gastos {pesos(r.gastos)}</div>
      </div>

      {/* Plata que entró y salió */}
      <div style={{ ...caja, padding: '10px 14px', marginTop: 12 }}>
        <div style={{ fontWeight: 900, padding: '2px 0 8px' }}>Plata del mes</div>
        <FilaConta icono="💰" texto="Entró (cobros)" valor={r.cobrado} signo="+" color={C.verde}/>
        <FilaConta icono="📤" texto={`Se prestó${r.numPrestamos ? ` (${r.numPrestamos})` : ''}`} valor={r.prestado} signo="−" color={C.morado}/>
        <FilaConta icono="💸" texto="Gastos" valor={r.gastos} signo="−" color={C.rojo}/>
        <FilaConta icono="🏦" texto="Quedó en caja" valor={r.caja} signo={r.caja < 0 ? '−' : ''} color={r.caja < 0 ? C.rojo : C.texto} fuerte/>
        <div style={{ color: C.muted, fontSize: '.78rem', marginTop: 6, lineHeight: 1.4 }}>Las renovaciones y lo pagado antes de pasar a la app no cuentan como plata que entró. En lo prestado se cuenta lo que de verdad se entregó.</div>
      </div>

      {/* Gastos */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '18px 0 8px' }}>
        <h3 style={{ margin: 0, flex: 1, color: C.texto }}>Gastos de {MESES_NOM[Number(mes.slice(5)) - 1].toLowerCase()}</h3>
        {!form && <button type="button" onClick={() => { setForm(true); setError(''); if (!esteMes) setFechaG(`${mes}-01`); else setFechaG(hoyCol()) }} disabled={sinTabla} style={{ ...btn(C.rojo), height: 44, fontSize: '.98rem', opacity: sinTabla ? .5 : 1 }}>＋ Anotar gasto</button>}
      </div>

      {form && (
        <div style={{ ...caja, padding: 14, marginBottom: 12, borderColor: C.rojo }}>
          <label style={{ ...etiqueta, marginTop: 0 }}>¿En qué fue?</label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {CATEG_GASTO.map(c => (
              <button key={c.k} type="button" onClick={() => setCategoria(c.k)}
                style={{ height: 64, borderRadius: 14, border: `2px solid ${categoria === c.k ? C.rojo : C.borde}`, background: categoria === c.k ? C.rojoSuave : '#fff', color: C.texto, fontWeight: 800, cursor: 'pointer', fontSize: '.95rem' }}>
                <div style={{ fontSize: '1.3rem' }}>{c.icono}</div>{c.t}
              </button>
            ))}
          </div>
          <label style={etiqueta}>¿Cuánto fue?</label>
          <input inputMode="numeric" value={conPuntos(valor)} onChange={ev => setValor(ev.target.value)} placeholder="$ 0" style={{ ...input, fontSize: '1.3rem', fontWeight: 800 }} autoFocus/>
          <label style={etiqueta}>Fecha</label>
          <input type="date" value={fechaG} max={hoyCol()} onChange={ev => setFechaG(ev.target.value || hoyCol())} style={input}/>
          <label style={etiqueta}>Nota (opcional)</label>
          <input value={nota} onChange={ev => setNota(ev.target.value)} maxLength={120} placeholder={CATEG_TXT[categoria]?.ej} style={input}/>
          {error && <div style={{ color: C.rojo, fontWeight: 700, marginTop: 10 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button type="button" onClick={() => { setForm(false); setError('') }} style={{ ...btn('#fff', C.texto), border: `1.5px solid ${C.borde}`, flex: 1 }}>Cancelar</button>
            <button type="button" onClick={guardar} disabled={guardando} style={{ ...btn(C.rojo), flex: 2 }}>{guardando ? 'Guardando…' : 'Guardar gasto'}</button>
          </div>
        </div>
      )}
      {!form && error && <div style={{ color: C.rojo, fontWeight: 700, marginBottom: 10 }}>{error}</div>}

      {r.gastos > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {CATEG_GASTO.filter(c => r.porCateg[c.k] > 0).map(c => (
            <span key={c.k} style={{ padding: '7px 11px', borderRadius: 999, background: '#fff', border: `1px solid ${C.borde}`, fontWeight: 800, fontSize: '.9rem' }}>{c.icono} {c.t} {pesos(r.porCateg[c.k])}</span>
          ))}
        </div>
      )}

      {r.lista.length === 0 ? (
        <div style={{ ...caja, padding: 16, textAlign: 'center', color: C.muted }}>No hay gastos anotados en este mes.</div>
      ) : (
        <div style={{ ...caja, padding: '4px 14px' }}>
          {r.lista.map((g, i) => {
            const c = CATEG_TXT[g.categoria] || CATEG_TXT.otros
            return (
              <div key={g.id} style={{ padding: '10px 0', borderTop: i ? `1px solid ${C.borde}` : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: '1.3rem', width: 28, textAlign: 'center' }}>{c.icono}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800 }}>{c.t}{g.nota ? <span style={{ fontWeight: 600, color: C.texto2 }}> · {g.nota}</span> : null}</div>
                    <div style={{ color: C.muted, fontSize: '.82rem' }}>{fechaCorta(g.fecha)}</div>
                  </div>
                  <span style={{ fontWeight: 900, color: C.rojo, whiteSpace: 'nowrap' }}>−{pesos(g.valor)}</span>
                  <button type="button" aria-label="Borrar gasto" onClick={() => setBorrar(borrar === g.id ? null : g.id)} style={{ width: 40, height: 40, borderRadius: 12, border: `1px solid ${C.borde}`, background: '#fff', cursor: 'pointer', fontSize: '1rem' }}>🗑️</button>
                </div>
                {borrar === g.id && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, padding: 10, borderRadius: 12, background: C.rojoSuave }}>
                    <span style={{ flex: 1, fontWeight: 700, color: C.rojo, fontSize: '.92rem' }}>¿Borrar este gasto?</span>
                    <button type="button" onClick={() => setBorrar(null)} style={{ ...btn('#fff', C.texto), height: 40, fontSize: '.9rem', border: `1px solid ${C.borde}` }}>No</button>
                    <button type="button" onClick={() => eliminar(g.id)} style={{ ...btn(C.rojo), height: 40, fontSize: '.9rem' }}>Sí, borrar</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Ventana>
  )
}

export default function PrestamosPage() {
  const navigate = useNavigate()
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
  const [noPagos, setNoPagos] = useState([])
  const [marcandoId, setMarcandoId] = useState(null)
  const [cobros, setCobros] = useState([])
  const [cobrarIds, setCobrarIds] = useState(null) // lista de préstamos a cobrar por WhatsApp
  const [moraId, setMoraId] = useState(null)
  const [ubicaciones, setUbicaciones] = useState([])
  const [ubicClienteId, setUbicClienteId] = useState(null)
  const [acuerdos, setAcuerdos] = useState([])
  const [acuerdoId, setAcuerdoId] = useState(null)
  const [editarId, setEditarId] = useState(null)
  const [renovarId, setRenovarId] = useState(null)
  const [verEjercicio, setVerEjercicio] = useState(false)
  const [gastos, setGastos] = useState([])
  const [sinTablaGastos, setSinTablaGastos] = useState(false)
  const [verConta, setVerConta] = useState(false)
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

  const resumenDelMes = useMemo(() => resumenMes(hoyCol().slice(0, 7), prestamos, pagos, gastos), [prestamos, pagos, gastos])

  const cargar = useCallback(async () => {
    const [c, p, g, n, k, rc, ub, ac, gs] = await Promise.all([
      supabase.from('prest_clientes').select('*').order('nombre'),
      supabase.from('prest_prestamos').select('*').neq('estado', 'anulado').order('created_at'),
      supabase.from('prest_pagos').select('*').order('fecha'),
      supabase.from('prest_no_pagos').select('*'),
      supabase.from('prest_cobros').select('id, prestamo_id, fecha, created_at').gte('fecha', sumarDias(hoyCol(), -60)),
      supabase.from('prest_recargos').select('*').order('fecha'),
      supabase.from('prest_ubicaciones').select('*').order('created_at'),
      supabase.from('prest_acuerdos').select('*').gte('fecha_cobro', sumarDias(hoyCol(), -60)).order('created_at'),
      supabase.from('prest_gastos').select('*').order('fecha'),
    ])
    setGastos(gs.error ? [] : (gs.data || [])); setSinTablaGastos(!!gs.error)
    setAcuerdos(ac.error ? [] : (ac.data || []))
    setUbicaciones(ub.error ? [] : (ub.data || []))
    const recargos = rc.error ? [] : (rc.data || [])
    setClientes(c.data || []); setPrestamos((p.data || []).map(x => ({ ...x, recargos: recargos.filter(r => r.prestamo_id === x.id) }))); setPagos(g.data || []); setNoPagos(n.error ? [] : (n.data || [])); setCobros(k.error ? [] : (k.data || []))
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
    const r = { atrasados: 0, deudaAtraso: 0, pendientes: 0, faltaHoy: 0, cobradoDia: 0, pagaronDia: 0, prestadoActivo: 0, porCobrar: 0, noPagaron: 0 }
    filas.forEach(({ e, p }) => {
      if (!e.pagadoDia && noPagos.some(x => x.prestamo_id === p.id && x.fecha === fecha)) r.noPagaron++
      if (e.tipo === 'atrasado') { r.atrasados++; r.deudaAtraso += e.atraso }
      if (e.faltaHoy > 0) { r.pendientes++; r.faltaHoy += e.faltaHoy }
      if (e.pagadoDia > 0) { r.pagaronDia++; r.cobradoDia += e.pagadoDia }
      if (e.saldo > 0) { r.prestadoActivo += Number(p.monto); r.porCobrar += e.saldo }
    })
    return r
  }, [filas, noPagos, fecha])

  const ORDEN = { atrasado: 0, pendiente: 1, aldia: 2, espera: 3, pagado: 4 }
  // Último "cuándo se le cobra" de cada préstamo
  const acuerdoDe = pid => { const l = acuerdos.filter(x => x.prestamo_id === pid); return l[l.length - 1] || null }
  // Ruta del día: los vencidos, los atrasados, a los que les toca ese día y los que dijeron que pagaban ese día.
  // Si un atrasado dijo otro día más adelante, no sale hasta ese día.
  const ruta = filas.map(f => {
    if (f.e.saldo <= 0 || f.e.tipo === 'espera' || f.e.pagadoDia > 0) return null
    const ac = acuerdoDe(f.p.id)
    if (ac && ac.fecha_cobro === fecha) return { ...f, motivo: `📅 Dijo que pagaba hoy${ac.nota ? ' (' + ac.nota + ')' : ''}`, orden: 0 }
    if (ac && ac.fecha_cobro > fecha) return null
    if (f.e.vencido) return { ...f, motivo: `⏰ Vencido desde el ${fechaCorta(f.e.vence)}`, orden: 1 }
    if (f.e.tipo === 'atrasado') return { ...f, motivo: `Atrasado ${f.e.cuotasAtraso} ${f.e.cuotasAtraso === 1 ? FRECUENCIAS[f.e.frec].cada : FRECUENCIAS[f.e.frec].cadaPl}`, orden: 2 }
    if (f.e.tipo === 'pendiente') return { ...f, motivo: 'Le toca pagar hoy', orden: 3 }
    return null
  }).filter(Boolean).sort((a, b) => (a.orden - b.orden) || (b.e.atraso - a.e.atraso))
  const enRuta = new Set(ruta.map(x => x.p.id))
  const nVencidos = filas.filter(f => f.e.vencido).length
  const porCobrar = filas.filter(f => f.e.saldo > 0 && (f.e.tipo === 'atrasado' || f.e.tipo === 'pendiente')).sort((a, b) => b.e.atraso - a.e.atraso)
  const noPagoDe = (prestamoId, dia) => noPagos.find(x => x.prestamo_id === prestamoId && x.fecha === dia)
  const visibles = filas
    .filter(f => filtro === 'todos' || (filtro === 'ruta' && enRuta.has(f.p.id)) || (filtro === 'vencidos' && f.e.vencido) || (filtro === 'atrasados' && f.e.tipo === 'atrasado') || (filtro === 'pendientes' && f.e.faltaHoy > 0) || (filtro === 'aldia' && f.e.tipo === 'aldia') || (filtro === 'pagados' && f.e.tipo === 'pagado') || (filtro === 'pagaron' && f.e.pagadoDia > 0) || (filtro === 'nopagaron' && !f.e.pagadoDia && !!noPagoDe(f.p.id, fecha)))
    .filter(f => !buscar.trim() || (f.c?.nombre || '').toLowerCase().includes(buscar.trim().toLowerCase()))
    .sort((a, b) => (ORDEN[a.e.tipo] - ORDEN[b.e.tipo]) || (b.e.atraso - a.e.atraso) || (a.c?.nombre || '').localeCompare(b.c?.nombre || ''))

  useEffect(() => {
    if (!deshacer) return
    const t = setTimeout(() => setDeshacer(null), deshacer.prestamoId ? 25000 : 12000)
    return () => clearTimeout(t)
  }, [deshacer])
  // Recibo por WhatsApp: al celular del cliente si lo tiene; si no, se escoge a quién enviarlo
  async function enviarRecibo(prestamoId, pagoId) {
    const pr = prestamos.find(x => x.id === prestamoId)
    if (!pr) return
    const cli = porCliente[pr.cliente_id]
    const lista = pagosDe[pr.id] || []
    const texto = mensajeRecibo({ cliente: cli, p: pr, e: estadoPrestamo(pr, lista, hoyCol()), pagos: lista, pago: lista.find(x => x.id === pagoId) })
    if (telefonoWa(cli?.telefono)) { window.open(linkWhatsApp(cli.telefono, texto), '_blank', 'noopener'); return }
    try { if (navigator.share) { await navigator.share({ text: texto }); return } } catch { return }
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')
  }
  async function deshacerPago() {
    const d = deshacer
    setDeshacer(null)
    if (!d?.id) return
    await supabase.from(d.tabla || 'prest_pagos').delete().eq('id', d.id)
    cargar()
  }
  async function marcarNoPago(p, nombre) {
    setMarcandoId(p.id)
    const { data, error } = await supabase.from('prest_no_pagos').insert({ prestamo_id: p.id, fecha }).select('id').single()
    setMarcandoId(null)
    if (error) { setDeshacer({ id: null, texto: 'No se pudo marcar. Intenta otra vez.' }); return }
    setDeshacer({ id: data?.id, tabla: 'prest_no_pagos', texto: `${nombre}: marcado NO pagó` })
    cargar()
  }
  async function quitarNoPago(marca) {
    await supabase.from('prest_no_pagos').delete().eq('id', marca.id)
    cargar()
  }

  if (sesion === undefined) return <div style={{ minHeight: '100vh', background: C.fondo }}/>
  if (!sesion) return <Navigate to="/jugador/login" replace/>
  if (tieneAcceso === null) return <div style={{ minHeight: '100vh', background: C.fondo, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted }}>Cargando…</div>
  if (tieneAcceso === false) {
    return (
      <div style={{ minHeight: '100vh', background: C.fondo, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
        <div style={{ ...caja, maxWidth: 400, padding: 24, textAlign: 'center' }}>
          <h2 style={{ marginTop: 0, color: C.texto }}>Esta cuenta no tiene acceso</h2>
          <div style={{ color: C.texto2 }}>{sesion.user?.email}</div>
          <button type="button" onClick={() => navigate('/jugador')} style={{ ...btn(C.morado), width: '100%', marginTop: 18 }}>Volver al inicio</button>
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
          <button type="button" onClick={() => setVerEjercicio(true)} style={{ ...btn(C.ambarSuave, C.ambar), height: 42, fontSize: '.95rem', padding: '0 12px' }}>🧮 Ejercicio</button>
          <button type="button" onClick={async () => { await supabase.auth.signOut(); navigate('/jugador/login', { replace: true }) }} style={{ ...btn('#fff', C.texto2), height: 42, border: `1px solid ${C.borde}`, fontSize: '.9rem', padding: '0 12px' }}>Salir</button>
        </div>

        {/* Gastos y ganancias del mes */}
        <button type="button" onClick={() => setVerConta(true)}
          style={{ ...caja, width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', marginBottom: 10, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
          <span style={{ width: 42, height: 42, borderRadius: 12, background: C.verdeSuave, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', flexShrink: 0 }}>📊</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 900, color: C.texto }}>Gastos y ganancias</span>
            <span style={{ display: 'block', color: C.texto2, fontSize: '.85rem' }}>Ganancia libre de {MESES_NOM[Number(hoyCol().slice(5, 7)) - 1].toLowerCase()}: <b style={{ color: resumenDelMes.libre >= 0 ? C.verde : C.rojo }}>{resumenDelMes.libre < 0 ? '−' : ''}{pesos(Math.abs(resumenDelMes.libre))}</b></span>
          </span>
          <span style={{ color: C.morado, fontWeight: 900, fontSize: '1.3rem' }}>›</span>
        </button>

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
        <button type="button" onClick={() => setFiltro(filtro === 'ruta' ? 'todos' : 'ruta')}
          style={{ ...btn(filtro === 'ruta' ? C.texto : C.morado), width: '100%', marginTop: 8, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          🛵 {filtro === 'ruta' ? 'Viendo la ruta del día · ver todos' : `Ruta del día: ${ruta.length} por recoger`}
        </button>
        {filtro === 'ruta' && ruta.length > 0 && (
          <div style={{ ...caja, marginTop: 8, padding: 12 }}>
            <div style={{ fontWeight: 900 }}>🛵 Ruta de {esHoy ? 'hoy' : fechaCorta(fecha)} · {ruta.length} {ruta.length === 1 ? 'cliente' : 'clientes'}</div>
            <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 2 }}>Por recoger: <b style={{ color: C.morado }}>{pesos(ruta.reduce((s2, x) => s2 + (x.e.vencido ? x.e.saldo : x.e.atraso + x.e.faltaHoy), 0))}</b> · primero los que dijeron que pagaban hoy, luego vencidos y atrasados.</div>
            <button type="button" onClick={async () => {
              const t = textoRuta(fecha, ruta, ubicaciones)
              try { if (navigator.share) { await navigator.share({ text: t }); return } } catch { return }
              window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, '_blank', 'noopener')
            }} style={{ ...btn('#25d366'), width: '100%', marginTop: 10, height: 48 }}>📤 Enviar la ruta a quien va a recoger</button>
          </div>
        )}
        {porCobrar.length > 0 && (
          <button type="button" onClick={() => setCobrarIds(porCobrar.map(f => f.p.id))}
            style={{ ...btn('#25d366'), width: '100%', marginTop: 8, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 8px 20px rgba(37,211,102,.3)' }}>
            💬 Cobrar por WhatsApp a los que deben ({porCobrar.length})
          </button>
        )}
        <div style={{ ...caja, marginTop: 8, padding: '12px 14px', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: C.texto2 }}>Prestado activo <b style={{ color: C.texto }}>{pesos(resumen.prestadoActivo)}</b></span>
          <span style={{ color: C.texto2 }}>Por cobrar <b style={{ color: C.morado }}>{pesos(resumen.porCobrar)}</b></span>
        </div>
        <button type="button" disabled={cargando}
          onClick={() => descargarPdfDelDia({ fecha, filas, noPagosDia: noPagos.filter(x => x.fecha === fecha), pagosDia: pagos.filter(x => x.fecha === fecha), prestamos, porCliente, resumen, usuario: sesion.user?.email?.replace('@golmebol.com', '') })}
          style={{ ...btn('#fff', C.morado), width: '100%', marginTop: 8, border: `1.5px solid ${C.morado}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: cargando ? .5 : 1 }}>
          📄 Descargar PDF del día (respaldo)
        </button>

        {/* Buscar y filtros */}
        <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar cliente…" style={{ ...input, marginTop: 12 }}/>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginTop: 8, paddingBottom: 4 }}>
          {[['todos', 'Todos'], ['ruta', `🛵 Ruta del día (${ruta.length})`], ['vencidos', `⏰ Vencidos (${nVencidos})`], ['atrasados', 'Atrasados'], ['pendientes', 'Faltan'], ['nopagaron', `No pagaron${resumen.noPagaron ? ' (' + resumen.noPagaron + ')' : ''}`], ['aldia', 'Al día'], ['pagaron', 'Pagaron'], ['pagados', 'Terminaron']].map(([k, t]) => (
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
                    <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      <Chip tipo={e.tipo} e={e}/>
                      {e.vencido && <span style={{ padding: '6px 10px', borderRadius: 999, background: C.rojo, color: '#fff', fontWeight: 900, fontSize: '.8rem' }}>⏰ VENCIDO {fechaCorta(e.vence)}</span>}
                      {e.saldo > 0 && (() => {
                        const ac = acuerdoDe(p.id)
                        const vigente = ac && ac.fecha_cobro >= fecha
                        if (!vigente && e.tipo !== 'atrasado' && !e.vencido) return null
                        return (
                          <span role="button" tabIndex={0} onClick={ev => { ev.stopPropagation(); setAcuerdoId(p.id) }}
                            style={{ padding: '6px 10px', borderRadius: 999, background: vigente ? C.ambarSuave : '#fff', border: `1.5px ${vigente ? 'solid' : 'dashed'} ${C.ambar}`, color: C.ambar, fontWeight: 800, fontSize: '.82rem', cursor: 'pointer' }}>
                            📅 {vigente ? (ac.fecha_cobro === fecha ? 'Dijo que pagaba hoy' : `Cobrar ${fechaCorta(ac.fecha_cobro)}`) : 'Cuándo cobrar'}
                          </span>
                        )
                      })()}
                      {(() => {
                        const n = ubicaciones.filter(u => u.cliente_id === p.cliente_id).length
                        return (
                          <span role="button" tabIndex={0} onClick={ev => { ev.stopPropagation(); setUbicClienteId(p.cliente_id) }}
                            style={{ padding: '6px 10px', borderRadius: 999, background: n ? C.moradoSuave : '#fff', border: `1.5px ${n ? 'solid' : 'dashed'} ${C.morado}`, color: C.morado, fontWeight: 800, fontSize: '.82rem', cursor: 'pointer' }}>
                            📍 {n ? `${n} ${n === 1 ? 'ubicación' : 'ubicaciones'}` : 'Marcar ubicación'}
                          </span>
                        )
                      })()}
                      {(e.tipo === 'atrasado' || e.tipo === 'pendiente') && (
                        cobros.some(x => x.prestamo_id === p.id && x.fecha === hoyCol())
                          ? <span style={{ padding: '6px 10px', borderRadius: 999, background: C.verdeSuave, color: C.verde, fontWeight: 800, fontSize: '.82rem' }}>💬 Cobrado hoy</span>
                          : <span role="button" tabIndex={0} onClick={ev => { ev.stopPropagation(); setCobrarIds([p.id]) }} style={{ padding: '6px 10px', borderRadius: 999, background: '#25d366', color: '#fff', fontWeight: 800, fontSize: '.82rem', cursor: 'pointer' }}>💬 Cobrar</span>
                      )}
                    </div>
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
                  <Dato t={FRECUENCIAS[e.frec].t + (usaDiaFijo(e.frec) && p.dia_cobro != null ? ' · ' + DIAS_SEMANA[p.dia_cobro].slice(0, 3) : '')} v={pesos(e.cuota)}/>
                </div>
                <Barra pagado={e.pagado} total={e.total}/>
              </button>
              {fecha === hoyCol() && <AvisoMora mora={moraPendiente(p, pagosDe[p.id] || [], fecha)} onAplicar={() => setMoraId(p.id)}/>}
              {e.saldo > 0 && (
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  {e.pagadoDia > 0 ? (<>
                    <div style={{ flex: 1, height: 48, borderRadius: 14, background: C.verdeSuave, color: C.verde, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✓ Pagó {pesos(e.pagadoDia)}</div>
                    <button type="button" onClick={() => setPagoAbierto({ prestamoId: p.id })} style={{ ...btn(C.moradoSuave, C.morado), height: 48, fontSize: '.95rem' }}>+ Otro pago</button>
                  </>) : noPagoDe(p.id, fecha) ? (<>
                    <div style={{ flex: 1, height: 48, borderRadius: 14, background: C.rojoSuave, color: C.rojo, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✗ No pagó</div>
                    <button type="button" onClick={() => setRapidoId(p.id)} style={{ ...btn(C.verde), height: 48, fontSize: '.95rem' }}>Sí pagó</button>
                    <button type="button" aria-label="Quitar no pagó" onClick={() => quitarNoPago(noPagoDe(p.id, fecha))} style={{ ...btn('#fff', C.texto2), height: 48, width: 48, padding: 0, border: `1px solid ${C.borde}` }}>↺</button>
                  </>) : (<>
                    <button type="button" disabled={(fecha < p.fecha_inicio && frecuenciaDe(p) === 'diario') || fecha > hoyCol()} onClick={() => setRapidoId(p.id)}
                      style={{ ...btn(C.verde), flex: 1.4, height: 52, fontSize: '1.08rem', opacity: (fecha < p.fecha_inicio && frecuenciaDe(p) === 'diario') || fecha > hoyCol() ? .5 : 1 }}>✓ Pagó {pesos(e.proxima?.valor || p.cuota_diaria)}</button>
                    <button type="button" disabled={marcandoId === p.id || fecha > hoyCol()} onClick={() => marcarNoPago(p, c?.nombre?.split(' ')[0] || 'Cliente')}
                      style={{ ...btn('#fff', C.rojo), flex: 1, height: 52, fontSize: '1.08rem', border: `2px solid ${C.rojo}`, opacity: marcandoId === p.id || fecha > hoyCol() ? .5 : 1 }}>{marcandoId === p.id ? '…' : '✗ No pagó'}</button>
                  </>)}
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
        const valorRapido = estadoPrestamo(pr, pagosDe[pr.id] || [], fecha).proxima?.valor || Number(pr.cuota_diaria)
        return (
          <PagoRapido prestamo={pr} cliente={porCliente[pr.cliente_id]} fecha={fecha} valor={valorRapido} onCerrar={() => setRapidoId(null)}
            onDividir={() => { setRapidoId(null); setPagoAbierto({ prestamoId: pr.id }) }}
            onGuardado={(id, medio) => { setRapidoId(null); setDeshacer({ id, prestamoId: pr.id, texto: `${porCliente[pr.cliente_id]?.nombre?.split(' ')[0] || 'Pago'}: ${pesos(valorRapido)} en ${MEDIO_TXT[medio]}` }); cargar() }}/>
        )
      })()}

      {/* Aviso para deshacer un pago hecho por error */}
      {deshacer && (
        <div style={{ position: 'fixed', left: 14, right: 14, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 60, maxWidth: 612, margin: '0 auto', background: C.texto, color: '#fff', borderRadius: 16, padding: '10px 10px 10px 16px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 12px 30px rgba(0,0,0,.3)' }}>
          <span style={{ flex: 1, fontWeight: 700 }}>✓ {deshacer.texto}</span>
          {deshacer.prestamoId && <button type="button" onClick={() => enviarRecibo(deshacer.prestamoId, deshacer.id)} style={{ ...btn('#25d366'), height: 42, fontSize: '.95rem', padding: '0 12px' }}>🧾 Recibo</button>}
          {deshacer.id ? <button type="button" onClick={deshacerPago} style={{ ...btn('#fff', C.rojo), height: 42, fontSize: '.95rem' }}>Deshacer</button>
            : <button type="button" onClick={() => setDeshacer(null)} style={{ ...btn('transparent', '#fff'), height: 42, fontSize: '.95rem' }}>OK</button>}
        </div>
      )}

      {verEjercicio && <Ejercicio onCerrar={() => setVerEjercicio(false)}/>}
      {verConta && <VentanaContabilidad prestamos={prestamos} pagos={pagos} gastos={gastos} sinTabla={sinTablaGastos} onCerrar={() => setVerConta(false)} onCambio={cargar}/>}
      {editarId && prestamos.find(x => x.id === editarId) && (() => {
        const pr = prestamos.find(x => x.id === editarId)
        return <VentanaEditar prestamo={pr} cliente={porCliente[pr.cliente_id]} pagos={pagosDe[pr.id] || []} clientes={clientes}
          onCerrar={() => setEditarId(null)} onGuardado={() => { setEditarId(null); cargar(); setDeshacer({ id: null, texto: 'Cambios guardados. Quedan en el historial.' }) }}/>
      })()}
      {acuerdoId && prestamos.find(x => x.id === acuerdoId) && (() => {
        const pr = prestamos.find(x => x.id === acuerdoId)
        return <VentanaAcuerdo prestamo={pr} cliente={porCliente[pr.cliente_id]} acuerdo={acuerdoDe(pr.id)} onCerrar={() => setAcuerdoId(null)} onCambio={cargar}/>
      })()}
      {ubicClienteId && porCliente[ubicClienteId] && (
        <VentanaUbicaciones cliente={porCliente[ubicClienteId]} ubicaciones={ubicaciones.filter(u => u.cliente_id === ubicClienteId)}
          onCerrar={() => setUbicClienteId(null)} onCambio={cargar}/>
      )}
      {moraId && (() => {
        const pr = prestamos.find(x => x.id === moraId)
        const mora = pr && moraPendiente(pr, pagosDe[pr.id] || [], hoyCol())
        if (!mora) return null
        return <VentanaMora prestamo={pr} cliente={porCliente[pr.cliente_id]} mora={mora} onCerrar={() => setMoraId(null)} onGuardado={() => { setMoraId(null); cargar() }}/>
      })()}
      {cobrarIds && (
        <VentanaCobro fecha={fecha} cobros={cobros} onCerrar={() => setCobrarIds(null)} onCambio={cargar}
          items={cobrarIds.map(id => filas.find(f => f.p.id === id) || (() => { const pr = prestamos.find(x => x.id === id); return pr && { p: pr, c: porCliente[pr.cliente_id], e: estadoPrestamo(pr, pagosDe[pr.id] || [], fecha) } })()).filter(Boolean)}/>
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
      {detalle && !pagoAbierto && !renovarId && !moraId && !ubicClienteId && !acuerdoId && !editarId && (
        <Detalle prestamo={detalle} cliente={porCliente[detalle.cliente_id]} pagos={pagosDe[detalle.id] || []} noPagos={noPagos.filter(x => x.prestamo_id === detalle.id)} fecha={fecha}
          onCerrar={() => setDetalleId(null)} onCambio={cargar}
          onPago={pago => setPagoAbierto({ prestamoId: detalle.id, pago: pago?.id ? pago : null })}
          onRenovar={() => setRenovarId(detalle.id)}
          onCobrar={() => { setDetalleId(null); setCobrarIds([detalle.id]) }}
          onMora={() => setMoraId(detalle.id)}
          onEditar={() => setEditarId(detalle.id)}
          onRecibo={pagoId => enviarRecibo(detalle.id, pagoId)}
          onUbicaciones={() => setUbicClienteId(detalle.cliente_id)} numUbicaciones={ubicaciones.filter(u => u.cliente_id === detalle.cliente_id).length}/>
      )}
      {prestamoPago && (
        <VentanaPago prestamo={prestamoPago} cliente={porCliente[prestamoPago.cliente_id]} fecha={fecha} pago={pagoAbierto.pago}
          cuotaSugerida={estadoPrestamo(prestamoPago, pagosDe[prestamoPago.id] || [], fecha).proxima?.valor}
          onCerrar={() => setPagoAbierto(null)} onGuardado={() => { const pid = prestamoPago.id; const editando = !!pagoAbierto.pago; setPagoAbierto(null); cargar(); if (!editando) setDeshacer({ id: null, prestamoId: pid, texto: 'Pago guardado' }) }}/>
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
