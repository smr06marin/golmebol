import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight, Trophy, Star } from 'lucide-react'
import { urlMini, alFallarMini } from '../lib/imagenMini'
import { celebrar } from '../lib/celebracion'
import { leerCacheRapido, guardarCacheRapido } from '../lib/cacheRapido'
import { cargarCampeonDelMomento } from '../lib/campeonesRecientes'

// ── Felicitación al campeón: VENTANA EMERGENTE en el inicio ───────────────────────────────────
// Sale encima de la página (no ocupa espacio) un momento después de abrir el inicio. Se cierra con la X grande,
// con el botón "Cerrar", tocando afuera o con Esc. Sale CADA VEZ que alguien entra a Golmebol durante los 8 días del
// campeón. Si la cierra, no vuelve a salir mientras siga navegando en esa misma visita (así no le sale otra vez al
// volver al inicio desde un torneo); la próxima vez que entre, sale de nuevo.
// Cada campeón tiene su turno de 8 días (ver campeonesRecientes.js). Si el mismo equipo ganó varios torneos,
// sale una sola ventana especial ("¡Doble campeón!"). Abajo dice cuántas veces ha sido campeón y de qué torneos.

const ORO = '#e9c46a', ORO_LUZ = '#fff1c1', ORO_OSC = '#a07a2c'
const DORADO = `linear-gradient(180deg, ${ORO_LUZ} 0%, ${ORO} 48%, ${ORO_OSC} 100%)`
const CACHE = 'landing_campeon'
const CLAVE_CERRADO = 'gm_campeon_cerrado'
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const NOMBRE_VECES = { 2: 'DOBLE', 3: 'TRIPLE', 4: 'CUÁDRUPLE' }

const CSS = `
@keyframes gcFondo { from { opacity: 0 } to { opacity: 1 } }
@keyframes gcSube { from { opacity: 0; transform: translateY(26px) scale(.96) } to { opacity: 1; transform: none } }
@keyframes gcGira { to { transform: translate(-50%,-50%) rotate(360deg) } }
@keyframes gcBrillo { 0% { transform: translateX(-160%) skewX(-20deg) } 55%,100% { transform: translateX(420%) skewX(-20deg) } }
@keyframes gcAparece { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
.gc-x:hover { background: rgba(255,255,255,.22) !important }
.gc-x:focus-visible, .gc-boton:focus-visible { outline: 3px solid ${ORO_LUZ}; outline-offset: 2px }
.gc-boton:hover { filter: brightness(1.06) }
.gc-scroll::-webkit-scrollbar { display: none }
@media (prefers-reduced-motion: reduce) { .gc-mueve { animation: none !important } }
`

