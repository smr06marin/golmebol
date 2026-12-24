import { useEffect, useRef, useState, lazy, Suspense, Component } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { supabase, supabaseSilent } from './lib/supabase'
import { useAuthStore } from './store/authStore'
import { useVersionCheck } from './hooks/useVersionCheck'
import GlobalToast from './components/GlobalToast'
import SessionGuard from './components/SessionGuard'
import CierreAutomaticoGlobal from './components/CierreAutomaticoGlobal'
import InstalarApp from './components/InstalarApp'
// import MarcaGolmebol from './components/MarcaGolmebol' // desactivada por ahora
import ChatPublico from './components/ChatPublico'
import EscuelaBottomNav from './components/EscuelaBottomNav'
import DominioPersonalizadoGate from './components/DominioPersonalizadoGate'
import { PantallaCargando } from './components/PantallaCargando'

// Carga diferida por página: el celular solo descarga el código de la página que visita
const LoginPage               = lazy(() => import('./pages/LoginPage'))
const PlayerLoginPage         = lazy(() => import('./pages/PlayerLoginPage'))
const RecordsPage             = lazy(() => import('./pages/RecordsPage'))
const LandingPage             = lazy(() => import('./pages/LandingPage'))
const PlayerHomePage          = lazy(() => import('./pages/PlayerHomePage'))
const AdminLayout             = lazy(() => import('./pages/admin/AdminLayout'))
const AdminDashboard          = lazy(() => import('./pages/admin/AdminDashboard'))
const AdminTorneosPage        = lazy(() => import('./pages/admin/AdminTorneosPage'))
const AdminCobrosCanchaPage   = lazy(() => import('./pages/admin/AdminCobrosCanchaPage'))
const AdminEquiposPage        = lazy(() => import('./pages/admin/AdminEquiposPage'))
const AdminJugadoresPage      = lazy(() => import('./pages/admin/AdminJugadoresPage'))
const AdminJugadorDetallePage = lazy(() => import('./pages/admin/AdminJugadorDetallePage'))
const AdminSponsorsPage       = lazy(() => import('./pages/admin/AdminSponsorsPage'))
const AdminPatrocinadoresPage = lazy(() => import('./pages/admin/AdminPatrocinadoresPage'))
const AdminEquipoDetallePage  = lazy(() => import('./pages/admin/AdminEquipoDetallePage'))
const EquipoHistorialPage     = lazy(() => import('./pages/EquipoHistorialPage'))
const EquipoPublicoPage       = lazy(() => import('./pages/EquipoPublicoPage'))
const JugadorPublicoPage      = lazy(() => import('./pages/JugadorPublicoPage'))
const AdminTorneoDetallePage  = lazy(() => import('./pages/admin/AdminTorneoDetallePage'))
const AdminTarjetasPage       = lazy(() => import('./pages/admin/AdminTarjetasPage'))
const AdminDesbloqueosTarjetasPage = lazy(() => import('./pages/admin/AdminDesbloqueosTarjetasPage'))
const AdminSuspensionesPage   = lazy(() => import('./pages/admin/AdminSuspensionesPage'))
const AdminNoticiasPage       = lazy(() => import('./pages/admin/AdminNoticiasPage'))
const AdminRecordsPage        = lazy(() => import('./pages/admin/AdminRecordsPage'))
const AdminArbitrosPage       = lazy(() => import('./pages/admin/AdminArbitrosPage'))
const AdminEscuelasPage       = lazy(() => import('./pages/admin/AdminEscuelasPage'))
const AdminUsuariosPage       = lazy(() => import('./pages/admin/AdminUsuariosPage'))
const AdminPredixPage         = lazy(() => import('./pages/admin/AdminPredixPage'))
const PlayerTorneoPage        = lazy(() => import('./pages/PlayerTorneoPage'))
import { PREDIX_ACTIVO } from './lib/funcionesActivas'
import { portalConocido, marcarPortal, olvidarPortal, olvidarPerfilGuardado } from './lib/perfilPrevio'
const PlayerApuestasPage      = lazy(() => import('./pages/PlayerApuestasPage'))
const PollaPage               = lazy(() => import('./pages/PollaPage'))
const PlayerNoticiasPage      = lazy(() => import('./pages/PlayerNoticiasPage'))
const PlayerHistorialPage     = lazy(() => import('./pages/PlayerHistorialPage'))
const TorneoPublicoPage       = lazy(() => import('./pages/TorneoPublicoPage'))
const OrganizadorVitrinaPage  = lazy(() => import('./pages/OrganizadorVitrinaPage'))
const AdminPerfilOrganizadorPage = lazy(() => import('./pages/admin/AdminPerfilOrganizadorPage'))
const RegistroEquipoPage      = lazy(() => import('./pages/RegistroEquipoPage'))
const PlanillarLinkPage       = lazy(() => import('./pages/PlanillarLinkPage'))
const RelojLinkPage           = lazy(() => import('./pages/RelojLinkPage'))
const DeudoresTarjetasLinkPage = lazy(() => import('./pages/DeudoresTarjetasLinkPage'))
const FinanzasEquiposLinkPage = lazy(() => import('./pages/FinanzasEquiposLinkPage'))
const EnVivoControlLinkPage   = lazy(() => import('./pages/EnVivoControlLinkPage'))
const OverlayEnVivoPage        = lazy(() => import('./pages/OverlayEnVivoPage'))
const CamaraMarcadorPage       = lazy(() => import('./pages/CamaraMarcadorPage'))
const TestTarjetas            = lazy(() => import('./pages/TestTarjetas')) // TEMPORAL
const ArbitroHomePage         = lazy(() => import('./pages/ArbitroHomePage'))
const ArbitroLiderPage        = lazy(() => import('./pages/ArbitroLiderPage'))
const ArbitroPerfilPage       = lazy(() => import('./pages/ArbitroPerfilPage'))
const ArbitroRankingPage      = lazy(() => import('./pages/ArbitroRankingPage'))
const EncuestaArbitrosPage    = lazy(() => import('./pages/EncuestaArbitrosPage'))
const EscuelaHomePage         = lazy(() => import('./pages/EscuelaHomePage'))
const EscuelaJugadoresPage    = lazy(() => import('./pages/EscuelaJugadoresPage'))
const EscuelaProfesoresPage   = lazy(() => import('./pages/EscuelaProfesoresPage'))
const EscuelaProfesorDetallePage = lazy(() => import('./pages/EscuelaProfesorDetallePage'))
const EscuelaPartidoPage      = lazy(() => import('./pages/EscuelaPartidoPage'))
const EscuelaJugadorDetallePage = lazy(() => import('./pages/EscuelaJugadorDetallePage'))
const RegistroEscuelaPage     = lazy(() => import('./pages/RegistroEscuelaPage'))
const AcudientePage           = lazy(() => import('./pages/AcudientePage'))
const MiTarjetaEscuelaPage    = lazy(() => import('./pages/MiTarjetaEscuelaPage'))
const EscuelaHistoriaPage     = lazy(() => import('./pages/EscuelaHistoriaPage'))
const EscuelaTorneosPage        = lazy(() => import('./pages/EscuelaTorneosPage'))
const EscuelaTorneoDetallePage  = lazy(() => import('./pages/EscuelaTorneoDetallePage'))
const EscuelaAsistenciaPage     = lazy(() => import('./pages/EscuelaAsistenciaPage'))
const EscuelaMensualidadesPage  = lazy(() => import('./pages/EscuelaMensualidadesPage'))
const EscuelaRankingsPage       = lazy(() => import('./pages/EscuelaRankingsPage'))

