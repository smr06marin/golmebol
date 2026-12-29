import { useState } from 'react'
import { Tag } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { TarjetaPanel, G } from '../PanelUI'

// El jugador pone (o quita) su apodo. En todo lo público —transmisiones en vivo, goleadores,
// plantillas, flyers— sale como: Primer nombre "Apodo". En su perfil sigue el nombre completo.
const MAX = 20
const limpiar = v => String(v || '').replace(/["“”«»']/g, '').replace(/\s+/g, ' ')

function nombreConApodo(nombre, apodo) {
  const a = limpiar(apodo).trim()
  const n = String(nombre || '').trim()
  if (!a) return n
  const p = n.split(/\s+/)[0] || ''
  const primero = p ? p.charAt(0).toLocaleUpperCase('es') + p.slice(1).toLocaleLowerCase('es') : ''
  return primero ? `${primero} "${a}"` : `"${a}"`
}

export default function ApodoJugador({ player, onGuardado }) {
  const actual = player?.apodo || ''
  const [texto, setTexto] = useState(actual)
  const [estado, setEstado] = useState({ guardando: false, msg: '', error: false })
  const limpio = limpiar(texto).trim()
  const cambio = limpio !== actual
  const corto = limpio.length === 1

  const guardar = async (valor) => {
    setEstado({ guardando: true, msg: '', error: false })
    const { data, error } = await supabase.rpc('guardar_mi_apodo', { p_apodo: valor })
    if (error) {
      const sinMigracion = /guardar_mi_apodo|function|schema cache/i.test(error.message || '')
      setEstado({ guardando: false, error: true, msg: sinMigracion ? 'Todavía no está activo el apodo. Avísale al organizador.' : (error.message || 'No se pudo guardar') })
      return
    }
    const nuevo = data || ''
    setTexto(nuevo)
    onGuardado?.(nuevo || null)
    setEstado({ guardando: false, error: false, msg: nuevo ? '¡Listo! Así vas a salir en las transmisiones y en las tablas.' : 'Quitaste tu apodo. Vas a salir con tu nombre.' })
  }

  return (
    <TarjetaPanel icono={Tag} titulo="Mi apodo">
      <div style={{ fontSize: '.95rem', color: G.text2, lineHeight: 1.5, marginBottom: '12px' }}>
        ¿Cómo te conocen en la cancha? Así vas a salir en las transmisiones en vivo, la tabla de goleadores y todo lo público.
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <input value={texto} maxLength={MAX} placeholder="Ej: El Toro"
          onChange={e => { setTexto(limpiar(e.target.value)); if (estado.msg) setEstado(s => ({ ...s, msg: '' })) }}
          onKeyDown={e => { if (e.key === 'Enter' && cambio && !corto && !estado.guardando) guardar(limpio) }}
          style={{ flex: 1, minWidth: 0, minHeight: '48px', padding: '0 14px', background: G.bg, border: `1.5px solid ${G.border}`, borderRadius: '12px', color: G.text, fontSize: '1.05rem', fontFamily: 'inherit', outline: 'none' }}/>
        <button onClick={() => guardar(limpio)} disabled={!cambio || corto || estado.guardando}
          style={{ minHeight: '48px', padding: '0 18px', borderRadius: '12px', border: 'none', fontWeight: 800, fontSize: '1rem', fontFamily: 'inherit',
            background: cambio && !corto ? G.green : G.card2, color: cambio && !corto ? '#0a1a05' : G.muted, cursor: cambio && !corto ? 'pointer' : 'default' }}>
          {estado.guardando ? '…' : 'Guardar'}
        </button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: '8px', fontSize: '.82rem', color: G.muted }}>
        <span>{corto ? 'Mínimo 2 letras' : 'Sin groserías · máximo 20 letras'}</span>
        <span>{limpio.length}/{MAX}</span>
      </div>
      <div style={{ marginTop: '12px', padding: '12px 14px', background: G.bg, border: `1px dashed ${G.border}`, borderRadius: '12px' }}>
        <div style={{ fontSize: '.72rem', fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: G.muted, marginBottom: '4px' }}>Así vas a salir</div>
        <div style={{ fontWeight: 800, fontSize: '1.15rem', color: G.text }}>{nombreConApodo(player?.name, limpio) || '—'}</div>
      </div>
      {actual && !cambio && (
        <button onClick={() => guardar('')} disabled={estado.guardando}
          style={{ marginTop: '10px', background: 'none', border: 'none', color: G.muted, fontSize: '.88rem', textDecoration: 'underline', cursor: 'pointer', padding: '6px 0', fontFamily: 'inherit' }}>
          Quitar mi apodo
        </button>
      )}
      {estado.msg && (
        <div style={{ marginTop: '10px', fontSize: '.92rem', fontWeight: 700, color: estado.error ? '#e5433d' : G.green }}>{estado.msg}</div>
      )}
    </TarjetaPanel>
  )
}
