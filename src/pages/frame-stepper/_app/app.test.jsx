import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { App } from './app.jsx';
import { openSource } from './source.js';

vi.mock('./source.js', () => ({ openSource: vi.fn() }));

const fakeSource = (over = {}) => ({
  count: 50, size: [320, 180], fps: 25, vfr: false, warnings: [], startOffset: 0,
  timeOf: (n) => n / 25,
  frame: vi.fn(async () => ({})),
  close: vi.fn(),
  ...over,
});

let source;

beforeEach(() => {
  localStorage.clear();
  source = fakeSource();
  openSource.mockReset().mockResolvedValue(source);
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {} });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const clip = () => new File([new Uint8Array(8)], 'clip.mp4', { type: 'video/mp4' });
const choose = (file) => fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } });
const frameField = () => screen.getByLabelText('Frame', { selector: 'input[type="number"]' });

describe('Frame Stepper', () => {
  test('asks for a video', () => {
    render(<App />);
    expect(screen.getByText('Drop a video, or click to choose one')).toBeTruthy();
  });

  test('a file that is not a video is ignored', () => {
    render(<App />);
    choose(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(document.querySelector('video')).toBeNull();
    expect(openSource).not.toHaveBeenCalled();
  });

  test('a video opens and shows its first frame', async () => {
    render(<App />);
    const file = clip();
    choose(file);
    expect(openSource).toHaveBeenCalledWith(file);
    await waitFor(() => expect(source.frame).toHaveBeenCalledWith(0, expect.anything()));
    expect(screen.getByText(/25 fps/)).toBeTruthy();
  });

  test('stepping asks the source for that frame and seeks the video to its middle', async () => {
    render(<App />);
    choose(clip());
    await screen.findByText(/25 fps/);
    fireEvent.click(screen.getByLabelText('Next frame'));
    fireEvent.click(screen.getByLabelText('Forward 10 frames'));
    expect(frameField().value).toBe('11');
    expect(source.frame).toHaveBeenLastCalledWith(11, expect.anything());
    expect(document.querySelector('video').currentTime).toBeCloseTo(11.5 / 25);
  });

  test('stepping stops at the ends', async () => {
    render(<App />);
    choose(clip());
    await screen.findByText(/25 fps/);
    fireEvent.click(screen.getByLabelText('Back 10 frames'));
    expect(frameField().value).toBe('0');
    fireEvent.keyDown(window, { key: 'End' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(frameField().value).toBe('49');
  });

  test("the source's warnings are shown", async () => {
    source.warnings.push('frames are numbered at a constant 25 fps');
    render(<App />);
    choose(clip());
    expect(await screen.findByText('frames are numbered at a constant 25 fps')).toBeTruthy();
  });

  test('a video the browser cannot read says why', async () => {
    openSource.mockRejectedValue(new Error("clip.mp4 can't be opened in this browser"));
    render(<App />);
    choose(clip());
    expect(await screen.findByText("clip.mp4 can't be opened in this browser")).toBeTruthy();
  });

  test('closing the player closes the source and frees the video', async () => {
    render(<App />);
    choose(clip());
    await screen.findByText(/25 fps/);
    fireEvent.click(screen.getByText('Another video'));
    expect(document.querySelector('video')).toBeNull();
    expect(source.close).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
  });
});
