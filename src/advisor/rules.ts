/**
 * El asesor de Faro: un motor de reglas 100 % determinista.
 * Cada regla es una función pura sobre tus datos; cada aviso incluye en `calc`
 * la fórmula exacta con la que se calculó. Sin IA, sin cajas negras.
 */
import type {
  Account, Asset, Budget, Category, Insight, Recurrent, Settings, Severity, Transaction,
} from '../types';
import { db, SAVINGS_BUDGET_ID } from '../db';
import {
  accountBalance, budgetMap, goalAccounts, inMonth, liquidTotal, planTotal,
  savingsGoal, spentByCategory, totalsOfMonth,
} from '../lib/finance';
import { toBase, type Fx } from '../lib/fx';
import { upcoming } from '../lib/recurrents';
import {
  daysBetween, daysInMonth, lastMonths, monthKey, monthsBetween, todayISO,
} from '../lib/dates';
import { fmt, fmtPct, setCurrency } from '../lib/money';

export interface AdvisorInput {
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  assets: Asset[];
  recurrents: Recurrent[];
}

type Draft = Omit<Insight, 'createdAt' | 'read' | 'notified'>;

const draft = (
  key: string, ruleId: string, month: string, severity: Severity,
  title: string, body: string, calc: string,
): Draft => ({ key, ruleId, month, severity, title, body, calc });

