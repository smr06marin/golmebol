// Utilidades de los efectos "de videojuego" (ver components/InicioEfectos.jsx)
// ¿El celular tiene activado "reducir movimiento"? Entonces no se anima nada.
export const sinMovimiento = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
// Un toquecito de vibración al tocar (Android; en iPhone no existe y no pasa nada)
export function vibrar(ms = 12) { try { navigator.vibrate?.(ms) } catch { /* nada */ } }
