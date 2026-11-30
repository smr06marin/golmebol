import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight } from 'lucide-react'
import { urlMini, alFallarMini } from '../lib/imagenMini'
import { celebrar } from '../lib/celebracion'
import { leerCacheRapido, guardarCacheRapido } from '../lib/cacheRapido'
import { cargarCampeonesRecientes, DIAS_FELICITACION } from '../lib/campeonesRecientes'

// ── ¡Felicitaciones, campeón! (arriba de la portada del inicio) ───────────────────────────────
// Cuando un torneo termina y tiene campeón, todo el que entra a Golmebol ve primero al campeón: el escudo grande del
// equipo, el escudo y el nombre del torneo y cómo quedó la final. Sale durante unos días (ver campeonesRecientes.js).
// Si hay varios campeones recientes, pasan solos como un carrusel (también se pueden deslizar).
// La primera vez de cada visita lanza confeti y fuegos artificiales. Con la X se esconde hasta la próxima visita.

const ORO = '#f5c84b', ORO_LUZ = '#ffe08a'
const CACHE = 'landing_campeones'
const DIA = 24 * 60 * 60 * 1000
const CADA_MS = 7000

const CSS = `
@keyframes gcGira { to { transform: translate(-50%,-50%) rotate(360deg) } }
@keyframes gcBrillo { 0% { transform: translateX(-140%) skewX(-20deg) } 60%,100% { transform: translateX(320%) skewX(-20deg) } }
@keyframes gcEntra { from { opacity: 0; transform: translateY(-10px) } to { opacity: 1; transform: none } }
@keyframes gcCorona { 0%,100% { transform: translateX(-50%) rotate(-8deg) } 50% { transform: translateX(-50%) rotate(-8deg) translateY(-4px) } }
.gc-campeones::-webkit-scrollbar { display: none }
@media (prefers-reduced-motion: reduce) { .gc-mueve { animation: none !important } }
`

const leerSesion = k => { try { return window.sessionStorage.getItem(k) } catch { return null } }
const guardarSesion = (k, v) => { try { window.sessionStorage.setItem(k, v) } catch { /* sin almacenamiento */ } }
const vigentes = lista => (lista || []).filter(c => c?.fecha && c.fecha >= Date.now() - DIAS_FELICITACION * DIA)

