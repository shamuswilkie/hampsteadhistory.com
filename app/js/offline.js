// Offline storage: starts the service worker (sw.js), which keeps viewed tiles
// and the site's files in the browser so they load instantly and work offline.
// See sw.js for what is and isn't kept.

export function setupOffline() {
    if (!("serviceWorker" in navigator)) return; // Very old browsers: the map just works online

    // sw.js is at the site's top level (relative to this file: app/js/ -> ../../),
    // so it covers every page of the site
    navigator.serviceWorker.register(new URL("../../sw.js", import.meta.url)).catch(function (err) {
        console.warn("Offline storage unavailable:", err);
    });

    // On the first visit the page starts loading before the service worker is
    // running, so those files and tiles don't pass through it. Send it the
    // address of everything the page loads during its first minute (including
    // what has already loaded); it stores whatever it doesn't have yet.
    navigator.serviceWorker.ready.then(function (registration) {
        let pending = [];
        let timer = null;

        function send() {
            timer = null;
            if (pending.length && registration.active) {
                registration.active.postMessage({ type: "store", urls: pending, page: location.href });
            }
            pending = [];
        }

        const observer = new PerformanceObserver(function (list) {
            list.getEntries().forEach(function (e) { pending.push(e.name); });
            if (!timer) timer = setTimeout(send, 1000); // Send in batches, once a second
        });
        observer.observe({ type: "resource", buffered: true }); // buffered: includes what already loaded

        setTimeout(function () { observer.disconnect(); send(); }, 60000);
    });

    // Ask the browser not to clear the stored tiles when it's short of space.
    // Browsers decide this themselves; if refused, tiles are still stored but may be cleared.
    if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(function () {});
    }
}
