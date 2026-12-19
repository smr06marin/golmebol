import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Trophy, ExternalLink } from 'lucide-react'

// POLLA GOLMEBOL — la configura el administrador principal (está en /admin/patrocinadores).
// Se guarda en site_config.portada_inicio.polla = { activa, torneo_id, torneo_nombre, premio, desde }.
// 'desde' se pone solo al activarla: así entran los partidos de cuartos, semis y final que se jueguen de ahí en adelante.
// Necesita la migración migracion_polla_golmebol.sql.

export default function PollaAdmin() {
  const [torneos, setTorneos] = useState([])
  const [cfg, setCfg] = useState(null) // config guardada
  const [torneoId, setTorneoId] = useState('')
  const [premio, setPremio] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState(null)

  useEffect(() => {
    supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle().then(({ data }) => {
      const c = data?.portada_inicio?.polla || null
      setCfg(c)
      if (c) { setTorneoId(c.torneo_id || ''); setPremio(c.premio || '') }
    })
    supabase.from('tournaments').select('id, name, archivado').order('created_at', { ascending: false }).limit(300).then(({ data }) => {
      const lista = (data || []).filter(t => !t.archivado)
      setTorneos(lista)
      setTorneoId(id => id || (lista.find(t => /club de los amigos/i.test(t.name))?.id || ''))
    })
  }, [])

  async function guardar(activa) {
    if (activa && !torneoId) { setAviso({ tipo: 'error', texto: 'Escoge el torneo.' }); return }
    setGuardando(true); setAviso(null)
    try {
      const { data, error: e1 } = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
      if (e1) throw new Error(e1.message)
      const actual = data?.portada_inicio?.polla || {}
      const t = torneos.find(x => x.id === torneoId)
      const mismoTorneo = actual.torneo_id === torneoId
      const nueva = {
        activa,
        torneo_id: torneoId || actual.torneo_id || null,
        torneo_nombre: t?.name?.trim() || actual.torneo_nombre || '',
        premio: premio.trim(),
        // Al activar por primera vez (o cambiar de torneo) la polla empieza desde ahora
        desde: activa && (!mismoTorneo || !actual.desde) ? new Date().toISOString() : (actual.desde || null),
        // El partido con rival por definir (Semifinal 2) se conserva si sigue siendo el mismo torneo
        ...(mismoTorneo && actual.especial ? { especial: actual.especial } : {}),
      }
      const portada = { ...(data?.portada_inicio || {}), polla: nueva }
      const { error } = await supabase.from('site_config').upsert({ id: true, portada_inicio: portada, updated_at: new Date().toISOString() }, { onConflict: 'id' })
      if (error) throw new Error(error.message)
      setCfg(nueva)
      setAviso({ tipo: 'ok', texto: activa ? '✓ Listo. La polla ya sale en la página de inicio.' : '✓ Listo. La polla quedó apagada (no sale en el inicio).' })
    } catch (e) {
      setAviso({ tipo: 'error', texto: 'No se pudo guardar — ' + (e.message || 'intenta otra vez') })
    } finally { setGuardando(false) }
  }

  const btn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '12px 18px', borderRadius: 8, fontSize: '.95rem', fontWeight: 700, cursor: 'pointer', border: 'none', fontFamily: 'inherit' }
  const activa = !!cfg?.activa

  return (
    <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: 12, padding: 20, marginBottom: 24, boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#202124', fontSize: '1rem' }}>
        <Trophy size={18} color="#f5a623"/> Polla Golmebol
        <span style={{ marginLeft: 'auto', fontSize: '.78rem', fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: activa ? '#e6f4ea' : '#f1f3f4', color: activa ? '#137333' : '#5f6368' }}>{activa ? 'ACTIVA' : 'APAGADA'}</span>
      </div>
      <p style={{ margin: '6px 0 14px', fontSize: '.85rem', color: '#5f6368', lineHeight: 1.5 }}>
        Los jugadores registrados adivinan los marcadores de <b>cuartos, semifinal y final</b> del torneo que escojas.
        Exacto: 6 puntos · Empate: 3 · Ganador: 2 · Semis y final valen el doble. Cada partido se cierra solo cuando empieza.
      </p>

      <div style={{ fontSize: '.85rem', fontWeight: 700, color: '#202124', marginBottom: 6 }}>1. Torneo</div>
      <select value={torneoId} onChange={e => setTorneoId(e.target.value)}
        style={{ width: '100%', maxWidth: 460, padding: '11px 12px', borderRadius: 10, border: '1px solid #dadce0', fontSize: '1rem', fontFamily: 'inherit', background: '#fff', color: '#202124' }}>
        <option value="">Escoge el torneo…</option>
        {torneos.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>

      <div style={{ fontSize: '.85rem', fontWeight: 700, color: '#202124', margin: '14px 0 6px' }}>2. Premio (sale grande en la polla)</div>
      <input value={premio} onChange={e => setPremio(e.target.value)} maxLength={120} placeholder="Ej: Camiseta oficial + $100.000"
        style={{ width: '100%', maxWidth: 460, boxSizing: 'border-box', padding: '11px 12px', borderRadius: 10, border: '1px solid #dadce0', fontSize: '1rem', fontFamily: 'inherit' }}/>

      <div style={{ fontSize: '.85rem', fontWeight: 700, color: '#202124', margin: '14px 0 6px' }}>3. Guarda</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" disabled={guardando} onClick={() => guardar(true)} style={{ ...btn, background: '#1a73e8', color: '#fff', opacity: guardando ? .6 : 1 }}>
          {guardando ? 'Guardando…' : activa ? 'Guardar cambios' : 'Activar la polla'}
        </button>
        {activa && <button type="button" disabled={guardando} onClick={() => guardar(false)} style={{ ...btn, background: '#fce8e6', color: '#c5221f' }}>Apagar la polla</button>}
        <a href="/polla" target="_blank" rel="noopener noreferrer" style={{ ...btn, background: '#f1f3f4', color: '#202124', textDecoration: 'none' }}><ExternalLink size={16}/> Ver la polla</a>
      </div>
      {cfg?.especial?.activa && (
        <div style={{ marginTop: 12, fontSize: '.85rem', color: '#5f6368', background: '#f8f9fa', borderRadius: 8, padding: '8px 12px' }}>
          ✓ <b>{cfg.especial.titulo || 'Semifinal 2'}</b> con rival por definir: activa en la polla (los jugadores escogen el rival y el marcador).
        </div>
      )}
      {aviso && <div style={{ marginTop: 10, fontSize: '.88rem', fontWeight: 600, color: aviso.tipo === 'ok' ? '#137333' : '#c5221f' }}>{aviso.texto}</div>}
    </div>
  )
}
