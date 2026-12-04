import { describe, expect, it } from 'vitest';
import {
  clampPanelPosition,
  getDefaultPanelPosition,
  getMaxUsablePanelHeight,
  getPresetPanelPosition,
  getRelaxSafeInsets,
  getViewportBucket,
  nudgePanelPosition,
  parseStoredRelaxLayout,
} from '../../lib/relaxPanelLayout';

describe('Relax Draggable Panel Layout Math & Storage', () => {
  const desktopVp = { width: 1280, height: 800 };
  const mobileVp = { width: 390, height: 844 };

  it('separates desktop and mobile viewport buckets cleanly at 768px', () => {
    expect(getViewportBucket(390)).toBe('mobile');
    expect(getViewportBucket(767)).toBe('mobile');
    expect(getViewportBucket(768)).toBe('desktop');
    expect(getViewportBucket(1280)).toBe('desktop');
  });

  it('keeps default layout faithful to classic Relax positioning', () => {
    const dInsets = getRelaxSafeInsets(desktopVp, 54);
    const spotifyDefault = getDefaultPanelPosition('spotify', { width: 356, height: 80 }, desktopVp, dInsets);
    expect(spotifyDefault).toEqual({ x: 1280 - 356 - 16, y: 62 });

    const dockDefault = getDefaultPanelPosition('dock', { width: 740, height: 150 }, desktopVp, dInsets);
    expect(dockDefault).toEqual({ x: Math.round((1280 - 740) / 2), y: 800 - 150 - 20 });

    const mInsets = getRelaxSafeInsets(mobileVp, 50);
    const mobileSpotify = getDefaultPanelPosition('spotify', { width: 366, height: 80 }, mobileVp, mInsets);
    expect(mobileSpotify).toEqual({ x: 12, y: 58 });
  });

  it('clamps panels strictly within safe bounds and leaves room for top navigation bar', () => {
    const insets = getRelaxSafeInsets(desktopVp, 56);
    // Attempt to drag far past top-left (into Menu / Exit Relax buttons)
    const clampedTopLeft = clampPanelPosition({ x: -120, y: -50 }, { width: 356, height: 220 }, desktopVp, insets);
    expect(clampedTopLeft.x).toBe(insets.left);
    expect(clampedTopLeft.y).toBe(insets.top);
    expect(clampedTopLeft.y).toBeGreaterThanOrEqual(64);

    // Attempt to drag past bottom-right edge
    const clampedBottomRight = clampPanelPosition(
      { x: 2000, y: 2000 },
      { width: 356, height: 220 },
      desktopVp,
      insets
    );
    expect(clampedBottomRight).toEqual({
      x: desktopVp.width - 356 - insets.right,
      y: desktopVp.height - 220 - insets.bottom,
    });
  });

  it('locks top drag handle at insets.top when a panel exceeds usable viewport height', () => {
    const shortVp = { width: 390, height: 420 };
    const insets = getRelaxSafeInsets(shortVp, 52);
    const tallPanel = { width: 366, height: 600 };

    const clamped = clampPanelPosition({ x: 20, y: 300 }, tallPanel, shortVp, insets);
    expect(clamped.y).toBe(insets.top);
    expect(getMaxUsablePanelHeight(shortVp, insets)).toBe(420 - insets.top - insets.bottom);
  });

  it('re-clamps an expanded Spotify card upward when expanded near the bottom edge', () => {
    const insets = getRelaxSafeInsets(desktopVp, 54);
    const collapsedNearBottom = { x: 908, y: 700 };
    const expandedPos = clampPanelPosition(collapsedNearBottom, { width: 356, height: 540 }, desktopVp, insets);
    expect(expandedPos.y).toBe(800 - 540 - insets.bottom);
    expect(expandedPos.y).toBeGreaterThanOrEqual(insets.top);
  });

  it('computes keyboard presets and arrow-key nudges within safe viewport bounds', () => {
    const insets = getRelaxSafeInsets(desktopVp, 54);
    const size = { width: 356, height: 100 };

    const topLeft = getPresetPanelPosition('spotify', 'top-left', size, desktopVp, insets);
    expect(topLeft).toEqual({ x: insets.left, y: insets.top });

    const bottomLeft = getPresetPanelPosition('spotify', 'bottom-left', size, desktopVp, insets);
    expect(bottomLeft).toEqual({ x: insets.left, y: desktopVp.height - 100 - 20 });

    const nudged = nudgePanelPosition(topLeft, -50, 32, size, desktopVp, insets);
    expect(nudged).toEqual({ x: insets.left, y: insets.top + 32 });
  });

  it('parses valid desktop/mobile stored layouts and rejects corrupted JSON safely', () => {
    const valid = parseStoredRelaxLayout(
      JSON.stringify({
        desktop: { spotify: { x: 100.4, y: 80.7 }, dock: { x: 200, y: 500 } },
        mobile: { dock: { x: 12, y: 400 }, spotify: { x: 'bad', y: null } },
      })
    );
    expect(valid).toEqual({
      desktop: { spotify: { x: 100, y: 81 }, dock: { x: 200, y: 500 } },
      mobile: { dock: { x: 12, y: 400 } },
    });

    expect(parseStoredRelaxLayout('{corrupted')).toEqual({ desktop: {}, mobile: {} });
    expect(parseStoredRelaxLayout(null)).toEqual({ desktop: {}, mobile: {} });
  });
});
