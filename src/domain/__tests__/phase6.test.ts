import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ensureWorkspaceDefaults, TideDatabase } from '../../db/dexie';
import { exportBackupJson } from '../backup';
import {
  ACTIVE_WALLPAPER_KEY,
  MAX_WALLPAPER_BYTES,
  PROFILE_AVATAR_KEY,
  removeLocalAvatar,
  removeLocalWallpaper,
  saveLocalAvatar,
  saveLocalWallpaper,
} from '../../lib/wallpaperStore';
import { OceanAudioEngine, rainModeToGain } from '../../lib/oceanAudio';

const dbs: TideDatabase[] = [];

async function makeFreshDb(name: string): Promise<TideDatabase> {
  const db = new TideDatabase(`phase6_${name}_${Math.random().toString(36).slice(2, 8)}`);
  dbs.push(db);
  await ensureWorkspaceDefaults(db);
  return db;
}

afterEach(async () => {
  while (dbs.length > 0) {
    const db = dbs.pop()!;
    db.close();
    await db.delete();
  }
});

describe('Phase 6C — Local Custom Wallpaper & JSON Backup Exclusion', () => {
  it('validates MIME & size, saves locally in IndexedDB, excludes from JSON backup, and removes cleanly', async () => {
    const db = await makeFreshDb('wallpaper');

    const badMime = Object.assign(new Blob(['hello'], { type: 'application/pdf' }), {
      name: 'doc.pdf',
    });
    await expect(saveLocalWallpaper(db, badMime)).rejects.toThrow(/PNG, JPG, WebP/);

    const hugeFile = {
      ...new Blob(['x'], { type: 'image/png' }),
      name: 'huge.png',
      type: 'image/png',
      size: MAX_WALLPAPER_BYTES + 1,
    } as unknown as File;
    await expect(saveLocalWallpaper(db, hugeFile)).rejects.toThrow(/8 MB/);

    const goodFile = Object.assign(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), {
      name: 'secret-ocean-bg.png',
    });
    const saved = await saveLocalWallpaper(db, goodFile);
    expect(saved.key).toBe(ACTIVE_WALLPAPER_KEY);
    expect((await db.deviceSettings.get('device'))?.localWallpaperKey).toBe(ACTIVE_WALLPAPER_KEY);

    // JSON v1 backup MUST exclude local wallpapers strictly
    const backupJson = await exportBackupJson(db);
    expect(backupJson).toContain('"includesWallpapers": false');
    expect(backupJson).not.toContain('secret-ocean-bg.png');
    expect(backupJson).not.toContain('localWallpapers');

    // Removing wallpaper clears table & resets device setting
    await removeLocalWallpaper(db);
    expect(await db.localWallpapers.get(ACTIVE_WALLPAPER_KEY)).toBeUndefined();
    expect((await db.deviceSettings.get('device'))?.localWallpaperKey).toBeNull();
  });

  it('accepts animated GIF and standard images for custom profile avatar and removes cleanly', async () => {
    const db = await makeFreshDb('avatar');

    const badMime = Object.assign(new Blob(['svg'], { type: 'image/svg+xml' }), {
      name: 'bad.svg',
    });
    await expect(saveLocalAvatar(db, badMime)).rejects.toThrow(/GIF/);

    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a header
    const gifFile = Object.assign(new Blob([gifBytes], { type: 'image/gif' }), {
      name: 'wave-cat.gif',
    });
    const saved = await saveLocalAvatar(db, gifFile);
    expect(saved.key).toBe(PROFILE_AVATAR_KEY);
    expect(saved.mimeType).toBe('image/gif');
    expect((await db.localWallpapers.get(PROFILE_AVATAR_KEY))?.fileName).toBe('wave-cat.gif');

    // Also verify JPG with empty OS MIME type or image/jpg resolves cleanly
    const jpgFile = Object.assign(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: '' }), {
      name: 'portrait.jpg',
    });
    const savedJpg = await saveLocalAvatar(db, jpgFile);
    expect(savedJpg.mimeType).toBe('image/jpeg');

    await removeLocalAvatar(db);
    expect(await db.localWallpapers.get(PROFILE_AVATAR_KEY)).toBeUndefined();
  });
});

describe('Phase 6A — Relax 5 Rain Modes & Audio Engine State', () => {
  it('scales rain gains monotonically across all 5 rain modes and tracks audio state cleanly', async () => {
    const off = rainModeToGain('off');
    const drizzle = rainModeToGain('drizzle');
    const moderate = rainModeToGain('moderate');
    const heavy = rainModeToGain('heavy');
    const randLow = rainModeToGain('random', 0);
    const randHigh = rainModeToGain('random', 1);

    expect(off).toBe(0);
    expect(drizzle).toBeGreaterThan(off);
    expect(moderate).toBeGreaterThan(drizzle);
    expect(heavy).toBeGreaterThan(moderate);
    expect(randHigh).toBeGreaterThan(randLow);

    const engine = new OceanAudioEngine();
    await engine.sync({ enabled: true, volume: 75, rainMode: 'heavy', wind: 60 });
    const state = engine.getState();
    expect(state.enabled).toBe(true);
    expect(state.volume).toBe(75);
    expect(state.rainMode).toBe('heavy');
    expect(state.wind).toBe(60);
    expect(state.effectiveRainLevel).toBe(heavy);

    await engine.sync({ enabled: false });
    expect(engine.getState().enabled).toBe(false);
    engine.dispose();
  });
});
