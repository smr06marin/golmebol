// Marcador en vivo que se muestra ENCIMA del video de transmisión de la
// portada (golmebol.com) — barra centrada en la parte superior, estilo
// transmisión profesional (tags angulados con el color de uniforme de cada
// equipo, escudo, marcador grande al centro y el reloj abajo en su propia
// píldora) — sin taparle nada del partido a quien esté viendo el video.
// Puede haber varias transmisiones a la vez (site_config.en_vivo_streams,
// por si hay varios partidos jugándose a la misma hora); cada una tiene su
// propio partido opcional, elegido por el admin desde /admin/config-sitio.
// Todo lo demás (goles, colores de uniforme, faltas, tarjetas) sale del
// mismo estado en vivo que ya sube la planilla del árbitro — ver
// src/lib/liveMatch.js.

import { useEffect, useRef, useState } from 'react'

const ROJO_VIVO = '#e5433d'

// ── Transición de GOL ────────────────────────────────────────────────────────
// El logo del torneo (izquierda) y el de Golmebol (derecha) viajan al centro y se juntan mientras el marcador
// se cierra como unas puertas; luego se separan y en medio queda "APP GOLMEBOL" con el nombre del torneo
// debajo; por último las puertas se abren, los logos vuelven a sus lados y sale el marcador ya actualizado.
const T_CIERRE_MS = 750   // logos se juntan y las puertas se cierran
const T_MARCA_MS  = 1600  // se ve "APP GOLMEBOL" + torneo
const T_ABRIR_MS  = 800   // las puertas se abren (el número nuevo hace "pop")
const EASE = 'cubic-bezier(.65,0,.35,1)'
const CSS_TRANSICION = `@keyframes gmMarcadorPop{0%{transform:scale(1)}30%{transform:scale(1.55);color:#f9c400}100%{transform:scale(1)}}`

const LADO = { display: 'flex', alignItems: 'center', gap: 'clamp(4px, 2.2vw, 12px)', minWidth: 0 }

// Cifras (marcador y cronómetro) en un trazo normal, sin negrilla, y de ancho
// fijo por dígito: en video comprimido (YouTube, celular) una cifra delgada y
// espaciada se lee mejor que una negrilla que se empasta.
const FUENTE = '"Segoe UI", Roboto, "Helvetica Neue", Arial, system-ui, sans-serif'
const NUMEROS = { fontFamily: FUENTE, fontWeight: 500, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }

// El color de uniforme lo elige el árbitro con un selector libre (planilla
// completa) o de una paleta fija (planilla rápida) — en cualquier caso puede
// tocar un color claro (amarillo, blanco) o uno oscuro, así que el texto de
// la etiqueta necesita calcularse para que siempre se lea bien, en vez de
// asumir un solo color de texto fijo.
function textoContraste(hex) {
  if (!hex || hex[0] !== '#' || hex.length !== 7) return '#fff'
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
  const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminancia > 0.6 ? '#0c1116' : '#fff'
}

// Escudo del equipo (las faltas y tarjetas van aparte, debajo del nombre — ver StatsEquipo)
function Escudo({ logo_url, name, size = 'clamp(25px, 7.2vw, 38px)' }) {
  const iniciales = (name || '?').split(/\s+/).map(w => w[0]).join('').substring(0, 2).toUpperCase()
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ width: size, height: size, borderRadius: '50%', background: '#fff', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid rgba(255,255,255,.9)' }}>
        {logo_url
          ? <img src={logo_url} alt={name || ''} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '2px' }}/>
          : <span style={{ fontSize: 'clamp(.65rem, 2.8vw, .9rem)', fontWeight: 800, color: '#1a3a8a' }}>{iniciales}</span>}
      </div>
    </div>
  )
}

const COLOR_TARJETA = { amarilla: '#f9c400', azul: '#2f7bff', roja: '#e5283b' }