function Escudo({ url, nombre, size }) {
  const ini = String(nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()
  return (
    <span style={{ width: size, height: size, borderRadius: Math.round(size * .24), background: '#fff', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', boxShadow: '0 6px 20px rgba(0,0,0,.45)' }}>
      {url
        ? <img src={urlMini(url, Math.max(64, size * 2))} onError={alFallarMini} alt={nombre || ''} decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: Math.round(size * .08) }}/>
        : <span style={{ fontWeight: 900, fontSize: size * .34, color: '#333' }}>{ini}</span>}
    </span>
  )
}

function Campeon({ c, onVer }) {
  const { equipo, torneo, rival, goles, penales, idaYVuelta } = c
  return (
    <div style={{ flex: '0 0 100%', scrollSnapAlign: 'center', boxSizing: 'border-box', padding: '4px 16px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
      {/* Escudo del campeón, con rayos y corona */}
      <div style={{ position: 'relative', width: 128, height: 128, marginTop: 34, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span aria-hidden="true" className="gc-mueve" style={{ position: 'absolute', left: '50%', top: '50%', width: 300, height: 300, borderRadius: '50%', pointerEvents: 'none',
          background: `repeating-conic-gradient(${ORO}38 0deg 8deg, transparent 8deg 22deg)`, WebkitMaskImage: 'radial-gradient(circle, #000 22%, transparent 68%)', maskImage: 'radial-gradient(circle, #000 22%, transparent 68%)',
          transform: 'translate(-50%,-50%)', animation: 'gcGira 20s linear infinite' }}/>
        <span style={{ position: 'relative', borderRadius: 30, padding: 4, background: `linear-gradient(160deg, ${ORO_LUZ}, ${ORO} 45%, #9a6b10)`, boxShadow: `0 0 34px ${ORO}88` }}>
          <Escudo url={equipo.logo_url} nombre={equipo.name} size={112}/>
        </span>
        <span aria-hidden="true" className="gc-mueve" style={{ position: 'absolute', top: -24, left: '50%', fontSize: '2.3rem', filter: 'drop-shadow(0 4px 10px rgba(0,0,0,.6))', animation: 'gcCorona 2.6s ease-in-out infinite', transform: 'translateX(-50%) rotate(-8deg)' }}>👑</span>
      </div>

      <div style={{ fontSize: 'clamp(1.6rem, 6.5vw, 2.3rem)', fontWeight: 900, lineHeight: 1.08, marginTop: 16, color: '#fff', textShadow: '0 2px 16px rgba(0,0,0,.5)', wordBreak: 'break-word' }}>{equipo.name || 'Campeón'}</div>

      {/* Del torneo */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 10, maxWidth: '100%' }}>
        <Escudo url={torneo.logo_url} nombre={torneo.name} size={40}/>
        <div style={{ textAlign: 'left', minWidth: 0 }}>
          <div style={{ fontSize: '.72rem', fontWeight: 900, letterSpacing: '.12em', color: ORO }}>CAMPEÓN DE</div>
          <div style={{ fontSize: '1rem', fontWeight: 800, color: '#fff', lineHeight: 1.2 }}>{torneo.name}</div>
        </div>
      </div>

      {/* Cómo quedó la final */}
      {rival && goles && (
        <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 14, padding: '8px 14px', borderRadius: 999, background: 'rgba(0,0,0,.38)', border: '1px solid rgba(255,255,255,.12)', fontSize: '.9rem', color: '#e8e8e8' }}>
          <span style={{ fontWeight: 800, color: ORO }}>{idaYVuelta ? 'Final (global)' : 'Final'}</span>
          <span style={{ fontWeight: 900, fontSize: '1.05rem', color: '#fff' }}>{goles[0]} - {goles[1]}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>vs <Escudo url={rival.logo_url} nombre={rival.name} size={22}/> {rival.name}</span>
          {penales && <span style={{ fontWeight: 800, color: ORO_LUZ }}>· Penales {penales[0]}-{penales[1]}</span>}
        </div>
      )}

      <button type="button" onClick={onVer}
        style={{ marginTop: 16, minHeight: 48, padding: '0 22px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 900, fontSize: '.95rem',
          display: 'inline-flex', alignItems: 'center', gap: 8, color: '#1a1200', background: `linear-gradient(180deg, ${ORO_LUZ}, ${ORO})`, boxShadow: `0 8px 22px -8px ${ORO}` }}>
        Ver el torneo <ArrowRight size={18}/>
      </button>
    </div>
  )
}

export default function FelicitacionCampeon() {
  const navigate = useNavigate()
  const [lista, setLista] = useState(() => vigentes(leerCacheRapido(CACHE, 30 * 60 * 1000)))
  const [oculto, setOculto] = useState(false)
  const [actual, setActual] = useState(0)
  const carril = useRef(null)
  const tocando = useRef(false)

  // Datos frescos (un poquito después: primero se pinta la portada)
  useEffect(() => {
    let vivo = true
    const t = setTimeout(() => {
      cargarCampeonesRecientes()
        .then(r => { if (!vivo) return; setLista(r); guardarCacheRapido(CACHE, r) })
        .catch(() => { /* sin campeones: no se muestra nada */ })
    }, 800)
    return () => { vivo = false; clearTimeout(t) }
  }, [])

  const clave = lista.map(c => `${c.torneo.id}:${c.equipo.id}`).join(',')
  const escondido = oculto || (clave && leerSesion('gm_campeon_oculto') === clave)

  // Confeti y fuegos: una vez por visita
  useEffect(() => {
    if (!clave || escondido || leerSesion('gm_campeon_fiesta') === clave) return undefined
    const t = setTimeout(() => { guardarSesion('gm_campeon_fiesta', clave); celebrar('ambos', { duracion: 4500, colores: [ORO, ORO_LUZ, '#ffffff', '#6fcf3d', '#ff9f43'] }) }, 700)
    return () => clearTimeout(t)
  }, [clave, escondido])

  // Carrusel: pasa solo si hay varios campeones
  useEffect(() => {
    if (lista.length < 2 || escondido) return undefined
    const t = setInterval(() => {
      const el = carril.current
      if (!el || tocando.current || document.hidden) return
      const sig = (Math.round(el.scrollLeft / el.clientWidth) + 1) % lista.length
      el.scrollTo({ left: sig * el.clientWidth, behavior: 'smooth' })
    }, CADA_MS)
    return () => clearInterval(t)
  }, [lista.length, escondido])

  if (!lista.length || escondido) return null
  const ir = k => carril.current?.scrollTo({ left: k * carril.current.clientWidth, behavior: 'smooth' })

  return (
    <section aria-label={lista.length > 1 ? 'Felicitaciones a los campeones' : `Felicitaciones a ${lista[0].equipo.name}, campeón de ${lista[0].torneo.name}`}
      style={{ position: 'relative', overflow: 'hidden', color: '#fff', animation: 'gcEntra .5s ease both',
        background: `radial-gradient(120% 90% at 50% 0%, ${ORO}40, transparent 62%), repeating-linear-gradient(135deg, rgba(255,255,255,.03) 0 2px, transparent 2px 16px), linear-gradient(180deg, #1d1606, #0a0a0a)`,
        borderBottom: `2px solid ${ORO}66` }}>
      <style>{CSS}</style>
      {/* Brillo que pasa */}
      <span aria-hidden="true" className="gc-mueve" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: '30%', background: 'linear-gradient(90deg, transparent, rgba(255,240,190,.10), transparent)', animation: 'gcBrillo 5s ease-in-out 1s infinite', pointerEvents: 'none' }}/>

      <div style={{ position: 'relative', maxWidth: 760, margin: '0 auto', padding: '16px 0 14px' }}>
        <div style={{ padding: '4px 44px 0', textAlign: 'center', whiteSpace: 'nowrap', fontSize: 'clamp(.78rem, 3.7vw, 1.2rem)', fontWeight: 900, letterSpacing: '.02em', color: ORO_LUZ }}>
          🏆 {lista.length > 1 ? '¡FELICITACIONES, CAMPEONES!' : '¡FELICITACIONES, CAMPEÓN!'}
        </div>
        <button type="button" onClick={() => { guardarSesion('gm_campeon_oculto', clave); setOculto(true) }} aria-label="Cerrar felicitaciones"
          style={{ position: 'absolute', top: 6, right: 6, width: 36, height: 36, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.1)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <X size={20}/>
        </button>

        <div ref={carril} className="gc-campeones"
          onScroll={e => { const el = e.currentTarget; setActual(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))) }}
          onPointerDown={() => { tocando.current = true }} onPointerUp={() => { tocando.current = false }} onPointerCancel={() => { tocando.current = false }}
          style={{ display: 'flex', overflowX: lista.length > 1 ? 'auto' : 'hidden', scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}>
          {lista.map(c => <Campeon key={`${c.torneo.id}-${c.equipo.id}`} c={c} onVer={() => navigate(`/t/${c.torneo.id}`)}/>)}
        </div>

        {lista.length > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 10 }}>
            {lista.map((c, k) => (
              <button key={k} type="button" onClick={() => ir(k)} aria-label={`Ver campeón ${k + 1}: ${c.equipo.name}`}
                style={{ width: k === actual ? 22 : 8, height: 8, borderRadius: 999, border: 'none', padding: 0, cursor: 'pointer', background: k === actual ? ORO : 'rgba(255,255,255,.3)', transition: 'width .25s ease' }}/>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