// Escenarios Deportivos (tienda + canchas)
const AdminEscenariosPage         = lazy(() => import('./pages/admin/AdminEscenariosPage'))
const AdminConfigSitioPage        = lazy(() => import('./pages/admin/AdminConfigSitioPage'))
const EscenarioHomePage           = lazy(() => import('./pages/EscenarioHomePage'))
const EscenarioDashboardPage      = lazy(() => import('./pages/EscenarioDashboardPage'))
const EscenarioCanchasPage        = lazy(() => import('./pages/EscenarioCanchasPage'))
const EscenarioAdminReservasPage  = lazy(() => import('./pages/EscenarioAdminReservasPage'))
const EscenarioReservasFijasPage  = lazy(() => import('./pages/EscenarioReservasFijasPage'))
const EscenarioVentasPage         = lazy(() => import('./pages/EscenarioVentasPage'))
const EscenarioPedidoPage         = lazy(() => import('./pages/EscenarioPedidoPage'))
const EscenarioInventarioPage     = lazy(() => import('./pages/EscenarioInventarioPage'))
const EscenarioComprasPage        = lazy(() => import('./pages/EscenarioComprasPage'))
const EscenarioGastosPage         = lazy(() => import('./pages/EscenarioGastosPage'))
const EscenarioCierrePage         = lazy(() => import('./pages/EscenarioCierrePage'))
const EscenarioReportesPage       = lazy(() => import('./pages/EscenarioReportesPage'))
const EscenarioActividadPage      = lazy(() => import('./pages/EscenarioActividadPage'))
const EscenarioConfigPage         = lazy(() => import('./pages/EscenarioConfigPage'))
const ReservarEscenarioPage       = lazy(() => import('./pages/ReservarEscenarioPage'))
const EscenarioWebPage           = lazy(() => import('./pages/EscenarioWebPage'))
const PrestamosPage             = lazy(() => import('./pages/PrestamosPage'))
const EscenariosPublicoPage       = lazy(() => import('./pages/EscenariosPublicoPage'))
const PedirEscenarioPage          = lazy(() => import('./pages/PedirEscenarioPage'))

// Correos que siempre son admin (respaldo por si la tabla de roles falla)
const ADMINS_PRINCIPALES = ['golmebol@gmail.com', 'smr06marin@gmail.com']

// Fuerza que el navegador pida la página de nuevo AL SERVIDOR, ignorando
// cualquier copia que tenga guardada. Antes, para recuperarse de un deploy
// viejo, se usaba solo window.location.reload() — pero en el navegador
// normal de algunos celulares/PCs (no en modo incógnito, que no tiene nada
// guardado todavía) el caché del navegador seguía entregando la página
// vieja incluso después de "recargar", así que la persona volvía a ver el
// mismo error una y otra vez sin saber por qué (ni cómo arreglarlo). Al
// agregar un parámetro único a la URL, el navegador lo trata como una
// dirección distinta a la que tiene guardada y SÍ va a buscar la versión
// nueva al servidor, sin que la persona tenga que saber qué es un caché.
function recargarSinCache() {
  try {
    const url = new URL(window.location.href)
    url.searchParams.set('_v', Date.now().toString())
    window.location.replace(url.toString())
  } catch {
    window.location.reload()
  }
}

