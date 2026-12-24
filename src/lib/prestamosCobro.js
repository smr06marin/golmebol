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
    lineas.push(`⏰ *Tu préstamo venció el ${fechaCorta(e.vence)}.* Desde el día siguiente corre el ${MORA_PCT_DIARIO}% diario sobre lo que debes.`)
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
  if (e.vencido) lineas.push(`⚠️ Recuerda: cada día que pase sin pagar suma ${MORA_PCT_DIARIO}% diario sobre lo que debes. Ponte al día para que no siga subiendo.`)
  else if (e.vence) lineas.push(`⚠️ Recuerda: tu préstamo termina el *${fechaCorta(e.vence)}*. Si después de esa fecha todavía debes, se cobra *${MORA_PCT_DIARIO}% diario* de interés sobre lo que quede debiendo.`)
  else lineas.push(`⚠️ Recuerda: si no terminas de pagar en la fecha acordada, se cobra ${MORA_PCT_DIARIO}% diario de interés sobre lo que debas.`)
  lineas.push('¡Gracias! 🙏')
  return lineas.join('\n')
}
