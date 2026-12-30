// Helpers compartidos por todas las páginas del módulo Escenarios Deportivos
// (tienda + canchas). Centralizados acá para no repetir la lógica de horarios/
// slots en cada página (Canchas, Solicitudes, Panel, página pública, etc).

import { supabase } from './supabase'
import { leerCopia, guardarCopia, borrarCopia } from './perfilPrevio'

export const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

export function fmtMoney(n) { return '$' + Math.round(n || 0).toLocaleString('es-CO') }

// Fecha calendario LOCAL en formato YYYY-MM-DD — a propósito NO usa
// toISOString(), porque esa conversión pasa por UTC y en Colombia
// (UTC-5) desde las 7pm ya es "mañana" en UTC. Usar toISOString() para
// sacar "la fecha de hoy" corre el reloj una hora de más cada tarde/noche
// — fue justo el bug que hizo que una reserva fija de las 7pm no
// apareciera ocupada: la página pensaba que "hoy" ya era el día
// siguiente. Todo lo que necesite "la fecha de hoy" (o de cualquier otro
// Date) debe pasar por acá.
export function fechaLocalStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// El negocio cierra a las 5am, no a la medianoche — así que una venta,
// compra o gasto que pase entre las 12:00am y las 4:59am todavía cuenta
// para el día anterior (el que se sigue cerrando), no para el día que
// recién arrancó en el calendario. Esto es lo que usa todo el módulo de
// Escenarios como "hoy" — para la fecha exacta de un Date puntual (no "en
// este momento") seguí usando fechaLocalStr().
const HORA_CIERRE_DIA_NEGOCIO = 5

export function todayStr() {
  const ahora = new Date()
  if (ahora.getHours() < HORA_CIERRE_DIA_NEGOCIO) ahora.setDate(ahora.getDate() - 1)
  return fechaLocalStr(ahora)
}

export function fmtDate(d) {
  const dt = new Date(d + 'T00:00:00')
  return dt.toLocaleDateString('es-CO', { weekday: 'short', day: '2-digit', month: 'short' })
}

// Tira de próximos días para navegar fecha por fecha con un toque (Hoy /
// Mañana / día de semana + número) en vez de tener que abrir el selector
// nativo de fecha del celular cada vez. Usado en la página pública de
// reservas y en el panel de Canchas del encargado.
export function proximosDias(n = 14) {
  const dias = []
  const hoy = new Date()
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1).replace('.', '')
  for (let i = 0; i < n; i++) {
    const d = new Date(hoy)
    d.setDate(hoy.getDate() + i)
    dias.push({
      iso: fechaLocalStr(d),
      etiqueta: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : cap(d.toLocaleDateString('es-CO', { weekday: 'short' })),
      num: d.getDate(),
      mes: cap(d.toLocaleDateString('es-CO', { month: 'short' })),
    })
  }
  return dias
}

// Próximas `n` fechas (empezando hoy) que caen en un día de la semana dado
// (0=domingo .. 6=sábado) — mismo criterio de "próximas ocurrencias" que usa
// asegurarReservasFijas para generar las reservas de un horario fijo. Sirve
// para poder avisar, ANTES de crear o editar un horario fijo, si alguna de
// esas fechas puntuales ya está ocupada por otra reserva.
export function proximasFechasDiaSemana(diaSemana, n = 8, semanasMax = 12) {
  const fechas = []
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  for (let i = 0; i < semanasMax * 7 && fechas.length < n; i++) {
    const d = new Date(hoy); d.setDate(d.getDate() + i)
    if (d.getDay() === diaSemana) fechas.push(fechaLocalStr(d))
  }
  return fechas
}

// Horas del día según la config de apertura/cierre del escenario (default 8-22 si aún no tiene config).
// Si se pasa la cancha y tiene su propio horario (ej. fútbol 11 sin luz: 8 a.m. a 6 p.m.), manda el de la cancha.
export function getHours(escenario, cancha = null) {
  const apertura = cancha?.hora_apertura ?? escenario?.hora_apertura ?? 8
  const cierre = cancha?.hora_cierre ?? escenario?.hora_cierre ?? 22
  const arr = []
  for (let h = apertura; h < cierre; h++) arr.push(String(h).padStart(2, '0') + ':00')
  return arr
}

