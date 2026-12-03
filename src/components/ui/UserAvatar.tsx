import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { TideDatabase } from '../../db/dexie';
import { PROFILE_AVATAR_KEY } from '../../lib/wallpaperStore';

export function useLocalAvatar(db: TideDatabase) {
  const record = useLiveQuery(
    async () => (await db.localWallpapers.get(PROFILE_AVATAR_KEY)) ?? null,
    [db]
  );
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!record?.blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(record.blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [record]);

  return {
    record: record ?? null,
    localAvatarUrl: objectUrl,
    isGif: record?.mimeType === 'image/gif',
  };
}

interface UserAvatarProps {
  db: TideDatabase;
  googleAvatarUrl: string | null;
  userEmail: string | null;
  sizeClass?: string;
  textClass?: string;
}

export function UserAvatar({
  db,
  googleAvatarUrl,
  userEmail,
  sizeClass = 'w-10 h-10',
  textClass = 'text-[1rem]',
}: UserAvatarProps) {
  const { localAvatarUrl } = useLocalAvatar(db);
  const [imgFailed, setImgFailed] = useState(false);

  const src = localAvatarUrl ?? (!imgFailed ? googleAvatarUrl : null);

  useEffect(() => {
    setImgFailed(false);
  }, [googleAvatarUrl, localAvatarUrl]);

  if (src) {
    return (
      <span
        className={`${sizeClass} rounded-full overflow-hidden flex items-center justify-center shrink-0 ring-1 ring-black/10 dark:ring-white/20 shadow-sm`}
      >
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover block"
        />
      </span>
    );
  }

  return (
    <span
      className={`${sizeClass} rounded-full flex items-center justify-center font-title font-bold ${textClass} shadow-sm shrink-0`}
      style={{
        background: 'var(--active-pill-bg)',
        color: 'var(--active-pill-ink)',
      }}
    >
      {userEmail ? userEmail.charAt(0).toUpperCase() : 'T'}
    </span>
  );
}
