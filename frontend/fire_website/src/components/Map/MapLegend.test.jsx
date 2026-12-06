import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MapLegend from './MapLegend'

describe('MapLegend', () => {
  it('shows the three risk bands with their score ranges and shared swatches', () => {
    render(<MapLegend hoveredRiskBand={null} onRiskBandHover={() => {}} />)

    for (const [range, color] of [
      ['High Risk (75 - 100)', '#9d0208'],
      ['Medium Risk (40 - 74)', '#e85d04'],
      ['Low Risk (0 - 39)', '#ffba08'],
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
    expect(new Set(textures.map((path) => path.getAttribute('d'))).size).toBe(4)
    expect(screen.getByText('Selected ward')).toBeVisible()
  })

  it('highlights only the hovered band', () => {
    const { container } = render(<MapLegend hoveredRiskBand="medium" onRiskBandHover={() => {}} />)
    const active = container.querySelectorAll('.legend-item.active')
    expect(active).toHaveLength(1)
    expect(active[0]).toHaveTextContent('Medium Risk')
  })

  it('reports hovered bands and clears on mouse leave', async () => {
    const onHover = vi.fn()
    const { container } = render(<MapLegend hoveredRiskBand={null} onRiskBandHover={onHover} />)
    const user = userEvent.setup()

    await user.hover(screen.getByText('High Risk (75 - 100)'))
    expect(onHover).toHaveBeenLastCalledWith('high')

    await user.unhover(container.querySelector('.map-legend'))
    expect(onHover).toHaveBeenLastCalledWith(null)
  })
})
