import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement, forwardRef, useImperativeHandle } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Announcer from '../src/components/City3D/Announcer.jsx';
import { useAnnouncer } from '../src/components/City3D/useAnnouncer.js';
import { recordAnnouncements } from './record-announcements.mjs';

const View = forwardRef(function View(_, ref) {
  const [message, announce] = useAnnouncer();
  useImperativeHandle(ref, () => announce, [announce]);
  return createElement(Announcer, { message });
});

describe('the record of announcements for the 3D view check', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('still holds a message after the live region has cleared it', async () => {
    vi.useFakeTimers();
    const view = { current: null };
    render(createElement(View, { ref: view }));
    recordAnnouncements();
    await act(async () => view.current('Moved the map to The Clyde.'));
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole('status').textContent).toBe('');
    expect(window.cityAnnounced).toEqual(['Moved the map to The Clyde.']);
  });
});
