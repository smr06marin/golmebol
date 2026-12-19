import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, Trophy, Minus, Plus, Check, Lock, Clock, LogIn, Users, UserRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/authStore'
import { LIMA, FG, FC, FD } from '../components/TituloSeccion'
import { urlMini, alFallarMini } from '../lib/imagenMini'
import { cargarPartidosPolla, cargarRankingPolla, guardarPronostico, leerConfigPolla, fechaPartido, cierraEn, FASES, PUNTOS, multiplicador, muestraJugando, cargarEspecialPolla, guardarEspecial, perdedorPronostico } from '../lib/polla'

// ── POLLA GOLMEBOL ───────────────────────────────────────────────────────────
// 1) Pronosticar: el jugador pone el marcador de cada partido (cuartos, semis, final) antes de que empiece.
// 2) Tabla: quién lleva más puntos. Solo juegan jugadores registrados (entran con su cédula).
const C = { bg: '#0b0e12', card: '#141a22', card2: '#19202a', border: '#232b36', text: '#fff', text2: '#c9c9c9', muted: '#8a8a8a', gold: '#f5a623', red: '#e5433d' }

function Escudo({ equipo, size = 64 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: 16, background: C.bg, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
      {equipo?.logo_url
        ? <img src={urlMini(equipo.logo_url, size)} onError={alFallarMini} alt="" loading="lazy" style={{ width: '88%', height: '88%', objectFit: 'contain' }}/>
        : <span style={{ fontFamily: FD, color: LIMA, fontSize: size * .4 }}>{(equipo?.name || '?').slice(0, 2)}</span>}
    </div>
  )
}

