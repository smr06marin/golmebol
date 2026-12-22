import { useEffect, useRef, useState } from 'react'
import { MapPin, ChevronRight } from 'lucide-react'
import { FaWhatsapp } from 'react-icons/fa'

// ─────────────────────────────────────────────────────────────────────────────
// Mundo 3D con relieve que, al bajar, gira y se acerca hasta la cancha.
// Es WebGL puro (sin librerías): un solo dibujo por cuadro, solo cuando se mueve.
// Texturas livianas (~260 KB) que se cargan apenas el mundo se va acercando a la pantalla.
// Si el celular no tiene WebGL, se ve directo la foto aérea con el pin (nada se rompe).
// ─────────────────────────────────────────────────────────────────────────────

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
const FS = `precision highp float;
uniform vec2 uRes;uniform float uDist,uLat,uLon,uListo;
uniform sampler2D uTierra,uRel;
const float PI=3.14159265;
vec3 rx(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x,v.y*c-v.z*s,v.y*s+v.z*c);}
vec3 ry(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x*c+v.z*s,v.y,-v.x*s+v.z*c);}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/min(uRes.x,uRes.y);
  float f=tan(radians(17.5));
  vec3 ro=vec3(0.,0.,uDist);vec3 rd=normalize(vec3(uv*2.*f,-1.));
  float b=dot(ro,rd);float h=b*b-(dot(ro,ro)-1.);
  vec3 L=normalize(vec3(-.5,.42,.76));
  float dmin=length(ro-rd*b);
  float halo=exp(-max(dmin-1.,0.)*16.)*.85;
  vec3 colHalo=vec3(.32,.72,1.)*halo;
  if(h<=0.){gl_FragColor=vec4(colHalo,halo);return;}
  float t=-b-sqrt(h);vec3 N=ro+rd*t;
  vec3 W=ry(rx(N,-uLat),uLon);
  float la=asin(clamp(W.y,-1.,1.)),lo=atan(W.x,W.z);
  vec2 tc=vec2((lo+PI)/(2.*PI),(PI*.5-la)/PI);
  vec3 dia=mix(vec3(.04,.12,.22),texture2D(uTierra,tc).rgb,uListo);
  vec2 px=vec2(1./1024.,1./512.);
  float hE=texture2D(uRel,tc+vec2(px.x,0.)).r,hW=texture2D(uRel,tc-vec2(px.x,0.)).r;
  float hN=texture2D(uRel,tc-vec2(0.,px.y)).r,hS=texture2D(uRel,tc+vec2(0.,px.y)).r;
  float agua=texture2D(uRel,tc).g*uListo;
  vec3 E=vec3(cos(lo),0.,-sin(lo));vec3 Nn=vec3(-sin(la)*sin(lo),cos(la),-sin(la)*cos(lo));
  E=rx(ry(E,-uLon),uLat);Nn=rx(ry(Nn,-uLon),uLat);
  float k=7.*(1.-agua)*uListo;
  vec3 n=normalize(N-k*((hE-hW)*E+(hN-hS)*Nn));
  float dif=max(dot(n,L),0.);
  vec3 col=dia*(.16+1.15*dif);
  vec3 R=reflect(-L,n);
  col+=vec3(.75,.85,1.)*pow(max(dot(R,-rd),0.),38.)*agua*.55;
  float fr=pow(1.-max(dot(N,-rd),0.),3.);
  col+=vec3(.3,.65,1.)*fr*.7;
  float borde=smoothstep(0.,.004*uDist,h);
  gl_FragColor=vec4(mix(colHalo,col,borde),mix(halo,1.,borde));
}`

const RAD = Math.PI / 180
const lerp = (a, b, t) => a + (b - a) * t
const clamp01 = v => Math.min(1, Math.max(0, v))
const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
const tramo = (p, a, b) => clamp01((p - a) / (b - a))

