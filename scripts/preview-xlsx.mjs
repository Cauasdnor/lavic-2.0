import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { previewCsv } from '../src/import/csv.ts';

const reader = fileURLToPath(new URL('./read-xlsx.py', import.meta.url));
const refusal = (reason, origin = null) => ({ status: 'blocked', batch: null, rows: [], issues: [{ origin, reason }] });

function preview(path) {
  if (!path) return refusal('xlsx_argumento');
  const proc = spawnSync(process.env.LAVIC_PYTHON || 'python3', [reader, path], {
    encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (proc.error || proc.status !== 0) return refusal('xlsx_leitor_indisponivel');
  const parsed = JSON.parse(proc.stdout);
  if (parsed.issue) return refusal(parsed.issue.reason, parsed.issue.origin);

  const origins = new Map();
  let physicalLine = 1;
  // Keep CSV's validators and diagnostics, but report the original worksheet coordinate.
  const records = parsed.records.map(({ sheet, row, cells }) => {
    origins.set(physicalLine, { sheet, row });
    const record = [sheet, ...cells].map(value => `"${value.replaceAll('"', '""')}"`).join(';');
    physicalLine += 1 + [...record.matchAll(/\r\n|\r|\n/g)].length;
    return record;
  });
  const { status, batch, rows, issues } = previewCsv(new TextEncoder().encode(records.join('\n')));
  const locate = ({ line, ...result }) => ({ origin: origins.get(line) ?? null, ...result });
  return { status, batch, rows: rows.map(locate), issues: issues.map(locate) };
}

const result = preview(process.argv.length === 3 ? process.argv[2] : null);
console.log(JSON.stringify({ format: 'xlsx', ...result }, null, 2));
process.exitCode = result.status === 'ready' ? 0 : 1;