// Si tras un deploy el navegador tiene una versión vieja y un módulo diferido ya
// no existe (chunk 404), recargamos una vez para traer la versión nueva.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    if (!sessionStorage.getItem('golmebol_chunk_reload')) {
      sessionStorage.setItem('golmebol_chunk_reload', '1')
      recargarSinCache()
    }
  })
}

// Si algo revienta en cualquier página, en vez de quedar la pantalla en negro
// (o en blanco) se muestra un mensaje con botón para recargar. Clave en
// celulares donde no se puede abrir la consola para ver el error.
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) {
    // Después de cada actualización de Golmebol, quien ya tenía la página
    // abierta puede quedar con el navegador buscando un archivo .js viejo
    // que el deploy nuevo ya renombró ("Failed to fetch dynamically imported
    // module"). En vez de mostrarle la pantalla de error, se recarga sola
    // una vez (el sessionStorage evita quedar en bucle si el error es otro).
    const msg = String(error?.message || error || '')
    const esChunkViejo = /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically imported module/i.test(msg)
    if (esChunkViejo && !sessionStorage.getItem('golmebol_reload_chunk')) {
      sessionStorage.setItem('golmebol_reload_chunk', '1')
      recargarSinCache()
    }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ minHeight: '100vh', background: '#f4f6f8', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '16px', padding: '32px', textAlign: 'center', maxWidth: '380px', boxShadow: '0 4px 20px rgba(0,0,0,.08)' }}>
          <div style={{ fontSize: '2.2rem', marginBottom: '10px' }}>😵</div>
          <div style={{ fontWeight: '700', color: '#202124', fontSize: '1rem', marginBottom: '8px' }}>Algo salió mal</div>
          <div style={{ fontSize: '.78rem', color: '#5f6368', marginBottom: '8px' }}>Recarga la página para continuar. Si sigue pasando, avísanos por el chat de ayuda.</div>
          <div style={{ fontSize: '.65rem', color: '#9aa0a6', marginBottom: '18px', wordBreak: 'break-word' }}>{String(this.state.error?.message || this.state.error)}</div>
          <button onClick={() => recargarSinCache()}
            style={{ width: '100%', padding: '12px', background: '#1a73e8', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontWeight: '700', fontSize: '.9rem' }}>
            🔄 Recargar
          </button>
        </div>
      </div>
    )
  }
}

function ProtectedRoute({ children }) {
  const { user, loading, rol, rolCargado } = useAuthStore()
  if (loading) return <PantallaCargando/>
  if (!user) return <Navigate to="/login" replace/>
  if (!rolCargado) return <PantallaCargando/>
  // Cuenta sin rol de administración: mostrar con qué correo entró y a dónde puede ir
  if (rol?.rol && rol.rol !== 'admin' && rol.rol !== 'organizador') return <Navigate to="/jugador" replace/>
  if (!rol?.rol) return (
    <div style={{ minHeight: '100vh', background: '#f4f6f8', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: '16px', padding: '36px', textAlign: 'center', maxWidth: '400px', boxShadow: '0 4px 20px rgba(0,0,0,.08)' }}>
        <div style={{ fontSize: '2.2rem', marginBottom: '10px' }}>🔒</div>
        <div style={{ fontWeight: '700', color: '#202124', fontSize: '1.05rem', marginBottom: '6px' }}>Esta cuenta no tiene permisos de administración</div>
        <div style={{ fontSize: '.82rem', color: '#5f6368', marginBottom: '4px' }}>Entraste con:</div>
        <div style={{ fontSize: '.9rem', fontWeight: '700', color: '#1a73e8', marginBottom: '16px' }}>{user.email}</div>
        <div style={{ fontSize: '.75rem', color: '#9aa0a6', marginBottom: '20px' }}>Si deberías tener acceso, pide al administrador que agregue este correo en la sección Usuarios.</div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={() => { window.location.href = '/jugador' }}
            style={{ flex: 1, padding: '11px', background: '#1a73e8', border: 'none', borderRadius: '10px', cursor: 'pointer', color: '#fff', fontSize: '.85rem', fontWeight: '600' }}>
            Ir al portal jugador
          </button>
          <button onClick={async () => { await supabase.auth.signOut(); window.location.href = '/login' }}
            style={{ flex: 1, padding: '11px', background: '#fff', border: '1px solid #dadce0', borderRadius: '10px', cursor: 'pointer', color: '#5f6368', fontSize: '.85rem' }}>
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  )
  return children
}

function PlayerRoute({ children }) {
  const { user, loading } = useAuthStore()
  if (loading) return <PantallaCargando/>
  if (!user) return <Navigate to="/jugador/login" replace/>
  return children
}

