# Opening the map

The page draws from its own static files. It needs neither the API nor the street service, and one failed layer never hides another.

```mermaid
sequenceDiagram
  participant Visitor
  participant Page
  participant Files
  participant Map
  participant Streets
  participant Fallback
  Visitor->>Page: open a link, with or without a ward
  Page->>Files: wards with fires per year, list of blocks
  alt no WebGL2
    Page->>Fallback: the wards as a model, and the table
  else
    Page->>Map: create it on the place of the link, or the whole UK
    Map-->>Page: ready, the panels work already
    Page->>Map: fit the opening view again when the panels change their size, until someone moves the map
    Map->>Streets: street style
    alt streets fail
      Map-->>Page: a notice with Retry, all else stays
    else
      Map->>Map: draw streets and names
    end
  end
  Visitor->>Map: zoom out of Glasgow
  Map->>Page: where it is
  Page->>Files: councils, then the areas in view
  Page->>Map: risk in place of the wards
  opt moving traffic is on
    Page->>Files: cars of the map tiles in view
    Page->>Map: cars at the chosen hour
  end
  Visitor->>Page: search for a postcode, or press a street, a building or an area
  Page->>Files: the small area around it, its people and who comes
  Page->>Map: a pin or an outline, and its card with the three questions
  Visitor->>Page: choose a ward, a city or a year
  Page->>Page: write it in the address, a place as a step of its own
  Page->>Map: new state, and fly to the place
  Visitor->>Page: Back
  Page->>Map: the view of that step, exactly where it was
  %% Visitor = outside
  %% Streets = outside
  %% Files = frontend/fire_website/src/useApiResource.js#useApiResource
  %% Page = frontend/fire_website/src/components/City3D/CityView.jsx#CityView
  %% Map = frontend/fire_website/src/components/City3D/cityMap.js#createCityMap
  %% Fallback = frontend/fire_website/src/components/City3D/MapFallback.jsx#MapFallback
```
