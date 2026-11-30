import { supabase } from './supabase'

// ── Campeones recientes (para felicitarlos arriba de la portada del inicio) ─────────────────────
// Un torneo tiene campeón cuando:
//  1) ya se jugó la GRAN FINAL (fase 'final', sin contar el partido por el 3.er puesto). Si fue ida y vuelta se suma
//     el global, y si quedó empatada se mira quién ganó los penales (igual que la página del torneo y el inicio), o
//  2) el organizador guardó el logro "campeón" al cerrar el torneo (sirve para torneos que no tienen final, por
//     ejemplo los que se definen por la tabla).
// Se felicita durante DIAS_FELICITACION días después de la final (o de guardado el logro). Solo usa datos públicos.

export const DIAS_FELICITACION = 7
const DIA = 24 * 60 * 60 * 1000
const COLS = 'id, tournament_id, home_team_id, away_team_id, home_score, away_score, status, fase, ronda, played_at, penales_local, penales_visitante, penales_ganador, home:home_team_id(name,logo_url), away:away_team_id(name,logo_url)'
const esTercer = m => (m.ronda || '').toLowerCase().includes('tercer')

// La final de un torneo (todos sus partidos de la final, sin el del 3.er puesto) → campeón y cómo quedó
function campeonDeFinal(partidos) {
  const finales = partidos.filter(m => m.fase === 'final' && !esTercer(m))
  if (finales.length === 0 || finales.some(m => m.status !== 'finished')) return null
  const a = finales[0].home_team_id, b = finales[0].away_team_id
  const llave = finales.filter(m => [a, b].includes(m.home_team_id) && [a, b].includes(m.away_team_id))
  if (llave.length !== finales.length) return null   // más de una "final": no se adivina
  const equipo = id => { const m = llave.find(x => x.home_team_id === id) || llave.find(x => x.away_team_id === id); return m.home_team_id === id ? m.home : m.away }
  let ga = 0, gb = 0
  llave.forEach(m => {
    if (m.home_team_id === a) { ga += m.home_score || 0; gb += m.away_score || 0 } else { ga += m.away_score || 0; gb += m.home_score || 0 }
  })
  let ganador = ga > gb ? a : gb > ga ? b : null, penales = null
  if (!ganador) {
    const p = [...llave].sort((x, y) => new Date(x.played_at || 0) - new Date(y.played_at || 0)).reverse()
      .find(m => m.penales_ganador || (m.penales_local != null && m.penales_visitante != null && m.penales_local !== m.penales_visitante))
    if (!p) return null
    const ganaLocal = p.penales_ganador ? p.penales_ganador === 'home' : p.penales_local > p.penales_visitante
    ganador = ganaLocal ? p.home_team_id : p.away_team_id
    const pl = p.penales_local, pv = p.penales_visitante
    if (pl != null && pv != null) penales = p.home_team_id === ganador ? [pl, pv] : [pv, pl]
  }
  const rival = ganador === a ? b : a
  const fecha = Math.max(...llave.map(m => new Date(m.played_at || 0).getTime()))
  return {
    equipo: { id: ganador, ...(equipo(ganador) || {}) },
    rival: { id: rival, ...(equipo(rival) || {}) },
    goles: ganador === a ? [ga, gb] : [gb, ga],   // [del campeón, del rival]
    idaYVuelta: llave.length > 1,
    penales,
    fecha,
  }
}

export async function cargarCampeonesRecientes() {
  const desde = new Date(Date.now() - DIAS_FELICITACION * DIA).toISOString()

  // 1) Torneos con una final jugada hace poco, y logros de campeón guardados hace poco
  const [rFin, rLog] = await Promise.all([
    supabase.from('matches').select('tournament_id').eq('fase', 'final').eq('status', 'finished').gte('played_at', desde).limit(200),
    supabase.from('tournament_logros').select('tournament_id, team_id, created_at').eq('tipo', 'campeon').gte('created_at', desde).limit(200),
  ])
  const idsFinal = [...new Set((rFin.data || []).map(m => m.tournament_id).filter(Boolean))]
  const logros = (rLog.data || []).filter(l => l.tournament_id && l.team_id)
  const ids = [...new Set([...idsFinal, ...logros.map(l => l.tournament_id)])]
  if (ids.length === 0) return []

  // 2) Los torneos, todos los partidos de sus finales (para la ida y vuelta) y los equipos de los logros
  const idsEquiposLogro = [...new Set(logros.map(l => l.team_id))]
  const [rTor, rMs, rEq] = await Promise.all([
    supabase.from('tournaments').select('id, name, logo_url, archivado').in('id', ids),
    idsFinal.length ? supabase.from('matches').select(COLS).in('tournament_id', idsFinal).eq('fase', 'final') : Promise.resolve({ data: [] }),
    idsEquiposLogro.length ? supabase.from('teams').select('id, name, logo_url').in('id', idsEquiposLogro) : Promise.resolve({ data: [] }),
  ])
  let torneos = rTor.data
  if (rTor.error) torneos = (await supabase.from('tournaments').select('id, name, logo_url').in('id', ids)).data
  const torneoPorId = new Map((torneos || []).filter(t => !t.archivado).map(t => [t.id, t]))
  const equipoPorId = new Map((rEq.data || []).map(e => [e.id, e]))

  const lista = []
  ids.forEach(tid => {
    const torneo = torneoPorId.get(tid)
    if (!torneo) return
    const porFinal = idsFinal.includes(tid) ? campeonDeFinal((rMs.data || []).filter(m => m.tournament_id === tid)) : null
    if (porFinal && porFinal.fecha >= Date.now() - DIAS_FELICITACION * DIA) {
      lista.push({ torneo: { id: torneo.id, name: torneo.name, logo_url: torneo.logo_url }, ...porFinal })
      return
    }
    if (porFinal) return   // la final fue hace rato (solo el 3.er puesto es reciente, por ejemplo)
    const logro = logros.find(l => l.tournament_id === tid)
    const eq = logro && equipoPorId.get(logro.team_id)
    if (eq) lista.push({ torneo: { id: torneo.id, name: torneo.name, logo_url: torneo.logo_url }, equipo: eq, rival: null, goles: null, fecha: new Date(logro.created_at).getTime() })
  })
  return lista.sort((x, y) => y.fecha - x.fecha)   // el más reciente primero
}
