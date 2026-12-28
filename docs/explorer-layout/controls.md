# Explorer browser audit

The [smoke script](../../frontend/fire_website/scripts/check-explorer-controls.mjs) runs three pages side by side in Chromium.

- **The ward map at 375 × 812, touch.** With the forecast, ward, premises and street requests all failing at once, every notice in the drop can be reached and retried. The primary controls are at least 44 px and the rest at least 24 px, in both themes. The menu's three tabs, the credits, the point popup (one scrolling part, a Glasgow date in a US-locale browser) and the ward button in it are checked, with the address and the focus after each step. At 320 × 568, 375 × 553 and 360 × 560 a popup opens with its heading and close button clear of the glass.
- **The ward map at 1440 × 900.** Nothing covers a premises popup's heading, close button or advice button.
- **The overview from 320 × 568 to 1440 × 900.** The menu, the two ways in and the five wards can be pressed and are at least 44 px, no ward of the model is hidden whole, and nothing scrolls sideways.

CI runs it on every pull request (`explorer-controls` job in `.github/workflows/ci.yml`); a failed touch-target, focus or recovery assertion fails the job.

To run it locally, use the released local backend data. From the repository root, start the backend on localhost port 18692 with `CORS_ORIGINS` set to the frontend origin `http://localhost:15692`. The test deliberately fails the first forecast, ward and premises requests and prevents the OpenFreeMap Liberty street style (the light theme; the night theme uses OpenFreeMap Dark) from loading in its own browser session.

```sh
CORS_ORIGINS=http://localhost:15692 python -m uvicorn main:app --app-dir backend --host localhost --port 18692
```

Then, in another terminal, install Playwright's Chromium once, build with the check's settings and run the check. `npm run check:controls` serves `dist/` on port 15692 with the same headers as `vercel.mjs` (Content Security Policy included, with the local API allowed over loopback HTTP) and runs the script against it.

```sh
cd frontend/fire_website
npx playwright install chromium   # once; add --with-deps on a fresh Linux machine
export VITE_BACKEND_URL=http://localhost:18692 VITE_EVENTS_DEMO=true
npm run build && npm run check:controls
```

Playwright is a pinned dev dependency. To use a separate Playwright install, set `FIRE_SIGHT_PLAYWRIGHT_MODULE` to the path of its `playwright/index.mjs`. Set `FIRE_SIGHT_FRONTEND_URL` and `FIRE_SIGHT_BACKEND_URL` for other local ports (rebuild with the matching `VITE_BACKEND_URL`). An optional `FIRE_SIGHT_BROWSER_SCREENSHOTS` directory receives the recovery and premise screenshots. To run the script against the Vite dev server instead, start `npm run dev -- --host localhost --port 15692 --strictPort` with the same `VITE_*` values and run `node scripts/check-explorer-controls.mjs`.

The map's irregular ward polygons are also available through the ward choice in the drop, which is a native list.

[Recovery and attribution](recovery-375.jpg) · [Premise popup ward action](premise-375.jpg)
