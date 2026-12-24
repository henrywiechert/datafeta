// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * API Client Core
 * 
 * Provides shared HTTP client functionality for all API services:
 * - Error handling: every failure is an ApiError with status and code
 * - Request cancellation
 * - Tab ID headers for session isolation
 * - Base URL configuration
 */

import { getTabId } from '../../utils/tabSession';

// Derive API base: Prefer explicit env var (REACT_APP_API_BASE, e.g. "/api/v1"), else fall back to
// same-origin relative path (when frontend served by backend) and append /data segment used by router.
// This avoids hard-coded localhost:8000 which breaks when containerized behind another host/port.
const apiBasePrefix = (process.env.REACT_APP_API_BASE || '/api/v1').replace(/\/$/, '');
export const API_BASE_URL = `${apiBasePrefix}/data`;
export const API_BASE_PREFIX = apiBasePrefix;

/** Error codes the client assigns itself. Every other code comes from the backend. */
export const CLIENT_ERROR_CODES = {
  /** The caller's signal aborted the request. */
  cancelled: 'cancelled',
  /** No response: the server was not reached. */
  network: 'network_error',
  /** A failed response that carries no backend code. */
  http: 'http_error',
} as const;

/**
 * The error of every request path (fetch and upload).
 *
 * - `status`: the HTTP status; 0 when there was no response.
 * - `code`: stable and machine-readable: the backend's `code`, else one of
 *   CLIENT_ERROR_CODES. Branch on this or on `status`, never on the message.
 * - `detail`: the backend's `detail` as sent (text, validation list or object).
 * - `message`: the text to show.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: unknown;

  constructor(message: string, info: { status: number; code: string; detail?: unknown }) {
    super(message);
    this.name = 'ApiError';
    this.status = info.status;
    this.code = info.code;
    this.detail = info.detail ?? null;
  }
}

/**
 * True when a request ended because its caller aborted it. Also true for the
 * raw AbortError that reading a response body rejects with.
 */
export function isCancelled(error: unknown): boolean {
  if (error instanceof ApiError) return error.code === CLIENT_ERROR_CODES.cancelled;
  return (error as { name?: unknown } | null)?.name === 'AbortError';
}

let unauthorizedHandler: ((error: ApiError) => void) | null = null;

/**
 * Register the one handler for 401 responses (e.g. go to the login page). It
 * runs before the error is thrown to the caller. Pass null to remove it.
 */
export function setUnauthorizedHandler(handler: ((error: ApiError) => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * The single fetch path for backend requests.
 *
 * - Adds tab ID header for session isolation
 * - Throws ApiError for a failed response, a cancelled request and an
 *   unreachable server
 */
export async function fetchWithErrorHandling(
  url: string, 
  options: RequestInit = {}, 
  signal?: AbortSignal
): Promise<Response> {
  // Merge existing headers with the tab ID header
  const existingHeaders = options.headers instanceof Headers 
    ? Object.fromEntries(options.headers.entries())
    : (options.headers || {});
  
  const fetchOptions: RequestInit = {
    ...options,
    headers: {
      ...existingHeaders,
      'X-Tab-Id': getTabId(), // Include tab ID for per-tab session isolation
    },
    signal: signal || (options.signal),
    credentials: 'include', // Include cookies in all requests
  };

  try {
    const response = await fetch(url, fetchOptions);
    
    if (!response.ok) {
      let body = '';
      try {
        body = await response.text();
      } catch (readError) {
        console.error("Failed to read error response:", readError);
      }
      throw apiErrorFromResponse(
        response.status, response.statusText, response.headers.get('content-type'), body,
      );
    }
    
    return response;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (isCancelled(error)) throw cancelledError();
    throw new ApiError(error instanceof Error ? error.message : String(error), {
      status: 0,
      code: CLIENT_ERROR_CODES.network,
    });
  }
}

/** The error of a request its caller aborted. */
export function cancelledError(): ApiError {
  return new ApiError('Request was cancelled', { status: 0, code: CLIENT_ERROR_CODES.cancelled });
}

/**
 * The error for a failed response. Its message is the JSON `detail` (or the
 * whole JSON), else the raw text, else the status.
 */
function apiErrorFromResponse(
  status: number,
  statusText: string,
  contentType: string | null,
  body: string,
): ApiError {
  let message = body || `Request failed with status ${status}`;
  let code: string = CLIENT_ERROR_CODES.http;
  let detail: unknown = null;
  if (contentType && contentType.includes('application/json')) {
    try {
      const errorData = JSON.parse(body);
      detail = errorData?.detail ?? null;
      if (typeof errorData?.code === 'string') code = errorData.code;
      message = detail ? messageFromDetail(detail) : JSON.stringify(errorData);
    } catch (parseError) {
      console.error("Failed to parse error response:", parseError);
      message = `Request failed with status ${status} (${statusText})`;
    }
  }
  const error = new ApiError(message, { status, code, detail });
  if (status === 401) unauthorizedHandler?.(error);
  return error;
}

/** Readable text for a backend `detail`, which is a list for request validation errors. */
function messageFromDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => (item && Array.isArray(item.loc) && item.msg
        ? `${item.loc.join(' -> ')}: ${item.msg}`
        : JSON.stringify(item)))
      .join('; ');
  }
  return JSON.stringify(detail);
}

/** Bytes of a request body sent so far, of `total`. */
export type UploadProgressHandler = (loaded: number, total: number) => void;

/**
 * POST form data like fetchWithErrorHandling, but through XMLHttpRequest so
 * the upload progress can be reported (fetch cannot). Resolves to the parsed
 * JSON response and fails with the same ApiError.
 */
export function postFormWithUploadProgress<T>(
  url: string,
  body: FormData,
  onUploadProgress: UploadProgressHandler,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true; // Include cookies, like fetchWithErrorHandling
    xhr.setRequestHeader('X-Tab-Id', getTabId());

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onUploadProgress(event.loaded, event.total);
    };
    // Small bodies may skip progress events; this one always marks the end.
    xhr.upload.onload = (event) => {
      const total = event.lengthComputable ? event.total : 1;
      onUploadProgress(total, total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as T);
        } catch {
          reject(new Error(`Invalid response from ${url}`));
        }
        return;
      }
      reject(apiErrorFromResponse(
        xhr.status, xhr.statusText, xhr.getResponseHeader('content-type'), xhr.responseText,
      ));
    };
    xhr.onerror = () => reject(new ApiError('Network error: the server could not be reached', {
      status: 0,
      code: CLIENT_ERROR_CODES.network,
    }));
    xhr.onabort = () => reject(cancelledError());

    if (signal) {
      if (signal.aborted) {
        reject(cancelledError());
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(body);
  });
}

/**
 * Build URL with query parameters (helper utility)
 */
export function buildUrl(path: string, params?: Record<string, string | number | undefined>): string {
  const base = API_BASE_URL.startsWith('http') ? API_BASE_URL : `${window.location.origin}${API_BASE_URL}`;
  const url = new URL(`${base}${path}`);
  
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        url.searchParams.append(key, String(value));
      }
    });
  }
  
  return url.toString();
}