// Horas ("17:00", "18:00"...) que ocupa una reserva que empieza en `hora` y dura `duracion` minutos.
function horasQueOcupa(hora, duracion) {
  const inicio = parseInt(hora, 10)
  const n = Math.max(1, Math.ceil((duracion || 60) / 60))
  return Array.from({ length: n }, (_, i) => String(inicio + i).padStart(2, '0') + ':00')
}

function horaEnRango(hora, r) {
  const inicio = parseInt(r.hora, 10)
  const fin = inicio + Math.ceil((r.duracion || 60) / 60)
  const h = parseInt(hora, 10)
  return h >= inicio && h < fin
}

// "Busco rival" que todavía no encontró rival: NO ocupa la cancha (el horario sigue libre para
// quien tenga los dos equipos). Cuando alguien se une como rival, ya cuenta como reserva normal.
export function esBuscaRivalAbierto(r) {
  return !!r?.busca_rival && !(r.con_rival || r.rival_nombre) && (r.estado === 'pendiente' || r.estado === 'aceptada')
}

// Publicación "busco rival" abierta que EMPIEZA a esa hora (para mostrarla en la grilla y en el flyer)
export function buscaRivalEn(reservas, cancha, fecha, hora) {
  return (reservas || []).find(r => r.cancha === cancha && r.fecha === fecha && parseInt(r.hora, 10) === parseInt(hora, 10) && esBuscaRivalAbierto(r)) || null
}

// Canchas que solo se alquilan por bloque (ej. vóley playa y fútbol 11: 2 horas)
export function horasBloque(c) {
  return Math.max(1, Math.round((Number(c?.duracion_min) || 60) / 60))
}
export function textoPrecioCancha(c) {
  const n = horasBloque(c)
  return n > 1 ? `${fmtMoney((c?.precio_hora || 0) * n)} · ${n} horas` : `${fmtMoney(c?.precio_hora)}/hora`
}

// Estado de un horario puntual: 'libre' | 'pendiente' | 'ocupado'
export function slotEstado(reservas, cancha, fecha, hora) {
  const rs = (reservas || []).filter(r => r.cancha === cancha && r.fecha === fecha && horaEnRango(hora, r) && !esBuscaRivalAbierto(r))
  if (rs.some(r => r.estado === 'aceptada' || r.estado === 'mantenimiento')) return 'ocupado'
  if (rs.some(r => r.estado === 'pendiente')) return 'pendiente'
  return 'libre'
}

// Cuántas horas SEGUIDAS están libres empezando en `hora` (máximo `max`).
// Todas las reservas son de 60 en 60 minutos: si alguien pide 2 horas se
// ocupan 2 horarios consecutivos, y solo se puede si el siguiente también
// está libre y el escenario todavía no cerró. Sirve para ofrecer 1, 2, 3 horas.
export function horasSeguidasLibres(reservas, cancha, fecha, horas, hora, max = 3) {
  const i = (horas || []).findIndex(x => parseInt(x, 10) === parseInt(hora, 10))
  if (i < 0) return 0
  let n = 0
  while (n < max && i + n < horas.length && slotEstado(reservas, cancha, fecha, horas[i + n]) === 'libre') n++
  return n
}

// Hora en que termina una reserva que empieza en `hora` y dura `nHoras` ("17:00" + 2 → "19:00").
export function horaFin(hora, nHoras) {
  return String(parseInt(hora, 10) + (parseInt(nHoras, 10) || 1)).padStart(2, '0') + ':00'
}

