import { supabase } from './supabase'
import { obtenerPesados, obtenerExtras, listaMedia, componentes, contar, aMedia, MIN_PJ_MEDIA } from './mediaJugador'
import { obtenerAgregado } from './rankingsJugadores'
import { campeonDeFinal } from './campeonesRecientes'
import { focoDeFoto } from './focoRostro'
import { urlImagenReducida } from './imagenMini'

// Dónde está la cara en la foto de cada jugador del Top 10. Se calcula aquí (en el celular del administrador, al
// actualizar el Top 10) y queda guardado en la "foto" del Top 10: así la gente que entra a la portada NO descarga el
// detector de caras (pesa ~2 MB y dentro de Instagram dejaba la página negra y pegada).
function cargarImagen(src) {
  return new Promise(res => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const t = setTimeout(() => res(null), 12000)
    img.onload = () => { clearTimeout(t); res(img) }
    img.onerror = () => { clearTimeout(t); res(null) }
    img.src = src
  })
}
async function ponerFocos(lista) {
  for (const j of lista || []) {
    if (!j.foto) continue
    try {
      const img = await cargarImagen(urlImagenReducida(j.foto, 512))
      const f = img ? await focoDeFoto(j.foto, img) : null
      if (f) j.foco = { cx: +f.cx.toFixed(4), ojos: +f.ojos.toFixed(4), ancho: +f.ancho.toFixed(4), alto: +f.alto.toFixed(4) }
    } catch { /* sin foco: sale con el encuadre de siempre */ }
  }
}

// ── TOP 10 de la portada: jugadores, arqueros y equipos con mejor MEDIA de Golmebol ──────────────────
// JUGADORES y ARQUEROS: la media es la misma que ve cada jugador en su app (lib/mediaJugador.js); se calcula aquí
// para TODOS de una vez (arqueros contra arqueros y jugadores de campo contra jugadores de campo).
// EQUIPOS: una media parecida (40–99) que compara a cada equipo contra todos los demás con al menos 5 partidos:
//   puntos por partido 30% · diferencia de gol por partido 20% · goles a favor por partido 15% · TÍTULOS 15%
//   · goles en contra por partido 10% (menos es mejor) · partidos jugados 10%.
//   Igual que con los jugadores, lo reciente pesa más (un partido de hace 6 meses vale la mitad) y los promedios de
//   un equipo con pocos partidos se acercan al promedio de todos. No cuentan los torneos de niños.
//
// Para que la página de inicio cargue rápido NO se calcula cada vez que alguien entra: se guarda una "foto" del
// Top 10 en site_config.portada_inicio.top10 (junto con la portada). Esa foto se actualiza sola cuando un
// administrador abre el panel y ya tiene más de 6 horas, y también con el botón "Actualizar ahora" del panel de
// la portada. La página de inicio solo lee esa foto (una consulta que ya hacía).

export const CADA_CUANTO = 6 * 60 * 60 * 1000
const CUANTOS = 10

// "Mejor que qué porcentaje de los demás", sin contarse a sí mismo (igual que calcularMedia)
function pSinMi(ordenadaTodos, v, mejorMayor) {
  const n = ordenadaTodos.length - 1
  if (n <= 0) return 1
  const { menores, iguales: igualesConmigo } = contar(ordenadaTodos, v)
  const iguales = Math.max(0, igualesConmigo - 1)
  const mayores = n - menores - iguales
  return ((mejorMayor ? menores : mayores) + iguales * .5) / n
}

