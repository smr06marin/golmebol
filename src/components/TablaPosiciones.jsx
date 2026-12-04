// ── Tabla de posiciones estilo "eliminatorias" ──────────────────────────────
// Fondo azul oscuro, cada equipo en una franja con su número en caja azul,
// escudo circular, nombre en blanco y los puntos resaltados en caja azul.
//
// rows: [{ equipo: { id, name, logo_url }, pj, pg, pe, pp, gf, gc, pts }]
// miEquipoId (opcional): resalta la fila de ese equipo
// titulo (opcional): encabezado dentro de la tarjeta
// row.descuento (opcional): { total, items:[{puntos, motivo}] } — puntos quitados/sumados por el organizador, se muestran con su motivo
// onDescontar (opcional, solo organizador): botón por equipo para gestionar descuentos
// renderInicioEquipo(row) / renderAccionesEquipo(row) (opcionales, solo admin): contenido extra al inicio y al final de la fila
// del equipo (por ejemplo el asa para arrastrar a otro grupo y el botón de mover).

import { Fragment } from 'react'

// En qué fase perdió el equipo que siguió como mejor perdedor
const NOMBRE_FASE_RESCATE = { octavos: 'OCTAVOS', cuartos: 'CUARTOS', semifinal: 'SEMIFINAL' }
import { useFavoritos } from '../lib/favoritos'
import BotonEstrella from './BotonEstrella'
import { urlMini, alFallarMini } from '../lib/imagenMini'

function LogoCircular({ logo, name, size = 30 }) {
  if (logo) return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: '#fff', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0,0,0,.4)' }}>
      <img src={urlMini(logo, Math.max(size, 40))} onError={alFallarMini} alt={name || ''} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '2px' }}/>
    </div>
  )
  const iniciales = (name || '?').split(/\s+/).map(w => w[0]).join('').substring(0, 2).toUpperCase()
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: 'rgba(255,255,255,.12)', border: '1px solid rgba(255,255,255,.25)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#cfe0ff', fontWeight: 800, fontSize: size * .34 }}>
      {iniciales}
    </div>
  )
}

// Méritos del torneo cuando ya se jugó la final (y el partido por el 3.er puesto, si hubo): campeón en dorado,
// subcampeón en plata, tercero en bronce y cuarto discreto. Se marcan en su fila sin moverlos de posición.
const PODIO = {
  1: { etiqueta: 'CAMPEÓN', icono: '🏆', chip: 'linear-gradient(110deg,#c9971c 0%,#f7d774 38%,#fff1b8 50%,#f7d774 62%,#c9971c 100%)', texto: '#2a1d00', nombre: '#ffe39a', borde: '#f5c84b', fondo: 'linear-gradient(90deg, rgba(245,200,75,.30), rgba(245,200,75,.07) 70%)', brillo: '0 0 0 1px rgba(245,200,75,.35), 0 6px 22px rgba(245,200,75,.22)' },
  2: { etiqueta: 'SUBCAMPEÓN', icono: '🥈', chip: 'linear-gradient(110deg,#8d99ab,#e9eef5 50%,#8d99ab)', texto: '#1b2230', nombre: '#e9eef5', borde: '#c3ccd8', fondo: 'linear-gradient(90deg, rgba(210,220,232,.22), rgba(210,220,232,.05) 70%)', brillo: '0 4px 16px rgba(210,220,232,.12)' },
  3: { etiqueta: 'TERCER PUESTO', icono: '🥉', chip: 'linear-gradient(110deg,#9a5a26,#e8a96d 50%,#9a5a26)', texto: '#2a1404', nombre: '#f3c69b', borde: '#d08a4e', fondo: 'linear-gradient(90deg, rgba(208,138,78,.22), rgba(208,138,78,.05) 70%)', brillo: 'none' },
  4: { etiqueta: 'CUARTO PUESTO', icono: '4°', chip: 'rgba(127,179,255,.20)', texto: '#cfe0ff', nombre: '#fff', borde: 'rgba(127,179,255,.55)', fondo: 'rgba(127,179,255,.08)', brillo: 'none' },
}
const ESTILO_PODIO = `
@keyframes gmBrilloCampeon { 0% { background-position: 120% 0 } 100% { background-position: -120% 0 } }
.gm-tp-campeon { background-size: 220% 100% !important; animation: gmBrilloCampeon 3.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .gm-tp-campeon { animation: none; } }
`

