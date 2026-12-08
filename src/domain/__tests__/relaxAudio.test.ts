import { describe, expect, it, vi } from 'vitest';
import {
  cleanCaptureTrackLabel,
  clearYouTubeMetaCache,
  computeAudioMeterLevels,
  fetchYouTubeMeta,
  parseYouTubeUrl,
} from '../../lib/relaxAudioSources';
import { parseFilenameTrackMeta, parseId3v2Metadata } from '../../lib/audioMetadata';
import {
  normalizeAngle,
  shortestAngleDelta,
  stepVinylPhysics,
  VINYL_AUTO_SPIN_DEG_PER_SEC,
} from '../../lib/vinylPhysics';

function buildId3v23Buffer(frames: { id: string; payload: Uint8Array }[]): ArrayBuffer {
  let bodyLen = 0;
  for (const f of frames) bodyLen += 10 + f.payload.length;
  const buf = new Uint8Array(10 + bodyLen);
  const view = new DataView(buf.buffer);
  // "ID3" v2.3.0
  buf[0] = 0x49;
  buf[1] = 0x44;
  buf[2] = 0x33;
  buf[3] = 3;
  buf[4] = 0;
  buf[5] = 0;
  // synchsafe size
  buf[6] = (bodyLen >> 21) & 0x7f;
  buf[7] = (bodyLen >> 14) & 0x7f;
  buf[8] = (bodyLen >> 7) & 0x7f;
  buf[9] = bodyLen & 0x7f;

  let offset = 10;
  for (const f of frames) {
    for (let i = 0; i < 4; i++) buf[offset + i] = f.id.charCodeAt(i);
    view.setUint32(offset + 4, f.payload.length, false);
    buf.set(f.payload, offset + 10);
    offset += 10 + f.payload.length;
  }
  return buf.buffer;
}

