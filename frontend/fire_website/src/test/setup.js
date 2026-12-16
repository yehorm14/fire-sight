import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

// Component tests check what a failed request shows, so they skip the cold-start retry window.
// useApiResource.test.js restores the real window to test the retries themselves.
beforeEach(() => vi.stubEnv('VITE_WAKE_WINDOW_MS', '0'))
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})
