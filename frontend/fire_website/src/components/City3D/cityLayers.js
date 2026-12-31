import { arrivalsLayer } from './arrivals/arrivalsLayer';
import { buildingLayer } from './building/buildingLayer';
import { burntLayer } from './burnt/burntLayer';
import { enginesLayer } from './engines/enginesLayer';
import { essentialsLayer } from './essentials/essentialsLayer';
import { firesLayer } from './fires/firesLayer';
import { floodLayer } from './flood/floodLayer';
import { zonesLayer } from './flood/zones';
import { sitesLayer } from './sites/sitesLayer';
import { trafficLayer } from './traffic/trafficLayer';
import { ukLayer } from './uk/ukLayer';
import { warningsLayer } from './warnings/warningsLayer';
import { waterLayer } from './water/waterLayer';

/**
 * Layer module contract (ADR-007). Every function is pure: no map object, no fetch.
 *   id                      new source and layer ids start with it (fires keeps `wards` and `ward-*`)
 *   sources(state)          MapLibre sources, {} when off
 *   layers(state)           { ground, overStreets, above, labels }; omit unused slots
 *   flaggedBlocks?(state)   uids the core marks as 'flooded'
 *   missingImage?(id)       ImageData for a style image this module names, or null
 *   imageIds?               style images the core adds before any tile asks for them
 *   pickable                style layer id -> 'ward' | 'detector' | 'site' | 'street' | 'hydrant' | 'essential' | 'warning' | 'burnt' | 'water' | 'area' | 'council'
 * `state` is { nightMode, hasStreets, wards, year: { year, forecast }, wardId, flood, zones, warnings, burnt, traffic, moving, reach, engines, sites, essentials, water, uk, elsewhere, hills,
 * building, levels }.
 * `elsewhere` is true while the map is not about Glasgow. `uk` is null until its data has loaded, and `uk.shown`
 * says whether it shows in place of the wards. `hills` is true while the ground is draped on the terrain.
 * `building` is the picked building outside Glasgow, or null: Glasgow's own blocks are marked by feature state.
 * `levels` is the address of the street map's buildings that have a risk level (London), or null.
 * `sites` is the address of the signs for fire stations and key sites, or null.
 * `essentials` is the address of the care homes, schools and other places around the middle of the map, or null.
 * `zones` is true while the flood zones of England and Wales are drawn (flood/zones.js).
 * `warnings` is null while the live flood warnings are off (warnings/warningsLayer.js says what else).
 * `burnt` is null while Scotland's burnt ground is off (burnt/burntLayer.js says what else).
 * `reach` colours the streets by how soon a fire engine arrives, or is null: see arrivals/useArrivals.js. The wards are then pale.
 * `moving` is { cars, people, hour, day, still } or null. No module here draws it: see moving/movingLayer.js.
 * `engines` is a fire that somebody started and what drives to it, or null: see engines/useEngines.js and engines/enginesOnMap.js.
 * `water` is null while hydrants and open water are off (waterLayer.js says what else).
 * Return layers with `text-field` only when state.hasStreets: the glyphs come from the street style.
 * Bottom to top within each slot, in this order.
 */
export const CITY_LAYERS = [ukLayer, buildingLayer, firesLayer, burntLayer, waterLayer, zonesLayer, floodLayer, arrivalsLayer, enginesLayer, trafficLayer, essentialsLayer, sitesLayer, warningsLayer];
