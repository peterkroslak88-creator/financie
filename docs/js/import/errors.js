// Chyba pri importe s kódom a zrozumiteľnou správou pre používateľa.
// `lines` (ak sú) sú riadky textu z PDF – appka z nich vie ukázať štruktúru bez osobných údajov.

export class ImportError extends Error {
  constructor(code, message, { cause, lines } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ImportError';
    this.code = code;
    this.lines = lines || null;
  }
}
