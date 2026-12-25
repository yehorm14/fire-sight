import { lazy, Suspense } from 'react'
import App from './App.jsx'
import { storedNightMode } from './storedNightMode.js'

// The 3D city view at /?view=3d (ADR-007). It has its own page state and loads only when asked for.
const CityView = lazy(() => import('./components/City3D/CityView.jsx'))

// The view's own styles come with its code, so this uses the classes the rest of the site already has.
function CityViewLoading() {
  return (
    <main className={`app-container${storedNightMode() ? ' night-mode' : ''}`}>
      <p className="view-loading" role="status">Loading the 3D view…</p>
    </main>
  )
}

export default function Root() {
  const show3d = new URLSearchParams(window.location.search).get('view') === '3d'
  return show3d ? <Suspense fallback={<CityViewLoading />}><CityView /></Suspense> : <App />
}
