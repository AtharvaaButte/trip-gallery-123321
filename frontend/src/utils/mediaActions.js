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
