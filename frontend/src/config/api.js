export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function getPhotoUrl(photo) {
  if (photo?.url && photo.url.startsWith('/')) {
    return `${API_BASE_URL}${photo.url}`;
  }
  return `${API_BASE_URL}/api/photos/${encodeURIComponent(photo?.name || '')}`;
}
