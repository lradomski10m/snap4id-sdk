// Translation bookkeeping shared by the generator, the stamp script and the site tests.
import { createHash } from 'node:crypto';

/** Polish pages without an English page (the Partner API reference itself is English only). */
export const PL_ONLY = ['reference/partner-api.md'];

/** The marker a Polish page carries: the first 12 hex digits of the SHA-256 of the English page it translates. */
export const sourceHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
