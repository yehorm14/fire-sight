import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import WardEvidence from './WardEvidence';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('allows a local explanation fallback after the provider times out', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => new Promise((resolve) => {
    setTimeout(() => resolve({
      ok: true,
      json: async () => ({ source: 'local', text: 'Local ward explanation' }),
    }), 16_000);
  }));
  vi.stubGlobal('fetch', fetch);
  render(<WardEvidence ward={{ ward_id: '1', ward_name: 'First ward' }} dataSource="model" lead={0} />);

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(screen.getByRole('button', { name: 'Loading explanation…' })).toBeDisabled();
  await act(() => vi.advanceTimersByTimeAsync(1_000));

  expect(screen.getByText('Local ward explanation')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Explain this ward' })).toBeEnabled();
});