// Lo que lleva cada equipo, debajo de su nombre: FALTAS del tiempo en juego
// (se reinician al empezar el 2.º tiempo) y las TARJETAS de todo el partido
// (amarilla, azul y roja, con ×cantidad) — estas no se borran hasta que el
// partido termina.
function StatsEquipo({ faltas, mostrarFaltas, amarillas, azules, rojas }) {
  const tarjetas = [['amarilla', amarillas], ['azul', azules], ['roja', rojas]].filter(([, n]) => (n || 0) > 0)
  if (!mostrarFaltas && tarjetas.length === 0) return <div/>
  return (
    <div style={{
      // si no caben en una línea (celular), las tarjetas bajan a una segunda línea en vez de salirse de la pantalla
      justifySelf: 'center', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: 'clamp(5px, 2vw, 9px)', rowGap: '1px',
      minWidth: 0, maxWidth: '100%', boxSizing: 'border-box',
      background: 'rgba(6,6,8,.94)', borderRadius: '0 0 10px 10px', padding: '3px 8px 4px', marginTop: '-1px',
      boxShadow: '0 3px 10px rgba(0,0,0,.45)',
    }}>
      {mostrarFaltas && (faltas || 0) < 5 && (
        <span title="Faltas acumuladas" style={{ display: 'flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
          <span style={{ fontFamily: FUENTE, fontWeight: 800, fontSize: 'clamp(.46rem, 2vw, .58rem)', lineHeight: 1, color: '#9aa0a6', border: '1px solid #5f6368', borderRadius: '3px', padding: '1px 3px' }}>F</span>
          <span style={{ ...NUMEROS, fontWeight: 700, fontSize: 'clamp(.78rem, 3.2vw, .98rem)', color: '#fff' }}>{faltas || 0}</span>
        </span>
      )}
      {/* Desde la 5ª falta del tiempo: letrero rojo de ACUMULADAS (la siguiente es tiro libre directo) */}
      {mostrarFaltas && (faltas || 0) >= 5 && (
        <span title="Faltas acumuladas: la siguiente es tiro libre directo" style={{ display: 'flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap', background: '#d93025', borderRadius: '5px', padding: '1px 6px', boxShadow: '0 0 12px rgba(217,48,37,.7)', animation: 'gmFaltasAcum 1.4s ease-in-out infinite' }}>
          <span style={{ fontFamily: FUENTE, fontWeight: 800, fontSize: 'clamp(.46rem, 2vw, .58rem)', lineHeight: 1, color: '#fff', border: '1px solid rgba(255,255,255,.75)', borderRadius: '3px', padding: '1px 3px' }}>F</span>
          <span style={{ ...NUMEROS, fontWeight: 800, fontSize: 'clamp(.78rem, 3.2vw, .98rem)', color: '#fff' }}>{faltas}</span>
          <style>{'@keyframes gmFaltasAcum { 0%,100% { box-shadow: 0 0 6px rgba(217,48,37,.5) } 50% { box-shadow: 0 0 16px rgba(217,48,37,.95) } }'}</style>
        </span>
      )}
      {tarjetas.map(([tipo, n]) => (
        <span key={tipo} style={{ display: 'flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
          <span style={{ width: 'clamp(7px, 2.2vw, 9px)', height: 'clamp(10px, 3.1vw, 13px)', borderRadius: '2px', background: COLOR_TARJETA[tipo], display: 'inline-block', boxShadow: '0 0 0 1px rgba(0,0,0,.4)' }}/>
          <span style={{ ...NUMEROS, fontWeight: 700, fontSize: 'clamp(.72rem, 3vw, .92rem)', color: '#fff' }}>×{n}</span>
        </span>
      ))}
    </div>
  )
}

// Etiqueta angulada con el nombre del equipo, rellena con su color de
// uniforme — el mismo lenguaje visual de "tag" que usan las transmisiones
// profesionales para identificar equipos/jugadores.
function EtiquetaEquipo({ nombre, color, lado }) {
  const bg = color || '#33383d'
  const derecha = lado === 'derecha'
  return (
    <div style={{
      background: bg, color: textoContraste(color), fontFamily: FUENTE, fontWeight: 700,
      fontSize: 'clamp(.58rem, 2.8vw, .95rem)', letterSpacing: '.01em',
      // el nombre va SIEMPRE en el centro de su placa (el padding de cada lado compensa el corte en diagonal)
      padding: derecha ? '5px 12px 5px 17px' : '5px 17px 5px 12px',
      // hasta 2 lineas: en celular un nombre largo baja de renglon en vez de cortarse
      lineHeight: 1.08, textAlign: 'center', justifyContent: 'center', overflow: 'hidden', wordBreak: 'break-word',
      display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2,
      maxWidth: 'clamp(84px, 32vw, 210px)', flex: '1 1 auto', minWidth: 0,
      clipPath: derecha ? 'polygon(12% 0, 100% 0, 100% 100%, 0 100%)' : 'polygon(0 0, 100% 0, 88% 100%, 0 100%)',
    }}>
      {nombre || '—'}
    </div>
  )
}

// `partido` viene con la misma forma que arma `partidosVivo` en LandingPage:
// { home, away: {name, logo_url}, vivo: {golesLocal, golesVis, reloj, descanso},
//   colores?: {colorLocal, colorVisitante}, detalle?: {faltasLocal, faltasVisitante, mostrarFaltas, amarillas*, azules*, rojas*}, global? }
// Si no hay partido en vivo que mostrar, no renderiza nada.
// entrada: el marcador "nace" desde el centro (los logos llegan juntos, las puertas se abren y cada logo se va a su lado);
// oculto: lo contrario — los logos se juntan, el marcador se cierra y se desvanece. Solo lo usa el overlay de OBS.
const T_ENTRADA_ABRIR_MS = 650
const BORDE_CAPSULA = '1px solid rgba(255,255,255,.16)'
// enVivoBajoLogo: (overlay de OBS) pone la palabra "EN VIVO" colgando debajo del logo de Golmebol, en la punta derecha de la barra.
export default function MarcadorEnVivoOverlay({ partido, entrada = false, oculto = false, enVivoBajoLogo = false }) {
  const golesL = partido?.vivo?.golesLocal ?? 0
  const golesV = partido?.vivo?.golesVis ?? 0
  const idPartido = partido?.id
  // fase: 0 normal · 1 los logos se juntan y se cierran las puertas · 2 se ve APP GOLMEBOL (el marcador ya cambió, tapado)
  const [fase, setFase] = useState(0)
  const [abierto, setAbierto] = useState(!entrada)  // false = logos juntos en el centro y puertas cerradas
  const [visible, setVisible] = useState(!entrada)  // false = marcador invisible
  const [congelado, setCongelado] = useState(null) // marcador anterior, mientras dura la transición
  const [pop, setPop] = useState({ lado: null, n: 0 })
  const previoRef = useRef(null)
  const idRef = useRef(idPartido)
  const animandoRef = useRef(false)
  const timersRef = useRef([])
  useEffect(() => () => { timersRef.current.forEach(clearTimeout) }, [])
  // Entrada / salida del marcador (solo overlay de OBS). Todo con temporizadores para que el navegador alcance a animar.
  useEffect(() => {
    if (!entrada) return
    const ts = []
    const t = (fn, ms) => ts.push(setTimeout(fn, ms))
    if (!oculto) { t(() => setVisible(true), 30); t(() => setAbierto(true), T_ENTRADA_ABRIR_MS) }
    else { t(() => setAbierto(false), 30); t(() => setVisible(false), T_ENTRADA_ABRIR_MS + 50) }
    return () => ts.forEach(clearTimeout)
  }, [entrada, oculto])
  useEffect(() => {
    if (idRef.current !== idPartido) { idRef.current = idPartido; previoRef.current = null }
    const ant = previoRef.current
    previoRef.current = { l: golesL, v: golesV }
    if (!ant || animandoRef.current) return // primera lectura (no es un gol nuevo) o ya hay una transición en curso
    const subeLocal = golesL > ant.l, subeVis = golesV > ant.v
    if (!subeLocal && !subeVis) return // gol anulado o corrección: el marcador se actualiza directo
    animandoRef.current = true
    setCongelado(ant)
    setFase(1)
    const t = (fn, ms) => { timersRef.current.push(setTimeout(fn, ms)) }
    t(() => { setCongelado(null); setFase(2) }, T_CIERRE_MS)
    t(() => { setFase(0); setPop(p => ({ lado: subeLocal ? 'l' : 'v', n: p.n + 1 })) }, T_CIERRE_MS + T_MARCA_MS)
    t(() => { animandoRef.current = false }, T_CIERRE_MS + T_MARCA_MS + T_ABRIR_MS)
  }, [golesL, golesV, idPartido])

  if (!partido?.vivo) return null
  const { home, away, vivo, global } = partido
  const faseVis = abierto ? fase : 1
  const marcaL = congelado ? congelado.l : vivo.golesLocal
  const marcaV = congelado ? congelado.v : vivo.golesVis
  const logoTorneo = partido.tournaments?.logo_url || null
  const nombreTorneo = partido.tournaments?.name || ''
  const trans = (props) => props.map(x => `${x} .6s ${EASE}`).join(', ')
  const logoBase = { position: 'absolute', top: '50%', width: 'var(--gm-lg)', height: 'var(--gm-lg)', marginTop: 'calc(var(--gm-lg) / -2)', zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', transition: trans(['left', 'right']) }
  const posIzq = faseVis === 0 ? '7px' : faseVis === 1 ? 'calc(50% - var(--gm-lg) * .7)' : 'calc(50% - var(--gm-bw) - var(--gm-lg))'
  const capsula = { position: 'absolute', top: 0, bottom: 0, width: 'calc(var(--gm-lg) + 14px)', background: 'rgba(255,255,255,.075)', zIndex: 1 }
  const puerta = { position: 'absolute', top: 0, bottom: 0, width: '50%', background: '#060608', zIndex: 3, transition: trans(['transform']) }
  const col = partido.colores || {}
  const det = partido.detalle || {}

  return (
    <div style={{
      position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)', zIndex: 2,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      width: 'max-content', maxWidth: '96%', pointerEvents: 'none',
      opacity: visible ? 1 : 0, transition: entrada ? 'opacity .35s ease' : undefined,
    }}>
      {/* ── Barra principal: equipo · escudo · marcador · escudo · equipo ── */}
      <style>{CSS_TRANSICION}</style>
      <div style={{ position: 'relative', width: '100%' }}>
      <div style={{
        position: 'relative', '--gm-lg': 'clamp(26px, 7.4vw, 36px)', '--gm-bw': 'clamp(72px, 24vw, 122px)',
        display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', columnGap: 'clamp(4px, 2.2vw, 12px)',
        background: 'rgba(6,6,8,.94)', borderRadius: '0 0 12px 12px', boxSizing: 'border-box', minWidth: 'min(94vw, 330px)',
        // a los lados van los logos (torneo · Golmebol): el marcador queda centrado
        padding: 'clamp(4px, 1.4vw, 7px) calc(var(--gm-lg) + 24px)', boxShadow: '0 3px 14px rgba(0,0,0,.5)', overflow: 'hidden',
      }}>
        {/* Cápsulas de los extremos: panel un poco más claro, pegado al borde y con una línea divisoria, para que logos y marcador
            se vean como una sola pieza. Los logos de abajo se posan encima (y viajan al centro en la entrada/salida y en los goles) */}
        {logoTorneo && <div aria-hidden="true" style={{ ...capsula, left: 0, borderRight: BORDE_CAPSULA }}/>}
        <div aria-hidden="true" style={{ ...capsula, right: 0, borderLeft: BORDE_CAPSULA }}/>
        {/* Logos de los extremos (viajan al centro cuando hay gol) */}
        {logoTorneo && (
          <div style={{ ...logoBase, left: posIzq }}>
            <img src={logoTorneo} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.6))' }}/>
          </div>
        )}
        <div style={{ ...logoBase, left: 'auto', right: posIzq }}>
          <img src="/marca/watermark-logo.png" alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }}/>
        </div>
        {/* Puertas: tapan el marcador durante la transición */}
        <div style={{ ...puerta, left: 0, transform: faseVis === 0 ? 'translateX(-101%)' : 'translateX(0)' }}/>
        <div style={{ ...puerta, right: 0, transform: faseVis === 0 ? 'translateX(101%)' : 'translateX(0)' }}/>
        <div style={{ position: 'absolute', inset: 0, zIndex: 4, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', pointerEvents: 'none', opacity: faseVis === 2 ? 1 : 0, transform: fase === 2 ? 'scale(1)' : 'scale(.85)', transition: 'opacity .35s, transform .35s' }}>
          <span style={{ fontFamily: FUENTE, fontWeight: 800, fontSize: 'clamp(.85rem, 4vw, 1.2rem)', letterSpacing: '.14em', color: '#fff', lineHeight: 1, whiteSpace: 'nowrap' }}>APP GOLMEBOL</span>
          {nombreTorneo && <span style={{ fontFamily: FUENTE, fontWeight: 700, fontSize: 'clamp(.5rem, 2.3vw, .66rem)', letterSpacing: '.08em', color: '#f5a623', marginTop: '4px', textTransform: 'uppercase', whiteSpace: 'nowrap', maxWidth: 'calc(var(--gm-bw) * 2)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nombreTorneo}</span>}
        </div>
        {/* Las dos mitades miden SIEMPRE lo mismo (la del nombre más largo), así el marcador
            queda exactamente en el centro, igual que el cronómetro de abajo */}
        <div style={LADO}>
          <EtiquetaEquipo nombre={home?.name} color={col.colorLocal} lado="izquierda"/>
          <Escudo logo_url={home?.logo_url} name={home?.name}/>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'clamp(4px, 2.1vw, 9px)', flexShrink: 0, padding: '0 2px' }}>
          <span key={pop.lado === 'l' ? `l${pop.n}` : 'l'} style={{ ...NUMEROS, fontSize: 'clamp(1.4rem, 7.2vw, 1.95rem)', color: '#fff', minWidth: '1ch', textAlign: 'center', display: 'inline-block', animation: pop.lado === 'l' ? 'gmMarcadorPop .7s ease-out' : undefined }}>{marcaL}</span>
          <span style={{ ...NUMEROS, fontSize: 'clamp(.9rem, 3.9vw, 1.2rem)', color: '#8b9097' }}>–</span>
          <span key={pop.lado === 'v' ? `v${pop.n}` : 'v'} style={{ ...NUMEROS, fontSize: 'clamp(1.4rem, 7.2vw, 1.95rem)', color: '#fff', minWidth: '1ch', textAlign: 'center', display: 'inline-block', animation: pop.lado === 'v' ? 'gmMarcadorPop .7s ease-out' : undefined }}>{marcaV}</span>
        </div>
        <div style={LADO}>
          <Escudo logo_url={away?.logo_url} name={away?.name}/>
          <EtiquetaEquipo nombre={away?.name} color={col.colorVisitante} lado="derecha"/>
        </div>
      </div>
      {/* EN VIVO: cuelga debajo del logo de Golmebol (punta derecha de la barra), así no tapa el logo del torneo de la izquierda */}
      {enVivoBajoLogo && (
        <div style={{
          position: 'absolute', top: '100%', right: 'clamp(3px, 1vw, 7px)', marginTop: '-1px', zIndex: 1,
          display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(6,6,8,.94)', borderRadius: '0 0 8px 8px',
          padding: '2px 7px 3px', boxShadow: '0 3px 10px rgba(0,0,0,.45)', pointerEvents: 'none',
        }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: ROJO_VIVO, flexShrink: 0, animation: 'gmMicPulso 1s ease-in-out infinite' }}/>
          <span style={{ fontFamily: FUENTE, fontWeight: 800, fontSize: 'clamp(.5rem, 2.2vw, .62rem)', letterSpacing: '.06em', color: '#fff', lineHeight: 1.2, whiteSpace: 'nowrap' }}>EN VIVO</span>
        </div>
      )}
      </div>

      {/* ── Fila de abajo: faltas/tarjetas del local · reloj · faltas/tarjetas del visitante ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'start', columnGap: 'clamp(4px, 2.2vw, 12px)', width: '100%', boxSizing: 'border-box' }}>
      <StatsEquipo faltas={det.faltasLocal} mostrarFaltas={det.mostrarFaltas} amarillas={det.amarillasLocal} azules={det.azulesLocal} rojas={det.rojasLocal}/>
      {/* ── Reloj del partido, en su propia píldora debajo, con acento rojo de "en vivo" ── */}
      <div style={{
        display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', columnGap: '8px', background: 'rgba(6,6,8,.94)',
        borderRadius: '0 0 12px 12px', padding: '4px 14px 6px', marginTop: '-1px',
        borderBottom: `3px solid ${ROJO_VIVO}`, boxShadow: '0 3px 10px rgba(0,0,0,.45)', maxWidth: '100%',
      }}>
        {/* tres columnas: el cronómetro (o DESCANSO) queda SIEMPRE en el centro, el punto rojo a su izquierda y faltas/global a su derecha */}
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', minWidth: 0 }}>
          {/* en qué tiempo va el partido: 1T / 2T (en el descanso no se muestra, ahí ya dice DESCANSO) */}
          {!vivo.descanso && !partido.manual && (
            <span style={{
              fontFamily: FUENTE, fontWeight: 800, fontSize: 'clamp(.58rem, 2.6vw, .74rem)', letterSpacing: '.06em', lineHeight: 1,
              color: '#fff', background: 'rgba(255,255,255,.16)', borderRadius: '4px', padding: '2px 5px', whiteSpace: 'nowrap',
            }}>{vivo.periodo === 2 ? '2T' : '1T'}</span>
          )}
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: ROJO_VIVO, flexShrink: 0 }}/>
        </span>
        <span style={vivo.descanso
          ? { fontFamily: FUENTE, fontSize: 'clamp(.78rem, 3.3vw, .98rem)', fontWeight: 600, color: '#fff', letterSpacing: '.06em', whiteSpace: 'nowrap' }
          : { ...NUMEROS, fontSize: 'clamp(.9rem, 3.8vw, 1.12rem)', color: '#fff', letterSpacing: '.03em', whiteSpace: 'nowrap' }}>
          {vivo.descanso ? 'DESCANSO' : vivo.extra
            ? <><span style={{ fontSize: '.78em', fontWeight: 700, color: '#f5a623', letterSpacing: '.08em', marginRight: '.4em' }}>EXTRA</span>{vivo.extra}</>
            : vivo.reloj}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {global && (
            <span style={{ ...NUMEROS, fontSize: 'clamp(.75rem, 3vw, .9rem)', color: '#f5a623', whiteSpace: 'nowrap' }}>
              Global {global.local}-{global.visitante}
            </span>
          )}
        </div>
      </div>
      <StatsEquipo faltas={det.faltasVisitante} mostrarFaltas={det.mostrarFaltas} amarillas={det.amarillasVisitante} azules={det.azulesVisitante} rojas={det.rojasVisitante}/>
      </div>
    </div>
  )
}
