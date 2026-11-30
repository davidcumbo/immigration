import { describe, expect, it } from 'vitest';
import { MediaUploadError } from '../resumableUpload';
import { isNetworkError, isRetryable } from './errors';

describe('isNetworkError', () => {
  it('recognises real fetch / offline failures', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(true);
    expect(isNetworkError({ name: 'TypeError', message: 'Load failed' })).toBe(true);
    expect(isNetworkError({ name: 'AbortError', message: 'The user aborted a request.' })).toBe(true);
  });

  it('does not blame the network for photo / canvas TypeErrors', () => {
    expect(isNetworkError(new TypeError('Cannot read properties of null'))).toBe(false);
    expect(isNetworkError(new TypeError('Failed to execute \'drawImage\' on \'CanvasRenderingContext2D\''))).toBe(false);
    expect(isNetworkError(new TypeError(''))).toBe(false);
    expect(isNetworkError(new Error('File content does not match its type.'))).toBe(false);
  });
});

describe('isRetryable', () => {
  it('retries network and 5xx uploads, never a refused file', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryable(new TypeError('Cannot read properties of null'))).toBe(false);
    expect(isRetryable(new MediaUploadError('x', undefined, true, 503))).toBe(true);
    expect(isRetryable(new MediaUploadError('x', undefined, true, 429))).toBe(false);
    expect(isRetryable(new MediaUploadError('x', '42501', false, 403))).toBe(false);
  });
});
