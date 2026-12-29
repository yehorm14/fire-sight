import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HourControl from './HourControl';
import { PLAY_MS, hourLabel, hourNow, useHour } from './useHour';

afterEach(() => vi.useRealTimers());

describe('hourNow', () => {
  it('reads the clock in the UK, in summer and in winter', () => {
    expect(hourNow(new Date('2026-12-28T00:30:00Z'))).toEqual({ hour: 0, day: 'weekday' });
    expect(hourNow(new Date('2026-07-03T23:30:00Z'))).toEqual({ hour: 0, day: 'weekend' });
  });
});

describe('useHour', () => {
  const start = (entry) => {
    const update = vi.fn();
    return { update, ...renderHook((props) => useHour({ entry: props, update }), { initialProps: entry }) };
  };

  it('follows the address, and the UK clock without one', () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T17:10:00Z') });
    const { result, rerender } = start({ hour: null, day: null });
    expect(result.current).toMatchObject({ hour: 17, day: 'weekend' });
    rerender({ hour: '0', day: 'weekday' });
    expect(result.current).toMatchObject({ hour: 0, day: 'weekday' });
  });

  it('plays past midnight and stops when an hour is chosen', () => {
    vi.useFakeTimers();
    const { result, update } = start({ hour: '23', day: 'weekday' });
    act(() => result.current.togglePlay());
    act(() => vi.advanceTimersByTime(PLAY_MS));
    expect(update).toHaveBeenLastCalledWith({ hour: '0' });
    act(() => result.current.select(5));
    expect(result.current.playing).toBe(false);
    expect(update).toHaveBeenLastCalledWith({ hour: '5' });
  });
});

describe('HourControl', () => {
  it('names the hour and changes the kind of day', async () => {
    const hours = { hour: 8, day: 'weekday', playing: false, reducedMotion: false, select: vi.fn(), selectDay: vi.fn(), togglePlay: vi.fn() };
    render(<HourControl hours={hours} />);
    expect(screen.getByRole('slider', { name: 'Hour' })).toHaveAttribute('aria-valuetext', '08:00, weekday');
    expect(screen.getByRole('button', { name: 'Weekday' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Weekend' }));
    expect(hours.selectDay).toHaveBeenCalledWith('weekend');
    expect(hourLabel(8)).toBe('08:00');
  });
});
