// Visitor counting with GoatCounter (stats: https://hampsteadhistory.goatcounter.com).
//
// Counts one visit per page load, and only on the live site (hampsteadhistory.com),
// never on the sandbox, a local copy or the editor. It sends just the page's
// address (no ?… or #…), its title, the referring site and the screen size, as a
// single image request to GoatCounter: no cookies, and no outside script is loaded.
//
// To stop counting your own visits on a device, open
// https://hampsteadhistory.com/#nocount once (open it again to count them again).
//
// Loaded by index.html and by app/boot.js (the map pages).

(function () {
    const KEY = "hampsteadHistory.noCount";
    try {
        if (location.hash === "#nocount") {
            if (localStorage.getItem(KEY)) {
                localStorage.removeItem(KEY);
                alert("Visits from this browser will be counted again.");
            } else {
                localStorage.setItem(KEY, "1");
                alert("Visits from this browser won't be counted.");
            }
            history.replaceState(history.state, "", location.pathname + location.search);
        }
        if (localStorage.getItem(KEY)) return;
    } catch (err) { /* No storage: count as usual */ }

    if (!/^(www\.)?hampsteadhistory\.com$/i.test(location.hostname)) return;
    if (document.documentElement.dataset.preset === "edit") return;
    if (navigator.webdriver || document.visibilityState === "prerender") return;

    const params = new URLSearchParams({
        p: location.pathname,
        t: document.title,
        r: document.referrer,
        s: [screen.width, screen.height, window.devicePixelRatio || 1].join(","),
        rnd: Math.random().toString(36).slice(2)
    });
    new Image().src = "https://hampsteadhistory.goatcounter.com/count?" + params;
})();
