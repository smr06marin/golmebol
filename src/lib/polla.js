import { supabase } from './supabase'

// ── POLLA GOLMEBOL ────────────────────────────────────────────────────────────
// Pronósticos de marcadores para cuartos, semifinal y final de UN torneo (lo escoge el administrador
// principal en Admin › Patrocinadores; se guarda en site_config.portada_inicio.polla).
// Solo juegan jugadores registrados. Todo pasa por funciones de la base (migracion_polla_golmebol.sql):
// la base revisa quién es el jugador y que el partido no haya empezado — nadie puede hacer trampa desde el celular.

export const PUNTOS = { exacto: 6, empate: 3, ganador: 2, dobleDesde: ['semifinal', 'final'] }

// Con pocos jugando no se muestra el número (se ve vacío): sale una invitación a jugar
export const MIN_JUGANDO = 10
export const muestraJugando = n => (n || 0) >= MIN_JUGANDO

export const FASES = { cuartos: 'Cuartos de final', semifinal: 'Semifinal', final: 'Final' }

export const multiplicador = fase => (PUNTOS.dobleDesde.includes(fase) ? 2 : 1)

// Mismo cálculo que hace la base (polla_puntos) — solo para mostrar
export function puntosPronostico(ph, pa, rh, ra, fase) {
  if (rh == null || ra == null || ph == null || pa == null) return null
  let p = 0
  if (ph === rh && pa === ra) p = PUNTOS.exacto
  else if (rh === ra && ph === pa) p = PUNTOS.empate
  else if (Math.sign(ph - pa) === Math.sign(rh - ra)) p = PUNTOS.ganador
  return p * multiplicador(fase)
}

export function leerConfigPolla(portadaInicio) {
  const c = portadaInicio?.polla || {}
  return c.activa && c.torneo_id ? c : null
}

export async function cargarPartidosPolla() {
  const { data, error } = await supabase.rpc('polla_partidos')
  if (error) throw error
  return Array.isArray(data) ? data : []
}

export async function cargarRankingPolla(limite = 100) {
  const { data, error } = await supabase.rpc('polla_ranking', { p_limite: limite })
  if (error) throw error
  return data || { filas: [], participantes: 0, yo: null }
}

export async function guardarPronostico(matchId, h, a) {
  const { data, error } = await supabase.rpc('polla_guardar', { p_match: matchId, p_home: h, p_away: a })
  if (error) {
    if (/polla_guardar|function/i.test(error.message || '')) throw new Error('La polla todavía no está lista. Avísale al administrador.')
    throw new Error('Sin conexión. Revisa tu internet e intenta otra vez.')
  }
  if (!data?.ok) throw new Error(data?.error || 'No se pudo guardar.')
  return true
}

// ── PARTIDO CON RIVAL POR DEFINIR (ej: Semifinal 2 = Marmesas vs el que pierda la Semifinal 1) ──
// El jugador escoge quién pierde el primer partido (ese es el rival) y el marcador.
// Necesita migracion_polla_semifinal_por_definir.sql. Si no está, simplemente no sale.
export async function cargarEspecialPolla() {
  const { data, error } = await supabase.rpc('polla_especial')
  if (error || !data?.fijo || !Array.isArray(data.opciones) || data.opciones.length < 2) return null
  return data
}

export async function guardarEspecial(rivalId, golesFijo, golesRival) {
  const { data, error } = await supabase.rpc('polla_especial_guardar', { p_rival: rivalId, p_fijo: golesFijo, p_rival_goles: golesRival })
  if (error) throw new Error('Sin conexión. Revisa tu internet e intenta otra vez.')
  if (!data?.ok) throw new Error(data?.error || 'No se pudo guardar.')
  return true
}

// Fecha y hora en Colombia: "Sáb 12 dic · 8:00 PM"
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export function fechaPartido(iso) {
  if (!iso) return 'Por programar'
  const d = new Date(new Date(iso).getTime() - 5 * 3600 * 1000) // Colombia UTC-5, sin horario de verano
  let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, '0')
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]} · ${h}:${m} ${ap}`
}

// "Cierra en 1 d 4 h" / "Cierra en 2 h 10 min" / "Cierra en 5 min"
export function cierraEn(iso, ahora = Date.now()) {
  if (!iso) return null
  const ms = new Date(iso).getTime() - ahora
  if (ms <= 0) return null
  const min = Math.floor(ms / 60000), h = Math.floor(min / 60), d = Math.floor(h / 24)
  if (d >= 1) return `${d} d ${h % 24} h`
  if (h >= 1) return `${h} h ${min % 60} min`
  return `${Math.max(1, min)} min`
}

// Próximo partido abierto para pronosticar
export const proximoAbierto = partidos => partidos.find(p => !p.cerrado && p.played_at) || null
