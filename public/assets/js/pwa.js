/* Registers the offline service worker (needs https:// or localhost). */
(function () {
  const base = document.currentScript.src;
  if (!('serviceWorker' in navigator)) return;
  const ok =
    location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!ok) return;
  addEventListener('load', () => {
    navigator.serviceWorker
      // updateViaCache 'none': always check the server for a newer sw.js.
      .register(new URL('../../sw.js', base), { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => {});
  });
})();
