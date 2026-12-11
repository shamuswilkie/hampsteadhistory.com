// Small helpers shared by the other files

// Fetch a JSON file and pass the data to callback. Checked with the server
// every time ("no-cache": a quick "not changed" when it hasn't), since the
// server doesn't say how long a copy may be kept and browsers would otherwise
// guess, and keep showing old data after an update
export function fetchJSON(url, callback) {
    fetch(url, { cache: "no-cache" })
        .then(response => response.json())
        .then(data => {
            callback(data);
        })
        .catch(error => {
            console.error("Error fetching JSON: ", error);
        });
}

// Phones and small screens: the same test the CSS uses for the gear button
// (app/css/panel.css) and the row of map buttons (app/css/base.css)
export const smallScreen = window.matchMedia("(max-width: 768px), (hover: none) and (pointer: coarse)");

const AUTO_CLOSE_MS = 8000; // Time with no use before a pop-out panel closes (small screens)

// Pop-out panels (settings, basemap list) close when the user taps or clicks
// anywhere outside them and, on phones and small screens, after a pause.
// Using the panel restarts the countdown.
//   parts:  the elements that count as "inside" (the panel, its button)
//   close:  closes the panel
//   isOpen: true while it's open
// Returns restart(), to call when the panel opens or is used.
export function autoClose(parts, close, isOpen) {
    let timer = null;

    function restart() {
        clearTimeout(timer);
        if (isOpen() && smallScreen.matches) timer = setTimeout(close, AUTO_CLOSE_MS);
    }

    parts.forEach(function (el) {
        ["pointerdown", "keydown", "input", "wheel", "scroll"].forEach(function (evt) {
            el.addEventListener(evt, restart, true);
        });
    });

    document.addEventListener("pointerdown", function (e) {
        if (isOpen() && !parts.some(el => el.contains(e.target))) close();
    }, true);

    return restart;
}
