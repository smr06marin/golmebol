import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { FaWhatsapp } from 'react-icons/fa'
import { supabase } from '../lib/supabase'
import { getHours, horasSeguidasLibres, horaFin, fmtDate, fmtMoney, nombreCancha, intervalosSolapan, esBuscaRivalAbierto, horasBloque } from '../lib/escenarioHelpers'
import { fmtHora12 } from '../lib/horaHelpers'

// Ventana de reserva DENTRO de la web del escenario (golmebol.com/elgol): se reserva sin salir de la página.
// Hace lo mismo que la página /reservar: revisa que el horario siga libre, guarda la solicitud y abre WhatsApp.
// También: "busco rival" (fútbol 5, 7 y 11) y "jugar contra" un equipo que está buscando rival.
const C = {
  bg: '#07130c', bg2: '#0c1d13', card: '#10241a', borde: '#1d3a2a', verde: '#2bd46c', verde2: '#a7ff3a',
  texto: '#f4fff7', texto2: '#b7cfc0', muted: '#7b9585', rojo: '#ff5a5a', ambar: '#ffc048',
}
const FD = "'Big Shoulders Display', 'Bebas Neue', Impact, sans-serif"
const FB = "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
const inp = { width: '100%', height: 50, borderRadius: 14, border: `1.5px solid ${C.borde}`, background: C.bg2, color: C.texto, padding: '0 14px', fontSize: '1rem', outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }
const lbl = { display: 'block', fontFamily: FB, fontWeight: 800, fontSize: '.85rem', letterSpacing: '.06em', textTransform: 'uppercase', color: C.texto2, margin: '12px 0 6px' }

