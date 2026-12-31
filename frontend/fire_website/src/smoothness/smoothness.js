const SLOWEST_SCREEN_MS = 2_000;
const MOST_ERRORS = 5;
const LONGEST_MESSAGE = 200;

function browserName(agent) {
  if (/Firefox|FxiOS/.test(agent)) return 'firefox';
  if (/Edg/.test(agent)) return 'edge';
  if (/Chrome|CriOS/.test(agent)) return 'chrome';
  return /Safari/.test(agent) ? 'safari' : 'other';
}

const ADDRESS = /\b(?:https?|blob):\S+|\/data\/[\w./-]*\w/g;
/** The code of an area or a ward, a map file of a city such as london/3_4, or a pair of degrees. */
const PLACE = /\b[ENSW]\d{8}\b|\b[\w-]+\/-?\d+_-?\d+\b|-?\d{1,3}\.\d+,\s*-?\d{1,3}\.\d+/g;

/** What an error says, without the addresses and places in it: those can tell where somebody looked. */
export function errorText(error) {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(ADDRESS, '(address)').replace(PLACE, '(place)').slice(0, LONGEST_MESSAGE);
}

/**
 * How smooth one visit is: how soon the map is there, how evenly it moves, how long the page takes to react to
 * a press, how long the server takes, and what fails. It holds no place, no ward and nothing about who is looking.
 */
export function createSmoothness({ now = () => performance.now(), hidden = () => document.hidden } = {}) {
  let measures;
  let errors;
  let layers;
  let again = false;
  let mapState = 'loading';
  let wasHidden = hidden();
  let frames;
  const clear = () => {
    measures = {};
    errors = [];
    layers = new Set();
    frames = { count: 0, time: 0, longest: 0 };
  };
  clear();
  const keepLongest = (name, ms) => { measures[name] = Math.max(measures[name] ?? 0, ms); };

  return {
    firstPaint(ms) {
      if (!wasHidden) measures.first_ms = ms;
    },
    mapReady() {
      if (mapState !== 'loading') return;
      mapState = 'ready';
      if (!wasHidden) measures.ready_ms = now();
    },
    mapFailed(reason) { mapState = reason; },
    layerFailed(id) { layers.add(id); },
    /** One frame while the map moves, and the time since the one before it. */
    frame(ms) {
      if (ms > SLOWEST_SCREEN_MS && hidden()) return;
      frames.count += 1;
      frames.time += ms;
      frames.longest = Math.max(frames.longest, ms);
    },
    pressed(ms) { keepLongest('press_ms', ms); },
    serverAnswered(ms) { keepLongest('server_ms', ms); },
    serverFailed() { measures.server_failed = 1; },
    error(error) {
      const text = errorText(error);
      if (errors.length < MOST_ERRORS && !errors.includes(text)) errors.push(text);
    },
    hide() { wasHidden = true; },
    /** What has been measured since the last report, or null when there is nothing new to tell. */
    take({ screen, browser }) {
      if (frames.count) {
        measures.fps = 1000 * frames.count / frames.time;
        measures.longest_frame_ms = frames.longest;
      }
      const news = Object.keys(measures).length + errors.length + layers.size;
      if (again && !news) return null;
      const report = {
        kind: again ? 'more' : 'visit', screen, browser, map: mapState,
        ...Object.fromEntries(Object.entries(measures).map(([name, value]) => [name, Math.round(value)])),
        layers: [...layers], errors,
      };
      again = true;
      clear();
      return report;
    },
  };
}

export const smoothness = createSmoothness();

/** Measures the frames while the map moves. When it rests nothing is asked of the browser. */
export function watchFrames(map, to = smoothness) {
  let last = null;
  let request = 0;
  const step = (time) => {
    if (last !== null) to.frame(time - last);
    last = time;
    request = requestAnimationFrame(step);
  };
  const stop = () => {
    cancelAnimationFrame(request);
    request = 0;
    last = null;
  };
  map.on('movestart', () => { if (!request) request = requestAnimationFrame(step); });
  map.on('moveend', stop);
  map.on('remove', stop);
}

/** A browser without this kind of entry only leaves its number out. */
function observe(type, read, options) {
  try {
    new PerformanceObserver((list) => list.getEntries().forEach(read)).observe({ type, buffered: true, ...options });
  } catch (error) {
    console.debug(error);
  }
}

/** Collects for as long as the page is open and sends when it is put away, the last moment a phone gives. */
export function reportSmoothness(to = smoothness) {
  observe('paint', ({ name, startTime }) => { if (name === 'first-contentful-paint') to.firstPaint(startTime); });
  observe('event', ({ interactionId, duration }) => { if (interactionId) to.pressed(duration); }, { durationThreshold: 16 });
  window.addEventListener('error', ({ error, message }) => to.error(error ?? message));
  window.addEventListener('unhandledrejection', ({ reason }) => to.error(reason));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    to.hide();
    const report = to.take({
      screen: Math.min(window.innerWidth, window.innerHeight) < 600 ? 'phone' : 'large',
      browser: browserName(navigator.userAgent),
    });
    if (report) navigator.sendBeacon?.('/api/smoothness', JSON.stringify(report));
  });
}

/** Only a published site has the address that takes the reports. */
export const isPublished = ({ hostname }) => import.meta.env.PROD && !['localhost', '127.0.0.1'].includes(hostname);
