import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation, Outlet } from 'react-router-dom'
import { Ban, Trophy, Shield, Users, Star, CreditCard, Newspaper, Medal, UserCheck, UserCog, GraduationCap, Building2, Radio, Globe, Megaphone, Wallet, Gift } from 'lucide-react'
import { supabase, supabaseSilent } from '../../lib/supabase'
import { errorAmigable } from '../../lib/mensajesError'
import ConfirmHost from '../../components/ConfirmHost'
import { useAuthStore } from '../../store/authStore'
import ChatSoporte from '../../components/ChatSoporte'
import { useIsMobile } from '../../hooks/useIsMobile'
import { notify } from '../../lib/notify'
import { CLAVE_VISTO_DESBLOQUEOS } from '../../lib/desbloqueosTarjetas'

const MENU_COMPLETO = [
  { icon: <Trophy size={22}/>,       label: 'TORNEOS',    ruta: '/admin/torneos', ayuda: 'Crea y maneja tus torneos, equipos, calendario y resultados' },
  { icon: <Globe size={22}/>,        label: 'MI DOMINIO', ruta: '/admin/perfil-organizador', ocultoOrganizador: true },
  { icon: <Shield size={22}/>,       label: 'EQUIPOS',    ruta: '/admin/equipos',   ocultoOrganizador: true, ayuda: 'Todos los equipos registrados en la plataforma' },
  { icon: <Users size={22}/>,        label: 'JUGADORES',  ruta: '/admin/jugadores', ocultoOrganizador: true, ayuda: 'Todos los jugadores registrados en la plataforma' },
  { icon: <Ban size={22}/>,          label: 'SUSPENSIONES', ruta: '/admin/suspensiones', ayuda: 'Jugadores sancionados: quita o extiende sanciones y pide vetos' },
  { icon: <Wallet size={22}/>,       label: 'CUADRE CANCHA', ruta: '/admin/cobros', ayuda: 'Plata recogida por cancha cada día, fotos de transferencias y lo que te queda después de pagar árbitros y canchas' },
  { icon: <CreditCard size={22}/>,   label: 'TARJETAS',   ruta: '/admin/tarjetas',  soloAdmin: true },
  { icon: <Gift size={22}/>,         label: 'DESBLOQUEOS', ruta: '/admin/desbloqueos', soloAdmin: true, ayuda: 'Jugadores que desbloquearon tarjetas, con la fecha, y sus premios por entregar' },
  { icon: <Star size={22}/>,         label: 'SPONSORS',   ruta: '/admin/sponsors',  soloAdmin: true },
  { icon: <Newspaper size={22}/>,    label: 'NOTICIAS',   ruta: '/admin/noticias', ocultoOrganizador: true },
  { icon: <Medal size={22}/>,        label: 'RÉCORDS',    ruta: '/admin/records',   soloAdmin: true },
  { icon: <UserCheck size={22}/>,    label: 'ÁRBITROS',   ruta: '/admin/arbitros',  soloAdmin: true },
  { icon: <GraduationCap size={22}/>,label: 'ESCUELAS',   ruta: '/admin/escuelas',  soloAdmin: true },
  { icon: <Building2 size={22}/>,    label: 'ESCENARIOS', ruta: '/admin/escenarios',soloAdmin: true },
  { icon: <Radio size={22}/>,        label: 'EN VIVO',    ruta: '/admin/config-sitio', ayuda: 'Transmite tus partidos y controla el marcador en pantalla' },
  { icon: <Megaphone size={22}/>,    label: 'PATROCINADORES', ruta: '/admin/patrocinadores', soloAdmin: true },
  { icon: <UserCog size={22}/>,      label: 'USUARIOS',   ruta: '/admin/usuarios',  soloAdmin: true },
]

