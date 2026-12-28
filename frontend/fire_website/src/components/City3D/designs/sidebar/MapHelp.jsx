/** City3D/MapHelp.jsx, in the words of this design: a list of wards and a menu. */
export default function MapHelp({ stacked }) {
  return (
    <>
      <p id="city-map-help" className="city-visually-hidden">
        Arrow keys move the map. Plus and minus zoom. Shift with the arrow keys turns and tilts it. The Fly to buttons in
        the menu, the list of wards and the block lists do the same without the map.
      </p>
      <details className="city-more city-help">
        <summary>How to use the map</summary>
        <ul>
          <li>Keyboard, with the map focused: arrow keys move, plus and minus zoom, Shift with left or right turns, Shift with up or down tilts.</li>
          <li>Mouse: drag to move, {stacked ? 'hold Ctrl (Cmd on a Mac) and scroll to zoom' : 'scroll to zoom'}, right-drag or Ctrl-drag to turn and tilt.</li>
          <li>{stacked
            ? 'Touch: one finger scrolls the page, two fingers move and zoom the map, three fingers dragging up or down tilt it.'
            : 'Touch: one finger moves the map, two fingers zoom and turn it, two fingers dragging up or down tilt it.'}</li>
          <li>The buttons at the top right of the map zoom and turn it back to north.</li>
          <li>Height lines are 10 m apart and bold every 50 m.</li>
          <li>Without the map: the list of wards chooses a ward and shows it on the map, and the tallest buildings and flood lists have a Show on map button for each block.</li>
        </ul>
      </details>
    </>
  );
}
