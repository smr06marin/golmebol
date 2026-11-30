import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X, Play } from 'lucide-react'
import { J, FD, FT } from './juegoEstilo'
import { Panel, Escudo, Contador } from './juegoUI'
import { celebrar } from '../../lib/celebracion'
import FotoEncuadrada from '../FotoEncuadrada'
import { semanaAtras, nombreSemana, diaCorto, proximaPublicacion, cargarMejoresSemana, porQue } from '../../lib/mejoresSemana'

// ── LO MEJOR DE LA SEMANA en formato HISTORIAS (como las de Instagram / WhatsApp) ────────────────
// En el inicio solo se ve algo corto: el título, la semana, una fila de círculos (Tú, Equipo ideal, Jugadores,
// Arqueros, Equipos, Partidos) y un botón grande "Ver". El círculo tiene aro dorado si todavía no lo ha visto y gris
// si ya lo vio (se recuerda en este celular, por semana).
// Al tocar se abre a pantalla completa y va pasando solo, una cosa a la vez, como cuenta regresiva: del #5 al #1
// (el #1 sale con confeti). Tocar a la derecha = siguiente, a la izquierda = anterior, dejar el dedo = pausa,
// deslizar hacia abajo o el botón atrás del celular = cerrar.
// No se pierde nada: cada uno sale con su foto o escudo, sus números y la frase de POR QUÉ salió; cada categoría
// empieza con una portada que dice la semana exacta (lunes 12:00 a. m. a domingo 11:59 p. m.) y cómo se escogen.
// Todos los torneos juntos; se publica el lunes siguiente a la 1:00 p. m. (ver semanaAtras en lib/mejoresSemana.js).
// NO se muestran puntos.

const MAX_ATRAS = 8
const DURA = { portada: 5000, puesto: 9000, tu: 7000 }   // milisegundos que dura cada historia
const COLOR_PUESTO = [J.gold, '#d7dee2', '#e0a36b', '#8fa3ad', '#8fa3ad']
const CLAVE_VISTAS = 'gj-semana-vistas'
const corto = nombre => { const p = String(nombre || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : (p[0] || '') }
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
const fechaCorta = ms => { const [d, n, , m] = diaCorto(ms).split(' '); return `${d.slice(0, 3)} ${n} ${m}` }   // "lun 16 nov"

const EXPLICACION = {
  ideal:     'El equipo ideal junta al mejor arquero y a los 4 mejores jugadores de la semana.',
  jugadores: 'Se tienen en cuenta los goles, los partidos ganados, las veces que fue MVP y las tarjetas (las tarjetas restan). Cuentan todos sus partidos de la semana, en todos sus equipos y torneos.',
  arqueros:  'Se tienen en cuenta los arcos en cero, los pocos goles recibidos, los partidos ganados, si fue MVP y si hizo gol.',
  equipos:   'Se tienen en cuenta los partidos ganados y empatados y la diferencia de goles de la semana.',
  partidos:  'Se tienen en cuenta los goles, si fue parejo (se definió por un gol o empate), si era de eliminación y si hubo remontada. La remontada solo se sabe si el partido se planilló con el cronómetro.',
}

const CSS_HISTORIAS = `
@keyframes gsPop { 0% { opacity: 0; transform: scale(.6) } 70% { opacity: 1; transform: scale(1.06) } 100% { opacity: 1; transform: scale(1) } }
@keyframes gsSube { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
@keyframes gsNumero { from { opacity: 0; transform: translateX(40px) scale(.9) } to { opacity: .09; transform: none } }
@keyframes gsBarra { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes gsGira { to { transform: translate(-50%,-50%) rotate(360deg) } }
@keyframes gsAro { to { transform: rotate(360deg) } }
@keyframes gsLatido { 0%,100% { transform: scale(1) } 50% { transform: scale(1.04) } }
.gs-pop { animation: gsPop .55s cubic-bezier(.2,.8,.2,1) both }
.gs-sube { animation: gsSube .5s cubic-bezier(.2,.8,.2,1) both }
@media (prefers-reduced-motion: reduce) { .gs-pop, .gs-sube { animation: none } }
`

// ── Lo que ya vio (por semana, en este celular) ──
function leerVistas(semanaId) {
  try { const t = JSON.parse(window.localStorage.getItem(CLAVE_VISTAS) || '{}'); return Array.isArray(t[semanaId]) ? t[semanaId] : [] } catch { return [] }
}
function guardarVistas(semanaId, lista) {
  try {
    const t = JSON.parse(window.localStorage.getItem(CLAVE_VISTAS) || '{}')
    const nuevo = { [semanaId]: lista }
    Object.keys(t).sort().reverse().slice(0, MAX_ATRAS + 1).forEach(k => { if (k !== semanaId) nuevo[k] = t[k] })   // no guarda semanas viejas
    window.localStorage.setItem(CLAVE_VISTAS, JSON.stringify(nuevo))
  } catch { /* sin almacenamiento: no pasa nada */ }
}

// ── Piezas ──
// La foto del jugador SIEMPRE encuadrada en la cara: FotoEncuadrada busca dónde está la cara (detector en el celular,
// el mismo de las tarjetas) y la centra con buen tamaño, así no sale solo la frente o la pared de atrás.
// Mientras la calcula (o si no encuentra cara) se ve con el encuadre normal. Queda guardado en el celular.
function Foto({ url, nombre, size, anillo }) {
  const ini = String(nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()
  const borde = anillo ? { boxShadow: `0 0 0 3px ${anillo}, 0 0 22px ${anillo}88` } : null
  return url
    ? (
      <span style={{ width: size, height: size, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: '#222', display: 'block', position: 'relative', ...borde }}>
        <FotoEncuadrada url={url} ancho={size} alto={size} caraAlto={0.56} ojosY={0.44}/>
      </span>
    )
    : <span style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(160deg, #3d4f41, #1a221c)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: size * .34, color: J.text, ...borde }}>{ini}</span>
}

function EtiquetaYo({ texto, grande = false }) {
  return <span style={{ display: 'inline-block', fontSize: grande ? '.9rem' : '.7rem', fontWeight: 900, color: J.greenDk, background: J.green, borderRadius: 999, padding: grande ? '3px 12px' : '1px 8px', verticalAlign: 'middle' }}>{texto}</span>
}

// Número con su texto (los números suben contando)
function Dato({ valor, de, texto, color = J.text, retraso = 0 }) {
  return (
    <div className="gs-sube" style={{ flex: 1, minWidth: 0, textAlign: 'center', padding: '10px 2px 8px', borderRadius: 14, background: 'rgba(0,0,0,.35)', border: '1px solid rgba(255,255,255,.08)', animationDelay: `${retraso}s` }}>
      <div style={{ fontFamily: FD, fontSize: '2.5rem', lineHeight: .9, color }}>
        {typeof valor === 'number' ? <Contador valor={valor}/> : valor}{de != null && <span style={{ fontSize: '1.5rem', color: J.text2 }}>/{de}</span>}
      </div>
      <div style={{ fontSize: '.74rem', fontWeight: 800, color: J.text2, marginTop: 3, textTransform: 'uppercase', letterSpacing: '.04em' }}>{texto}</div>
    </div>
  )
}

// La frase de por qué salió
function Frase({ children, retraso = .45 }) {
  if (!children) return null
  return (
    <div className="gs-sube" style={{ position: 'relative', marginTop: 14, padding: '12px 14px', borderRadius: 16, background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.12)', fontSize: '1.06rem', fontWeight: 600, color: J.text, lineHeight: 1.45, animationDelay: `${retraso}s` }}>
      <span aria-hidden="true" style={{ marginRight: 6 }}>💬</span>{children}
    </div>
  )
}

function Cinta({ children, color = J.gold, oscuro = true }) {
  return (
    <span className="gs-pop" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '.82rem', fontWeight: 900, letterSpacing: '.08em', color: oscuro ? '#1a1200' : '#fff',
      background: `linear-gradient(180deg, ${color === J.gold ? J.goldLuz : color}, ${color})`, padding: '5px 14px', borderRadius: 999, boxShadow: `0 4px 18px -4px ${color}aa` }}>
      {children}
    </span>
  )
}

// Rayos girando detrás del #1
function Rayos({ color = J.gold, size = 320 }) {
  return (
    <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '50%', width: size, height: size, transform: 'translate(-50%,-50%)', borderRadius: '50%', pointerEvents: 'none',
      background: `repeating-conic-gradient(${color}33 0deg 8deg, transparent 8deg 22deg)`, WebkitMaskImage: 'radial-gradient(circle, #000 25%, transparent 70%)', maskImage: 'radial-gradient(circle, #000 25%, transparent 70%)',
      animation: 'gsGira 18s linear infinite' }}/>
  )
}

