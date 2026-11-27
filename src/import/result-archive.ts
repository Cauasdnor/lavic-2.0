import { createHash } from 'node:crypto';
import { projectionRulesVersion } from '../engine.ts';
import { projectActivatedReview, type ActivatedReviewInput } from './project.ts';

type Context = Readonly<{ synthetic: true; companyId: string }>;
type Filters = Readonly<{ snapshotVersion?: string; coverageVersion?: string | null }>;
type Review = ReturnType<typeof projectActivatedReview>;
type Projected = Extract<Review, { status: 'projected' }>;
type ArchivedInput = Omit<ActivatedReviewInput, 'incoming'> & {
  incoming: Omit<ActivatedReviewInput['incoming'], 'bytes'> & { bytesBase64: string };
};
const format = 'lavic-result-archive-v1';
type Body = { format: typeof format; input: ArchivedInput; result: Projected };
export type ArchivedResult = Body & { id: string };

const digest = (json: string) => createHash('sha256').update(json).digest('hex');
function encodeBytes(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
const scoped = (context: Context, companyId: string) => context?.synthetic === true &&
  typeof context.companyId === 'string' && !!context.companyId.trim() && context.companyId === companyId;
const notFound = () => ({ status: 'unavailable', reason: 'not_found' } as const);
const unavailable = <T extends string>(reason: T, message: string) => ({ status: 'unavailable', reason, message } as const);

export function replayArchivedResult(context: Context, json: string) {
  const invalid = () => unavailable('invalid_archive', 'Invalid historical result envelope or inputs.');
  if (typeof json !== 'string') return invalid();
  try {
    const entry = JSON.parse(json) as ArchivedResult;
    if (typeof entry?.input?.companyId !== 'string') return invalid();
    if (!scoped(context, entry.input.companyId)) return notFound();
    const { id, ...body } = entry;
    if (body.format !== format) return unavailable('unsupported_format', 'This archive format is not supported.');
    if (Object.keys(body).length !== 3 || body.result?.status !== 'projected') return invalid();
    if (digest(JSON.stringify(body)) !== id) {
      return unavailable('integrity_mismatch', 'The archive content does not match its digest.');
    }
    const rules = body.result.projection?.versions?.rules;
    if (typeof rules !== 'string') return invalid();
    if (rules !== projectionRulesVersion) return unavailable('rules_mismatch', 'The archived projection rules are unavailable.');

    const { incoming: { bytesBase64, ...incoming }, ...input } = body.input;
    if (!scoped(context, incoming.companyId) || !scoped(context, input.current?.companyId) ||
        incoming.synthetic !== true || input.current.synthetic !== true || typeof bytesBase64 !== 'string') return invalid();
    let binary: string;
    try { binary = atob(bytesBase64); } catch { return invalid(); }
    if (btoa(binary) !== bytesBase64) return invalid();
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const result = projectActivatedReview({ ...input, incoming: { ...incoming, bytes } });
    if (result.status === 'refused') return unavailable('projection_refused', result.message);
    // Compare the complete serialized result, not just the projection's input hash.
    if (JSON.stringify(result) !== JSON.stringify(body.result)) {
      return unavailable('result_mismatch', 'Replay did not reproduce the recorded result and input hash.');
    }
    return { status: 'replayed', result } as const;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError) return invalid();
    throw error;
  }
}

export class ResultArchive {
  #records = new Map<string, string>();

  record(context: Context, input: ActivatedReviewInput): Extract<Review, { status: 'refused' }> |
    { status: 'refused'; reason: 'invalid_context' | 'invalid_archive_input'; message: string } |
    { status: 'recorded'; entry: ArchivedResult } {
    if (!scoped(context, input?.companyId) || !scoped(context, input.current?.companyId) ||
        !scoped(context, input.incoming?.companyId) || input.current.synthetic !== true || input.incoming.synthetic !== true) {
      return { status: 'refused', reason: 'invalid_context', message: 'A matching synthetic company is required.' };
    }
    const result = projectActivatedReview(input);
    if (result.status === 'refused') return result;
    const { bytes, ...incoming } = input.incoming;
    const body: Body = { format, input: { ...input, incoming: { ...incoming,
      bytesBase64: encodeBytes(bytes) } }, result };
    const invalid = { status: 'refused', reason: 'invalid_archive_input',
      message: 'The projection cannot be preserved in the historical result envelope.' } as const;
    let payload: string;
    try {
      payload = JSON.stringify(body);
    } catch (error) {
      if (error instanceof TypeError || error instanceof RangeError) return invalid;
      throw error;
    }
    const id = digest(payload);
    const existing = this.#records.get(id);
    if (existing !== undefined) return { status: 'recorded', entry: JSON.parse(existing) as ArchivedResult };
    const entry: ArchivedResult = { id, ...JSON.parse(payload) as Body };
    const json = JSON.stringify(entry);
    // Never register a result that its own serialized inputs cannot reproduce.
    if (replayArchivedResult(context, json).status !== 'replayed') return invalid;
    this.#records.set(id, json);
    return { status: 'recorded', entry };
  }

  list(context: Context, filters: Filters = {}): ArchivedResult[] {
    return [...this.#records.keys()].flatMap(id => {
      const entry = this.read(context, id);
      return entry && (filters.snapshotVersion === undefined || filters.snapshotVersion === entry.input.snapshotVersion) &&
        (filters.coverageVersion === undefined || filters.coverageVersion === entry.input.coverageVersion) ? [entry] : [];
    });
  }

  read(context: Context, id: string): ArchivedResult | undefined {
    const json = this.#records.get(id);
    if (json === undefined) return;
    const entry = JSON.parse(json) as ArchivedResult;
    if (scoped(context, entry.input.companyId)) return entry;
  }

  replay(context: Context, id: string) {
    const json = this.#records.get(id);
    return json === undefined ? notFound() : replayArchivedResult(context, json);
  }
}