function crearMundo(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!gl) return null
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null }
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS)
  if (!vs || !fs) return null
  const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr)
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null
  gl.useProgram(pr)
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const lp = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0)
  const u = n => gl.getUniformLocation(pr, n)
  const U = { res: u('uRes'), dist: u('uDist'), lat: u('uLat'), lon: u('uLon'), listo: u('uListo') }
  const texturas = [0, 1].map(i => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([10, 30, 60, 255]))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  })
  gl.uniform1i(u('uTierra'), 0); gl.uniform1i(u('uRel'), 1)
  let listo = 0
  return {
    subir(i, img) {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texturas[i])
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
    },
    listo(v) { listo = v },
    dibujar({ dist, lat, lon }) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(U.res, canvas.width, canvas.height)
      gl.uniform1f(U.dist, dist); gl.uniform1f(U.lat, lat * RAD); gl.uniform1f(U.lon, lon * RAD); gl.uniform1f(U.listo, listo)
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
  }
}

// dónde cae en pantalla un punto del mundo (para poner el pin encima del globo)
function proyectar({ dist, lat, lon }, latP, lonP, w, h) {
  const la = latP * RAD, lo = lonP * RAD
  let x = Math.cos(la) * Math.sin(lo), y = Math.sin(la), z = Math.cos(la) * Math.cos(lo)
  const a = -lon * RAD // ry(-lon)
  ;[x, z] = [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)]
  const c = lat * RAD // rx(lat)
  ;[y, z] = [y * Math.cos(c) - z * Math.sin(c), y * Math.sin(c) + z * Math.cos(c)]
  const f = Math.tan(17.5 * RAD) * 2
  const k = 1 / ((dist - z) * f)
  const m = Math.min(w, h)
  return { x: w / 2 + x * k * m, y: h / 2 - y * k * m, visible: z > 1 / dist }
}

