import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { stubMedia, type FakeTrack } from '../test/media';
import { useLocalMedia } from './useLocalMedia';

afterEach(() => vi.restoreAllMocks());

async function camera() {
  const getUserMedia = vi.mocked(stubMedia().getUserMedia as MediaDevices['getUserMedia']);
  const { result } = renderHook(() => useLocalMedia());
  await waitFor(() => expect(result.current.ready).toBe(true));
  const lose = () => act(async () => void (result.current.video as unknown as FakeTrack).dispatchEvent(new Event('ended')));
  return { getUserMedia, result, lose };
}

test('a camera cut by the system comes back, on the same device', async () => {
  const { getUserMedia, result, lose } = await camera();
  const before = result.current.video;
  await lose();
  await waitFor(() => expect(result.current.camOn).toBe(true));
  expect(result.current.video).not.toBe(before);
  expect(getUserMedia).toHaveBeenLastCalledWith({ video: expect.objectContaining({ deviceId: { exact: 'video-1' } }) });
  expect(result.current.issue).toBeNull();
});

test('a camera lost again at once is reported, not reopened for ever', async () => {
  const { getUserMedia, result, lose } = await camera();
  await lose();
  await waitFor(() => expect(result.current.camOn).toBe(true));
  const calls = getUserMedia.mock.calls.length;
  await lose();
  expect(result.current.camOn).toBe(false);
  expect(result.current.issue).toBe('busy');
  expect(getUserMedia).toHaveBeenCalledTimes(calls);
});

test('a camera that disappeared is reported, then taken back when it returns', async () => {
  const { getUserMedia, result, lose } = await camera();
  getUserMedia.mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotFoundError' }));
  await lose();
  await waitFor(() => expect(result.current.issue).toBe('missing'));
  expect(result.current.camOn).toBe(false);
  await act(async () => void navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
  await waitFor(() => expect(result.current.camOn).toBe(true));
  expect(result.current.issue).toBeNull();
});

test('a camera that returns without a word is found by asking again', async () => {
  const { getUserMedia, result, lose } = await camera();
  getUserMedia.mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotFoundError' }));
  await lose();
  await waitFor(() => expect(result.current.issue).toBe('missing'));
  await waitFor(() => expect(result.current.camOn).toBe(true), { timeout: 3000 });
  expect(result.current.issue).toBeNull();
});

test('a camera switched off by the user stays off', async () => {
  const { getUserMedia, result } = await camera();
  const calls = getUserMedia.mock.calls.length;
  await act(async () => result.current.toggleCam());
  await act(async () => void navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
  expect(result.current.camOn).toBe(false);
  expect(getUserMedia).toHaveBeenCalledTimes(calls);
});
