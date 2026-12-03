import { Disc3 } from 'lucide-react';

interface SpinningVinylProps {
  artworkUrl: string | null;
  artworkAlt: string;
  isPlaying: boolean;
}

/**
 * Glossy dark-navy / obsidian spinning vinyl record for Tide's Relax Spotify panel.
 * - Uses CSS `animation-play-state` so pausing freezes the disc smoothly in place.
 * - Keeps specular glossy sheen static while grooves & circular center artwork rotate clockwise.
 * - Respects both OS `prefers-reduced-motion: reduce` and Tide's `data-motion="reduced"`.
 */
export function SpinningVinyl({ artworkUrl, artworkAlt, isPlaying }: SpinningVinylProps) {
  return (
    <div
      className="relative flex items-center justify-center py-2 px-4 select-none pointer-events-none"
      aria-label={artworkAlt}
      role="img"
    >
      <div className="relative w-[220px] h-[220px] sm:w-[216px] sm:h-[216px] xl:w-[228px] xl:h-[228px] flex items-center justify-center">
        {/* Soft Emerald Ambient Glow matching Tide's dark navy & Spotify accent */}
        <div
          aria-hidden="true"
          className={`absolute -inset-4 rounded-full blur-2xl transition-opacity duration-500 ${
            isPlaying ? 'opacity-90' : 'opacity-50'
          }`}
          style={{
            background:
              'radial-gradient(circle, rgba(29, 185, 84, 0.34) 0%, rgba(16, 185, 129, 0.16) 44%, rgba(11, 25, 41, 0) 74%)',
          }}
        />

        {/* Rotating Vinyl Disc + Grooves + Circular Center Artwork */}
        <div
          data-vinyl-disc="true"
          data-playing={isPlaying ? 'true' : 'false'}
          className="relative w-full h-full rounded-full tide-vinyl-spin flex items-center justify-center"
          style={{
            animationPlayState: isPlaying ? 'running' : 'paused',
            background:
              'radial-gradient(circle at 50% 50%, #101722 0%, #090e16 36%, #05080d 72%, #0c131f 96%, #182334 100%)',
            boxShadow:
              '0 18px 42px -10px rgba(2, 8, 18, 0.78), 0 0 28px -4px rgba(29, 185, 84, 0.28), inset 0 0 0 1px rgba(255, 255, 255, 0.12), inset 0 0 18px rgba(0, 0, 0, 0.85)',
          }}
        >
          {/* Subtle Concentric Circular Vinyl Grooves */}
          <div
            aria-hidden="true"
            className="absolute inset-[5%] rounded-full"
            style={{
              background:
                'repeating-radial-gradient(circle at center, rgba(255, 255, 255, 0.055) 0px, rgba(255, 255, 255, 0.055) 0.9px, transparent 1.4px, transparent 4.6px)',
              maskImage: 'radial-gradient(circle, transparent 36%, black 38%, black 98%, transparent 100%)',
              WebkitMaskImage:
                'radial-gradient(circle, transparent 36%, black 38%, black 98%, transparent 100%)',
            }}
          />

          {/* Subtle Inner Lead-Out Track Ring */}
          <div
            aria-hidden="true"
            className="absolute inset-[27%] rounded-full border border-white/[0.08]"
          />

          {/* Circular Center Album Artwork Label */}
          <div
            className="relative w-[40%] h-[40%] rounded-full overflow-hidden flex items-center justify-center"
            style={{
              background:
                'radial-gradient(circle at 30% 30%, rgba(29, 185, 84, 0.32), rgba(11, 25, 41, 0.96) 72%)',
              boxShadow:
                '0 0 0 3px #070c14, 0 0 0 4.5px rgba(29, 185, 84, 0.28), inset 0 0 10px rgba(0, 0, 0, 0.45)',
            }}
          >
            {artworkUrl ? (
              <img
                key={artworkUrl}
                src={artworkUrl}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover transition-opacity duration-300"
              />
            ) : (
              <Disc3 className="w-8 h-8 text-emerald-400/80" aria-hidden="true" />
            )}

            {/* Subtle gloss ring inside label */}
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full ring-1 ring-inset ring-white/15"
            />
          </div>

          {/* Metallic Center Spindle Hole */}
          <div
            aria-hidden="true"
            className="absolute w-3.5 h-3.5 rounded-full"
            style={{
              background: 'radial-gradient(circle at 35% 35%, #1d2d40, #070d16 70%)',
              boxShadow:
                '0 0 0 1.5px rgba(255, 255, 255, 0.22), inset 0 1px 2px rgba(0, 0, 0, 0.9)',
            }}
          />
        </div>

        {/* Non-Rotating Glossy Specular Light Sheen (stays aligned to room lighting while vinyl spins) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background:
              'conic-gradient(from 32deg at 50% 50%, transparent 0deg, rgba(255, 255, 255, 0.11) 24deg, transparent 56deg, transparent 175deg, rgba(29, 185, 84, 0.08) 206deg, rgba(255, 255, 255, 0.08) 222deg, transparent 255deg)',
            maskImage: 'radial-gradient(circle, transparent 36%, black 38%, black 100%)',
            WebkitMaskImage: 'radial-gradient(circle, transparent 36%, black 38%, black 100%)',
          }}
        />
      </div>
    </div>
  );
}
