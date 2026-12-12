export function getApiBaseUrl(): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000';
  return base.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : '/' + path;
  const pathWithoutPrefix = cleanPath.replace(/^\/api\/v1/, '');
  return getApiBaseUrl() + '/api/v1' + pathWithoutPrefix;
}

export class SessionExpiredError extends Error {
  constructor(message = 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

let refreshInFlight: Promise<string | null> | null = null;

export function clearSessionStorage() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('fz_token');
  localStorage.removeItem('fz_refresh');
  localStorage.removeItem('fz_roles');
}

export async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refreshToken = localStorage.getItem('fz_refresh');
    if (!refreshToken) return null;

    try {
      const res = await fetch(apiUrl('/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data?.accessToken) return null;

      localStorage.setItem('fz_token', data.accessToken);
      if (data.refreshToken) localStorage.setItem('fz_refresh', data.refreshToken);
      if (data.user) localStorage.setItem('fz_user', JSON.stringify(data.user));
      return data.accessToken as string;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

/**
 * Authenticated fetch wrapper with:
 * 1. Single-flight automatic access-token refresh via `fz_refresh` on 401.
 * 2. One automatic retry after 700ms on cold-start 502/503/504 or network errors.
 */
export async function authFetch(pathOrUrl: string, init: RequestInit = {}): Promise<Response> {
  const target = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : apiUrl(pathOrUrl);

  let token = typeof window !== 'undefined' ? localStorage.getItem('fz_token') : null;
  if (!token) {
    token = await refreshAccessToken();
  }
  if (!token) {
    clearSessionStorage();
    throw new SessionExpiredError();
  }

  const doFetch = async (bearer: string): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${bearer}`);
    return fetch(target, { ...init, headers });
  };

  let response: Response;
  try {
    response = await doFetch(token);
  } catch (err) {
    // Transient network error (e.g. cold start / brief drop) -> retry once
    await new Promise((r) => setTimeout(r, 700));
    response = await doFetch(token);
  }

  const isGetMethod = (init.method || 'GET').toUpperCase() === 'GET';
  if (TRANSIENT_STATUSES.has(response.status) || (isGetMethod && response.status === 500)) {
    await new Promise((r) => setTimeout(r, 700));
    response = await doFetch(token);
  }

  if (response.status === 401) {
    const newToken = await refreshAccessToken();
    if (!newToken) {
      clearSessionStorage();
      throw new SessionExpiredError();
    }
    response = await doFetch(newToken);
    if (response.status === 401) {
      clearSessionStorage();
      throw new SessionExpiredError();
    }
  }

  return response;
}

/**
 * Compress an uploaded image file (e.g. payment transfer screenshot) into a
 * lightweight JPEG data URL so uploads stay fast over serverless functions.
 */
export async function compressImageToDataUrl(
  file: File,
  maxWidth = 1080,
  quality = 0.78,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
