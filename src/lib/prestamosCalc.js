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

// ── Formas de pago ──
// diario: una cuota cada día de cobro (sin domingos ni festivos)
// semanal: cuotas cada 7 días (normalmente 5: 4 iguales y la última con lo que falta)
// quincenal: cuotas cada 15 días (normalmente 2 iguales)
export const FRECUENCIAS = {
  diario: { t: 'Diario', cada: 'día', cadaPl: 'días', dias: 1 },
  semanal: { t: 'Semanal', cada: 'semana', cadaPl: 'semanas', dias: 7 },
  quincenal: { t: 'Quincenal', cada: 'quincena', cadaPl: 'quincenas', dias: 15 },
  mensual: { t: 'Mensual', cada: 'mes', cadaPl: 'meses', dias: 30, meses: 1 },
}
// Suma meses a una fecha: si el día no existe (31 de febrero) queda el último día de ese mes
export function sumarMeses(s, n) {
  const d = aFecha(s)
  const dia = d.getUTCDate()
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n)
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(dia, ultimo))
  return iso(d)
}
const NUM_DEFECTO = { semanal: 5, quincenal: 2, mensual: 1 }
// Día fijo de cobro para semanal / quincenal (0 = domingo … 6 = sábado)
export const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export const DIAS_PLURAL = ['los domingos', 'los lunes', 'los martes', 'los miércoles', 'los jueves', 'los viernes', 'los sábados']
export const usaDiaFijo = frec => frec === 'semanal' || frec === 'quincenal'
// Primera fecha desde `desde` (incluida) que cae en ese día de la semana
export function proximoDiaSemana(desde, dia) {
  let d = desde
  for (let i = 0; i < 7 && aFecha(d).getUTCDay() !== Number(dia); i++) d = sumarDias(d, 1)
  return d
}
export const frecuenciaDe = p => (FRECUENCIAS[p?.frecuencia] ? p.frecuencia : 'diario')
// "Semanal · los sábados"
export const textoFrecuencia = p => {
  const f = frecuenciaDe(p)
  return FRECUENCIAS[f].t + (usaDiaFijo(f) && p?.dia_cobro != null && p.dia_cobro !== '' ? ` · ${DIAS_PLURAL[Number(p.dia_cobro)]}` : '')
}

// Recordatorio de los precios de siempre (se puede negociar, es solo una guía).
// Con el 32 %: 100.000 → total 132.000 → 4.000 diarios (33 días),
// semanal 4 semanas de 24.000 y la última de 36.000, quincenal 2 de 66.000.
export function sugerencia(monto, pct = 32) {
  const m = Number(monto) || 0
  const total = Math.round(m * (1 + (Number(pct) || 0) / 100))
  const redondo = v => Math.round(v / 100) * 100
  const diario = redondo(total / 33)
  const semanal = redondo(diario * 6)                 // 6 días de cobro por semana
  const ultimaSemana = total - semanal * 4
  const quincena = Math.ceil(total / 2 / 100) * 100
  const ultimaQuincena = total - quincena
  return {
    total, interes: total - m,
    diario: { cuota: diario, num: Math.ceil(total / (diario || 1)) },
    semanal: { cuota: semanal, num: 5, ultima: ultimaSemana },
    quincenal: { cuota: quincena, num: 2, ultima: ultimaQuincena },
    mensual: { cuota: total, num: 1, ultima: total },   // un solo pago al mes
  }
}

// Fecha de cobro: si cae domingo o festivo pasa al siguiente día de cobro
const ajustar = d => (esDiaCobro(d) ? d : siguienteDiaCobro(d))

// Calendario de pagos del préstamo: [{ fecha, valor, n }]
export function cronograma(p, tope = 600) {
  const total = Number(p.total) || 0
  const cuota = Math.max(1, Number(p.cuota_diaria) || 1)
  const frec = frecuenciaDe(p)
  const out = []
  if (!total || !p.fecha_inicio) return out
  if (frec === 'diario') {
    let acum = 0
    for (let d = p.fecha_inicio; acum < total && out.length < tope; d = sumarDias(d, 1)) {
      if (!esDiaCobro(d)) continue
      const v = Math.min(cuota, total - acum)
      acum += v
      out.push({ fecha: d, valor: v, n: out.length + 1 })
    }
    return out
  }
  const diaFijo = usaDiaFijo(frec) && p.dia_cobro != null && p.dia_cobro !== '' ? Number(p.dia_cobro) : null
  // Con día fijo: semanal cada 7 días y quincenal cada 14, siempre ese mismo día de la semana
  const paso = diaFijo != null ? (frec === 'semanal' ? 7 : 14) : FRECUENCIAS[frec].dias
  const base = diaFijo != null ? proximoDiaSemana(p.fecha_inicio, diaFijo) : p.fecha_inicio
  const n = Math.max(1, Number(p.num_cuotas) || NUM_DEFECTO[frec] || 1)
  let acum = 0
  for (let k = 0; k < n && acum < total; k++) {
    const v = k === n - 1 ? total - acum : Math.min(cuota, total - acum)
    acum += v
    const f = frec === 'mensual' ? sumarMeses(p.fecha_inicio, k) : sumarDias(base, k * paso)
    out.push({ fecha: ajustar(f), valor: v, n: k + 1 })
  }
  return out
}

