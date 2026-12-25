import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const cfg = vi.hoisted(() => ({ EVENTS_API_URL: 'https://feed.test/events', EVENTS_DEMO_MODE: false }))
vi.mock('../../config', () => cfg)
vi.mock('react-leaflet', () => ({
  Pane: ({ children }) => <div data-testid="pane">{children}</div>,
}))

vi.mock('./PointMarker', () => ({
  default: ({ name, children }) => <div data-testid="marker"><h3>{name}</h3>{children}</div>,
}))

import EventLayer, { MAX_EVENT_MARKERS, MAX_FEED_BYTES, MAX_FEED_RECORDS } from './EventLayer'

const pad = (n) => String(n).padStart(2, '0')
const dayOffset = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const ev = (id, date, attendance = 5000) => ({
  id, name: `Event ${id}`, date, lat: 55.86, lng: -4.25, estimatedAttendance: attendance,
})
// A real Response, so the bounded streaming reader is exercised.
const ok = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
// A response whose body arrives in chunks with no Content-Length header.
const chunked = (text, chunkSize = 64 * 1024) => {
  const bytes = new TextEncoder().encode(text)
  let offset = 0
  const body = new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close()
      controller.enqueue(bytes.slice(offset, offset + chunkSize))
      offset += chunkSize
    },
  })
  const response = new Response(body)
  expect(response.headers.get('content-length')).toBeNull()
  return { response, pulledBytes: () => Math.min(offset, bytes.length) }
}

