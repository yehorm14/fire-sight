import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import ErrorBoundary from './ErrorBoundary';

function BrokenChild() {
  throw new Error('Unexpected rendering failure');
}

it('provides recovery controls when a descendant throws', () => {
  render(<ErrorBoundary><BrokenChild /></ErrorBoundary>, { onCaughtError: () => {} });

  expect(screen.getByRole('heading', { name: 'Fire Sight ran into a problem' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/');
});
