import type { Account, Commitment, Preview, RowIdentity, Title } from './csv.ts';

type Origin = { source: string; batchId: string; baseDate: string; line: number };
type Data = { kind: 'CONTA'; value: Account } | { kind: 'TITULO'; value: Title } |
  { kind: 'COMPROMISSO'; value: Commitment };
export type Position = Data & { origin: Origin };
type SyntheticCompany = { synthetic: true; companyId: string };
type Previous = SyntheticCompany & { positions: readonly Position[] };
type Incoming = SyntheticCompany & { batchId: string; preview: Preview };
type Identity = [companyId: string, source: string, ...row: RowIdentity];
type Status = 'novo' | 'inalterado' | 'alterado' | 'preservado' | 'pendente' | 'baixado?';
type Difference = {
  identity: Identity; status: Status; reason: string;
  before: Position[]; after: Position | null; lines: number[];
};
type DiagnosticRow = Pick<Preview['rows'][number], 'line' | 'kind' | 'state' | 'reason'>;
type Diagnostics = { issues: Preview['issues']; rows: DiagnosticRow[] };
type Reconciliation = { diagnostics: Diagnostics } & (
  { status: 'blocked'; differences: null } | { status: 'reviewable'; differences: Difference[] });

function hasValue(row: Preview['rows'][number]): row is Preview['rows'][number] & Data {
  return row.value !== undefined;
}

function rowIdentity({ kind, value }: Data): RowIdentity {
  return kind === 'TITULO' ? [kind, value.direction, value.id, value.installment] : [kind, value.id];
}

function sameValue(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false;
  const left = before as Record<string, unknown>, right = after as Record<string, unknown>;
  const keys = Object.keys(left);
  return Array.isArray(left) === Array.isArray(right) && keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export function reconcileBatch(previous: Previous, incoming: Incoming): Reconciliation {
  const { companyId, batchId, preview } = incoming;
  if (previous.synthetic !== true || incoming.synthetic !== true || typeof companyId !== 'string' ||
      !companyId.trim() || companyId !== previous.companyId || typeof batchId !== 'string' || !batchId.trim()) {
    return { status: 'blocked', differences: null,
      diagnostics: { issues: [{ line: null, reason: 'contexto_sintetico_invalido' }], rows: [] } };
  }

  const { batch } = preview;
  const diagnostics: Diagnostics = {
    issues: preview.issues.map(issue => ({ ...issue })),
    rows: preview.rows.map(({ line, kind, state, reason }) => ({ line, kind, state, reason })),
  };
  if (preview.status !== 'ready' || !batch || diagnostics.issues.length) {
    return { status: 'blocked', differences: null, diagnostics };
  }

  type Group = { identity: Identity; before: Position[]; accepted: Position[]; lines: number[] };
  const groups = new Map<string, Group>();
  const groupFor = (source: string, localIdentity: RowIdentity): Group => {
    const identity: Identity = [companyId, source, ...localIdentity];
    const key = JSON.stringify(identity);
    let group = groups.get(key);
    if (!group) {
      group = { identity, before: [], accepted: [], lines: [] };
      groups.set(key, group);
    }
    return group;
  };

  for (const prior of previous.positions) groupFor(prior.origin.source, rowIdentity(prior)).before.push(prior);

  let hasUnidentifiedTitle = false;
  for (const row of preview.rows) {
    const localIdentity = hasValue(row) ? rowIdentity(row) : row.rejectedIdentity;
    if (!localIdentity) {
      if (row.kind === 'TITULO') hasUnidentifiedTitle = true;
      continue;
    }
    const group = groupFor(batch.source, localIdentity);
    group.lines.push(row.line);
    if (row.state === 'aceito' && hasValue(row)) {
      const origin = { source: batch.source, baseDate: batch.baseDate, batchId, line: row.line };
      const position = { ...row, origin };
      const { line, state, reason, rejectedIdentity, ...accepted } = position;
      group.accepted.push(accepted);
    }
  }

  const accounts = new Set(batch.scope.accounts);
  const types = new Set(batch.scope.types);
  const differences: Difference[] = [];
  for (const { identity, before, accepted, lines } of groups.values()) {
    const prior = before[0];
    const account = prior?.kind === 'CONTA' ? prior.value.id : prior?.kind === 'TITULO' ? prior.value.accountId : null;
    const outsideScope = prior && (prior.origin.source !== batch.source || !types.has(prior.kind) ||
      (account !== null && !accounts.has(account)));
    const emit = (status: Status, reason: string, after: Position | null = null) => {
      differences.push({ identity, status, reason, before, after, lines });
    };
    if (before.length > 1 || lines.length > 1) {
      emit('pendente', 'identidade_ambigua');
    } else if (lines.length && !accepted.length) {
      emit('pendente', 'linha_nao_aceita');
    } else if (accepted.length) {
      const next = accepted[0];
      if (!prior) emit('novo', 'identidade_nova', next);
      else if (outsideScope) emit('pendente', 'posicao_anterior_fora_escopo');
      else if (sameValue(prior.value, next.value)) emit('inalterado', 'mesmos_valores', next);
      else emit('alterado', 'valores_diferentes', next);
    } else if (outsideScope) {
      emit('preservado', 'fora_escopo');
    } else if (prior.kind !== 'TITULO' || prior.value.accountId === null || prior.value.openCents === 0) {
      emit('preservado', 'ausencia_nao_conclusiva');
    } else if (hasUnidentifiedTitle) {
      emit('preservado', 'titulo_sem_identidade');
    } else {
      emit('baixado?', 'ausente_no_escopo');
    }
  }

  return structuredClone({ status: 'reviewable', differences, diagnostics });
}