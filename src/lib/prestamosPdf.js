// PDF de respaldo del cuaderno de préstamos: todo lo del día en un solo documento.
import { nuevoPdf } from './pdfSimple'
import { pesos, fechaLarga, FRECUENCIAS, textoFrecuencia } from './prestamosCalc'

const MEDIO_TXT = { efectivo: 'Efectivo', nequi: 'Nequi', daviplata: 'Daviplata', llave: 'Llave', anterior: 'Pagado antes', renovacion: 'Renovación' }
const ESTADO_TXT = { atrasado: 'Atrasado', pendiente: 'Falta hoy', aldia: 'Al día', pagado: 'Terminó', espera: 'Aún no empieza', anulado: 'Anulado' }
const hora12 = h => {
  if (!h) return '—'
  const [hh, mm] = String(h).split(':').map(Number)
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'a. m.' : 'p. m.'}`
}
const mediosTxt = p => (p.medios?.length ? p.medios : [{ medio: 'efectivo', valor: p.valor }])
  .filter(m => Number(m.valor) > 0).map(m => `${MEDIO_TXT[m.medio] || m.medio} ${pesos(m.valor)}`).join(' + ')

// filas: [{ p, c, e }] de la planilla de ese día · pagosDia: pagos con fecha = ese día · prestamos: todos los préstamos
export function descargarPdfDelDia({ fecha, filas, pagosDia, noPagosDia = [], prestamos, porCliente, resumen, usuario }) {
  const noPago = id => noPagosDia.some(x => x.prestamo_id === id)
  const generado = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' })
  const d = nuevoPdf({ pie: `Préstamos · respaldo del ${fecha} · generado ${generado}` })
  const dia = fechaLarga(fecha).replace(/^./, l => l.toUpperCase())

  d.titulo('Préstamos — planilla del día', { size: 20 })
  d.parrafo(dia, { size: 13, bold: true, color: '#5b3fa8', gap: 2 })
  d.parrafo(`Generado el ${generado}${usuario ? ' por ' + usuario : ''}`, { size: 9, color: '#80868b', gap: 10 })

  // ── Resumen ──
  d.parrafo('Resumen', { size: 12, bold: true, color: '#202124', gap: 4 })
  d.par('Pagaron hoy', `${resumen.pagaronDia} · ${pesos(resumen.cobradoDia)}`, { fondo: '#e3f6ec' })
  const porMedio = {}
  pagosDia.forEach(p => (p.medios?.length ? p.medios : [{ medio: 'efectivo', valor: p.valor }]).forEach(m => {
    if (m.medio === 'renovacion') return
    porMedio[m.medio] = (porMedio[m.medio] || 0) + Number(m.valor)
  }))
  Object.entries(porMedio).forEach(([m, v]) => d.par(`   ${MEDIO_TXT[m] || m}`, pesos(v)))
  d.par('Marcados "no pagó"', String(noPagosDia.length), { fondo: '#fde8e8' })
  d.par('Atrasados', `${resumen.atrasados} · ${pesos(resumen.deudaAtraso)}`, { fondo: '#fde8e8' })
  d.par('Les faltó pagar ese día', `${resumen.pendientes} · ${pesos(resumen.faltaHoy)}`, { fondo: '#fff3dc' })
  d.par('Prestado activo', pesos(resumen.prestadoActivo))
  d.par('Por cobrar', pesos(resumen.porCobrar), { bold: true, fondo: '#efe9fb' })
  d.espacio(12)

  // ── Planilla ──
  d.parrafo(`Planilla de clientes (${filas.length})`, { size: 12, bold: true, color: '#202124', gap: 4 })
  const orden = { atrasado: 0, pendiente: 1, aldia: 2, espera: 3, pagado: 4 }
  const filasOrd = [...filas].sort((a, b) => (orden[a.e.tipo] - orden[b.e.tipo]) || (a.c?.nombre || '').localeCompare(b.c?.nombre || ''))
  d.tabla(
    [{ t: 'Cliente', w: 3 }, { t: 'Forma', w: 1.4 }, { t: 'Prestó', w: 1.6, align: 'right' }, { t: 'Total', w: 1.6, align: 'right' },
      { t: 'Cuota', w: 1.4, align: 'right' }, { t: 'Pagó hoy', w: 1.5, align: 'right' }, { t: 'Le falta', w: 1.6, align: 'right' }, { t: 'Estado', w: 2.4 }],
    filasOrd.map(({ p, c, e }) => ({
      celdas: [
        `${c?.nombre || 'Cliente'}${p.renovacion_de ? ' (renovó)' : ''}`,
        textoFrecuencia(p),
        pesos(p.monto), pesos(e.total), pesos(e.cuota),
        e.pagadoDia ? pesos(e.pagadoDia) : noPago(p.id) ? 'NO PAGÓ' : '—',
        pesos(e.saldo),
        e.tipo === 'atrasado' ? `Debe ${e.cuotasAtraso} ${e.cuotasAtraso === 1 ? FRECUENCIAS[e.frec].cada : FRECUENCIAS[e.frec].cadaPl} · ${pesos(e.atraso)}` : (ESTADO_TXT[e.tipo] || e.tipo),
      ],
      fondo: (e.tipo === 'atrasado' || (!e.pagadoDia && noPago(p.id))) ? '#fdf0f0' : null,
    })),
    { size: 8 },
  )
  d.espacio(12)

  // ── Pagos del día ──
  d.parrafo(`Pagos recibidos (${pagosDia.length})`, { size: 12, bold: true, color: '#202124', gap: 4 })
  if (!pagosDia.length) d.parrafo('No hubo pagos este día.', { size: 9.5 })
  else {
    const porPrestamo = Object.fromEntries(prestamos.map(p => [p.id, p]))
    const ord = [...pagosDia].sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'))
    d.tabla(
      [{ t: 'Hora', w: 1.2 }, { t: 'Cliente', w: 3 }, { t: 'Valor', w: 1.5, align: 'right' }, { t: 'Cómo pagó', w: 3.2 }, { t: 'Nota', w: 2.4 }],
      ord.map(p => [hora12(p.hora), porCliente[porPrestamo[p.prestamo_id]?.cliente_id]?.nombre || '—', pesos(p.valor), mediosTxt(p), p.nota || '']),
      { size: 8 },
    )
  }

  // ── Préstamos nuevos y renovaciones del día ──
  const nuevos = prestamos.filter(p => p.fecha_prestamo === fecha)
  if (nuevos.length) {
    d.espacio(12)
    d.parrafo(`Préstamos hechos este día (${nuevos.length})`, { size: 12, bold: true, color: '#202124', gap: 4 })
    d.tabla(
      [{ t: 'Cliente', w: 3 }, { t: 'Tipo', w: 1.5 }, { t: 'Prestó', w: 1.6, align: 'right' }, { t: 'Se le entregó', w: 1.8, align: 'right' }, { t: 'Total a pagar', w: 1.8, align: 'right' }, { t: 'Forma', w: 1.5 }],
      nuevos.map(p => [porCliente[p.cliente_id]?.nombre || '—', p.renovacion_de ? 'Renovación' : 'Nuevo', pesos(p.monto), pesos(p.entregado ?? p.monto), pesos(p.total), FRECUENCIAS[p.frecuencia]?.t || 'Diario']),
      { size: 8 },
    )
  }

  d.descargar(`prestamos_${fecha}.pdf`)
}
