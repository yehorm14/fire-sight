import { lazy, Suspense } from 'react'
import App from './App.jsx'

// The 3D city view at /?view=3d (ADR-007). It has its own page state and loads only when asked for.
const CityView = lazy(() => import('./components/City3D/CityView.jsx'))

export default function Root() {
  const show3d = new URLSearchParams(window.location.search).get('view') === '3d'
  return show3d ? <Suspense><CityView /></Suspense> : <App />
}