const COLS = '30px minmax(0,1fr) 26px 26px 26px 26px 26px 26px 30px 38px'
const ROJO = '#ff5a52'

// Estilos del indicador EN VIVO (punto que parpadea). Una sola vez por página.
const ESTILO_VIVO = `@keyframes gmVivoPulso { 0%,100% { opacity: 1; transform: scale(1) } 50% { opacity: .35; transform: scale(.7) } }`

// Diseño por pantalla. En computador/tablet: una sola línea por equipo (como siempre).
// En celular la línea única dejaba ~15px para el nombre ("LA M...", "EL C..."): ahora
// cada equipo ocupa DOS líneas — arriba el nombre completo (hasta 2 renglones) y los
// PUNTOS, abajo PJ PG PE PP GF GC +/- alineados bajo sus encabezados. No se quita ningún dato.
const ESTILO_TABLA = `
.gm-tp-grid { display: grid; grid-template-columns: ${COLS}; gap: 3px; align-items: center; }
.gm-tp-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 560px) {
  .gm-tp-grid { grid-template-columns: 30px repeat(7, minmax(0, 1fr)) 42px; column-gap: 3px; }
  .gm-tp-fila { row-gap: 6px; }
  .gm-tp-eqh { display: none; }
  .gm-tp-pos { grid-column: 1; grid-row: 1 / span 2; align-self: center; }
  .gm-tp-eq  { grid-column: 2 / 9; grid-row: 1; }
  .gm-tp-pts { grid-column: 9; grid-row: 1; }
  .gm-tp-n   { grid-row: 2; font-size: .8rem !important; }
  .gm-tp-name { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-height: 1.15; font-size: .84rem !important; word-break: break-word; }
}
`

