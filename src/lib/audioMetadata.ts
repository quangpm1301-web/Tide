export interface LocalAudioTrackMeta {
  title: string;
  artist: string;
  artworkUrl: string | null;
}

export interface ParsedId3Result {
  title: string | null;
  artist: string | null;
  artworkBytes: Uint8Array | null;
  artworkMime: string | null;
}

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|flac|aac|opus|webm)$/i;

export function parseFilenameTrackMeta(filename: string): { title: string; artist: string } {
  const base = filename
    .replace(/^.*[\\/]/, '')
    .replace(AUDIO_EXT_RE, '')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!base) return { title: 'Untitled audio', artist: '' };

  const dashIdx = base.indexOf(' - ');
  if (dashIdx > 0 && dashIdx < base.length - 3) {
    const artist = base.slice(0, dashIdx).trim();
    const title = base.slice(dashIdx + 3).trim();
    if (artist && title) return { title, artist };
  }

  return { title: base, artist: '' };
}

function readSynchsafeInt(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function decodeId3Text(bytes: Uint8Array): string {
  if (bytes.length < 2) return '';
  const encoding = bytes[0];
  const payload = bytes.subarray(1);

  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(payload).replace(/\0+$/g, '').trim();
    }
    if (encoding === 1) {
      // UTF-16 with BOM
      if (payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(payload.subarray(2)).replace(/\0+$/g, '').trim();
      }
      if (payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(payload.subarray(2)).replace(/\0+$/g, '').trim();
      }
      return new TextDecoder('utf-16le').decode(payload).replace(/\0+$/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(payload).replace(/\0+$/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(payload).replace(/\0+$/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(payload).replace(/\0+$/g, '').trim();
  }
}

function parseApicFrame(bytes: Uint8Array): { mime: string; data: Uint8Array } | null {
  if (bytes.length < 8) return null;
  const encoding = bytes[0];
  let cursor = 1;

  // Null-terminated MIME string (ASCII/ISO-8859-1)
  const mimeEnd = bytes.indexOf(0, cursor);
  if (mimeEnd === -1 || mimeEnd > cursor + 64) return null;
  let mime = new TextDecoder('iso-8859-1').decode(bytes.subarray(cursor, mimeEnd)).trim().toLowerCase();
  if (!mime || mime === 'jpg') mime = 'image/jpeg';
  else if (mime === 'png') mime = 'image/png';
  if (!mime.startsWith('image/')) return null;

  cursor = mimeEnd + 1;
  if (cursor >= bytes.length) return null;

  // Picture type byte
  cursor += 1;

  // Skip null-terminated description (1-byte null for enc 0/3, 2-byte null for UTF-16 enc 1/2)
  if (encoding === 1 || encoding === 2) {
    while (cursor + 1 < bytes.length) {
      if (bytes[cursor] === 0 && bytes[cursor + 1] === 0) {
        cursor += 2;
        break;
      }
      cursor += 2;
    }
  } else {
    const descEnd = bytes.indexOf(0, cursor);
    if (descEnd === -1) return null;
    cursor = descEnd + 1;
  }

  if (cursor >= bytes.length) return null;
  const imgBytes = bytes.slice(cursor);
  if (imgBytes.length < 16) return null;
  return { mime, data: imgBytes };
}

/**
 * Lightweight zero-dependency ID3v2.3 / ID3v2.4 parser for local MP3 files.
 * Extracts TIT2 (title), TPE1 (artist), and APIC (embedded album artwork).
 */
export function parseId3v2Metadata(buffer: ArrayBuffer): ParsedId3Result {
  const empty: ParsedId3Result = { title: null, artist: null, artworkBytes: null, artworkMime: null };
  if (buffer.byteLength < 10) return empty;

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Header must begin with "ID3"
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return empty;

  const majorVersion = bytes[3] ?? 0;
  if (majorVersion !== 3 && majorVersion !== 4) return empty;

  const flags = bytes[5] ?? 0;
  const tagSize = readSynchsafeInt(view, 6);
  const tagEnd = Math.min(buffer.byteLength, 10 + tagSize);

  let offset = 10;
  // Skip optional extended header
  if ((flags & 0x40) !== 0 && offset + 4 <= tagEnd) {
    const extSize =
      majorVersion === 4 ? readSynchsafeInt(view, offset) : view.getUint32(offset, false);
    offset += majorVersion === 4 ? extSize : 4 + extSize;
  }

  let title: string | null = null;
  let artist: string | null = null;
  let artworkBytes: Uint8Array | null = null;
  let artworkMime: string | null = null;

  while (offset + 10 <= tagEnd) {
    if (bytes[offset] === 0) break; // padding

    const frameId = String.fromCharCode(
      bytes[offset]!,
      bytes[offset + 1]!,
      bytes[offset + 2]!,
      bytes[offset + 3]!
    );
    const frameSize =
      majorVersion === 4 ? readSynchsafeInt(view, offset + 4) : view.getUint32(offset + 4, false);

    if (frameSize <= 0 || offset + 10 + frameSize > tagEnd) break;

    const framePayload = bytes.subarray(offset + 10, offset + 10 + frameSize);

    if (frameId === 'TIT2' && !title) {
      const decoded = decodeId3Text(framePayload);
      if (decoded) title = decoded;
    } else if (frameId === 'TPE1' && !artist) {
      const decoded = decodeId3Text(framePayload);
      if (decoded) artist = decoded;
    } else if (frameId === 'APIC' && !artworkBytes) {
      const pic = parseApicFrame(framePayload);
      if (pic) {
        artworkBytes = pic.data;
        artworkMime = pic.mime;
      }
    }

    if (title && artist && artworkBytes) break;
    offset += 10 + frameSize;
  }

  return { title, artist, artworkBytes, artworkMime };
}

export async function extractLocalAudioMetadata(file: File): Promise<LocalAudioTrackMeta> {
  const fromName = parseFilenameTrackMeta(file.name);
  try {
    // Read up to 1.5 MB header slice so embedded album art in MP3s loads cleanly without reading huge audio bodies
    const slice = file.slice(0, Math.min(file.size, 1_536 * 1024));
    const buffer = await slice.arrayBuffer();
    const id3 = parseId3v2Metadata(buffer);
    let artworkUrl: string | null = null;
    if (id3.artworkBytes && id3.artworkMime) {
      const blob = new Blob([id3.artworkBytes as Uint8Array<ArrayBuffer>], { type: id3.artworkMime });
      artworkUrl = URL.createObjectURL(blob);
    }
    return {
      title: id3.title || fromName.title,
      artist: id3.artist || fromName.artist,
      artworkUrl,
    };
  } catch {
    return {
      title: fromName.title,
      artist: fromName.artist,
      artworkUrl: null,
    };
  }
}
