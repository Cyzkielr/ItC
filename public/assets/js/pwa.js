/* Registers the offline service worker (needs https:// or localhost). */
(function () {
  const base = document.currentScript.src;
  if (!('serviceWorker' in navigator)) return;
  const ok =
    location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (ok)
    addEventListener('load', () =>
      navigator.serviceWorker.register(new URL('../../sw.js', base)).catch(() => {})
    );
})();
