// Utilidades de los efectos "de videojuego" (ver components/InicioEfectos.jsx)
// ¿El celular tiene activado "reducir movimiento"? Entonces no se anima nada.
export const sinMovimiento = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
// ¿Se abrió dentro de una app (Instagram, Facebook, TikTok, Messenger…)? Esos navegadores tienen poca memoria y se
// cuelgan con lo pesado: ahí la página va en modo liviano (sin el detector de caras y con el fondo quieto).
export const enNavegadorDeApp = () => typeof navigator !== 'undefined' && /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|musical_ly|Bytedance|TikTok|Snapchat|Line\//i.test(navigator.userAgent || '')
export const modoLiviano = () => enNavegadorDeApp() || (typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 && Number(navigator.deviceMemory) <= 2)
// Un toquecito de vibración al tocar (Android; en iPhone no existe y no pasa nada)
export function vibrar(ms = 12) { try { navigator.vibrate?.(ms) } catch { /* nada */ } }
