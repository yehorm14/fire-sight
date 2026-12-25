import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Root from './Root';

const chunk = vi.hoisted(() => {
  let arrive;
  const asked = new Promise((done) => { arrive = done; });
  return { asked, arrive: () => arrive() };
});
vi.mock('./App.jsx', () => ({ default: () => <p>Ward overview</p> }));
vi.mock('./components/City3D/CityView.jsx', async () => {
  await chunk.asked;
  return { default: () => <p>City view</p> };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it('shows no loading message on the other pages', () => {
  render(<Root />);
  expect(screen.getByText('Ward overview')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it("says that the 3D view is loading, in the reader's chosen colours, until its code arrives", async () => {
  localStorage.setItem('fireSightNightMode', 'true');
  window.history.replaceState(null, '', '/?view=3d');
  const { container } = render(<Root />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading the 3D view…');
  expect(screen.getByRole('main')).toContainElement(screen.getByRole('status'));
  expect(container.firstChild).toHaveClass('app-container', 'night-mode');
  chunk.arrive();
  expect(await screen.findByText('City view')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
