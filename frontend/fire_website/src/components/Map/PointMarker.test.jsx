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

  it.each([
    ['below it, where it sits under the header', { top: 108, bottom: 224 }, 232],
    ['below the header alone, where it sits at the foot of the map', { top: 800, bottom: 860 }, 70],
  ])('pans the popup clear of the street map notice: %s', async (_, notice, padding) => {
    const rects = {
      'leaflet-container': { top: 0, height: 900 },
      'explorer-top': { bottom: 62 },
      'map-feed-notices': notice,
    }
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const name = Object.keys(rects).find((key) => this.classList.contains(key))
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, ...rects[name] }
    })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    let map
    render(
      <div className="ward-map-explorer">
        <div className="explorer-top" />
        <MapContainer ref={(value) => { map = value }} center={[55.86, -4.25]} zoom={12}>{marker}</MapContainer>
        <div className="map-feed-notices"><div className="basemap-status" /></div>
      </div>
    )
    const opened = vi.fn()
    map.on('popupopen', opened)
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    expect(opened.mock.calls[0][0].popup.options.autoPanPaddingTopLeft).toEqual([12, padding])
    spy.mockRestore()
    vi.unstubAllGlobals()
  })

  it.each([
    ['reach up to its close button', 278, 56],
    ['stay below its close button', 392, 12],
  ])('pans the popup beside the map tools only where they %s', async (_, toolsTop, padding) => {
    const rects = {
      'leaflet-container': { top: 0, left: 0, right: 375, width: 375, height: 553 },
      'explorer-top': { bottom: 274 },
      'explorer-map-tools': { top: toolsTop, left: 323 },
    }
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const name = Object.keys(rects).find((key) => this.classList.contains(key))
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, ...rects[name] }
    })
    let map
    render(
      <div className="ward-map-explorer">
        <div className="explorer-top" />
        <MapContainer ref={(value) => { map = value }} center={[55.86, -4.25]} zoom={12}>{marker}</MapContainer>
        <nav className="explorer-map-tools" />
      </div>
    )
    const opened = vi.fn()
    map.on('popupopen', opened)
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    expect(opened.mock.calls[0][0].popup.options.autoPanPaddingBottomRight).toEqual([padding, 12])
    spy.mockRestore()
  })

  it.each([
    ['the model notice and its retry', <div className="explorer-recovery"><p role="status">Model data is unavailable</p></div>, 232],
    ['the ward retry', <div className="explorer-recovery"><div className="explorer-status" /></div>, 232],
    ['an overlay notice', <div className="event-feed-status" />, 232],
    ['only its hidden announcements', <div className="explorer-recovery"><p className="sr-only" role="status" /></div>, 70],
  ])('pans the popup clear of the notice area when it holds %s', async (_, content, padding) => {
    const rects = {
      'leaflet-container': { top: 0, height: 900 },
      'explorer-top': { bottom: 62 },
      'map-feed-notices': { top: 108, bottom: 224 },
    }
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const name = Object.keys(rects).find((key) => this.classList.contains(key))
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, ...rects[name] }
    })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    let map
    render(
      <div className="ward-map-explorer">
        <div className="explorer-top" />
        <MapContainer ref={(value) => { map = value }} center={[55.86, -4.25]} zoom={12}>{marker}</MapContainer>
        <div className="map-feed-notices">{content}</div>
      </div>
    )
    const opened = vi.fn()
    map.on('popupopen', opened)
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    expect(opened.mock.calls[0][0].popup.options.autoPanPaddingTopLeft).toEqual([12, padding])
    spy.mockRestore()
    vi.unstubAllGlobals()
  })

  // Opens a popup under a street map notice; `resize` reports a change while the observer is connected.
  const openUnderNotice = async () => {
    const rects = {
      'leaflet-container': { top: 0, height: 900 },
      'explorer-top': { bottom: 62 },
      'map-feed-notices': { top: 108, bottom: 224 },
    }
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const name = Object.keys(rects).find((key) => this.classList.contains(key))
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, ...rects[name] }
    })
    let resized
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { resized = callback }
      observe() {}
      disconnect = disconnect
    })
    let map
    // A new element each time, as when the layer above re-renders with a ward or status response.
    const page = (extra) => (
      <div className="ward-map-explorer">
        <div className="explorer-top" />
        <MapContainer ref={(value) => { map = value }} center={[55.86, -4.25]} zoom={12}>
          <PointMarker position={[55.86, -4.25]} icon={L.divIcon()} label="Event: Fair" name="Fair" badge="Event feed" />
          {extra}
        </MapContainer>
        <div className="map-feed-notices"><div className="basemap-status" /></div>
      </div>
    )
    const { container, rerender, unmount } = render(page())
    const opened = vi.fn()
    map.on('popupopen', opened)
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    const { popup } = opened.mock.calls[0][0]
    const update = vi.spyOn(popup, 'update')
    const resize = () => { if (!disconnect.mock.calls.length) resized() }
    const restore = () => { spy.mockRestore(); vi.unstubAllGlobals() }
    const removeNotice = () => container.querySelector('.basemap-status').remove()
    const pans = vi.fn()
    map.on('autopanstart', pans)
    const redraw = (extra) => { pans.mockClear(); rerender(page(extra)) }
    // Puts the popup back under the header, as its growing does, without counting as the person's move.
    const displace = () => { map.fire('autopanstart').panBy([0, -150], { animate: false }) }
    return { map, popup, update, pans, redraw, displace, disconnect, resize, removeNotice, unmount, restore }
  }

  it('pans the open popup again when the street map notice goes, until the popup closes', async () => {
    const { map, popup, update, disconnect, resize, removeNotice, restore } = await openUnderNotice()

    resize()
    expect(update).not.toHaveBeenCalled()

    // A pan that the popup makes itself is not the person moving the map.
    map.fire('autopanstart').panBy([0, 40], { animate: false })
    removeNotice()
    resize()
    expect(popup.options.autoPanPaddingTopLeft).toEqual([12, 70])
    expect(update).toHaveBeenCalledTimes(1)

    map.closePopup()
    expect(disconnect).toHaveBeenCalled()
    restore()
  })

  it.each([
    ['dragged or panned it', (map) => map.panBy([0, -150], { animate: false })],
    ['zoomed it', (map) => map.setZoom(13, { animate: false })],
  ])('leaves the map where it is when the notice changes after the person has %s', async (_, move) => {
    const { map, update, resize, removeNotice, restore } = await openUnderNotice()
    move(map)
    update.mockClear()
    removeNotice()
    resize()
    expect(update).not.toHaveBeenCalled()
    restore()
  })

  it('still follows the notice after the page has framed arriving ward data', async () => {
    const { map, update, resize, removeNotice, restore } = await openUnderNotice()
    map.fire('autoframestart').fitBounds([[55.8, -4.4], [55.9, -4.1]], { animate: false })
    map.fire('autoframeend')
    update.mockClear()
    removeNotice()
    resize()
    expect(update).toHaveBeenCalledTimes(1)
    // The person's own move still stops it.
    map.panBy([0, -150], { animate: false })
    update.mockClear()
    document.querySelector('.explorer-top').getBoundingClientRect = () => ({ bottom: 90 })
    resize()
    expect(update).not.toHaveBeenCalled()
    restore()
  })

  it('does not pan again on a re-render after the person has moved the map, until it is reopened', async () => {
    const { map, pans, redraw, displace, restore } = await openUnderNotice()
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
    const { map, pans, redraw, restore } = await openUnderNotice()
    map.fire('autoframestart').panBy([0, -150], { animate: false })
    map.fire('autoframeend')
    redraw()
    expect(pans).toHaveBeenCalled()
    restore()
  })

  it('stops watching the notice and the map when its marker is removed', async () => {
    const { map, disconnect, unmount, restore } = await openUnderNotice()
    const off = vi.spyOn(map, 'off')
    unmount()
    expect(disconnect).toHaveBeenCalled()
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

  it.each([
    ['the header and the side column', 'absolute', [412, 12]],
    ['the header alone, where the side column is not over the map', 'static', [12, 12]],
  ])('pans the popup clear of %s', async (_, position, bottomRight) => {
    const rects = {
      'leaflet-container': { top: 0, right: 1440 },
      'explorer-top': { bottom: 62 },
      'explorer-side': { left: 1040 },
    }
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const name = Object.keys(rects).find((key) => this.classList.contains(key))
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, ...rects[name] }
    })
    let map
    render(
      <div className="ward-map-explorer">
        <div className="explorer-top" />
        <MapContainer ref={(value) => { map = value }} center={[55.86, -4.25]} zoom={12}>{marker}</MapContainer>
        <div className="explorer-side" style={{ position }} />
      </div>
    )
    const opened = vi.fn()
    map.on('popupopen', opened)
    fireEvent.click(screen.getByRole('button', { name: 'Event: Fair' }))
    await screen.findByRole('heading', { name: 'Fair' })
    const { options } = opened.mock.calls[0][0].popup
    expect(options.autoPanPaddingTopLeft).toEqual([12, 70])
    expect(options.autoPanPaddingBottomRight).toEqual(bottomRight)
    spy.mockRestore()
  })
})
