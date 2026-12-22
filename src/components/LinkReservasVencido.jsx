import { CalendarX2 } from 'lucide-react'

// LINKS DE RESERVA VENCIDOS
// Mientras esté en true, TODOS los links públicos de las canchas (/reservar/... y /pedir/...)
// muestran "vencido": no se ven horarios ni precios y no se puede reservar ni pedir nada.
// Para volver a habilitarlos, cambiar a false y subir el cambio.
export const LINKS_RESERVA_VENCIDOS = false

export default function LinkReservasVencido({ nombre }) {
  return (
    <div style={{ minHeight: '100vh', background: '#f4f6f5', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: 380, background: '#fff', border: '1px solid #e7ebe9', borderRadius: 20, padding: '32px 24px', textAlign: 'center', boxShadow: '0 10px 30px rgba(0,0,0,.06)' }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(220,38,38,.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
          <CalendarX2 size={32} color="#dc2626" />
        </div>
        <div style={{ display: 'inline-block', background: '#dc2626', color: '#fff', fontWeight: 900, fontSize: '.8rem', letterSpacing: '.12em', padding: '5px 12px', borderRadius: 999 }}>VENCIDO</div>
        <div style={{ fontWeight: 900, fontSize: '1.3rem', color: '#12181a', marginTop: 14, lineHeight: 1.25 }}>Este link de reservas está vencido</div>
        {nombre && <div style={{ fontWeight: 700, fontSize: '.95rem', color: '#4b5a56', marginTop: 6 }}>{nombre}</div>}
        <div style={{ fontSize: '.95rem', color: '#4b5a56', marginTop: 12, lineHeight: 1.5 }}>
          Por este medio ya no se pueden hacer reservas. Comunícate directamente con la cancha.
        </div>
      </div>
    </div>
  )
}
