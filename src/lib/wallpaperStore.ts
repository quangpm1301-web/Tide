import type { TideDatabase } from '../db/dexie';
import type { LocalWallpaperRecord } from '../types/models';

export const ACTIVE_WALLPAPER_KEY = 'active-wallpaper';
export const PROFILE_AVATAR_KEY = 'profile-avatar';
export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_AVATAR_BYTES = 15 * 1024 * 1024; // 15 MB (supports animated GIFs)
export const ALLOWED_WALLPAPER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
]);
export const ALLOWED_AVATAR_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/gif',
]);

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

function resolveImageMime(file: { name?: string; type?: string }): string {
  const raw = (file.type ?? '').toLowerCase().trim();
  if (raw === 'image/jpg' || raw === 'image/pjpeg') return 'image/jpeg';
  if (raw) return raw;
  const ext = (file.name ?? '').split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_MIME[ext] ?? '';
}

async function toStandaloneBlob(file: Blob, mimeType: string): Promise<Blob> {
  try {
    if (typeof file.arrayBuffer === 'function') {
      const buf = await file.arrayBuffer();
      return new Blob([buf], { type: mimeType });
    }
  } catch {
    // Fallback to raw blob if arrayBuffer is unavailable in test mocks
  }
  return file;
}

/**
 * Validates and saves a custom wallpaper Blob strictly inside device-local IndexedDB
 * (`localWallpapers`), never synced to Cloud and never embedded in JSON v1 backups.
 */
export async function saveLocalWallpaper(
  db: TideDatabase,
  file: { name: string; type: string; size: number } & Blob
): Promise<LocalWallpaperRecord> {
  const mime = resolveImageMime(file);
  if (!ALLOWED_WALLPAPER_MIMES.has(mime)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG, WebP hoặc AVIF.');
  }
  if (file.size <= 0 || file.size > MAX_WALLPAPER_BYTES) {
    throw new Error('Dung lượng ảnh nền không được vượt quá 8 MB.');
  }

  const standaloneBlob = await toStandaloneBlob(file, mime);

  const record: LocalWallpaperRecord = {
    key: ACTIVE_WALLPAPER_KEY,
    mimeType: mime,
    fileName: file.name || 'wallpaper',
    blob: standaloneBlob,
    updatedAt: new Date().toISOString(),
  };

  await db.transaction('rw', [db.localWallpapers, db.deviceSettings], async () => {
    await db.localWallpapers.put(record);
    const dev = await db.deviceSettings.get('device');
    if (dev) {
      await db.deviceSettings.put({
        ...dev,
        localWallpaperKey: ACTIVE_WALLPAPER_KEY,
      });
    }
  });

  return record;
}

export async function removeLocalWallpaper(db: TideDatabase): Promise<void> {
  await db.transaction('rw', [db.localWallpapers, db.deviceSettings], async () => {
    await db.localWallpapers.delete(ACTIVE_WALLPAPER_KEY);
    const dev = await db.deviceSettings.get('device');
    if (dev) {
      await db.deviceSettings.put({
        ...dev,
        localWallpaperKey: null,
      });
    }
  });
}

/**
 * Validates and saves a custom profile avatar (PNG, JPG, WebP, AVIF, and animated GIF)
 * as a self-contained Blob in device-local IndexedDB (works reliably even for OneDrive files
 * or files whose OS MIME type is empty / image/jpg).
 */
export async function saveLocalAvatar(
  db: TideDatabase,
  file: { name: string; type: string; size: number } & Blob
): Promise<LocalWallpaperRecord> {
  const mime = resolveImageMime(file);
  if (!ALLOWED_AVATAR_MIMES.has(mime)) {
    throw new Error('Chỉ hỗ trợ ảnh đại diện PNG, JPG, WebP, AVIF hoặc GIF.');
  }
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    throw new Error('Dung lượng ảnh đại diện không được vượt quá 15 MB.');
  }

  const standaloneBlob = await toStandaloneBlob(file, mime);

  const record: LocalWallpaperRecord = {
    key: PROFILE_AVATAR_KEY,
    mimeType: mime,
    fileName: file.name || 'avatar',
    blob: standaloneBlob,
    updatedAt: new Date().toISOString(),
  };

  await db.localWallpapers.put(record);
  return record;
}

export async function removeLocalAvatar(db: TideDatabase): Promise<void> {
  await db.localWallpapers.delete(PROFILE_AVATAR_KEY);
}
