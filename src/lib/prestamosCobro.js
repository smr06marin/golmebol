// Mensajes de cobro por WhatsApp para el cuaderno de préstamos.
// WhatsApp no deja enviar mensajes solos desde una página: se abre el chat del cliente con el mensaje
// ya escrito y la persona solo toca "Enviar".
import { pesos, fechaCorta, fechaLarga, sumarDias, esFestivo, FRECUENCIAS, MORA_PCT_DIARIO, DIAS_PLURAL, usaDiaFijo } from './prestamosCalc'

// Ley 2300 de 2023 ("Dejen de fregar"): cobros solo lunes a viernes 7 a. m. – 7 p. m.
// y sábados 8 a. m. – 3 p. m. Nada domingos ni festivos. Máximo un contacto al día.
export function horarioCobro(ahora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' })
    .formatToParts(ahora).reduce((o, p) => ({ ...o, [p.type]: p.value }), {})
  const dia = `${partes.year}-${partes.month}-${partes.day}`
  const min = (Number(partes.hour) % 24) * 60 + Number(partes.minute)
  const sem = partes.weekday // Mon..Sun
  if (sem === 'Sun' || esFestivo(dia)) return { ok: false, motivo: 'Hoy es domingo o festivo: la ley no deja cobrar estos días.' }
  if (sem === 'Sat') return min >= 8 * 60 && min < 15 * 60 ? { ok: true } : { ok: false, motivo: 'Los sábados solo se puede cobrar de 8:00 a. m. a 3:00 p. m.' }
  return min >= 7 * 60 && min < 19 * 60 ? { ok: true } : { ok: false, motivo: 'Entre semana solo se puede cobrar de 7:00 a. m. a 7:00 p. m.' }
}

// Número de Colombia listo para WhatsApp (57 + celular)
export function telefonoWa(tel) {
  const d = String(tel || '').replace(/\D/g, '')
  if (d.length === 10 && d.startsWith('3')) return '57' + d
  if (d.length === 12 && d.startsWith('57')) return d
  return d.length >= 10 ? d : ''
}
export const linkWhatsApp = (tel, texto) => `https://wa.me/${telefonoWa(tel)}?text=${encodeURIComponent(texto)}`

// Cuotas vencidas y sin cubrir (hasta ayer)
export function cuotasVencidas(e, fecha) {
  const ayer = sumarDias(fecha, -1)
  const out = []
  let acum = 0
  for (const x of e.plan || []) {
    if (x.fecha > ayer) break
    acum += x.valor
    if (acum > e.pagado && !x.recargo) out.push({ fecha: x.fecha, falta: Math.min(x.valor, acum - e.pagado) })
  }
  return out
}

export function mensajeCobro({ cliente, p, e, fecha, datosTransferencia = '' }) {
  const nombre = (cliente?.nombre || '').split(' ')[0] || ''
  const f = FRECUENCIAS[e.frec] || FRECUENCIAS.diario
  const vencidas = cuotasVencidas(e, fecha)
  const debeHoy = e.atraso + (e.faltaHoy || 0)
  const lineas = []
  lineas.push(`Hola ${nombre} 👋`)
  lineas.push('')
  if (debeHoy > 0) lineas.push(`Para hoy, ${fechaLarga(fecha)}, tienes pendiente *${pesos(debeHoy)}*.`)
  else lineas.push(`Te escribo por tu préstamo. Hoy es ${fechaLarga(fecha)}.`)
  lineas.push('')
  lineas.push('📋 *Tu cuenta*')
  lineas.push(`• Préstamo: ${pesos(p.monto)} (${fechaCorta(p.fecha_prestamo)})`)
  lineas.push(`• Total a pagar: ${pesos(e.totalBase ?? e.total)}`)
  if (e.totalRecargos > 0) lineas.push(`• Interés por retraso: ${pesos(e.totalRecargos)}`)
  lineas.push(`• Has pagado: ${pesos(e.pagado)}`)
  lineas.push(`• Te falta: *${pesos(e.saldo)}*`)
  lineas.push(`• Cuota ${e.frec === 'diario' ? 'diaria' : f.t.toLowerCase()}: ${pesos(e.cuota)}${usaDiaFijo(e.frec) && p.dia_cobro != null ? ` (${DIAS_PLURAL[p.dia_cobro]})` : ''}`)
  if (e.vencido) {
    lineas.push('')
    lineas.push(`⏰ *Tu préstamo venció el ${fechaCorta(e.vence)}.* Desde el día siguiente corre un recargo por cada día de retraso.`)
  }
  if (vencidas.length) {
    lineas.push('')
    lineas.push(`⚠️ *Atrasado: ${vencidas.length} ${vencidas.length === 1 ? f.cada : f.cadaPl}* (${pesos(e.atraso)})`)
    const muestra = vencidas.slice(-8).map(v => fechaCorta(v.fecha)).join(', ')
    lineas.push(vencidas.length > 8 ? `   ${vencidas.length - 8} más y: ${muestra}` : `   ${muestra}`)
  }
  if (e.faltaHoy > 0) lineas.push(`• Cuota de hoy: ${pesos(e.faltaHoy)}`)
  lineas.push('')
  lineas.push('¿Cómo me vas a pagar hoy?')
  lineas.push('1️⃣ Efectivo: paso a recogerlo')
  lineas.push('2️⃣ Transferencia: Nequi, Daviplata o Llave')
  if (datosTransferencia.trim()) lineas.push(`   ${datosTransferencia.trim()}`)
  lineas.push('')
  // Recordatorio fijo en todos los mensajes: interés por retraso después de la fecha final
  // Al cliente nunca se le muestran porcentajes: solo plata. El recargo diario se calcula sobre lo que debe hoy.
  const recargoDia = Math.round((e.saldo * MORA_PCT_DIARIO) / 100 / 100) * 100
  if (e.vencido) lineas.push(`⚠️ Recuerda: cada día que pase sin pagar se te suman *${pesos(recargoDia)}* más. Ponte al día para que no siga subiendo.`)
  else if (e.vence) lineas.push(`⚠️ Recuerda: tu préstamo termina el *${fechaCorta(e.vence)}*. Si después de esa fecha todavía debes, se cobra un recargo por cada día de retraso (hoy serían *${pesos(recargoDia)}* diarios).`)
  else lineas.push('⚠️ Recuerda: si no terminas de pagar en la fecha acordada, se cobra un recargo por cada día de retraso.')
  lineas.push('¡Gracias! 🙏')
  return lineas.join('\n')
}