// Solo deja pasar cuentas que son árbitro (rol='arbitro', es_arbitro o
// es_arbitro_lider) — un jugador sin ese rol nunca debe poder ver el portal
// de árbitros aunque escriba la URL a mano.
function ArbitroRoute({ children }) {
  const { user, loading } = useAuthStore()
  const [estado, setEstado] = useState('cargando') // cargando | ok | no_arbitro | sin_perfil
  // Si en este mismo teléfono ya se comprobó que esta cuenta es de árbitro, la pantalla se muestra DE UNA
  // (sin esperar la consulta) y la comprobación sigue por detrás: si resultara que ya no lo es, lo saca.
  // Antes cada entrada esperaba una consulta completa a la base solo para decidir si mostrar la página.
  const conocido = !!user && portalConocido(user.id, 'arbitro')

  useEffect(() => {
    if (loading) return
    if (!user) { setEstado('sin_perfil'); return }
    let cancelado = false
    supabase.from('players').select('rol, es_arbitro, es_arbitro_lider').eq('user_id', user.id).maybeSingle()
      .then(({ data: p }) => {
        if (cancelado) return
        if (!p) setEstado('sin_perfil')
        else if (p.rol === 'arbitro' || p.es_arbitro || p.es_arbitro_lider) {
          marcarPortal(user.id, 'arbitro')
          setEstado('ok')
        } else {
          olvidarPortal(user.id, 'arbitro')
          setEstado('no_arbitro')
        }
      })
    return () => { cancelado = true }
  }, [loading, user])

  if (estado === 'sin_perfil')  return <Navigate to="/jugador/login" replace/>
  if (estado === 'no_arbitro')  return <Navigate to="/jugador" replace/>
  if (!conocido && (loading || estado === 'cargando')) return <PantallaCargando/>
  return children
}

// Igual que ArbitroRoute pero para el portal de escuelas: solo deja pasar
// cuentas marcadas como profesor (rol='profesor', es_profesor o
// es_profesor_coordinador).
function EscuelaRoute({ children }) {
  const { user, loading } = useAuthStore()
  const [estado, setEstado] = useState('cargando') // cargando | ok | no_profesor | sin_perfil
  // Si ya se comprobó que esta cuenta es de escuela, la pantalla se abre DE UNA y la comprobación sigue por detrás.
  const conocido = !!user && portalConocido(user.id, 'escuela')

  useEffect(() => {
    if (loading) return
    if (!user) { setEstado('sin_perfil'); return }
    let cancelado = false
    supabase.from('players').select('rol, es_profesor, es_profesor_coordinador').eq('user_id', user.id).maybeSingle()
      .then(({ data: p, error }) => {
        if (cancelado) return
        if (!p && error && conocido) return // falla de conexión: no se saca a quien ya estaba adentro
        if (!p) { olvidarPortal(user.id, 'escuela'); setEstado('sin_perfil') }
        else if (p.rol === 'profesor' || p.es_profesor || p.es_profesor_coordinador) { marcarPortal(user.id, 'escuela'); setEstado('ok') }
        else { olvidarPortal(user.id, 'escuela'); setEstado('no_profesor') }
      })
    return () => { cancelado = true }
  }, [loading, user])

  if (!conocido && (loading || estado === 'cargando')) return <PantallaCargando/>
  if (estado === 'sin_perfil')  return <Navigate to="/jugador/login" replace/>
  if (estado === 'no_profesor') return <Navigate to="/jugador" replace/>
  // La barra de abajo (con el balón que vuelve al panel de /escuela) va en
  // todas las páginas del portal de escuela — se agrega acá una sola vez en
  // vez de repetirla en cada página.
  return (
    <div style={{ paddingBottom: '58px' }}>
      {children}
      <EscuelaBottomNav/>
    </div>
  )
}

// Igual que EscuelaRoute pero para el portal de Escenarios Deportivos: solo
// deja pasar cuentas marcadas como encargado de un escenario.
function EscenarioRoute({ children }) {
  const { user, loading } = useAuthStore()
  const [estado, setEstado] = useState('cargando') // cargando | ok | no_encargado | sin_perfil
  const conocido = !!user && portalConocido(user.id, 'escenario') // ya comprobado: se abre de una

  useEffect(() => {
    if (loading) return
    if (!user) { setEstado('sin_perfil'); return }
    let cancelado = false
    supabase.from('players').select('es_encargado_escenario').eq('user_id', user.id).maybeSingle()
      .then(({ data: p, error }) => {
        if (cancelado) return
        if (!p && error && conocido) return // falla de conexión: no se saca a quien ya estaba adentro
        if (!p) { olvidarPortal(user.id, 'escenario'); setEstado('sin_perfil') }
        else if (p.es_encargado_escenario) { marcarPortal(user.id, 'escenario'); setEstado('ok') }
        else { olvidarPortal(user.id, 'escenario'); setEstado('no_encargado') }
      })
    return () => { cancelado = true }
  }, [loading, user])

  if (!conocido && (loading || estado === 'cargando')) return <PantallaCargando/>
  if (estado === 'sin_perfil')   return <Navigate to="/jugador/login" replace/>
  if (estado === 'no_encargado') return <Navigate to="/jugador" replace/>
  return children
}