// Las medias de todos los que tienen al menos 3 partidos, de mayor a menor
export async function calcularTodasLasMedias() {
  const pesados = await obtenerPesados()
  const [ag, ex] = pesados ? [null, null] : await Promise.all([obtenerAgregado(null), obtenerExtras().catch(() => null)])
  const lista = listaMedia(ag, ex, pesados)
  const salida = []
  for (const portero of [false, true]) {
    const todos = lista.filter(j => j.real.pj >= MIN_PJ_MEDIA && !!j.esPortero === portero)
    if (!todos.length) continue
    const tipo = portero ? 'arquero' : 'campo'
    const suma = c => todos.reduce((s, j) => s + (j[c] || 0), 0)
    const sPj = suma('pj') || 1
    const ref = { gpp: suma('goles') / sPj, efic: suma('pg') / sPj, mvp: suma('mvp') / sPj, rpp: suma('recibidos') / sPj, ceros: suma('ceros') / sPj }
    const comps = componentes(tipo, ref)
    const ordenadas = comps.map(c => todos.map(c.valor).sort((a, b) => a - b))
    const sinNada = (c, j) => (c.k === 'titulos' || (c.k === 'ceros' && tipo === 'arquero')) && !(c.valor(j) > 0)
    const medias = todos.map(j => {
      const partes = comps.map((c, i) => ({ k: c.k, nombre: c.nombre, peso: c.peso, p: sinNada(c, j) ? 0 : pSinMi(ordenadas[i], c.valor(j), c.mejorMayor), texto: c.ver(c.valor(j), j) }))
      return { id: j.id, tipo, posLabel: j.posLabel, pj: j.real.pj, real: j.real, partes, media: aMedia(partes.reduce((s, x) => s + x.peso * x.p, 0)) }
    })
    // "Mejor que el X% de los jugadores de campo / arqueros"
    const ord = medias.map(m => m.media).sort((a, b) => a - b)
    medias.forEach(m => { m.superaA = Math.round(pSinMi(ord, m.media, true) * 100); m.total = medias.length })
    salida.push(...medias)
  }
  return salida.sort((a, b) => b.media - a.media || b.pj - a.pj)
}

// Arma el Top 10 de jugadores de campo y el de arqueros, con nombre, foto y último equipo de cada uno
async function armarTopJugadores() {
  const todas = await calcularTodasLasMedias()
  const campo = todas.filter(t => t.tipo === 'campo').slice(0, CUANTOS)
  const arqs = todas.filter(t => t.tipo === 'arquero').slice(0, CUANTOS)
  const ids = [...campo, ...arqs].map(t => t.id)
  if (!ids.length) return { jugadores: [], arqueros: [] }
  const [rPub, rEq] = await Promise.all([
    supabase.from('players_publico').select('id, name, photo_url, photo_face_url').in('id', ids),
    supabase.from('player_match_stats').select('player_id, created_at, teams(id, name, logo_url)').in('player_id', ids).order('created_at', { ascending: false }).limit(800),
  ])
  const pub = new Map((rPub.data || []).map(p => [String(p.id), p]))
  const equipo = new Map()
  ;(rEq.data || []).forEach(r => { const k = String(r.player_id); if (!equipo.has(k) && r.teams) equipo.set(k, { id: r.teams.id, name: r.teams.name, logo_url: r.teams.logo_url }) })
  const vestir = lista => lista.map((t, i) => {
    const p = pub.get(t.id) || {}
    return {
      puesto: i + 1, id: t.id, nombre: p.name || 'Jugador', foto: p.photo_face_url || p.photo_url || null,
      media: t.media, tipo: t.tipo, posicion: t.posLabel || null, pj: t.pj, superaA: t.superaA, total: t.total,
      equipo: equipo.get(t.id) || null,
      // El por qué de la media: cada cosa con su porcentaje (0–100) y su valor
      partes: t.partes.map(x => ({ k: x.k, nombre: x.nombre, texto: x.texto, p: Math.round(x.p * 100), peso: Math.round(x.peso * 100) })),
    }
  })
  return { jugadores: vestir(campo), arqueros: vestir(arqs) }
}
// Compatibilidad: el Top 10 de jugadores de campo
export async function armarTop10() { return (await armarTopJugadores()).jugadores }

// ── EQUIPOS ──
const PAG = 1000
const DIA = 24 * 60 * 60 * 1000
const MIN_PJ_EQUIPO = 5
const K_EQUIPO = 3
const esDeNinos = t => /sub[\s-]?\d|infantil|kids|escuela|niñ/i.test(`${t?.categoria || ''} ${t?.name || ''}`)
const peso = f => Math.pow(0.5, Math.max(0, (Date.now() - new Date(f || 0).getTime()) / DIA) / 180)
async function todas(armar) {
  const filas = []
  for (let desde = 0; desde < 200 * PAG; desde += PAG) {
    const { data, error } = await armar().range(desde, desde + PAG - 1)
    if (error) throw error
    filas.push(...(data || []))
    if (!data || data.length < PAG) break
  }
  return filas
}

