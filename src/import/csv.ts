const MAX_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 10_000;
const widths = { LOTE: 7, CONTA: 5, TITULO: 11, COMPROMISSO: 5 } as const;
const maxWidth = Math.max(...Object.values(widths));
const control = /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f\ufeff]/;

type Kind = keyof typeof widths;
type DataKind = Exclude<Kind, 'LOTE'>;
type Encoding = 'utf-8' | 'windows-1252';
type State = 'aceito' | 'rejeitado' | 'pendente';
type Batch = {
  version: 'v0'; source: string; baseDate: string; responsible: string;
  scope: { types: DataKind[]; accounts: string[] };
};
export type Account = { id: string; name: string; balanceCents: number; balanceDate: string };
export type Title = {
  direction: 'P' | 'R'; id: string; installment: string; dueDate: string;
  originalCents: number; openCents: number; accountId: string | null;
  expectedDate: string | null; orderId: string | null; category: string | null;
};
export type Commitment = {
  id: string; originalCents: number; cancelledCents: number | null;
  schedule: { date: string; amountCents: number }[];
};
export type RowIdentity = ['TITULO', Title['direction'], string, string] | ['CONTA' | 'COMPROMISSO', string];
type Row = { line: number; state: State; reason: string; rejectedIdentity?: RowIdentity } & (
  { kind: 'CONTA'; value?: Account } | { kind: 'TITULO'; value?: Title } |
  { kind: 'COMPROMISSO'; value?: Commitment } | { kind: 'LOTE' | null; value?: never });
type Issue = { line: number | null; reason: string };
export type Preview = { status: 'ready' | 'blocked'; encoding: Encoding; batch: Batch | null; issues: Issue[]; rows: Row[] };

type Span = { start: number; end: number; quoted: boolean };
type Record = { line: number; fields: Span[]; width: number; issue?: 'aspas_invalidas' | 'aspas_abertas' };

// Scan only ASCII CSV grammar before decoding so a bad byte cannot erase neighboring rows.
function* records(bytes: Uint8Array, offset: number): Generator<Record> {
  let physicalLine = 1;
  for (let i = offset; i < bytes.length;) {
    const line = physicalLine;
    const fields: Span[] = [];
    let width = 0, start = i;
    let mode: 'unquoted' | 'quoted' | 'closed' = 'unquoted';
    for (;; i++) {
      const eof = i === bytes.length;
      const byte = bytes[i];
      const newline = byte === 10 || byte === 13;
      const crlf = byte === 13 && bytes[i + 1] === 10;
      if (mode === 'quoted') {
        if (eof) { yield { line, fields, width, issue: 'aspas_abertas' }; return; }
        if (byte === 34) {
          if (bytes[i + 1] === 34) i++;
          else mode = 'closed';
        } else if (newline) {
          physicalLine++;
          if (crlf) i++;
        }
      } else if (eof || newline || byte === 59) {
        width++;
        if (width <= maxWidth) fields.push({ start, end: i, quoted: mode === 'closed' });
        if (eof || newline) {
          yield { line, fields, width };
          if (newline) physicalLine++;
          i += crlf ? 2 : 1;
          break;
        }
        start = i + 1;
        mode = 'unquoted';
      } else if (mode === 'unquoted' && byte === 34 && i === start) {
        mode = 'quoted';
      } else if (mode === 'closed' || byte === 34) {
        yield { line, fields, width, issue: 'aspas_invalidas' };
        return;
      }
    }
  }
}

function decode(decoder: TextDecoder, bytes: Uint8Array, span: Span): string {
  const { start, end, quoted } = span;
  return quoted ? decoder.decode(bytes.subarray(start + 1, end - 1)).replaceAll('""', '"')
    : decoder.decode(bytes.subarray(start, end));
}

class InvalidField extends Error {}
function requireField(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new InvalidField(reason);
}