// Reserva(s) que ocupan un horario puntual — a diferencia de slotEstado
// (que solo dice si está libre/pendiente/ocupado), esto devuelve las filas
// completas para poder mostrar quién reservó cuando alguien toca un
// horario ya tomado en la página pública.
export function reservasDeSlot(reservas, cancha, fecha, hora) {
  return (reservas || []).filter(r =>
    r.cancha === cancha && r.fecha === fecha && r.estado !== 'cancelada' && r.estado !== 'rechazada' && horaEnRango(hora, r)
  )
}

// ¿Se cruzan dos rangos hora+duración? Se usa para revalidar disponibilidad
// justo antes de guardar una reserva — la grilla que ve la persona se cargó
// una sola vez al entrar a la página, así que si se queda un rato largo
// mirando antes de mandar el mensaje de WhatsApp, alguien más pudo haber
// tomado ese mismo horario mientras tanto. Sin este chequeo de último
// momento, dos personas pueden terminar con la misma cancha a la misma hora.
export function intervalosSolapan(horaA, duracionA, horaB, duracionB) {
  const a1 = parseInt(horaA, 10) * 60
  const a2 = a1 + (parseInt(duracionA, 10) || 60)
  const b1 = parseInt(horaB, 10) * 60
  const b2 = b1 + (parseInt(duracionB, 10) || 60)
  return a1 < b2 && b1 < a2
}

// `canchas` es la lista de filas de escenario_canchas (id, slug, nombre,
// precio_hora, activa...) — reemplaza el viejo hardcode a solo
// ['futbol5','futbol7'], ahora el escenario puede tener las canchas que
// el encargado haya creado.
export function allSlotsForDate(escenario, canchas, reservas, fecha) {
  const slots = []
  ;(canchas || []).forEach(c => {
    const { slug } = c
    getHours(escenario, c).forEach(h => {
      slots.push({ cancha: slug, hora: h, estado: slotEstado(reservas, slug, fecha, h) })
    })
  })
  return slots
}

export function precioCancha(canchas, slug) {
  return (canchas || []).find(c => c.slug === slug)?.precio_hora ?? 0
}

export function nombreCancha(canchas, slug) {
  return (canchas || []).find(c => c.slug === slug)?.nombre || slug
}

// Genera un slug único y legible a partir del nombre que escribió el
// encargado (ej: "Cancha VIP" → "cancha-vip-4f2a"), para guardarlo en
// escenario_reservas.cancha.
export function slugifyCancha(nombre) {
  const base = (nombre || 'cancha')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // quita tildes
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'cancha'
  const suf = Math.random().toString(36).slice(2, 6)
  return `${base}-${suf}`
}

// Si el admin bloqueó el escenario (activo=false) o se venció la fecha
// pagada, el portal del encargado y la página pública de reservas dejan de
// funcionar. Sin fecha_vencimiento (o sin la columna todavía, si falta
// correr la migración) se considera activo mientras "activo" no sea false.
// Redimensiona y comprime una foto en el navegador antes de subirla (para
// que una foto de cámara de celular, que puede pesar varios MB, no se suba
// tal cual). Devuelve un Blob JPEG liviano listo para mandar a Storage.
export function comprimirImagen(file, { maxDim = 500, calidad = 0.72 } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      let { width, height } = img
      if (width > maxDim || height > maxDim) {
        if (width > height) { height = Math.round(height * maxDim / width); width = maxDim }
        else { width = Math.round(width * maxDim / height); height = maxDim }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      canvas.getContext('2d').drawImage(img, 0, 0, width, height)
      canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('No se pudo comprimir la imagen')),
        'image/jpeg', calidad
      )
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')) }
    img.src = url
  })
}

// Categorías sugeridas para el catálogo de la tienda del escenario — se
// guardan como texto libre, así que el encargado puede escribir cualquier
// otra si su negocio vende algo distinto.
export const CATEGORIAS_PRODUCTO = ['Bebidas', 'Papas', 'Dulces', 'Galletas', 'Comidas', 'Otros']