function Contador({ valor, onCambio, deshabilitado }) {
  const btn = { width: 44, height: 44, borderRadius: 12, border: `1px solid ${C.border}`, background: C.card2, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: deshabilitado ? 'default' : 'pointer', opacity: deshabilitado ? .35 : 1 }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <button type="button" aria-label="Sumar gol" disabled={deshabilitado} onClick={() => onCambio(Math.min(30, (valor ?? -1) + 1))} style={btn}><Plus size={20}/></button>
      <div style={{ width: 64, height: 64, borderRadius: 14, background: '#05080c', border: `2px solid ${valor == null ? C.border : LIMA}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontSize: '2.6rem', color: valor == null ? C.muted : '#fff' }}>
        {valor ?? '–'}
      </div>
      <button type="button" aria-label="Restar gol" disabled={deshabilitado || !valor} onClick={() => onCambio(Math.max(0, (valor || 0) - 1))} style={{ ...btn, opacity: deshabilitado || !valor ? .35 : 1 }}><Minus size={20}/></button>
    </div>
  )
}

// Empate: el jugador escoge quién gana los penales
function SelectorPenales({ equipos, valor, onCambio }) {
  return (
    <div style={{ marginTop: 14, background: C.card2, border: `1px solid ${valor ? C.border : C.gold}`, borderRadius: 14, padding: '10px 10px 12px' }}>
      <div style={{ fontFamily: FG, fontWeight: 900, fontSize: '1.05rem', textTransform: 'uppercase', textAlign: 'center', letterSpacing: '.02em' }}>
        Empate · <span style={{ color: valor ? LIMA : C.gold }}>¿Quién gana los penales?</span>
      </div>
      <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {equipos.map(t => t && (
          <button key={t.id} type="button" onClick={() => onCambio(t.id)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', color: valor === t.id ? '#10160a' : '#fff', textAlign: 'left',
              background: valor === t.id ? LIMA : C.card, border: `2px solid ${valor === t.id ? LIMA : C.border}` }}>
            <Escudo equipo={t} size={34}/>
            <span style={{ fontWeight: 900, fontSize: '.78rem', lineHeight: 1.1, textTransform: 'uppercase', minWidth: 0 }}>{t.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function TarjetaPartido({ p, logueado, onGuardado }) {
  const [h, setH] = useState(p.mio?.h ?? null)
  const [a, setA] = useState(p.mio?.a ?? null)
  const [pen, setPen] = useState(p.mio?.pen ?? null) // quién gana los penales si pone empate
  const [estado, setEstado] = useState(null) // { tipo: 'ok' | 'error' | 'guardando', texto }
  const empate = h != null && a != null && h === a
  const guardado = p.mio && p.mio.h === h && p.mio.a === a && (!empate || p.mio.pen === pen)
  const cierra = !p.cerrado ? cierraEn(p.played_at) : null
  const terminado = p.status === 'finished' && p.home_score != null
  const x2 = multiplicador(p.fase) > 1

  async function guardar() {
    if (h == null || a == null) { setEstado({ tipo: 'error', texto: 'Pon los goles de los dos equipos.' }); return }
    if (empate && !pen) { setEstado({ tipo: 'error', texto: 'Pusiste empate: escoge quién gana los penales.' }); return }
    setEstado({ tipo: 'guardando', texto: 'Guardando…' })
    try {
      await guardarPronostico(p.id, h, a, empate ? pen : null)
      setEstado({ tipo: 'ok', texto: '¡Pronóstico guardado!' })
      onGuardado(p.id, h, a, empate ? pen : null)
    } catch (e) { setEstado({ tipo: 'error', texto: e.message }) }
  }

  return (
    <div style={{ background: C.card, border: `1px solid ${guardado && !p.cerrado ? 'rgba(200,245,60,.45)' : C.border}`, borderRadius: 18, padding: '14px 14px 16px', marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '.74rem', fontWeight: 800, letterSpacing: '.06em', color: C.muted, textTransform: 'uppercase' }}>
        <span>{fechaPartido(p.played_at)}{p.location ? ` · ${p.location}` : ''}</span>
        {x2 && <span style={{ background: C.gold, color: '#1a1200', borderRadius: 6, padding: '2px 7px', fontWeight: 900 }}>PUNTOS ×2</span>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 12 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
          <Escudo equipo={p.home}/>
          <div style={{ fontWeight: 900, fontSize: '.86rem', lineHeight: 1.1, textTransform: 'uppercase' }}>{p.home?.name || 'Por definir'}</div>
        </div>

        {terminado ? (
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '.68rem', fontWeight: 800, color: C.muted, letterSpacing: '.12em' }}>RESULTADO</div>
            <div style={{ fontFamily: FD, fontSize: '3rem', lineHeight: 1 }}>{p.home_score} <span style={{ color: C.muted }}>-</span> {p.away_score}</div>
          </div>
        ) : p.cerrado || !logueado ? (
          <div style={{ fontFamily: FD, fontSize: '2.2rem', color: LIMA }}>VS</div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Contador valor={h} onCambio={v => { setH(v); setEstado(null) }}/>
            <span style={{ fontFamily: FD, fontSize: '2rem', color: C.muted }}>-</span>
            <Contador valor={a} onCambio={v => { setA(v); setEstado(null) }}/>
          </div>
        )}

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
          <Escudo equipo={p.away}/>
          <div style={{ fontWeight: 900, fontSize: '.86rem', lineHeight: 1.1, textTransform: 'uppercase' }}>{p.away?.name || 'Por definir'}</div>
        </div>
      </div>

      {/* Empate: quién gana los penales */}
      {empate && !p.cerrado && logueado && (
        <SelectorPenales equipos={[p.home, p.away]} valor={pen} onCambio={id => { setPen(id); setEstado(null) }}/>
      )}

      {/* Pie de la tarjeta según el estado */}
      {p.cerrado ? (
        <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: C.card2, borderRadius: 12, padding: '10px 12px', fontSize: '.88rem', fontWeight: 700 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: C.text2 }}>
            <Lock size={15}/> {p.mio ? <>Tu pronóstico: <b style={{ color: '#fff' }}>{p.mio.h} - {p.mio.a}{p.mio.pen ? ` · pen. ${[p.home, p.away].find(t => t?.id === p.mio.pen)?.name || ''}` : ''}</b></> : 'No pronosticaste'}
          </span>
          {terminado && p.mio && <span style={{ fontFamily: FD, fontSize: '1.5rem', color: p.mio.puntos ? LIMA : C.muted }}>+{p.mio.puntos || 0} PTS</span>}
          {!terminado && <span style={{ color: C.muted, fontSize: '.8rem' }}>Ya empezó</span>}
        </div>
      ) : !logueado ? null : (
        <>
          <button type="button" onClick={guardar} disabled={estado?.tipo === 'guardando' || guardado}
            style={{ marginTop: 14, width: '100%', height: 52, borderRadius: 14, border: 'none', cursor: guardado ? 'default' : 'pointer', fontFamily: FG, fontWeight: 900, fontSize: '1.25rem', letterSpacing: '.04em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              background: guardado ? 'rgba(200,245,60,.12)' : LIMA, color: guardado ? LIMA : '#10160a' }}>
            {guardado ? <><Check size={20}/> Guardado {p.mio.h} - {p.mio.a}</> : estado?.tipo === 'guardando' ? 'Guardando…' : p.mio ? 'Cambiar pronóstico' : 'Guardar pronóstico'}
          </button>
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '.8rem', fontWeight: 700 }}>
            <span style={{ color: estado?.tipo === 'error' ? C.red : estado?.tipo === 'ok' ? LIMA : C.muted }}>
              {estado?.texto || (guardado ? 'Lo puedes cambiar hasta que empiece el partido.' : '')}
            </span>
            {cierra && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: LIMA, whiteSpace: 'nowrap' }}><Clock size={13}/> Cierra en {cierra}</span>}
          </div>
        </>
      )}
    </div>
  )
}

// ── Partido con rival por definir (ej: Semifinal 2 = Marmesas vs el que pierda la Semifinal 1) ──
// El rival sale SOLO del pronóstico del primer partido (previo): el que el jugador pone perdiendo,
// o si puso empate, el que NO gana los penales. Aquí solo se pone el marcador.
function TarjetaEspecial({ e, previo, logueado, onGuardado }) {
  const [gf, setGf] = useState(e.mio?.gf ?? null)
  const [gr, setGr] = useState(e.mio?.gr ?? null)
  const [estado, setEstado] = useState(null)
  const [a, b] = e.opciones
  const x2 = multiplicador(e.fase)
  const ptsRival = (e.puntos_rival || 3) * x2
  const guardado = e.mio && e.mio.gf === gf && e.mio.gr === gr
  const cierra = !e.cerrado ? cierraEn(e.cierra) : null
  const editable = logueado && !e.cerrado
  const rivalReal = e.real?.rival_id ? e.opciones.find(o => o.id === e.real.rival_id) || null : null
  const terminado = e.real?.status === 'finished' && e.real.gf != null
  // Mi rival: sale de lo que guardé en el primer partido
  const miRival = (previo?.mio ? perdedorPronostico(previo.mio, previo.home, previo.away) : null)
    || e.opciones.find(o => o.id === e.rival_previsto) || null
  const rivalEnPantalla = e.cerrado && rivalReal ? rivalReal : miRival
  const totalPts = e.mio && rivalReal ? (e.mio.pts_rival || 0) + (e.mio.pts_marcador || 0) : null
  const nombreCorto = t => (t?.name || '').replace(/\s+FC$/i, '')

  async function guardar() {
    if (!miRival) { setEstado({ tipo: 'error', texto: 'Primero guarda arriba el marcador del primer partido.' }); return }
    if (gf == null || gr == null) { setEstado({ tipo: 'error', texto: 'Pon los goles de los dos equipos.' }); return }
    setEstado({ tipo: 'guardando', texto: 'Guardando…' })
    try {
      await guardarEspecial(gf, gr)
      setEstado({ tipo: 'ok', texto: '¡Pronóstico guardado!' })
      onGuardado(gf, gr)
    } catch (err) { setEstado({ tipo: 'error', texto: err.message }) }
  }

  return (
    <div style={{ background: C.card, border: `1px solid ${guardado && !e.cerrado ? 'rgba(200,245,60,.45)' : C.border}`, borderRadius: 18, padding: '14px 14px 16px', marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '.74rem', fontWeight: 800, letterSpacing: '.06em', color: C.muted, textTransform: 'uppercase' }}>
        <span>{fechaPartido(e.played_at)}{e.location ? ` · ${e.location}` : ''}</span>
        {x2 > 1 && <span style={{ background: C.gold, color: '#1a1200', borderRadius: 6, padding: '2px 7px', fontWeight: 900, whiteSpace: 'nowrap' }}>PUNTOS ×{x2}</span>}
      </div>
      <div style={{ marginTop: 8, fontSize: '.82rem', fontWeight: 700, color: C.text2, lineHeight: 1.35 }}>
        <b style={{ color: '#fff' }}>{e.titulo}:</b> {nombreCorto(e.fijo)} vs el que pierda {nombreCorto(a)} vs {nombreCorto(b)}
      </div>

      {/* Marcador: Marmesas vs el rival que sale del primer partido */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 12 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
          <Escudo equipo={e.fijo}/>
          <div style={{ fontWeight: 900, fontSize: '.86rem', lineHeight: 1.1, textTransform: 'uppercase' }}>{e.fijo?.name}</div>
        </div>
        {terminado ? (
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '.68rem', fontWeight: 800, color: C.muted, letterSpacing: '.12em' }}>RESULTADO</div>
            <div style={{ fontFamily: FD, fontSize: '3rem', lineHeight: 1 }}>{e.real.gf} <span style={{ color: C.muted }}>-</span> {e.real.gr}</div>
          </div>
        ) : !editable ? (
          <div style={{ fontFamily: FD, fontSize: '2.2rem', color: LIMA }}>VS</div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Contador valor={gf} deshabilitado={!miRival} onCambio={v => { setGf(v); setEstado(null) }}/>
            <span style={{ fontFamily: FD, fontSize: '2rem', color: C.muted }}>-</span>
            <Contador valor={gr} deshabilitado={!miRival} onCambio={v => { setGr(v); setEstado(null) }}/>
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
          {rivalEnPantalla ? <Escudo equipo={rivalEnPantalla}/> : (
            <div style={{ width: 64, height: 64, borderRadius: 16, border: `2px dashed ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontSize: '2rem', color: C.muted }}>?</div>
          )}
          <div style={{ fontWeight: 900, fontSize: '.86rem', lineHeight: 1.1, textTransform: 'uppercase', color: rivalEnPantalla ? '#fff' : C.muted }}>{rivalEnPantalla?.name || 'Por definir'}</div>
        </div>
      </div>

      {/* De dónde sale el rival */}
      {!e.cerrado && (
        <div style={{ marginTop: 12, borderRadius: 12, padding: '9px 12px', fontSize: '.82rem', fontWeight: 700, lineHeight: 1.4,
          background: miRival ? 'rgba(200,245,60,.08)' : 'rgba(245,166,35,.10)', border: `1px solid ${miRival ? 'rgba(200,245,60,.35)' : 'rgba(245,166,35,.45)'}`, color: miRival ? C.text2 : C.gold }}>
          {miRival
            ? <>Según tu pronóstico de arriba, pierde <b style={{ color: '#fff' }}>{miRival.name}</b> y juega contra {nombreCorto(e.fijo)}. Si aciertas el rival: <b style={{ color: LIMA }}>+{ptsRival} puntos</b>.</>
            : <>Primero guarda arriba tu marcador de {nombreCorto(a)} vs {nombreCorto(b)}. El que pongas perdiendo es el rival de {nombreCorto(e.fijo)} (si pones empate, escoge quién gana los penales).</>}
        </div>
      )}

      {e.cerrado ? (
        <div style={{ marginTop: 14, background: C.card2, borderRadius: 12, padding: '10px 12px', fontSize: '.88rem', fontWeight: 700 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: C.text2, minWidth: 0 }}>
              <Lock size={15} style={{ flexShrink: 0 }}/>
              {e.mio
                ? <span>Tu pronóstico: <b style={{ color: '#fff' }}>{nombreCorto(e.fijo)} {e.mio.gf} - {e.mio.gr} {nombreCorto(miRival)}</b></span>
                : 'No pronosticaste'}
            </span>
            {totalPts != null && (terminado || e.mio.pts_rival > 0) && <span style={{ fontFamily: FD, fontSize: '1.5rem', color: totalPts ? LIMA : C.muted, whiteSpace: 'nowrap' }}>+{totalPts} PTS</span>}
          </div>
          {e.mio && rivalReal && (
            <div style={{ marginTop: 6, fontSize: '.78rem', color: C.muted }}>
              Rival: <b style={{ color: e.mio.pts_rival ? LIMA : C.text2 }}>+{e.mio.pts_rival || 0}</b>
              {terminado && <> · Marcador: <b style={{ color: e.mio.pts_marcador ? LIMA : C.text2 }}>+{e.mio.pts_marcador || 0}</b></>}
            </div>
          )}
          {!rivalReal && <div style={{ marginTop: 6, fontSize: '.78rem', color: C.muted }}>Ya empezó el primer partido. Espera a ver quién es el rival.</div>}
        </div>
      ) : !logueado ? null : (
        <>
          <button type="button" onClick={guardar} disabled={estado?.tipo === 'guardando' || guardado || !miRival}
            style={{ marginTop: 14, width: '100%', height: 52, borderRadius: 14, border: 'none', cursor: guardado || !miRival ? 'default' : 'pointer', fontFamily: FG, fontWeight: 900, fontSize: '1.25rem', letterSpacing: '.04em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              background: guardado ? 'rgba(200,245,60,.12)' : !miRival ? C.card2 : LIMA, color: guardado ? LIMA : !miRival ? C.muted : '#10160a' }}>
            {guardado ? <><Check size={20}/> Guardado {e.mio.gf} - {e.mio.gr}</> : estado?.tipo === 'guardando' ? 'Guardando…' : e.mio ? 'Cambiar pronóstico' : 'Guardar pronóstico'}
          </button>
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '.8rem', fontWeight: 700 }}>
            <span style={{ color: estado?.tipo === 'error' ? C.red : estado?.tipo === 'ok' ? LIMA : C.muted }}>
              {estado?.texto || (guardado ? 'Lo puedes cambiar hasta que empiece el primer partido.' : 'Se cierra cuando empieza el primer partido.')}
            </span>
            {cierra && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: LIMA, whiteSpace: 'nowrap' }}><Clock size={13}/> Cierra en {cierra}</span>}
          </div>
        </>
      )}
    </div>
  )
}

