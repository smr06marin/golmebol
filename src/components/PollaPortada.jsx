import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trophy, ArrowRight, Clock, Users } from 'lucide-react'
import { LIMA, FG, FC, FD } from './TituloSeccion'
import { urlMini, alFallarMini } from '../lib/imagenMini'
import { cargarPartidosPolla, cargarRankingPolla, proximoAbierto, cierraEn, fechaPartido, FASES, PUNTOS, muestraJugando } from '../lib/polla'

// Tarjeta de la POLLA GOLMEBOL en la página de inicio: premio, próximo partido con cuenta regresiva,
// los 3 primeros y el botón grande para jugar. Solo sale si el administrador la activó.
const CSS = `
@keyframes pollaBrillo { 0% { transform: translateX(-120%) skewX(-20deg) } 60%,100% { transform: translateX(320%) skewX(-20deg) } }
@keyframes pollaLatido { 0%,100% { transform: scale(1) } 50% { transform: scale(1.03) } }
.polla-cta { animation: pollaLatido 2.4s ease-in-out infinite }
.polla-cta:active { transform: scale(.97) }
@media (prefers-reduced-motion: reduce) { .polla-cta, .polla-brillo { animation: none !important } }
`

function Escudo({ equipo, size = 46 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: 12, background: '#0b0e12', border: '1px solid #232b36', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
      {equipo?.logo_url
        ? <img src={urlMini(equipo.logo_url, size)} onError={alFallarMini} alt="" loading="lazy" style={{ width: '88%', height: '88%', objectFit: 'contain' }}/>
        : <span style={{ fontFamily: FD, color: LIMA, fontSize: size * .42 }}>{(equipo?.name || '?').slice(0, 2)}</span>}
    </div>
  )
}

