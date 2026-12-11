// Odtlačky (SHA-256). Celé čísla účtov sa neukladajú – na porovnanie stačí odtlačok.
// Odtlačky účtov sú „osolené“ náhodným kľúčom uloženým len v tomto zariadení,
// takže z nich nikto nezistí pôvodné číslo účtu ani skúšaním.

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomHex(bytes = 16) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${randomHex(4)}`;
}

/** Náhodný kľúč tohto zariadenia (vytvorí sa pri prvom použití a ide aj do zálohy). */
export async function getHashSalt(db) {
  const existing = await db.getMeta('hashSalt');
  if (existing) return existing;
  const salt = randomHex(16);
  await db.setMeta('hashSalt', salt);
  return salt;
}

/** Odtlačok napr. IBAN-u: keyedHash(salt, 'iban', 'SK31…') → 'iban_3f2a…' */
export async function keyedHash(salt, kind, value) {
  return `${kind}_${(await sha256Hex(`${salt}|${kind}|${value}`)).slice(0, 32)}`;
}