// Categorías sugeridas para gastos generales del negocio (no ligados a un
// producto de la tienda) — igual que con productos, es texto libre.
export const CATEGORIAS_GASTO = ['Arriendo', 'Servicios', 'Nómina', 'Mantenimiento', 'Aseo', 'Transporte', 'Otro']

function cargarImagen(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')) }
    img.src = url
  })
}

// Prepara una foto de producto: la redimensiona y, si se pide, le quita el
// fondo. No usa ninguna librería externa de IA (las que hay son de pago o
// con licencia AGPL, que obligaría a liberar el código fuente de toda la
// plataforma) — en vez de eso, estima el color del fondo muestreando las
// esquinas de la foto y vuelve transparente todo lo que se le parezca, con
// un borde suave para que el corte no se vea tan duro. Funciona bien con
// fotos de producto sobre fondo liso (mesa, pared, blanco) — si el fondo es
// muy complejo, conviene subir la foto sin esta opción.
export async function prepararFotoProducto(file, { maxDim = 500, quitarFondo = false, tolerancia = 32, difuminado = 22 } = {}) {
  const img = await cargarImagen(file)
  let { width, height } = img
  if (width > maxDim || height > maxDim) {
    if (width > height) { height = Math.round(height * maxDim / width); width = maxDim }
    else { width = Math.round(width * maxDim / height); height = maxDim }
  }
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, width, height)

  if (quitarFondo && width > 4 && height > 4) {
    const imageData = ctx.getImageData(0, 0, width, height)
    const data = imageData.data
    const muestra = (x, y) => { const i = (y * width + x) * 4; return [data[i], data[i + 1], data[i + 2]] }
    const esquinas = [muestra(1, 1), muestra(width - 2, 1), muestra(1, height - 2), muestra(width - 2, height - 2)]
    const bg = [0, 1, 2].map(c => Math.round(esquinas.reduce((a, e) => a + e[c], 0) / esquinas.length))
    for (let i = 0; i < data.length; i += 4) {
      const dist = Math.sqrt((data[i] - bg[0]) ** 2 + (data[i + 1] - bg[1]) ** 2 + (data[i + 2] - bg[2]) ** 2)
      if (dist < tolerancia) data[i + 3] = 0
      else if (dist < tolerancia + difuminado) data[i + 3] = Math.round(255 * (dist - tolerancia) / difuminado)
    }
    ctx.putImageData(imageData, 0, 0)
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('No se pudo procesar la imagen')),
      quitarFondo ? 'image/png' : 'image/jpeg', quitarFondo ? undefined : 0.72
    )
  })
}

// Mantiene generadas las próximas `semanas` ocurrencias de cada reserva fija
// activa del escenario, como filas reales de escenario_reservas (para que
// aparezcan en la agenda/disponibilidad igual que cualquier otra reserva).
// Es una "ventana móvil" sin fecha de corte: cada vez que se abre cualquier
// pantalla que lea reservas, se vuelve a completar la ventana desde HOY hacia
// adelante — así el horario fijo dura para siempre, semana tras semana, hasta
// que el encargado lo desactive manualmente (no hay que "renovarlo" nunca).
// No duplica nada: cada ocurrencia queda enlazada a su regla vía
// reserva_fija_id, así que si ya existe para esa fecha no se vuelve a crear
// (y si el encargado canceló puntualmente una fecha, esa cancelación queda
// como está, no se regenera).
// Borra ocurrencias futuras "aceptadas" que quedaron huérfanas: ligadas a un
// horario fijo que ya no existe (se borró del todo), o que existe pero con
// otra cancha/hora (se editó) — en los dos casos la fila vieja se queda
// ocupando el cupo para siempre si nadie la limpia. Es una consulta barata
// (2 selects + 1 delete si hace falta), así que se puede — y se debe —
// llamar SIEMPRE que se vaya a mostrar disponibilidad, sin throttle: si esto
// quedara detrás del throttle de 10 minutos de abajo, un cupo fantasma podía
// seguir apareciendo ocupado un buen rato después de arreglar la regla.
// Se prende cuando la sincronización de reservas fijas realmente cambió algo (así la pantalla solo se refresca si hace falta)
let _huboCambioFijas = false

