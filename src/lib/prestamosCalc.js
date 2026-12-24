// Cálculos del cuaderno de préstamos (golmebol.com/lorena)
// Fechas siempre como texto 'AAAA-MM-DD' (hora de Colombia) para que no se corran por zona horaria.

const pad = n => String(n).padStart(2, '0')
export const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
export const aFecha = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
export const sumarDias = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
export const hoyCol = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })

export const pesos = n => '$' + Math.round(n || 0).toLocaleString('es-CO')
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const fechaLarga = s => { const d = aFecha(s); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}` }
export const fechaCorta = s => { const d = aFecha(s); return `${d.getUTCDate()} ${MESES[d.getUTCMonth()].slice(0, 3)}` }

// ── Festivos de Colombia (Ley Emiliani + Semana Santa) ──
function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1
  return Date.UTC(y, mes - 1, dia)
}
const cacheFestivos = {}
export function festivos(y) {
  if (cacheFestivos[y]) return cacheFestivos[y]
  const s = new Set()
  const fijo = (m, d) => s.add(iso(new Date(Date.UTC(y, m - 1, d))))
  const alLunes = t => { const d = new Date(t); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); s.add(iso(d)) }
  fijo(1, 1); fijo(5, 1); fijo(7, 20); fijo(8, 7); fijo(12, 8); fijo(12, 25)
  ;[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].forEach(([m, d]) => alLunes(Date.UTC(y, m - 1, d)))
  const p = pascua(y), D = 86400000
  s.add(iso(new Date(p - 3 * D))); s.add(iso(new Date(p - 2 * D))) // jueves y viernes santo
  alLunes(p + 39 * D); alLunes(p + 60 * D); alLunes(p + 68 * D)    // Ascensión, Corpus, Sagrado Corazón
  cacheFestivos[y] = s
  return s
}
export const esFestivo = s => festivos(Number(s.slice(0, 4))).has(s)
export const esDomingo = s => aFecha(s).getUTCDay() === 0
// Día en que se cobra: no domingos ni festivos
export const esDiaCobro = s => !esDomingo(s) && !esFestivo(s)

export function siguienteDiaCobro(s) {
  let d = sumarDias(s, 1)
  for (let i = 0; i < 20 && !esDiaCobro(d); i++) d = sumarDias(d, 1)
  return d
}

// Días de cobro entre dos fechas (las dos incluidas)
export function contarDiasCobro(desde, hasta) {
  if (!desde || !hasta || hasta < desde) return 0
  let n = 0
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) if (esDiaCobro(d)) n++
  return n
}

// Lista de los días de cobro desde el inicio hasta una fecha (máximo `tope` días)
export function diasCobroLista(desde, hasta, tope = 400) {
  const out = []
  for (let d = desde; d <= hasta && out.length < tope; d = sumarDias(d, 1)) if (esDiaCobro(d)) out.push(d)
  return out
}

// Fecha en que termina de pagar si sigue pagando la cuota cada día de cobro
export function fechaFinEstimada(desde, diasQueFaltan) {
  if (diasQueFaltan <= 0) return null
  let d = esDiaCobro(desde) ? desde : siguienteDiaCobro(desde)
  for (let i = 1; i < diasQueFaltan; i++) d = siguienteDiaCobro(d)
  return d
}

// ── Estado de un préstamo visto en una fecha ──
// pagos: los pagos de ese préstamo. Solo cuentan los pagos hasta la fecha que se está mirando.
export function estadoPrestamo(p, pagos, fecha) {
  const total = Number(p.total) || 0
  const cuota = Number(p.cuota_diaria) || 1
  const hasta = pagos.filter(x => x.fecha <= fecha)
  const pagado = hasta.reduce((s, x) => s + Number(x.valor), 0)
  // Lo cobrado ese día no cuenta lo que se descontó por una renovación (esa plata no entró)
  const sinRenovacion = x => Number(x.valor) - (x.medios || []).filter(m => m.medio === 'renovacion').reduce((s, m) => s + Number(m.valor), 0)
  const pagadoDia = hasta.filter(x => x.fecha === fecha).reduce((s, x) => s + sinRenovacion(x), 0)
  const saldo = Math.max(0, total - pagado)
  const ayer = sumarDias(fecha, -1)
  const diasHastaAyer = contarDiasCobro(p.fecha_inicio, ayer)
  const esperadoAyer = Math.min(total, cuota * diasHastaAyer)
  const cobraHoy = esDiaCobro(fecha) && fecha >= p.fecha_inicio
  const esperadoHoy = Math.min(total, esperadoAyer + (cobraHoy ? cuota : 0))
  const atraso = Math.max(0, esperadoAyer - pagado)
  const diasAtraso = atraso > 0 ? Math.ceil(atraso / cuota) : 0
  const faltaHoy = saldo > 0 && cobraHoy ? Math.max(0, esperadoHoy - pagado) - atraso : 0
  const adelanto = Math.max(0, pagado - esperadoHoy)
  const diasQueFaltan = Math.ceil(saldo / cuota)
  const desdeFin = fecha < p.fecha_inicio ? p.fecha_inicio : (pagadoDia >= cuota || !cobraHoy ? sumarDias(fecha, 1) : fecha)
  const fin = saldo > 0 ? fechaFinEstimada(desdeFin, diasQueFaltan) : null

  let tipo
  if (p.estado === 'anulado') tipo = 'anulado'
  else if (saldo <= 0) tipo = 'pagado'
  else if (fecha < p.fecha_inicio) tipo = 'espera'
  else if (diasAtraso > 0) tipo = 'atrasado'
  else if (faltaHoy > 0) tipo = 'pendiente'
  else tipo = 'aldia'

  return { total, cuota, pagado, pagadoDia, saldo, atraso, diasAtraso, faltaHoy, adelanto, diasQueFaltan, fin, tipo, cobraHoy, interes: total - Number(p.monto) }
}
