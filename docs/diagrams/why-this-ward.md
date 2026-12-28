# Why this ward

The only part that asks the API. The API may be asleep, so nothing is asked until the part is opened, and the page keeps trying for 90 seconds. The explanation is a fixed text unless live ones are switched on and within their limits.

```mermaid
sequenceDiagram
  participant Visitor
  participant Panel
  participant Request
  participant Api
  participant Explain
  participant Provider
  participant OpenAI
  Visitor->>Panel: open "Why this ward"
  Panel->>Request: scores of the wards
  Request->>Api: GET /api/strategic/wards.geojson
  opt the server is asleep
    Request-->>Visitor: "Waking the server"
    Request->>Api: again, with longer pauses
  end
  alt the release fails its checks
    Api-->>Panel: 503 and the reason
  else
    Api-->>Panel: score, parts, forecast and version
  end
  Visitor->>Panel: "Explain this ward"
  Panel->>Explain: ward and year
  Explain->>Provider: may a live text be used?
  alt off, over a limit, or it fails
    Provider-->>Explain: nothing
    Explain-->>Panel: the fixed text
  else
    Provider->>OpenAI: the figures of the ward
    OpenAI-->>Provider: three points
    Explain-->>Panel: the live text
  end
  Panel->>Panel: refuse a text from another release or year
  %% Visitor = outside
  %% OpenAI = outside
  %% Panel = frontend/fire_website/src/components/City3D/ward/WardEvidence.jsx#WardEvidence
  %% Request = frontend/fire_website/src/useApiResource.js#useApiResource
  %% Api = backend/main.py#get_strategic_wards_geojson
  %% Explain = backend/main.py#explain
  %% Provider = backend/main.py#openai_explanation
```