export default function PollaPortada({ config, enPortada = false }) {
  const navigate = useNavigate()
  const [partidos, setPartidos] = useState([])
  const [ranking, setRanking] = useState(null)
  const [, setTic] = useState(0)

  useEffect(() => {
    if (!config) return undefined
    let vivo = true
    cargarPartidosPolla().then(p => { if (vivo) setPartidos(p) }).catch(() => {})
    cargarRankingPolla(3).then(r => { if (vivo) setRanking(r) }).catch(() => {})
    const t = setInterval(() => setTic(x => x + 1), 60000)
    return () => { vivo = false; clearInterval(t) }
  }, [config])

  if (!config) return null
  const prox = proximoAbierto(partidos)
  const cierra = prox ? cierraEn(prox.played_at) : null
  // «Van ganando» solo cuando alguien ya tiene puntos (antes del primer partido saldrían todos en 0)
  const top = (ranking?.filas || []).filter(f => f.puntos > 0)
  const nJugando = ranking?.participantes || 0
  const textoJugando = muestraJugando(nJugando) ? `${nJugando} jugando` : '¡Sé de los primeros en jugar!'
  const ir = () => navigate('/polla')

  // Versión pequeña para la portada (cuando el juego del balón está apagado): solo el próximo partido y el botón
  if (enPortada) return (
    <div style={{ position: 'relative', width: '100%', margin: '14px auto 0', textAlign: 'left' }}>
      <style>{CSS}</style>
      <div className="gm-cristal" style={{ borderRadius: 18, padding: '10px 12px 12px', border: '1px solid rgba(200,245,60,.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontFamily: FC, fontWeight: 700, fontSize: '.74rem', letterSpacing: '.18em', color: LIMA, textTransform: 'uppercase' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Trophy size={13}/> Polla Golmebol</span>
          {cierra && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, letterSpacing: '.06em', whiteSpace: 'nowrap' }}><Clock size={12}/> Cierra en {cierra}</span>}
        </div>
        {prox && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <Escudo equipo={prox.home} size={36}/>
              <span style={{ fontWeight: 900, fontSize: '.76rem', textTransform: 'uppercase', lineHeight: 1.05, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{prox.home?.name}</span>
            </div>
            <span style={{ fontFamily: FD, color: LIMA, fontSize: '1.3rem' }}>VS</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, justifyContent: 'flex-end', textAlign: 'right' }}>
              <span style={{ fontWeight: 900, fontSize: '.76rem', textTransform: 'uppercase', lineHeight: 1.05, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{prox.away?.name}</span>
              <Escudo equipo={prox.away} size={36}/>
            </div>
          </div>
        )}
        {ranking && <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, fontSize: '.76rem', fontWeight: 800, color: '#c9c9c9' }}><Users size={13} color={LIMA}/> {textoJugando}</div>}
        <button type="button" className="polla-cta" onClick={ir}
          style={{ marginTop: 10, width: '100%', height: 50, borderRadius: 12, border: 'none', background: LIMA, color: '#10160a', fontFamily: FG, fontWeight: 900, fontSize: '1.3rem', letterSpacing: '.04em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer', boxShadow: '0 6px 20px rgba(200,245,60,.25)' }}>
          Jugar la polla <ArrowRight size={20}/>
        </button>
      </div>
    </div>
  )

  return (
    <section style={{ maxWidth: 1120, margin: '0 auto', padding: '40px 16px 0' }}>
      <style>{CSS}</style>
      <div role="button" tabIndex={0} onClick={ir} onKeyDown={e => { if (e.key === 'Enter') ir() }}
        style={{ position: 'relative', overflow: 'hidden', cursor: 'pointer', borderRadius: 22, padding: 2,
          background: `linear-gradient(135deg, ${LIMA}, #5fae1c 40%, #232b36 70%, ${LIMA})` }}>
        <div style={{ position: 'relative', borderRadius: 20, overflow: 'hidden', padding: '22px 18px 20px',
          background: `radial-gradient(90% 70% at 100% 0%, rgba(200,245,60,.16), transparent 60%), repeating-linear-gradient(135deg, rgba(255,255,255,.025) 0 2px, transparent 2px 14px), linear-gradient(180deg, #121821, #0b0e12)` }}>
          <div className="polla-brillo" aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, width: '30%', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.07), transparent)', animation: 'pollaBrillo 4.5s ease-in-out infinite' }}/>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: FC, fontWeight: 700, fontSize: '.8rem', letterSpacing: '.24em', color: LIMA, textTransform: 'uppercase' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: LIMA, boxShadow: `0 0 10px ${LIMA}` }}/> Gratis · Solo jugadores Golmebol
          </div>
          <h2 style={{ margin: '6px 0 0', fontFamily: FG, fontWeight: 900, fontSize: 'clamp(2.4rem, 11vw, 3.4rem)', lineHeight: .9, color: '#fff', textTransform: 'uppercase', letterSpacing: '.01em' }}>
            Polla <span style={{ color: LIMA }}>Golmebol</span>
          </h2>
          <div style={{ marginTop: 6, color: '#c9c9c9', fontSize: '.95rem', fontWeight: 600 }}>
            Adivina los marcadores de {config.torneo_nombre || 'los partidos'} — cuartos, semis y final.
          </div>

          {config.premio && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(245,166,35,.12)', border: '1px solid rgba(245,166,35,.45)', borderRadius: 14, padding: '10px 14px' }}>
              <Trophy size={26} color="#f5a623" style={{ flexShrink: 0 }}/>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontFamily: FC, fontWeight: 700, fontSize: '.72rem', letterSpacing: '.2em', color: '#f5a623' }}>PREMIO</div>
                <div style={{ color: '#fff', fontWeight: 900, fontSize: '1.05rem', lineHeight: 1.2 }}>{config.premio}</div>
              </div>
            </div>
          )}

          {prox && (
            <div style={{ marginTop: 14, background: 'rgba(0,0,0,.35)', border: '1px solid #232b36', borderRadius: 14, padding: '12px 12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '.72rem', fontWeight: 800, letterSpacing: '.08em', color: '#8a8a8a', textTransform: 'uppercase' }}>
                <span>{FASES[prox.fase] || prox.fase} · {fechaPartido(prox.played_at)}</span>
                {cierra && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: LIMA, whiteSpace: 'nowrap' }}><Clock size={13}/> {cierra}</span>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'start', gap: 8, marginTop: 10 }}>
                {[prox.home, null, prox.away].map((eq, i) => eq === null
                  ? <span key="vs" style={{ fontFamily: FD, color: LIMA, fontSize: '1.6rem', alignSelf: 'center', marginTop: -14 }}>VS</span>
                  : (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, minWidth: 0, textAlign: 'center' }}>
                      <Escudo equipo={eq} size={50}/>
                      <div style={{ fontWeight: 900, fontSize: '.8rem', textTransform: 'uppercase', lineHeight: 1.1, wordBreak: 'break-word' }}>{eq?.name || 'Por definir'}</div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {top.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: FC, fontWeight: 700, fontSize: '.78rem', letterSpacing: '.18em', color: '#8a8a8a', textTransform: 'uppercase', marginBottom: 6 }}>
                <span>Van ganando</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Users size={13}/> {textoJugando}</span>
              </div>
              {top.map((f, i) => (
                <div key={f.player_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: i ? '1px solid #1d232c' : 'none' }}>
                  <span style={{ fontFamily: FD, fontSize: '1.4rem', width: 22, textAlign: 'center', color: i === 0 ? '#f5a623' : '#fff' }}>{f.pos}</span>
                  <div style={{ width: 34, height: 34, borderRadius: '50%', overflow: 'hidden', background: '#232b36', flexShrink: 0 }}>
                    {f.foto && <img src={urlMini(f.foto, 34)} onError={alFallarMini} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 25%' }}/>}
                  </div>
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: '.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'capitalize' }}>{(f.nombre || '').toLowerCase()}</span>
                  <span style={{ fontFamily: FD, fontSize: '1.5rem', color: LIMA }}>{f.puntos}<small style={{ fontSize: '.8rem', marginLeft: 3, color: '#8a8a8a' }}>PTS</small></span>
                </div>
              ))}
            </div>
          )}

          {ranking && top.length === 0 && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 8, color: '#fff', fontWeight: 800, fontSize: '.92rem' }}>
              <Users size={16} color={LIMA}/> {textoJugando}
            </div>
          )}

          <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: '.74rem', fontWeight: 800, color: '#c9c9c9' }}>
            <span style={{ background: '#1a212b', borderRadius: 999, padding: '5px 10px' }}>Exacto <b style={{ color: LIMA }}>{PUNTOS.exacto}</b></span>
            <span style={{ background: '#1a212b', borderRadius: 999, padding: '5px 10px' }}>Empate <b style={{ color: LIMA }}>{PUNTOS.empate}</b></span>
            <span style={{ background: '#1a212b', borderRadius: 999, padding: '5px 10px' }}>Ganador <b style={{ color: LIMA }}>{PUNTOS.ganador}</b></span>
            <span style={{ background: '#1a212b', borderRadius: 999, padding: '5px 10px' }}>Semis y final <b style={{ color: LIMA }}>×2</b></span>
          </div>

          <button type="button" className="polla-cta" onClick={e => { e.stopPropagation(); ir() }}
            style={{ marginTop: 16, width: '100%', height: 58, borderRadius: 14, border: 'none', background: LIMA, color: '#10160a', fontFamily: FG, fontWeight: 900, fontSize: '1.45rem', letterSpacing: '.04em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, cursor: 'pointer', boxShadow: '0 8px 26px rgba(200,245,60,.28)' }}>
            Jugar la polla <ArrowRight size={22}/>
          </button>
        </div>
      </div>
    </section>
  )
}