async function limpiarOcurrenciasHuerfanasDeFijas(escenarioId) {
  const desde = todayStr()
  const { data: todasFijas, error: errFijas } = await supabase.from('escenario_reservas_fijas').select('id, cancha, hora').eq('escenario_id', escenarioId)
  // Si esta consulta falla, NO se puede saber cuáles reglas siguen existiendo
  // — mejor no tocar nada (evita borrar en falso todo lo ligado a una regla
  // por un error transitorio de red) que arriesgarse a limpiar de más.
  if (errFijas) return
  const fijasPorId = new Map((todasFijas || []).map(f => [f.id, f]))
  const { data: ligadas, error: errLigadas } = await supabase.from('escenario_reservas')
    .select('id, reserva_fija_id, fecha, cancha, hora, estado')
    .eq('escenario_id', escenarioId).eq('estado', 'aceptada').not('reserva_fija_id', 'is', null).gte('fecha', desde)
  if (errLigadas) return
  const huerfanas = (ligadas || []).filter(r => {
    const regla = fijasPorId.get(r.reserva_fija_id)
    return !regla || regla.cancha !== r.cancha || regla.hora !== r.hora
  })
  if (huerfanas.length > 0) {
    const { error } = await supabase.from('escenario_reservas').delete().in('id', huerfanas.map(h => h.id))
    if (error) console.error('limpiarOcurrenciasHuerfanasDeFijas: no se pudieron limpiar —', error.message)
    else _huboCambioFijas = true
  }
}

export async function asegurarReservasFijas(escenarioId, semanas = 12) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  const desde = fechaLocalStr(hoy)

  await limpiarOcurrenciasHuerfanasDeFijas(escenarioId)

  const { data: todasFijas } = await supabase.from('escenario_reservas_fijas').select('*').eq('escenario_id', escenarioId).eq('activa', true)
  const fijas = todasFijas || []
  if (fijas.length === 0) return

  // Se traen TODAS las reservas del rango (no solo las que ya tienen
  // reserva_fija_id) para poder revisar si el horario ya está ocupado por
  // CUALQUIER reserva — manual o de otra regla fija — antes de generar una
  // nueva. Si solo se comparara contra la misma regla, una reserva manual
  // o una regla fija distinta que caiga en el mismo cancha+fecha+hora
  // terminaría duplicando la cancha ese día (dos reservas "aceptada" para
  // el mismo cupo, sumando plata de más en los informes).
  const { data: existentes, error: errSelect } = await supabase.from('escenario_reservas')
    .select('reserva_fija_id, fecha, cancha, hora, duracion, estado')
    .eq('escenario_id', escenarioId).gte('fecha', desde)
  if (errSelect) console.error('asegurarReservasFijas: no se pudo leer reservas existentes —', errSelect.message)
  const filasExistentes = existentes || []
  const yaExistePorRegla = new Set(filasExistentes.filter(r => r.reserva_fija_id).map(r => `${r.reserva_fija_id}_${r.fecha}`))
  const ocupados = new Set(
    filasExistentes
      .filter(r => r.estado !== 'cancelada' && r.estado !== 'rechazada')
      .flatMap(r => horasQueOcupa(r.hora, r.duracion).map(h => `${r.cancha}_${r.fecha}_${h}`))
  )

  const filas = []
  fijas.forEach(f => {
    for (let i = 0; i < semanas * 7; i++) {
      const d = new Date(hoy); d.setDate(d.getDate() + i)
      if (d.getDay() !== f.dia_semana) continue
      const fecha = fechaLocalStr(d)
      if (yaExistePorRegla.has(`${f.id}_${fecha}`)) continue
      // Una reserva de 2 horas ocupa 2 horarios seguidos: todos deben estar libres
      const clavesSlot = horasQueOcupa(f.hora, f.duracion).map(h => `${f.cancha}_${fecha}_${h}`)
      if (clavesSlot.some(c => ocupados.has(c))) continue
      filas.push({
        escenario_id: escenarioId, cancha: f.cancha, fecha, hora: f.hora, duracion: f.duracion,
        nombre: f.nombre, telefono: f.telefono || '', equipo: f.equipo || null,
        estado: 'aceptada', pago: 'pendiente', monto: f.monto, monto_pagado: 0,
        reserva_fija_id: f.id,
      })
      clavesSlot.forEach(c => ocupados.add(c)) // evita que dos reglas fijas activas choquen entre sí en esta misma corrida
    }
  })
  if (filas.length === 0) return

  let { error } = await supabase.from('escenario_reservas').insert(filas)
  // Si todavía falta correr migracion_escenario_reservas_fijas.sql (columna
  // reserva_fija_id inexistente), no se pierde la reserva — se guarda sin
  // ese campo, aunque entonces esa ocurrencia puede volver a generarse la
  // próxima vez hasta que se corra la migración completa.
  if (error && /Could not find the .* column/.test(error.message || '')) {
    const sinFijaId = filas.map(({ reserva_fija_id, ...resto }) => resto)
    ;({ error } = await supabase.from('escenario_reservas').insert(sinFijaId))
  }
  if (error) console.error('asegurarReservasFijas: no se pudieron crear las reservas fijas —', error.message)
  else _huboCambioFijas = true
  return error || null
}

