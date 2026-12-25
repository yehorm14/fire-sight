import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import L from 'leaflet'
import { MapContainer } from 'react-leaflet'
import { describe, expect, it } from 'vitest'
import PointMarker from './PointMarker'

const renderMarker = () => {
  render(
    <MapContainer center={[55.86, -4.25]} zoom={12}>
      <PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Fair" name="Fair" badge="Event feed">
        <p>Details</p>
      </PointMarker>
    </MapContainer>
  )
  const marker = screen.getByRole('button', { name: 'Event: Fair' })
  marker.focus()
  return marker
}
const pressEnter = (element) => fireEvent.keyPress(element, { key: 'Enter', keyCode: 13, charCode: 13 })
const closeButton = () => screen.getByRole('button', { name: 'Close popup' })

describe('PointMarker popup focus', () => {
  it('moves focus into a popup opened with the keyboard, and Escape returns it', async () => {
    const marker = renderMarker()
    pressEnter(marker)
    await waitFor(() => expect(closeButton()).toHaveFocus())
    fireEvent.keyDown(closeButton(), { key: 'Escape' })
    expect(marker).toHaveFocus()
  })

  it('leaves focus alone when the popup is opened by a click', async () => {
    const marker = renderMarker()
    fireEvent.click(marker, { detail: 1 })
    expect(await screen.findByText('Details')).toBeInTheDocument()
    expect(marker).toHaveFocus()
  })

  it('returns focus to the marker when the close button is used from the keyboard', async () => {
    const marker = renderMarker()
    pressEnter(marker)
    await waitFor(() => expect(closeButton()).toHaveFocus())
    // A button activated with Enter or Space gets a click with no click count.
    fireEvent.click(closeButton(), { detail: 0 })
    expect(marker).toHaveFocus()
  })
})
