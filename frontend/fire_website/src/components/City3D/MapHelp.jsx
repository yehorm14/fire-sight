/**
 * How to move the 3D map without a mouse, and what each way does. The short description is read
 * with the map; the full list is for everyone.
 */
export default function MapHelp({ pageScrolls }) {
  return (
    <>
      <p id="city-map-help" className="city-visually-hidden">
        Arrow keys move the map. Plus and minus zoom. Shift with the arrow keys turns and tilts it. Enter picks what is in
        its middle. The search, the place buttons and the lists in the menu do the same without the map.
      </p>
      <details className="city-more city-help">
        <summary>How to use the map</summary>
        <ul>
          <li>From high up the map is flat. It leans back into 3D as you zoom in, and buildings appear.</li>
          <li>The colours are the risk of fire, by council and from closer by small area. Press one to see its number, or a building or a street to see what is known about it.</li>
          <li>Glasgow has the fires of each ward and year as well. Zoom out past the city for the risk around it.</li>
          <li>Keyboard, with the map focused: arrow keys move, plus and minus zoom, Shift with left or right turns, Shift with up or down tilts, and Enter picks what is in the ring in the middle.</li>
          {!pageScrolls && <li>Trackpad: slide two fingers up or down to zoom, or pinch. Slide them sideways to turn the map all the way round. In Safari you can also twist them.</li>}
          {/* Only a page that scrolls takes the wheel and a single finger; see cityMap.js. */}
          <li>Mouse: drag to move, {pageScrolls ? 'hold Ctrl (Cmd on a Mac) and scroll to zoom' : 'scroll to zoom'}, right-drag or Ctrl-drag to turn and tilt.</li>
          <li>{pageScrolls
            ? 'Touch: one finger scrolls the page, two fingers move and zoom the map, three fingers dragging up or down tilt it.'
            : 'Touch: one finger moves the map, two fingers zoom and turn it, two fingers dragging up or down tilt it.'}</li>
          <li>The buttons at the top right of the map zoom and turn it back to north.</li>
          <li>In Glasgow, height lines are 10 m apart and bold every 50 m.</li>
          <li>Without the map: search for a city, council or street, or choose a council by its name. In Glasgow choose a ward in the same way, or in the list of all wards.</li>
        </ul>
      </details>
    </>
  );
}