export default function MundoUbicacion({ lat, lng, nombre, lugar, linkMapa, foto, wa, telefono, colores }) {
  const C = colores
  const seccion = useRef(null)
  const lienzo = useRef(null)
  const capaGlobo = useRef(null)
  const capaFoto = useRef(null)
  const pinGlobo = useRef(null)
  const textos = useRef([])
  const tarjeta = useRef(null)
  const [sinWebgl, setSinWebgl] = useState(false)

  useEffect(() => {
    const sec = seccion.current, cv = lienzo.current
    if (!sec || !cv) return
    let mundo = null, raf = 0, visible = false, giro = 0, ultimo = 0, cargado = false
    try { mundo = crearMundo(cv) } catch { mundo = null }
    if (!mundo) setSinWebgl(true)
    const sinWebglRef = { current: !mundo }

    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = cv.clientWidth, h = cv.clientHeight
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
    }
    const progreso = () => {
      const r = sec.getBoundingClientRect(), vh = window.innerHeight
      return clamp01(-r.top / Math.max(1, r.height - vh))
    }
    const pintar = () => {
      const p = progreso()
      const w = cv.clientWidth, h = cv.clientHeight
      // 1) gira hasta Colombia y se acerca  2) se funde con la foto aérea  3) sale la tarjeta
      const e = easeInOut(tramo(p, .02, .42))
      const ez = Math.pow(tramo(p, .04, .68), 1.6)
      const vista = {
        lat: lerp(12, lat, e),
        lon: lerp(lng + 95 + giro, lng, e),
        dist: lerp(3.1, 1.16, ez),
      }
      if (mundo) mundo.dibujar(vista)
      const fundido = tramo(p, .6, .72)
      if (capaGlobo.current) capaGlobo.current.style.opacity = String(1 - fundido)
      if (capaFoto.current) {
        capaFoto.current.style.opacity = String(sinWebglRef.current ? 1 : fundido)
        capaFoto.current.style.transform = `scale(${lerp(2.4, 1, easeInOut(tramo(p, .56, .9)))})`
      }
      if (pinGlobo.current) {
        const pr = proyectar(vista, lat, lng, w, h)
        const ver = pr.visible && p > .14 ? Math.min(1, (p - .14) / .1) * (1 - fundido) : 0
        pinGlobo.current.style.transform = `translate3d(${pr.x}px, ${pr.y}px, 0)`
        pinGlobo.current.style.opacity = String(ver)
      }
      const etapas = [[-1, .16], [.16, .38], [.38, .64], [.74, 2]]
      textos.current.forEach((el, i) => {
        if (!el) return
        const [a, b] = etapas[i]
        const on = p >= a && p < b
        el.style.opacity = on ? '1' : '0'
        el.style.transform = on ? 'none' : 'translateY(14px)'
      })
      if (tarjeta.current) {
        const on = p > .8
        tarjeta.current.style.opacity = on ? '1' : '0'
        tarjeta.current.style.transform = on ? 'none' : 'translateY(30px)'
        tarjeta.current.style.pointerEvents = on ? 'auto' : 'none'
      }
    }
    const bucle = (t) => {
      raf = 0
      const dt = ultimo ? Math.min(50, t - ultimo) : 16; ultimo = t
      const p = progreso()
      if (p < .05 && visible) giro = (giro + dt * .006) % 360 // gira solito mientras se mira de lejos
      pintar()
      if (visible && p < .05) raf = requestAnimationFrame(bucle)
      else ultimo = 0
    }
    const pedir = () => { if (!raf) raf = requestAnimationFrame(bucle) }
    const cargar = () => {
      if (cargado || !mundo) return
      cargado = true
      let n = 0
      ;['/escenarios/globo/tierra.webp', '/escenarios/globo/relieve.webp'].forEach((src, i) => {
        const img = new Image()
        img.decoding = 'async'
        img.onload = () => { try { mundo.subir(i, img) } catch { /* sin textura */ } n++; if (n === 2) { mundo.listo(1); pedir() } }
        img.src = src
      })
    }
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting
      if (visible) { cargar(); pedir() }
    }, { rootMargin: '120% 0px' })
    io.observe(sec)
    const alScroll = () => { if (visible) pedir() }
    const alResize = () => { medir(); pedir() }
    medir(); pintar()
    window.addEventListener('scroll', alScroll, { passive: true })
    window.addEventListener('resize', alResize)
    return () => {
      io.disconnect()
      window.removeEventListener('scroll', alScroll)
      window.removeEventListener('resize', alResize)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [lat, lng])

  const etiqueta = { position: 'absolute', left: 0, right: 0, top: 'calc(14px + env(safe-area-inset-top))', textAlign: 'center', transition: 'opacity .45s ease, transform .45s ease', opacity: 0, pointerEvents: 'none', padding: '0 16px' }
  const chico = { fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, letterSpacing: '.28em', fontSize: '.85rem', color: C.verde2 }
  const grande = { fontFamily: "'Barlow Condensed', sans-serif", fontStyle: 'italic', fontWeight: 900, fontSize: 'clamp(2.6rem, 13vw, 4rem)', lineHeight: .92, color: '#fff', textShadow: '0 6px 30px rgba(0,0,0,.6)', textTransform: 'uppercase' }

  return (
    <section ref={seccion} aria-label={`Ubicación de ${nombre}`} style={{ position: 'relative', height: '300vh', marginTop: 30 }}>
      <div style={{ position: 'sticky', top: 0, height: '100vh', overflow: 'hidden', background: 'radial-gradient(120% 70% at 50% 45%, #0b2a3d 0%, #04101a 55%, #02070c 100%)' }}>
        {/* estrellas */}
        <div style={{ position: 'absolute', inset: 0, opacity: .55, backgroundImage: 'radial-gradient(1px 1px at 12% 18%, #fff, transparent), radial-gradient(1px 1px at 78% 12%, #fff, transparent), radial-gradient(1.5px 1.5px at 30% 82%, #cfe, transparent), radial-gradient(1px 1px at 88% 66%, #fff, transparent), radial-gradient(1px 1px at 55% 30%, #bdf, transparent), radial-gradient(1px 1px at 8% 60%, #fff, transparent), radial-gradient(1.5px 1.5px at 66% 90%, #fff, transparent), radial-gradient(1px 1px at 42% 8%, #fff, transparent)' }}/>

        {/* foto aérea real (el final del acercamiento) */}
        <div ref={capaFoto} style={{ position: 'absolute', inset: 0, opacity: 0, willChange: 'transform, opacity', transformOrigin: '50% 48%' }}>
          <img src={foto} alt={`Vista aérea de ${nombre}`} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }}/>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(2,8,5,.55) 0%, rgba(2,8,5,.1) 35%, rgba(2,8,5,.25) 60%, rgba(2,8,5,.92) 100%)' }}/>
          <div style={{ position: 'absolute', left: '50%', top: '46%', transform: 'translate(-50%, -100%)', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ background: '#fff', color: '#04100a', borderRadius: 999, padding: '7px 14px', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 900, fontStyle: 'italic', fontSize: '1.15rem', whiteSpace: 'nowrap', boxShadow: '0 8px 24px rgba(0,0,0,.45)' }}>AQUÍ ESTÁ EL GOL</div>
            <svg width="40" height="52" viewBox="0 0 40 52" style={{ marginTop: 4, filter: 'drop-shadow(0 6px 10px rgba(0,0,0,.6))' }}><path d="M20 51C20 51 38 31 38 19A18 18 0 1 0 2 19C2 31 20 51 20 51Z" fill={C.verde}/><circle cx="20" cy="19" r="7" fill="#04100a"/></svg>
            <span style={{ width: 18, height: 6, borderRadius: '50%', background: 'rgba(0,0,0,.45)', marginTop: -3, animation: 'gmMundoOnda 1.8s ease-out infinite' }}/>
          </div>
        </div>

        {/* el mundo */}
        <div ref={capaGlobo} style={{ position: 'absolute', inset: 0 }}>
          <canvas ref={lienzo} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: sinWebgl ? 'none' : 'block' }}/>
          <div ref={pinGlobo} style={{ position: 'absolute', left: 0, top: 0, opacity: 0, pointerEvents: 'none', willChange: 'transform' }}>
            <span style={{ position: 'absolute', left: -7, top: -7, width: 14, height: 14, borderRadius: '50%', background: C.verde2, boxShadow: `0 0 0 3px #04100a, 0 0 18px ${C.verde2}` }}/>
            <span style={{ position: 'absolute', left: -7, top: -7, width: 14, height: 14, borderRadius: '50%', border: `2px solid ${C.verde2}`, animation: 'gmMundoPulso 1.6s ease-out infinite' }}/>
            <span style={{ position: 'absolute', left: 14, top: -13, background: '#fff', color: '#04100a', borderRadius: 999, padding: '3px 10px', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 900, fontStyle: 'italic', fontSize: '.95rem', whiteSpace: 'nowrap', boxShadow: '0 6px 16px rgba(0,0,0,.45)' }}>{nombre}</span>
          </div>
        </div>

        {/* textos que van cambiando */}
        <div ref={el => { textos.current[0] = el }} style={etiqueta}><div style={chico}>¿DÓNDE ESTAMOS?</div><div style={grande}>Baja y te llevo</div></div>
        <div ref={el => { textos.current[1] = el }} style={etiqueta}><div style={chico}>SURAMÉRICA</div><div style={grande}>Colombia</div></div>
        <div ref={el => { textos.current[2] = el }} style={etiqueta}><div style={chico}>EJE CAFETERO</div><div style={grande}>{lugar}</div></div>
        <div ref={el => { textos.current[3] = el }} style={etiqueta}><div style={chico}>COMPLEJO DEPORTIVO</div><div style={grande}>{nombre}</div></div>

        {/* tarjeta final */}
        <div ref={tarjeta} style={{ position: 'absolute', left: 14, right: 14, bottom: 'calc(178px + env(safe-area-inset-bottom))', maxWidth: 520, margin: '0 auto', opacity: 0, transform: 'translateY(30px)', transition: 'opacity .45s ease, transform .45s ease', pointerEvents: 'none', display: 'grid', gap: 8 }}>
          <a href={linkMapa} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 12, background: C.verde, color: '#04100a', borderRadius: 999, padding: '0 20px', height: 58, textDecoration: 'none', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: '1.25rem', boxShadow: '0 12px 30px rgba(43,212,108,.35)' }}>
            <MapPin size={22}/><span style={{ flex: 1 }}>Cómo llegar · Google Maps</span><ChevronRight size={22}/>
          </a>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,.14)', color: '#fff', borderRadius: 999, padding: '0 20px', height: 54, textDecoration: 'none', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: '1.1rem' }}>
              <FaWhatsapp size={22} color="#25d366"/><span style={{ flex: 1 }}>Escríbele a la cancha · {telefono}</span>
            </a>
          )}
        </div>
      </div>
      <style>{`
        @keyframes gmMundoPulso { from { transform: scale(1); opacity: .9 } to { transform: scale(3.2); opacity: 0 } }
        @keyframes gmMundoOnda { 0%,100% { transform: scale(1); opacity: .5 } 50% { transform: scale(1.5); opacity: .25 } }
      `}</style>
    </section>
  )
}
