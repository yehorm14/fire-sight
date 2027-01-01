import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ErrorBoundary from './ErrorBoundary.jsx'
import TrackRecord from './components/TrackRecord/TrackRecord.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <TrackRecord />
    </ErrorBoundary>
  </StrictMode>,
)