// ── Estado de un préstamo visto en una fecha ──
// pagos: los pagos de ese préstamo. Solo cuentan los pagos hasta la fecha que se está mirando.
export function estadoPrestamo(p, pagos, fecha) {
  // Intereses por retraso ya aplicados (p.recargos): se suman a la deuda desde el día en que se aplicaron
  const recargos = (p.recargos || []).filter(x => x.fecha <= fecha)
  const totalRecargos = recargos.reduce((s, x) => s + Number(x.valor), 0)
  const totalBase = Number(p.total) || 0
  const total = totalBase + totalRecargos
  const cuota = Number(p.cuota_diaria) || 1
  const frec = frecuenciaDe(p)
  const hasta = pagos.filter(x => x.fecha <= fecha)
  const pagado = hasta.reduce((s, x) => s + Number(x.valor), 0)
  // Lo cobrado ese día no cuenta lo que se descontó por una renovación (esa plata no entró)
  const sinRenovacion = x => Number(x.valor) - (x.medios || []).filter(m => m.medio === 'renovacion').reduce((s, m) => s + Number(m.valor), 0)
  const pagadoDia = hasta.filter(x => x.fecha === fecha).reduce((s, x) => s + sinRenovacion(x), 0)
  const saldo = Math.max(0, total - pagado)

  const planBase = cronograma(p)
  const vence = planBase.length ? planBase[planBase.length - 1].fecha : null
  const plan = [...planBase, ...recargos.map((x, i) => ({ fecha: x.fecha, valor: Number(x.valor), n: planBase.length + i + 1, recargo: true }))]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
  const esperadoHasta = d => plan.reduce((s, x) => s + (x.fecha <= d ? x.valor : 0), 0)
  const ayer = sumarDias(fecha, -1)
  const esperadoAyer = esperadoHasta(ayer)
  const esperadoHoy = esperadoHasta(fecha)
  const cobraHoy = plan.some(x => x.fecha === fecha)
  const atraso = Math.max(0, esperadoAyer - pagado)
  // cuántas cuotas (días / semanas / quincenas) están sin cubrir
  let acum = 0, cuotasAtraso = 0
  for (const x of plan) { if (x.fecha > ayer) break; acum += x.valor; if (acum > pagado && !x.recargo) cuotasAtraso++ }
  const faltaHoy = saldo > 0 && cobraHoy ? Math.max(0, esperadoHoy - pagado) - atraso : 0
  const adelanto = Math.max(0, pagado - esperadoHoy)

  // Próxima cuota que le toca (lo que le falta de la primera cuota sin cubrir)
  let proxima = null
  acum = 0
  for (const x of plan) { acum += x.valor; if (acum > pagado) { proxima = { fecha: x.fecha, valor: Math.min(x.valor, acum - pagado), n: x.n }; break } }

  let fin = null
  if (saldo > 0) {
    if (frec === 'diario') {
      const desdeFin = fecha < p.fecha_inicio ? p.fecha_inicio : (pagadoDia >= cuota || !esDiaCobro(fecha) ? sumarDias(fecha, 1) : fecha)
      fin = fechaFinEstimada(desdeFin, Math.ceil(saldo / cuota))
    } else fin = plan.length ? plan[plan.length - 1].fecha : null
  }

  let tipo
  if (p.estado === 'anulado') tipo = 'anulado'
  else if (saldo <= 0) tipo = 'pagado'
  else if (fecha < p.fecha_inicio && !cobraHoy) tipo = 'espera'
  else if (cuotasAtraso > 0) tipo = 'atrasado'
  else if (faltaHoy > 0) tipo = 'pendiente'
  else tipo = 'aldia'

  return {
    total, cuota, frec, pagado, pagadoDia, saldo, atraso, diasAtraso: cuotasAtraso, cuotasAtraso, faltaHoy, adelanto,
    diasQueFaltan: Math.ceil(saldo / cuota), fin, tipo, cobraHoy, proxima, plan, interes: totalBase - Number(p.monto),
    totalBase, totalRecargos, vence, vencido: !!vence && fecha > vence && saldo > 0,
  }
}

// ── Interés por retraso (mora) ──
// Cuando ya pasó la fecha en que debía terminar de pagar y todavía debe, cada día de cobro de retraso
// (sin domingos ni festivos) suma un % sobre lo que debe. La app lo calcula y la persona lo aprueba.
export const MORA_PCT_DIARIO = 4
export function moraPendiente(p, pagos, hoy, pct = MORA_PCT_DIARIO) {
  const e = estadoPrestamo(p, pagos, hoy)
  if (!e.vence || hoy <= e.vence || e.saldo <= 0 || p.estado === 'anulado') return null
  const ultimo = (p.recargos || []).reduce((m, x) => (x.hasta && x.hasta > m ? x.hasta : m), '')
  const desde = ultimo && ultimo >= e.vence ? sumarDias(ultimo, 1) : sumarDias(e.vence, 1)
  const dias = contarDiasCobro(desde, hoy)
  if (dias <= 0) return null
  const valor = Math.round((e.saldo * (pct / 100) * dias) / 100) * 100
  return { desde, hasta: hoy, dias, base: e.saldo, pct, valor, vence: e.vence, diasVencido: contarDiasCobro(sumarDias(e.vence, 1), hoy) }
}