// ── Cancha del equipo ideal: el mejor arquero y los 4 mejores jugadores ──
const POSICIONES = [{ x: 50, y: 17 }, { x: 22, y: 40 }, { x: 78, y: 40 }, { x: 50, y: 61 }]   // jugadores 1..4
const pararToque = { onPointerDown: e => e.stopPropagation(), onClick: e => e.stopPropagation() }   // un toque que empieza aquí no pasa de historia

function FichaCancha({ j, x, y, rank, dato, elegido, soyYo, onElegir }) {
  const c = rank === 0 ? J.gold : '#ffffff'
  return (
    <button type="button" {...pararToque} onClick={e => { e.stopPropagation(); onElegir() }} aria-label={`${j.nombre}. Ver por qué está en el equipo ideal`} className="gj-boton"
      style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, transform: 'translate(-50%, -50%)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: FT, width: 86 }}>
      <span className="gs-pop" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, animationDelay: `${.1 + rank * .08}s` }}>
      <span style={{ position: 'relative', transform: elegido ? 'scale(1.12)' : 'none', transition: 'transform .2s' }}>
        <Foto url={j.foto} nombre={j.nombre} size={rank === 0 ? 52 : 46} anillo={soyYo ? J.green : elegido ? J.goldLuz : c}/>
        {rank === 0 && <span aria-hidden="true" style={{ position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)', fontSize: '1.1rem' }}>👑</span>}
        <span style={{ position: 'absolute', right: -8, bottom: -4, fontFamily: FD, fontSize: '.95rem', lineHeight: 1, color: '#1a1200', background: `linear-gradient(180deg, ${J.goldLuz}, ${J.gold})`, borderRadius: 999, padding: '3px 6px 1px' }}>{dato}</span>
      </span>
      <span style={{ maxWidth: 86, fontSize: '.74rem', fontWeight: 900, color: '#fff', background: soyYo ? J.greenDk : elegido ? 'rgba(0,0,0,.85)' : 'rgba(0,0,0,.62)', border: soyYo ? `1px solid ${J.green}` : elegido ? `1px solid ${J.goldLuz}` : 'none', borderRadius: 6, padding: '2px 6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {soyYo ? 'TÚ' : corto(j.nombre)}
      </span>
      </span>
    </button>
  )
}

function HistoriaIdeal({ datos, yo, onTocarFicha }) {
  const jug = datos.jugadores.slice(0, 4), arq = datos.arqueros[0]
  const [elegido, setElegido] = useState({ tipo: jug.length ? 'jugadores' : 'arqueros', i: 0 })
  const lista = datos[elegido.tipo] || []
  const sel = lista[elegido.i]
  const elegir = (tipo, i) => { setElegido({ tipo, i }); onTocarFicha?.() }
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Cinta>⭐ EQUIPO IDEAL DE LA SEMANA</Cinta>
      <div className="gs-sube" style={{ fontSize: '.88rem', color: J.text2, marginTop: 8, textAlign: 'center', lineHeight: 1.35, animationDelay: '.1s' }}>
        {EXPLICACION.ideal} <b style={{ color: J.text }}>Toca a uno para ver por qué.</b>
      </div>
      <div style={{ position: 'relative', width: 'min(100%, 42vh)', aspectRatio: '1 / 1', marginTop: 10, borderRadius: 16, overflow: 'hidden', flexShrink: 0,
        background: 'repeating-linear-gradient(180deg, #1f7a3a 0 10%, #1b6d34 10% 20%)', border: '2px solid rgba(255,255,255,.25)', boxShadow: 'inset 0 0 60px rgba(0,0,0,.45), 0 10px 40px -10px #000' }}>
        <span aria-hidden="true" style={{ position: 'absolute', inset: '4%', border: '2px solid rgba(255,255,255,.4)', borderRadius: 4 }}/>
        <span aria-hidden="true" style={{ position: 'absolute', left: '4%', right: '4%', top: '50%', borderTop: '2px solid rgba(255,255,255,.4)' }}/>
        <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '50%', width: '28%', aspectRatio: '1', transform: 'translate(-50%,-50%)', border: '2px solid rgba(255,255,255,.4)', borderRadius: '50%' }}/>
        <span aria-hidden="true" style={{ position: 'absolute', left: '27%', right: '27%', top: '4%', height: '13%', border: '2px solid rgba(255,255,255,.4)', borderTop: 'none' }}/>
        <span aria-hidden="true" style={{ position: 'absolute', left: '27%', right: '27%', bottom: '4%', height: '13%', border: '2px solid rgba(255,255,255,.4)', borderBottom: 'none' }}/>
        <span aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'radial-gradient(70% 45% at 50% 0%, rgba(255,255,255,.12), transparent 70%)' }}/>
        {jug.map((j, i) => (
          <FichaCancha key={j.id} j={j} rank={i} x={POSICIONES[i].x} y={POSICIONES[i].y} dato={j.goles > 0 ? `⚽${j.goles}` : `#${i + 1}`}
            elegido={elegido.tipo === 'jugadores' && elegido.i === i} soyYo={String(j.id) === yo} onElegir={() => elegir('jugadores', i)}/>
        ))}
        {arq && (
          <FichaCancha j={arq} rank={4} x={50} y={83} dato={`🧤${arq.ceros}`}
            elegido={elegido.tipo === 'arqueros'} soyYo={String(arq.id) === yo} onElegir={() => elegir('arqueros', 0)}/>
        )}
      </div>
      {sel && (
        <div key={`${elegido.tipo}-${elegido.i}`} className="gs-sube" style={{ width: '100%', marginTop: 10, padding: '10px 12px', borderRadius: 16, background: 'rgba(255,255,255,.07)', border: `1px solid ${J.gold}55` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Foto url={sel.foto} nombre={sel.nombre} size={42} anillo={J.gold}/>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '1rem', fontWeight: 900, lineHeight: 1.2 }}>{sel.nombre} {String(sel.id) === yo && <EtiquetaYo texto="TÚ"/>}</div>
              <div style={{ fontSize: '.82rem', color: J.text2 }}>{elegido.tipo === 'arqueros' ? '🧤 Mejor arquero' : `⚽ #${elegido.i + 1} de los jugadores`}{sel.equipo?.name ? ` · ${sel.equipo.name}` : ''}</div>
            </div>
          </div>
          <div style={{ fontSize: '.95rem', color: J.text, lineHeight: 1.45, marginTop: 8 }}>💬 {porQue(elegido.tipo, sel, datos[elegido.tipo], elegido.i)}</div>
        </div>
      )}
    </div>
  )
}

