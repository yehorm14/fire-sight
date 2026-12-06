import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MapLegend from './MapLegend'

describe('MapLegend', () => {
  it('shows the five fixed absolute bands and labels empty classes', () => {
    render(<MapLegend
      hoveredRiskBand={null}
      onRiskBandHover={() => {}}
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
    const props = { hoveredRiskBand: null, onRiskBandHover: () => {} }
    const { rerender } = render(<MapLegend {...props} forecastPeriod={{ years: ['2026/2027'] }} />)
    expect(screen.getByRole('heading', { name: 'Dwelling-fire forecast' })).toBeVisible()
    expect(screen.getByText('FY 2026/2027 · dwelling fires per ward')).toBeVisible()
    expect(screen.getByText('0').closest('.legend-item').querySelector('.color-box--unavailable')).toBeNull()
    expect(screen.getByText('Unavailable').closest('.legend-item').querySelector('.color-box--unavailable')).toBeVisible()
    rerender(<MapLegend {...props} forecastPeriod={{ years: ['2027/2028'] }} />)
    expect(screen.getByText('FY 2027/2028 · dwelling fires per ward')).toBeVisible()
    expect(screen.queryByText('FY 2026/2027 · dwelling fires per ward')).not.toBeInTheDocument()
  })

  it('uses matching SVG textures and a selection key when patterns are enabled', () => {
    const { container } = render(<MapLegend patterned nightMode onRiskBandHover={() => {}} />)
    const textures = [...container.querySelectorAll('.color-box svg g path:first-child')]
    expect(new Set(textures.map((path) => path.getAttribute('d'))).size).toBe(6)
    expect(screen.getByText('Selected ward')).toBeVisible()
  })

  it('highlights only the hovered band', () => {
    const { container } = render(<MapLegend hoveredRiskBand="ward-3" onRiskBandHover={() => {}} />)
    const active = container.querySelectorAll('.legend-item.active')
    expect(active).toHaveLength(1)
    expect(active[0]).toHaveTextContent('36–43')
  })

  it('reports hovered bands and clears on mouse leave', async () => {
    const onHover = vi.fn()
    const { container } = render(<MapLegend hoveredRiskBand={null} onRiskBandHover={onHover} />)
    const user = userEvent.setup()

    await user.hover(screen.getByText('52–100'))
    expect(onHover).toHaveBeenLastCalledWith('ward-5')

    await user.unhover(container.querySelector('.map-legend'))
    expect(onHover).toHaveBeenLastCalledWith(null)
  })
})
