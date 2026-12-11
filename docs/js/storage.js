// Trvalé úložisko: požiada zariadenie, aby dáta appky samo od seba nemazalo.

export function isStandalone() {
  const media = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(media || window.navigator.standalone === true);
}

/** iPhone alebo iPad (aj iPad, ktorý sa prehliadaču hlási ako Mac). */
export function isIos() {
  const nav = window.navigator;
  return /iPhone|iPad|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

export async function storageStatus() {
  const storage = navigator.storage;
  const status = { supported: Boolean(storage && storage.persist), persisted: false, usage: null, quota: null };
  try {
    if (storage?.persisted) status.persisted = await storage.persisted();
  } catch { /* nepodporované */ }
  try {
    if (storage?.estimate) {
      const estimate = await storage.estimate();
      status.usage = estimate.usage ?? null;
      status.quota = estimate.quota ?? null;
    }
  } catch { /* nepodporované */ }
  return status;
}

/** Požiada o trvalé úložisko (pri prvom spustení a potom pri každom ďalšom, kým nie je povolené). */
export async function requestPersistentStorage(db) {
  const storage = navigator.storage;
  if (!storage?.persist) return false;
  if (await storage.persisted()) return true;
  const granted = await storage.persist();
  if (!(await db.getMeta('persistFirstRequestedAt'))) {
    await db.setMeta('persistFirstRequestedAt', new Date().toISOString());
  }
  await db.setMeta('persistLastResult', granted);
  return granted;
}
