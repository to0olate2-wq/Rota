# Rota

Staff rota maker for Android. Answer nine questions about a team, pick a month, get a fair rota.
Works offline, asks for no permissions, and keeps everything on the phone.

- `web/` screens and `engine.js`, the scheduler. Shared with the browser version and a future iPhone app.
- `app/` the Android app around it: storage, saving, sharing, back button.
- `webtest/` scheduler tests, judged by separate code: `node webtest/engine.test.js`
- `.github/workflows/android.yml` builds the trial APK, then uses the app on an emulator.

## Rules for changes

- Never change `applicationId`, the file name `rota.json`, or the meaning of a saved field. New fields need a default that keeps old rotas working.
- Must rules always beat hours, fairness and requests.
- No release without the owner's yes. A failing test blocks it.
- The signing key is never committed. Losing it means the app can never be updated.

## Saved data

`{cfg, months}`. `cfg` holds the answers. Each month holds `leave`, `ask`, `fix`, `days` (cover on one date),
`x` (the rota), `lock` (hand-made changes), `cfg` (the answers it was made with), and `goal` and `fair`, which carry over to the next month.