// ── Portada de cada categoría: la semana exacta y cómo se escogen ──
function HistoriaPortada({ cat, semana, total }) {
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <div className="gs-pop" style={{ fontSize: '5.2rem', lineHeight: 1, filter: `drop-shadow(0 8px 26px ${cat.color}aa)`, animation: 'gsPop .55s cubic-bezier(.2,.8,.2,1) both, gsLatido 2.2s ease-in-out .6s infinite' }}>{cat.icono}</div>
      <div className="gs-sube" style={{ fontSize: '.9rem', fontWeight: 900, letterSpacing: '.14em', color: cat.color, marginTop: 14, animationDelay: '.1s' }}>LOS {total} MEJORES</div>
      <div className="gs-sube" style={{ fontFamily: FD, fontSize: '3.4rem', lineHeight: .95, letterSpacing: '.02em', marginTop: 2, animationDelay: '.15s' }}>{cat.titulo}</div>
      <div className="gs-sube" style={{ fontFamily: FD, fontSize: '1.6rem', letterSpacing: '.04em', color: J.text2, animationDelay: '.2s' }}>de la semana</div>
      <div className="gs-sube" style={{ marginTop: 18, padding: '10px 16px', borderRadius: 14, background: 'rgba(255,255,255,.07)', fontSize: '.98rem', lineHeight: 1.5, animationDelay: '.3s' }}>
        <div>Del <b>{diaCorto(semana.inicio)}</b> <span style={{ color: J.text2 }}>12:00 a.m.</span></div>
        <div>al <b>{diaCorto(semana.fin - 1)}</b> <span style={{ color: J.text2 }}>11:59 p.m.</span></div>
      </div>
      <div className="gs-sube" style={{ marginTop: 14, fontSize: '.9rem', color: J.text2, lineHeight: 1.5, maxWidth: 420, animationDelay: '.45s' }}>
        <b style={{ color: J.text }}>¿Cómo se escogen?</b> {EXPLICACION[cat.id]}
      </div>
      <div className="gs-sube" style={{ marginTop: 22, fontSize: '1rem', fontWeight: 900, color: cat.color, animationDelay: '.7s' }}>Empieza la cuenta regresiva: del 5 al 1 ›</div>
    </div>
  )
}

