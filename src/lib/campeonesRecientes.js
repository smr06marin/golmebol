import { supabase } from './supabase'

// ── El campeón que se felicita en el inicio (ventana emergente) ──────────────────────────────────
// Un torneo tiene campeón cuando:
//  1) ya se jugó la GRAN FINAL (fase 'final', sin el partido por el 3.er puesto). Ida y vuelta → global; empate →
//     penales (igual que la página del torneo), o
//  2) el organizador guardó el logro "campeón" (torneos que no tienen final, por ejemplo los que se definen por tabla).
//
// TURNOS DE 8 DÍAS: cada campeón sale 8 días. Si salen varios campeones seguidos, NO se mezclan: el primero en quedar
// campeón tiene sus 8 días y, apenas terminan, empiezan los 8 días del siguiente (y así en fila).
// Si un MISMO equipo gana varios torneos en esos días, sale UNA sola ventana especial ("¡Doble campeón!").
// Además se cuenta cuántas veces ha sido campeón ese equipo en Golmebol (todos los torneos) y de cuáles.

export const DIAS_FELICITACION = 8
const DIA = 24 * 60 * 60 * 1000
const TURNO = DIAS_FELICITACION * DIA
const VENTANA = 90 * DIA   // se miran los campeones de los últimos 90 días para armar la fila de turnos
const COLS = 'id, tournament_id, home_team_id, away_team_id, home_score, away_score, status, fase, ronda, played_at, penales_local, penales_visitante, penales_ganador, home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)'
const esTercer = m => (m.ronda || '').toLowerCase().includes('tercer')
const ms = f => new Date(f || 0).getTime()

// La final de un torneo (sus partidos de la final, sin el del 3.er puesto) → campeón y cómo quedó
export function campeonDeFinal(partidos) {
  const finales = partidos.filter(m => m.fase === 'final' && !esTercer(m))
  if (finales.length === 0 || finales.some(m => m.status !== 'finished')) return null
  const a = finales[0].home_team_id, b = finales[0].away_team_id
  const llave = finales.filter(m => [a, b].includes(m.home_team_id) && [a, b].includes(m.away_team_id))
  if (llave.length !== finales.length) return null   // más de una "final": no se adivina
  const equipo = id => { const m = llave.find(x => x.home_team_id === id) || llave.find(x => x.away_team_id === id); return (m.home_team_id === id ? m.home : m.away) || {} }
  let ga = 0, gb = 0
  llave.forEach(m => {
    if (m.home_team_id === a) { ga += m.home_score || 0; gb += m.away_score || 0 } else { ga += m.away_score || 0; gb += m.home_score || 0 }
  })
  let ganador = ga > gb ? a : gb > ga ? b : null, penales = null
  if (!ganador) {
    const p = [...llave].sort((x, y) => ms(y.played_at) - ms(x.played_at))
      .find(m => m.penales_ganador || (m.penales_local != null && m.penales_visitante != null && m.penales_local !== m.penales_visitante))
    if (!p) return null
    const ganaLocal = p.penales_ganador ? p.penales_ganador === 'home' : p.penales_local > p.penales_visitante
    ganador = ganaLocal ? p.home_team_id : p.away_team_id
    if (p.penales_local != null && p.penales_visitante != null) penales = p.home_team_id === ganador ? [p.penales_local, p.penales_visitante] : [p.penales_visitante, p.penales_local]
  }
  const rival = ganador === a ? b : a
  return {
    equipo: { id: ganador, name: equipo(ganador).name, logo_url: equipo(ganador).logo_url },
    rival: { id: rival, name: equipo(rival).name, logo_url: equipo(rival).logo_url },
    goles: ganador === a ? [ga, gb] : [gb, ga],   // [del campeón, del rival]
    idaYVuelta: llave.length > 1,
    penales,
    fecha: Math.max(...llave.map(m => ms(m.played_at))),
  }
}

