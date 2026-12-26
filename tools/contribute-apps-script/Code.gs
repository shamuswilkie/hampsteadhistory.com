// Hampstead History: where the site's "Contribute" form sends its submissions.
//
// A Google Apps Script web app that runs in the site owner's Google account.
// Each submission from assets/contribute/contribute.js:
//   • adds a row to the "Hampstead History submissions" Google Sheet,
//   • saves its files in a folder of their own inside the private
//     "Hampstead History submissions" Drive folder, and
//   • emails the owner (the account this script runs as), with Reply-To set to
//     the person who sent it, so a reply goes straight to them.
//
// Setting it up: see README.md beside this file.

const SHEET_NAME = "Hampstead History submissions";
const FOLDER_NAME = "Hampstead History submissions";
const MAX_FILES = 3;
const MIN_SECONDS = 4;            // Faster than this is a bot
const MAX_PER_HOUR = 10;          // From one email address

const COLUMNS = ["Received", "ID", "What", "Name", "Email", "Phone",
    "About", "Message",
    "What it shows", "Address or location", "Year", "Type", "Photographer or publisher", "Where it came from",
    "Contributed by credit", "Written or printed on it", "Notes", "Permission",
    "Files", "Folder", "Page", "Browser", "Status"];

// Run once from the editor (Run ▸ setup): makes the Sheet and the folder and
// remembers them. Running it again does nothing if they're already there.
function setup() {
    const props = PropertiesService.getScriptProperties();
    let sheetId = props.getProperty("sheetId");
    let folderId = props.getProperty("folderId");
    if (!sheetId) {
        const ss = SpreadsheetApp.create(SHEET_NAME);
        const sheet = ss.getSheets()[0];
        sheet.setName("Submissions");
        sheet.appendRow(COLUMNS);
        sheet.setFrozenRows(1);
        sheet.getRange(1, 1, 1, COLUMNS.length).setFontWeight("bold");
        sheetId = ss.getId();
        props.setProperty("sheetId", sheetId);
    }
    if (!folderId) {
        folderId = DriveApp.createFolder(FOLDER_NAME).getId();
        props.setProperty("folderId", folderId);
    }
    Logger.log("Sheet: " + SpreadsheetApp.openById(sheetId).getUrl());
    Logger.log("Folder: " + DriveApp.getFolderById(folderId).getUrl());
}

// Opening the web app's address in a browser just says it's there
function doGet() {
    return ContentService.createTextOutput("Hampstead History submissions: this address takes the site's Contribute form.");
}

function doPost(e) {
    try {
        const d = JSON.parse(e.postData.contents);
        // Bots: the hidden field filled in, or the form sent too fast. Told it worked, saved nowhere
        if (d.website || Number(d.seconds) < MIN_SECONDS) return reply({ ok: true });

        const text = k => String(d[k] == null ? "" : d[k]).trim().slice(0, 5000);
        const kind = d.kind === "photo" ? "photo" : "feedback";
        if (!text("name")) return reply({ ok: false, error: "Name missing" });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text("email"))) return reply({ ok: false, error: "Email missing" });
        if (kind === "feedback" && !text("message")) return reply({ ok: false, error: "Message missing" });
        const files = Array.isArray(d.files) ? d.files : [];
        if (kind === "photo" && (!files.length || files.length > MAX_FILES)) return reply({ ok: false, error: "Files missing" });
        if (kind === "photo" && !d.permission) return reply({ ok: false, error: "Permission missing" });

        // A few an hour from one address at most
        const cache = CacheService.getScriptCache();
        const key = "n:" + text("email").toLowerCase();
        const count = Number(cache.get(key) || 0);
        if (count >= MAX_PER_HOUR) return reply({ ok: false, error: "Too many at once; please try again later" });
        cache.put(key, String(count + 1), 3600);

        const props = PropertiesService.getScriptProperties();
        const sheet = SpreadsheetApp.openById(props.getProperty("sheetId")).getSheets()[0];
        const now = new Date();
        const zone = Session.getScriptTimeZone();
        const id = Utilities.formatDate(now, zone, "yyyy-MM-dd-HHmmss") + "-" + text("name").replace(/[^A-Za-z0-9]+/g, "").slice(0, 20);

        // Files: in a folder of their own
        let folderUrl = "";
        const fileLinks = [];
        if (files.length) {
            const lock = LockService.getScriptLock();
            lock.waitLock(20000);
            let folder;
            try { folder = DriveApp.getFolderById(props.getProperty("folderId")).createFolder(id); }
            finally { lock.releaseLock(); }
            folderUrl = folder.getUrl();
            files.forEach(function (f, i) {
                const name = String(f.name || "file-" + (i + 1)).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
                const blob = Utilities.newBlob(Utilities.base64Decode(String(f.data || "")), String(f.type || "application/octet-stream"), name);
                fileLinks.push(folder.createFile(blob).getUrl());
            });
        }

        sheet.appendRow([now, id, kind === "photo" ? "Photo" : "Feedback", text("name"), text("email"), text("phone"),
            text("about"), text("message"),
            text("subject"), text("address"), text("year"), text("type"), text("publisher"), text("origin"),
            text("credit"), text("printed"), text("notes"), kind === "photo" ? "Yes" : "",
            fileLinks.join("\n"), folderUrl, text("page"), text("browser"), "New"]);

        // The email to the owner
        const lines = [
            (kind === "photo" ? "A photo was sent" : "Feedback was sent") + " through hampsteadhistory.com.",
            "",
            "From: " + text("name") + " <" + text("email") + ">" + (text("phone") ? ", " + text("phone") : "")
        ];
        if (kind === "feedback") {
            if (text("about")) lines.push("About: " + text("about"));
            lines.push("", text("message"));
        } else {
            [["What it shows", "subject"], ["Address or location", "address"], ["Year", "year"], ["Type", "type"],
             ["Photographer or publisher", "publisher"], ["Where it came from", "origin"], ["Contributed by", "credit"],
             ["Written or printed on it", "printed"], ["Notes", "notes"]].forEach(function (p) {
                if (text(p[1])) lines.push(p[0] + ": " + text(p[1]));
            });
            lines.push("", "Files (" + fileLinks.length + "): " + folderUrl);
        }
        lines.push("", "Page: " + text("page"), "All submissions: " + SpreadsheetApp.openById(props.getProperty("sheetId")).getUrl());
        MailApp.sendEmail({
            to: Session.getEffectiveUser().getEmail(),
            replyTo: text("email"),
            subject: "Hampstead History: " + (kind === "photo" ? "photo from " : "feedback from ") + text("name"),
            body: lines.join("\n")
        });

        return reply({ ok: true, id: id });
    } catch (err) {
        return reply({ ok: false, error: "Server problem" });
    }
}

function reply(obj) {
    return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