// ── Un puesto: jugador, arquero o equipo ──
function HistoriaPuesto({ cat, item, i, total, lista, yo, misEq }) {
  const primero = i === 0
  const c = COLOR_PUESTO[i]
  const esEquipo = cat.id === 'equipos', arquero = cat.id === 'arqueros'
  const soyYo = esEquipo ? misEq.has(String(item.id)) : String(item.id) === yo
  const nombre = esEquipo ? (item.equipo?.name || 'Equipo') : item.nombre
  const sub = esEquipo ? item.torneo : (item.equipos?.length > 1 ? `Juega en ${item.equipos.slice(0, -1).join(', ')} y ${item.equipos[item.equipos.length - 1]}` : (item.equipo?.name || item.torneo))
  const titulo = primero ? `👑 ${cat.uno.toUpperCase()} DE LA SEMANA` : `PUESTO ${i + 1} DE ${total}`
  const tam = primero ? 168 : 138
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      {/* El número gigante de fondo */}
      <span aria-hidden="true" style={{ position: 'absolute', right: -6, top: '6%', fontFamily: FD, fontSize: '15rem', lineHeight: 1, color: c, opacity: .09, pointerEvents: 'none', animation: 'gsNumero .6s cubic-bezier(.2,.8,.2,1) both' }}>#{i + 1}</span>
      <Cinta color={primero ? J.gold : c}>{titulo}</Cinta>
      <div style={{ position: 'relative', marginTop: primero ? 34 : 22, marginBottom: 6 }}>
        {primero && <Rayos/>}
        <div className="gs-pop" style={{ position: 'relative', animationDelay: '.08s' }}>
          {esEquipo
            ? <Escudo url={item.equipo?.logo_url} nombre={nombre} size={tam}/>
            : <Foto url={item.foto} nombre={nombre} size={tam} anillo={soyYo ? J.green : c}/>}
          {primero && <span aria-hidden="true" style={{ position: 'absolute', top: -30, left: '50%', transform: 'translateX(-50%) rotate(-8deg)', fontSize: '2.4rem', filter: 'drop-shadow(0 4px 10px #000a)' }}>👑</span>}
          <span style={{ position: 'absolute', right: -6, bottom: -2, minWidth: 46, height: 46, borderRadius: '50%', fontFamily: FD, fontSize: '1.7rem', lineHeight: 1, paddingTop: 4,
            display: 'flex', alignItems: 'center', justifyContent: 'center', color: i < 3 ? '#1a1200' : J.text, background: i < 3 ? `linear-gradient(160deg, #fff9, ${c})` : '#2b3330', border: '3px solid #0b0d0c' }}>{i + 1}</span>
        </div>
      </div>
      {soyYo && <div className="gs-pop" style={{ marginTop: 10, animationDelay: '.25s' }}><EtiquetaYo grande texto={esEquipo ? '¡ES TU EQUIPO!' : '¡ERES TÚ!'}/></div>}
      <div className="gs-sube" style={{ fontSize: primero ? '1.85rem' : '1.6rem', fontWeight: 900, lineHeight: 1.12, marginTop: 12, wordBreak: 'break-word', animationDelay: '.15s' }}>{nombre}</div>
      {sub && (
        <div className="gs-sube" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 6, fontSize: '.98rem', color: J.text2, lineHeight: 1.3, animationDelay: '.2s' }}>
          {!esEquipo && item.equipos?.length <= 1 && item.equipo && <Escudo url={item.equipo.logo_url} nombre={item.equipo.name} size={26}/>}
          <span style={{ minWidth: 0 }}>{sub}</span>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 16 }}>
        {esEquipo ? <>
          <Dato valor={item.pg} texto={item.pg === 1 ? 'Ganado' : 'Ganados'} color={J.green} retraso={.25}/>
          <Dato valor={item.gf} texto="Goles" color={J.gold} retraso={.32}/>
          <Dato valor={`${item.gf - item.gc >= 0 ? '+' : ''}${item.gf - item.gc}`} texto="Diferencia" retraso={.39}/>
        </> : arquero ? <>
          <Dato valor={item.ceros} texto={item.ceros === 1 ? 'Arco en cero' : 'Arcos en cero'} color={J.green} retraso={.25}/>
          <Dato valor={item.recibidos} texto="Recibidos" retraso={.32}/>
          <Dato valor={item.pg} de={item.pj} texto="Ganados" color={J.gold} retraso={.39}/>
        </> : <>
          <Dato valor={item.goles} texto={item.goles === 1 ? 'Gol' : 'Goles'} color={J.green} retraso={.25}/>
          <Dato valor={item.pg} de={item.pj} texto="Ganados" color={J.gold} retraso={.32}/>
          <Dato valor={item.mvp} texto="MVP" retraso={.39}/>
        </>}
      </div>
      <Frase>{porQue(cat.id, item, lista, i)}</Frase>
    </div>
  )
}

// ── Un partido ──
function HistoriaPartido({ m, i, total, lista, misEq }) {
  const primero = i === 0
  const c = COLOR_PUESTO[i]
  const esMio = misEq.has(String(m.home_team_id)) || misEq.has(String(m.away_team_id))
  const ganaL = m.home_score > m.away_score, ganaV = m.away_score > m.home_score
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <span aria-hidden="true" style={{ position: 'absolute', right: -6, top: '6%', fontFamily: FD, fontSize: '15rem', lineHeight: 1, color: c, opacity: .09, pointerEvents: 'none', animation: 'gsNumero .6s cubic-bezier(.2,.8,.2,1) both' }}>#{i + 1}</span>
      <Cinta color={primero ? J.gold : c}>{primero ? '🔥 PARTIDO DE LA SEMANA' : `PUESTO ${i + 1} DE ${total}`}</Cinta>
      {esMio && <div className="gs-pop" style={{ marginTop: 10, animationDelay: '.2s' }}><EtiquetaYo grande texto="¡TU PARTIDO!"/></div>}
      <div className="gs-sube" style={{ fontSize: '.95rem', fontWeight: 700, color: J.text2, marginTop: 12, animationDelay: '.05s' }}>{m.tournaments?.name}</div>
      <div style={{ position: 'relative', width: '100%', display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 6, marginTop: 18 }}>
        {primero && <Rayos size={300}/>}
        {[[m.home, ganaL, 0], null, [m.away, ganaV, 1]].map((x, k) => k === 1 ? (
          <span key="m" className="gs-pop" style={{ position: 'relative', fontFamily: FD, fontSize: primero ? '4.6rem' : '3.8rem', lineHeight: 1, letterSpacing: '.02em', color: primero ? J.gold : c, padding: '0 4px', textShadow: `0 0 26px ${c}88`, animationDelay: '.3s' }}>{m.home_score}-{m.away_score}</span>
        ) : (
          <div key={k} className="gs-pop" style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 0, animationDelay: `${.1 + x[2] * .1}s` }}>
            <Escudo url={x[0]?.logo_url} nombre={x[0]?.name} size={primero ? 92 : 80}/>
            <span style={{ fontSize: '1rem', fontWeight: x[1] ? 900 : 600, color: x[1] ? J.text : J.text2, lineHeight: 1.2, wordBreak: 'break-word' }}>{x[0]?.name}{x[1] && ' 🏆'}</span>
          </div>
        ))}
      </div>
      <Frase retraso={.5}>{porQue('partidos', m, lista, i)}</Frase>
    </div>
  )
}

