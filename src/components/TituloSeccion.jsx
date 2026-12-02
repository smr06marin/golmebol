// ── Título de sección de las páginas públicas (estilo deportivo, igual en todo el inicio) ─────────
// Una etiqueta pequeña en mayúsculas (letra condensada, verde lima) y debajo el título grande con la letra de
// marcador (Bebas Neue). Opcional: un texto corto debajo y algo a la derecha (un enlace, un contador…).

export const LIMA = '#c8f53c'
export const FD = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"              // títulos y números grandes
export const FC = "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif"      // etiquetas en mayúsculas

export default function TituloSeccion({ etiqueta, titulo, sub, derecha, centrado = false, punto = null }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: centrado ? 'center' : 'space-between', gap: 12, marginBottom: 16, textAlign: centrado ? 'center' : 'left' }}>
      <div style={{ minWidth: 0 }}>
        {etiqueta && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: centrado ? 'center' : 'flex-start', gap: 8, fontFamily: FC, fontSize: '.82rem', fontWeight: 700, letterSpacing: '.24em', textTransform: 'uppercase', color: LIMA }}>
            {punto && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: punto, boxShadow: `0 0 10px ${punto}`, flexShrink: 0 }}/>}
            {etiqueta}
          </div>
        )}
        <h2 style={{ margin: '4px 0 0', fontFamily: FD, fontWeight: 400, fontSize: 'clamp(2rem, 8vw, 2.6rem)', lineHeight: .95, letterSpacing: '.02em', color: '#fff', textTransform: 'uppercase' }}>{titulo}</h2>
        {sub && <div style={{ marginTop: 6, fontSize: '.84rem', fontWeight: 500, color: 'rgba(255,255,255,.58)', lineHeight: 1.4 }}>{sub}</div>}
      </div>
      {derecha && <div style={{ flexShrink: 0 }}>{derecha}</div>}
    </div>
  )
}
