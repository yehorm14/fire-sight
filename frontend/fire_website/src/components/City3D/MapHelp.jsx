/**
 * How to move the 3D map without a mouse, and what each way does. The short description is read
 * with the map; the full list is for everyone.
 */
export default function MapHelp({ pageScrolls }) {
  return (
    <>
      <p id="city-map-help" className="city-visually-hidden">
        Arrow keys move the map. Plus and minus zoom. Shift with the arrow keys turns and tilts it. The place buttons
        and the lists in the menu do the same without the map.
      </p>
      <details className="city-more city-help">
        <summary>How to use the map</summary>
        <ul>
          <li>From high up the map is flat. It leans back into 3D as you zoom in, and buildings appear.</li>
          <li>Zoom out past Glasgow for the risk of fire across the UK, by council and from closer by small area. Press one to see its number.</li>
          <li>Keyboard, with the map focused: arrow keys move, plus and minus zoom, Shift with left or right turns, Shift with up or down tilts.</li>
          {!pageScrolls && <li>Trackpad: slide two fingers up or down to zoom, or pinch. Slide them sideways to turn the map all the way round. In Safari you can also twist them.</li>}
          {/* Only a page that scrolls takes the wheel and a single finger; see cityMap.js. */}
          <li>Mouse: drag to move, {pageScrolls ? 'hold Ctrl (Cmd on a Mac) and scroll to zoom' : 'scroll to zoom'}, right-drag or Ctrl-drag to turn and tilt.</li>
          <li>{pageScrolls
            ? 'Touch: one finger scrolls the page, two fingers move and zoom the map, three fingers dragging up or down tilt it.'
            : 'Touch: one finger moves the map, two fingers zoom and turn it, two fingers dragging up or down tilt it.'}</li>
          <li>The buttons at the top right of the map zoom and turn it back to north.</li>
          <li>Height lines are 10 m apart and bold every 50 m.</li>
          <li>Without the map: choose a ward by its name or in the list of all wards. The high buildings and the flood lists have a Show on map button for each block.</li>
        </ul>
      </details>
    </>
  );
}
