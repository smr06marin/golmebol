import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Lock, ExternalLink } from 'lucide-react'
import { FaInstagram } from 'react-icons/fa'

// Juego del balón de la página de inicio: cuenta de Instagram que la gente tiene que seguir para desbloquear el balón.
// Solo la ve el administrador principal (está en /admin/patrocinadores).
// Se guarda en site_config.portada_inicio.juego = { instagram: 'cuenta' } (sin migración: va dentro de la portada).
// Si está vacía, el balón queda libre para todos.

// Acepta "cuenta", "@cuenta" o el enlace completo de Instagram y deja solo el nombre de la cuenta
function limpiarCuentaIg(texto) {
  let t = (texto || '').trim()
  const m = t.match(/instagram\.com\/([^/?#\s]+)/i)
  if (m) t = m[1]
  return t.replace(/^@/, '').toLowerCase()
}
const cuentaValida = c => /^[a-z0-9._]{1,30}$/.test(c)

export default function JuegoDominadasAdmin() {
  const [guardada, setGuardada] = useState('')
  const [texto, setTexto] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState(null) // { texto, tipo }

  useEffect(() => {
    supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle().then(({ data, error }) => {
      if (error) return
      const c = data?.portada_inicio?.juego?.instagram || ''
      setGuardada(c); setTexto(c ? '@' + c : '')
    })
  }, [])

  async function guardar(cuenta) {
    setGuardando(true); setAviso(null)
    try {
      const { data, error: e1 } = await supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
      if (e1) throw new Error(e1.message)
      const nuevo = { ...(data?.portada_inicio || {}), juego: { ...(data?.portada_inicio?.juego || {}), instagram: cuenta || null } }
      const { error } = await supabase.from('site_config').upsert({ id: true, portada_inicio: nuevo, updated_at: new Date().toISOString() }, { onConflict: 'id' })
      if (error) throw new Error(error.message)
      setGuardada(cuenta); setTexto(cuenta ? '@' + cuenta : '')
      setAviso(cuenta
        ? { texto: `✓ Listo. Para jugar, la gente tiene que seguir a @${cuenta}.`, tipo: 'ok' }
        : { texto: '✓ Listo. El balón quedó libre: todos pueden jugar sin seguir ninguna cuenta.', tipo: 'ok' })
    } catch (e) {
      setAviso({ texto: 'No se pudo guardar — ' + (e.message || 'intenta otra vez'), tipo: 'error' })
    } finally { setGuardando(false) }
  }

  function alGuardar() {
    const c = limpiarCuentaIg(texto)
    if (!c) { setAviso({ texto: 'Escribe la cuenta de Instagram (ej. @golmeboloficial).', tipo: 'error' }); return }
    if (!cuentaValida(c)) { setAviso({ texto: 'Esa cuenta no parece de Instagram. Solo letras, números, puntos y guiones bajos.', tipo: 'error' }); return }
    guardar(c)
  }

  const cambio = limpiarCuentaIg(texto) !== guardada
  const btn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '11px 18px', borderRadius: 8, fontSize: '.9rem', fontWeight: 700, cursor: 'pointer', border: 'none', fontFamily: 'inherit' }

  return (
    <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: 12, padding: 20, marginBottom: 24, boxShadow: '0 1px 3px rgba(0,0,0,.06)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#202124', fontSize: '1rem' }}>
        <Lock size={18} color="#1a73e8"/> Juego del balón: desbloquear con Instagram
      </div>
      <p style={{ margin: '6px 0 14px', fontSize: '.85rem', color: '#5f6368', lineHeight: 1.5 }}>
        En la página de inicio el balón sale con candado y un botón <b>“Sigue a @cuenta”</b>. La persona toca el botón, se abre Instagram y,
        cuando vuelve a la página (después de 5 segundos), el balón queda desbloqueado en su celular.
        Si cambias la cuenta, a todos les vuelve a pedir que sigan la nueva.
      </p>

      <div style={{ fontSize: '.85rem', fontWeight: 700, color: '#202124', marginBottom: 6 }}>1. Escribe la cuenta de Instagram</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid #dadce0', borderRadius: 10, padding: '4px 4px 4px 12px', maxWidth: 420 }}>
        <FaInstagram size={20} color="#e1306c" style={{ flexShrink: 0 }}/>
        <input value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') alGuardar() }}
          placeholder="@golmeboloficial" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text"
          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: '1rem', padding: '9px 0', fontFamily: 'inherit', color: '#202124', background: 'transparent' }}/>
      </div>

      <div style={{ fontSize: '.85rem', fontWeight: 700, color: '#202124', margin: '14px 0 6px' }}>2. Guarda</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" onClick={alGuardar} disabled={guardando || !cambio}
          style={{ ...btn, background: '#1a73e8', color: '#fff', opacity: guardando || !cambio ? .5 : 1, cursor: guardando || !cambio ? 'default' : 'pointer' }}>
          {guardando ? 'Guardando…' : 'Guardar cuenta'}
        </button>
        {guardada && (
          <a href={`https://www.instagram.com/${guardada}/`} target="_blank" rel="noopener noreferrer" style={{ ...btn, background: '#fff', color: '#1a73e8', border: '1px solid #1a73e8', textDecoration: 'none' }}>
            <ExternalLink size={15}/> Probar el enlace
          </a>
        )}
        {guardada && (
          <button type="button" onClick={() => guardar('')} disabled={guardando} style={{ ...btn, background: '#fff', color: '#5f6368', border: '1px solid #dadce0' }}>
            Quitar el candado
          </button>
        )}
      </div>

      <div style={{ marginTop: 12, fontSize: '.82rem', fontWeight: 600, color: guardada ? '#1e8e3e' : '#5f6368' }}>
        {guardada ? `● Ahora: para jugar hay que seguir a @${guardada}` : '● Ahora: el balón está libre (sin candado)'}
      </div>
      {aviso && <div style={{ marginTop: 10, fontSize: '.85rem', fontWeight: 600, color: aviso.tipo === 'error' ? '#d93025' : '#1e8e3e' }}>{aviso.texto}</div>}
      <div style={{ marginTop: 10, fontSize: '.76rem', color: '#80868b', lineHeight: 1.45 }}>
        Instagram no deja comprobar si la persona de verdad le dio “Seguir”; por eso se pide que esté al menos 5 segundos en Instagram.
      </div>
    </div>
  )
}
