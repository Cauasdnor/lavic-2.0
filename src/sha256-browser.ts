import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

// Build-only bridge for the deterministic engine's synchronous UTF-8 hash.
export function createHash(algorithm: string) {
  if (algorithm !== 'sha256') throw new RangeError('Unsupported hash algorithm');
  const hash = sha256.create();
  return {
    update(text: string) {
      hash.update(new TextEncoder().encode(text));
      return { digest(encoding: string) {
        if (encoding !== 'hex') throw new RangeError('Unsupported hash encoding');
        return bytesToHex(hash.digest());
      } };
    },
  };
}