// Todos los resultados jugados del equipo: verde = ganó, gris = empató, rojo = perdió. Los partidos por W salen con
// una "W": verde si ganó por W, roja si perdió por W (no se presentó).
// Se lee de izquierda (más viejo) a derecha (más reciente).
const COLOR_FORMA = { G: '#34c47c', E: '#8a97b3', P: '#ff5a52', W: '#34c47c', WP: '#ff5a52' }
const TEXTO_FORMA = { G: 'Ganó', E: 'Empató', P: 'Perdió', W: 'Ganó por W', WP: 'Perdió por W' }
const LETRA_FORMA = { G: 'G', E: 'E', P: 'P', W: 'W', WP: 'W' }
function FormaReciente({ forma }) {
  if (!forma || forma.length === 0) return null
  return (
    <span aria-label={'Resultados: ' + forma.map(f => TEXTO_FORMA[f]).join(', ')} style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', marginTop: '3px', maxWidth: '100%' }}>
      {forma.map((f, i) => (
        <span key={i} title={TEXTO_FORMA[f]} style={{ width: 13, height: 13, borderRadius: '50%', background: COLOR_FORMA[f], color: '#fff', fontSize: '.5rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1, opacity: i === forma.length - 1 ? 1 : .85, boxShadow: i === forma.length - 1 ? '0 0 0 1.5px rgba(255,255,255,.55)' : 'none' }}>{LETRA_FORMA[f] || f}</span>
      ))}
    </span>
  )
}

function PuntoVivo({ size = 7 }) {
  return <span style={{ width: size, height: size, borderRadius: '50%', background: ROJO, display: 'inline-block', flexShrink: 0, animation: 'gmVivoPulso 1.2s ease-in-out infinite' }}/>
}

export default function TablaPosiciones({ titulo, rows: filasRecibidas, miEquipoId, vacio = 'Sin resultados aún', onClickEquipo, clasifican = 0, eliminados, rivales, mejoresPerdedores, podio, onDescontar, renderInicioEquipo, renderAccionesEquipo }) {
  const { esFavorito, alternar } = useFavoritos()
  // Una fila sin equipo (equipo borrado o sacado del torneo) no se dibuja: si no, toda la página se caía
  const rows = (filasRecibidas || []).filter(r => r && r.equipo && r.equipo.id != null)
  if (!rows || rows.length === 0) return (
    <div style={{ background: 'linear-gradient(170deg,#0e2258,#08122e)', border: '1px solid #1e3a7a', borderRadius: '14px', padding: '40px', textAlign: 'center', color: '#8fa5cf', fontSize: '.85rem' }}>
      {vacio}
    </div>
  )

  // Si algún equipo tiene el partido EN JUEGO, la tabla ya lo está sumando
  // (provisional): se avisa arriba y la fila de cada equipo se marca en rojo.
  const hayVivo = rows.some(r => r.enVivo)
  // Ya se jugó algo en esta tabla: recién ahí tiene sentido marcar zonas y
  // opacar a quien todavía no ha jugado.
  const hayJuego = rows.some(r => r.pj > 0)
  const nZona = hayJuego && clasifican > 0 && clasifican < rows.length ? clasifican : 0
  // Los eliminados van siempre abajo, pero conservan su número de posición:
  // arriba los que siguen en el torneo (en su orden) y abajo los eliminados.
  // Los "mejores perdedores" todavía pueden seguir, así que quedan arriba.
  const esElim = row => !row.enVivo && !!eliminados && eliminados.has(row.equipo.id) && !(mejoresPerdedores && mejoresPerdedores[row.equipo.id]?.puesto)
  const conPos = rows.map((row, pos) => ({ row, pos }))
  const vivos = conPos.filter(x => !esElim(x.row))
  const fuera = conPos.filter(x => esElim(x.row))
  const filas = vivos.length > 0 && fuera.length > 0 ? [...vivos, ...fuera] : conPos
  const primerElim = vivos.length > 0 && fuera.length > 0 ? fuera[0].row.equipo.id : null
  // Podio del torneo (solo equipos que están en esta tabla), en orden 1°, 2°, 3°, 4°
  const enPodio = podio ? rows.filter(r => podio[r.equipo.id]).sort((a, b) => podio[a.equipo.id] - podio[b.equipo.id]) : []

  return (
    <div style={{ background: 'linear-gradient(170deg,#0e2258,#08122e)', border: '1px solid #1e3a7a', borderRadius: '14px', padding: '12px 10px 14px', boxShadow: '0 3px 14px rgba(0,0,0,.3)' }}>
      <style>{ESTILO_TABLA + (hayVivo ? ESTILO_VIVO : '') + (enPodio.length ? ESTILO_PODIO : '')}</style>
      {titulo && (
        <div style={{ textAlign: 'center', color: '#fff', fontWeight: 900, fontSize: '1rem', letterSpacing: '.12em', textTransform: 'uppercase', padding: '6px 0 12px' }}>
          {titulo}
        </div>
      )}
      {enPodio.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px 8px', margin: '0 2px 12px' }}>
          {enPodio.filter(r => podio[r.equipo.id] <= 3).map(r => {
            const m = PODIO[podio[r.equipo.id]]
            return (
              <span key={r.equipo.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: '100%', padding: '5px 11px 5px 5px', borderRadius: '999px', border: `1px solid ${m.borde}`, background: 'rgba(0,0,0,.25)' }}>
                <LogoCircular logo={r.equipo.logo_url} name={r.equipo.name} size={22}/>
                <span style={{ fontSize: '.66rem', lineHeight: 1.15, minWidth: 0 }}>
                  <b style={{ display: 'block', color: m.borde, fontWeight: 900, letterSpacing: '.08em', fontSize: '.56rem' }}>{m.icono} {m.etiqueta}</b>
                  <span style={{ display: 'block', color: '#fff', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '150px' }}>{r.equipo.name}</span>
                </span>
              </span>
            )
          })}
        </div>
      )}
      {hayVivo && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(255,90,82,.12)', border: '1px solid rgba(255,90,82,.45)', borderRadius: '9px', padding: '7px 10px', margin: '0 2px 10px' }}>
          <PuntoVivo size={8}/>
          <span style={{ color: '#fff', fontSize: '.68rem', lineHeight: 1.35 }}>
            <b style={{ color: ROJO, letterSpacing: '.06em' }}>EN VIVO</b> · Hay partido en juego: los equipos marcados en rojo ya suman el marcador de ahora. <b>Provisional</b> hasta que termine el partido.
          </span>
        </div>
      )}
      {mejoresPerdedores && rows.some(r => mejoresPerdedores[r.equipo.id]?.puesto && eliminados?.has(r.equipo.id)) && (
        <div style={{ background: 'rgba(245,166,35,.12)', border: '1px solid rgba(245,166,35,.45)', borderRadius: '9px', padding: '7px 10px', margin: '0 2px 10px', color: '#ffd78a', fontSize: '.66rem', lineHeight: 1.4 }}>
          <b>Mejores perdedores:</b> el que perdió con menos diferencia de gol. Si empatan, el que más goles hizo. Si siguen empatados, el que esté más arriba en la tabla general.
        </div>
      )}
      {/* Encabezados */}
      <div className="gm-tp-grid" style={{ padding: '0 4px 7px' }}>
        <div/><div className="gm-tp-eqh"/>
        {['PJ','PG','PE','PP','GF','GC','+/-'].map(h => (
          <div key={h} style={{ textAlign: 'center', color: '#7fb3ff', fontWeight: 800, fontSize: '.6rem', letterSpacing: '.05em' }}>{h}</div>
        ))}
        <div style={{ textAlign: 'center', color: '#fff', fontWeight: 900, fontSize: '.62rem', background: '#2e90fa', borderRadius: '5px', padding: '3px 0' }}>PTS</div>
      </div>
      {/* Filas */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {filas.map(({ row, pos: i }) => {
          const dif = (row.gf || 0) - (row.gc || 0)
          const esMio = miEquipoId && row.equipo.id === miEquipoId
          const enZona = nZona > 0 && i < nZona
          const sinJugar = hayJuego && row.pj === 0
          const elim = !row.enVivo && !!eliminados && eliminados.has(row.equipo.id)
          const mp = mejoresPerdedores ? mejoresPerdedores[row.equipo.id] : null
          // mejor: todavía en espera de saber si pasa como mejor perdedor (fila naranja)
          const mejor = elim && mp?.puesto ? mp : null
          // rescatado: ya pasó como mejor perdedor — la etiqueta se queda hasta el final
          const rescatado = !mejor && mp?.rescatado ? mp : null
          const rival = !elim && rivales ? rivales[row.equipo.id] : null
          const merito = podio && podio[row.equipo.id] ? PODIO[podio[row.equipo.id]] : null
          return (
            <Fragment key={row.equipo.id}>
            {row.equipo.id === primerElim && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '8px 2px 2px' }}>
                <span style={{ flex: 1, height: 1, background: 'rgba(255,90,82,.45)' }}/>
                <span style={{ color: '#ff9d9d', fontWeight: 900, fontSize: '.62rem', letterSpacing: '.1em' }}>ELIMINADOS</span>
                <span style={{ flex: 1, height: 1, background: 'rgba(255,90,82,.45)' }}/>
              </div>
            )}
            <div onClick={onClickEquipo ? () => onClickEquipo(row) : undefined}
              className="gm-tp-grid gm-tp-fila"
              style={{ padding: '7px 4px', borderRadius: '9px', cursor: onClickEquipo ? 'pointer' : 'default', opacity: sinJugar ? .6 : 1,
                ...(merito ? { boxShadow: merito.brillo } : {}),
                background: merito ? merito.fondo : row.enVivo ? 'rgba(255,90,82,.10)' : mejor ? 'rgba(245,166,35,.16)' : elim ? 'rgba(255,90,82,.16)' : esMio ? 'rgba(46,144,250,.22)' : 'rgba(255,255,255,.045)',
                border: merito ? `1px solid ${merito.borde}` : row.enVivo ? '1px solid rgba(255,90,82,.6)' : mejor ? '1px solid rgba(245,166,35,.75)' : elim ? '1px solid rgba(255,90,82,.7)' : esMio ? '1px solid #2e90fa' : '1px solid rgba(127,179,255,.16)' }}>
              {/* Posición */}
              <div className="gm-tp-pos" style={{ background: merito ? merito.chip : mejor ? '#d98a00' : elim ? '#c9362f' : enZona ? '#22b86a' : '#2e90fa', borderRadius: '6px', color: '#fff', fontWeight: 900, fontSize: '.78rem', textAlign: 'center', padding: '5px 0', ...(merito && podio[row.equipo.id] <= 3 ? { color: merito.texto } : {}) }}>{i + 1}</div>
              {/* Equipo */}
              <div className="gm-tp-eq" style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, paddingLeft: '2px' }}>
                {renderInicioEquipo && renderInicioEquipo(row)}
                <LogoCircular logo={row.equipo.logo_url} name={row.equipo.name}/>
                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                  <span className="gm-tp-name" title={row.equipo.name} style={{ color: merito ? merito.nombre : mejor ? '#ffd78a' : elim ? '#ffb4ae' : '#fff', fontWeight: esMio || merito ? 800 : 700, fontSize: '.78rem' }}>{row.equipo.name}</span>
                  {merito && (
                    <span className={podio[row.equipo.id] === 1 ? 'gm-tp-campeon' : undefined}
                      style={{ alignSelf: 'flex-start', marginTop: '3px', background: merito.chip, color: merito.texto, fontWeight: 900, fontSize: '.58rem', letterSpacing: '.09em', borderRadius: 4, padding: '2px 7px', boxShadow: podio[row.equipo.id] === 1 ? '0 1px 6px rgba(245,200,75,.45)' : 'none' }}>
                      {merito.icono} {merito.etiqueta}
                    </span>
                  )}
                  {row.enVivo && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '1px', color: ROJO, fontWeight: 800, fontSize: '.58rem', letterSpacing: '.05em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <PuntoVivo size={6}/> EN VIVO · {row.enVivo.gf}-{row.enVivo.gc}{row.enVivo.rival ? ` vs ${row.enVivo.rival}` : ''}
                    </span>
                  )}
                  {mejor && (
                    <>
                      <span style={{ alignSelf: 'flex-start', marginTop: '2px', background: '#d98a00', color: '#fff', fontWeight: 900, fontSize: '.58rem', letterSpacing: '.06em', borderRadius: 4, padding: '1px 6px' }}>MEJOR PERDEDOR {mejor.puesto}</span>
                      <span style={{ marginTop: '2px', color: '#ffd78a', fontWeight: 700, fontSize: '.6rem', lineHeight: 1.3 }}>
                        {mejor.dif === 0 ? 'Perdió sin diferencia (por penales)' : `Perdió por ${mejor.dif} gol${mejor.dif === 1 ? '' : 'es'}`} · hizo {mejor.gf} gol{mejor.gf === 1 ? '' : 'es'}
                      </span>
                    </>
                  )}
                  {rescatado && (
                    <span style={{ alignSelf: 'flex-start', marginTop: '2px', background: '#d98a00', color: '#fff', fontWeight: 900, fontSize: '.58rem', letterSpacing: '.06em', borderRadius: 4, padding: '1px 6px' }}>
                      MEJOR PERDEDOR{rescatado.faseRescate ? ` · ${NOMBRE_FASE_RESCATE[rescatado.faseRescate] || rescatado.faseRescate}` : ''}
                    </span>
                  )}
                  {elim && !mejor && (
                    <span style={{ alignSelf: 'flex-start', marginTop: '2px', background: '#c9362f', color: '#fff', fontWeight: 900, fontSize: '.58rem', letterSpacing: '.06em', borderRadius: 4, padding: '1px 6px' }}>ELIMINADO</span>
                  )}
                  {rival && (
                    <span style={{ marginTop: '2px', color: '#9cc8ff', fontWeight: 700, fontSize: '.6rem', lineHeight: 1.3 }}>⚔️ Le toca: {rival}</span>
                  )}
                  <FormaReciente forma={row.forma}/>
                  {row.descuento && row.descuento.items.map((d, k) => {
                    const n = Number(d.puntos) || 0
                    return (
                      <span key={d.id || k} style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '4px', marginTop: '3px', color: n < 0 ? '#ffb4ae' : '#7ee2a8', fontWeight: 700, fontSize: '.58rem', lineHeight: 1.3 }}>
                        <span style={{ background: n < 0 ? 'rgba(255,90,82,.22)' : 'rgba(34,184,106,.22)', borderRadius: 4, padding: '0 4px', flexShrink: 0 }}>{n > 0 ? '+' : ''}{n} pts</span>
                        <span style={{ wordBreak: 'break-word' }}>{d.motivo || 'Sanción del organizador'}</span>
                      </span>
                    )
                  })}
                </div>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                  {renderAccionesEquipo && renderAccionesEquipo(row)}
                  {onDescontar && (
                    <button onClick={e => { e.stopPropagation(); onDescontar(row) }} title="Descontar o corregir puntos" aria-label={'Descontar puntos a ' + row.equipo.name}
                      style={{ background: row.descuento ? 'rgba(255,90,82,.25)' : 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.25)', color: '#fff', borderRadius: 7, minWidth: 30, height: 28, fontWeight: 900, fontSize: '.78rem', cursor: 'pointer', padding: '0 6px' }}>±</button>
                  )}
                  <BotonEstrella activo={esFavorito(row.equipo.id)} onClick={() => alternar(row.equipo.id)} nombre={row.equipo.name} size={15} area={26} colorOff="#5f82c4"/>
                </span>
              </div>
              {/* Números */}
              {[row.pj, row.pg, row.pe, row.pp, row.gf, row.gc].map((v, j) => (
                <div key={j} className="gm-tp-n" style={{ textAlign: 'center', color: '#dbe6fa', fontWeight: 600, fontSize: '.75rem' }}>{v}</div>
              ))}
              <div className="gm-tp-n" style={{ textAlign: 'center', color: dif > 0 ? '#7ee2a8' : dif < 0 ? '#ff9d9d' : '#dbe6fa', fontWeight: 700, fontSize: '.72rem' }}>{dif > 0 ? `+${dif}` : dif}</div>
              {/* Puntos */}
              <div className="gm-tp-pts" style={{ background: row.enVivo ? ROJO : '#2e90fa', borderRadius: '6px', color: '#fff', fontWeight: 900, fontSize: '.85rem', textAlign: 'center', padding: '4px 0' }}>{row.pts}</div>
            </div>
            </Fragment>
          )
        })}
      </div>
      {(nZona > 0 || rows.some(r => r.forma && r.forma.length > 0)) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px', padding: '10px 6px 0', color: '#8fa5cf', fontSize: '.64rem', fontWeight: 700 }}>
          {nZona > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: '#22b86a', display: 'inline-block' }}/> Clasifican los {nZona} primeros
            </span>
          )}
          {rows.some(r => r.forma && r.forma.length > 0) && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ color: COLOR_FORMA.G }}>G</span>
              <span style={{ color: COLOR_FORMA.E }}>E</span>
              <span style={{ color: COLOR_FORMA.P }}>P</span> todos los partidos jugados
              {rows.some(r => (r.forma || []).some(f => f === 'W' || f === 'WP')) && <span style={{ marginLeft: '6px' }}>· W = partido por W</span>}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