// Se guarda solo para esta visita (sessionStorage): al cerrar el navegador o la app y volver a entrar, sale otra vez
function leerCerrado() { try { return window.sessionStorage.getItem(CLAVE_CERRADO) } catch { return null } }
function guardarCerrado(clave) { try { window.sessionStorage.setItem(CLAVE_CERRADO, clave) } catch { /* sin almacenamiento */ } }
const fechaCorta = t => { const d = new Date(t); return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}` }

function Escudo({ url, nombre, size, radio = .24 }) {
  const ini = String(nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()
  return (
    <span style={{ width: size, height: size, borderRadius: Math.round(size * radio), background: '#fff', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {url
        ? <img src={urlMini(url, Math.max(64, size * 2))} onError={alFallarMini} alt="" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: Math.round(size * .09) }}/>
        : <span style={{ fontWeight: 900, fontSize: size * .34, color: '#2a2a2a' }}>{ini}</span>}
    </span>
  )
}

// Laurel dorado a un lado del escudo
function Laurel({ lado }) {
  const hojas = []
  for (let k = 0; k < 9; k++) {
    const ang = (118 + k * 15) * Math.PI / 180
    const x = 70 + Math.cos(ang) * 58, y = 66 + Math.sin(ang) * 58
    const rot = (ang * 180 / Math.PI) + 58
    hojas.push(<ellipse key={k} cx={x} cy={y} rx={10.5 - k * .35} ry={4.4 - k * .12} transform={`rotate(${rot} ${x} ${y})`} fill="url(#gcHoja)"/>)
  }
  return (
    <svg viewBox="0 0 140 140" width="140" height="140" aria-hidden="true"
      style={{ position: 'absolute', top: '50%', [lado === 'izq' ? 'left' : 'right']: -30, transform: `translateY(-50%) ${lado === 'der' ? 'scaleX(-1)' : ''}`, overflow: 'visible' }}>
      <defs>
        <linearGradient id="gcHoja" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={ORO_LUZ}/><stop offset=".55" stopColor={ORO}/><stop offset="1" stopColor={ORO_OSC}/></linearGradient>
      </defs>
      <path d="M 40 117 A 58 58 0 0 1 15 42" fill="none" stroke={ORO_OSC} strokeWidth="2" strokeLinecap="round"/>
      {hojas}
    </svg>
  )
}

function Linea() {
  return <span aria-hidden="true" style={{ flex: 1, height: 1, background: `linear-gradient(90deg, transparent, ${ORO}aa, transparent)` }}/>
}

function ResultadoFinal({ t }) {
  if (!t.rival || !t.goles) return null
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: '4px 8px', fontSize: '.84rem', color: 'rgba(255,255,255,.72)', marginTop: 8 }}>
      <span>{t.idaYVuelta ? 'Final, global' : 'Final'}</span>
      <b style={{ color: '#fff', fontWeight: 800, letterSpacing: '.02em' }}>{t.goles[0]} – {t.goles[1]}</b>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>vs <Escudo url={t.rival.logo_url} nombre={t.rival.name} size={18} radio={.3}/> {t.rival.name}</span>
      {t.penales && <span style={{ color: ORO_LUZ }}>· penales {t.penales[0]}–{t.penales[1]}</span>}
    </div>
  )
}

export default function FelicitacionCampeon() {
  const navigate = useNavigate()
  const [c, setC] = useState(() => { const g = leerCacheRapido(CACHE, 30 * 60 * 1000); return g && g.fin > Date.now() ? g : null })
  const [abierta, setAbierta] = useState(false)
  const [verTodos, setVerTodos] = useState(false)
  const botonX = useRef(null)

  // El campeón de hoy (datos frescos)
  useEffect(() => {
    let vivo = true
    const t = setTimeout(() => {
      cargarCampeonDelMomento()
        .then(r => { if (!vivo) return; setC(r); guardarCacheRapido(CACHE, r) })
        .catch(() => { /* sin campeón: no sale nada */ })
    }, 600)
    return () => { vivo = false; clearTimeout(t) }
  }, [])

  // Se abre un momento después de que se pinta la página (si no la cerró en esta visita)
  const clave = c?.clave
  useEffect(() => {
    if (!clave) return undefined
    if (leerCerrado() === clave) return undefined   // ya la cerró en esta visita
    const t = setTimeout(() => setAbierta(true), 1100)
    return () => clearTimeout(t)
  }, [clave])

  const cerrar = () => { if (clave) guardarCerrado(clave); setAbierta(false) }
  const cerrarRef = useRef(cerrar)
  useEffect(() => { cerrarRef.current = cerrar })
  const varios = (c?.torneos.length || 0) > 1

  // Abierta: sin scroll de fondo, Esc cierra, confeti dorado
  useEffect(() => {
    if (!abierta) return undefined
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const k = e => { if (e.key === 'Escape') cerrarRef.current() }
    window.addEventListener('keydown', k)
    botonX.current?.focus({ preventScroll: true })
    const t = setTimeout(() => celebrar(varios ? 'ambos' : 'confeti', { duracion: 4200, colores: [ORO, ORO_LUZ, ORO_OSC, '#ffffff', '#f7d774'] }), 350)
    return () => { document.body.style.overflow = antes; window.removeEventListener('keydown', k); clearTimeout(t) }
  }, [abierta, varios])

  if (!c || !abierta) return null
  const n = c.titulos.length
  const titulo = varios ? `¡${NOMBRE_VECES[c.torneos.length] || `${c.torneos.length} VECES`} CAMPEÓN!` : '¡CAMPEÓN!'
  const listaTitulos = verTodos ? c.titulos : c.titulos.slice(0, 4)
  const principal = c.torneos[c.torneos.length - 1]

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Felicitaciones a ${c.equipo.name}, ${varios ? `campeón de ${c.torneos.length} torneos` : `campeón de ${principal.torneo.name}`}`}
      onClick={cerrar}
      style={{ position: 'fixed', inset: 0, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom))',
        background: 'rgba(4,4,4,.78)', WebkitBackdropFilter: 'blur(6px)', backdropFilter: 'blur(6px)', animation: 'gcFondo .3s ease both', fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      <style>{CSS}</style>
      {/* Marco dorado */}
      <div onClick={e => e.stopPropagation()} style={{ position: 'relative', width: '100%', maxWidth: 420, maxHeight: '100%', borderRadius: 26, padding: 1.5,
        background: `linear-gradient(155deg, ${ORO_LUZ}, ${ORO}55 30%, rgba(255,255,255,.06) 55%, ${ORO}66 85%, ${ORO_LUZ})`, boxShadow: `0 30px 80px -20px #000, 0 0 60px -20px ${ORO}66`,
        animation: 'gcSube .55s cubic-bezier(.2,.8,.2,1) both' }}>
        {/* X grande para cerrar (fuera del scroll: siempre a la vista) */}
        <button ref={botonX} type="button" onClick={cerrar} aria-label="Cerrar" className="gc-x"
          style={{ position: 'absolute', top: 12, right: 12, zIndex: 3, width: 46, height: 46, borderRadius: '50%', border: '1px solid rgba(255,255,255,.25)', background: 'rgba(255,255,255,.12)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <X size={24} strokeWidth={2.6}/>
        </button>

        <div className="gc-scroll" style={{ position: 'relative', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', borderRadius: 25, color: '#fff', scrollbarWidth: 'none',
          background: 'radial-gradient(120% 60% at 50% 0%, #3b2c0e 0%, transparent 60%), radial-gradient(80% 50% at 50% 100%, #1b1406, transparent 70%), #0c0b09' }}>
          {/* Brillo que pasa */}
          <span aria-hidden="true" className="gc-mueve" style={{ position: 'absolute', top: 0, left: 0, width: '26%', height: 320, background: 'linear-gradient(90deg, transparent, rgba(255,240,200,.09), transparent)', animation: 'gcBrillo 4.5s ease-in-out 1s infinite', pointerEvents: 'none' }}/>

          <div style={{ position: 'relative', padding: '26px 22px 22px', textAlign: 'center' }}>
            {/* Encabezado */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 46px' }}>
              <Linea/>
              <span style={{ fontSize: '.68rem', fontWeight: 800, letterSpacing: '.28em', color: ORO, whiteSpace: 'nowrap' }}>GOLMEBOL</span>
              <Linea/>
            </div>
            <div style={{ fontSize: '.8rem', fontWeight: 600, letterSpacing: '.16em', color: 'rgba(255,255,255,.7)', marginTop: 8 }}>FELICITACIONES</div>

            {/* Escudo del campeón con laurel */}
            <div style={{ position: 'relative', width: 150, height: 150, margin: '18px auto 0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span aria-hidden="true" className="gc-mueve" style={{ position: 'absolute', left: '50%', top: '50%', width: 330, height: 330, borderRadius: '50%', pointerEvents: 'none',
                background: `repeating-conic-gradient(${ORO}22 0deg 6deg, transparent 6deg 18deg)`, WebkitMaskImage: 'radial-gradient(circle, #000 20%, transparent 66%)', maskImage: 'radial-gradient(circle, #000 20%, transparent 66%)',
                transform: 'translate(-50%,-50%)', animation: 'gcGira 26s linear infinite' }}/>
              <Laurel lado="izq"/><Laurel lado="der"/>
              <span style={{ position: 'relative', borderRadius: 30, padding: 3, background: DORADO, boxShadow: `0 10px 34px -6px #000, 0 0 30px ${ORO}55` }}>
                <Escudo url={c.equipo.logo_url} nombre={c.equipo.name} size={110}/>
              </span>
              <span style={{ position: 'absolute', bottom: -8, left: '50%', transform: 'translateX(-50%)', width: 34, height: 34, borderRadius: '50%', background: DORADO, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px #000a', border: '2px solid #0c0b09' }}>
                <Trophy size={17} color="#3a2a08" strokeWidth={2.5}/>
              </span>
            </div>

            {/* ¡Campeón! */}
            <div style={{ marginTop: 22, fontSize: varios ? 'clamp(1.45rem, 6.8vw, 2.1rem)' : 'clamp(2.1rem, 10vw, 2.7rem)', fontWeight: 900, letterSpacing: varios ? '.03em' : '.06em', whiteSpace: varios ? 'nowrap' : 'normal', lineHeight: 1,
              background: DORADO, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', filter: `drop-shadow(0 2px 10px ${ORO}44)` }}>
              {titulo}
            </div>
            <div style={{ fontSize: 'clamp(1.25rem, 5.6vw, 1.55rem)', fontWeight: 800, marginTop: 10, lineHeight: 1.15, wordBreak: 'break-word' }}>{c.equipo.name}</div>

            {/* De qué torneo(s) */}
            {varios ? (
              <div style={{ display: 'grid', gap: 8, marginTop: 16, textAlign: 'left' }}>
                <div style={{ fontSize: '.74rem', fontWeight: 700, letterSpacing: '.14em', color: ORO, textAlign: 'center' }}>GANÓ {c.torneos.length} TORNEOS</div>
                {c.torneos.map((t, k) => (
                  <div key={t.torneo.id} style={{ padding: '10px 12px', borderRadius: 14, background: 'rgba(255,255,255,.05)', border: `1px solid ${ORO}40`, animation: `gcAparece .4s ease ${.25 + k * .1}s both` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Escudo url={t.torneo.logo_url} nombre={t.torneo.name} size={34} radio={.3}/>
                      <span style={{ flex: 1, minWidth: 0, fontSize: '.95rem', fontWeight: 700, lineHeight: 1.25 }}>{t.torneo.name}</span>
                    </div>
                    <ResultadoFinal t={t}/>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ marginTop: 14 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 14px 8px 8px', borderRadius: 999, background: 'rgba(255,255,255,.06)', border: `1px solid ${ORO}40`, maxWidth: '100%', boxSizing: 'border-box' }}>
                  <Escudo url={principal.torneo.logo_url} nombre={principal.torneo.name} size={32} radio={.5}/>
                  <span style={{ textAlign: 'left', minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '.64rem', fontWeight: 700, letterSpacing: '.16em', color: ORO }}>CAMPEÓN DE</span>
                    <span style={{ display: 'block', fontSize: '.92rem', fontWeight: 700, lineHeight: 1.2 }}>{principal.torneo.name}</span>
                  </span>
                </div>
                <ResultadoFinal t={principal}/>
              </div>
            )}

            {/* Sus títulos en Golmebol */}
            <div style={{ marginTop: 18, padding: '14px 14px 12px', borderRadius: 18, background: 'rgba(0,0,0,.35)', border: '1px solid rgba(255,255,255,.08)', textAlign: 'left' }}>
              {n <= 1 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Star size={20} color={ORO} fill={ORO}/>
                  <span style={{ fontSize: '.95rem', fontWeight: 700, lineHeight: 1.3 }}>¡Su primer título en Golmebol!</span>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div>
                      <div style={{ fontSize: '1rem', fontWeight: 800, lineHeight: 1.2 }}>{n} veces campeón</div>
                      <div style={{ fontSize: '.78rem', color: 'rgba(255,255,255,.6)', marginTop: 2 }}>en torneos de Golmebol</div>
                    </div>
                    <div aria-hidden="true" style={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 140 }}>
                      {Array.from({ length: Math.min(n, 10) }).map((_, k) => <Trophy key={k} size={16} color={ORO} strokeWidth={2.4}/>)}
                      {n > 10 && <span style={{ fontSize: '.8rem', fontWeight: 800, color: ORO }}>+{n - 10}</span>}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gap: 2, marginTop: 10 }}>
                    {listaTitulos.map(h => {
                      const deAhora = c.torneos.some(t => t.torneo.id === h.torneo.id)
                      return (
                        <div key={h.torneo.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 2px', borderTop: '1px solid rgba(255,255,255,.06)' }}>
                          <Escudo url={h.torneo.logo_url} nombre={h.torneo.name} size={26} radio={.3}/>
                          <span style={{ flex: 1, minWidth: 0, fontSize: '.86rem', fontWeight: 600, lineHeight: 1.25 }}>{h.torneo.name}</span>
                          <span style={{ fontSize: '.74rem', fontWeight: 700, color: deAhora ? ORO : 'rgba(255,255,255,.5)', whiteSpace: 'nowrap' }}>{deAhora ? 'NUEVO' : fechaCorta(h.fecha)}</span>
                        </div>
                      )
                    })}
                  </div>
                  {n > 4 && (
                    <button type="button" onClick={() => setVerTodos(v => !v)} className="gc-boton"
                      style={{ width: '100%', marginTop: 6, padding: 8, border: 'none', background: 'none', color: ORO, fontFamily: 'inherit', fontWeight: 700, fontSize: '.84rem', cursor: 'pointer' }}>
                      {verTodos ? 'Ver menos' : `Ver los ${n} títulos`}
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Botones */}
            <button type="button" onClick={() => { cerrar(); navigate(`/t/${principal.torneo.id}`) }} className="gc-boton"
              style={{ width: '100%', marginTop: 18, minHeight: 52, borderRadius: 14, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800, fontSize: '1rem', letterSpacing: '.02em',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#2a1e05', background: DORADO, boxShadow: `0 10px 26px -10px ${ORO}` }}>
              Ver {varios ? 'el último torneo' : 'el torneo'} <ArrowRight size={18}/>
            </button>
            <button type="button" onClick={cerrar} className="gc-boton"
              style={{ width: '100%', marginTop: 8, minHeight: 46, borderRadius: 14, border: '1px solid rgba(255,255,255,.16)', background: 'transparent', color: 'rgba(255,255,255,.85)', fontFamily: 'inherit', fontWeight: 700, fontSize: '.95rem', cursor: 'pointer' }}>
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
