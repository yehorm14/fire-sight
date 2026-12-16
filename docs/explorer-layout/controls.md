# Explorer browser audit

The [375 px smoke script](../../frontend/fire_website/scripts/check-explorer-controls.mjs) exercises the actual Chromium touch layout. It checks map controls in both themes, retry targets with the legend and sheet open or closed, the single-scroll point popup, a Glasgow event date in a US-locale browser, and ward navigation with its history and focus.

Use the released local backend data. From the repository root, start the backend on localhost port 18692 with `CORS_ORIGINS` set to the frontend origin `http://localhost:15692`.

```sh
CORS_ORIGINS=http://localhost:15692 python -m uvicorn main:app --app-dir backend --host localhost --port 18692
```

In another terminal, run the following from the repository root. The test deliberately fails the first forecast, ward and premises requests and prevents the OpenFreeMap Liberty street style (the light theme; the night theme uses OpenFreeMap Dark) from loading in its own browser session.

```sh
VITE_BACKEND_URL=http://localhost:18692 VITE_EVENTS_DEMO=true \
  npm --prefix frontend/fire_website run dev -- --host localhost --port 15692 --strictPort
```

With Playwright and its Chromium browser installed, run this in another terminal.

```sh
node frontend/fire_website/scripts/check-explorer-controls.mjs
```

For a separate Playwright install, set `FIRE_SIGHT_PLAYWRIGHT_MODULE` to the path of its `playwright/index.mjs`. Set `FIRE_SIGHT_FRONTEND_URL` and `FIRE_SIGHT_BACKEND_URL` for other local ports. An optional `FIRE_SIGHT_BROWSER_SCREENSHOTS` directory receives the recovery and premise screenshots.

The production-build check at 375 × 812 used the released local ward data and Demo events. The browser hit-tested the simultaneous forecast, ward, premises and street recovery actions. It then checked street and premises recovery in peek, half and full with the legend open and closed. It checked the 44 px dimensions of primary targets and 24 px dimensions of the rendered secondary controls. The map's irregular ward polygons also remain available through the named ward search.

At 390 × 844 in Chromium with the boundaries-only map and the Anderston/City/Yorkhill sheet at peek, the full map canvas was 844 CSS px high. The space between the top controls and the sheet was 596 CSS px (70.6% of the viewport).

[Recovery and attribution](recovery-375.jpg) · [Premise popup ward action](premise-375.jpg)