// ── Recibo de pago para el cliente (sin porcentajes: solo plata) ──
const MEDIO_RECIBO = { efectivo: 'Efectivo', nequi: 'Nequi', daviplata: 'Daviplata', llave: 'Llave', anterior: 'Pagado antes', renovacion: 'Renovación' }
const hora12 = h => {
  if (!h) return ''
  const [hh, mm] = String(h).split(':').map(Number)
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'a. m.' : 'p. m.'}`
}
const mediosTexto = x => (x.medios?.length ? x.medios : [{ medio: 'efectivo', valor: x.valor }])
  .filter(m => Number(m.valor) > 0).map(m => `${MEDIO_RECIBO[m.medio] || m.medio} ${pesos(m.valor)}`).join(' + ')

// pagos: todos los pagos del préstamo · pago: el que se acaba de hacer (si no, el último)
export function mensajeRecibo({ cliente, p, e, pagos, pago }) {
  const orden = [...pagos].sort((a, b) => (a.fecha + (a.hora || '') + (a.created_at || '')).localeCompare(b.fecha + (b.hora || '') + (b.created_at || '')))
  const este = pago || orden[orden.length - 1]
  const lineas = []
  lineas.push('🧾 *RECIBO DE PAGO*')
  lineas.push(`*${cliente?.nombre || 'Cliente'}*`)
  lineas.push('')
  if (este) {
    lineas.push(`✅ *Pago recibido: ${pesos(este.valor)}*`)
    lineas.push(`   ${fechaLarga(este.fecha)}${este.hora ? ' · ' + hora12(este.hora) : ''}`)
    lineas.push(`   ${mediosTexto(este)}`)
    lineas.push('')
  }
  lineas.push('📋 *Tu préstamo*')
  lineas.push(`• Te prestamos: ${pesos(p.monto)} (${fechaCorta(p.fecha_prestamo)})`)
  lineas.push(`• Total a pagar: ${pesos(e.totalBase ?? e.total)}`)
  if (e.totalRecargos > 0) lineas.push(`• Recargo por retraso: ${pesos(e.totalRecargos)}`)
  lineas.push('')
  lineas.push(`🗓️ *Tus pagos (${orden.length})*`)
  const muestra = orden.slice(-15)
  if (orden.length > muestra.length) lineas.push(`   … ${orden.length - muestra.length} pagos antes por ${pesos(orden.slice(0, -15).reduce((s, x) => s + Number(x.valor), 0))}`)
  muestra.forEach(x => lineas.push(`• ${fechaCorta(x.fecha)} — ${pesos(x.valor)}${x.medios?.some(m => m.medio === 'renovacion') ? ' (renovación)' : ''}`))
  lineas.push('')
  lineas.push(`💰 Has pagado: *${pesos(e.pagado)}*`)
  if (e.saldo > 0) lineas.push(`📌 Te falta: *${pesos(e.saldo)}*`)
  else lineas.push('🎉 *¡Quedaste a paz y salvo!*')
  lineas.push('')
  lineas.push('¡Gracias por tu pago! 🙏')
  return lineas.join('\n')
}
