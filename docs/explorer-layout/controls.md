# Explorer browser audit

The [375 px smoke script](../../frontend/fire_website/scripts/check-explorer-controls.mjs) exercises the actual Chromium touch layout. It checks map controls in both themes, retry targets with the legend and sheet open or closed, the single-scroll point popup, a Glasgow event date in a US-locale browser, and ward navigation with its history and focus. At 320 × 568 it also checks that a popup's heading and close button stay uncovered in two cases: a popup opened while the street map notice is still up, and one opened while the street map is loading, both before and after it loads. At 375 × 553 and 360 × 560, with the street map notice up, it checks that a popup's close button is not under the map tools. It also opens one premises popup at 1440 × 900 and checks that nothing covers its heading, close button or advice button.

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

The production-build check at 375 × 812 used the released local ward data and Demo events. The browser hit-tested the simultaneous forecast, ward, premises and street recovery actions. It then checked street and premises recovery in peek, half and full with the legend open and closed. It checked the 44 px dimensions of primary targets and 24 px dimensions of the rendered secondary controls. The map's irregular ward polygons also remain available through the named ward search.

At 390 × 844 in Chromium with the boundaries-only map and the Anderston/City/Yorkhill sheet at peek, the full map canvas was 844 CSS px high. The space between the top controls and the sheet was 596 CSS px (70.6% of the viewport).

[Recovery and attribution](recovery-375.jpg) · [Premise popup ward action](premise-375.jpg)
