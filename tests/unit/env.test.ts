import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { cn } from '@/lib/utils/cn';

describe('cn', () => {
  it('merges class names and resolves tailwind conflicts (last wins)', () => {
    expect(cn('a', 'b')).toBe('a b');
    expect(cn('p-2', 'p-4')).toBe('p-4');
    expect(cn('text-red-500', false && 'hidden', undefined, null, 'text-blue-500')).toBe(
      'text-blue-500'
    );
  });

  it('returns an empty string when nothing is provided', () => {
    expect(cn()).toBe('');
    expect(cn(false, undefined, null)).toBe('');
  });
});

// ---------------------------------------------------------------------------

const ORIGINAL_ENV = { ...process.env };

describe('env (getEnvironment)', () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('accepts a valid https URL and strips the trailing slash', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co/';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-value';

    const { getEnvironment } = await import('@/lib/utils/env');
    const environment = getEnvironment();
    expect(environment.NEXT_PUBLIC_SUPABASE_URL).toBe('https://demo.supabase.co');
    expect(environment.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe('anon-key-value');
  });

  it('throws ConfigurationError listing every missing variable', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const { getEnvironment, ConfigurationError } = await import('@/lib/utils/env');
    try {
      getEnvironment();
      expect.unreachable('expected a ConfigurationError');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      const message = (error as Error).message;
      expect(message).toContain('NEXT_PUBLIC_SUPABASE_URL');
      expect(message).toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY');
    }
  });

  it('rejects placeholder values and non-http(s) URLs', async () => {
    const { getEnvironment } = await import('@/lib/utils/env');

    // Placeholder anon key ("your-..." / "..._here" style) is rejected.
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'your-anon-key-here';
    expect(() => getEnvironment()).toThrow();

    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'real-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'ftp://demo.supabase.co';
    expect(() => getEnvironment()).toThrow();
  });

  it('freezes the resolved environment', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-value';

    const { getEnvironment } = await import('@/lib/utils/env');
    const environment = getEnvironment();
    expect(Object.isFrozen(environment)).toBe(true);
  });
});
