import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const cfg = vi.hoisted(() => ({ EVENTS_API_URL: 'https://feed.test/events', EVENTS_DEMO_MODE: false }))
vi.mock('../../config', () => cfg)
vi.mock('react-leaflet', () => ({
  Pane: ({ children }) => <div data-testid="pane">{children}</div>,
}))

vi.mock('./PointMarker', () => ({
  default: ({ name, children }) => <div data-testid="marker"><h3>{name}</h3>{children}</div>,
}))

import EventLayer from './EventLayer'

const pad = (n) => String(n).padStart(2, '0')
const dayOffset = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const ev = (id, date, attendance = 5000) => ({
  id, name: `Event ${id}`, date, lat: 55.86, lng: -4.25, estimatedAttendance: attendance,
})
const ok = (body) => ({ ok: true, json: async () => body })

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
    const names = () => screen.queryAllByTestId('marker').map((marker) => marker.textContent.slice(0, 'Event year-three'.length).trim())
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
    expect(names).toBeTypeOf('function')
  })

  it('defaults to a one-month window when no horizon is given', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([ev('soon', dayOffset(5)), ev('later', dayOffset(100))])))
    render(<EventLayer />)
    expect(await screen.findByText('Event soon')).toBeInTheDocument()
    expect(screen.queryByText('Event later')).not.toBeInTheDocument()
  })
})