export async function calcularMediasEquipos() {
  const [ms, tors, logros] = await Promise.all([
    todas(() => supabase.from('matches').select('id, tournament_id, home_team_id, away_team_id, home_score, away_score, status, fase, ronda, played_at, penales_local, penales_visitante, penales_ganador').eq('status', 'finished').order('id', { ascending: true })),
    todas(() => supabase.from('tournaments').select('id, name, categoria').order('id', { ascending: true })).catch(() => todas(() => supabase.from('tournaments').select('id, name').order('id', { ascending: true }))),
    todas(() => supabase.from('tournament_logros').select('id, tournament_id, team_id').eq('tipo', 'campeon').order('id', { ascending: true })).catch(() => []),
  ])
  const ninos = new Set(tors.filter(esDeNinos).map(t => t.id))
  const partidos = ms.filter(m => m.home_team_id && m.away_team_id && !ninos.has(m.tournament_id))
  // Suma de cada equipo (con el peso del tiempo y sin él)
  const eq = new Map()
  const de = id => { if (!eq.has(id)) eq.set(id, { id, pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, wPj: 0, wPts: 0, wGf: 0, wGc: 0, wTit: 0, titulos: 0 }); return eq.get(id) }
  partidos.forEach(m => {
    const w = peso(m.played_at)
    ;[[m.home_team_id, m.home_score || 0, m.away_score || 0], [m.away_team_id, m.away_score || 0, m.home_score || 0]].forEach(([id, a, b]) => {
      const e = de(id)
      e.pj++; e.gf += a; e.gc += b; e.wPj += w; e.wGf += w * a; e.wGc += w * b
      if (a > b) { e.pg++; e.wPts += 3 * w } else if (a === b) { e.pe++; e.wPts += w } else e.pp++
    })
  })
  // Títulos: final ganada o logro "campeón" guardado (uno por torneo)
  const campeonDe = new Map()   // tournament_id → { team, fecha }
  const finalesPorTorneo = new Map()
  partidos.filter(m => m.fase === 'final').forEach(m => { if (!finalesPorTorneo.has(m.tournament_id)) finalesPorTorneo.set(m.tournament_id, []); finalesPorTorneo.get(m.tournament_id).push(m) })
  finalesPorTorneo.forEach((lista, tid) => { const c = campeonDeFinal(lista); if (c) campeonDe.set(tid, { team: c.equipo.id, fecha: c.fecha }) })
  logros.forEach(l => { if (l.team_id && l.tournament_id && !ninos.has(l.tournament_id) && !campeonDe.has(l.tournament_id)) campeonDe.set(l.tournament_id, { team: l.team_id, fecha: null }) })
  // Fecha del último partido de cada torneo (para el peso del título)
  const ultimo = new Map()
  partidos.forEach(m => { const t = new Date(m.played_at || 0).getTime(); if (t > (ultimo.get(m.tournament_id) || 0)) ultimo.set(m.tournament_id, t) })
  campeonDe.forEach((c, tid) => { if (!eq.has(c.team)) return; const e = eq.get(c.team); e.titulos++; e.wTit += 3 * peso(c.fecha || ultimo.get(tid)) })

  const lista = [...eq.values()].filter(e => e.pj >= MIN_PJ_EQUIPO)
  if (!lista.length) return []
  const sW = lista.reduce((s, e) => s + e.wPj, 0) || 1
  const ref = { pts: lista.reduce((s, e) => s + e.wPts, 0) / sW, gf: lista.reduce((s, e) => s + e.wGf, 0) / sW, gc: lista.reduce((s, e) => s + e.wGc, 0) / sW }
  const prom = (e, campo, r) => (e[campo] + K_EQUIPO * r) / (e.wPj + K_EQUIPO)
  const comps = [
    { k: 'pts', peso: .30, nombre: 'Puntos por partido', valor: e => prom(e, 'wPts', ref.pts), mejorMayor: true, ver: e => `${((e.pg * 3 + e.pe) / e.pj).toFixed(1)} de 3` },
    { k: 'dif', peso: .20, nombre: 'Diferencia de gol por partido', valor: e => prom(e, 'wGf', ref.gf) - prom(e, 'wGc', ref.gc), mejorMayor: true, ver: e => { const d = (e.gf - e.gc) / e.pj; return `${d >= 0 ? '+' : ''}${d.toFixed(1)}` } },
    { k: 'gf', peso: .15, nombre: 'Goles a favor por partido', valor: e => prom(e, 'wGf', ref.gf), mejorMayor: true, ver: e => (e.gf / e.pj).toFixed(1) },
    { k: 'tit', peso: .15, nombre: 'Títulos', valor: e => e.wTit, mejorMayor: true, ver: e => (e.titulos ? `${e.titulos} ${e.titulos === 1 ? 'título' : 'títulos'}` : 'ninguno todavía') },
    { k: 'gc', peso: .10, nombre: 'Goles en contra por partido', valor: e => prom(e, 'wGc', ref.gc), mejorMayor: false, ver: e => (e.gc / e.pj).toFixed(1) },
    { k: 'pj', peso: .10, nombre: 'Partidos jugados', valor: e => e.wPj, mejorMayor: true, ver: e => `${e.pj}` },
  ]
  const ordenadas = comps.map(c => lista.map(c.valor).sort((a, b) => a - b))
  const medias = lista.map(e => {
    const partes = comps.map((c, i) => ({ k: c.k, nombre: c.nombre, peso: c.peso, texto: c.ver(e), p: c.k === 'tit' && !(e.wTit > 0) ? 0 : pSinMi(ordenadas[i], c.valor(e), c.mejorMayor) }))
    return { ...e, partes, media: aMedia(partes.reduce((s, x) => s + x.peso * x.p, 0)) }
  })
  const ord = medias.map(m => m.media).sort((a, b) => a - b)
  medias.forEach(m => { m.superaA = Math.round(pSinMi(ord, m.media, true) * 100); m.total = medias.length })
  return medias.sort((a, b) => b.media - a.media || b.pj - a.pj)
}

