import { supabase } from './supabase'
import { obtenerPesados, obtenerExtras, listaMedia, componentes, contar, aMedia, MIN_PJ_MEDIA } from './mediaJugador'
import { obtenerAgregado } from './rankingsJugadores'

// ── TOP 10 de la portada: los 10 jugadores con mejor MEDIA de Golmebol ────────────────────────────
// La media es la misma que ve cada jugador en su app (lib/mediaJugador.js): se calcula aquí para TODOS de una vez
// (arqueros contra arqueros y jugadores de campo contra jugadores de campo) y se toman las 10 más altas.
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

// Arma el Top 10 con nombre, foto y último equipo de cada uno
export async function armarTop10() {
  const todas = await calcularTodasLasMedias()
  const top = todas.slice(0, CUANTOS)
  if (!top.length) return []
  const ids = top.map(t => t.id)
  const [rPub, rEq] = await Promise.all([
    supabase.from('players_publico').select('id, name, photo_url, photo_face_url').in('id', ids),
    supabase.from('player_match_stats').select('player_id, created_at, teams(id, name, logo_url)').in('player_id', ids).order('created_at', { ascending: false }).limit(400),
  ])
  const pub = new Map((rPub.data || []).map(p => [String(p.id), p]))
  const equipo = new Map()
  ;(rEq.data || []).forEach(r => { const k = String(r.player_id); if (!equipo.has(k) && r.teams) equipo.set(k, { id: r.teams.id, name: r.teams.name, logo_url: r.teams.logo_url }) })
  return top.map((t, i) => {
    const p = pub.get(t.id) || {}
    return {
      puesto: i + 1, id: t.id, nombre: p.name || 'Jugador', foto: p.photo_face_url || p.photo_url || null,
      media: t.media, tipo: t.tipo, posicion: t.posLabel || null, pj: t.pj, superaA: t.superaA, total: t.total,
      equipo: equipo.get(t.id) || null,
      // El por qué de la media: cada cosa con su porcentaje (0–100) y su valor
      partes: t.partes.map(x => ({ k: x.k, nombre: x.nombre, texto: x.texto, p: Math.round(x.p * 100), peso: Math.round(x.peso * 100) })),
    }
  })
}

// Guarda la foto del Top 10 en la portada (sin tocar lo demás de la portada). Solo funciona para administradores.
// forzar = true: aunque la última sea reciente. Devuelve { ok, top10?, error? }
export async function actualizarTop10Portada({ forzar = false } = {}) {
  const { data, error } = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
  if (error) return { ok: false, error: error.message }
  const actual = data?.portada_inicio || {}
  if (!forzar && (actual.modo !== 'top10' || (actual.top10?.t && Date.now() - actual.top10.t < CADA_CUANTO))) return { ok: true, sinCambios: true, top10: actual.top10 || null }
  const jugadores = await armarTop10()
  if (!jugadores.length) return { ok: false, error: 'Todavía no hay jugadores con media (se necesitan 3 partidos)' }
  const top10 = { t: Date.now(), jugadores }
  // Se vuelve a leer justo antes de guardar, por si alguien cambió la portada mientras se calculaba
  const { data: d2 } = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
  const nuevo = { ...(d2?.portada_inicio || actual), top10 }
  const { error: e2 } = await supabase.from('site_config').upsert({ id: true, portada_inicio: nuevo, updated_at: new Date().toISOString() }, { onConflict: 'id' })
  if (e2) return { ok: false, error: e2.message }
  return { ok: true, top10 }
}
