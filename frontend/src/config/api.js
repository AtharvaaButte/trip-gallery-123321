export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function getPhotoFileUrl(photo) {
  if (photo?.url && photo.url.startsWith('/')) {
    return `${API_BASE_URL}${photo.url}`;
  }
  return `${API_BASE_URL}/api/photos/${encodeURIComponent(String(photo?.id ?? ''))}/file`;
}

export function getPhotoThumbUrl(photo) {
  if (photo?.thumbUrl && photo.thumbUrl.startsWith('/')) {
    return `${API_BASE_URL}${photo.thumbUrl}`;
  }
  if (photo?.id != null) {
    return `${API_BASE_URL}/api/photos/${encodeURIComponent(String(photo.id))}/thumb`;
  }
  return getPhotoFileUrl(photo);
}

export function getPhotoUrl(photo) {
  return getPhotoFileUrl(photo);
}
