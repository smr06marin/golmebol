// ── Aviso GRANDE: hubo tarjeta roja → hay que escribir el informe para cerrar la planilla ──
// Sale al tocar "Finalizar partido" en las tres planillas (la del link, la de papel y la profesional) cuando hay
// una roja y todavía no está el informe. Letra grande y un solo botón, para que cualquier árbitro lo entienda.
// expulsados: [{ numero, nombre, equipo }] (puede venir vacío). onEntendido: lleva a escribir el informe.
export default function AvisoRojaInforme({ expulsados = [], onEntendido, textoBoton = 'ESCRIBIR EL INFORME' }) {
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="gm-aviso-roja-titulo"
      style={{ position: 'fixed', inset: 0, zIndex: 9900, background: 'rgba(20,0,0,.94)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
      <style>{'@keyframes gmRojaEntra{0%{transform:scale(.6) rotate(-18deg);opacity:0}60%{transform:scale(1.12) rotate(6deg);opacity:1}100%{transform:scale(1) rotate(0)}}'}</style>
      <div style={{ width: '100%', maxWidth: 440, background: '#fff', borderRadius: 22, padding: '26px 20px 20px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.5)', border: '4px solid #d93025' }}>
        {/* La tarjeta roja */}
        <div aria-hidden="true" style={{ width: 62, height: 86, margin: '0 auto 14px', borderRadius: 8, background: 'linear-gradient(160deg, #ff4d42, #c5221f)', boxShadow: '0 8px 20px rgba(217,48,37,.45)', animation: 'gmRojaEntra .5s ease-out both' }}/>
        <div id="gm-aviso-roja-titulo" style={{ fontSize: '1.9rem', fontWeight: 900, color: '#d93025', lineHeight: 1.05, letterSpacing: '.01em' }}>HUBO TARJETA ROJA</div>
        <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#202124', lineHeight: 1.35, marginTop: 12 }}>
          Para cerrar la planilla tienes que escribir el <span style={{ color: '#d93025' }}>INFORME</span> de la roja.
        </div>
        <div style={{ fontSize: '1rem', color: '#3c4043', lineHeight: 1.45, marginTop: 10 }}>
          Cuenta <b>quién</b> fue expulsado, <b>en qué minuto</b> y <b>por qué</b>. Puedes escribirlo o dictarlo con la voz.
        </div>
        {expulsados.length > 0 && (
          <div style={{ marginTop: 14, background: '#fce8e6', borderRadius: 12, padding: '10px 12px', textAlign: 'left' }}>
            <div style={{ fontSize: '.85rem', fontWeight: 800, color: '#a50e0e', marginBottom: 6 }}>Expulsado{expulsados.length === 1 ? '' : 's'}:</div>
            {expulsados.map((x, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1rem', color: '#202124', padding: '3px 0' }}>
                <span aria-hidden="true" style={{ width: 12, height: 16, borderRadius: 2, background: '#d93025', flexShrink: 0 }}/>
                <span style={{ fontWeight: 900 }}>{x.numero ? `#${x.numero}` : ''}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{x.nombre || 'Jugador'}</span>
                {x.equipo && <span style={{ fontSize: '.8rem', color: '#5f6368', flexShrink: 0, maxWidth: '40%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.equipo}</span>}
              </div>
            ))}
          </div>
        )}
        <div style={{ fontSize: '.95rem', fontWeight: 700, color: '#d93025', marginTop: 14 }}>Sin el informe NO se puede cerrar la planilla.</div>
        <button type="button" onClick={onEntendido} autoFocus
          style={{ width: '100%', marginTop: 16, padding: '18px 16px', background: '#d93025', color: '#fff', border: 'none', borderRadius: 14, fontSize: '1.2rem', fontWeight: 900, letterSpacing: '.02em', cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 6px 16px rgba(217,48,37,.35)' }}>
          📝 {textoBoton}
        </button>
      </div>
    </div>
  )
}
