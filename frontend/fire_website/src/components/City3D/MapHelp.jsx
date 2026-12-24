/**
 * How to move the 3D map without a mouse, and what each way does. The short description is read
 * with the map; the full list is for everyone.
 */
export default function MapHelp({ stacked }) {
  return (
    <section className="city-panel city-help" aria-labelledby="city-help-title">
      <h2 id="city-help-title">Using the map</h2>
      <p id="city-map-help" className="city-visually-hidden">
        Arrow keys move the map. Plus and minus zoom. Shift with the arrow keys turns and tilts it. The Fly to buttons,
        the ward menu and the block lists do the same without the map.
      </p>
      <details>
        <summary>Keys, mouse and touch</summary>
        <ul>
          <li>Keyboard, with the map focused: arrow keys move, plus and minus zoom, Shift with left or right turns, Shift with up or down tilts.</li>
          {/* Only the one-column page gives the wheel and a single finger to the page; see cityMap.js. */}
          <li>Mouse: drag to move, {stacked ? 'hold Ctrl (Cmd on a Mac) and scroll to zoom' : 'scroll to zoom'}, right-drag or Ctrl-drag to turn and tilt.</li>
          <li>{stacked
            ? 'Touch: one finger scrolls the page, two fingers move and zoom the map, three fingers dragging up or down tilt it.'
            : 'Touch: one finger moves the map, two fingers zoom and turn it, two fingers dragging up or down tilt it.'}</li>
          <li>The buttons at the top right of the map zoom and turn it back to north.</li>
          <li>Without the map: the ward menu and the table of wards choose a ward and show it on the map, and the tallest blocks and flood lists have a Show on map button for each block.</li>
        </ul>
      </details>
    </section>
  );
}
