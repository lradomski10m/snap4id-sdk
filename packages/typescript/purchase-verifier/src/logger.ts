/**
 * The logging port: one structured entry per call, Cloud Logging severities.
 * The service writes JSON lines; tests capture or drop. Callers pass only identifiers and decisions as fields, never a
 * receipt, a signature, key material or an App Check token.
 */

export type LogSeverity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';

/** Flat fields: identifiers, codes, counts. */
export type LogFields = Readonly<Record<string, string | number | boolean | null | undefined>>;

export interface Logger {
  log(severity: LogSeverity, message: string, fields?: LogFields): void;
}

/** Drops every entry. */
export const silentLogger: Logger = Object.freeze({ log() {} });
