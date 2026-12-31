import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ErrorBoundary from './ErrorBoundary.jsx'
import CityView from './components/City3D/CityView.jsx'
import { isPublished, reportSmoothness } from './smoothness/smoothness.js'

if (isPublished(window.location)) reportSmoothness()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <CityView />
    </ErrorBoundary>
  </StrictMode>,
)
