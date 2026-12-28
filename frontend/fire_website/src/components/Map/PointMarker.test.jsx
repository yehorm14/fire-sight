import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import L from 'leaflet'
import userEvent from '@testing-library/user-event'
import { MapContainer, Pane } from 'react-leaflet'
import { describe, expect, it, vi } from 'vitest'
import PointMarker from './PointMarker'

const renderMarker = (extra) => {
  render(
    <MapContainer center={[55.86, -4.25]} zoom={12}>
      <PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Fair" name="Fair" badge="Event feed">
        <p>Details</p>
        <a href="#details">More details</a>
      </PointMarker>
      {extra}
    </MapContainer>
  )
  const marker = screen.getByRole('button', { name: 'Event: Fair' })
  marker.focus()
  return marker
}
const pressEnter = (element) => fireEvent.keyPress(element, { key: 'Enter', keyCode: 13, charCode: 13 })
const closeButton = () => screen.getByRole('button', { name: 'Close popup' })
const popupStart = (name) => screen.getByRole('group', { name })

describe('PointMarker popup focus', () => {
  it('moves focus into a popup opened with the keyboard, and Escape returns it', async () => {
    const marker = renderMarker()
    pressEnter(marker)
    await waitFor(() => expect(popupStart('Event: Fair')).toHaveFocus())
    fireEvent.keyDown(popupStart('Event: Fair'), { key: 'Escape' })
    expect(marker).toHaveFocus()
  })

  it('starts at the top of the popup, so Tab goes through its controls in order', async () => {
    const user = userEvent.setup()
    pressEnter(renderMarker())
    await screen.findByText('Details')
    expect(popupStart('Event: Fair')).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('link', { name: 'More details' })).toHaveFocus()
    // Once left, the content is no longer focusable, so a later click on its text behaves as before.
    expect(document.querySelector('.leaflet-popup-content')).not.toHaveAttribute('tabindex')
    await user.tab()
    expect(closeButton()).toHaveFocus()
  })

  it('keeps focus on the popup when the page itself loses focus', async () => {
    const marker = renderMarker()
    pressEnter(marker)
    await screen.findByText('Details')
    // Switching tab or application fires blur on the focused element, which stays active.
    fireEvent.blur(popupStart('Event: Fair'))
    expect(popupStart('Event: Fair')).toHaveAttribute('tabindex', '-1')
    expect(popupStart('Event: Fair')).toHaveFocus()
    closeButton().focus()
    expect(document.querySelector('.leaflet-popup-content')).not.toHaveAttribute('tabindex')
  })

  it('starts at the top of a popup opened from the nearby list', async () => {
    const user = userEvent.setup()
    const marker = renderMarker(
      <PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Market" name="Market" badge="Event feed">
        <p>Stalls</p>
      </PointMarker>
    )
    pressEnter(marker)
    const list = (await screen.findByText('Nearby map points')).parentElement
    await user.click(within(list).getByRole('button', { name: 'Event: Market' }))
    expect(popupStart('Event: Market')).toHaveFocus()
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
    await screen.findByText('Details')
    closeButton().focus()
    // A button activated with Enter gets a click with no click count.
    fireEvent.click(closeButton(), { detail: 0 })
    expect(marker).toHaveFocus()
  })
})

describe('PointMarker popup placement', () => {
  const marker = <PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Fair" name="Fair" badge="Event feed" />

  // The page's glass, as boxes on the screen, with the map under all of it.
  const openAmong = async (boxes) => {
    const rects = { 'leaflet-container': { top: 0, right: 1440, bottom: 900, left: 0, width: 1440, height: 900 }, ...boxes }
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const name = Object.keys(rects).find((key) => this.classList.contains(key))
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, ...rects[name] }
    })
    let map
    // A new element each time, as when the layer above re-renders with a ward or status response.
    const page = (extra) => (
      <div className="city-main">
        <MapContainer ref={(value) => { map = value }} center={[55.86, -4.25]} zoom={12}>
          <PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Fair" name="Fair" badge="Event feed" />
          {extra}
        </MapContainer>
        {['city-tools', 'city-drop', 'city-periods', 'city-panels'].map((name) => <div key={name} className={name} />)}
      </div>
    )
    const { rerender, unmount } = render(page())
    const opened = vi.fn()
    map.on('popupopen', opened)
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    const { options } = opened.mock.calls[0][0].popup
    const pans = vi.fn()
    map.on('autopanstart', pans)
    const redraw = (extra) => { pans.mockClear(); rerender(page(extra)) }
    // Puts the popup back under the glass, as its growing does, without counting as the person's move.
    const displace = () => { map.fire('autopanstart').panBy([0, -150], { animate: false }) }
    return { map, options, pans, redraw, displace, unmount, restore: () => spy.mockRestore() }
  }
  const drop = { top: 650, right: 216, bottom: 880, left: 16, width: 200, height: 230 }
  const years = { top: 824, right: 676, bottom: 880, left: 228, width: 448, height: 56 }

  it.each([
    ['the drop, the years and the zoom buttons', { 'city-tools': { top: 68, bottom: 188, left: 1380 } }, [232, 72], [64, 92]],
    ['zoom buttons in a row at the top, which it stands under', { 'city-tools': { top: 12, bottom: 56, left: 1200 } }, [232, 72], [24, 92]],
    ['the open menu', { 'city-panels': { left: 1048, width: 376 } }, [232, 72], [416, 92]],
  ])('pans the popup clear of %s', async (_, boxes, topLeft, bottomRight) => {
    const { options, restore } = await openAmong({ 'city-drop': drop, 'city-periods': years, ...boxes })
    expect(options.autoPanPaddingTopLeft).toEqual(topLeft)
    expect(options.autoPanPaddingBottomRight).toEqual(bottomRight)
    restore()
  })

  it('does not pan again on a re-render after the person has moved the map, until it is reopened', async () => {
    const { map, pans, redraw, displace, restore } = await openAmong()
    displace()
    redraw()
    expect(pans).toHaveBeenCalled()

    map.panBy([0, -150], { animate: false })
    redraw()
    expect(pans).not.toHaveBeenCalled()
    // A marker arriving close by changes what the popup lists.
    redraw(<PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Market" name="Market" badge="Event feed" />)
    expect(await screen.findByText('Nearby map points')).toBeInTheDocument()
    expect(pans).not.toHaveBeenCalled()

    fireEvent.click(closeButton())
    map.panBy([0, -150], { animate: false })
    pans.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    expect(pans).toHaveBeenCalled()
    restore()
  })

  it('still pans on a re-render after the page has framed arriving ward data', async () => {
    const { map, pans, redraw, restore } = await openAmong()
    map.fire('autoframestart').panBy([0, -150], { animate: false })
    map.fire('autoframeend')
    redraw()
    expect(pans).toHaveBeenCalled()
    restore()
  })

  it('stops watching the map when its marker is removed', async () => {
    const { map, unmount, restore } = await openAmong()
    const off = vi.spyOn(map, 'off')
    unmount()
    expect(off).toHaveBeenCalledWith('movestart', expect.any(Function))
    restore()
  })

  it('draws the popup above every marker, not in the pane of its own marker', async () => {
    render(
      <MapContainer center={[55.86, -4.25]} zoom={12}>
        <Pane name="eventMarkersPane">{marker}</Pane>
      </MapContainer>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    const heading = await screen.findByRole('heading', { name: 'Fair' })
    expect(heading.closest('.leaflet-pane')).toHaveClass('leaflet-popup-pane')
  })
})
