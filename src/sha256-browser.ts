import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

// Build-only bridge for the synchronous engine and exact fixture byte hashes.
export function createHash(algorithm: string) {
  if (algorithm !== 'sha256') throw new RangeError('Unsupported hash algorithm');
  const hash = sha256.create();
  return {
    update(input: string | Uint8Array) {
      hash.update(typeof input === 'string' ? new TextEncoder().encode(input) : input);
      return { digest(encoding: string) {
        if (encoding !== 'hex') throw new RangeError('Unsupported hash encoding');
        return bytesToHex(hash.digest());
      } };
    },
  };
}