// Cache en memoria (dura mientras la pestaña del navegador esté abierta) de
// quién es el encargado + si tiene acceso a este escenario + los datos del
// escenario. Esto casi nunca cambia mientras la persona está atendiendo
// (registrando ventas, gestionando canchas), así que no tiene sentido volver
// a pedir user+player+acceso+escenario cada vez que entra y sale de una
// pestaña — eso son 4 viajes al servidor que se pueden evitar casi siempre.
// Se refresca solo al pasar 3 minutos, o si algo la invalida a mano (p.ej.
// después de cambiar el nombre del escenario en Configuración).
const _accesoEscenarioCache = new Map() // escenarioId -> { estado, encargado, acceso, escenario, timestamp }
const ACCESO_ESCENARIO_CACHE_MS = 3 * 60 * 1000

export function invalidarAccesoEscenario(escenarioId) {
  if (escenarioId) { _accesoEscenarioCache.delete(escenarioId); borrarCopia('acceso_' + escenarioId) }
  else _accesoEscenarioCache.clear()
}

// Consulta real a la base: perfil y escenario salen a la vez (no dependen entre sí) y después el acceso.
async function consultarAccesoEscenario(user, escenarioId) {
  const [{ data: p }, { data: esc }] = await Promise.all([
    supabase.from('players').select('*').eq('user_id', user.id).single(),
    supabase.from('escenarios').select('*').eq('id', escenarioId).single(),
  ])
  if (!p || !p.es_encargado_escenario) return { estado: 'sin_rol' }
  const { data: acceso } = await supabase.from('escenario_encargados').select('id, solo_lectura').eq('escenario_id', escenarioId).eq('player_id', p.id).maybeSingle()
  if (!acceso) return { estado: 'sin_acceso', encargado: p }
  return { estado: 'ok', encargado: p, acceso, escenario: esc || null, timestamp: Date.now() }
}

