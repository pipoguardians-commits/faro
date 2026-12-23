import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Insight } from '../types';
import { monthKey, monthLabel } from '../lib/dates';
import { severityRank } from '../advisor/rules';
import { Empty } from './ui';

const SEV_LABEL: Record<Insight['severity'], string> = {
  critico: '⛔ Crítico',
  aviso: '⚠️ Aviso',
  info: 'ℹ️ Información',
};

function InsightCard({ i }: { i: Insight }) {
  return (
    <div className={`insight ${i.severity}`}>
      <div className="head">
        <h3>{i.title}</h3>
        <span className="sev">{SEV_LABEL[i.severity]}</span>
      </div>
      <p>{i.body}</p>
      <div className="calc"><b>Cómo se calcula:</b> {i.calc}</div>
    </div>
  );
}

export function Asesor() {
  const insights = useLiveQuery(() => db.insights.toArray(), []) ?? [];

  // Entrar en la pestaña marca todo como leído (apaga la campana).
  useEffect(() => {
    db.insights.filter((i) => !i.read).modify({ read: true });
  }, [insights.length]);

  const current = monthKey();
  const sorted = [...insights].sort((a, b) =>
    b.month.localeCompare(a.month) ||
    severityRank(b.severity) - severityRank(a.severity) ||
    b.createdAt.localeCompare(a.createdAt),
  );
  const thisMonth = sorted.filter((i) => i.month === current);
  const older = sorted.filter((i) => i.month !== current);

  return (
    <>
      <div className="month-nav"><h1>Tu asesor</h1></div>

      <p className="subtle" style={{ margin: '-6px 2px 0' }}>
        Sin IA y sin cajas negras: cada señal sale de una regla matemática fija sobre tus propios datos, y te enseñamos la cuenta.
      </p>

      {thisMonth.length === 0 && (
        <div className="card">
          <Empty icon="🧘" text="Nada que señalar por ahora. Registra movimientos y define tu plan para que las reglas tengan con qué trabajar." />
        </div>
      )}

      {thisMonth.length > 0 && (
        <div>
          <div className="day-head">{monthLabel(current)}</div>
          {thisMonth.map((i) => <InsightCard key={i.key} i={i} />)}
        </div>
      )}

      {older.length > 0 && (
        <div>
          <div className="day-head">Meses anteriores</div>
          {older.map((i) => <InsightCard key={i.key} i={i} />)}
        </div>
      )}

      <div className="card">
        <h2>Cómo funciona</h2>
        <p className="subtle" style={{ marginTop: 0 }}>
          Estas son las reglas que Faro evalúa cada vez que cambian tus datos:
        </p>
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink2)', fontSize: 13.5, display: 'grid', gap: 5 }}>
          <li><b>Ritmo de gasto</b>: proyecta tu gasto a fin de mes y lo compara con el plan.</li>
          <li><b>Presupuestos</b>: avisa al llegar al 80 % y al superar el 100 % de cada categoría.</li>
          <li><b>Regla 50/30/20</b>: reparto de ingresos entre necesidades, estilo de vida y ahorro.</li>
          <li><b>Fondo de emergencia</b>: meses de gasto que cubre tu dinero líquido.</li>
          <li><b>Tasa de ahorro</b>: qué parte de tus ingresos guardas cada mes.</li>
          <li><b>Concentración de cartera</b>: si un activo pesa demasiado en tus inversiones.</li>
          <li><b>Gastos inusuales</b>: compara cada gasto con tu propia media histórica.</li>
          <li><b>Pagos recurrentes</b>: detecta suscripciones por repetición e importe estable.</li>
          <li><b>Registro al día</b>: te recuerda apuntar movimientos si pasan los días.</li>
        </ul>
        <p className="footnote" style={{ marginBottom: 0 }}>
          Faro hace cuentas, no recomendaciones profesionales: es una herramienta educativa y no sustituye el asesoramiento financiero de un profesional acreditado.
        </p>
      </div>
    </>
  );
}
