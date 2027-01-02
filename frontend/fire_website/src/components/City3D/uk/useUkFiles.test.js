import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFilesByCode } from './useUkFiles';

/** What was asked for, and a way to answer it. */
let requests;
const read = (code, signal) => new Promise((done, fail) => {
  requests.push({ code, done });
  signal.addEventListener('abort', () => fail(new Error('aborted')));
});
const asked = () => requests.map(({ code }) => code);
const start = (...wanted) => renderHook(() => {
  const [codes, want] = useState(wanted);
  useLayoutEffect(() => {
    if (codes.includes('b')) requests[0].done('file a');
  }, [codes]);
  return { ...useFilesByCode('folder', codes, read), want };
}).result;

beforeEach(() => { requests = []; });
afterEach(() => vi.restoreAllMocks());

it('asks once for a file that comes between the drawing of another list and its effects', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const files = start('a');
  files.current.want(['a', 'b']);
  await waitFor(() => expect(files.current.files.get('a')).toBe('file a'));
  expect(asked()).toEqual(['a', 'b']);
});

it('asks again for a file that was let go of and is wanted again at once', async () => {
  const files = start('a');
  await act(async () => {
    flushSync(() => files.current.want([]));
    flushSync(() => files.current.want(['a']));
  });
  expect(asked()).toEqual(['a', 'a']);
  await act(async () => requests[1].done('file a'));
  expect(files.current.files.get('a')).toBe('file a');
});
