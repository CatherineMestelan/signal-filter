# Launching the landing page

The website is the `docs/` folder: `index.html` (landing page), `privacy.html`, and `signal-filter.zip` (built by `build.ps1`). GitHub Pages publishes it straight from this repository.

## 1. Where the emails go: a Google Form

GitHub Pages only shows the page; it can't store anything. Sign-ups are sent to a Google Form, and each email lands as a row in its responses (and in a Google Sheet if you link one).

1. At forms.google.com, create a blank form called "Signal Filter sign-ups" with one **Short answer** question: "Email".
2. In **Settings → Responses**, set "Collect email addresses" to **Do not collect** and make sure sign-in is **not** required. (The page sends the email itself; Google's own collection would ask visitors to log in.)
3. Click **Send → link** and copy the form's address.

## 2. Connect the page

Give the form link to Claude, or do it yourself: open the form, use **⋮ → Get pre-filled link**, type a test email, and copy the link. It contains `entry.123456789=…`. Then in `docs/index.html`, in the `CONFIG` block near the bottom:

```js
signupUrl: 'https://docs.google.com/forms/d/e/FORM-ID/formResponse',
emailField: 'entry.123456789',
```

Until `signupUrl` is filled in, the page runs in test mode: it shows the download but saves nothing.

To read the sign-ups: open the form → **Responses** (or **Link to Sheets** for a spreadsheet).

## 3. Fill in the privacy notice

Replace the highlighted `[…]` placeholders in `docs/privacy.html`: your name, city and country, and a contact email.

## 4. Publish the changes

Commit and push. GitHub Pages republishes the `docs` folder within a minute or two (Settings → Pages shows the address and the last deploy).

```
git add -A
git commit -m "Connect sign-up form"
git push
```

Before sharing the link, sign up once yourself and check that your email shows up in the form's responses.

## Releasing an update

1. Change the code, then raise `"version"` in `manifest.json` (2.0.1 → 2.0.2).
2. Run `powershell -ExecutionPolicy Bypass -File build.ps1` to rebuild `docs/signal-filter.zip`.
3. Update `version` (and `zipSize` if it changed) in the `CONFIG` block of `docs/index.html`.
4. Commit and push.
5. Email the people in your sign-up sheet (put them in **Bcc** so they don't see each other's addresses): what changed, the download link, and the three update steps (replace the folder, click reload on the extensions page, refresh LinkedIn).

## Not in the repository

`test/` is listed in `.gitignore`: `test/scorer.test.mjs` contains real posts copied from a LinkedIn feed during development, so it stays on this computer.
