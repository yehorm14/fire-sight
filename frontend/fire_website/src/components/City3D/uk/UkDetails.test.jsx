import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import UkDetails from './UkDetails';

it('asks for a council while there is none, and stops asking for the areas of its list once it is gone', () => {
  const setListed = vi.fn();
  const { unmount } = render(<UkDetails uk={{ council: null, nation: null, manifest: null, councils: new Map(), setListed }} nightMode={false} onSelectArea={() => {}} />);
  expect(screen.getByText(/^Choose a council/)).toBeVisible();
  expect(setListed).not.toHaveBeenCalled();
  unmount();
  expect(setListed).toHaveBeenCalledWith(false);
});
