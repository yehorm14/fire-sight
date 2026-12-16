import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../App'
import TopRiskAreas from './TopRiskAreas'

const ward = (id, name, score) => ({
  ward_id: id,
  ward_name: name,
  risk_score: score,
  drivers: ['Area deprivation'],
  score_contributions: [{ component: 'Area deprivation', points: 20.5 }],
  score_method: 'datazone_aggregate',
  score_method_note: 'Population-weighted mean',
  zone_count: 1,
  high_zone_count: 0,
  prediction: {
    period_unit: 'financial_year',
    first_financial_year: '2009/2010',
    last_financial_year: '2025/2026',
    last_observed_count: 23,
    interval_status: 'withheld_after_evaluation',
    forecast_release: {
      observation_source: {
        label: 'SFRS FY2025/26 best-fit ward series',
        last_financial_year: '2025/2026',
        method: 'Whole 2022 DataZones assigned to published electoral wards',
      },
      boundary: { edition: 'WD24' },
      model: { id: 'recency_weighted_linear_trend', version: 1 },
      issue_date: '2026-11-26',
    },
    projections: [
      { lead: 1, financial_year: '2026/2027', forecast: 31, lower: null, upper: null },
      { lead: 2, financial_year: '2027/2028', forecast: 29, lower: null, upper: null },
    ],
  },
})
const geography = (wards) => ({
  features: wards.map((properties) => ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [[[-4.3, 55.8], [-4.2, 55.8], [-4.2, 55.9], [-4.3, 55.8]]] },
    properties,
  })),
})
const ready = (...wards) => ({ status: 'ready', data: geography(wards) })
const json = (body) => ({ ok: true, json: async () => body })