describe('EventLayer feed states', () => {
  beforeEach(() => {
    cfg.EVENTS_API_URL = 'https://feed.test/events'
    cfg.EVENTS_DEMO_MODE = false
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps a successful empty feed empty (no invented events)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok([]))
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => {
      render(<EventLayer months={12} />)
    })
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('keeps a feed whose events are all filtered out empty', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      ok({ events: [ev('old', dayOffset(-30)), ev('small', dayOffset(2), 10)] })))
    await act(async () => {
      render(<EventLayer months={1} />)
    })
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it("shows today's date-only event", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('today', dayOffset(0))])))
    render(<EventLayer months={1} />)
    expect(await screen.findAllByTestId('marker')).toHaveLength(1)
  })

  it('presents a Glasgow event date in day–month–year order', async () => {
    const date = dayOffset(2)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('dated', date)])))
    render(<EventLayer months={1} />)

    const formatted = new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric',
    })
    expect(await screen.findByText(formatted)).toBeInTheDocument()
  })

  const shown = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
  const dateText = () => screen.getByText('Date').nextSibling.textContent

  it.each([
    ['a date-only range, naming the last day itself', dayOffset(2), dayOffset(4), 2, 4],
    ['a timed range over two days', `${dayOffset(2)}T18:00:00`, `${dayOffset(3)}T02:00:00`, 2, 3],
    ['a date-only end on the start day', dayOffset(2), dayOffset(2), 2, null],
    ['a timed start and end on one day', `${dayOffset(2)}T10:00:00`, `${dayOffset(2)}T22:00:00`, 2, null],
    ['no end', dayOffset(2), undefined, 2, null],
  ])('shows the dates for %s', async (_, date, endDate, first, last) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([{ ...ev('range', date), endDate }])))
    render(<EventLayer months={1} />)
    await screen.findByTestId('marker')
    expect(dateText()).toBe(last === null
      ? shown(dayOffset(first)) : `${shown(dayOffset(first))} to ${shown(dayOffset(last))}`)
  })

  it('says the empty window is empty only of events over 1,000 expected people', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('small', dayOffset(2), 1000)])))
    const onStatus = vi.fn()
    render(<EventLayer months={1} onStatus={onStatus} />)
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith(
      'No events over 1,000 expected people in this window'))
  })

  it('shows a failure with retry and recovers on retry', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(ok([ev('a', dayOffset(3))]))
    vi.stubGlobal('fetch', fetchMock)
    render(<EventLayer months={1} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded')
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByTestId('marker')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('treats an HTTP error as a failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }))
    render(<EventLayer months={1} />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('shows an error and retry for a malformed feed response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ events: {} })))
    render(<EventLayer months={1} />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
  })

  it('renders object text fields and keeps markers with shared feed IDs', async () => {
    const base = ev('shared', dayOffset(2))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([
        { ...base, name: { title: 'Object event' }, location: { area: 'Glasgow' } },
        { ...base, name: 'Other event' },
      ])))
      render(<EventLayer months={1} />)
      expect(await screen.findByRole('heading', { name: '[object Object]' })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Other event' })).toBeInTheDocument()
      expect(screen.getAllByTestId('marker')).toHaveLength(2)
      expect(log).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  it('updates the time window during a long-running session', async () => {
    vi.useFakeTimers()
    try {
      const now = new Date()
      vi.setSystemTime(now)
      const end = new Date(now.getTime() + 30_000).toISOString()
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('ending', end)])))
      await act(async () => render(<EventLayer months={1} />))
      expect(screen.getByRole('heading', { name: 'Event ending' })).toBeInTheDocument()

      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(screen.queryByRole('heading', { name: 'Event ending' })).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps valid events when the feed also contains invalid rows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      ok({ events: [null, ev('bad', '2026-02-31T12:00:00Z'), ev('good', dayOffset(1))] })))
    render(<EventLayer months={1} />)
    expect(await screen.findByText('Event good')).toBeInTheDocument()
    expect(screen.queryAllByTestId('marker')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows no events and no error when no feed is configured', () => {
    cfg.EVENTS_API_URL = ''
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<EventLayer months={18} />)
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('applies the expanded window when the horizon widens and narrows again', async () => {
    const future = (months) => {
      const d = new Date()
      d.setMonth(d.getMonth() + months)
      d.setDate(Math.min(d.getDate(), 28))
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([
      ev('soon', dayOffset(5)), ev('next-year', future(10)), ev('year-two', future(22)), ev('year-three', future(34)),
    ])))
    const { rerender } = render(<EventLayer months={1} />)
    expect(await screen.findByText('Event soon')).toBeInTheDocument()
    expect(screen.queryAllByTestId('marker')).toHaveLength(1)

    rerender(<EventLayer months={12} />)
    expect(screen.queryAllByTestId('marker')).toHaveLength(2)
    expect(screen.getByText('Event next-year')).toBeInTheDocument()

    rerender(<EventLayer months={24} />)
    expect(screen.queryAllByTestId('marker')).toHaveLength(3)
    expect(screen.getByText('Event year-two')).toBeInTheDocument()

    rerender(<EventLayer months={36} />)
    expect(screen.queryAllByTestId('marker')).toHaveLength(4)
    expect(screen.getByText('Event year-three')).toBeInTheDocument()

    rerender(<EventLayer months={1} />)
    expect(screen.queryAllByTestId('marker')).toHaveLength(1)
  })

  it('ends the window on the given date instead of counting months', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('soon', dayOffset(5)), ev('later', dayOffset(200))])))
    const { rerender } = render(<EventLayer months={36} until={dayOffset(100)} />)
    expect(await screen.findByText('Event soon')).toBeInTheDocument()
    expect(screen.queryAllByTestId('marker')).toHaveLength(1)

    rerender(<EventLayer months={1} until={dayOffset(300)} />)
    expect(screen.queryAllByTestId('marker')).toHaveLength(2)
  })

  it('defaults to a one-month window when no horizon is given', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('soon', dayOffset(5)), ev('later', dayOffset(100))])))
    render(<EventLayer />)
    expect(await screen.findByText('Event soon')).toBeInTheDocument()
    expect(screen.queryByText('Event later')).not.toBeInTheDocument()
  })

  it('uses labelled sample events only in explicit demo mode', async () => {
    cfg.EVENTS_API_URL = ''
    cfg.EVENTS_DEMO_MODE = true
    render(<EventLayer months={18} />)
    expect(await screen.findByRole('note')).toHaveTextContent('Demo mode')
    expect((await screen.findAllByTestId('marker')).length).toBeGreaterThan(0)
  })

  it('refuses a response whose declared length is over the limit without reading it', async () => {
    const json = vi.fn()
    const headers = new Headers({ 'content-length': String(MAX_FEED_BYTES + 1) })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers, body: null, json, text: json }))
    render(<EventLayer months={1} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('too large')
    expect(json).not.toHaveBeenCalled()
    expect(screen.queryAllByTestId('marker')).toHaveLength(0)
  })

  it('stops reading an oversized response that has no length header, and retries', async () => {
    const big = JSON.stringify([ev('a', dayOffset(3))]).padEnd(MAX_FEED_BYTES * 3, ' ')
    const oversized = chunked(big)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(oversized.response)
      .mockResolvedValueOnce(ok([ev('a', dayOffset(3))]))
    vi.stubGlobal('fetch', fetchMock)
    const onStatus = vi.fn()
    render(<EventLayer months={1} onStatus={onStatus} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The events feed is too large to show.')
    expect(oversized.pulledBytes()).toBeLessThan(MAX_FEED_BYTES * 2)
    // The status is reported from an effect, which can run after the DOM above has appeared.
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith('Could not load'))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByTestId('marker')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reads a chunked response within the limit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(chunked(JSON.stringify([ev('a', dayOffset(3))]), 16).response))
    render(<EventLayer months={1} />)
    expect(await screen.findAllByTestId('marker')).toHaveLength(1)
  })

  it('caps the markers shown and says the map shows a subset', async () => {
    const total = MAX_EVENT_MARKERS + 25
    const onStatus = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      ok(Array.from({ length: total }, (_, i) => ev(`m${i}`, dayOffset(2))))))
    render(<EventLayer months={1} onStatus={onStatus} />)
    expect(await screen.findByRole('status')).toHaveTextContent(
      `Showing the first ${MAX_EVENT_MARKERS} of ${total} events in this window.`)
    expect(screen.getAllByTestId('marker')).toHaveLength(MAX_EVENT_MARKERS)
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith('Showing a subset'))
  })

  it('processes only the first records of a very long feed and says so', async () => {
    const rows = Array.from({ length: MAX_FEED_RECORDS + 1 }, (_, i) => ev(`r${i}`, dayOffset(-30)))
    rows[0] = ev('first', dayOffset(2))
    rows[MAX_FEED_RECORDS] = ev('beyond', dayOffset(2))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ events: rows })))
    render(<EventLayer months={1} />)
    expect(await screen.findByRole('status')).toHaveTextContent('Only its first 5,000 entries were processed.')
    expect(screen.getByText('Event first')).toBeInTheDocument()
    expect(screen.queryByText('Event beyond')).not.toBeInTheDocument()
  })

  it('shows no subset notice for a feed within the limits', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('a', dayOffset(3)), ev('b', dayOffset(4))])))
    render(<EventLayer months={1} />)
    expect(await screen.findAllByTestId('marker')).toHaveLength(2)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

it('keeps focus on Map options when the events retry fails again', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  render(
    <div className="ward-map-explorer">
      <button type="button" className="map-options-opener">Map options</button>
      <EventLayer months={1} />
    </div>,
  )
  const user = userEvent.setup()

  const retry = await screen.findByRole('button', { name: 'Retry' })
  retry.focus()
  await user.keyboard('{Enter}')

  expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('button', { name: 'Map options' })).toHaveFocus()
})