export function computeInsights(input: AdvisorInput): Draft[] {
  const { settings, accounts, categories, transactions: txs, budgets, assets, recurrents } = input;
  const fx: Fx = { base: settings.currency, rates: settings.fx ?? {} };
  const out: Draft[] = [];
  const month = monthKey();
  const today = todayISO();
  const d = new Date().getDate();
  const D = daysInMonth(month);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const totals = totalsOfMonth(txs, accounts, month, fx);
  const spent = spentByCategory(txs, month, accounts, fx);
  const budgetsByCat = budgetMap(budgets);
  const plan = planTotal(budgets);

  // R0 · Sin plan definido
  if (plan === 0 && savingsGoal(budgets) === 0) {
    out.push(draft(`plan-vacio:${month}`, 'plan-vacio', month, 'info',
      'Define tu plan mensual',
      'Aún no has puesto presupuesto a ninguna categoría. Con un plan, Faro puede vigilar tu ritmo de gasto y avisarte antes de pasarte, no después.',
      'Suma de presupuestos = 0',
    ));
  }

  // R1 · Ritmo de gasto proyectado a fin de mes
  if (plan > 0 && d >= 5) {
    const proj = Math.round((totals.expenses * D) / d);
    const ratio = proj / plan;
    const calc = `${fmt(totals.expenses)} gastados en ${d} días → ${fmt(totals.expenses)} × ${D}/${d} = ${fmt(proj)} proyectados · plan ${fmt(plan)}`;
    if (ratio > 1.2) {
      out.push(draft(`ritmo:${month}`, 'ritmo', month, 'critico',
        'A este ritmo superarás el plan con claridad',
        `Si sigues gastando al ritmo actual, cerrarás el mes en ${fmt(proj)}: un ${fmtPct(ratio - 1)} por encima de tu plan de ${fmt(plan)}. Los próximos días marcan la diferencia.`,
        calc));
    } else if (ratio > 1.05) {
      out.push(draft(`ritmo:${month}`, 'ritmo', month, 'aviso',
        'Vas algo por encima del plan',
        `La proyección a fin de mes es ${fmt(proj)}, un ${fmtPct(ratio - 1)} sobre tu plan de ${fmt(plan)}. Aún estás a tiempo de frenar en las categorías más cargadas.`,
        calc));
    } else if (ratio <= 0.95 && d >= 10) {
      out.push(draft(`ritmo:${month}`, 'ritmo', month, 'info',
        'Vas camino de cerrar el mes dentro del plan',
        `Proyección a fin de mes: ${fmt(proj)}, por debajo de tu plan de ${fmt(plan)}. Buen ritmo. 👏`,
        calc));
    }
  }

  // R2 · Presupuesto por categoría (80 % y 100 %)
  for (const [catId, b] of budgetsByCat) {
    if (catId === SAVINGS_BUDGET_ID) continue;
    const s = spent.get(catId) ?? 0;
    const cat = catById.get(catId);
    if (!cat || s < b * 0.8) continue;
    const calc = `${fmt(s)} de ${fmt(b)} presupuestados = ${fmtPct(s / b)}`;
    if (s >= b) {
      out.push(draft(`presupuesto:${month}:${catId}`, 'presupuesto', month, 'critico',
        `${cat.emoji} ${cat.name}: presupuesto superado`,
        `Llevas ${fmt(s)} este mes y tu límite era ${fmt(b)}. Cada gasto extra aquí sale del resto del plan.`,
        calc));
    } else {
      out.push(draft(`presupuesto:${month}:${catId}`, 'presupuesto', month, 'aviso',
        `${cat.emoji} ${cat.name}: al ${Math.round((s / b) * 100)} % del presupuesto`,
        `Llevas ${fmt(s)} de los ${fmt(b)} previstos y aún queda mes por delante.`,
        calc));
    }
  }

  // R3 · Regla 50/30/20 (a partir de mediados de mes)
  if (totals.income > 0 && d >= 15) {
    const cur = (id: string) => accById.get(id)?.currency ?? fx.base;
    let needs = 0, wants = 0;
    for (const t of inMonth(txs, month)) {
      if (t.type !== 'gasto' || !t.categoryId) continue;
      const g = catById.get(t.categoryId)?.group;
      const inBase = toBase(t.amount, cur(t.accountId), fx);
      if (g === 'necesidad') needs += inBase;
      else wants += inBase;
    }
    const pN = needs / totals.income, pW = wants / totals.income, pS = totals.savings / totals.income;
    const calc = `Necesidades ${fmt(needs)} (${fmtPct(pN)}) · Estilo de vida ${fmt(wants)} (${fmtPct(pW)}) · Ahorro e inversión ${fmt(totals.savings)} (${fmtPct(pS)}) — referencia 50/30/20`;
    let msg: string;
    if (pN > 0.55) msg = `Tus necesidades se llevan el ${fmtPct(pN)} de tus ingresos (la referencia es 50 %). Cuando los gastos fijos pesan tanto, el margen sale de renegociarlos (vivienda, servicios, suscripciones que ya son "fijas").`;
    else if (pW > 0.35) msg = `El estilo de vida se lleva el ${fmtPct(pW)} de tus ingresos (la referencia es 30 %). Es la parte más fácil de recortar si quieres acelerar el ahorro.`;
    else if (pS < 0.15) msg = `Estás destinando el ${fmtPct(pS)} de tus ingresos a ahorro e inversión (la referencia es 20 %). Automatizar una transferencia a principios de mes suele ser lo que más ayuda.`;
    else msg = `Reparto equilibrado: ${fmtPct(pN)} necesidades, ${fmtPct(pW)} estilo de vida y ${fmtPct(pS)} ahorro. Muy cerca de la referencia 50/30/20. 🙌`;
    out.push(draft(`503020:${month}`, '503020', month, 'info', 'Regla 50/30/20: foto del mes', msg, calc));
  }

  // R4 · Fondo de emergencia (meses de gasto cubiertos con el dinero líquido)
  const prev3 = lastMonths(month, 4).slice(0, 3);
  const prevExpenses = prev3
    .map((mk) => totalsOfMonth(txs, accounts, mk, fx).expenses)
    .filter((x) => x > 0);
  const avgExpense = prevExpenses.length >= 2
    ? Math.round(prevExpenses.reduce((a, b) => a + b, 0) / prevExpenses.length)
    : 0;
  if (avgExpense > 0) {
    const liquid = liquidTotal(accounts, txs, fx);
    const months = liquid / avgExpense;
    const calc = `${fmt(liquid)} líquidos ÷ ${fmt(avgExpense)} de gasto medio mensual = ${months.toFixed(1).replace('.', ',')} meses cubiertos`;
    if (months < 1) {
      out.push(draft(`emergencia:${month}`, 'emergencia', month, 'critico',
        'Fondo de emergencia por debajo de 1 mes',
        `Tu dinero líquido cubre ${months.toFixed(1).replace('.', ',')} meses de gastos. Antes de invertir más, prioriza un colchón de al menos 3 meses.`,
        calc));
    } else if (months < 3) {
      out.push(draft(`emergencia:${month}`, 'emergencia', month, 'aviso',
        'Fondo de emergencia justo',
        `Cubres ${months.toFixed(1).replace('.', ',')} meses de gastos con tu dinero líquido. La referencia habitual es tener entre 3 y 6 meses.`,
        calc));
    } else if (months >= 6) {
      out.push(draft(`emergencia:${month}`, 'emergencia', month, 'info',
        'Fondo de emergencia sólido 💪',
        `Cubres ${months.toFixed(1).replace('.', ',')} meses de gastos. A partir de 6 meses de colchón, el exceso de liquidez suele rendir más invertido.`,
        calc));
    }
  }

  // R5 · Tasa de ahorro del mes
  if (totals.income > 0 && d >= 15) {
    const rate = (totals.income - totals.expenses) / totals.income;
    const calc = `(${fmt(totals.income)} ingresados − ${fmt(totals.expenses)} gastados) ÷ ${fmt(totals.income)} = ${fmtPct(rate)}`;
    if (rate < 0) {
      out.push(draft(`tasa-ahorro:${month}`, 'tasa-ahorro', month, 'critico',
        'Este mes gastas más de lo que ingresas',
        `Llevas ${fmt(totals.expenses - totals.income)} más de gasto que de ingreso. Si es puntual, no pasa nada; si se repite, el colchón se agota.`,
        calc));
    } else if (rate < 0.1) {
      out.push(draft(`tasa-ahorro:${month}`, 'tasa-ahorro', month, 'aviso',
        `Tasa de ahorro del ${fmtPct(rate)}`,
        'Estás ahorrando menos del 10 % de tus ingresos este mes. Revisa el plan: pequeñas podas en varias categorías suman rápido.',
        calc));
    } else if (rate >= 0.2) {
      out.push(draft(`tasa-ahorro:${month}`, 'tasa-ahorro', month, 'info',
        `Tasa de ahorro del ${fmtPct(rate)} 🎉`,
        'Estás guardando una quinta parte o más de tus ingresos. Es el rango donde el patrimonio crece de verdad.',
        calc));
    }
  }

  // R6 · Concentración de la cartera (todo convertido a base para comparar)
  const valueInBase = (a: Asset) => toBase(a.currentValue, a.currency, fx);
  const totalValue = assets.reduce((a, x) => a + valueInBase(x), 0);
  if (totalValue > 0 && assets.length >= 2) {
    const top = [...assets].sort((a, b) => valueInBase(b) - valueInBase(a))[0];
    const share = valueInBase(top) / totalValue;
    if (share > 0.6) {
      out.push(draft(`concentracion:${month}:${top.id}`, 'concentracion', month, 'info',
        `El ${Math.round(share * 100)} % de tu cartera está en ${top.name}`,
        'Cuanto más concentrada la cartera, más dependes de un solo activo. Diversificar reparte el riesgo.',
        `${fmt(valueInBase(top))} ÷ ${fmt(totalValue)} de cartera total = ${fmtPct(share)}`));
    }
  }

  // R7 · Gastos inusuales (frente a tu propia media de la categoría)
  if (avgExpense > 0) {
    const minAbs = Math.round(avgExpense * 0.04); // gastos relevantes: ≥4 % de tu mes típico
    const monthTxs = inMonth(txs, month).filter((t) => {
      if (t.type !== 'gasto') return false;
      return toBase(t.amount, accById.get(t.accountId)?.currency ?? fx.base, fx) >= minAbs;
    });
    let unusual = 0;
    for (const t of monthTxs) {
      if (!t.categoryId || unusual >= 2) continue;
      const prevTxs = txs.filter((x) =>
        x.type === 'gasto' && x.categoryId === t.categoryId && prev3.includes(x.date.slice(0, 7)));
      if (prevTxs.length < 3) continue;
      const toB = (x: Transaction) => toBase(x.amount, accById.get(x.accountId)?.currency ?? fx.base, fx);
      const mean = prevTxs.reduce((a, x) => a + toB(x), 0) / prevTxs.length;
      const amountB = toB(t);
      if (amountB > mean * 2.5) {
        const cat = catById.get(t.categoryId);
        unusual++;
        out.push(draft(`inusual:${month}:${t.id}`, 'inusual', month, 'info',
          `Gasto inusual en ${cat?.name ?? 'una categoría'}`,
          `"${t.note || 'Sin nota'}" (${fmt(amountB)}) es ${(amountB / mean).toFixed(1).replace('.', ',')} veces tu gasto típico en ${cat?.name ?? 'esta categoría'}. Solo para que no se te cuele sin darte cuenta.`,
          `${fmt(amountB)} frente a una media de ${fmt(Math.round(mean))} por gasto en los últimos 3 meses`));
      }
    }
  }

  // R8 · Pagos recurrentes detectados (aún sin domiciliar)
  const recentMonths = lastMonths(month, 3);
  const groups = new Map<string, { note: string; amounts: number[]; months: Set<string> }>();
  for (const t of txs) {
    if (t.type !== 'gasto' || !t.note || t.recurrentId) continue;
    const mk = t.date.slice(0, 7);
    if (!recentMonths.includes(mk)) continue;
    const key = t.note.trim().toLowerCase();
    if (!key) continue;
    const g = groups.get(key) ?? { note: t.note.trim(), amounts: [], months: new Set<string>() };
    g.amounts.push(toBase(t.amount, accById.get(t.accountId)?.currency ?? fx.base, fx));
    g.months.add(mk);
    groups.set(key, g);
  }
  const recurring = [...groups.values()].filter((g) => {
    if (g.months.size < 3) return false;
    const min = Math.min(...g.amounts), max = Math.max(...g.amounts);
    return max <= min * 1.1; // importe estable ±10 %
  });
  if (recurring.length >= 2) {
    const monthly = recurring.reduce((a, g) => a + g.amounts[g.amounts.length - 1], 0);
    const list = recurring
      .sort((a, b) => b.amounts[b.amounts.length - 1] - a.amounts[a.amounts.length - 1])
      .map((g) => `${g.note} (${fmt(g.amounts[g.amounts.length - 1])})`)
      .join(', ');
    out.push(draft(`recurrentes:${month}`, 'recurrentes', month, 'info',
      `${recurring.length} pagos que se repiten: ${fmt(monthly)} al mes`,
      `Detectados por repetirse 3 meses con el mismo importe: ${list}. Puedes domiciliarlos (Movimientos → Domiciliados) para que se registren solos, y de paso repasar si alguno ya no lo usas: al año son ${fmt(monthly * 12)}.`,
      `Suma de los ${recurring.length} pagos que se repiten en ${recentMonths.length} meses consecutivos con importe estable (±10 %)`));
  }

  // R9 · Días sin registrar movimientos
  if (txs.length > 0) {
    let last = '';
    for (const t of txs) if (t.date > last) last = t.date;
    const gap = daysBetween(last, today);
    if (gap >= 3) {
      out.push(draft(`registro:${month}`, 'registro', month, 'aviso',
        `${gap} días sin registrar movimientos`,
        'El plan solo funciona si está al día. Dos minutos apuntando lo pendiente y las cifras vuelven a ser reales. 💪',
        `Último movimiento: ${last} · hoy: ${today}`));
    }
  }

  // R10 · Ritmo de cada meta de ahorro ("cajitas")
  for (const acc of goalAccounts(accounts)) {
    const goal = acc.goal!;
    const balance = accountBalance(acc, txs);
    const cur = { currency: acc.currency };
    if (balance >= goal.target) {
      out.push(draft(`meta:${month}:${acc.id}`, 'meta', month, 'info',
        `${goal.emoji} ¡Meta «${acc.name}» conseguida! 🎉`,
        `Ya tienes ${fmt(balance, cur)} de los ${fmt(goal.target, cur)} que te propusiste. Tócala en el Plan para cerrar la meta o súbete el objetivo.`,
        `${fmt(balance, cur)} ≥ objetivo ${fmt(goal.target, cur)}`));
      continue;
    }
    if (!goal.targetDate) continue;
    const remaining = goal.target - balance;
    if (goal.targetDate <= today) {
      out.push(draft(`meta:${month}:${acc.id}`, 'meta', month, 'aviso',
        `${goal.emoji} La meta «${acc.name}» llegó a su fecha`,
        `Faltan ${fmt(remaining, cur)} para el objetivo. Puedes mover la fecha o ajustar el objetivo: lo importante es que la meta siga viva.`,
        `Objetivo ${fmt(goal.target, cur)} − ahorrado ${fmt(balance, cur)} = ${fmt(remaining, cur)} pendientes · fecha límite ${goal.targetDate}`));
      continue;
    }
    const months = Math.max(0.25, monthsBetween(today, goal.targetDate));
    const perMonth = Math.ceil(remaining / months);
    out.push(draft(`meta:${month}:${acc.id}`, 'meta', month, 'info',
      `${goal.emoji} «${acc.name}»: aparta ${fmt(perMonth, cur)} al mes`,
      `Llevas ${fmt(balance, cur)} de ${fmt(goal.target, cur)}. Guardando ${fmt(perMonth, cur)} al mes llegas a tiempo (${goal.targetDate}).`,
      `(${fmt(goal.target, cur)} − ${fmt(balance, cur)}) ÷ ${months.toFixed(1).replace('.', ',')} meses restantes = ${fmt(perMonth, cur)}/mes`));
  }

  // R11 · Saldo insuficiente para los próximos cargos domiciliados (7 días).
  // Simulación cronológica por cuenta: se aplican en orden de fecha tanto los
  // cargos como los ingresos domiciliados, y se busca el día en que el saldo
  // caería por debajo de cero.
  const week = upcoming(recurrents, 7);
  const byAccount = new Map<string, typeof week>();
  for (const u of week) {
    const list = byAccount.get(u.rec.accountId) ?? [];
    list.push(u);
    byAccount.set(u.rec.accountId, list);
  }
  for (const [accId, rawItems] of byAccount) {
    const acc = accById.get(accId);
    if (!acc || !rawItems.some((u) => u.rec.type !== 'ingreso')) continue;
    // mismo día: los ingresos se aplican antes que los cargos
    const items = [...rawItems].sort((a, b) =>
      a.date.localeCompare(b.date) ||
      Number(a.rec.type !== 'ingreso') - Number(b.rec.type !== 'ingreso'));
    let running = accountBalance(acc, txs);
    let minRunning = running;
    let dipDate = '';
    const steps: string[] = [];
    for (const u of items) {
      running += u.rec.type === 'ingreso' ? u.rec.amount : -u.rec.amount;
      steps.push(`${u.date.slice(8, 10)}: ${u.rec.type === 'ingreso' ? '+' : '−'}${fmt(u.rec.amount, { currency: acc.currency })} (${u.rec.name})`);
      if (running < minRunning) {
        minRunning = running;
        dipDate = u.date;
      }
    }
    if (minRunning >= 0) continue;
    const cur = { currency: acc.currency };
    out.push(draft(`domiciliados-saldo:${month}:${accId}`, 'domiciliados-saldo', month, 'critico',
      `No te alcanza para los cargos de «${acc.name}»`,
      `Siguiendo el calendario de tus domiciliados, el día ${Number(dipDate.slice(8, 10))} la cuenta quedaría en ${fmt(minRunning, cur)}. Mueve ${fmt(-minRunning, cur)} antes de esa fecha para evitar el descubierto.`,
      `Saldo ${fmt(accountBalance(acc, txs), cur)} → ${steps.join(' → ')} = mínimo ${fmt(minRunning, cur)}`));
  }

  return out;
}

