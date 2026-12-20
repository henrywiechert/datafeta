// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * API Client Core
 * 
 * Provides shared HTTP client functionality for all API services:
 * - Error handling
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

// Global abort controller for managing cancellable requests
let currentAbortController: AbortController | null = null;

/**
 * Create and manage abort controllers for request cancellation
 */
export function createAbortController(): AbortController {
  // Cancel any existing request
  if (currentAbortController) {
    currentAbortController.abort();
  }
  
  // Create new controller
  currentAbortController = new AbortController();
  return currentAbortController;
}

/**
 * Get current abort controller
 */
export function getCurrentAbortController(): AbortController | null {
  return currentAbortController;
}

/**
 * Cancel all ongoing requests
 */
export function cancelAllRequests(): void {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
}

/**
 * Handle fetch with improved error handling
 * 
 * - Adds tab ID header for session isolation
 * - Handles JSON and text error responses
 * - Converts AbortError to user-friendly message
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
      throw new Error(errorMessageFromResponse(
        response.status, response.statusText, response.headers.get('content-type'), body,
      ));
    }
    
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Request was cancelled');
    }
    throw error;
  }
}

/**
 * The message for a failed response: the JSON `detail` (or the whole JSON),
 * else the raw text, else the status.
 */
function errorMessageFromResponse(
  status: number,
  statusText: string,
  contentType: string | null,
  body: string,
): string {
  if (contentType && contentType.includes('application/json')) {
    try {
      const errorData = JSON.parse(body);
      return errorData.detail || JSON.stringify(errorData);
    } catch (parseError) {
      console.error("Failed to parse error response:", parseError);
      return `Request failed with status ${status} (${statusText})`;
    }
  }
  return body || `Request failed with status ${status}`;
}

/** Bytes of a request body sent so far, of `total`. */
export type UploadProgressHandler = (loaded: number, total: number) => void;

/**
 * POST form data like fetchWithErrorHandling, but through XMLHttpRequest so
 * the upload progress can be reported (fetch cannot). Resolves to the parsed
 * JSON response.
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
      reject(new Error(errorMessageFromResponse(
        xhr.status, xhr.statusText, xhr.getResponseHeader('content-type'), xhr.responseText,
      )));
    };
    xhr.onerror = () => reject(new Error('Network error: the server could not be reached'));
    xhr.onabort = () => reject(new Error('Request was cancelled'));

    if (signal) {
      if (signal.aborted) {
        reject(new Error('Request was cancelled'));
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