async function armarTopEquipos() {
  const todas2 = await calcularMediasEquipos()
  const candidatos = todas2.slice(0, CUANTOS + 10)
  if (!candidatos.length) return []
  let { data: teams, error } = await supabase.from('teams').select('id, name, logo_url, tipo').in('id', candidatos.map(c => c.id))
  if (error) teams = (await supabase.from('teams').select('id, name, logo_url').in('id', candidatos.map(c => c.id))).data
  const porId = new Map((teams || []).map(t => [String(t.id), t]))
  return candidatos.filter(c => porId.has(String(c.id)) && porId.get(String(c.id)).tipo !== 'escuela').slice(0, CUANTOS).map((c, i) => {
    const t = porId.get(String(c.id))
    return {
      puesto: i + 1, id: c.id, nombre: t.name || 'Equipo', escudo: t.logo_url || null, media: c.media, tipo: 'equipo',
      pj: c.pj, pg: c.pg, pe: c.pe, pp: c.pp, gf: c.gf, gc: c.gc, titulos: c.titulos, superaA: c.superaA, total: c.total,
      partes: c.partes.map(x => ({ k: x.k, nombre: x.nombre, texto: x.texto, p: Math.round(x.p * 100), peso: Math.round(x.peso * 100) })),
    }
  })
}

// Los tres Top 10 juntos
export async function armarTops() {
  const [j, equipos] = await Promise.all([armarTopJugadores(), armarTopEquipos().catch(() => [])])
  await ponerFocos([...(j.jugadores || []), ...(j.arqueros || [])])
  return { v: 2, f: 1, jugadores: j.jugadores, arqueros: j.arqueros, equipos }
}

// Guarda la foto de los Top 10 en la portada (sin tocar lo demás de la portada). Solo funciona para administradores.
// forzar = true: aunque la última sea reciente. Devuelve { ok, top10?, error? }
export async function actualizarTop10Portada({ forzar = false } = {}) {
  const { data, error } = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
  if (error) return { ok: false, error: error.message }
  const actual = data?.portada_inicio || {}
  // f: 1 = ya trae dónde está la cara de cada foto (si no, se rehace aunque sea reciente)
  const reciente = actual.top10?.t && actual.top10?.v === 2 && actual.top10?.f === 1 && Date.now() - actual.top10.t < CADA_CUANTO
  if (!forzar && (actual.modo !== 'top10' || reciente)) return { ok: true, sinCambios: true, top10: actual.top10 || null }
  const tops = await armarTops()
  if (!tops.jugadores.length && !tops.arqueros.length && !tops.equipos.length) return { ok: false, error: 'Todavía no hay jugadores ni equipos con media (se necesitan 3 partidos)' }
  const top10 = { t: Date.now(), ...tops }
  // Se vuelve a leer justo antes de guardar, por si alguien cambió la portada mientras se calculaba
  const { data: d2 } = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
  const nuevo = { ...(d2?.portada_inicio || actual), top10 }
  const { error: e2 } = await supabase.from('site_config').upsert({ id: true, portada_inicio: nuevo, updated_at: new Date().toISOString() }, { onConflict: 'id' })
  if (e2) return { ok: false, error: e2.message }
  return { ok: true, top10 }
}
