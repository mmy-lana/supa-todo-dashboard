import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  getErrorMessage,
  getFieldError,
  getFieldErrors,
  formatZodError,
  isNetworkError,
  messageForPostgresCode,
  NETWORK_ERROR_MESSAGE,
  POSTGRES_ERROR_CODES,
  toResult,
} from '@/lib/utils/errors';
import { ConfigurationError, type EnvironmentIssue } from '@/lib/utils/env';

describe('messageForPostgresCode', () => {
  it('maps every specialised code to a friendly sentence', () => {
    expect(messageForPostgresCode(POSTGRES_ERROR_CODES.uniqueViolation)).toBe(
      'A record with these details already exists.'
    );
    expect(messageForPostgresCode(POSTGRES_ERROR_CODES.noRows)).toBe(
      'That item could not be found. It may have been deleted.'
    );
    expect(messageForPostgresCode(POSTGRES_ERROR_CODES.foreignKeyViolation)).not.toBeNull();
    expect(messageForPostgresCode(POSTGRES_ERROR_CODES.checkViolation)).not.toBeNull();
    expect(messageForPostgresCode(POSTGRES_ERROR_CODES.notNullViolation)).not.toBeNull();
  });

  it('returns null for unknown codes', () => {
    expect(messageForPostgresCode('99999')).toBeNull();
    expect(messageForPostgresCode('')).toBeNull();
  });
});

describe('getErrorMessage', () => {
  it('uses the fallback for null/undefined/empty values', () => {
    expect(getErrorMessage(null)).toBe('Something went wrong. Please try again.');
    expect(getErrorMessage(undefined)).toBe('Something went wrong. Please try again.');
    expect(getErrorMessage('')).toBe('Something went wrong. Please try again.');
    expect(getErrorMessage('   ')).toBe('Something went wrong. Please try again.');
    expect(getErrorMessage(null, 'custom fallback')).toBe('custom fallback');
  });

  it('passes through Error messages and plain strings', () => {
    expect(getErrorMessage(new Error('boom'))).toBe('boom');
    expect(getErrorMessage(new Error('   '))).toBe('Something went wrong. Please try again.');
    expect(getErrorMessage('plain failure')).toBe('plain failure');
  });

  it('maps Postgres error codes before raw messages', () => {
    const uniqueViolation = {
      code: POSTGRES_ERROR_CODES.uniqueViolation,
      message: 'duplicate key value violates unique constraint',
    };
    expect(getErrorMessage(uniqueViolation)).toBe('A record with these details already exists.');
  });

  it('falls back to message/details for Supabase-like records', () => {
    expect(getErrorMessage({ message: 'row not found', code: 'OTHER' })).toBe('row not found');
    expect(getErrorMessage({ details: 'detail text' })).toBe('detail text');
    expect(getErrorMessage({ code: 'XYZ' })).toBe('Something went wrong. Please try again.');
  });

  it('renders ConfigurationError and ZodError through their dedicated formatters', () => {
    const configError = new ConfigurationError([
      { variable: 'NEXT_PUBLIC_SUPABASE_URL', message: 'is not set.' },
    ] as EnvironmentIssue[]);
    expect(getErrorMessage(configError)).toContain('NEXT_PUBLIC_SUPABASE_URL');

    const zodError = z.object({ title: z.string().min(3) }).safeParse({ title: 'ab' }).error;
    // zod v4 default message (v3 wording was "String must contain at least 3
    // character(s)"; the schema-layer custom messages are unchanged).
    expect(getErrorMessage(zodError)).toBe('Too small: expected string to have >=3 characters');
  });

  it('maps transport failures to friendly copy (UI-001)', () => {
    expect(getErrorMessage(new TypeError('Failed to fetch'))).toBe(NETWORK_ERROR_MESSAGE);
    expect(getErrorMessage('TypeError: Failed to fetch')).toBe(NETWORK_ERROR_MESSAGE);
    expect(getErrorMessage({ message: 'TypeError: Failed to fetch' })).toBe(NETWORK_ERROR_MESSAGE);
    expect(getErrorMessage(new Error('NetworkError when attempting to fetch resource.'))).toBe(
      NETWORK_ERROR_MESSAGE
    );
    // Non-network errors still surface their own message (no over-mapping).
    expect(getErrorMessage(new Error('boom'))).toBe('boom');
    expect(getErrorMessage({ message: 'row not found', code: 'OTHER' })).toBe('row not found');
  });
});

describe('formatZodError / getFieldErrors / getFieldError', () => {
  const schema = z.object({
    title: z.string().min(3, 'Title is too short'),
    email: z.string().email('Email is invalid'),
  });

  it('formatZodError returns the first issue message', () => {
    const result = schema.safeParse({ title: 'ab', email: 'x' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodError(result.error)).toBe('Title is too short');
    }
  });

  it('getFieldErrors groups issues per field path', () => {
    const result = schema.safeParse({ title: 'ab', email: 'x' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fieldErrors = getFieldErrors(result.error);
      expect(fieldErrors.title).toEqual(['Title is too short']);
      expect(fieldErrors.email).toEqual(['Email is invalid']);
    }
  });

  it('getFieldErrors returns {} for non-ZodError values', () => {
    expect(getFieldErrors(new Error('nope'))).toEqual({});
    expect(getFieldErrors(null)).toEqual({});
  });

  it('getFieldError returns the first message or null', () => {
    expect(getFieldError({ title: ['a', 'b'] }, 'title')).toBe('a');
    expect(getFieldError({ title: [] }, 'title')).toBeNull();
    expect(getFieldError({}, 'title')).toBeNull();
    expect(getFieldError(undefined, 'title')).toBeNull();
  });
});

describe('isNetworkError', () => {
  it('detects fetch/network failure shapes', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new Error('NetworkError when attempting to fetch resource.'))).toBe(true);
    expect(isNetworkError(new Error('Network Request Failed'))).toBe(true);
    expect(isNetworkError(new Error('Load failed'))).toBe(true);
  });

  it('does not flag ordinary errors', () => {
    expect(isNetworkError(new Error('validation failed'))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
    expect(isNetworkError({ code: '23505' })).toBe(false);
  });
});

describe('toResult', () => {
  it('wraps resolved values in { ok: true }', async () => {
    await expect(toResult(async () => 42)).resolves.toEqual({ ok: true, data: 42 });
  });

  it('wraps rejections in { ok: false } with the extracted message', async () => {
    const result = await toResult(async () => {
      throw new Error('exploded');
    });
    expect(result).toEqual({ ok: false, error: 'exploded' });
  });

  it('honours the fallback message for opaque rejections', async () => {
    const result = await toResult(async () => {
      throw null;
    }, 'custom');
    expect(result).toEqual({ ok: false, error: 'custom' });
  });
});
