import { OceanCanvas } from './OceanCanvas';
import type { AccountPreferences, DeviceSettings } from '../../types/models';

export const GRADIENT_PRESETS: { id: string; label: string; day: string; night: string }[] = [
  {
    id: 'coastal-mist',
    label: 'Sương biển sớm',
    day: 'linear-gradient(155deg, #d7edf2 0%, #c1dfe7 48%, #98c7d4 100%)',
    night: 'linear-gradient(155deg, #0b1929 0%, #132c45 52%, #1a3f5c 100%)',
  },
  {
    id: 'coral-dusk',
    label: 'Hoàng hôn san hô',
    day: 'linear-gradient(155deg, #f8e4d8 0%, #e7cfc8 48%, #a9cad6 100%)',
    night: 'linear-gradient(155deg, #1b182e 0%, #2b2742 52%, #17344a 100%)',
  },
  {
    id: 'lagoon-breeze',
    label: 'Vịnh ngọc lam',
    day: 'linear-gradient(155deg, #d6f0eb 0%, #b5e0dc 50%, #86bec7 100%)',
    night: 'linear-gradient(155deg, #092026 0%, #10343d 52%, #124852 100%)',
  },
  {
    id: 'nordic-sand',
    label: 'Cát ấm Bắc Âu',
    day: 'linear-gradient(155deg, #f4efe6 0%, #e6dfd2 50%, #cfd8d9 100%)',
    night: 'linear-gradient(155deg, #171c22 0%, #232b34 52%, #1b2f3d 100%)',
  },
];

interface BackgroundLayerProps {
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
}

export function BackgroundLayer({ preferences, deviceSettings }: BackgroundLayerProps) {
  const preset =
    GRADIENT_PRESETS.find((p) => p.id === preferences.gradientId) ?? GRADIENT_PRESETS[0]!;

  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden="true">
      {preferences.bgMode === 'ocean' ? (
        <OceanCanvas
          night={preferences.oceanNight}
          motionEnabled={deviceSettings.motionEnabled}
          dprCap={deviceSettings.canvasDprCap}
          variant="background"
        />
      ) : (
        <div
          className="w-full h-full transition-all duration-500"
          style={{
            background: preferences.oceanNight ? preset.night : preset.day,
          }}
        />
      )}
      {/* Calibrated protective contrast scrim over live ocean/gradient */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{ background: 'var(--glass-scrim)' }}
      />
    </div>
  );
}
