import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import { FaInstagram } from 'react-icons/fa'
import { sinMovimiento, vibrar } from '../lib/efectos'
import { supabase } from '../lib/supabase'

// ── MINIJUEGO DE DOMINADAS (en la portada del inicio) ────────────────────────────────────────────
// Un balón negro y verde con el logo de Golmebol cae sobre la "cancha" del pie de la portada. Tócalo para patearlo
// y que no toque el piso: cada toque en el aire es una dominada.
//  · Cada 5 dominadas SUBES DE NIVEL: el balón cae más rápido, se achica un poco y el pique es menos parejo;
//    desde el nivel 3 hay viento.
//  · Desde las 15 dominadas salen OBSTÁCULOS, y cada 15 dominadas cambia el reto:
//      La barrera → Doble muro → El portero → Vendaval → (y vuelve a empezar, más rápido)
//  · El número de dominadas sale GRANDE (para el pantallazo), con el nivel y el récord. El récord queda guardado
//    en el celular. Si el balón toca el piso, se acaba la ronda y sale el resultado.
// Se pausa cuando la portada no se ve. Con "reducir movimiento" no aparece.
//
// SOLO EN CELULAR: en computador no se juega (sale "Juega desde tu celular" con el récord de Golmebol).
// Una dominada cuenta solo cuando el balón VIENE BAJANDO (como en la vida real): tocarlo mientras sube no suma.
//
// RÉCORD DE GOLMEBOL (el de todos, migracion_records_dominadas.sql): se lee el más alto y se muestra a todos.
// Al empezar cada ronda se abre una "ronda" en el servidor (iniciar_ronda_dominadas) y se anota el tiempo de cada
// toque; si al caerse el balón se superó el récord de Golmebol, se pide el nombre y el servidor revisa la ronda
// (tiempos, reloj, una sola vez) antes de guardarlo (registrar_record_dominadas). Así no se pueden inventar récords.
//
// BALÓN BLOQUEADO CON INSTAGRAM: si el administrador principal pone una cuenta de Instagram (en /admin/patrocinadores,
// se guarda en site_config.portada_inicio.juego.instagram), el balón sale con candado y un botón "SIGUE A @cuenta".
// El botón abre Instagram; cuando la persona vuelve a la página después de al menos 5 segundos, el balón queda
// desbloqueado en ese celular. Instagram no deja comprobar si de verdad lo siguió. Si se cambia la cuenta, se vuelve a pedir.

const LIMA = '#c8f53c', ROJO = '#ff3b30', NEGRO = '#07090c'
const FG = "'Big Shoulders Display', 'Bebas Neue', Impact, 'Arial Narrow', sans-serif"   // letra de los números grandes
const FC = "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"
const RAYAS = `repeating-linear-gradient(-45deg, ${LIMA} 0 9px, ${NEGRO} 9px 18px)`
const RAYAS_ROJAS = `repeating-linear-gradient(-45deg, ${ROJO} 0 9px, ${NEGRO} 9px 18px)`
const CORTE = 'polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px)'
const ALTO_CANCHA = 132
const RETOS = ['LA BARRERA', 'DOBLE MURO', 'EL PORTERO', 'VENDAVAL']

const nivelDe = t => Math.floor(t / 5) + 1
const retoDe = t => (t >= 15 ? Math.floor((t - 15) / 15) : -1)          // -1 = todavía sin obstáculos
const tamDe = n => Math.max(44, 58 - (n - 1) * 2)                        // el balón se achica con el nivel
const MARGEN_TOQUE = 10                                                  // zona extra alrededor del balón que también cuenta como toque
const LIBRE_DERECHA = 80                                                 // abajo a la derecha está el botón del chat: el balón no se queda debajo
const dosCifras = n => String(n).padStart(2, '0')
const SEG_EN_INSTAGRAM = 5000                                            // tiempo mínimo fuera (en Instagram) para desbloquear
const CLAVE_IG = 'gm_dominadas_ig'                                       // en este celular: la cuenta que ya siguió
const CLAVE_SALIDA = 'gm_dominadas_ig_salida'                            // { u, t }: cuándo se fue a Instagram
const ESPERA_ENTRE_TOQUES = 260                                          // ms: el servidor exige al menos 250 entre toque y toque
const SUBIENDO = -1.5                                                    // si el balón sube más rápido que esto, tocarlo no cuenta
const MIN_PARA_RECORD = 5                                                // si todavía no hay récord de Golmebol, desde cuántas se guarda

// ¿Celular? (pantalla táctil y navegador de celular; la base de datos revisa lo mismo antes de guardar un récord)
function esCelular() {
  if (typeof window === 'undefined') return false
  const ua = navigator.userAgent || ''
  const tactil = window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 1
  return tactil && /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
}
// Identificador de este celular para el servidor (no es personal: solo para limitar rondas por minuto)
function sesionDominadas() {
  try {
    let s = window.localStorage.getItem('gm_dominadas_sesion')
    if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); window.localStorage.setItem('gm_dominadas_sesion', s) }
    return s
  } catch { return 'sin-memoria-' + Math.random().toString(36).slice(2) }
}
// Récord que ya estaba guardado en ESTE celular antes de que existiera el récord de Golmebol. Se toma una sola vez
// (la primera vez que abre esta versión) para poder subirlo; los récords nuevos ya se validan ronda por ronda.
function leerRecordAnterior() {
  try {
    const ls = window.localStorage
    if (!ls.getItem('gm_dominadas_v2')) {
      ls.setItem('gm_dominadas_anterior', String(Number(ls.getItem('gm_dominadas_record')) || 0))
      ls.setItem('gm_dominadas_v2', '1')
    }
    if (ls.getItem('gm_dominadas_anterior_listo')) return 0
    return Number(ls.getItem('gm_dominadas_anterior')) || 0
  } catch { return 0 }
}
function marcarAnteriorListo() { try { window.localStorage.setItem('gm_dominadas_anterior_listo', '1') } catch { /* nada */ } }

