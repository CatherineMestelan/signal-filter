# Launching the landing page

The website is the `docs/` folder: `index.html` (landing page), `privacy.html`, and `signal-filter.zip` (built by `build.ps1`). GitHub Pages publishes it straight from this repository.

## 1. Pick a newsletter service

The page doesn't store emails itself. Sign-ups go to a newsletter service, which keeps the list, sends the download email, handles unsubscribes, and is where you write the update emails and newsletter. Any service that gives you an **HTML embed form** works, for example Kit, MailerLite or Buttondown. Compare their free plans when you sign up; they change.

In the service:

1. Create a sign-up form and open its **HTML / embed code**.
2. Copy the form's `action="…"` URL and the `name="…"` of its email field.
3. Turn on **double opt-in** (a "confirm your email" message). It keeps fake addresses off your list and is the safe choice for subscribers in Switzerland and the EU.
4. Write the **welcome email** (sent after they confirm). Put the download link in it: `https://YOUR-SITE/signal-filter.zip`, plus the four install steps from the page.

## 2. Connect the page

Open `docs/index.html`, scroll to the `CONFIG` block near the bottom, and fill in:

```js
signupUrl: 'https://…the form action URL…',
emailField: 'email_address',   // the email field's name from the embed code
extraFields: {},               // any hidden inputs the embed code includes
```

Until `signupUrl` is filled in, the page runs in test mode: it shows the download but saves nothing.

## 3. Fill in the privacy notice

Replace the highlighted `[…]` placeholders in `docs/privacy.html`: your name, city and country, a contact email, the newsletter provider, and the date.

## 4. Publish the changes

Commit and push. GitHub Pages republishes the `docs` folder within a minute or two (Settings → Pages shows the address and the last deploy).

```
git add -A
git commit -m "Connect sign-up form"
git push
```

Before sharing the link, sign up once yourself to check that the confirmation and welcome emails arrive and the download works.

## Releasing an update

1. Change the code, then raise `"version"` in `manifest.json` (2.0.1 → 2.0.2).
2. Run `powershell -ExecutionPolicy Bypass -File build.ps1` to rebuild `docs/signal-filter.zip`.
3. Update `version` (and `zipSize` if it changed) in the `CONFIG` block of `docs/index.html`.
4. Commit and push.
5. Email your list from the newsletter service: what changed, the download link, and the three update steps (replace the folder, click reload on the extensions page, refresh LinkedIn).

## Not in the repository

`test/` is listed in `.gitignore`: `test/scorer.test.mjs` contains real posts copied from a LinkedIn feed during development, so it stays on this computer.