// Portal del acudiente (padre/madre de un jugador de escuela): solo deja
// pasar cuentas marcadas con es_acudiente.
function AcudienteRoute({ children }) {
  const { user, loading } = useAuthStore()
  const [estado, setEstado] = useState('cargando') // cargando | ok | no_acudiente | sin_perfil
  const conocido = !!user && portalConocido(user.id, 'acudiente') // ya comprobado: se abre de una

  useEffect(() => {
    if (loading) return
    if (!user) { setEstado('sin_perfil'); return }
    let cancelado = false
    supabase.from('players').select('es_acudiente').eq('user_id', user.id).maybeSingle()
      .then(({ data: p, error }) => {
        if (cancelado) return
        if (!p && error && conocido) return // falla de conexión: no se saca a quien ya estaba adentro
        if (!p) { olvidarPortal(user.id, 'acudiente'); setEstado('sin_perfil') }
        else if (p.es_acudiente) { marcarPortal(user.id, 'acudiente'); setEstado('ok') }
        else { olvidarPortal(user.id, 'acudiente'); setEstado('no_acudiente') }
      })
    return () => { cancelado = true }
  }, [loading, user])

  if (!conocido && (loading || estado === 'cargando')) return <PantallaCargando/>
  if (estado === 'sin_perfil')    return <Navigate to="/jugador/login" replace/>
  if (estado === 'no_acudiente')  return <Navigate to="/jugador" replace/>
  return children
}

