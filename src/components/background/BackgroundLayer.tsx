import { memo, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { TideDatabase } from '../../db/dexie';
import { OceanCanvas } from './OceanCanvas';
import type { AccountPreferences, DeviceSettings } from '../../types/models';

export const GRADIENT_PRESETS: { id: string; label: string; labelEn: string; day: string; night: string }[] = [
  {
    id: 'coastal-mist',
    label: 'Sương biển sớm',
    labelEn: 'Coastal Mist',
    day: 'linear-gradient(155deg, #c7dce5 0%, #aecbd7 48%, #88b3c3 100%)',
    night: 'linear-gradient(155deg, #0b1929 0%, #132c45 52%, #1a3f5c 100%)',
  },
  {
    id: 'coral-dusk',
    label: 'Hoàng hôn san hô',
    labelEn: 'Coral Dusk',
    day: 'linear-gradient(155deg, #e9d4c7 0%, #d8c0ba 48%, #98b9c7 100%)',
    night: 'linear-gradient(155deg, #1b182e 0%, #2b2742 52%, #17344a 100%)',
  },
  {
    id: 'lagoon-breeze',
    label: 'Vịnh ngọc lam',
    labelEn: 'Lagoon Breeze',
    day: 'linear-gradient(155deg, #c4e0db 0%, #a2cfcb 50%, #75aeb8 100%)',
    night: 'linear-gradient(155deg, #092026 0%, #10343d 52%, #124852 100%)',
  },
  {
    id: 'nordic-sand',
    label: 'Cát ấm Bắc Âu',
    labelEn: 'Nordic Sand',
    day: 'linear-gradient(155deg, #e5dfd5 0%, #d6cfc3 50%, #bcc9cc 100%)',
    night: 'linear-gradient(155deg, #171c22 0%, #232b34 52%, #1b2f3d 100%)',
  },
];

interface BackgroundLayerProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
}

export const BackgroundLayer = memo(function BackgroundLayer({
  db,
  preferences,
  deviceSettings,
}: BackgroundLayerProps) {
  const preset =
    GRADIENT_PRESETS.find((p) => p.id === preferences.gradientId) ?? GRADIENT_PRESETS[0]!;

  const wallpaperRecord = useLiveQuery(
    async () => {
      if (preferences.bgMode !== 'image' || !deviceSettings.localWallpaperKey) {
        return null;
      }
      return (await db.localWallpapers.get(deviceSettings.localWallpaperKey)) ?? null;
    },
    [db, preferences.bgMode, deviceSettings.localWallpaperKey]
  );

  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!wallpaperRecord?.blob) {
      setWallpaperUrl(null);
      return;
    }
    const url = URL.createObjectURL(wallpaperRecord.blob);
    setWallpaperUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [wallpaperRecord]);

  const showCustomImage = preferences.bgMode === 'image' && Boolean(wallpaperUrl);

  return (
    <div
      data-tide-bg-layer="main"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none"
      aria-hidden="true"
    >
      {showCustomImage && wallpaperUrl ? (
        <img
          src={wallpaperUrl}
          alt=""
          className="w-full h-full object-cover scale-[1.01] transition-opacity duration-500"
        />
      ) : preferences.bgMode === 'gradient' ? (
        <div
          className="w-full h-full transition-all duration-500"
          style={{
            background: preferences.oceanNight ? preset.night : preset.day,
          }}
        />
      ) : (
        <OceanCanvas
          night={preferences.oceanNight}
          motionEnabled={deviceSettings.motionEnabled}
          dprCap={deviceSettings.canvasDprCap}
          variant="background"
        />
      )}

      {/* Calibrated protective contrast scrim (stronger over uploaded photos so text stays crisp) */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          background: showCustomImage
            ? preferences.oceanNight
              ? 'linear-gradient(180deg, rgb(7 18 30 / 0.62) 0%, rgb(7 18 30 / 0.56) 100%)'
              : 'linear-gradient(180deg, rgb(246 251 253 / 0.6) 0%, rgb(246 251 253 / 0.52) 100%)'
            : 'var(--glass-scrim)',
        }}
      />
    </div>
  );
});
