import type { TideDatabase } from '../db/dexie';
import type { LocalWallpaperRecord } from '../types/models';

export const ACTIVE_WALLPAPER_KEY = 'active-wallpaper';
export const PROFILE_AVATAR_KEY = 'profile-avatar';
export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_AVATAR_BYTES = 8 * 1024 * 1024; // 8 MB (supports animated GIF)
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

/**
 * Validates and saves a custom wallpaper Blob strictly inside device-local IndexedDB
 * (`localWallpapers`), never synced to Cloud and never embedded in JSON v1 backups.
 */
export async function saveLocalWallpaper(
  db: TideDatabase,
  file: { name: string; type: string; size: number } & Blob
): Promise<LocalWallpaperRecord> {
  if (!ALLOWED_WALLPAPER_MIMES.has(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG, WebP hoặc AVIF.');
  }
  if (file.size <= 0 || file.size > MAX_WALLPAPER_BYTES) {
    throw new Error('Dung lượng ảnh nền không được vượt quá 8 MB.');
  }

  const record: LocalWallpaperRecord = {
    key: ACTIVE_WALLPAPER_KEY,
    mimeType: file.type,
    fileName: file.name || 'wallpaper',
    blob: file,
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
 * Validates and saves a custom profile avatar (including animated GIF) in device-local IndexedDB.
 */
export async function saveLocalAvatar(
  db: TideDatabase,
  file: { name: string; type: string; size: number } & Blob
): Promise<LocalWallpaperRecord> {
  if (!ALLOWED_AVATAR_MIMES.has(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh đại diện PNG, JPG, WebP, AVIF hoặc GIF.');
  }
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    throw new Error('Dung lượng ảnh đại diện không được vượt quá 8 MB.');
  }

  const record: LocalWallpaperRecord = {
    key: PROFILE_AVATAR_KEY,
    mimeType: file.type,
    fileName: file.name || 'avatar',
    blob: file,
    updatedAt: new Date().toISOString(),
  };

  await db.localWallpapers.put(record);
  return record;
}

export async function removeLocalAvatar(db: TideDatabase): Promise<void> {
  await db.localWallpapers.delete(PROFILE_AVATAR_KEY);
}