/**
 * Recalcula las señales del mes actual y sincroniza la tabla `insights`:
 * añade nuevas, actualiza cambiadas, borra resueltas. Devuelve las nuevas
 * relevantes (aviso/crítico) para notificar.
 */
export async function syncAdvisor(): Promise<Insight[]> {
  const [settings, accounts, categories, transactions, budgets, assets, recurrents] = await Promise.all([
    db.settings.get('app'),
    db.accounts.toArray(), db.categories.toArray(), db.transactions.toArray(),
    db.budgets.toArray(), db.assets.toArray(), db.recurrents.toArray(),
  ]);
  if (!settings) return [];
  setCurrency(settings.currency);
  const computed = computeInsights({ settings, accounts, categories, transactions, budgets, assets, recurrents });
  const month = monthKey();
  const now = new Date().toISOString();
  const fresh: Insight[] = [];

  await db.transaction('rw', db.insights, async () => {
    const existing = await db.insights.where('month').equals(month).toArray();
    const existingByKey = new Map(existing.map((i) => [i.key, i]));
    const computedKeys = new Set(computed.map((c) => c.key));

    for (const c of computed) {
      const ex = existingByKey.get(c.key);
      if (!ex) {
        const ins: Insight = { ...c, createdAt: now, read: false, notified: false };
        await db.insights.add(ins);
        if (ins.severity !== 'info') fresh.push(ins);
      } else if (
        ex.severity !== c.severity || ex.title !== c.title ||
        ex.body !== c.body || ex.calc !== c.calc
      ) {
        const escalated = severityRank(c.severity) > severityRank(ex.severity);
        const updated: Insight = {
          ...ex, ...c,
          read: escalated ? false : ex.read,
          notified: escalated ? false : ex.notified,
        };
        await db.insights.put(updated);
        if (escalated && updated.severity !== 'info') fresh.push(updated);
      }
    }
    for (const ex of existing) {
      if (!computedKeys.has(ex.key)) await db.insights.delete(ex.key);
    }
  });

  return fresh;
}

export function severityRank(s: Severity): number {
  return s === 'critico' ? 2 : s === 'aviso' ? 1 : 0;
}