// ── "Tú": cuando el jugador salió en el top ──
function HistoriaTu({ tu }) {
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      <Cinta color={J.green}>🎉 ¡SALISTE EN EL TOP!</Cinta>
      <div style={{ position: 'relative', marginTop: 26 }}>
        <Rayos color={J.green}/>
        <div className="gs-pop" style={{ position: 'relative', animationDelay: '.1s' }}>
          {tu.foto !== undefined
            ? <Foto url={tu.foto} nombre={tu.nombre} size={160} anillo={J.green}/>
            : <Escudo url={tu.escudo?.logo_url} nombre={tu.escudo?.name} size={150}/>}
        </div>
      </div>
      <div className="gs-sube" style={{ fontFamily: FD, fontSize: '2.6rem', lineHeight: 1, letterSpacing: '.02em', marginTop: 18, animationDelay: '.2s' }}>¡Felicitaciones{tu.nombre ? `, ${String(tu.nombre).split(' ')[0]}` : ''}!</div>
      <div className="gs-sube" style={{ fontSize: '1rem', color: J.text2, marginTop: 4, animationDelay: '.25s' }}>Esta semana saliste en lo mejor de Golmebol</div>
      <div style={{ display: 'grid', gap: 8, width: '100%', marginTop: 16 }}>
        {tu.logros.map((l, k) => (
          <div key={l.texto} className="gs-sube" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14, background: `linear-gradient(90deg, ${J.green}2a, rgba(255,255,255,.04))`, border: `1px solid ${J.green}66`, textAlign: 'left', animationDelay: `${.35 + k * .12}s` }}>
            <span style={{ fontSize: '1.7rem', lineHeight: 1 }}>{l.icono}</span>
            <span style={{ flex: 1, fontSize: '1.08rem', fontWeight: 900, lineHeight: 1.3 }}>{l.texto}</span>
          </div>
        ))}
      </div>
      <Frase retraso={.7}>{tu.frase}</Frase>
    </div>
  )
}

// ── Arma las historias de la semana ──
function armarHistorias(datos, yo, misEq) {
  if (!datos || !datos.partidosJugados) return []
  const cats = []
  const pJug = datos.puestoJugador?.get(yo), pArq = datos.puestoArquero?.get(yo)
  const equiposTop = datos.equipos.map((e, i) => ({ e, i })).filter(x => misEq.has(String(x.e.id)))
  const logros = []
  const enIdeal = (pJug && pJug <= 4) || pArq === 1
  if (enIdeal) logros.push({ icono: '⭐', texto: 'Estás en el equipo ideal' })
  if (pJug && pJug <= 5) logros.push({ icono: '⚽', texto: `#${pJug} de los jugadores` })
  if (pArq && pArq <= 5) logros.push({ icono: '🧤', texto: `#${pArq} de los arqueros` })
  equiposTop.forEach(({ e, i }) => logros.push({ icono: '🛡️', texto: `${e.equipo?.name || 'Tu equipo'}: #${i + 1} de los equipos` }))
  if (logros.length) {
    const comoJug = pJug && pJug <= 5 ? datos.jugadores[pJug - 1] : null
    const comoArq = pArq && pArq <= 5 ? datos.arqueros[pArq - 1] : null
    const yoItem = comoJug || comoArq
    const frase = comoJug ? porQue('jugadores', comoJug, datos.jugadores, pJug - 1)
      : comoArq ? porQue('arqueros', comoArq, datos.arqueros, pArq - 1)
      : equiposTop[0] ? porQue('equipos', equiposTop[0].e, datos.equipos, equiposTop[0].i) : null
    cats.push({ id: 'tu', icono: '🎉', titulo: 'Tú', color: J.green, logros,
      slides: [{ tipo: 'tu', dura: DURA.tu, tu: { logros, frase, foto: yoItem ? (yoItem.foto || null) : undefined, nombre: yoItem?.nombre, escudo: equiposTop[0]?.e.equipo } }] })
  }
  if (datos.jugadores.length || datos.arqueros.length) cats.push({ id: 'ideal', icono: '⭐', titulo: 'Equipo ideal', color: J.gold, slides: [{ tipo: 'ideal', dura: null }] })
  const conPuestos = (id, icono, titulo, uno, color, lista, tipo) => {
    if (!lista.length) return
    const top = lista.slice(0, 5)
    cats.push({ id, icono, titulo, uno, color, lista: top,
      slides: [{ tipo: 'portada', dura: DURA.portada }, ...top.map((_, k) => ({ tipo, i: top.length - 1 - k, dura: DURA.puesto }))] })   // cuenta regresiva: del último al #1
  }
  conPuestos('jugadores', '⚽', 'Jugadores', 'Jugador', J.green, datos.jugadores, 'puesto')
  conPuestos('arqueros', '🧤', 'Arqueros', 'Arquero', '#4fc3f7', datos.arqueros, 'puesto')
  conPuestos('equipos', '🛡️', 'Equipos', 'Equipo', '#b388ff', datos.equipos, 'puesto')
  conPuestos('partidos', '🔥', 'Partidos', 'Partido', '#ff7a45', datos.partidos, 'partido')
  return cats
}