// Pregunta confirmación antes de salir de Golmebol con el botón "atrás" del
// celular/navegador, para evitar salidas accidentales que obligan a volver a
// iniciar sesión. Solo interrumpe cuando ese "atrás" realmente sacaría de la
// app — la navegación normal entre páginas internas no se ve afectada.
function useConfirmarSalida() {
  useEffect(() => {
    const MARCA = 'golmebolGuard'
    if (!(window.history.state && window.history.state[MARCA])) {
      window.history.pushState({ [MARCA]: true }, '', window.location.href)
    }
    function onPopState(e) {
      if (!(e.state && e.state[MARCA])) return // navegación normal dentro de la app: no hacer nada
      const salir = window.confirm('¿Seguro que quieres salir de Golmebol?')
      if (salir) {
        window.removeEventListener('popstate', onPopState)
        window.history.back()
      } else {
        window.history.pushState({ [MARCA]: true }, '', window.location.href)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
}

export default function App() {
  const { setUser, setLoading, setRol, empezarCargaRol, user } = useAuthStore()
  useConfirmarSalida()
  const { hayNueva: hayVersionNueva, segundos: segundosActualizar, posponer: posponerActualizacion } = useVersionCheck()
  // Cuando un organizador/admin toca el link de "recuperar contraseña" que le
  // llega por correo, Supabase arma sola una sesión temporal y dispara este
  // evento — hay que detectarlo para mostrarle el formulario de "crea tu
  // nueva contraseña" en /login EN VEZ de mandarlo derecho al panel (que es
  // lo que pasaría igual, porque esa sesión también cuenta como "ya logueado").
  const [enRecuperacion, setEnRecuperacion] = useState(false)
  const ultimoUserIdRef = useRef(null) // id de la persona con sesión (para no reprocesar la misma)

  async function cargarRol(u) {
    if (!u?.email) { setRol(null); return }
    const email = u.email.toLowerCase()
    // ENTRADA RÁPIDA: el rol de esta cuenta se recuerda en este teléfono/computador. Si ya está, el panel se abre de
    // una y el rol se vuelve a confirmar por detrás (si cambió, se actualiza solo). Los correos de admin principal
    // entran como admin sin esperar. Es solo la pantalla: los permisos de verdad los pone la base de datos.
    const claveRol = `gm_rol_${u.id}`
    let recordado = null
    try { recordado = JSON.parse(localStorage.getItem(claveRol) || 'null') } catch { recordado = null }
    if (recordado?.rol) setRol(recordado)
    else if (ADMINS_PRINCIPALES.includes(email)) setRol({ rol: 'admin' })
    else empezarCargaRol() // sin rol recordado: espera la consulta
    const fijarRol = r => {
      setRol(r)
      try { if (r?.rol) localStorage.setItem(claveRol, JSON.stringify(r)); else localStorage.removeItem(claveRol) } catch { /* sin almacenamiento: no pasa nada */ }
    }
    try {
      // debe_cambiar_password: lo prende un admin cuando le resetea la
      // contraseña a alguien desde "Usuarios y permisos" (ver
      // migracion_debe_cambiar_password.sql) — si falta esa migración, se
      // reintenta sin esa columna para que el login no se rompa por esto.
      let { data, error } = await supabase.from('roles_plataforma')
        .select('rol, plan, activo, debe_cambiar_password').eq('email', email).maybeSingle()
      if (error && (error.message || '').includes('debe_cambiar_password')) {
        ;({ data, error } = await supabase.from('roles_plataforma')
          .select('rol, plan, activo').eq('email', email).maybeSingle())
      }
      if (error) throw error
      if (data && data.activo !== false) {
        fijarRol({ rol: data.rol, plan: data.plan, debeCambiarPassword: !!data.debe_cambiar_password })
        // Vincular la cuenta al rol (para que el admin vea de quién es cada torneo)
        // — con el cliente silencioso: esto corre solo en cada sesión, no es
        // una acción de la persona, no debe salir el aviso de "cambios guardados".
        supabaseSilent.from('roles_plataforma').update({ user_id: u.id }).eq('email', email).then(() => {}, () => {})
      }
      else if (ADMINS_PRINCIPALES.includes(email)) fijarRol({ rol: 'admin' })
      else fijarRol({ rol: null })
    } catch {
      // Tabla de roles aún no creada: comportamiento clásico (todo usuario logueado es admin)
      if (!recordado?.rol) setRol({ rol: 'admin' })
    }
  }

  useEffect(() => {
    // OJO: si esto se limpia de una (al montar), y la recarga automática del
    // ErrorBoundary cae otra vez en el mismo chunk roto, este efecto borra
    // la bandera ANTES de que se detecte el error de nuevo — y arma un
    // parpadeo infinito de recargas. Por eso se espera unos segundos: recién
    // ahí se confirma que la app quedó realmente arriba (no se cayó de
    // nuevo), y se limpia para que un futuro deploy pueda volver a disparar
    // la recarga sola.
    const t = setTimeout(() => {
      try {
        sessionStorage.removeItem('golmebol_reload_chunk')
        // Mismo motivo: solo se limpia la bandera del "watchdog" de
        // index.html (ver ahí) una vez que la app ya se ve arriba de verdad.
        sessionStorage.removeItem('golmebol_watchdog_reload')
      } catch {}
    }, 6000)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    // Si ya había una sesión guardada en este celular, NO asumimos "sin
    // sesión" solo porque getSession() tarde en resolver — por ejemplo justo
    // al volver de otra app (WhatsApp) con la red reconectando. Antes, un
    // timeout fijo de 2s forzaba loading=false con user=null en ese momento,
    // lo que hacía que las rutas protegidas expulsaran al usuario a
    // login/dashboard y perdiera la página (y los datos) en la que estaba.
    // Si nunca hubo sesión guardada, no hay nada que perder y sí conviene
    // liberar la pantalla rápido.
    let haySesionGuardada = false
    try { haySesionGuardada = Object.keys(localStorage).some(k => k.startsWith('sb-') && k.includes('-auth-token')) } catch {}

    const timeout = setTimeout(() => setLoading(false), haySesionGuardada ? 8000 : 2000)
    // OJO (por qué esto es así): Supabase vuelve a avisar "hay sesión"
    // (SIGNED_IN / TOKEN_REFRESHED) cada vez que se regresa a la pestaña —
    // por ejemplo al volver de WhatsApp. Antes, cada aviso reiniciaba la
    // carga del rol y ProtectedRoute mostraba "Cargando…" un instante, lo que
    // DESMONTABA toda la pantalla y borraba lo que la persona estaba
    // escribiendo. Ahora, si es la MISMA persona, no se toca nada: ni el
    // usuario, ni el rol, ni la pantalla.
    function aplicarSesion(session) {
      const u = session?.user ?? null
      const id = u?.id ?? null
      if (id !== null && id === ultimoUserIdRef.current && useAuthStore.getState().user?.id === id) { setLoading(false); return }
      if (id === null && ultimoUserIdRef.current !== null) { import('./lib/borradorFormularios').then(m => m.olvidarBorradores()).catch(() => {}); olvidarPerfilGuardado() } // cerró sesión: no dejar borradores ni copias en el celular
      ultimoUserIdRef.current = id
      setUser(u)
      setLoading(false)
      cargarRol(u)
    }
    supabase.auth.getSession().then(({ data: { session } }) => {
      clearTimeout(timeout)
      aplicarSesion(session)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setEnRecuperacion(true)
      aplicarSesion(session)
    })
    return () => { subscription.unsubscribe(); clearTimeout(timeout) }
  }, [])

  return (
    <ErrorBoundary>
    <GlobalToast/>
    {hayVersionNueva && (
      <div className="gm-banner-version" onClick={() => recargarSinCache()}
        style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 99999, background: '#1a73e8', color: '#fff', textAlign: 'center', padding: '10px 16px', fontSize: '.85rem', fontWeight: '700', cursor: 'pointer', fontFamily: 'system-ui, sans-serif', boxShadow: '0 2px 10px rgba(0,0,0,.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <span>{segundosActualizar !== null ? `🔄 Hay una versión nueva de Golmebol — actualizando en ${segundosActualizar} s…` : '🔄 Hay una versión nueva de Golmebol — toca para actualizar'}</span>
        {segundosActualizar !== null && (
          <button onClick={e => { e.stopPropagation(); posponerActualizacion() }}
            style={{ background: 'rgba(255,255,255,.2)', border: '1px solid rgba(255,255,255,.55)', color: '#fff', borderRadius: '8px', padding: '4px 12px', fontSize: '.78rem', fontWeight: '700', cursor: 'pointer' }}>
            Después
          </button>
        )}
      </div>
    )}
    <DominioPersonalizadoGate>
    <BrowserRouter>
      <SessionGuard/>
      <CierreAutomaticoGlobal/>
      <InstalarApp/>
      {/* <MarcaGolmebol conInicio/> */}
      <Suspense fallback={<PantallaCargando/>}>
        <Routes>

          {/* Inicio público */}
          <Route path="/" element={<LandingPage key="inicio" />} />
          <Route path="/torneos" element={<LandingPage key="torneos" modo="torneos" />} />
          <Route path="/records" element={<RecordsPage />} />
          {/* Perfiles públicos (sin login): equipo y jugador */}
          <Route path="/e/:id" element={<EquipoPublicoPage />} />
          <Route path="/j/:id" element={<JugadorPublicoPage />} />
          <Route path="/test-tarjetas" element={<TestTarjetas/>}/>

          {/* Login admin */}
          <Route path="/login" element={(user && !enRecuperacion) ? <Navigate to="/admin" replace/> : <LoginPage enRecuperacion={enRecuperacion} onRecuperada={() => setEnRecuperacion(false)}/>}/>

          {/* Panel Admin */}
          <Route path="/admin" element={<ProtectedRoute><AdminLayout/></ProtectedRoute>}>
            <Route index                element={<AdminDashboard/>}/>
            <Route path="torneos"       element={<AdminTorneosPage/>}/>
            <Route path="torneos/:id"   element={<AdminTorneoDetallePage/>}/>
            <Route path="equipos"       element={<AdminEquiposPage/>}/>
            <Route path="equipos/:id"   element={<AdminEquipoDetallePage/>}/>
            <Route path="jugadores"     element={<AdminJugadoresPage/>}/>
            <Route path="jugadores/:id" element={<AdminJugadorDetallePage/>}/>
            <Route path="calendario"    element={<Navigate to="/admin/torneos" replace/>}/>
            <Route path="sponsors"      element={<AdminSponsorsPage/>}/>
            <Route path="tarjetas"      element={<AdminTarjetasPage/>}/>
            <Route path="desbloqueos"   element={<AdminDesbloqueosTarjetasPage/>}/>
            <Route path="suspensiones"  element={<AdminSuspensionesPage/>}/>
            <Route path="cobros"        element={<AdminCobrosCanchaPage/>}/>
            <Route path="noticias"      element={<AdminNoticiasPage/>}/>
            <Route path="records"       element={<AdminRecordsPage/>}/>
            <Route path="arbitros"      element={<AdminArbitrosPage/>}/>
            <Route path="escuelas"      element={<AdminEscuelasPage/>}/>
            <Route path="escenarios"    element={<AdminEscenariosPage/>}/>
            <Route path="config-sitio"  element={<AdminConfigSitioPage/>}/>
            <Route path="patrocinadores" element={<AdminPatrocinadoresPage/>}/>
            <Route path="perfil-organizador" element={<AdminPerfilOrganizadorPage/>}/>
            <Route path="usuarios"      element={<AdminUsuariosPage/>}/>
            <Route path="predix"        element={<AdminPredixPage/>}/>
          </Route>

          {/* Página pública de torneo — sin login */}
          <Route path="/t/:id" element={<TorneoPublicoPage/>}/>
          {/* Vitrina pública de un organizador (todos sus torneos) — sin login */}
          <Route path="/organizador/:organizadorId" element={<OrganizadorVitrinaPage/>}/>
          {/* Registro público de jugadores por equipo */}
          <Route path="/registro/equipo/:token/:tournamentId" element={<RegistroEquipoPage/>}/>
          {/* Registro público de jugadores de escuela (acudiente) */}
          <Route path="/registro/escuela/:escuelaId" element={<RegistroEscuelaPage/>}/>
          {/* Link temporal (24h) para que un árbitro sin cuenta planille un
              partido puntual — sin login */}
          <Route path="/planillar/:token" element={<PlanillarLinkPage/>}/>
          <Route path="/reloj/:token" element={<RelojLinkPage/>}/>
          {/* Link fijo por torneo (no vence) para ver deudores de tarjetas,
              filtrar por equipo y registrar sus pagos — sin login */}
          <Route path="/deudores-tarjetas/:token" element={<DeudoresTarjetasLinkPage/>}/>
          <Route path="/finanzas/:token" element={<FinanzasEquiposLinkPage/>}/>
          {/* Panel de control en vivo por link — para manejar la transmisión
              (repetición, cámara lenta, tabla/goles/jugadores, patrocinador)
              desde otro celular, sin iniciar sesión. El token se genera por
              transmisión desde /admin/config-sitio. */}
          <Route path="/en-vivo-control/:token" element={<EnVivoControlLinkPage/>}/>
          {/* Overlay transparente para OBS (Fuente de navegador): solo los gráficos de la transmisión */}
          <Route path="/overlay/:streamId" element={<OverlayEnVivoPage/>}/>
          {/* Cámara del celular + marcador encima, para transmitir en TikTok compartiendo pantalla (sin clave) */}
          <Route path="/camara/:streamId" element={<CamaraMarcadorPage/>}/>
          {/* Listado público de escenarios (antes la landing solo llevaba al
              primer escenario que trajera la consulta, así que con más de
              uno creado los demás no se veían) */}
          <Route path="/escenarios" element={<EscenariosPublicoPage/>}/>
          {/* Reserva pública de cancha — sin login */}
          <Route path="/reservar/:escenarioId" element={<ReservarEscenarioPage/>}/>
          {/* Web pública del Complejo Deportivo El Gol (reservas, horarios y flyer para redes) */}
          <Route path="/elgol" element={<EscenarioWebPage escenarioId="9ef33892-9997-4830-94fc-49f2d246dd75" slugWeb="elgol" logoUrl="/escenarios/elgol-logo.webp"/>}/>
          <Route path="/lorena" element={<Navigate to="/jugador/prestamos" replace/>}/>
          <Route path="/pedir/:escenarioId" element={<PedirEscenarioPage/>}/>

          {/* Equipo detalle — accesible por admin Y jugador */}
          <Route path="/equipos/:id" element={<PlayerRoute><EquipoHistorialPage/></PlayerRoute>}/>

          {/* Portal jugador */}
          <Route path="/jugador/login"      element={<PlayerLoginPage/>}/>
          <Route path="/polla"              element={<PollaPage/>}/>
          <Route path="/jugador"            element={<PlayerRoute><PlayerHomePage/></PlayerRoute>}/>
          <Route path="/jugador/torneo/:id" element={<PlayerRoute><PlayerTorneoPage/></PlayerRoute>}/>
          <Route path="/jugador/apuestas"   element={PREDIX_ACTIVO ? <PlayerRoute><PlayerApuestasPage/></PlayerRoute> : <Navigate to="/jugador" replace/>}/>
          <Route path="/jugador/historial"  element={<PlayerRoute><PlayerHistorialPage/></PlayerRoute>}/>
          <Route path="/jugador/noticias"   element={<PlayerRoute><PlayerNoticiasPage/></PlayerRoute>}/>
          <Route path="/jugador/prestamos"  element={<PlayerRoute><PrestamosPage/></PlayerRoute>}/>

          {/* Portal árbitros */}
          <Route path="/arbitro"             element={<ArbitroRoute><ArbitroHomePage/></ArbitroRoute>}/>
          <Route path="/arbitro/lider"       element={<ArbitroRoute><ArbitroLiderPage/></ArbitroRoute>}/>
          <Route path="/arbitro/perfil/:id"  element={<ArbitroRoute><ArbitroPerfilPage/></ArbitroRoute>}/>
          <Route path="/arbitro/ranking"     element={<ArbitroRoute><ArbitroRankingPage/></ArbitroRoute>}/>
          <Route path="/arbitro/encuestas"   element={<ArbitroRoute><EncuestaArbitrosPage/></ArbitroRoute>}/>

          {/* Portal escuelas deportivas */}
          <Route path="/escuela"             element={<EscuelaRoute><EscuelaHomePage/></EscuelaRoute>}/>
          <Route path="/escuela/jugadores"   element={<EscuelaRoute><EscuelaJugadoresPage/></EscuelaRoute>}/>
          <Route path="/escuela/profesores"  element={<EscuelaRoute><EscuelaProfesoresPage/></EscuelaRoute>}/>
          <Route path="/escuela/profesores/:id" element={<EscuelaRoute><EscuelaProfesorDetallePage/></EscuelaRoute>}/>
          <Route path="/escuela/partido"     element={<EscuelaRoute><EscuelaPartidoPage/></EscuelaRoute>}/>
          <Route path="/escuela/jugador/:id" element={<EscuelaRoute><EscuelaJugadorDetallePage/></EscuelaRoute>}/>
          <Route path="/escuela/torneos"     element={<EscuelaRoute><EscuelaTorneosPage/></EscuelaRoute>}/>
          <Route path="/escuela/torneos/:id" element={<EscuelaRoute><EscuelaTorneoDetallePage/></EscuelaRoute>}/>
          <Route path="/escuela/asistencia"    element={<EscuelaRoute><EscuelaAsistenciaPage/></EscuelaRoute>}/>
          <Route path="/escuela/mensualidades" element={<EscuelaRoute><EscuelaMensualidadesPage/></EscuelaRoute>}/>
          <Route path="/escuela/rankings"      element={<EscuelaRoute><EscuelaRankingsPage/></EscuelaRoute>}/>

          {/* Portal Escenarios Deportivos (tienda + canchas) — un encargado
              puede tener varios escenarios, por eso todo vive bajo :escenarioId */}
          <Route path="/escenario"                          element={<EscenarioRoute><EscenarioHomePage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId"             element={<EscenarioRoute><EscenarioDashboardPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/canchas"     element={<EscenarioRoute><EscenarioCanchasPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/reservas"    element={<EscenarioRoute><EscenarioAdminReservasPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/fijas"       element={<EscenarioRoute><EscenarioReservasFijasPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/ventas"      element={<EscenarioRoute><EscenarioVentasPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/pedido"      element={<EscenarioRoute><EscenarioPedidoPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/inventario"  element={<EscenarioRoute><EscenarioInventarioPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/compras"     element={<EscenarioRoute><EscenarioComprasPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/gastos"      element={<EscenarioRoute><EscenarioGastosPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/cierre"      element={<EscenarioRoute><EscenarioCierrePage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/reportes"    element={<EscenarioRoute><EscenarioReportesPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/actividad"   element={<EscenarioRoute><EscenarioActividadPage/></EscenarioRoute>}/>
          <Route path="/escenario/:escenarioId/config"      element={<EscenarioRoute><EscenarioConfigPage/></EscenarioRoute>}/>

          {/* Portal acudiente */}
          <Route path="/acudiente"           element={<AcudienteRoute><AcudientePage/></AcudienteRoute>}/>
          {/* Tarjeta propia de un jugador de escuela (niño/a) */}
          <Route path="/mi-tarjeta"          element={<PlayerRoute><MiTarjetaEscuelaPage/></PlayerRoute>}/>
          <Route path="/escuela/historia/:id" element={<PlayerRoute><EscuelaHistoriaPage/></PlayerRoute>}/>

        </Routes>
      </Suspense>
      <ChatPublico/>
    </BrowserRouter>
    </DominioPersonalizadoGate>
    </ErrorBoundary>
  )
}