vi.mock('../Map/RiskMap', () => ({
  default: ({ geoData, selectedWardId, onSelectWard, options, sourceControls, recovery }) => (
    <div>
      {options}
      {sourceControls}
      {recovery}
      <p aria-label="Map selection">{selectedWardId}</p>
      {geoData?.features.map(({ properties }) => (
        <button
          key={properties.ward_id}
          type="button"
          onClick={() => onSelectWard(properties.ward_id)}
        >
          {'Open ' + properties.ward_name + ' on map'}
        </button>
      ))}
    </div>
  ),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('TopRiskAreas', () => {
  it('ranks the same wards the map uses, caps the ranking at five, and offers all wards in the picker', () => {
    render(
      <TopRiskAreas dataSource="model" result={ready(
        ward('w1', 'Ward One', 20), ward('w2', 'Ward Two', 90),
        ward('w3', 'Ward Three', 55), ward('w4', 'Ward Four', 75),
        ward('w5', 'Ward Five', 10), ward('w6', 'Ward Six', 60),
      )} />,
    )
    const names = Array.from(document.querySelectorAll('.top-area-name')).map((n) => n.textContent)
    expect(names).toEqual(['Ward Two', 'Ward Four', 'Ward Six', 'Ward Three', 'Ward One'])
    expect(within(screen.getByRole('combobox', { name: 'Explore any ward' })).getByRole('option', { name: 'Ward Five' })).toBeVisible()
  })

  it('shows the shared ward score bands alongside numeric scores', () => {
    render(<TopRiskAreas dataSource="mock" result={ready(
      ward('a', 'Ward A', 21), ward('b', 'Ward B', 29), ward('c', 'Ward C', 40), ward('d', 'Ward D', 49), ward('e', 'Ward E', 55),
    )} />)

    for (const [name, score, label, color] of [
      ['Ward A', 21, '0–27', '#ffe293'],
      ['Ward B', 29, '28–35', '#f9ae55'],
      ['Ward C', 40, '36–43', '#f17838'],
      ['Ward D', 49, '44–51', '#cc3945'],
      ['Ward E', 55, '52–100', '#871b46'],
    ]) {
      const row = screen.getByRole('button', { name: name + ', ' + score + ' out of 100, score band ' + label })
      expect(within(row).getByText(score + '/100')).toBeVisible()
      expect(within(row).getByText(label)).toBeVisible()
      expect(row.querySelector('.top-area-swatch')).toHaveStyle({ backgroundColor: color })
    }
  })

  it('keeps wards with unavailable scores out of the ranking and shows their evidence', () => {
    render(<TopRiskAreas dataSource="mock" selectedWardId="a" onSelectWard={() => {}} result={ready(
      ward('a', 'Missing score', null), ward('b', 'Invalid score', 101), ward('c', 'Valid score', 0),
    )} />)
    expect(screen.getByRole('button', { name: 'Valid score, 0 out of 100, score band 0–27' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Missing score|Invalid score/ })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Invalid score' })).toBeVisible()
    const evidence = screen.getByRole('region', { name: 'Missing score evidence' })
    expect(within(evidence).getByText('Score unavailable')).toBeVisible()
    expect(within(evidence).queryByText(/score band 0–27/)).not.toBeInTheDocument()
  })

  it('distinguishes loading, a failed request with retry, and a successful empty result', async () => {
    const retry = vi.fn()
    const { rerender } = render(<TopRiskAreas result={{ status: 'loading' }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading Glasgow wards')
    rerender(<TopRiskAreas result={{ status: 'error', error: 'Model data is unavailable.', retry }} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Model data is unavailable.')
    await userEvent.click(screen.getByRole('button', { name: 'Retry wards' }))
    expect(retry).toHaveBeenCalledOnce()
    rerender(<TopRiskAreas result={ready()} />)
    expect(screen.getByRole('status')).toHaveTextContent('No wards are available.')
  })

  it('selects the first valid forecast year after recovering from sample mode', async () => {
    const user = userEvent.setup()
    let statusAvailable = false
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/api/status')) {
        if (!statusAvailable) return { ok: false, status: 503 }
        return json({
          model_loaded: true,
          ward_projection_periods: [{ lead: 1, financial_years: ['2026/2027'] }],
        })
      }
      return json(geography([ward('w1', 'Linn', 68)]))
    }))

    render(<App />)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Sample period' }), '6')
    statusAvailable = true
    await user.click(screen.getByRole('button', { name: 'Retry', exact: true }))
    const forecast = await screen.findByRole('option', { name: 'FY 2026/2027' })
    expect(forecast.selected).toBe(true)
  })

  it('links map and keyboard selection, compares scores, and drills into one ward with dated evidence', async () => {
    const user = userEvent.setup()
    let zoneAttempts = 0
    const fetcher = vi.fn(async (url) => {
      if (url.endsWith('/api/status')) return json({
        model_loaded: true,
        ward_projection_periods: [
          { lead: 1, financial_years: ['2026/2027'] },
          { lead: 2, financial_years: ['2027/2028'] },
        ],
      })
      if (url.includes('/api/strategic/wards.geojson')) {
        return json(geography([ward('w1', 'Linn', 68), ward('w2', 'Southside Central', 54)]))
      }
      if (url.endsWith('/w2/zones')) {
        zoneAttempts += 1
        if (zoneAttempts === 1) return { ok: false, status: 500 }
        return json({ zones: [{ name: 'Govanhill West - 01', datazone_id: 'S01012345', risk_score: 59, drivers: [] }] })
      }
      throw new Error('Unexpected request ' + url)
    })
    vi.stubGlobal('fetch', fetcher)
    render(<App />)
    await screen.findByRole('button', { name: 'Open Linn on the map, 31 dwelling fires' })
    const overviewPeriod = screen.getByRole('combobox', { name: 'Forecast period' })
    expect(overviewPeriod).toHaveValue('1')
    await user.selectOptions(overviewPeriod, '2')
    await user.click(screen.getByRole('button', { name: 'Open Linn on the map, 29 dwelling fires' }))
    expect(screen.getByLabelText('Map selection')).toHaveTextContent('w1')
    expect(screen.getByRole('heading', { name: 'Linn' })).toHaveFocus()
    expect(screen.getByRole('slider', { name: 'Forecast timeline' })).toHaveAttribute('aria-valuetext', 'FY 2027/28, annual estimate')
    await user.click(screen.getByRole('link', { name: 'Fire Sight overview' }))
    expect(screen.getByRole('heading', { name: 'Glasgow fire forecasts' })).toHaveFocus()
    expect(screen.getByRole('combobox', { name: 'Forecast period' })).toHaveValue('2')
    await user.click(screen.getByRole('button', { name: 'Explore the map' }))
    expect(screen.getByLabelText('Map selection')).toBeEmptyDOMElement()
    expect(screen.getByRole('link', { name: 'Skip to ward search' })).toHaveAttribute('href', '#find-ward')
    const search = screen.getByRole('combobox', { name: 'Find a ward' })
    search.focus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Browse wards' })).toHaveFocus()
    await user.keyboard('{Enter}')
    const results = screen.getByRole('listbox', { name: 'Matching wards' })
    expect(within(results).getAllByRole('option')).toHaveLength(2)
    expect(search).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(search).toHaveAttribute('aria-activedescendant', within(results).getByRole('option', { name: /Linn/ }).id)
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Close map options' })).toHaveAccessibleDescription('Linn')
    await user.keyboard('{Escape}')
    expect(search).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Map options' }))
    await user.click(screen.getByRole('tab', { name: 'Ranking' }))
    const rank = await screen.findByRole('button', { name: 'Linn, 68 out of 100, score band 52–100' })
    rank.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { name: 'Linn' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Pin ward for comparison' }))
    expect(screen.getByRole('button', { name: 'Pin ward for comparison' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Show evidence' }))
    expect(screen.getByLabelText('Map selection')).toHaveTextContent('w1')
    const linn = screen.getByRole('region', { name: 'Linn evidence' })
    expect(within(linn).getByText('Largest score contributions')).toBeVisible()
    expect(within(linn).getByText('Area deprivation 20.5 points')).toBeVisible()
    expect(within(linn).getByText('23 fires').parentElement).toHaveTextContent('FY 2025/2026')
    await user.click(screen.getByRole('button', { name: 'Hide evidence' }))
    expect(screen.queryByRole('region', { name: 'Linn evidence' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open Southside Central on map' }))
    expect(screen.getByLabelText('Map selection')).toHaveTextContent('w2')
    expect(screen.getByRole('heading', { name: 'Pinned ward · Linn' })).toBeVisible()
    expect(screen.getByText('68/100 baseline · score band 52–100')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Show evidence' }))
    const southside = screen.getByRole('region', { name: 'Southside Central evidence' })
    fireEvent.change(screen.getByRole('slider', { name: 'Forecast timeline' }), { target: { value: '1' } })
    expect(screen.getByText('Southside Central, 31 dwelling fires.')).toHaveAttribute('role', 'status')
    const panel = screen.getByRole('complementary', { name: 'Southside Central' })
    expect(within(panel).getByText('54/100').parentElement).toHaveTextContent('score band 52–100')
    expect(within(panel).getByText('0 of 1 DataZones rated High. High means 75/100 or more.')).toBeVisible()
    expect(within(panel).getByText('31', { selector: '.explorer-forecast-figure' }).parentElement).toHaveTextContent('31 dwelling fires')
    expect(within(panel).getByText('Annual forecast · FY 2026/2027')).toBeVisible()
    expect(within(southside).getByText('23 fires').parentElement).toHaveTextContent('FY 2025/2026')
    expect(within(panel).getByText('Prediction interval unavailable')).toBeVisible()
    expect(within(southside).getByText('SFRS FY2025/26 best-fit ward series')).toBeVisible()
    expect(within(southside).getByText(/Whole 2022 DataZones assigned to published electoral wards \(WD24\)/)).toBeVisible()
    expect(within(southside).getByText(/Issued 2026-11-26/)).toHaveTextContent('recency_weighted_linear_trend v1')
    expect(within(southside).getByRole('link', { name: 'Forecast release and sources' })).toBeVisible()

    await user.click(within(southside).getByRole('button', { name: 'Show DataZones (1)' }))
    expect(await within(southside).findByRole('alert')).toHaveTextContent('Could not load the ward’s DataZones')
    await user.click(within(southside).getByRole('button', { name: 'Retry DataZones' }))
    expect(await within(southside).findByText('Govanhill West - 01 · 59/100')).toBeVisible()
    expect(within(southside).getByText('S01012345')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Sample', exact: true }))
    await user.click(screen.getByRole('tab', { name: 'Ranking' }))
    expect(await screen.findByText('Top five by baseline sample score')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Observed dwelling fires' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show DataZones/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Pinned ward · Linn' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Fire Sight overview' }))
    expect(screen.getByRole('combobox', { name: 'Sample period' })).toHaveValue('0')
    expect(screen.getByText(/Sample data for demonstration/)).toBeVisible()
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/wards.geojson?source=model'))).toHaveLength(1)
  })
})