// ── El visor a pantalla completa ──
function VisorHistorias({ cats, inicio, datos, semana, yo, misEq, onVista, onCerrar }) {
  const [pos, setPos] = useState({ c: inicio, s: 0 })
  const [pausa, setPausa] = useState(false)       // dedo puesto o app en segundo plano
  const [quieto, setQuieto] = useState(false)     // tocó una ficha de la cancha: se queda ahí
  const toque = useRef(null)
  const cerrarRef = useRef(onCerrar)
  useEffect(() => { cerrarRef.current = onCerrar })

  const cat = cats[pos.c]
  const slide = cat?.slides[pos.s]

  // Pantalla completa, sin scroll de fondo y con el botón "atrás" del celular cerrando
  useEffect(() => {
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    try { window.history.pushState({ ...(window.history.state || {}), gjHoja: true }, '') } catch { /* sin historial */ }
    const alVolver = () => cerrarRef.current?.()
    const alOcultar = () => setPausa(document.hidden)
    window.addEventListener('popstate', alVolver)
    document.addEventListener('visibilitychange', alOcultar)
    return () => { window.removeEventListener('popstate', alVolver); document.removeEventListener('visibilitychange', alOcultar); document.body.style.overflow = antes }
  }, [])
  const cerrar = useCallback(() => { if (window.history.state?.gjHoja) window.history.back(); else cerrarRef.current?.() }, [])

  // La posición también en una ref: así "siguiente" sabe dónde está sin depender del render
  const posRef = useRef(pos)
  const ir = useCallback(p => { posRef.current = p; setQuieto(false); setPos(p) }, [])
  const siguiente = useCallback(() => {
    const p = posRef.current
    if (p.s < cats[p.c].slides.length - 1) ir({ c: p.c, s: p.s + 1 })
    else if (p.c < cats.length - 1) ir({ c: p.c + 1, s: 0 })
    else cerrar()
  }, [cats, cerrar, ir])
  const anterior = useCallback(() => {
    const p = posRef.current
    if (p.s > 0) ir({ c: p.c, s: p.s - 1 })
    else if (p.c > 0) ir({ c: p.c - 1, s: 0 })
  }, [ir])
  const saltarCategoria = useCallback(d => {
    const c = posRef.current.c + d
    if (c < 0) ir({ c: 0, s: 0 })
    else if (c >= cats.length) cerrar()
    else ir({ c, s: 0 })
  }, [cats, cerrar, ir])

  // Marca la categoría como vista
  useEffect(() => { if (cat) onVista(cat.id) }, [cat, onVista])

  // Confeti para el #1 y para "Tú"
  useEffect(() => {
    if (!slide) return undefined
    const t = setTimeout(() => {
      if (slide.tipo === 'tu') celebrar('ambos', { duracion: 3800 })
      else if ((slide.tipo === 'puesto' || slide.tipo === 'partido') && slide.i === 0) celebrar('confeti', { duracion: 3800 })
    }, 350)
    return () => clearTimeout(t)
  }, [slide])

  // Teclado (computador)
  useEffect(() => {
    const k = e => { if (e.key === 'ArrowRight') siguiente(); else if (e.key === 'ArrowLeft') anterior(); else if (e.key === 'Escape') cerrar() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [siguiente, anterior, cerrar])

  if (!cat || !slide) return null
  const corriendo = slide.dura && !pausa && !quieto

  // Toques: corto = avanzar/retroceder; largo = pausa; deslizar = cambiar de categoría o cerrar
  const alBajar = e => { toque.current = { x: e.clientX, y: e.clientY, t: Date.now() }; setPausa(true) }
  const alSoltar = e => {
    setPausa(false)
    const t = toque.current; toque.current = null
    if (!t) return
    const dx = e.clientX - t.x, dy = e.clientY - t.y
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) { cerrar(); return }
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { saltarCategoria(dx < 0 ? 1 : -1); return }
    if (Date.now() - t.t > 350) return   // fue para pausar
    const ancho = e.currentTarget.getBoundingClientRect().width
    if (e.clientX < ancho * .3) anterior(); else siguiente()
  }
  const ultimo = pos.s === cat.slides.length - 1
  const siguienteCat = cats[pos.c + 1]

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Lo mejor de la semana: ${cat.titulo}`}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, fontFamily: FT, color: J.text, background: '#050607', display: 'flex', justifyContent: 'center', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}>
      <style>{CSS_HISTORIAS}</style>
      <div key={cat.id} onPointerDown={alBajar} onPointerUp={alSoltar} onPointerCancel={() => { toque.current = null; setPausa(false) }}
        style={{ position: 'relative', width: '100%', maxWidth: 520, height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column',
          background: `radial-gradient(120% 55% at 50% 0%, ${cat.color}3a, transparent 70%), radial-gradient(90% 40% at 50% 100%, ${cat.color}22, transparent 70%), repeating-linear-gradient(135deg, rgba(255,255,255,.022) 0 2px, transparent 2px 16px), #0b0d0c` }}>
        {/* Barras de avance */}
        <div style={{ display: 'flex', gap: 4, padding: 'calc(10px + env(safe-area-inset-top)) 12px 0' }}>
          {cat.slides.map((sl, k) => (
            <span key={k} style={{ flex: 1, height: 4, borderRadius: 4, background: 'rgba(255,255,255,.22)', overflow: 'hidden' }}>
              {k < pos.s && <span style={{ display: 'block', height: '100%', background: '#fff' }}/>}
              {k === pos.s && (sl.dura
                ? <span key={`${pos.c}-${pos.s}`} onAnimationEnd={siguiente}
                    style={{ display: 'block', height: '100%', background: '#fff', transformOrigin: 'left', animation: `gsBarra ${sl.dura}ms linear forwards`, animationPlayState: corriendo ? 'running' : 'paused' }}/>
                : <span style={{ display: 'block', height: '100%', width: '50%', background: 'rgba(255,255,255,.75)' }}/>)}
            </span>
          ))}
        </div>
        {/* Encabezado */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px 0' }}>
          <span style={{ width: 38, height: 38, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', background: `${cat.color}33`, border: `2px solid ${cat.color}` }}>{cat.icono}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '1rem', fontWeight: 900, lineHeight: 1.2 }}>{cat.titulo}</div>
            <div style={{ fontSize: '.8rem', color: J.text2 }}>Lo mejor de la semana · {nombreSemana(semana)}</div>
          </div>
          {(pausa || quieto) && slide.dura && <span style={{ fontSize: '.75rem', fontWeight: 800, color: J.text2, background: 'rgba(255,255,255,.1)', borderRadius: 999, padding: '3px 9px' }}>⏸ Pausa</span>}
          <button type="button" {...pararToque} onClick={e => { e.stopPropagation(); cerrar() }} aria-label="Cerrar" className="gj-boton"
            style={{ width: 44, height: 44, flexShrink: 0, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <X size={24} color={J.text}/>
          </button>
        </div>
        {/* La historia */}
        <div key={`${pos.c}-${pos.s}`} style={{ position: 'relative', flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '14px 18px' }}>
          {slide.tipo === 'portada' && <HistoriaPortada cat={cat} semana={semana} total={cat.lista.length}/>}
          {slide.tipo === 'ideal' && <HistoriaIdeal datos={datos} yo={yo} onTocarFicha={() => setQuieto(true)}/>}
          {slide.tipo === 'tu' && <HistoriaTu tu={slide.tu}/>}
          {slide.tipo === 'puesto' && <HistoriaPuesto cat={cat} item={cat.lista[slide.i]} i={slide.i} total={cat.lista.length} lista={cat.lista} yo={yo} misEq={misEq}/>}
          {slide.tipo === 'partido' && <HistoriaPartido m={cat.lista[slide.i]} i={slide.i} total={cat.lista.length} lista={cat.lista} misEq={misEq}/>}
        </div>
        {/* Pie: qué sigue */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 16px calc(14px + env(safe-area-inset-bottom))', fontSize: '.85rem', fontWeight: 700, color: J.muted }}>
          <span>‹ Atrás</span>
          <span style={{ color: ultimo ? cat.color : J.muted, fontWeight: 900 }}>
            {ultimo ? (siguienteCat ? `Sigue: ${siguienteCat.icono} ${siguienteCat.titulo} ›` : 'Toca para terminar ✓') : 'Toca aquí para seguir ›'}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Lo que se ve en el inicio ──
function Burbuja({ cat, vista, onClick, datos }) {
  const anillo = vista ? 'rgba(255,255,255,.22)'
    : cat.id === 'tu' ? `conic-gradient(${J.greenLuz}, ${J.green}, #1f9e4a, ${J.greenLuz})`
    : `conic-gradient(${J.goldLuz}, #ff8a3d, ${J.gold}, #ff5a52, ${J.goldLuz})`
  let dentro
  const primero = cat.lista?.[0]
  if (cat.id === 'tu') dentro = cat.slides[0].tu.foto !== undefined ? <Foto url={cat.slides[0].tu.foto} nombre={cat.slides[0].tu.nombre} size={58}/> : <Escudo url={cat.slides[0].tu.escudo?.logo_url} nombre={cat.slides[0].tu.escudo?.name} size={54}/>
  else if (cat.id === 'ideal') {
    const j = datos.jugadores[0] || datos.arqueros[0]
    dentro = (
      <span style={{ width: 58, height: 58, borderRadius: '50%', overflow: 'hidden', position: 'relative', display: 'block', background: 'repeating-linear-gradient(180deg, #1f7a3a 0 20%, #1b6d34 20% 40%)' }}>
        <span style={{ position: 'absolute', inset: 6, borderRadius: '50%', overflow: 'hidden' }}><Foto url={j?.foto} nombre={j?.nombre} size={46}/></span>
      </span>
    )
  } else if (cat.id === 'equipos') dentro = <span style={{ width: 58, height: 58, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><Escudo url={primero?.equipo?.logo_url} nombre={primero?.equipo?.name} size={44}/></span>
  else if (cat.id === 'partidos') dentro = <span style={{ width: 58, height: 58, borderRadius: '50%', background: 'radial-gradient(circle at 50% 30%, #3a1d10, #160c07)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FD, fontSize: '1.35rem', color: J.goldLuz, paddingTop: 3 }}>{primero ? `${primero.home_score}-${primero.away_score}` : '🔥'}</span>
  else dentro = <Foto url={primero?.foto} nombre={primero?.nombre} size={58}/>
  return (
    <button type="button" onClick={onClick} className="gj-boton" aria-label={`Ver ${cat.titulo}${vista ? ' (ya lo viste)' : ''}`}
      style={{ flexShrink: 0, width: 76, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: FT }}>
      <span style={{ position: 'relative', width: 68, height: 68, borderRadius: '50%', padding: 3, background: anillo }}>
        {!vista && <span aria-hidden="true" style={{ position: 'absolute', inset: -3, borderRadius: '50%', background: anillo, filter: 'blur(6px)', opacity: .55 }}/>}
        <span style={{ position: 'relative', width: 62, height: 62, borderRadius: '50%', background: '#13120d', padding: 2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{dentro}</span>
        <span aria-hidden="true" style={{ position: 'absolute', right: -4, bottom: -2, width: 26, height: 26, borderRadius: '50%', background: '#13120d', border: `2px solid ${vista ? 'rgba(255,255,255,.22)' : cat.color}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '.8rem' }}>{cat.icono}</span>
      </span>
      <span style={{ fontSize: '.8rem', fontWeight: vista ? 600 : 900, color: vista ? J.muted : J.text, lineHeight: 1.15, textAlign: 'center' }}>{cat.titulo}</span>
    </button>
  )
}

export default function MejoresSemana({ playerId, misEquipos = [] }) {
  const [atras, setAtras] = useState(1)          // 1 = la última semana publicada
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(false)
  const [intento, setIntento] = useState(0)
  const [visor, setVisor] = useState(null)       // índice de la categoría abierta, o null
  const semana = semanaAtras(atras)
  const semanaId = String(semana.inicio)
  const [vistasPor, setVistasPor] = useState({})   // { semana: [categorías ya vistas] }
  const vistas = vistasPor[semanaId] || leerVistas(semanaId)

  useEffect(() => {
    let vivo = true
    const t = setTimeout(() => {
      cargarMejoresSemana(semanaAtras(atras))
        .then(r => { if (vivo) { setDatos({ ...r, atras }); setError(false) } })
        .catch(() => { if (vivo) setError(true) })
    }, atras === 1 ? 600 : 0)   // la primera vez espera un poquito: lo importante del inicio carga primero
    return () => { vivo = false; clearTimeout(t) }
  }, [atras, intento])

  const marcarVista = useCallback(id => {
    setVistasPor(t => {
      const v = t[semanaId] || leerVistas(semanaId)
      if (v.includes(id)) return t
      const n = [...v, id]
      guardarVistas(semanaId, n)
      return { ...t, [semanaId]: n }
    })
  }, [semanaId])

  const listo = datos && datos.atras === atras
  const yo = String(playerId || '')
  const misEqClave = (misEquipos || []).map(String).join(',')
  const misEq = useMemo(() => new Set(misEqClave ? misEqClave.split(',') : []), [misEqClave])
  const cats = useMemo(() => (listo ? armarHistorias(datos, yo, misEq) : []), [listo, datos, yo, misEq])

  const tu = cats.find(c => c.id === 'tu')
  const primeraSinVer = Math.max(0, cats.findIndex(c => !vistas.includes(c.id)))
  const todasVistas = cats.length > 0 && cats.every(c => vistas.includes(c.id))
  const flecha = { width: 38, height: 38, flexShrink: 0, borderRadius: 12, border: `1px solid ${J.linea}`, background: 'rgba(255,255,255,.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }

  return (
    <div id="gj-semana" style={{ scrollMarginTop: 84 }}>
      <Panel retraso={.08} borde={`linear-gradient(150deg, ${J.goldLuz}, ${J.gold}33 40%, rgba(255,255,255,.07) 75%, ${J.gold}88)`}
        fondo={`radial-gradient(80% 90% at 100% 0%, ${J.gold}30, transparent 65%), repeating-linear-gradient(135deg, rgba(255,255,255,.025) 0 2px, transparent 2px 14px), #13120d`}>
        <div style={{ padding: '14px 14px 12px' }}>
          {/* Título y semana */}
          <div style={{ fontSize: '.74rem', fontWeight: 900, letterSpacing: '.12em', color: J.gold }}>⭐ TOP DE LA SEMANA</div>
          <div style={{ fontFamily: FD, fontSize: '1.9rem', letterSpacing: '.03em', lineHeight: 1, marginTop: 3 }}>Lo mejor de la semana</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <button type="button" onClick={() => setAtras(a => Math.min(MAX_ATRAS, a + 1))} disabled={atras >= MAX_ATRAS} aria-label="Semana anterior" className="gj-boton" style={{ ...flecha, opacity: atras >= MAX_ATRAS ? .35 : 1 }}>
              <ChevronLeft size={22} color={J.text}/>
            </button>
            <div style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: '.84rem', color: J.text2, lineHeight: 1.35 }}>
              <b style={{ color: J.text }}>{atras === 1 ? 'Semana pasada' : `Hace ${atras} semanas`}</b>
              {listo && datos.partidosJugados > 0 ? ` · ${plural(datos.partidosJugados, 'partido', 'partidos')}` : ''}
              <br/><span style={{ whiteSpace: 'nowrap' }}>{fechaCorta(semana.inicio)} 12:00 a.m.</span> → <span style={{ whiteSpace: 'nowrap' }}>{fechaCorta(semana.fin - 1)} 11:59 p.m.</span>
            </div>
            <button type="button" onClick={() => setAtras(a => Math.max(1, a - 1))} disabled={atras <= 1} aria-label="Semana siguiente" className="gj-boton" style={{ ...flecha, opacity: atras <= 1 ? .35 : 1 }}>
              <ChevronRight size={22} color={J.text}/>
            </button>
          </div>
        </div>

        {/* Cinta: ¡saliste! */}
        {tu && (
          <button type="button" onClick={() => setVisor(cats.indexOf(tu))} className="gj-boton"
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', border: 'none', cursor: 'pointer', fontFamily: FT, textAlign: 'left',
              background: `linear-gradient(90deg, ${J.goldLuz}, ${J.gold})`, color: '#1a1200' }}>
            <span style={{ fontSize: '1.2rem' }}>🎉</span>
            <span style={{ flex: 1, fontSize: '.92rem', fontWeight: 900, lineHeight: 1.3 }}>¡Saliste! {tu.logros.map(l => l.texto).join(' · ')}</span>
            <ChevronRight size={18} strokeWidth={3}/>
          </button>
        )}

        <div style={{ padding: '12px 14px 14px' }}>
          {!listo && !error && (
            <div style={{ display: 'flex', gap: 10 }}>
              {[0, 1, 2, 3, 4].map(k => <div key={k} style={{ width: 68, height: 68, borderRadius: '50%', flexShrink: 0, background: 'rgba(255,255,255,.06)', animation: 'gjPulso 1.4s ease-in-out infinite' }}/>)}
            </div>
          )}
          {error && (
            <button type="button" onClick={() => { setError(false); setIntento(k => k + 1) }}
              style={{ width: '100%', padding: 14, borderRadius: 12, border: `1px solid ${J.linea}`, background: 'rgba(255,255,255,.05)', color: J.text, fontFamily: FT, fontWeight: 800, cursor: 'pointer' }}>
              No se pudo cargar. Tocar para intentar de nuevo
            </button>
          )}
          {listo && datos.partidosJugados === 0 && (
            <div style={{ fontSize: '1rem', color: J.text2, lineHeight: 1.45 }}>Esa semana no hubo partidos terminados. Mira la semana anterior con la flecha ‹</div>
          )}

          {cats.length > 0 && (
            <>
              {/* Las historias */}
              <div className="gj-sin-barra" style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '0 -14px', padding: '4px 14px 2px', scrollbarWidth: 'none' }}>
                {cats.map((c, k) => <Burbuja key={c.id} cat={c} datos={datos} vista={vistas.includes(c.id)} onClick={() => setVisor(k)}/>)}
              </div>
              <button type="button" onClick={() => setVisor(todasVistas ? 0 : primeraSinVer)} className="gj-boton"
                style={{ width: '100%', marginTop: 12, minHeight: 52, borderRadius: 14, border: 'none', cursor: 'pointer', fontFamily: FT, fontWeight: 900, fontSize: '1.05rem', letterSpacing: '.02em',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#1a1200', background: `linear-gradient(180deg, ${J.goldLuz}, ${J.gold})`, boxShadow: `0 6px 20px -8px ${J.gold}` }}>
                <Play size={20} fill="#1a1200"/> {todasVistas ? 'Ver otra vez' : vistas.length ? 'Seguir viendo' : 'Ver lo mejor de la semana'}
              </button>
            </>
          )}
          {atras === 1 && (
            <div style={{ textAlign: 'center', fontSize: '.8rem', fontWeight: 700, color: J.muted, marginTop: 10 }}>
              🕐 La próxima sale el {diaCorto(proximaPublicacion())} <span style={{ whiteSpace: 'nowrap' }}>a la 1:00 p.m.</span>
            </div>
          )}
        </div>
      </Panel>

      {visor != null && cats[visor] && (
        <VisorHistorias cats={cats} inicio={visor} datos={datos} semana={semana} yo={yo} misEq={misEq} onVista={marcarVista} onCerrar={() => setVisor(null)}/>
      )}
    </div>
  )
}
