/**
 * Worker-first API client.
 *
 * Every request goes to the central API (Cloudflare Workers, api on
 * https://immitrip.com) with the user's Supabase session token in the
 * Authorization header. The app NEVER calls PostgREST / the database
 * directly, and NEVER holds a service-role key (same rule as the feed:
 * the Worker enforces auth, business rules and rate limits).
 *
 * - HTTPS only (API_BASE_URL is https://immitrip.com; anything else is refused).
 * - 10s timeout so a dead network fails fast instead of hanging the UI.
 * - No personal data in logs: errors carry status + path only.
 */

import { API_BASE_URL } from '../config';
import { clampPageSize } from './validation';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface ApiClientOptions {
  getAccessToken: () => Promise<string | null>;
}

const FETCH_TIMEOUT_MS = 10_000;

function assertHttps(url: string): void {
  if (!url.startsWith('https://')) {
    throw new Error('API base URL must be https');
  }
}

export function createApiClient(options: ApiClientOptions) {
  async function request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    assertHttps(API_BASE_URL);
    const token = await options.getAccessToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers ?? {}),
        },
      });
      if (!res.ok) {
        // Never leak the body (it may contain user data) into the error.
        throw new ApiError(res.status, `Request failed: ${res.status}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError(0, 'Request timed out');
      }
      throw new ApiError(0, 'Network unavailable');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body: unknown) =>
      request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
    put: <T>(path: string, body: unknown) =>
      request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
    del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),

    /** Feed page, Worker-first: GET /api/home/page?page=&limit= (feed Worker). */
    homePage: (page: number) =>
      request<{ posts: FeedPost[]; nextPage: number | null }>(
        `/api/home/page?page=${Math.max(0, page)}&limit=${clampPageSize(10)}`,
      ),
    /** Viral Shorts: GET /api/shorts/viral (feed Worker). */
    viralShorts: () =>
      request<{ shorts: Short[] }>(`/api/shorts/viral`),
    /** Notifications: GET /api/account/notifications. */
    notifications: () =>
      request<{ notifications: AppNotification[] }>(
        `/api/account/notifications`,
      ),
  };
}

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  text: string;
  imageUrl: string | null;
  videoUrl: string | null;
  likesCount: number;
  commentsCount: number;
  createdAt: string;
  likedByMe: boolean;
}

export interface Short {
  id: string;
  authorId: string;
  authorName: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  caption: string;
  likesCount: number;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}
