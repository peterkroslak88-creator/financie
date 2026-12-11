// Registrácia service workera (offline režim) a ponuka novej verzie appky.
// Nová verzia sa nainštaluje na pozadí a použije sa až po ťuknutí na „Aktualizovať“.
// Dáta v databáze sa pri tom nemenia – service worker ukladá len súbory appky.

export async function registerServiceWorker({ onUpdateReady }) {
  if (!('serviceWorker' in navigator)) return null;

  let updateRequested = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested) return;
    updateRequested = false;
    window.location.reload();
  });

  const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });

  const offer = (worker) => onUpdateReady(() => {
    updateRequested = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  });

  if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);

  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
    });
  });

  // Keď sa appka vráti do popredia, skontroluje, či nie je k dispozícii nová verzia.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  });

  return registration;
}