async function leerRecordGolmebol() {
  try {
    const { data, error } = await supabase.from('dominadas_records').select('nombre, toques')
      .order('toques', { ascending: false }).order('creado_at', { ascending: true }).limit(1).maybeSingle()
    if (error) return undefined           // la tabla todavía no existe: no se muestra
    return data || null
  } catch { return undefined }
}

// Cuenta ya desbloqueada en este celular. Si la página se recargó al volver de Instagram, se revisa aquí mismo.
function leerDesbloqueo() {
  try {
    const salida = JSON.parse(window.sessionStorage.getItem(CLAVE_SALIDA) || 'null')
    if (salida?.u && Date.now() - salida.t >= SEG_EN_INSTAGRAM) {
      window.localStorage.setItem(CLAVE_IG, salida.u)
      window.sessionStorage.removeItem(CLAVE_SALIDA)
      return salida.u
    }
    return window.localStorage.getItem(CLAVE_IG) || ''
  } catch { return '' }
}

const CSS = `
@keyframes dmEntra { 0% { opacity: 0; transform: translate(-50%, -50%) scale(1.8) skewX(-10deg) } 18% { opacity: 1; transform: translate(-50%, -50%) scale(1) skewX(-10deg) } 80% { opacity: 1; transform: translate(-50%, -50%) scale(1) skewX(-10deg) } 100% { opacity: 0; transform: translate(-50%, -50%) scale(.9) skewX(-10deg) } }
@keyframes dmLatido { 0%,100% { transform: skewX(-8deg) scale(1) } 50% { transform: skewX(-8deg) scale(1.06) } }
@keyframes dmTiembla { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-4px) } 75% { transform: translateX(4px) } }
@keyframes dmGira { to { transform: rotate(360deg) } }
@keyframes dmParpadeo { 0%,100% { opacity: 1 } 50% { opacity: .35 } }
@keyframes dmFlecha { 0% { transform: translateX(0) } 50% { transform: translateX(8px) } 100% { transform: translateX(0) } }
`

