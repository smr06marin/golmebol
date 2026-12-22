import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'

// Cámara con marcador — para transmitir en TikTok SIN clave de transmisión.
//
// Esta página abre la cámara del celular en pantalla completa y pone encima,
// en una capa transparente, los mismos gráficos de Golmebol que ve OBS/Prism
// (/overlay/<id-de-la-transmisión>): marcador, goles, tabla, patrocinadores…
// Todo se maneja igual que siempre desde el link de control.
//
// Uso en la cancha: se abre esta página, se toca "Abrir cámara" y en TikTok se
// inicia un LIVE en modo "Juegos móviles" (compartir pantalla). TikTok
// transmite lo que se ve en la pantalla: la cámara + el marcador.
//
// Funciona en Android (Chrome) y iPhone (Safari): video en línea (playsInline),
// sin audio de la página (el sonido lo toma TikTok del micrófono), pantalla
// siempre encendida (Wake Lock) y la cámara se reabre sola si el celular la
// pausa al cambiar de app.

const LIMA = '#C8F31D'

function soportaPantallaCompleta() {
  const el = document.documentElement
  return !!(el.requestFullscreen || el.webkitRequestFullscreen)
}

export default function CamaraMarcadorPage() {
  const { streamId } = useParams()
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const wakeRef = useRef(null)
  const ocultarRef = useRef(null)
  const [fase, setFase] = useState('inicio') // inicio | camara
  const [trasera, setTrasera] = useState(true)
  const [error, setError] = useState('')
  const [botones, setBotones] = useState(true)
  const [zoom, setZoom] = useState(null) // { min, max, step, valor } si la cámara deja hacer zoom

  // Esta página no muestra el chat ni las marcas de la app (igual que el overlay)
  useEffect(() => {
    document.body.classList.add('gm-overlay-obs')
    document.documentElement.classList.add('gm-overlay-obs')
    return () => {
      document.body.classList.remove('gm-overlay-obs')
      document.documentElement.classList.remove('gm-overlay-obs')
    }
  }, [])

  const apagarCamara = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }, [])

  const mantenerPantalla = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && !wakeRef.current) {
        wakeRef.current = await navigator.wakeLock.request('screen')
        wakeRef.current.addEventListener?.('release', () => { wakeRef.current = null })
      }
    } catch { /* el navegador no lo permite: no pasa nada */ }
  }, [])

  const abrirCamara = useCallback(async (usarTrasera) => {
    setError('')
    apagarCamara()
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no deja usar la cámara. Abre golmebol.com en Chrome (Android) o Safari (iPhone).')
      return
    }
    try {
      const st = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: usarTrasera ? 'environment' : 'user' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      streamRef.current = st
      const v = videoRef.current
      if (v) { v.srcObject = st; v.play().catch(() => {}) }
      const track = st.getVideoTracks()[0]
      const cap = track?.getCapabilities?.()
      if (cap?.zoom && cap.zoom.max > cap.zoom.min) {
        setZoom({ min: cap.zoom.min, max: Math.min(cap.zoom.max, 6), step: cap.zoom.step || 0.1, valor: track.getSettings?.().zoom || cap.zoom.min })
      } else setZoom(null)
      setFase('camara')
      mantenerPantalla()
    } catch (e) {
      const nombre = e?.name || ''
      setError(nombre === 'NotAllowedError'
        ? 'No diste permiso para usar la cámara. Toca el candado de la barra de direcciones, permite la cámara y vuelve a intentar.'
        : 'No se pudo abrir la cámara. Cierra otras apps que la estén usando y vuelve a intentar.')
    }
  }, [apagarCamara, mantenerPantalla])

  // Al volver de TikTok el celular a veces pausa o corta la cámara: se reabre sola
  useEffect(() => {
    function alVolver() {
      if (document.visibilityState !== 'visible' || fase !== 'camara') return
      const track = streamRef.current?.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') abrirCamara(trasera)
      else videoRef.current?.play().catch(() => {})
      mantenerPantalla()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [fase, trasera, abrirCamara, mantenerPantalla])

  useEffect(() => () => {
    apagarCamara()
    wakeRef.current?.release?.().catch(() => {})
    clearTimeout(ocultarRef.current)
  }, [apagarCamara])

  // Los botones se esconden solos a los 4 segundos para que no salgan en TikTok
  const mostrarBotones = useCallback(() => {
    setBotones(true)
    clearTimeout(ocultarRef.current)
    ocultarRef.current = setTimeout(() => setBotones(false), 4000)
  }, [])

  function empezar() {
    abrirCamara(trasera).then(() => mostrarBotones())
  }

  function cambiarCamara(e) {
    e.stopPropagation()
    const nueva = !trasera
    setTrasera(nueva)
    abrirCamara(nueva)
    mostrarBotones()
  }

  function pantallaCompleta(e) {
    e.stopPropagation()
    const el = document.documentElement
    const pedir = el.requestFullscreen || el.webkitRequestFullscreen
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)
    } else pedir?.call(el)
    mostrarBotones()
  }

  function cambiarZoom(valor) {
    const track = streamRef.current?.getVideoTracks()[0]
    track?.applyConstraints?.({ advanced: [{ zoom: valor }] }).catch(() => {})
    setZoom(z => (z ? { ...z, valor } : z))
    mostrarBotones()
  }

  function salir(e) {
    e.stopPropagation()
    apagarCamara()
    setFase('inicio')
  }

  const boton = {
    border: 'none', borderRadius: 14, padding: '14px 18px', fontSize: 17, fontWeight: 800,
    background: 'rgba(10,12,9,.82)', color: '#fff', cursor: 'pointer', backdropFilter: 'blur(6px)',
  }

  return (
    <div onClick={fase === 'camara' ? mostrarBotones : undefined}
      style={{ position: 'fixed', inset: 0, background: '#000', overflow: 'hidden', fontFamily: 'system-ui, sans-serif', touchAction: 'manipulation' }}>
      <video ref={videoRef} playsInline muted autoPlay
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: fase === 'camara' ? 'block' : 'none' }}/>

      {fase === 'camara' && (
        <iframe title="Marcador Golmebol" src={`/overlay/${streamId}`} allowTransparency="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 'none', background: 'transparent', pointerEvents: 'none' }}/>
      )}

      {fase === 'camara' && botones && (
        <div style={{ position: 'absolute', left: 12, right: 12, bottom: 'calc(16px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 10, zIndex: 5 }}>
          {zoom && (
            <div onClick={e => e.stopPropagation()} style={{ ...boton, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px' }}>
              <span style={{ fontSize: 15 }}>Zoom</span>
              <input type="range" min={zoom.min} max={zoom.max} step={zoom.step} value={zoom.valor}
                onChange={e => cambiarZoom(Number(e.target.value))} style={{ flex: 1, accentColor: LIMA }}/>
              <span style={{ fontSize: 15, minWidth: 40, textAlign: 'right' }}>{Number(zoom.valor).toFixed(1)}x</span>
            </div>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={cambiarCamara} style={{ ...boton, flex: 1 }}>🔄 Cambiar cámara</button>
            {soportaPantallaCompleta() && <button onClick={pantallaCompleta} style={{ ...boton, flex: 1 }}>⛶ Pantalla completa</button>}
            <button onClick={salir} style={{ ...boton, background: 'rgba(229,32,43,.9)' }}>Salir</button>
          </div>
          <div style={{ color: '#fff', textAlign: 'center', fontSize: 13, textShadow: '0 1px 4px #000' }}>Los botones se esconden solos. Toca la pantalla para verlos.</div>
        </div>
      )}

      {fase === 'inicio' && (
        <div style={{ position: 'absolute', inset: 0, overflowY: 'auto', background: 'radial-gradient(ellipse at 80% 0%, rgba(200,243,29,.18), transparent 60%), #0A0C09', color: '#fff', padding: '28px 20px 40px' }}>
          <div style={{ maxWidth: 480, margin: '0 auto' }}>
            <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: 2, color: LIMA }}>GOLMEBOL EN VIVO</div>
            <h1 style={{ fontSize: 34, lineHeight: 1.05, margin: '6px 0 18px', fontWeight: 900 }}>Cámara con marcador</h1>
            <p style={{ fontSize: 17, lineHeight: 1.45, color: '#d6dbc9', margin: '0 0 22px' }}>
              Para transmitir en <b style={{ color: '#fff' }}>TikTok</b> con el marcador de Golmebol encima, sin clave de transmisión.
            </p>

            {[
              ['1', 'Pon el celular en No molestar y en vertical.'],
              ['2', 'Toca "Abrir cámara" aquí abajo y permite la cámara.'],
              ['3', 'Abre TikTok → + → LIVE → "Juegos móviles" → Iniciar LIVE y acepta compartir la pantalla.'],
              ['4', 'Vuelve a esta página. TikTok transmite la cámara con el marcador.'],
            ].map(([n, t]) => (
              <div key={n} style={{ display: 'flex', gap: 14, alignItems: 'flex-start', background: '#15180f', border: '1px solid #2b3125', borderRadius: 14, padding: '14px 16px', marginBottom: 10 }}>
                <div style={{ flex: '0 0 34px', height: 34, borderRadius: 17, background: LIMA, color: '#0A0C09', fontWeight: 900, fontSize: 18, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</div>
                <div style={{ fontSize: 17, lineHeight: 1.4 }}>{t}</div>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 10, margin: '20px 0 12px' }}>
              {[[true, 'Cámara trasera'], [false, 'Cámara delantera']].map(([v, t]) => (
                <button key={t} onClick={() => setTrasera(v)}
                  style={{ flex: 1, padding: '14px 10px', borderRadius: 12, fontSize: 16, fontWeight: 800, cursor: 'pointer',
                    border: `2px solid ${trasera === v ? LIMA : '#2b3125'}`, background: trasera === v ? 'rgba(200,243,29,.12)' : 'transparent', color: '#fff' }}>
                  {t}
                </button>
              ))}
            </div>

            <button onClick={empezar}
              style={{ width: '100%', padding: '20px', borderRadius: 16, border: 'none', background: LIMA, color: '#0A0C09', fontSize: 22, fontWeight: 900, cursor: 'pointer' }}>
              📷 Abrir cámara
            </button>

            {error && (
              <div style={{ marginTop: 14, background: 'rgba(229,32,43,.15)', border: '1px solid #E5202B', borderRadius: 12, padding: '12px 14px', fontSize: 16, lineHeight: 1.4 }}>{error}</div>
            )}

            <p style={{ fontSize: 14, lineHeight: 1.45, color: '#9aa0a6', marginTop: 18 }}>
              El marcador, los goles, la tabla y los patrocinadores se manejan igual que siempre desde el link de control de esta transmisión.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