describe('Now Listening — YouTube URL & Metadata', () => {
  it('parses standard, short, music, live, and shorts YouTube HTTPS URLs', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=jfKfPfyJRdk&t=12')).toEqual({
      videoId: 'jfKfPfyJRdk',
      url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      thumbnailUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
    });
    expect(parseYouTubeUrl('https://youtu.be/4oStw0r33so?si=abc')).toEqual({
      videoId: '4oStw0r33so',
      url: 'https://www.youtube.com/watch?v=4oStw0r33so',
      thumbnailUrl: 'https://i.ytimg.com/vi/4oStw0r33so/hqdefault.jpg',
    });
    expect(parseYouTubeUrl('https://music.youtube.com/watch?v=jfKfPfyJRdk')?.videoId).toBe(
      'jfKfPfyJRdk'
    );
    expect(parseYouTubeUrl('https://www.youtube.com/live/jfKfPfyJRdk')?.videoId).toBe(
      'jfKfPfyJRdk'
    );
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/jfKfPfyJRdk')?.videoId).toBe(
      'jfKfPfyJRdk'
    );
  });

  it('rejects non-YouTube domains, HTTP URLs, and malformed video IDs', () => {
    expect(parseYouTubeUrl('http://www.youtube.com/watch?v=jfKfPfyJRdk')).toBeNull();
    expect(parseYouTubeUrl('https://evil.example/watch?v=jfKfPfyJRdk')).toBeNull();
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYouTubeUrl('not a url')).toBeNull();
  });

  it('fetches and caches YouTube title & author via noembed', async () => {
    clearYouTubeMetaCache();
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          title: 'lofi hip hop radio',
          author_name: 'Lofi Girl',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const first = await fetchYouTubeMeta('jfKfPfyJRdk', mockFetch);
    const second = await fetchYouTubeMeta('jfKfPfyJRdk', mockFetch);
    expect(first).toEqual({ title: 'lofi hip hop radio', author: 'Lofi Girl' });
    expect(second).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('Now Listening — Local Audio Filename, ID3v2 & Live Audio Meter', () => {
  it('parses clean title & artist from filenames', () => {
    expect(parseFilenameTrackMeta('Yiruma - River_Flows_in_You.mp3')).toEqual({
      title: 'River Flows in You',
      artist: 'Yiruma',
    });
    expect(parseFilenameTrackMeta('Ocean_Calm_Mix.flac')).toEqual({
      title: 'Ocean Calm Mix',
      artist: '',
    });
  });

  it('extracts TIT2, TPE1, and APIC artwork bytes from ID3v2.3 headers', () => {
    const enc = new TextEncoder();
    const titlePayload = new Uint8Array([3, ...enc.encode('Biển Đêm')]);
    const artistPayload = new Uint8Array([3, ...enc.encode('Tide Waves')]);
    const fakeJpeg = new Uint8Array(24).fill(0xab);
    const apicHeader = new Uint8Array([0, ...enc.encode('image/jpeg'), 0, 3, 0]);
    const apicPayload = new Uint8Array(apicHeader.length + fakeJpeg.length);
    apicPayload.set(apicHeader, 0);
    apicPayload.set(fakeJpeg, apicHeader.length);

    const buf = buildId3v23Buffer([
      { id: 'TIT2', payload: titlePayload },
      { id: 'TPE1', payload: artistPayload },
      { id: 'APIC', payload: apicPayload },
    ]);

    const parsed = parseId3v2Metadata(buf);
    expect(parsed.title).toBe('Biển Đêm');
    expect(parsed.artist).toBe('Tide Waves');
    expect(parsed.artworkMime).toBe('image/jpeg');
    expect(parsed.artworkBytes?.length).toBe(24);
  });

  it('cleans opaque browser capture labels and computes live FFT meter levels accurately', () => {
    expect(cleanCaptureTrackLabel('tab:12345')).toBeNull();
    expect(cleanCaptureTrackLabel('System Audio')).toBeNull();
    expect(cleanCaptureTrackLabel('Lofi Beats — YouTube')).toBe('Lofi Beats — YouTube');

    const silence = computeAudioMeterLevels(new Uint8Array(128), 12);
    expect(silence.isAudible).toBe(false);
    expect(silence.rms).toBe(0);
    expect(silence.bars).toHaveLength(12);

    const loud = computeAudioMeterLevels(new Uint8Array(128).fill(180), 12);
    expect(loud.isAudible).toBe(true);
    expect(loud.rms).toBeGreaterThan(0.6);
    expect(loud.bars.every((b) => b > 0.6 && b <= 1)).toBe(true);
  });
});

describe('Interactive Vinyl Physics (0°/360° wrapping, inertia, reduced-motion)', () => {
  it('computes shortest signed delta across the 0°/360° and -180°/+180° seam without jumping', () => {
    expect(shortestAngleDelta(355, 5)).toBe(10);
    expect(shortestAngleDelta(5, 355)).toBe(-10);
    expect(shortestAngleDelta(175, -175)).toBe(10);
    expect(shortestAngleDelta(-175, 175)).toBe(-10);
    expect(normalizeAngle(-15)).toBe(345);
    expect(normalizeAngle(375)).toBe(15);
  });

  it('blends flick inertia smoothly back into steady clockwise auto-spin when playing', () => {
    let state = { angle: 120, velocity: 260 };
    for (let i = 0; i < 120; i++) {
      const next = stepVinylPhysics({
        angle: state.angle,
        velocity: state.velocity,
        dtSec: 1 / 60,
        isPlaying: true,
        reducedMotion: false,
      });
      expect(next.shouldContinue).toBe(true);
      state = { angle: next.angle, velocity: next.velocity };
    }
    expect(state.velocity).toBeCloseTo(VINYL_AUTO_SPIN_DEG_PER_SEC, 0);
  });

  it('decelerates flick inertia cleanly to a full stop and halts rAF when paused', () => {
    let angle = 45;
    let velocity = 180;
    let shouldContinue = true;
    let frames = 0;

    while (shouldContinue && frames < 300) {
      const next = stepVinylPhysics({
        angle,
        velocity,
        dtSec: 1 / 60,
        isPlaying: false,
        reducedMotion: false,
      });
      angle = next.angle;
      velocity = next.velocity;
      shouldContinue = next.shouldContinue;
      frames++;
    }

    expect(shouldContinue).toBe(false);
    expect(velocity).toBe(0);
    expect(frames).toBeGreaterThan(20);
    expect(frames).toBeLessThan(200);
  });

  it('disables auto-spin and inertia under reduced motion while preserving current angle', () => {
    const res = stepVinylPhysics({
      angle: 137.5,
      velocity: 300,
      dtSec: 1 / 60,
      isPlaying: true,
      reducedMotion: true,
    });
    expect(res.angle).toBe(137.5);
    expect(res.velocity).toBe(0);
    expect(res.shouldContinue).toBe(false);
  });
});