// ── El balón: blanco (se ve bien sobre el fondo oscuro), paneles negros y el logo de Golmebol al centro ──
function DibujoBalon({ size }) {
  const pent = (cx, cy, r, rot = -90) => Array.from({ length: 5 }, (_, i) => { const a = (rot + i * 72) * Math.PI / 180; return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}` }).join(' ')
  const rayos = [0, 72, 144, 216, 288].map(a => (a - 90) * Math.PI / 180)
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ display: 'block' }}>
      <defs>
        <radialGradient id="dmCuero" cx="36%" cy="30%" r="78%"><stop offset="0" stopColor="#ffffff"/><stop offset=".55" stopColor="#eef1f4"/><stop offset=".85" stopColor="#c3cad2"/><stop offset="1" stopColor="#8d96a1"/></radialGradient>
        <radialGradient id="dmBrillo" cx="32%" cy="24%" r="26%"><stop offset="0" stopColor="#fff" stopOpacity=".9"/><stop offset="1" stopColor="#fff" stopOpacity="0"/></radialGradient>
        <clipPath id="dmCirculo"><circle cx="50" cy="50" r="47"/></clipPath>
      </defs>
      <circle cx="50" cy="50" r="48" fill="url(#dmCuero)"/>
      <g clipPath="url(#dmCirculo)">
        {/* Costuras */}
        <g fill="none" stroke="#5d6672" strokeWidth="1.6" strokeLinejoin="round">
          {rayos.map((r, k) => <line key={k} x1={50 + Math.cos(r) * 21} y1={50 + Math.sin(r) * 21} x2={50 + Math.cos(r) * 30} y2={50 + Math.sin(r) * 30}/>)}
        </g>
        {/* Paneles negros del borde */}
        {rayos.map((r, k) => <polygon key={'p' + k} points={pent(50 + Math.cos(r) * 45, 50 + Math.sin(r) * 45, 16, k * 72 + 90)} fill="#11151b"/>)}
      </g>
      {/* Panel central negro con el logo de Golmebol */}
      <polygon points={pent(50, 50, 21)} fill="#11151b" stroke={LIMA} strokeWidth="1.6" strokeLinejoin="round"/>
      <image href="/marca/watermark-logo.png" x="36" y="38.5" width="28" height="23" preserveAspectRatio="xMidYMid meet"/>
      <circle cx="50" cy="50" r="48" fill="url(#dmBrillo)"/>
      <circle cx="50" cy="50" r="47.5" fill="none" stroke="#0b0e12" strokeOpacity=".5" strokeWidth="1.5"/>
    </svg>
  )
}

// La "cancha" al pie de la portada (pasto oscuro con línea de cal)
function Cancha() {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: ALTO_CANCHA, pointerEvents: 'none', zIndex: 0,
      background: 'repeating-linear-gradient(90deg, rgba(200,245,60,.05) 0 60px, rgba(200,245,60,.018) 60px 120px), linear-gradient(180deg, transparent, rgba(30,55,15,.45))' }}>
      <span style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 2, background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.38) 18%, rgba(255,255,255,.38) 82%, transparent)' }}/>
      <span style={{ position: 'absolute', left: '50%', top: -40, width: 80, height: 80, transform: 'translateX(-50%)', borderRadius: '50%', border: '2px solid rgba(255,255,255,.15)', clipPath: 'inset(50% 0 0 0)' }}/>
    </div>
  )
}

// Obstáculos de cada reto: rectángulos en proporción de la portada { x, y, w, h } (0–1) que se mueven con el tiempo
function obstaculos(reto, t, vel) {
  const tipo = ((reto % RETOS.length) + RETOS.length) % RETOS.length
  const s = (f, fase = 0) => Math.sin(t * f * vel + fase)
  if (reto < 0) return []
  if (tipo === 0) return [{ x: .33 + s(.9) * .3, y: .44, w: .34, h: .018 }]
  if (tipo === 1) return [{ x: .3 + s(.8) * .28, y: .34, w: .3, h: .018 }, { x: .7 + s(.8, Math.PI) * .28, y: .56, w: .3, h: .018 }]
  if (tipo === 2) return [{ x: .5 + s(1.4) * .38, y: .5 + s(.7, 1) * .08, w: .13, h: .06, portero: true }]
  return [{ x: .5 + s(.6) * .25, y: .48, w: .2, h: .018 }]   // vendaval: poca barrera, mucho viento
}

export default function Dominadas({ contenedor, instagram = null }) {
  const bola = useRef(null)
  const sombra = useRef(null)
  const capaObst = useRef(null)
  const flechaViento = useRef(null)
  const flechaDir = useRef(null)
  const [toques, setToques] = useState(0)
  const [record, setRecord] = useState(() => { try { return Number(window.localStorage.getItem('gm_dominadas_record')) || 0 } catch { return 0 } })
  const [cartel, setCartel] = useState(null)      // { texto, sub, rojo }
  const [fin, setFin] = useState(null)            // { toques, nuevo }
  const [jugo, setJugo] = useState(false)
  const juego = useRef({ toques: 0, record: 0, recordInicio: 0, ultimoToque: 0, base: 0, tiempos: [], ronda: null })
  const celular = useState(esCelular)[0]
  // Récord de Golmebol: undefined = no disponible, null = nadie todavía, { nombre, toques }
  const [recordGlobal, setRecordGlobal] = useState(undefined)
  const globalRef = useRef(undefined)
  useEffect(() => { globalRef.current = recordGlobal }, [recordGlobal])
  const [pedirNombre, setPedirNombre] = useState(null)   // { toques, tiempos, ronda } cuando se superó el récord de Golmebol; { toques, anterior: true } para el récord viejo del celular
  const [recordAnterior, setRecordAnterior] = useState(leerRecordAnterior)
  const [nombre, setNombre] = useState(() => { try { return window.localStorage.getItem('gm_dominadas_nombre') || '' } catch { return '' } })
  const [guardandoRecord, setGuardandoRecord] = useState(false)
  const [errorRecord, setErrorRecord] = useState('')
  useEffect(() => {
    let vivo = true
    const t = setTimeout(() => { leerRecordGolmebol().then(g => { if (vivo) setRecordGlobal(g) }) }, 2500)   // después de que cargue la portada
    return () => { vivo = false; clearTimeout(t) }
  }, [])
  const fisica = useRef(null)
  const timerCartel = useRef(null)

  useEffect(() => { juego.current.record = record }, [record])

  // ── Bloqueo con Instagram ──
  const cuentaIg = (instagram || '').trim().replace(/^@/, '').toLowerCase()
  const [desbloqueadoPara, setDesbloqueadoPara] = useState(leerDesbloqueo)
  const [sacudir, setSacudir] = useState(0)        // el botón tiembla si tocan el balón bloqueado
  const [volvioRapido, setVolvioRapido] = useState(false)
  const bloqueado = !!cuentaIg && desbloqueadoPara !== cuentaIg
  const bloqueadoRef = useRef(bloqueado)              // la física lo lee: bloqueado, el balón descansa ENCIMA del botón de Instagram
  useEffect(() => { bloqueadoRef.current = bloqueado }, [bloqueado])

  const irAInstagram = () => {
    try { window.sessionStorage.setItem(CLAVE_SALIDA, JSON.stringify({ u: cuentaIg, t: Date.now() })) } catch { /* nada */ }
    setVolvioRapido(false)
  }

  // Al volver a la página (desde Instagram) se revisa cuánto tiempo estuvo afuera
  useEffect(() => {
    if (!cuentaIg || !bloqueado) return undefined
    const revisar = (desdeEvento = true) => {
      if (document.visibilityState !== 'visible') return
      let salida
      try { salida = JSON.parse(window.sessionStorage.getItem(CLAVE_SALIDA) || 'null') } catch { return }
      if (!salida?.u) return
      if (Date.now() - salida.t >= SEG_EN_INSTAGRAM) {
        try { window.localStorage.setItem(CLAVE_IG, salida.u); window.sessionStorage.removeItem(CLAVE_SALIDA) } catch { /* nada */ }
        setDesbloqueadoPara(salida.u)
        setVolvioRapido(false)
        clearTimeout(timerCartel.current)
        setCartel({ texto: '¡LISTO!', sub: 'BALÓN DESBLOQUEADO · A JUGAR', k: Date.now() })
        timerCartel.current = setTimeout(() => setCartel(null), 2200)
        vibrar([30, 50, 30])
      } else if (desdeEvento) {
        setVolvioRapido(true)
      }
    }
    const alVolver = () => revisar(true)
    // Dentro de la app de Instagram a veces no llega ningún aviso al volver: se revisa también cada 1,5 s
    const iv = setInterval(() => revisar(false), 1500)
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('focus', alVolver)
    window.addEventListener('pageshow', alVolver)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', alVolver); window.removeEventListener('focus', alVolver); window.removeEventListener('pageshow', alVolver) }
  }, [cuentaIg, bloqueado])

  const nivel = nivelDe(toques)
  const reto = retoDe(toques)
  const size = tamDe(nivel)

  const mostrarCartel = c => {
    clearTimeout(timerCartel.current)
    setCartel({ ...c, k: Date.now() })
    timerCartel.current = setTimeout(() => setCartel(null), 1700)
  }

  // Física del balón y movimiento de los obstáculos
  useEffect(() => {
    const caja = contenedor?.current
    if (!caja || sinMovimiento() || !esCelular()) return undefined
    let raf = 0, visible = true, ultimo = performance.now(), t = 0
    const s = { x: caja.clientWidth * .45, y: -60, vx: 1.2, vy: 0, giro: 0, enAire: true }
    fisica.current = s
    const paso = ahora => {
      raf = requestAnimationFrame(paso)
      const dt = Math.min(32, ahora - ultimo) / 16.67; ultimo = ahora
      if (!visible || document.hidden) return
      t += dt / 60
      const W = caja.clientWidth, H = caja.clientHeight
      const n = nivelDe(juego.current.toques), tam = tamDe(n), rad = tam / 2
      const rt = retoDe(juego.current.toques)
      const vel = 1 + Math.max(0, Math.floor(rt / RETOS.length)) * .35
      const piso = H - tam - (bloqueadoRef.current ? 98 : 52)
      // Gravedad y viento según el nivel (y el vendaval, mucho más fuerte)
      s.vy += Math.min(.9, .42 + (n - 1) * .05) * dt
      const vendaval = rt >= 0 && rt % RETOS.length === 3
      const viento = (n >= 3 && s.enAire ? Math.sin(t * .7) * .025 * (n - 2) : 0) + (vendaval && s.enAire ? Math.sin(t * 1.3) * .12 : 0)
      s.vx += viento * dt
      if (flechaViento.current) {
        flechaViento.current.style.opacity = Math.abs(viento) > .02 ? '1' : '0'
        if (flechaDir.current) flechaDir.current.style.transform = `scaleX(${viento >= 0 ? 1 : -1})`
      }
      s.x += s.vx * dt; s.y += s.vy * dt
      s.giro += s.vx * 2.4 * dt
      if (s.x < 4) { s.x = 4; s.vx = Math.abs(s.vx) * .8 }
      if (s.x > W - tam - 4) { s.x = W - tam - 4; s.vx = -Math.abs(s.vx) * .8 }
      // Abajo a la derecha está el botón del chat: cuando el balón va bajo por ahí, rueda solo hacia la izquierda
      if (s.y > piso - 110 && s.x > W - tam - LIBRE_DERECHA) s.vx = Math.min(s.vx, -2.2)
      if (s.y < -tam * 3) { s.y = -tam * 3; s.vy = Math.abs(s.vy) * .3 }
      // Obstáculos: se dibujan y el balón rebota en ellos
      const obs = obstaculos(rt, t, vel)
      const capa = capaObst.current
      if (capa) {
        Array.from(capa.children).forEach((el, i) => {
          const o = obs[i]
          if (!o) { el.style.display = 'none'; return }
          const ow = o.w * W, oh = Math.max(12, o.h * H), ox = o.x * W - ow / 2, oy = o.y * H - oh / 2
          el.style.display = 'block'
          el.style.transform = `translate3d(${ox}px, ${oy}px, 0)`
          el.style.width = `${ow}px`; el.style.height = `${oh}px`
          // choque círculo–rectángulo
          const cx = s.x + rad, cy = s.y + rad
          const px = Math.max(ox, Math.min(cx, ox + ow)), py = Math.max(oy, Math.min(cy, oy + oh))
          const dx = cx - px, dy = cy - py, d = Math.hypot(dx, dy)
          if (d < rad && d > 0) {
            const nx = dx / d, ny = dy / d, empuje = rad - d
            s.x += nx * empuje; s.y += ny * empuje
            const vn = s.vx * nx + s.vy * ny
            if (vn < 0) { s.vx -= 1.8 * vn * nx; s.vy -= 1.8 * vn * ny; vibrar(8) }
          }
        })
      }
      // Piso
      if (s.y > piso) {
        s.y = piso
        if (s.enAire && juego.current.toques > 0) {
          const hecho = juego.current.toques
          juego.current.toques = 0
          setToques(0)
          // k: para que el letrero salga siempre (aunque dos rondas terminen con el mismo número)
          const g = globalRef.current
          const superaGolmebol = g !== undefined && (g ? hecho > g.toques : hecho >= MIN_PARA_RECORD)
          setFin({ toques: hecho, nuevo: hecho > juego.current.recordInicio, golmebol: superaGolmebol, k: Date.now() })
          if (superaGolmebol) setPedirNombre({ toques: hecho, tiempos: juego.current.tiempos.slice(0, hecho), ronda: juego.current.ronda, abiertoEn: Date.now() })
          juego.current.tiempos = []; juego.current.ronda = null
          vibrar([40, 60, 40])
        }
        s.vy = Math.abs(s.vy) > 2.2 ? -Math.abs(s.vy) * .55 : 0
        s.vx *= .96
        s.enAire = s.vy !== 0
      }
      if (bola.current) bola.current.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) rotate(${s.giro}deg)`
      if (sombra.current) {
        const alto = Math.max(0, Math.min(1, (piso - s.y) / 260))
        sombra.current.style.transform = `translate3d(${s.x + tam * .1}px, ${piso + tam - 5}px, 0) scale(${1 - alto * .6})`
        sombra.current.style.opacity = String(.6 - alto * .45)
      }
    }
    raf = requestAnimationFrame(paso)
    const io = new IntersectionObserver(e => { visible = e[0].isIntersecting })
    io.observe(caja)
    return () => { cancelAnimationFrame(raf); io.disconnect(); clearTimeout(timerCartel.current) }
  }, [contenedor])

  const patear = e => {
    e.preventDefault()
    if (e.pointerType === 'mouse' && e.button !== 0) return                    // solo el clic normal
    if (bloqueado) { setSacudir(k => k + 1); vibrar([20, 40, 20]); return }   // primero hay que seguir la cuenta
    const s = fisica.current
    if (!s || !bola.current) return
    if (pedirNombre) return                                                     // primero el nombre del récord
    if (recordGlobal !== undefined && recordAnterior >= MIN_PARA_RECORD && recordAnterior > (recordGlobal?.toques || 0)) {
      setPedirNombre({ toques: recordAnterior, anterior: true, abiertoEn: Date.now() })   // el récord que ya tenía este celular es el más alto
      return
    }
    // Como en la vida real: el balón se toca cuando VIENE BAJANDO (si todavía sube, no cuenta)
    if (s.enAire && s.vy < SUBIENDO) return
    // Dos toques casi al mismo tiempo (dos dedos o un rebote del dedo) cuentan como uno solo
    const ahora = performance.now()
    if (ahora - juego.current.ultimoToque < ESPERA_ENTRE_TOQUES) return
    juego.current.ultimoToque = ahora
    if (juego.current.toques === 0) {                                          // empieza una ronda
      juego.current.recordInicio = juego.current.record
      juego.current.base = ahora
      juego.current.tiempos = []
      // La ronda se abre en el servidor (para poder validar un récord de Golmebol). Si no hay señal, igual se juega.
      juego.current.ronda = Promise.resolve(supabase.rpc('iniciar_ronda_dominadas', { p_sesion: sesionDominadas() }))
        .then(({ data, error }) => (error ? null : data || null)).catch(() => null)
    }
    juego.current.tiempos.push(Math.round(ahora - juego.current.base))
    const r = bola.current.getBoundingClientRect()
    const n = nivelDe(juego.current.toques)
    const xToque = Number.isFinite(e.clientX) ? e.clientX : r.left + r.width / 2      // con teclado: al centro
    const lado = Math.max(-1.3, Math.min(1.3, (r.left + r.width / 2 - xToque) / (tamDe(n) / 2 + MARGEN_TOQUE)))   // se patea hacia el lado contrario del toque
    s.vx = lado * 5 + (Math.random() - .5) * (2 + n * .7)
    s.vy = -(11.5 + Math.min(n, 8) * .35 + Math.random() * 2.5)
    s.enAire = true
    vibrar(15)
    setJugo(true); setFin(null)
    document.documentElement.dataset.gmJugando = String(Date.now())   // el chat no saca su aviso mientras juegan
    const nuevos = juego.current.toques + 1
    juego.current.toques = nuevos
    setToques(nuevos)
    if (nuevos > juego.current.record) {
      setRecord(nuevos)
      try { window.localStorage.setItem('gm_dominadas_record', String(nuevos)) } catch { /* nada */ }
    }
    // Carteles: subir de nivel y nuevos retos
    if (nuevos >= 15 && (nuevos - 15) % 15 === 0) mostrarCartel({ texto: `RETO ${retoDe(nuevos) + 1}`, sub: RETOS[retoDe(nuevos) % RETOS.length], rojo: true })
    else if (nuevos % 5 === 0) mostrarCartel({ texto: `NIVEL ${dosCifras(nivelDe(nuevos))}`, sub: nivelDe(nuevos) >= 3 ? 'MÁS RÁPIDO · CON VIENTO' : 'MÁS RÁPIDO' })
  }

  // El mismo toque que abre la ventana (sobre el balón) termina en un "clic" justo donde quedan sus botones:
  // los primeros 700 ms la ventana no hace caso a los toques, para que no se cierre sola.
  const recienAbierta = () => !!pedirNombre && Date.now() - (pedirNombre.abiertoEn || 0) < 700

  async function guardarRecordGolmebol() {
    if (recienAbierta()) return
    const pn = pedirNombre
    const limpio = nombre.trim().replace(/\s+/g, ' ')
    if (!pn || guardandoRecord) return
    if (limpio.length < 2) { setErrorRecord('Escribe tu nombre (mínimo 2 letras)'); return }
    setGuardandoRecord(true); setErrorRecord('')
    try { window.localStorage.setItem('gm_dominadas_nombre', limpio) } catch { /* nada */ }
    let respuesta
    if (pn.anterior) {
      respuesta = await supabase.rpc('registrar_record_anterior_dominadas', { p_nombre: limpio, p_toques: pn.toques, p_sesion: sesionDominadas() })
      if (!respuesta.error) { marcarAnteriorListo(); setRecordAnterior(0) }   // una sola vez por celular
    } else {
      const ronda = pn.ronda ? await pn.ronda : null
      if (!ronda) { setGuardandoRecord(false); setErrorRecord('No se pudo validar la ronda (revisa tu internet). Juega otra vez para guardarlo.'); return }
      respuesta = await supabase.rpc('registrar_record_dominadas', { p_ronda: ronda, p_nombre: limpio, p_toques: pn.toques, p_tiempos: pn.tiempos })
    }
    const { data, error } = respuesta
    setGuardandoRecord(false)
    if (error || !data?.ok) {
      if (data?.record) setRecordGlobal(g => ({ nombre: g?.nombre || '', toques: data.record }))
      setErrorRecord(data?.error || 'No se pudo guardar. Revisa tu internet e intenta otra vez.')
      if (data?.error && /supera|cuadra|ronda|ya subiste/i.test(data.error)) setTimeout(() => setPedirNombre(null), 2500)
      leerRecordGolmebol().then(g => { if (g !== undefined) setRecordGlobal(g) })
      return
    }
    setRecordGlobal({ nombre: data.nombre, toques: data.record })
    setPedirNombre(null)
    mostrarCartel({ texto: `${data.record}`, sub: `RÉCORD DE GOLMEBOL · ${data.nombre.toUpperCase()}` })
    vibrar([30, 50, 30, 50, 60])
  }

  if (sinMovimiento()) return null
  const textoGlobal = recordGlobal ? `${recordGlobal.toques} · ${recordGlobal.nombre.toUpperCase()}` : null

  // En computador no se juega: se invita a jugar desde el celular y se muestra el récord de Golmebol
  if (!celular) {
    return (
      <>
        <style>{CSS}</style>
        <Cancha/>
        <div style={{ position: 'absolute', left: 12, bottom: 12, zIndex: 5, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px 10px 12px', clipPath: CORTE, background: 'rgba(7,9,12,.86)', borderLeft: `4px solid ${LIMA}`, maxWidth: 'calc(100% - 100px)' }}>
          <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0, animation: 'dmGira 2.4s linear infinite' }}><DibujoBalon size={34}/></span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontFamily: FC, fontWeight: 800, letterSpacing: '.16em', fontSize: '.9rem', color: '#fff' }}>
              JUEGA DOMINADAS <span style={{ color: LIMA }}>DESDE TU CELULAR</span>
            </span>
            {textoGlobal && (
              <span style={{ display: 'block', fontFamily: FC, fontWeight: 800, letterSpacing: '.14em', fontSize: '.78rem', color: 'rgba(255,255,255,.7)', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                RÉCORD GOLMEBOL <span style={{ fontFamily: FG, fontSize: '1.15rem', color: LIMA, letterSpacing: 0 }}>{textoGlobal}</span>
              </span>
            )}
          </span>
        </div>
      </>
    )
  }
  const progreso = toques % 5                      // de 0 a 4 hasta el próximo nivel
  const enReto = reto >= 0
  return (
    <>
      <style>{CSS}</style>
      <Cancha/>

      {/* Obstáculos (se mueven solos; no tapan los toques de la página) */}
      <div ref={capaObst} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 4 }}>
        {[0, 1].map(i => (
          <span key={i} style={{ position: 'absolute', left: 0, top: 0, display: 'none', borderRadius: 3, background: (reto % RETOS.length) === 2 ? RAYAS_ROJAS : RAYAS,
            boxShadow: `0 0 0 2px ${NEGRO}, 0 0 18px ${(reto % RETOS.length) === 2 ? ROJO : LIMA}88`, opacity: .92 }}/>
        ))}
      </div>
      {/* Flecha de viento */}
      <span ref={flechaViento} aria-hidden="true" style={{ position: 'absolute', left: '50%', top: 64, zIndex: 4, opacity: 0, transition: 'opacity .3s', pointerEvents: 'none', fontFamily: FC, fontWeight: 800, letterSpacing: '.2em', fontSize: '.8rem', color: LIMA, textShadow: '0 0 10px #000', transform: 'translateX(-50%)' }}>
        VIENTO <span ref={flechaDir} style={{ display: 'inline-block' }}><span style={{ display: 'inline-block', animation: 'dmFlecha .8s ease-in-out infinite' }}>➜</span></span>
      </span>

      {/* El balón */}
      <span ref={sombra} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: size * .8, height: 9, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(0,0,0,.8), transparent)', pointerEvents: 'none', zIndex: 4 }}/>
      {/* El botón es más grande que el balón (MARGEN_TOQUE a cada lado) para que un toque un poco por fuera también cuente */}
      <button ref={bola} type="button" onPointerDown={patear} onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') patear(e) }} onContextMenu={e => e.preventDefault()} aria-label="Patear el balón"
        style={{ position: 'absolute', left: -MARGEN_TOQUE, top: -MARGEN_TOQUE, width: size + MARGEN_TOQUE * 2, height: size + MARGEN_TOQUE * 2, padding: MARGEN_TOQUE, margin: 0, border: 'none', outline: 'none', background: 'transparent', cursor: 'pointer', zIndex: 6,
          touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', WebkitTapHighlightColor: 'transparent', willChange: 'transform',
          filter: 'drop-shadow(0 8px 10px rgba(0,0,0,.7)) drop-shadow(0 0 10px rgba(255,255,255,.35))', transition: 'width .3s, height .3s' }}>
        <DibujoBalon size={size}/>
        {bloqueado && (
          <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '50%', width: 26, height: 26, marginLeft: -13, marginTop: -13, borderRadius: '50%', background: NEGRO, border: `2px solid ${LIMA}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,.6)' }}>
            <Lock size={13} color={LIMA} strokeWidth={3}/>
          </span>
        )}
      </button>

      {/* Marcador grande (para el pantallazo) */}
      <div aria-live="polite" style={{ position: 'absolute', left: 12, right: 82, bottom: 12, zIndex: 5, pointerEvents: 'none', display: 'flex', alignItems: 'flex-end', gap: 12 }}>
        {bloqueado ? (
          <a key={sacudir} href={`https://www.instagram.com/${cuentaIg}/`} target="_blank" rel="noopener noreferrer" onClick={irAInstagram}
            style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 11, maxWidth: '100%', minWidth: 0, padding: '9px 14px 9px 10px', clipPath: CORTE, textDecoration: 'none',
              background: 'rgba(7,9,12,.92)', borderLeft: `4px solid ${LIMA}`, WebkitTapHighlightColor: 'transparent', animation: sacudir ? 'dmTiembla .3s linear 2' : 'none' }}>
            <span aria-hidden="true" style={{ flexShrink: 0, width: 40, height: 40, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285AEB 90%)' }}>
              <FaInstagram size={24} color="#fff"/>
            </span>
            <span style={{ minWidth: 0, display: 'block' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontFamily: FC, fontWeight: 800, letterSpacing: '.18em', fontSize: '.68rem', color: 'rgba(255,255,255,.7)' }}>
                <Lock size={11} strokeWidth={3}/> BALÓN BLOQUEADO
              </span>
              <span style={{ display: 'block', fontFamily: FG, fontWeight: 900, fontSize: '1.4rem', lineHeight: 1, color: '#fff', textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 3 }}>
                @{cuentaIg}
              </span>
              <span style={{ display: 'block', fontFamily: FC, fontWeight: 800, letterSpacing: '.14em', fontSize: '.78rem', color: LIMA, marginTop: 3, whiteSpace: 'nowrap', animation: 'dmParpadeo 1.2s ease-in-out infinite' }}>
                {volvioRapido ? 'SÍGUELO Y VUELVE' : 'SÍGUELO PARA JUGAR ›'}
              </span>
            </span>
          </a>
        ) : !jugo && toques === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', clipPath: CORTE, background: 'rgba(7,9,12,.82)', borderLeft: `4px solid ${LIMA}` }}>
            <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0, animation: 'dmGira 2.4s linear infinite' }}><DibujoBalon size={28}/></span>
            <span style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.16em', fontSize: '.84rem', color: '#fff', lineHeight: 1.15 }}>
              TOCA EL BALÓN<br/><span style={{ color: LIMA, animation: 'dmParpadeo 1.2s ease-in-out infinite' }}>Y HAZ DOMINADAS</span>
              {textoGlobal && <><br/><span style={{ fontSize: '.72rem', color: 'rgba(255,255,255,.7)', letterSpacing: '.12em' }}>RÉCORD GOLMEBOL <span style={{ fontFamily: FG, fontSize: '1rem', color: LIMA, letterSpacing: 0 }}>{textoGlobal}</span></span></>}
            </span>
          </div>
        ) : (
          <>
            <div style={{ position: 'relative', padding: '4px 14px 6px 10px', clipPath: CORTE, background: 'rgba(7,9,12,.86)', borderLeft: `4px solid ${enReto ? ROJO : LIMA}` }}>
              <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.22em', fontSize: '.7rem', color: 'rgba(255,255,255,.7)' }}>DOMINADAS</div>
              <div key={toques} style={{ fontFamily: FG, fontWeight: 900, fontSize: '4.2rem', lineHeight: .82, color: enReto ? '#fff' : LIMA, transform: 'skewX(-8deg)', transformOrigin: 'left bottom',
                textShadow: `3px 3px 0 ${NEGRO}, 0 0 24px ${enReto ? ROJO : LIMA}88`, animation: toques > 0 ? 'dmLatido .25s ease-out' : 'none' }}>
                {toques}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingBottom: 4, minWidth: 0 }}>
              <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.16em', fontSize: '.78rem', color: '#fff', whiteSpace: 'nowrap' }}>
                NIVEL <span style={{ fontFamily: FG, fontSize: '1.35rem', color: LIMA, letterSpacing: 0 }}>{dosCifras(nivel)}</span>
              </div>
              {/* 5 casillas hasta el próximo nivel */}
              <div style={{ display: 'flex', gap: 3 }}>
                {[0, 1, 2, 3, 4].map(i => <span key={i} style={{ width: 13, height: 6, transform: 'skewX(-20deg)', background: i < progreso ? LIMA : 'rgba(255,255,255,.18)', boxShadow: i < progreso ? `0 0 8px ${LIMA}` : 'none' }}/>)}
              </div>
              {/* El récord MÁS ALTO de todos los que han jugado (si todavía no se puede leer, el de este celular) */}
              <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.14em', fontSize: '.72rem', color: 'rgba(255,255,255,.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 170 }}>
                RÉCORD <span style={{ fontFamily: FG, fontSize: '1.15rem', color: '#fff', letterSpacing: 0 }}>{recordGlobal !== undefined ? (textoGlobal || '—') : record}</span>
              </div>
              {enReto && <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.14em', fontSize: '.68rem', color: ROJO, whiteSpace: 'nowrap', animation: 'dmParpadeo 1s ease-in-out infinite' }}>RETO: {RETOS[reto % RETOS.length]}</div>}
            </div>
          </>
        )}
      </div>

      {/* Cartel de NIVEL / RETO */}
      {cartel && (
        <div key={cartel.k} aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '42%', zIndex: 7, pointerEvents: 'none', textAlign: 'center', animation: 'dmEntra 1.7s cubic-bezier(.2,.8,.2,1) both' }}>
          <div style={{ height: 8, background: cartel.rojo ? RAYAS_ROJAS : RAYAS, marginBottom: 6 }}/>
          <div style={{ fontFamily: FG, fontWeight: 900, fontSize: 'clamp(3.2rem, 16vw, 5.5rem)', lineHeight: .85, color: cartel.rojo ? ROJO : LIMA, whiteSpace: 'nowrap', textShadow: `4px 4px 0 ${NEGRO}, 0 0 30px ${cartel.rojo ? ROJO : LIMA}aa` }}>{cartel.texto}</div>
          <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.24em', fontSize: '.95rem', color: '#fff', marginTop: 6, textShadow: `2px 2px 0 ${NEGRO}`, whiteSpace: 'nowrap' }}>{cartel.sub}</div>
          <div style={{ height: 8, background: cartel.rojo ? RAYAS_ROJAS : RAYAS, marginTop: 8 }}/>
        </div>
      )}

      {/* Fin de la ronda */}
      {fin && !cartel && (
        <div key={'fin' + fin.k} aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '40%', zIndex: 7, pointerEvents: 'none', textAlign: 'center', animation: 'dmEntra 2.6s cubic-bezier(.2,.8,.2,1) both' }}>
          <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.3em', fontSize: '.95rem', color: ROJO, textShadow: `2px 2px 0 ${NEGRO}`, animation: 'dmTiembla .3s linear 2' }}>¡SE CAYÓ!</div>
          <div style={{ fontFamily: FG, fontWeight: 900, fontSize: 'clamp(3.6rem, 18vw, 6rem)', lineHeight: .85, color: '#fff', whiteSpace: 'nowrap', textShadow: `4px 4px 0 ${NEGRO}, 0 0 30px ${LIMA}88` }}>{fin.toques}<span style={{ fontSize: '.4em', color: LIMA, marginLeft: 8 }}>DOMINADAS</span></div>
          {(fin.golmebol || (recordGlobal === undefined && fin.nuevo)) && <div style={{ display: 'inline-block', marginTop: 8, padding: '4px 12px', background: fin.golmebol ? '#f2cf6b' : LIMA, color: NEGRO, fontFamily: FC, fontWeight: 900, letterSpacing: '.22em', fontSize: '.9rem', transform: 'skewX(-10deg)' }}>{fin.golmebol ? '¡RÉCORD DE GOLMEBOL!' : '¡NUEVO RÉCORD!'}</div>}
        </div>
      )}

      {/* Superó el récord de Golmebol: se pide el nombre para guardarlo (el servidor revisa la ronda) */}
      {pedirNombre && (
        <div role="dialog" aria-modal="true" aria-labelledby="dm-record-titulo"
          style={{ position: 'fixed', inset: 0, zIndex: 9500, background: 'rgba(5,7,10,.88)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ width: '100%', maxWidth: 400, background: '#10151c', border: `2px solid #f2cf6b`, borderRadius: 18, padding: '22px 18px 18px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.6)' }}>
            <div style={{ fontFamily: FC, fontWeight: 800, letterSpacing: '.24em', fontSize: '.85rem', color: '#f2cf6b' }}>{pedirNombre.anterior ? '¡TU RÉCORD ES EL MÁS ALTO!' : '¡NUEVO RÉCORD DE GOLMEBOL!'}</div>
            <div id="dm-record-titulo" style={{ fontFamily: FG, fontWeight: 900, fontSize: '4.6rem', lineHeight: .9, color: '#fff', marginTop: 6 }}>
              {pedirNombre.toques}<span style={{ fontSize: '.32em', color: LIMA, marginLeft: 8 }}>DOMINADAS</span>
            </div>
            {pedirNombre.anterior && <div style={{ fontSize: '.95rem', color: 'rgba(255,255,255,.75)', marginTop: 6 }}>Es el récord que hiciste en este celular{recordGlobal ? `, y supera a ${recordGlobal.nombre} (${recordGlobal.toques})` : ''}.</div>}
            {!pedirNombre.anterior && recordGlobal && <div style={{ fontSize: '.9rem', color: 'rgba(255,255,255,.65)', marginTop: 6 }}>Superaste a {recordGlobal.nombre} ({recordGlobal.toques})</div>}
            <label htmlFor="dm-nombre" style={{ display: 'block', fontSize: '1.05rem', fontWeight: 800, color: '#fff', margin: '16px 0 8px' }}>Escribe tu nombre para que todos lo vean</label>
            <input id="dm-nombre" value={nombre} onChange={e => setNombre(e.target.value.slice(0, 24))} maxLength={24} autoComplete="name" autoFocus disabled={guardandoRecord}
              onKeyDown={e => { if (e.key === 'Enter') guardarRecordGolmebol() }} placeholder="Tu nombre"
              style={{ width: '100%', boxSizing: 'border-box', padding: '14px 16px', borderRadius: 12, border: `2px solid ${LIMA}`, background: '#0b0e12', color: '#fff', fontSize: '1.2rem', fontWeight: 700, outline: 'none', textAlign: 'center' }}/>
            {errorRecord && <div style={{ marginTop: 10, fontSize: '.9rem', fontWeight: 700, color: '#ff8a80' }}>{errorRecord}</div>}
            <button type="button" onClick={guardarRecordGolmebol} disabled={guardandoRecord}
              style={{ width: '100%', marginTop: 14, padding: '16px', borderRadius: 12, border: 'none', background: guardandoRecord ? '#3a4250' : LIMA, color: NEGRO, fontFamily: FC, fontWeight: 900, letterSpacing: '.14em', fontSize: '1.15rem', cursor: 'pointer' }}>
              {guardandoRecord ? 'GUARDANDO…' : 'GUARDAR MI RÉCORD'}
            </button>
            <button type="button" onClick={() => { if (recienAbierta()) return; if (pedirNombre.anterior) { marcarAnteriorListo(); setRecordAnterior(0) } setPedirNombre(null); setErrorRecord('') }} disabled={guardandoRecord}
              style={{ width: '100%', marginTop: 8, padding: '12px', borderRadius: 12, border: '1px solid rgba(255,255,255,.2)', background: 'none', color: 'rgba(255,255,255,.7)', fontSize: '.95rem', fontWeight: 700, cursor: 'pointer' }}>
              No guardar
            </button>
          </div>
        </div>
      )}
    </>
  )
}
