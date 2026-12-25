import { Pane } from 'react-leaflet';
import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import PointMarker from './PointMarker';
import MapNotice from './MapNotice';
import { keepFocus } from '../City3D/keepFocus';
import { EVENTS_API_URL, EVENTS_DEMO_MODE } from '../../config';
import { SERVER_WAKE_HINT, useApiResource } from '../../useApiResource';
import { MIN_ATTENDANCE, isEventInWindow, parseEventRange } from './eventFeed';

// Feed bounds (documented in docs/DEPLOY.md): a larger response is refused before it is fully
// buffered, only the first records are read, and only the first markers in the window are drawn.
export const MAX_FEED_BYTES = 1_000_000;
export const MAX_FEED_RECORDS = 5_000;
export const MAX_EVENT_MARKERS = 200;
const FEED_TOO_LARGE = 'The events feed is too large to show.';

const eventAlertIcon = L.divIcon({
  className: 'event-marker-icon-root',
  html: `
    <div class="event-marker-badge" aria-hidden="true">
      <span class="event-marker-excl">!</span>
    </div>
  `,
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  popupAnchor: [0, -22]
});

// Illustrative sample events, shown only in explicit demo mode (VITE_EVENTS_DEMO=true).
// Dates are offsets from today so the demo always has upcoming events to show.
const localDateString = (daysFromToday) => {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const SAMPLE_EVENTS = [
  { id: 'evt-1', name: 'Glasgow City Marathon Expo', location: 'SEC Glasgow', days: 21, estimatedAttendance: 11000, lat: 55.8591, lng: -4.2887 },
  { id: 'evt-2', name: 'Summer Riverside Festival', location: 'Glasgow Green', days: 120, estimatedAttendance: 18000, lat: 55.8517, lng: -4.2369 },
  { id: 'evt-3', name: 'Innovation and Tech Summit', location: 'Scottish Event Campus', days: 240, estimatedAttendance: 7000, lat: 55.8598, lng: -4.288 },
  { id: 'evt-4', name: 'Winter Market Launch', location: 'George Square', days: 400, estimatedAttendance: 9500, lat: 55.8612, lng: -4.2518 }
];

// Built when the component mounts, not at module load, so dates track the current day.
const buildFallbackEvents = () =>
  SAMPLE_EVENTS.map(({ days, ...event }) => ({ ...event, date: localDateString(days) }));

const bigEvents = (events) => events.filter((e) => e.estimatedAttendance > MIN_ATTENDANCE);

const formatDay = (date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// A date-only end parses as exclusive when used as an end, so read it as a start to name the last day.
function eventDates({ date, endDate }) {
  const first = formatDay(parseEventRange(date).start);
  const last = endDate == null ? first : formatDay(parseEventRange(endDate).start);
  return first === last ? first : `${first} to ${last}`;
}

function eventText(value) {
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

function eventNumber(value) {
  return typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
}

const normalizeEvent = (event, idx) => {
  if (event === null || typeof event !== 'object' || Array.isArray(event)) return null;

  const lat = eventNumber(event.lat ?? event.latitude ?? event.coordinates?.lat);
  const lng = eventNumber(event.lng ?? event.longitude ?? event.coordinates?.lng);
  const date = event.date ?? event.eventDate ?? event.startDate;

  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 || !date) {
    return null;
  }

  return {
    id: eventText(event.id ?? `event-${idx}`),
    feedIndex: idx,
    name: eventText(event.name ?? event.title ?? 'Unnamed event'),
    location: eventText(event.location ?? event.venue ?? 'Location pending'),
    date,
    endDate: event.endDate ?? event.end_date ?? undefined,
    estimatedAttendance: eventNumber(
      event.estimatedAttendance ?? event.attendance ?? event.expectedAttendance ?? 0
    ),
    lat,
    lng
  };
};

/**
 * The events window runs from now for `months` calendar months, or to the end of the local
 * calendar date `until` ("YYYY-MM-DD") when that is given.
 */
const EventLayer = ({ months = 1, until, onStatus, showDemoNotice = true, noticeTarget }) => {
  const result = useApiResource(
    EVENTS_DEMO_MODE ? null : EVENTS_API_URL,
    'Events could not be loaded.',
    { external: true, maxBytes: MAX_FEED_BYTES, tooLargeMessage: FEED_TOO_LARGE },
  );
  const [now, setNow] = useState(() => new Date());
  const rawEvents = Array.isArray(result.data) ? result.data : result.data?.events;
  const invalidFeed = result.status === 'ready' && !Array.isArray(rawEvents);
  const error = invalidFeed ? 'The events feed returned an unreadable response.' : result.error;
  const events = useMemo(() => {
    if (EVENTS_DEMO_MODE) return bigEvents(buildFallbackEvents());
    if (!Array.isArray(rawEvents)) return [];
    return bigEvents(rawEvents.slice(0, MAX_FEED_RECORDS).map(normalizeEvent).filter((event) =>
      event && parseEventRange(event.date, event.endDate)
    ));
  }, [rawEvents]);
  const recordsTruncated = !EVENTS_DEMO_MODE && Array.isArray(rawEvents) && rawEvents.length > MAX_FEED_RECORDS;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const eventsInWindow = events.filter((event) => isEventInWindow(event, now, months, until));
  const filteredEvents = eventsInWindow.slice(0, MAX_EVENT_MARKERS);
  const markersTruncated = eventsInWindow.length > filteredEvents.length;
  const subsetNotice = [
    markersTruncated && `Showing the first ${MAX_EVENT_MARKERS} of ${eventsInWindow.length} events in this window.`,
    recordsTruncated && `The events feed is very large. Only its first ${MAX_FEED_RECORDS.toLocaleString('en-GB')} entries were processed.`,
  ].filter(Boolean).join(' ') || null;
  const layerStatus = error ? 'Could not load'
    : result.status === 'loading' ? (result.waking ? SERVER_WAKE_HINT : 'Loading…')
      : subsetNotice ? 'Showing a subset'
        : filteredEvents.length ? 'Available'
          : `No events over ${MIN_ATTENDANCE.toLocaleString('en-GB')} expected people in this window`;

  useEffect(() => {
    onStatus?.(layerStatus);
  }, [layerStatus, onStatus]);

  return (
    <>
      {EVENTS_DEMO_MODE && showDemoNotice && (
        <div className="event-feed-status event-feed-demo" role="note">
          Demo mode: sample events, not real data
        </div>
      )}
      <MapNotice target={noticeTarget}>
        {result.waking && <div className="event-feed-status" role="status">{SERVER_WAKE_HINT}</div>}
        {!error && subsetNotice && <div className="event-feed-status" role="status">{subsetNotice}</div>}
      {error && (
        <div className="event-feed-status event-feed-error" role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={(event) => {
              keepFocus(event.currentTarget, '.ward-map-explorer', '.map-options-opener');
              result.retry();
            }}
          >
            Retry
          </button>
        </div>
      )}
      </MapNotice>
    <Pane name="eventMarkersPane" style={{ zIndex: 550 }}>
      {filteredEvents.map((event) => (
        <PointMarker
          key={JSON.stringify([event.id, event.feedIndex])}
          position={[event.lat, event.lng]}
          icon={eventAlertIcon}
          label={(EVENTS_DEMO_MODE ? 'Sample event: ' : 'Event: ') + event.name}
          name={event.name}
          badge={EVENTS_DEMO_MODE ? 'Sample event' : 'Event feed'}
        >
          <div className="event-popup-grid">
            <p>
              <span>Location</span>
              <strong>{event.location}</strong>
            </p>
            <p>
              <span>Date</span>
              <strong>{eventDates(event)}</strong>
            </p>
            <p>
              <span>Estimated Attendance</span>
              <strong>{event.estimatedAttendance.toLocaleString()}</strong>
            </p>
          </div>

          <p className="event-popup-note">
            Estimated attendance from the selected event source.
          </p>
        </PointMarker>
      ))}
    </Pane>
    </>
  );
};

export default EventLayer;