export default function AdminLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { rol, user, setRol } = useAuthStore()
  const isMobile = useIsMobile()
  // En el celular, la barra de abajo y el título NO flotan: el panel ocupa la pantalla y solo se desplaza el contenido del medio.
  // (Una barra "fixed" en el iPhone se descuadra al desplazar o al cerrar el teclado y queda a mitad de pantalla.)
  const scrollRef = useRef(null)
  useEffect(() => { scrollRef.current?.scrollTo(0, 0) }, [location.pathname])
  useEffect(() => {
    if (!isMobile) return undefined
    // Al cerrar el teclado el iPhone a veces deja la pantalla corrida: se acomoda sola
    const acomodar = () => setTimeout(() => { if (window.scrollY !== 0) window.scrollTo(0, 0) }, 120)
    document.addEventListener('focusout', acomodar)
    return () => document.removeEventListener('focusout', acomodar)
  }, [isMobile])
  // iPhone instalado como app (o en la app nativa): la barra de abajo queda pegada a la rayita negra de inicio de iOS.
  // Deslizar de lado ahí lo toma el sistema ("cambiar de app") y la barra parece pegarse. Se sube la barra para que
  // los botones queden FUERA de esa zona (ver .gm-ios-app en index.css).
  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    const comoApp = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches || !!window.Capacitor?.isNativePlatform?.()
    if (!ios || !comoApp) return undefined
    document.documentElement.classList.add('gm-ios-app')
    return () => document.documentElement.classList.remove('gm-ios-app')
  }, [])
  // Al cambiar de sección, la barra de abajo deja a la vista el botón activo (si no, quedaba escondido al costado)
  useEffect(() => {
    if (!isMobile) return
    const nav = document.querySelector('.gm-admin-nav')
    const el = nav?.querySelector('[data-activo="1"]')
    if (!nav || !el) return
    const izq = el.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft
    nav.scrollLeft = Math.max(0, izq - (nav.clientWidth - el.offsetWidth) / 2)
  }, [isMobile, location.pathname])
  // Sin sistema de roles cargado (tabla no creada), todo usuario del admin es admin
  const esAdmin = rol?.rol ? rol.rol === 'admin' : true
  const esOrganizador = rol?.rol === 'organizador'
  const MENU = MENU_COMPLETO.filter(m => (esAdmin || !m.soloAdmin) && !(esOrganizador && m.ocultoOrganizador))

  // Número rojo en DESBLOQUEOS: tarjetas desbloqueadas desde la última vez que se abrió esa pestaña, más los premios
  // que ya reclamaron y falta entregar. Se revisa al entrar y cada 2 minutos.
  const [pendTarjetas, setPendTarjetas] = useState(0)
  const esAdminReal = rol?.rol === 'admin'
  useEffect(() => {
    if (!esAdminReal) return undefined
    let vivo = true
    const revisar = async () => {
      let visto
      try { visto = Number(window.localStorage.getItem(CLAVE_VISTO_DESBLOQUEOS)) || 0 } catch { visto = 0 }
      // Solo un número (liviano): desbloqueos desde la última visita + premios reclamados sin entregar
      const { data, error } = await supabase.rpc('admin_desbloqueos_pendientes', { p_desde: new Date(visto).toISOString() })
      if (!vivo || error || typeof data !== 'number') return
      setPendTarjetas(data)
    }
    const t0 = setTimeout(revisar, 1500)
    const t = setInterval(revisar, 120000)
    window.addEventListener('gm-desbloqueos-visto', revisar)
    return () => { vivo = false; clearTimeout(t0); clearInterval(t); window.removeEventListener('gm-desbloqueos-visto', revisar) }
  }, [esAdminReal])
  // Portada del inicio en modo TOP 10: si la foto del Top 10 tiene más de 6 horas, se actualiza sola al abrir el panel
  // (solo el administrador puede guardarla; se baja el código aparte para no hacer más pesado el panel)
  useEffect(() => {
    if (!esAdminReal) return undefined
    const t = setTimeout(() => { import('../../lib/topMedia').then(m => m.actualizarTop10Portada()).catch(() => {}) }, 6000)
    return () => clearTimeout(t)
  }, [esAdminReal])
  const badgeDe = item => (item.ruta === '/admin/desbloqueos' ? pendTarjetas : 0)
  const Badge = ({ n }) => (n > 0 ? (
    <span style={{ position: 'absolute', top: 2, right: 6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: '#d93025', color: '#fff', fontSize: '.62rem', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', lineHeight: 1 }}>{n > 99 ? '99+' : n}</span>
  ) : null)

  async function handleLogout() {
    await supabase.auth.signOut()
    navigate('/login')
  }

  // Cambiar contraseña OBLIGATORIO, de pantalla completa — sale solo una
  // vez, justo después de que un admin le resetea la contraseña a alguien y
  // esa persona entra con la que le dieron. No hay botón para abrirlo a
  // voluntad en ningún otro momento (si alguien quiere cambiarla sin que se
  // la hayan reseteado, que escriba por WhatsApp). En cuanto la cambia acá,
  // no vuelve a salir nunca más.
  const [passActual1, setPassActual1] = useState('')
  const [passActual2, setPassActual2] = useState('')
  const [errorPass, setErrorPass]     = useState('')
  const [guardandoPass, setGuardandoPass] = useState(false)

  async function handleCambiarPassPropia() {
    if (!passActual1 || passActual1.length < 6) { setErrorPass('Mínimo 6 caracteres'); return }
    if (passActual1 !== passActual2) { setErrorPass('Las contraseñas no coinciden'); return }
    setGuardandoPass(true)
    setErrorPass('')
    const { error } = await supabase.auth.updateUser({ password: passActual1 })
    setGuardandoPass(false)
    if (error) { setErrorPass(errorAmigable(error, 'No se pudo cambiar la contraseña')); return }
    setPassActual1(''); setPassActual2('')
    notify('Contraseña actualizada ✓')
    // Se quita de una en la sesión (para que la pantalla desaparezca al
    // toque) y también en la base (para que no vuelva a salir en la
    // próxima entrada). Con supabaseSilent para no disparar "Cambios
    // guardados ✓" encima del aviso de arriba.
    setRol({ ...rol, debeCambiarPassword: false })
    if (user?.email) {
      supabaseSilent.from('roles_plataforma').update({ debe_cambiar_password: false }).eq('email', user.email.toLowerCase()).then(() => {}, () => {})
    }
  }

  // Pantalla completa, obligatoria — tapa TODO el panel (sidebar, menú,
  // Outlet) hasta que la persona ponga su propia contraseña. Sin botón de
  // "cancelar": no se puede seguir sin cambiarla.
  if (rol?.debeCambiarPassword) {
    return (
      <div style={{ minHeight: '100vh', background: '#f4f6f8', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ background: '#fff', borderRadius: '16px', padding: '32px', width: '100%', maxWidth: '400px', boxShadow: '0 4px 20px rgba(0,0,0,.08)' }}>
          <div style={{ textAlign: 'center', marginBottom: '22px' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '10px' }}>🔑</div>
            <div style={{ fontWeight: '700', color: '#202124', fontSize: '1.1rem', marginBottom: '8px' }}>Crea tu contraseña</div>
            <div style={{ fontSize: '.8rem', color: '#5f6368', lineHeight: 1.5 }}>
              Por seguridad, antes de seguir crea una contraseña que solo tú conozcas
            </div>
          </div>
          <input type="password" placeholder="Nueva contraseña" value={passActual1} onChange={e => setPassActual1(e.target.value)} autoFocus
            style={{ width: '100%', background: '#fff', border: '1.5px solid #dadce0', borderRadius: '10px', padding: '12px 14px', color: '#202124', fontSize: '.95rem', outline: 'none', boxSizing: 'border-box', marginBottom: '12px' }}/>
          <input type="password" placeholder="Repite la contraseña" value={passActual2} onChange={e => setPassActual2(e.target.value)}
            style={{ width: '100%', background: '#fff', border: '1.5px solid #dadce0', borderRadius: '10px', padding: '12px 14px', color: '#202124', fontSize: '.95rem', outline: 'none', boxSizing: 'border-box', marginBottom: '16px' }}/>
          {errorPass && <div style={{ background: '#fce8e6', border: '1px solid #fad2cf', borderRadius: '8px', padding: '10px 12px', fontSize: '.82rem', color: '#d93025', marginBottom: '16px' }}>{errorPass}</div>}
          <button onClick={handleCambiarPassPropia} disabled={guardandoPass}
            style={{ width: '100%', padding: '12px', background: guardandoPass ? '#dadce0' : '#1a73e8', border: 'none', borderRadius: '10px', cursor: guardandoPass ? 'not-allowed' : 'pointer', color: '#fff', fontWeight: '700', fontSize: '.95rem' }}>
            {guardandoPass ? 'Guardando...' : 'Guardar y entrar →'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={isMobile
      ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', flexDirection: 'column', background: '#f4f6f8', fontFamily: 'system-ui, sans-serif', overflow: 'hidden' }
      : { display: 'flex', minHeight: '100vh', background: '#f4f6f8', fontFamily: 'system-ui, sans-serif' }}>
      <ConfirmHost/>

      {/* Sidebar (solo escritorio) */}
      {!isMobile && (
        <div style={{ width: '92px', background: '#fff', borderRight: '1px solid #e8eaed', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '16px 0', position: 'fixed', top: 0, left: 0, bottom: 0, zIndex: 100, boxShadow: '2px 0 8px rgba(0,0,0,.06)' }}>
          {/* Logo */}
          <div onClick={() => navigate('/admin')} style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'linear-gradient(135deg, #1a73e8, #6c35de)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', marginBottom: '24px', flexShrink: 0 }}>
            <span style={{ color: '#fff', fontSize: '1rem', fontWeight: 'bold' }}>G</span>
          </div>

          {/* Menú */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', alignItems: 'center', overflowY: 'auto' }}>
            {MENU.map(item => {
              const active = location.pathname === item.ruta || location.pathname.startsWith(item.ruta + '/')
              return (
                <div key={item.ruta} onClick={() => navigate(item.ruta)} title={item.ayuda ? `${item.label} — ${item.ayuda}` : item.label}
                  style={{ position: 'relative', width: '84px', minHeight: '54px', borderRadius: '10px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3px', padding: '6px 2px', cursor: 'pointer', color: active ? '#1a73e8' : '#5f6368', background: active ? '#e8f0fe' : 'transparent', transition: 'background .15s' }}
                  onMouseEnter={e => { if (!active) e.currentTarget.style.background = '#f1f3f4' }}
                  onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>
                  <Badge n={badgeDe(item)}/>
                  {item.icon}
                  <span style={{ fontSize: item.label.length > 11 ? '.5rem' : '.58rem', fontWeight: active ? '700' : '500', letterSpacing: '.01em', textAlign: 'center', lineHeight: 1.15, maxWidth: '100%', whiteSpace: 'nowrap' }}>{item.label}</span>
                </div>
              )
            })}
          </div>

          {/* Logout */}
          <div style={{ marginTop: 'auto' }}>
            <div onClick={handleLogout} title="Cerrar sesión"
              style={{ width: '84px', minHeight: '54px', borderRadius: '10px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3px', cursor: 'pointer', color: '#d93025' }}
              onMouseEnter={e => e.currentTarget.style.background = '#fce8e6'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>🚪</span>
              <span style={{ fontSize: '.58rem', fontWeight: 500 }}>SALIR</span>
            </div>
          </div>
        </div>
      )}

      {/* Barra inferior (solo celular) */}
      {isMobile && (
        <div className="gm-admin-nav" style={{ order: 2, flexShrink: 0, zIndex: 100, background: '#fff', borderTop: '1px solid #e8eaed', boxShadow: '0 -2px 12px rgba(0,0,0,.08)', display: 'flex', overflowX: 'auto', overflowY: 'hidden', padding: '4px 4px calc(4px + env(safe-area-inset-bottom))' }}>
          {MENU.map(item => {
            const active = location.pathname === item.ruta || location.pathname.startsWith(item.ruta + '/')
            return (
              <div key={item.ruta} data-activo={active ? '1' : undefined} onClick={() => navigate(item.ruta)}
                style={{ position: 'relative', minWidth: '64px', flex: '1 0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px', padding: '7px 4px', borderRadius: '10px', cursor: 'pointer', color: active ? '#1a73e8' : '#5f6368', background: active ? '#e8f0fe' : 'transparent' }}>
                <Badge n={badgeDe(item)}/>
                {item.icon}
                <span style={{ fontSize: '.55rem', fontWeight: active ? '700' : '500', letterSpacing: '.02em' }}>{item.label}</span>
              </div>
            )
          })}
          <div onClick={handleLogout}
            style={{ minWidth: '56px', flex: '0 0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px', padding: '7px 4px', color: '#d93025' }}>
            <span style={{ fontSize: '1.05rem' }}>🚪</span>
            <span style={{ fontSize: '.55rem', fontWeight: '500' }}>SALIR</span>
          </div>
        </div>
      )}

      {/* Contenido */}
      <div style={{ marginLeft: isMobile ? 0 : '92px', flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, order: 1 }}>
        {/* Topbar */}
        <div className="gm-admin-top" style={{ height: '52px', background: '#fff', borderBottom: '1px solid #e8eaed', display: 'flex', alignItems: 'center', padding: isMobile ? '0 14px' : '0 24px', justifyContent: 'space-between', position: isMobile ? 'relative' : 'sticky', flexShrink: 0, top: 0, zIndex: 50 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            {isMobile && (
              <div onClick={() => navigate('/admin')} style={{ width: '30px', height: '30px', borderRadius: '8px', background: 'linear-gradient(135deg, #1a73e8, #6c35de)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}>
                <span style={{ color: '#fff', fontSize: '.85rem', fontWeight: 'bold' }}>G</span>
              </div>
            )}
            {(() => {
              const actual = MENU.find(m => location.pathname === m.ruta || location.pathname.startsWith(m.ruta + '/'))
              return (
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '.95rem', fontWeight: '600', color: '#202124', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.25 }}>{actual?.label || 'PANEL ADMIN'}</div>
                  {actual?.ayuda && <div style={{ fontSize: '.68rem', color: '#80868b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.2 }}>{actual.ayuda}</div>}
                </div>
              )
            })()}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
            <button onClick={() => navigate('/')}
              style={{ background: 'none', border: '1px solid #dadce0', borderRadius: '8px', padding: '6px 12px', cursor: 'pointer', color: '#5f6368', fontSize: '.8rem' }}>
              ← App
            </button>
            {!isMobile && (
              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'linear-gradient(135deg,#1a73e8,#6c35de)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '.75rem', fontWeight: 'bold' }}>
                A
              </div>
            )}
          </div>
        </div>

        {/* Página */}
        <div ref={scrollRef} data-admin-scroll style={{ flex: 1, minHeight: 0, padding: isMobile ? '14px 12px 24px' : '24px', overflowY: 'auto', minWidth: 0 }}>
          <Outlet />
        </div>
      </div>
      <ChatSoporte />
    </div>
  )
}