export default function PollaPage() {
  const navigate = useNavigate()
  const { user, loading: cargandoSesion, logout } = useAuthStore()
  const [perfil, setPerfil] = useState(null) // { uid, data } — el jugador de la cuenta con sesión
  const [config, setConfig] = useState(undefined)
  const [partidos, setPartidos] = useState(null)
  const [especial, setEspecial] = useState(null)
  const [ranking, setRanking] = useState(null)
  const [tab, setTab] = useState('pronosticar')
  const [error, setError] = useState(null)

  useEffect(() => {
    supabase.from('site_config').select('portada_inicio').eq('id', true).maybeSingle()
      .then(({ data }) => setConfig(leerConfigPolla(data?.portada_inicio)))
      .catch(() => setConfig(null))
  }, [])

  // Quién está jugando: la polla es solo para jugadores, identificados por su cédula
  const uid = user?.id || null
  useEffect(() => {
    if (!uid) return
    supabase.from('players').select('id, name, numero_cedula, photo_face_url, photo_url').eq('user_id', uid).limit(1).maybeSingle()
      .then(({ data }) => setPerfil({ uid, data: data || null }), () => setPerfil({ uid, data: null }))
  }, [uid])
  // undefined: cargando · null: sin sesión o la cuenta no es de jugador · {…}: el jugador
  const jugador = cargandoSesion ? undefined : !uid ? null : perfil?.uid === uid ? perfil.data : undefined

  async function entrarConCedula() {
    try { await supabase.auth.signOut() } catch { /* igual se sale */ }
    logout()
    navigate('/jugador/login?volver=/polla')
  }

  useEffect(() => {
    if (cargandoSesion) return
    cargarPartidosPolla().then(setPartidos).catch(() => { setPartidos([]); setError('No se pudo cargar la polla. Revisa tu internet.') })
    cargarRankingPolla(200).then(setRanking).catch(() => {})
    cargarEspecialPolla().then(setEspecial).catch(() => setEspecial(null))
  }, [cargandoSesion, user?.id])

  const porFase = useMemo(() => {
    const g = { cuartos: [], semifinal: [], final: [] }
    ;(partidos || []).forEach(p => { (g[p.fase] || (g[p.fase] = [])).push(p) })
    return g
  }, [partidos])

  function alGuardarEspecial(gf, gr) {
    setEspecial(e => e && { ...e, mio: { gf, gr, pts_rival: 0, pts_marcador: 0 }, participantes: e.mio ? e.participantes : (e.participantes || 0) + 1 })
    cargarRankingPolla(200).then(setRanking).catch(() => {})
  }

  function alGuardar(id, h, a, pen = null) {
    setPartidos(ps => ps.map(p => p.id === id ? { ...p, mio: { h, a, pen, puntos: null }, participantes: p.mio ? p.participantes : p.participantes + 1 } : p))
    cargarRankingPolla(200).then(setRanking).catch(() => {})
  }

  const logueado = !!jugador
  const ced = String(jugador?.numero_cedula || '')
  const yo = ranking?.yo
  const pendientes = (partidos || []).filter(p => !p.cerrado && p.played_at && !p.mio).length + (especial && !especial.cerrado && !especial.mio ? 1 : 0)

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: "'Inter', system-ui, sans-serif", paddingBottom: 60 }}>
      <div style={{ maxWidth: 620, margin: '0 auto', padding: '14px 16px 0' }}>
        <button type="button" onClick={() => navigate('/')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', color: C.muted, fontSize: '.9rem', fontWeight: 700, cursor: 'pointer', padding: '6px 0', fontFamily: 'inherit' }}>
          <ChevronLeft size={18}/> Volver al inicio
        </button>

        {/* Encabezado */}
        <div style={{ marginTop: 6, borderRadius: 22, padding: '20px 18px', background: `radial-gradient(90% 70% at 100% 0%, rgba(200,245,60,.18), transparent 60%), repeating-linear-gradient(135deg, rgba(255,255,255,.025) 0 2px, transparent 2px 14px), linear-gradient(180deg, #121821, #0b0e12)`, border: `1px solid ${C.border}` }}>
          <div style={{ fontFamily: FC, fontWeight: 700, fontSize: '.8rem', letterSpacing: '.24em', color: LIMA, textTransform: 'uppercase' }}>{config?.torneo_nombre || 'Golmebol'}</div>
          <h1 style={{ margin: '4px 0 0', fontFamily: FG, fontWeight: 900, fontSize: 'clamp(2.6rem, 12vw, 3.6rem)', lineHeight: .9, textTransform: 'uppercase' }}>Polla <span style={{ color: LIMA }}>Golmebol</span></h1>
          <div style={{ marginTop: 8, color: C.text2, fontSize: '.95rem', lineHeight: 1.5 }}>Adivina los marcadores de cuartos, semifinal y final. El que más puntos haga hasta la final, gana.</div>
          {config?.premio && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(245,166,35,.12)', border: '1px solid rgba(245,166,35,.45)', borderRadius: 14, padding: '10px 14px' }}>
              <Trophy size={28} color={C.gold} style={{ flexShrink: 0 }}/>
              <div><div style={{ fontFamily: FC, fontWeight: 700, fontSize: '.72rem', letterSpacing: '.2em', color: C.gold }}>PREMIO</div>
                <div style={{ fontWeight: 900, fontSize: '1.1rem', lineHeight: 1.2 }}>{config.premio}</div></div>
            </div>
          )}
        </div>

        {config === null && (
          <div style={{ marginTop: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 20, textAlign: 'center', color: C.text2 }}>
            En este momento no hay polla abierta. ¡Pronto viene la próxima!
          </div>
        )}

        {config && (<>
          {/* Mis puntos / entrar */}
          {logueado && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 12, background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: '10px 12px' }}>
              <div style={{ width: 48, height: 48, borderRadius: '50%', overflow: 'hidden', background: C.border, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {jugador.photo_face_url || jugador.photo_url
                  ? <img src={urlMini(jugador.photo_face_url || jugador.photo_url, 48)} onError={alFallarMini} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 25%' }}/>
                  : <UserRound size={24} color={C.muted}/>}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.12em', color: C.muted }}>JUEGAS COMO</div>
                <div style={{ fontWeight: 900, fontSize: '1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'capitalize' }}>{(jugador.name || '').toLowerCase()}</div>
                {ced && <div style={{ fontSize: '.78rem', color: C.muted, fontWeight: 700 }}>Cédula ••••{ced.slice(-4)}</div>}
              </div>
              <button type="button" onClick={entrarConCedula}
                style={{ flexShrink: 0, background: 'transparent', border: `1px solid ${C.border}`, color: C.text2, borderRadius: 10, padding: '8px 10px', fontSize: '.8rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>No soy yo</button>
            </div>
          )}
          {!cargandoSesion && jugador !== undefined && !logueado ? (
            <div style={{ marginTop: 14, background: C.card, border: `1px solid ${LIMA}`, borderRadius: 18, padding: 18, textAlign: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: '1.15rem' }}>{user ? 'Esta cuenta no es de jugador' : 'Para jugar, entra con tu cédula'}</div>
              <div style={{ color: C.text2, fontSize: '.9rem', marginTop: 4 }}>{user ? 'La polla es solo para jugadores. Entra con tu cédula de jugador.' : 'La polla es solo para jugadores registrados en Golmebol. Es gratis.'}</div>
              <button type="button" onClick={user ? entrarConCedula : () => navigate('/jugador/login?volver=/polla')}
                style={{ marginTop: 14, width: '100%', height: 56, borderRadius: 14, border: 'none', background: LIMA, color: '#10160a', fontFamily: FG, fontWeight: 900, fontSize: '1.35rem', textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, cursor: 'pointer' }}>
                <LogIn size={22}/> Entrar y jugar
              </button>
            </div>
          ) : logueado && (
            <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {[['TUS PUNTOS', yo?.puntos ?? 0, LIMA], ['PUESTO', yo?.pos ? `#${yo.pos}` : '—', '#fff'], ['EXACTOS', yo?.exactos ?? 0, '#fff']].map(([t, v, col]) => (
                <div key={t} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '10px 6px', textAlign: 'center' }}>
                  <div style={{ fontSize: '.66rem', fontWeight: 800, letterSpacing: '.12em', color: C.muted }}>{t}</div>
                  <div style={{ fontFamily: FD, fontSize: '2.2rem', lineHeight: 1.05, color: col }}>{v}</div>
                </div>
              ))}
            </div>
          )}

          {/* Pestañas */}
          <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 5 }}>
            {[['pronosticar', `Pronosticar${pendientes ? ` (${pendientes})` : ''}`], ['tabla', 'Tabla']].map(([k, t]) => (
              <button key={k} type="button" onClick={() => setTab(k)}
                style={{ height: 46, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: FG, fontWeight: 900, fontSize: '1.05rem', whiteSpace: 'nowrap', textTransform: 'uppercase', letterSpacing: '.03em', background: tab === k ? LIMA : 'transparent', color: tab === k ? '#10160a' : C.text2 }}>{t}</button>
            ))}
          </div>

          {error && <div style={{ marginTop: 12, color: C.red, fontWeight: 700 }}>{error}</div>}

          {tab === 'pronosticar' && (
            partidos == null ? <div style={{ marginTop: 20, color: C.muted, textAlign: 'center' }}>Cargando partidos…</div>
            : partidos.length === 0 ? <div style={{ marginTop: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 20, textAlign: 'center', color: C.text2 }}>Todavía no hay partidos programados. Vuelve pronto.</div>
            : ['cuartos', 'semifinal', 'final'].map(f => porFase[f]?.length || (especial && especial.fase === f) ? (
              <div key={f} style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h2 style={{ margin: 0, fontFamily: FG, fontWeight: 900, fontSize: '1.7rem', textTransform: 'uppercase' }}>{FASES[f]}</h2>
                  {multiplicador(f) > 1 && <span style={{ background: C.gold, color: '#1a1200', borderRadius: 6, padding: '2px 8px', fontWeight: 900, fontSize: '.75rem' }}>PUNTOS DOBLES</span>}
                </div>
                {!logueado && (porFase[f].some(p => !p.cerrado) || (especial?.fase === f && !especial.cerrado)) && <div style={{ marginTop: 8, color: C.muted, fontSize: '.85rem', fontWeight: 700 }}>Entra con tu cédula (arriba) para poner tus marcadores.</div>}
                {porFase[f].map(p => <TarjetaPartido key={p.id} p={p} logueado={logueado} onGuardado={alGuardar}/>)}
                {especial?.fase === f && <TarjetaEspecial key={`esp-${especial.previo_id}-${logueado}`} e={especial} previo={(partidos || []).find(p => p.id === especial.previo_id)} logueado={logueado} onGuardado={alGuardarEspecial}/>}
              </div>
            ) : (
              <div key={f} style={{ marginTop: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: C.card, border: `1px dashed ${C.border}`, borderRadius: 14, padding: '12px 14px' }}>
                <span style={{ fontFamily: FG, fontWeight: 900, fontSize: '1.3rem', textTransform: 'uppercase', color: C.text2 }}>{FASES[f]}</span>
                <span style={{ color: C.muted, fontSize: '.82rem', fontWeight: 700 }}>Se abre cuando la programen{multiplicador(f) > 1 ? ' · puntos ×2' : ''}</span>
              </div>
            ))
          )}

          {tab === 'tabla' && (
            <div style={{ marginTop: 14, background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: `1px solid ${C.border}`, fontSize: '.8rem', fontWeight: 800, color: C.muted, letterSpacing: '.08em' }}>
                <span>POSICIONES</span>{muestraJugando(ranking?.participantes) && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Users size={14}/> {ranking.participantes} JUGANDO</span>}
              </div>
              {ranking && !muestraJugando(ranking.participantes) && (
                <div style={{ padding: '14px', textAlign: 'center', background: 'rgba(200,245,60,.08)', borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ fontFamily: FG, fontWeight: 900, fontSize: '1.35rem', textTransform: 'uppercase', color: LIMA }}>¡La polla está empezando!</div>
                  <div style={{ color: C.text2, fontSize: '.88rem', fontWeight: 700, marginTop: 2 }}>Juega gratis y gana. ¡Sé de los primeros!</div>
                </div>
              )}
              {!ranking?.filas?.length ? (
                <div style={{ padding: 20, textAlign: 'center', color: C.text2 }}>Todavía nadie ha pronosticado. ¡Sé el primero!</div>
              ) : ranking.filas.map(f => (
                <div key={f.player_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: `1px solid #1d232c`, background: f.pos === 1 ? 'rgba(245,166,35,.08)' : 'transparent' }}>
                  <span style={{ fontFamily: FD, fontSize: '1.6rem', width: 30, textAlign: 'center', color: f.pos === 1 ? C.gold : f.pos <= 3 ? LIMA : '#fff' }}>{f.pos}</span>
                  <div style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', background: C.border, flexShrink: 0 }}>
                    {f.foto && <img src={urlMini(f.foto, 40)} onError={alFallarMini} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 25%' }}/>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '.95rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'capitalize' }}>{(f.nombre || '').toLowerCase()}</div>
                    <div style={{ fontSize: '.75rem', color: C.muted, fontWeight: 700 }}>{f.exactos} exactos · {f.aciertos} aciertos · {f.jugados} pronósticos</div>
                  </div>
                  <span style={{ fontFamily: FD, fontSize: '1.8rem', color: LIMA }}>{f.puntos}</span>
                </div>
              ))}
            </div>
          )}

          {/* Reglas */}
          <div style={{ marginTop: 20, background: C.card, border: `1px solid ${C.border}`, borderRadius: 18, padding: '14px 16px' }}>
            <div style={{ fontFamily: FG, fontWeight: 900, fontSize: '1.4rem', textTransform: 'uppercase' }}>¿Cómo se gana?</div>
            <ol style={{ margin: '8px 0 0', paddingLeft: 20, color: C.text2, fontSize: '.92rem', lineHeight: 1.7 }}>
              <li>Pon el marcador de cada partido <b style={{ color: '#fff' }}>antes de que empiece</b>. Lo puedes cambiar hasta esa hora.</li>
              <li>Marcador exacto: <b style={{ color: LIMA }}>{PUNTOS.exacto} puntos</b>.</li>
              <li>Acertaste que era empate (sin el marcador): <b style={{ color: LIMA }}>{PUNTOS.empate} puntos</b>.</li>
              <li>Acertaste el ganador (sin el marcador): <b style={{ color: LIMA }}>{PUNTOS.ganador} puntos</b>.</li>
              <li>Semifinal y final valen <b style={{ color: C.gold }}>el doble</b>.</li>
              {especial && <li>{especial.titulo} ({especial.fijo?.name} vs el que pierda el primer partido): el rival es el que pongas perdiendo en el primer partido. Acertar el rival da <b style={{ color: LIMA }}>{(especial.puntos_rival || 3) * multiplicador(especial.fase)} puntos</b>, y el marcador suma aparte aunque falles el rival.</li>}
              <li>Si pones <b style={{ color: '#fff' }}>empate</b>, escoge quién gana los penales.</li>
              <li>Cuenta el marcador del partido, sin penales. Gana quien más puntos tenga después de la final; si empatan, gana quien tenga más marcadores exactos.</li>
            </ol>
          </div>
        </>)}
      </div>
    </div>
  )
}