function civilDate(value: string, reason: string): string {
  requireField(/^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000'), reason);
  const time = Date.parse(`${value}T00:00:00Z`);
  requireField(Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value, reason);
  return value;
}

function cents(value: string, reason: string, signed = false): number {
  const parts = /^(-?)(\d+)(?:,(\d{1,2}))?$/.exec(value);
  requireField(parts && (signed || !parts[1]), reason);
  const digits = (parts[2] + (parts[3] ?? '').padEnd(2, '0')).replace(/^0+/, '');
  const magnitude = Number(digits);
  requireField(Number.isSafeInteger(magnitude), reason);
  return parts[1] && magnitude ? -magnitude : magnitude;
}

function identifier(value: string): boolean {
  return !!value && !/[\r\n]/.test(value) && !/^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(value);
}

function kindOf(value: string): Kind | null {
  return Object.hasOwn(widths, value) ? value as Kind : null;
}

function header(fields: string[]): Batch {
  const [, version, source, date, responsible, typeList, accountList] = fields;
  requireField(version === 'v0', 'versao_invalida');
  requireField(source && responsible, 'metadados_incompletos');
  const baseDate = civilDate(date, 'data_base_invalida');
  const types = typeList.split(',').map(value => kindOf(value.trim()));
  const accounts = accountList === '-' ? [] : accountList.split(',').map(value => value.trim());
  requireField(types.every((kind): kind is DataKind => !!kind && kind !== 'LOTE') && new Set(types).size === types.length &&
    accounts.every(identifier) && new Set(accounts).size === accounts.length && (!types.includes('CONTA') || accounts.length),
  'escopo_invalido');
  return { version, source, baseDate, responsible, scope: { types, accounts } };
}

function dataRow(kind: DataKind, line: number, f: string[]): Row {
  const accepted = { line, state: 'aceito', reason: 'ok' } as const;
  if (kind === 'CONTA') {
    const [, id, name, balance, date] = f;
    requireField(identifier(id), 'id_invalido');
    requireField(name, 'nome_invalido');
    return { ...accepted, kind, value: { id, name, balanceCents: cents(balance, 'saldo_invalido', true),
      balanceDate: civilDate(date, 'data_saldo_invalida') } };
  }
  if (kind === 'TITULO') {
    const [, direction, id, installment, due, original, open, account, expected, order, category] = f;
    requireField(direction === 'P' || direction === 'R', 'direcao_invalida');
    requireField(identifier(id), 'id_invalido');
    requireField(identifier(installment), 'parcela_invalida');
    const dueDate = civilDate(due, 'vencimento_invalido');
    const originalCents = cents(original, 'original_invalido');
    const openCents = cents(open, 'aberto_invalido');
    requireField(openCents <= originalCents, 'aberto_maior_original');
    requireField(!account || identifier(account), 'id_conta_invalido');
    requireField(!order || identifier(order), 'id_pedido_invalido');
    return { ...accepted, kind, value: { direction, id, installment, dueDate, originalCents, openCents,
      accountId: account || null, expectedDate: expected ? civilDate(expected, 'data_prevista_invalida') : null,
      orderId: order || null, category: category || null } };
  }
  const [, id, original, cancelled, scheduleText] = f;
  requireField(identifier(id), 'id_invalido');
  const originalCents = cents(original, 'original_invalido');
  const cancelledCents = cancelled ? cents(cancelled, 'cancelado_invalido') : null;
  requireField(cancelledCents === null || cancelledCents <= originalCents, 'cancelado_maior_original');
  const schedule = scheduleText.split('|').map(item => {
    const fields = item.split(':');
    requireField(fields.length === 2, 'cronograma_invalido');
    return { date: civilDate(fields[0], 'cronograma_invalido'), amountCents: cents(fields[1], 'cronograma_invalido') };
  });
  return { ...accepted, kind, value: { id, originalCents, cancelledCents, schedule } };
}

function identity(kind: DataKind, f: string[]): RowIdentity | null {
  if (kind === 'TITULO') {
    const [, direction, id, installment] = f;
    return (direction === 'P' || direction === 'R') && identifier(id) && identifier(installment)
      ? [kind, direction, id, installment] : null;
  }
  return identifier(f[1]) ? [kind, f[1]] : null;
}

export function previewCsv(bytes: Uint8Array, options: { encoding?: Encoding; includeRejectedIdentity?: boolean } = {}): Preview {
  const offset = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const encoding = !offset && options.encoding === 'windows-1252' ? 'windows-1252' : 'utf-8';
  const issues: Issue[] = [];
  const rows: Row[] = [];
  let batch: Batch | null = null;
  if (bytes.length > MAX_BYTES) {
    return { status: 'blocked', encoding, batch, issues: [{ line: null, reason: 'limite_bytes' }], rows };
  }
  const decoder = new TextDecoder(encoding, { fatal: true, ignoreBOM: true });
  const keys: { key: string; index: number }[] = [];
  const counts = new Map<string, number>();
  let scopeAccounts = new Set<string>(), sawHeader = false, recordCount = 0;

  for (const record of records(bytes, offset)) {
    const { line, fields, width, issue } = record;
    if (++recordCount > MAX_RECORDS) { issues.push({ line, reason: 'limite_registros' }); break; }
    if (!issue && width === 1 && fields[0].start === fields[0].end) continue;
    let kind: Kind | null = null;
    const reject = (reason: string, structural = false, rejectedIdentity: RowIdentity | null = null) => {
      rows.push({ line, kind, state: 'rejeitado', reason,
        ...(options.includeRejectedIdentity && rejectedIdentity ? { rejectedIdentity } : {}) });
      if (structural) issues.push({ line, reason });
    };
    let values: string[];
    try {
      if (fields[0]) kind = kindOf(decode(decoder, bytes, fields[0]).trim());
      if (issue) { reject(issue, true); break; }
      values = fields.map(field => decode(decoder, bytes, field));
    } catch {
      reject('codificacao_invalida', true);
      continue;
    }
    const headerBefore = sawHeader;
    if (kind === 'LOTE') sawHeader = true;
    if (values.some(value => control.test(value))) {
      reject('caractere_controle', !kind || kind === 'LOTE' || control.test(values[0]) || width !== widths[kind]);
      continue;
    }
    const f = values.map(value => value.trim());
    if (!kind && /^(total|subtotal)$/i.test(f[0])) {
      rows.push({ line, kind, state: 'pendente', reason: 'total_ou_subtotal' });
      continue;
    }
    if (!kind) { reject('tipo_invalido', true); continue; }
    if (width !== widths[kind]) { reject('colunas_invalidas', true); continue; }
    if (kind === 'LOTE') {
      if (headerBefore || rows.length) { reject(headerBefore ? 'lote_duplicado' : 'lote_fora_posicao', true); continue; }
      try {
        batch = header(f);
        scopeAccounts = new Set(batch.scope.accounts);
        rows.push({ line, kind, state: 'aceito', reason: 'ok' });
      } catch (error) {
        if (!(error instanceof InvalidField)) throw error;
        reject(error.message, true);
      }
      continue;
    }
    if (batch && !batch.scope.types.includes(kind)) { reject('tipo_fora_escopo', true); continue; }
    if (batch && kind === 'CONTA' && identifier(f[1]) && !scopeAccounts.has(f[1])) { reject('conta_fora_escopo', true); continue; }
    const rowIdentity = identity(kind, f);
    if (rowIdentity) {
      const key = JSON.stringify(rowIdentity);
      keys.push({ key, index: rows.length });
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    try {
      rows.push(dataRow(kind, line, f));
    } catch (error) {
      if (!(error instanceof InvalidField)) throw error;
      reject(error.message, false, rowIdentity);
    }
  }
  if (!sawHeader) issues.push({ line: null, reason: 'lote_ausente' });
  for (const { key, index } of keys) {
    const row = rows[index];
    if (row.state === 'aceito' && counts.get(key)! > 1) {
      row.state = 'pendente';
      row.reason = 'identidade_ambigua';
    }
  }
  const knownAccounts = new Set(rows.flatMap(row => row.kind === 'CONTA' && row.state === 'aceito' && row.value ? [row.value.id] : []));
  for (const row of rows) {
    if (row.kind === 'TITULO' && row.state === 'aceito' && row.value?.accountId && !knownAccounts.has(row.value.accountId)) {
      row.state = 'pendente';
      row.reason = 'conta_desconhecida';
    }
  }
  return { status: issues.length ? 'blocked' : 'ready', encoding, batch, issues, rows };
}
