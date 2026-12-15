import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MapLegend from './MapLegend'

describe('MapLegend', () => {
  it('shows the five fixed absolute bands and labels empty classes', () => {
    render(<MapLegend
      activeBand={null}
      onPreviewBand={() => {}}
      features={[21, 36, 44, 52].map((risk_score) => ({ properties: { risk_score } }))}
    />)

    expect(screen.getByText('Absolute baseline score out of 100. Colour scale clipped to 20–60.')).toBeVisible()
    for (const [range, color] of [
      ['0–27', '#ffe293'],
      ['28–35 · No wards', '#f9ae55'],
      ['36–43', '#f17838'],
      ['44–51', '#cc3945'],
      ['52–100', '#871b46'],
    ]) {
      const item = screen.getByText(range).closest('.legend-item')
      expect(item.querySelector('.color-box rect')).toHaveAttribute('fill', color)
    }
  })

  it('labels the active financial year and keeps zero separate from an unavailable forecast', () => {
    const props = { activeBand: null, onPreviewBand: () => {} }
    const { rerender } = render(<MapLegend {...props} forecastPeriod={{ years: ['2026/2027'] }} />)
    expect(screen.getByRole('heading', { name: 'Dwelling-fire forecast' })).toBeVisible()
    expect(screen.getByText('FY 2026/2027 · dwelling fires per ward per year')).toBeVisible()
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['0', '1–14', '15–29', '30 or more', 'Unavailable'])
    expect(screen.getByText('0').closest('.legend-item').querySelector('.color-box--unavailable')).toBeNull()
    expect(screen.getByText('Unavailable').closest('.legend-item').querySelector('.color-box--unavailable')).toBeVisible()
    rerender(<MapLegend {...props} forecastPeriod={{ years: ['2027/2028'] }} />)
    expect(screen.getByText('FY 2027/2028 · dwelling fires per ward per year')).toBeVisible()
    expect(screen.queryByText('FY 2026/2027 · dwelling fires per ward per year')).not.toBeInTheDocument()
  })

  it('uses matching SVG textures and a selection key when patterns are enabled', () => {
    const { container } = render(<MapLegend patterned nightMode onPreviewBand={() => {}} />)
    const textures = [...container.querySelectorAll('.color-box svg g path:first-child')]
    expect(new Set(textures.map((path) => path.getAttribute('d'))).size).toBe(6)
    expect(screen.getByText('Selected ward')).toBeVisible()
  })

  it('highlights only the active band', () => {
    const { container } = render(<MapLegend activeBand="ward-3" onPreviewBand={() => {}} />)
    const active = container.querySelectorAll('.legend-item.active')
    expect(active).toHaveLength(1)
    expect(active[0]).toHaveTextContent('36–43')
  })

  it('reports hovered bands and clears on mouse leave', async () => {
    const onHover = vi.fn()
    render(<MapLegend activeBand={null} onPreviewBand={onHover} />)
    const user = userEvent.setup()

    await user.hover(screen.getByText('52–100'))
    expect(onHover).toHaveBeenLastCalledWith('ward-5')

    await user.unhover(screen.getByRole('button', { name: '52–100' }))
    expect(onHover).toHaveBeenLastCalledWith(null)
  })

  it('announces the matching number without turning the static keys into controls', () => {
    render(<MapLegend lead={2} forecastPeriod={{ years: ['2027/2028'] }} pressedBand="zero"
      showConcentration features={[
        { properties: { prediction: { projections: [{ lead: 2, forecast: 0 }] } } },
        { properties: {} },
      ]} />)

    expect(screen.getByRole('button', { name: '0' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Unavailable' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('status')).toHaveTextContent('1 ward in 0.')
    expect(screen.queryByRole('button', { name: 'Selected ward' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Has a DataZone/ })).not.toBeInTheDocument()
  })

})