// Todos los títulos de un equipo en Golmebol: finales ganadas + logros "campeón" guardados
async function titulosDelEquipo(teamId) {
  const [rFin, rLog] = await Promise.all([
    supabase.from('matches').select('tournament_id').eq('fase', 'final').eq('status', 'finished').or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`).limit(500),
    supabase.from('tournament_logros').select('tournament_id, created_at').eq('tipo', 'campeon').eq('team_id', teamId).limit(500),
  ])
  const idsFinal = [...new Set((rFin.data || []).map(m => m.tournament_id).filter(Boolean))]
  const ganados = new Map()   // tournament_id → fecha
  if (idsFinal.length) {
    const { data } = await supabase.from('matches').select(COLS).in('tournament_id', idsFinal).eq('fase', 'final')
    idsFinal.forEach(tid => {
      const c = campeonDeFinal((data || []).filter(m => m.tournament_id === tid))
      if (c && String(c.equipo.id) === String(teamId)) ganados.set(tid, c.fecha)
    })
  }
  ;(rLog.data || []).forEach(l => { if (l.tournament_id && !ganados.has(l.tournament_id)) ganados.set(l.tournament_id, ms(l.created_at)) })
  if (!ganados.size) return []
  const { data: tors } = await supabase.from('tournaments').select('id, name, logo_url').in('id', [...ganados.keys()])
  return (tors || []).map(t => ({ torneo: t, fecha: ganados.get(t.id) })).sort((x, y) => y.fecha - x.fecha)
}

// Arma la fila de turnos y devuelve el campeón que toca HOY (o null)
export async function cargarCampeonDelMomento(ahora = Date.now()) {
  const desde = new Date(ahora - VENTANA).toISOString()
  const [rFin, rLog] = await Promise.all([
    supabase.from('matches').select(COLS).eq('fase', 'final').gte('played_at', desde).limit(1000),
    supabase.from('tournament_logros').select('tournament_id, team_id, created_at').eq('tipo', 'campeon').gte('created_at', desde).limit(500),
  ])
  const finales = rFin.data || []
  const logros = (rLog.data || []).filter(l => l.tournament_id && l.team_id)
  const ids = [...new Set([...finales.map(m => m.tournament_id), ...logros.map(l => l.tournament_id)].filter(Boolean))]
  if (!ids.length) return null

  let { data: tors, error } = await supabase.from('tournaments').select('id, name, logo_url, archivado').in('id', ids)
  if (error) tors = (await supabase.from('tournaments').select('id, name, logo_url').in('id', ids)).data
  const torneoPorId = new Map((tors || []).filter(t => !t.archivado).map(t => [t.id, { id: t.id, name: t.name, logo_url: t.logo_url }]))

  // 1) Cada torneo con su campeón
  const titulos = []
  ids.forEach(tid => {
    const torneo = torneoPorId.get(tid)
    if (!torneo) return
    const porFinal = campeonDeFinal(finales.filter(m => m.tournament_id === tid))
    if (porFinal) { titulos.push({ torneo, ...porFinal }); return }
    if (finales.some(m => m.tournament_id === tid && m.fase === 'final' && !esTercer(m))) return   // final sin terminar o sin definir
    const l = logros.find(x => x.tournament_id === tid)
    if (l) titulos.push({ torneo, equipo: { id: l.team_id }, rival: null, goles: null, fecha: ms(l.created_at) })
  })
  if (!titulos.length) return null
  titulos.sort((x, y) => x.fecha - y.fecha)   // el primero en quedar campeón, primero

  // 2) Un mismo equipo campeón de varios torneos en pocos días → un solo turno especial
  const grupos = []
  titulos.forEach(t => {
    const g = grupos.find(x => String(x.equipo.id) === String(t.equipo.id) && t.fecha - x.fecha <= TURNO)
    if (g) g.torneos.push(t)
    else grupos.push({ equipo: t.equipo, fecha: t.fecha, torneos: [t] })
  })

  // 3) Turnos de 8 días, uno detrás del otro
  let finAnterior = 0, actual = null
  for (const g of grupos) {
    const inicio = Math.max(g.fecha, finAnterior)
    const fin = inicio + TURNO
    finAnterior = fin
    if (ahora >= inicio && ahora < fin) { actual = { ...g, inicio, fin }; break }
  }
  if (!actual) return null

  // 4) Nombre y escudo del equipo (los logros no lo traen) y todos sus títulos en Golmebol
  const teamId = actual.equipo.id
  const [rEq, historial] = await Promise.all([
    actual.equipo.name ? Promise.resolve({ data: actual.equipo }) : supabase.from('teams').select('id, name, logo_url').eq('id', teamId).maybeSingle(),
    titulosDelEquipo(teamId).catch(() => []),
  ])
  const equipo = { ...actual.equipo, ...(rEq.data || {}) }
  // Por si algún título de este turno no salió en el historial (ej. torneo sin final), se agrega
  const enHistorial = new Set(historial.map(h => h.torneo.id))
  actual.torneos.forEach(t => { if (!enHistorial.has(t.torneo.id)) historial.unshift({ torneo: t.torneo, fecha: t.fecha }) })

  return {
    clave: `${teamId}:${actual.torneos.map(t => t.torneo.id).join('+')}:${actual.inicio}`,
    inicio: actual.inicio,
    fin: actual.fin,
    equipo,
    torneos: actual.torneos.map(t => ({ torneo: t.torneo, rival: t.rival, goles: t.goles, penales: t.penales || null, idaYVuelta: !!t.idaYVuelta, fecha: t.fecha })),
    titulos: historial,   // todos sus títulos, el más reciente primero
  }
}