export async function obtenerAccesoEscenario(escenarioId) {
  const cacheado = _accesoEscenarioCache.get(escenarioId)
  if (cacheado && Date.now() - cacheado.timestamp < ACCESO_ESCENARIO_CACHE_MS) return cacheado

  // La sesión se lee del propio celular (no va a la red)
  const { data: { session } } = await supabase.auth.getSession()
  const user = session?.user
  if (!user) return { estado: 'sin_sesion' }

  // Con la copia que quedó de la última vez, se contesta DE UNA y se verifica por detrás
  // (si ya no tiene acceso, la copia se borra y la próxima pantalla lo sabe).
  const copia = leerCopia(user.id, 'acceso_' + escenarioId)
  if (copia && copia.estado === 'ok') {
    const rapido = { ...copia, timestamp: Date.now() }
    _accesoEscenarioCache.set(escenarioId, rapido)
    consultarAccesoEscenario(user, escenarioId).then(r => {
      if (r.estado === 'ok') { _accesoEscenarioCache.set(escenarioId, r); guardarCopia(user.id, 'acceso_' + escenarioId, r) }
      else { _accesoEscenarioCache.delete(escenarioId); borrarCopia('acceso_' + escenarioId) }
    }).catch(() => {})
    return rapido
  }

  const resultado = await consultarAccesoEscenario(user, escenarioId)
  if (resultado.estado === 'ok') {
    _accesoEscenarioCache.set(escenarioId, resultado)
    guardarCopia(user.id, 'acceso_' + escenarioId, resultado)
  }
  return resultado
}

// asegurarReservasFijas hace 2-3 consultas a Supabase cada vez que se llama
// (lee las reglas fijas activas, lee lo ya generado, e inserta lo que falte)
// — como esto casi nunca cambia de un momento a otro, no hace falta repetirlo
// cada vez que el encargado entra y sale de la pestaña de Canchas mientras
// está atendiendo. Se vuelve a chequear como mucho cada 10 minutos por
// escenario; el resto de las veces no hace ninguna consulta.
const _reservasFijasUltimoChequeo = new Map() // escenarioId -> timestamp
const RESERVAS_FIJAS_THROTTLE_MS = 10 * 60 * 1000

export async function asegurarReservasFijasThrottled(escenarioId, semanas = 12) {
  // La limpieza de huérfanas es barata y corrige lo que se ve en pantalla —
  // esta SIEMPRE se espera, sin throttle, para no dejar un cupo fantasma
  // ocupado con tal de ahorrarse una consulta. Lo que sí se limita a cada 10
  // minutos es la parte cara (generar las próximas ocurrencias de cada
  // horario fijo activo), que no hace falta repetir tan seguido.
  await limpiarOcurrenciasHuerfanasDeFijas(escenarioId)
  const ahora = Date.now()
  const ultima = _reservasFijasUltimoChequeo.get(escenarioId)
  if (ultima && ahora - ultima < RESERVAS_FIJAS_THROTTLE_MS) return null
  _reservasFijasUltimoChequeo.set(escenarioId, ahora)
  return asegurarReservasFijas(escenarioId, semanas)
}

// Igual que asegurarReservasFijasThrottled pero pensada para correr DETRÁS de la pantalla (sin hacer esperar a nadie).
// Devuelve true solo si cambió algo en las reservas: en ese caso la pantalla vuelve a leerlas.
export async function sincronizarReservasFijas(escenarioId) {
  _huboCambioFijas = false
  try { await asegurarReservasFijasThrottled(escenarioId) } catch { /* no es crítico: la pantalla ya cargó */ }
  return _huboCambioFijas
}

export function escenarioActivo(escenario) {
  if (!escenario) return false
  if (escenario.activo === false) return false
  if (escenario.fecha_vencimiento && new Date(escenario.fecha_vencimiento) < new Date()) return false
  return true
}

// Deja registrado quién hizo qué (precios que cambian, productos/canchas que
// se crean o eliminan, ventas devueltas) — como varias personas pueden tener
// acceso al mismo escenario, esto es lo que permite saber si hubo un cambio
// y quién lo hizo. Si el insert falla (por ejemplo si todavía no se corrió
// la migración), no debe tumbar la acción real que la persona sí quería
// hacer — por eso el try/catch silencioso.
export async function registrarActividad(escenarioId, encargado, accion, entidad, descripcion) {
  try {
    await supabase.from('escenario_actividad').insert({
      escenario_id: escenarioId,
      player_id: encargado?.id || null,
      player_nombre: encargado?.name || 'Alguien',
      accion, entidad, descripcion,
    })
  } catch {}
}
