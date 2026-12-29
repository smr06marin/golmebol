import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

// Apodos para lo que sale EN VIVO (transmisión y portada).
// La planilla del árbitro guarda el nombre completo en el partido en vivo; acá se busca,
// por id, cómo quiere salir cada jugador en público: Primer nombre "Apodo" (lo arma la
// vista players_publico). Solo se piden los jugadores que tienen apodo, una sola vez.
// Devuelve { [playerId]: 'Daniel "El Toro"' } para pegarlo al partido como `apodos`.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const cache = new Map() // id → nombre público (null = sin apodo o todavía buscando)

function idsDePartidos(matches) {
  const ids = new Set()
  ;(matches || []).forEach(m => [m?.live_state, m?.live_state_rapida].forEach(s => {
    if (!s) return
    ;[...(s.jugadoresLocal || []), ...(s.jugadoresVisitante || [])].forEach(j => { if (j?.id) ids.add(String(j.id)) })
    ;(s.eventos || []).forEach(e => { if (e?.jugadorId) ids.add(String(e.jugadorId)) })
  }))
  return [...ids].filter(id => UUID.test(id))
}

const desdeCache = () => Object.fromEntries([...cache].filter(([, v]) => v))

export function useApodosEnVivo(matches) {
  const [apodos, setApodos] = useState(desdeCache)
  const montado = useRef(true)
  useEffect(() => { montado.current = true; return () => { montado.current = false } }, [])

  useEffect(() => {
    const faltan = idsDePartidos(matches).filter(id => !cache.has(id))
    if (!faltan.length) return
    faltan.forEach(id => cache.set(id, null))
    ;(async () => {
      let hay = false
      for (let i = 0; i < faltan.length; i += 100) {
        try {
          const { data, error } = await supabase.from('players_publico').select('id, name').in('id', faltan.slice(i, i + 100)).not('apodo', 'is', null)
          if (error) return // todavía no existe la columna apodo: se queda el nombre de la planilla
          ;(data || []).forEach(p => { if (p?.name) { cache.set(p.id, p.name); hay = true } })
        } catch { return }
      }
      if (hay && montado.current) setApodos(desdeCache())
    })()
  }, [matches])

  return apodos
}
