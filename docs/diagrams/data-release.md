# From public data to the site

Everything here is done by a developer by hand. The site only reads files that are committed, and refuses the ones whose hash is not the recorded one.

```mermaid
flowchart LR
  Sources --> Download
  Download --> Scores
  Download --> Forecasts
  Scores --> Manifest
  Forecasts --> Manifest
  Manifest --> Checks
  Checks --> Loading
  Loading --> Api
  Sources --> CityFiles
  Forecasts --> CityFiles
  CityFiles --> Map
  %% Sources = outside
  %% Download = data-pipeline/download_datasets.py#main
  %% Scores = data-pipeline/run_model.py#build_zones
  %% Forecasts = data-pipeline/ward_forecasts.py#project_wards
  %% Manifest = backend/data_contract.py#build_manifest
  %% Checks = backend/data_contract.py#check_all
  %% Loading = backend/loaders.py#load_startup_data
  %% Api = backend/main.py#create_app
  %% CityFiles = data-pipeline/city3d/fires.py#build_wards
  %% Map = frontend/fire_website/src/components/City3D/cityMap.js#createCityMap
```
