# Contribute form: setting up where submissions go

The site's "Contribute" form (`assets/contribute/contribute.js`) sends each
submission to a small Google Apps Script web app in your Google account. It
puts a row in a Google Sheet, saves the files in a private Drive folder, and
emails you. This is a one-time setup, about five minutes.

1. Signed in to the Google account that should receive submissions, go to
   <https://script.google.com> and click **New project**. Name it
   "Hampstead History submissions".
2. Delete what's in `Code.gs` and paste in all of `Code.gs` from this folder.
   Save (the disk icon).
3. Choose **setup** in the function list at the top and click **Run**. Google
   asks you to authorize it: choose your account, then **Advanced ▸ Go to
   Hampstead History submissions (unsafe)** ▸ **Allow**. ("Unsafe" only means
   Google hasn't reviewed your own script.) It can then use your Drive, Sheets
   and email. The log shows the new Sheet and folder.
4. Click **Deploy ▸ New deployment**. Click the gear next to "Select type" and
   choose **Web app**. Set:
   - Description: Contribute form
   - Execute as: **Me**
   - Who has access: **Anyone**

   Click **Deploy**, and copy the **Web app URL** (it ends in `/exec`).
5. Send that URL to Claude, or put it in `ENDPOINT` near the top of
   `assets/contribute/contribute.js`. Until then the form says submissions
   aren't switched on yet.

## Later

- **Changing the script:** paste the new code, save, then **Deploy ▸ Manage
  deployments ▸ (pencil) ▸ Version: New version ▸ Deploy**. The URL stays the
  same. (A *New deployment* would make a new URL.)
- **The Sheet:** one row per submission. The last column, Status, starts as
  "New": change it as you go ("Added", "Asked for more", …).
- **Files:** each submission's files are in their own folder (named by date
  and sender) inside "Hampstead History submissions" in your Drive. Only you
  can see them.
- **Limits:** about 30 MB of files per submission (the form checks); Google
  lets a personal account send about 100 emails a day, far more than needed.
