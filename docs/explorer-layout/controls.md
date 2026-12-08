# Explorer browser audit

The [375 px smoke script](../../frontend/fire_website/scripts/check-explorer-controls.mjs) exercises the actual Chromium touch layout. It checks map controls in both themes, retry targets with the legend and sheet open or closed, the single-scroll point popup, a Glasgow event date in a US-locale browser, and ward navigation with its history and focus.

Use the released local backend data. Start the backend on localhost port 18692 (with CORS set to `http://localhost:15692`) and run the following from the repository root. The test deliberately fails the first premises request and prevents the external Day street style from loading in its own browser session.

```sh
VITE_BACKEND_URL=http://localhost:18692 VITE_EVENTS_DEMO=true \
  npm --prefix frontend/fire_website run dev -- --host localhost --port 15692 --strictPort
```

With Playwright and its Chromium browser installed, run this in another terminal.

```sh
node frontend/fire_website/scripts/check-explorer-controls.mjs
```

For a separate Playwright install, set `FIRE_SIGHT_PLAYWRIGHT_MODULE` to the path of its `playwright/index.mjs`. Set `FIRE_SIGHT_FRONTEND_URL` and `FIRE_SIGHT_BACKEND_URL` for other local ports. An optional `FIRE_SIGHT_BROWSER_SCREENSHOTS` directory receives the recovery and premise screenshots.
