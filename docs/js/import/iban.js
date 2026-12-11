// Čísla účtov (IBAN). Appka ich celé nikdy neukladá – len posledné 4 znaky a odtlačok.

export function normalizeIban(text) {
  return String(text ?? '').replace(/\s+/g, '').toUpperCase();
}

function mod97(text) {
  let rest = 0;
  for (const ch of text) {
    const digits = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest;
}

/** Overí kontrolné číslice IBAN-u. */
export function isValidIban(text) {
  const iban = normalizeIban(text);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban)) return false;
  return mod97(iban.slice(4) + iban.slice(0, 4)) === 1;
}

/** Slovenský účet v tvare predčíslie-číslo/kód banky → IBAN (aby sa dal porovnať s IBAN-om). */
export function slovakIban(bankCode, prefix, number) {
  const bban = String(bankCode).padStart(4, '0') + String(prefix || '').padStart(6, '0') + String(number).padStart(10, '0');
  const check = 98 - mod97(`${bban}SK00`);
  return `SK${String(check).padStart(2, '0')}${bban}`;
}

/** Posledné 4 znaky čísla účtu alebo karty. */
export function lastFour(text) {
  const clean = normalizeIban(text).replace(/[^A-Z0-9]/g, '');
  return clean.length >= 4 ? clean.slice(-4) : null;
}
