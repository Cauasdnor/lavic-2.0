import type { ProjectionInput } from './engine.ts';

export type Sample = 'complete' | 'partial' | 'empty';
const options = ['cash', 'term', 'staged'] as const;
type Option = typeof options[number];
export type Draft = { principal: string; rows: Record<Option, {
  offered: boolean; fees: string; payments: { date: string; amount: string }[];
}> };
const baseDate = '2026-11-18';
const snapshotVersion = 'snapshot-7';
const reserveCents = 2_000_000;

export function centsFromText(input: string): number {
  const text = input.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)) {
    throw new RangeError('Informe um valor em reais, por exemplo 40.000,00.');
  }
  const [whole, fractional = ''] = text.replaceAll('.', '').split(',');
  const exact = BigInt(whole) * 100n + BigInt(fractional.padEnd(2, '0'));
  if (exact > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Valor acima do limite.');
  return Number(exact);
}

export function initialDraft(): Draft {
  const payment = (date: string, amount: string) => ({ date, amount });
  return { principal: '40.000,00', rows: {
    cash: { offered: true, fees: '0', payments: [payment('2026-11-20', '40.000,00')] },
    term: { offered: true, fees: '0', payments: [payment('2027-01-17', '20.000,00'), payment('2027-02-16', '20.000,00')] },
    staged: { offered: true, fees: '0', payments: [payment('2026-11-20', '20.000,00'), payment('2026-12-20', '20.000,00')] },
  } };
}

export function readDraft(sample: 'complete' | 'partial', draft: Draft): ProjectionInput;
export function readDraft(sample: Sample, draft: Draft): ProjectionInput | null;
export function readDraft(sample: Sample, draft: Draft): ProjectionInput | null {
  if (sample === 'empty') return null;
  const principal = centsFromText(draft.principal);
  if (!principal) throw new RangeError('Informe o valor da compra acima de zero.');
  const confirmation = { snapshotVersion, state: 'confirmed', confirmedOn: baseDate, validThrough: '2026-11-25' } as const;
  const conditions: Partial<Record<Option, ProjectionInput['conditions'][Option]>> = {};
  for (const option of options) {
    const value = draft.rows[option];
    if (!value.offered) continue;
    const label = { cash: 'À vista', term: 'A prazo', staged: 'Em etapas' }[option];
    const feesCents = option === 'term' ? centsFromText(value.fees || '0') : 0;
    if (!value.payments.length || (option === 'cash' && value.payments.length !== 1)) {
      throw new RangeError(`${label}: confira o número de pagamentos.`);
    }
    const payments = value.payments.map(({ date, amount }) => {
      const day = new Date(`${date}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== date || date <= baseDate) {
        throw new RangeError(`${label}: informe uma data válida após o fechamento de 18/11/2026.`);
      }
      const amountCents = option === 'cash' ? principal : centsFromText(amount);
      if (!amountCents) throw new RangeError(`${label}: cada pagamento deve ser maior que zero.`);
      return { date, amountCents };
    });
    const total = payments.reduce((sum, p) => sum + BigInt(p.amountCents), 0n);
    if (total !== BigInt(principal) + BigInt(feesCents)) {
      throw new RangeError(`${label}: a soma dos pagamentos deve corresponder ao valor da compra e aos encargos informados.`);
    }
    conditions[option] = { state: 'confirmed', priceCents: principal, feesCents, payments };
  }
  const movements = [
    ['2026-11-20', -100_000], ['2026-11-21', -600_000], ['2026-11-27', -1_000_000],
    ['2026-11-28', -1_080_000], ['2026-11-29', 220_000], ['2026-12-01', 1_300_000],
  ] as const;
  return {
    baseDate, evaluationDate: '2026-11-19', snapshotVersion,
    premise: { id: 'reposicao-sintetica', version: 'premise-2' },
    coverage: { version: sample === 'complete' ? 'coverage-3' : 'coverage-4', confirmations: {
      balances: confirmation, arrears: confirmation, taxes: confirmation, unbilledOrders: confirmation,
      payroll: sample === 'complete' ? confirmation : { snapshotVersion, state: 'pending' },
    } },
    positions: [{ accountId: 'main', balanceCents: 5_900_000, reconciled: true }],
    movements: movements.map(([date, amount], i) => ({
      id: `mov-${i + 1}`, kind: amount < 0 ? 'payable' : 'receivable', amountCents: Math.abs(amount),
      dueDate: date, expectedDate: date, accountId: 'main',
    })),
    reserveCents, includeRescheduledReceivables: true, purchasePrincipalCents: principal, conditions,
  };
}

export function fixture(sample: 'complete' | 'partial'): ProjectionInput;
export function fixture(sample: Sample): ProjectionInput | null;
export function fixture(sample: Sample): ProjectionInput | null {
  return readDraft(sample, initialDraft());
}