export default function ReservaElGolSheet({ escenario, canchas, reservas, cancha, fecha, hora, rival = null, onCerrar, onCambio }) {
  const canchaObj = canchas.find(c => c.slug === cancha) || null
  const bloque = horasBloque(canchaObj)
  const horas = getHours(escenario, canchaObj)
  const maxHoras = bloque > 1 ? bloque : Math.max(1, horasSeguidasLibres(reservas, cancha, fecha, horas, hora, 3))
  const [horasSel, setHorasSel] = useState(1)
  const nH = bloque > 1 ? bloque : horasSel
  const precio = (canchaObj?.precio_hora || 0) * nH
  // paso: elegir (hay un equipo buscando rival a esa hora) | reservar | unirse
  const [paso, setPaso] = useState(rival ? 'elegir' : 'reservar')
  const [buscaRival, setBuscaRival] = useState(false)
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [equipo, setEquipo] = useState('')
  const [error, setError] = useState('')
  const [estado, setEstado] = useState('idle') // idle | esperando | ok | ocupado
  const [contra, setContra] = useState(rival) // equipo al que se une como rival

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const rangoTxt = (h, n) => `${fmtHora12(h)}${n > 1 ? ` a ${fmtHora12(horaFin(h, n))}` : ''}`
  const nombreC = nombreCancha(canchas, cancha)
  const wa = escenario?.whatsapp

  // ── Reservar (o publicar "busco rival") ──
  const msgReserva = (buscaRival ? `Hola, tengo mi equipo y BUSCO RIVAL en la ${nombreC}.\n` : `Hola, quiero reservar la ${nombreC}.\n`) +
    `Nombre: ${nombre.trim() || '-'}\nWhatsApp: ${telefono.trim() || '-'}\nEquipo: ${equipo.trim() || '-'}\nFecha: ${fmtDate(fecha)}\nHora: ${rangoTxt(hora, nH)}\nDuración: ${nH} ${nH === 1 ? 'hora' : 'horas'}${precio > 0 ? '\nValor: ' + fmtMoney(precio) : ''}`
  async function reservar(e) {
    e.preventDefault()
    const waUrl = e.currentTarget.href
    if (!nombre.trim()) return setError('Escribe tu nombre')
    if (!telefono.trim()) return setError('Escribe tu número de WhatsApp')
    if (buscaRival && !equipo.trim()) return setError('Escribe el nombre de tu equipo para buscar rival')
    setError(''); setEstado('esperando')
    const duracion = nH * 60
    const { data: actuales, error: errCheck } = await supabase.rpc('escenario_ocupacion', { p_escenario_id: escenario.id, p_cancha: cancha, p_fecha: fecha })
    if (errCheck) { setEstado('idle'); return setError('No se pudo revisar el horario. Revisa tu conexión e intenta otra vez.') }
    const choca = (actuales || []).some(r => (r.estado === 'aceptada' || r.estado === 'pendiente' || r.estado === 'mantenimiento') && !esBuscaRivalAbierto(r) && intervalosSolapan(hora, duracion, r.hora, r.duracion))
    if (choca) { setEstado('ocupado'); onCambio?.(); return }
    const otro = buscaRival ? (actuales || []).find(r => esBuscaRivalAbierto(r) && intervalosSolapan(hora, duracion, r.hora, r.duracion)) : null
    if (otro) { setEstado('idle'); setContra(otro); setPaso('unirse'); return }
    const { error: errIns } = await supabase.from('escenario_reservas').insert({
      escenario_id: escenario.id, cancha, fecha, hora, duracion,
      nombre: nombre.trim(), telefono: telefono.trim(), equipo: equipo.trim() || null,
      estado: 'pendiente', pago: 'pendiente', monto: precio, monto_pagado: 0,
      ...(buscaRival ? { busca_rival: true } : {}),
    })
    if (errIns) { setEstado('idle'); return setError('No se pudo guardar la reserva. Revisa tu conexión e intenta otra vez.') }
    onCambio?.(); setEstado('ok')
    if (waUrl) window.open(waUrl, '_blank')
  }

  // ── Unirse como rival ──
  const hC = contra ? Math.max(1, Math.round((contra.duracion || 60) / 60)) : 1
  const msgUnirse = contra ? `Hola, quiero jugar contra ${contra.equipo || 'el equipo que busca rival'} en la ${nombreCancha(canchas, contra.cancha)}.\n` +
    `Fecha: ${fmtDate(contra.fecha)}\nHora: ${rangoTxt(contra.hora, hC)}\nNombre: ${nombre.trim() || '-'}\nWhatsApp: ${telefono.trim() || '-'}\nMi equipo: ${equipo.trim() || '-'}` : ''
  async function unirse(e) {
    e.preventDefault()
    const waUrl = e.currentTarget.href
    if (!nombre.trim() || !telefono.trim() || !equipo.trim()) return setError('Escribe tu nombre, tu WhatsApp y el nombre de tu equipo')
    setError(''); setEstado('esperando')
    const { error: err } = await supabase.rpc('escenario_unirse_rival', { p_reserva: contra.id, p_nombre: nombre.trim(), p_telefono: telefono.trim(), p_equipo: equipo.trim() })
    if (err) {
      const m = String(err.message || '')
      setEstado('idle'); onCambio?.()
      return setError(/disponible|rival|pas[oó]|reserv/i.test(m) && !/function|schema/i.test(m) ? m : 'No se pudo guardar. Revisa tu conexión e intenta otra vez.')
    }
    onCambio?.(); setEstado('ok')
    if (waUrl) window.open(waUrl, '_blank')
  }

  const titulo = paso === 'unirse' && contra ? `Jugar contra ${contra.equipo || 'ellos'}` : paso === 'elegir' ? 'Este horario tiene rival esperando' : `Reservar ${nombreC}`
  const sub = paso === 'unirse' && contra
    ? `${nombreCancha(canchas, contra.cancha)} · ${fmtDate(contra.fecha)} · ${rangoTxt(contra.hora, hC)}${canchaObj?.incluye ? ' · ' + canchaObj.incluye : ''}`
    : `${fmtDate(fecha)} · ${rangoTxt(hora, nH)}${precio > 0 ? ' · ' + fmtMoney(precio) : ''}${canchaObj?.incluye ? ' · ' + canchaObj.incluye : ''}`
  const boton = (fondo, color = '#04100a') => ({ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: 56, borderRadius: 16, border: 'none', background: fondo, color, fontFamily: FD, fontWeight: 900, fontSize: '1.25rem', textTransform: 'uppercase', cursor: 'pointer', textDecoration: 'none', boxSizing: 'border-box' })

  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(0,0,0,.65)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', background: C.card, border: `1px solid ${C.borde}`, borderBottom: 'none', borderRadius: '26px 26px 0 0', padding: '18px 18px calc(22px + env(safe-area-inset-bottom))', color: C.texto, boxShadow: '0 -20px 50px rgba(0,0,0,.5)', animation: 'gmWebSube .3s ease both' }}>
        <div style={{ width: 44, height: 5, borderRadius: 3, background: C.borde, margin: '0 auto 12px' }}/>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.7rem', textTransform: 'uppercase', lineHeight: 1 }}>{titulo}</div>
            <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 6 }}>{sub}</div>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" style={{ width: 42, height: 42, borderRadius: 12, border: `1px solid ${C.borde}`, background: C.bg2, color: C.texto, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><X size={20}/></button>
        </div>

        {estado === 'ok' ? (
          <div style={{ textAlign: 'center', padding: '22px 0 6px' }}>
            <div style={{ fontSize: '2.6rem' }}>{paso === 'unirse' ? '🤝' : '✅'}</div>
            <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.5rem', textTransform: 'uppercase', marginTop: 6 }}>{paso === 'unirse' ? '¡Partido armado!' : buscaRival ? '¡Ya estás buscando rival!' : '¡Reserva enviada!'}</div>
            <div style={{ color: C.texto2, fontSize: '.92rem', margin: '8px 0 18px', lineHeight: 1.5 }}>
              {paso === 'unirse' ? 'La cancha les confirma a los dos equipos por WhatsApp.'
                : buscaRival ? 'Tu equipo ya sale en la página y en el flyer buscando rival. Cuando alguien se una, la cancha te avisa por WhatsApp.'
                : 'Quedó pendiente de confirmar. La cancha te responde por WhatsApp.'} Si no le diste enviar al mensaje, hazlo.
            </div>
            <button type="button" onClick={onCerrar} style={boton(C.verde)}>Listo</button>
          </div>
        ) : estado === 'ocupado' ? (
          <div style={{ textAlign: 'center', padding: '22px 0 6px' }}>
            <div style={{ fontSize: '2.4rem' }}>😕</div>
            <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.4rem', textTransform: 'uppercase', marginTop: 6 }}>Ese horario se acaba de ocupar</div>
            <div style={{ color: C.texto2, fontSize: '.92rem', margin: '8px 0 18px' }}>Alguien lo reservó justo antes que tú. Escoge otro horario.</div>
            <button type="button" onClick={onCerrar} style={boton(C.verde)}>Ver otros horarios</button>
          </div>
        ) : estado === 'esperando' ? (
          <div style={{ textAlign: 'center', padding: '30px 0 16px', color: C.texto2, fontWeight: 700 }}>Guardando… ya casi se abre WhatsApp</div>
        ) : paso === 'elegir' ? (
          <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
            <div style={{ background: 'rgba(255,192,72,.1)', border: `1.5px solid ${C.ambar}`, borderRadius: 16, padding: '14px 16px' }}>
              <div style={{ fontFamily: FD, fontWeight: 900, fontSize: '1.3rem', textTransform: 'uppercase', color: C.ambar }}>⚔️ {rival?.equipo || 'Un equipo'} busca rival</div>
              <div style={{ color: C.texto2, fontSize: '.9rem', marginTop: 4, lineHeight: 1.45 }}>Si solo tienes tu equipo, juega contra ellos. Si tienes los dos equipos, puedes reservar la cancha completa.</div>
            </div>
            <button type="button" onClick={() => { setContra(rival); setPaso('unirse'); setError('') }} style={boton(C.ambar, '#1a1000')}>⚔️ Jugar contra {rival?.equipo || 'ellos'}</button>
            <button type="button" onClick={() => { setPaso('reservar'); setError('') }} style={{ ...boton('transparent', C.texto), border: `1.5px solid ${C.borde}`, fontSize: '1.05rem' }}>Tengo los dos equipos: reservar</button>
          </div>
        ) : paso === 'unirse' ? (
          <div style={{ marginTop: 6 }}>
            <label style={lbl}>Tu nombre *</label><input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Tu nombre" style={inp}/>
            <label style={lbl}>Tu WhatsApp *</label><input type="tel" inputMode="tel" value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="300 123 4567" style={inp}/>
            <label style={lbl}>Nombre de tu equipo *</label><input value={equipo} onChange={e => setEquipo(e.target.value)} placeholder="Nombre del equipo" style={inp}/>
            {error && <div style={{ color: C.rojo, fontWeight: 700, fontSize: '.88rem', marginTop: 12 }}>{error}</div>}
            <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msgUnirse)}` : undefined} target="_blank" rel="noreferrer" onClick={unirse} style={{ ...boton(C.ambar, '#1a1000'), marginTop: 18 }}>⚔️ Unirme como rival</a>
          </div>
        ) : (
          <div style={{ marginTop: 6 }}>
            {bloque > 1 ? (
              <div style={{ marginTop: 14, background: 'rgba(43,212,108,.08)', border: `1px solid ${C.borde}`, borderRadius: 14, padding: '10px 14px', color: C.texto2, fontWeight: 700, fontSize: '.9rem' }}>
                ⏱️ Esta cancha se alquila por {bloque} horas: {rangoTxt(hora, bloque)}
              </div>
            ) : (
              <>
                <label style={lbl}>¿Cuántas horas?</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {[1, 2, 3].map(n => {
                    const ok = n <= maxHoras, act = horasSel === n
                    return (
                      <button key={n} type="button" disabled={!ok} onClick={() => setHorasSel(n)}
                        style={{ height: 58, borderRadius: 14, border: `1.5px solid ${act ? C.verde : C.borde}`, background: act ? 'rgba(43,212,108,.14)' : C.bg2, color: C.texto, opacity: ok ? 1 : .35, cursor: ok ? 'pointer' : 'not-allowed', fontFamily: FB, fontWeight: 800 }}>
                        <div style={{ fontSize: '1.05rem' }}>{n} {n === 1 ? 'hora' : 'horas'}</div>
                        <div style={{ fontSize: '.8rem', color: C.texto2 }}>{fmtMoney((canchaObj?.precio_hora || 0) * n)}</div>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
            {canchaObj?.permite_rival && (
              <>
                <label style={lbl}>¿Tienes los dos equipos?</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[[false, '✅ Sí, tengo rival', 'Reservo la cancha'], [true, '⚔️ No, busco rival', 'Solo tengo mi equipo']].map(([v, t, d]) => (
                    <button key={String(v)} type="button" onClick={() => { setBuscaRival(v); setError('') }}
                      style={{ padding: '10px 6px', borderRadius: 14, cursor: 'pointer', textAlign: 'center', border: `1.5px solid ${buscaRival === v ? (v ? C.ambar : C.verde) : C.borde}`, background: buscaRival === v ? (v ? 'rgba(255,192,72,.12)' : 'rgba(43,212,108,.12)') : C.bg2, color: C.texto }}>
                      <div style={{ fontFamily: FB, fontWeight: 800, fontSize: '1rem' }}>{t}</div>
                      <div style={{ fontSize: '.75rem', color: C.texto2, marginTop: 2 }}>{d}</div>
                    </button>
                  ))}
                </div>
                {buscaRival && (
                  <div style={{ marginTop: 8, fontSize: '.82rem', color: C.texto2, background: 'rgba(255,192,72,.08)', borderRadius: 12, padding: '9px 12px', lineHeight: 1.45 }}>
                    Tu equipo sale publicado <b style={{ color: C.ambar }}>buscando rival</b> en la página y en el flyer. Mientras nadie se una, el horario sigue libre: si un grupo con los dos equipos lo reserva primero, la cancha te avisa por WhatsApp.
                  </div>
                )}
              </>
            )}
            <label style={lbl}>Tu nombre *</label><input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Tu nombre" style={inp}/>
            <label style={lbl}>Tu WhatsApp *</label><input type="tel" inputMode="tel" value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="300 123 4567" style={inp}/>
            <label style={lbl}>{buscaRival ? 'Nombre de tu equipo *' : 'Equipo (opcional)'}</label><input value={equipo} onChange={e => setEquipo(e.target.value)} placeholder="Nombre del equipo" style={inp}/>
            {error && <div style={{ color: C.rojo, fontWeight: 700, fontSize: '.88rem', marginTop: 12 }}>{error}</div>}
            <a href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msgReserva)}` : undefined} target="_blank" rel="noreferrer" onClick={reservar} style={{ ...boton(buscaRival ? C.ambar : C.verde, buscaRival ? '#1a1000' : '#04100a'), marginTop: 18 }}>
              {buscaRival ? '⚔️ Publicar que busco rival' : <><FaWhatsapp size={20}/> Reservar {precio > 0 ? fmtMoney(precio) : ''}</>}
            </a>
            <div style={{ textAlign: 'center', color: C.muted, fontSize: '.78rem', marginTop: 8 }}>Tu reserva queda guardada y se abre WhatsApp para confirmarla con la cancha.</div>
          </div>
        )}
      </div>
    </div>
  )
}
