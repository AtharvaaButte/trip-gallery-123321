import { getPhotoFileUrl } from '../config/api.js';

function triggerBlobDownload(blob, filename) {
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
}

function getSafeDownloadName(photo) {
  return photo?.originalName || photo?.filename || photo?.name || `photo-${photo?.id ?? 'item'}.jpg`;
}

export async function downloadSinglePhoto(photo) {
  const url = getPhotoFileUrl(photo);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not download ${getSafeDownloadName(photo)}`);
  }
  const blob = await response.blob();
  triggerBlobDownload(blob, getSafeDownloadName(photo));
}

export async function downloadPhotosBatch(photos, onProgress) {
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < photos.length; i += 1) {
    const photo = photos[i];
    onProgress?.({ current: i + 1, total: photos.length, succeeded, failed });

    try {
      await downloadSinglePhoto(photo);
      succeeded += 1;
    } catch {
      failed += 1;
    }

    // Small spacing helps mobile browsers process sequential downloads reliably.
    if (i < photos.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 260));
    }
  }

  onProgress?.({ current: photos.length, total: photos.length, succeeded, failed });
  return { succeeded, failed };
}

function toAbsoluteUrl(maybeRelativeUrl) {
  try {
    return new URL(maybeRelativeUrl, window.location.href).href;
  } catch {
    return maybeRelativeUrl;
  }
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.focus();
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  return ok;
}

export async function sharePhotos(photos) {
  if (!photos || photos.length === 0) {
    return { mode: 'none' };
  }

  const urls = photos.map((p) => toAbsoluteUrl(getPhotoFileUrl(p)));
  const title =
    photos.length === 1 ? getSafeDownloadName(photos[0]) : `${photos.length} Trip Photos`;

  // Prefer native Web Share with image files on supported mobile browsers.
  if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    try {
      const files = await Promise.all(
        photos.slice(0, 10).map(async (photo) => {
          const res = await fetch(getPhotoFileUrl(photo));
          if (!res.ok) throw new Error('Fetch failed');
          const blob = await res.blob();
          return new File([blob], getSafeDownloadName(photo), {
            type: blob.type || 'image/jpeg',
          });
        }),
      );

      if (navigator.canShare({ files })) {
        await navigator.share({ title, files });
        return { mode: 'native-files' };
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { mode: 'cancelled' };
      }
      // Fall through to link share / clipboard fallback.
    }

    try {
      await navigator.share({
        title,
        text: photos.length === 1 ? title : `${photos.length} photos from Trip Gallery`,
        url: urls[0],
      });
      return { mode: 'native-link' };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { mode: 'cancelled' };
      }
    }
  }

  const copied = await copyText(urls.join('\n'));
  return { mode: copied ? 'copied' : 'open', url: urls[0] };
}
