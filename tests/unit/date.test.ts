import { describe, expect, it } from 'vitest';

import {
  differenceInCalendarDays,
  formatAbsoluteTimestamp,
  formatCompletionRate,
  formatDateTime,
  formatDueDate,
  formatRelativeTime,
  fromDateTimeLocalValue,
  isDueToday,
  isOverdue,
  isValidDateInput,
  startOfLocalDay,
  toDateTimeLocalValue,
  toIsoDateTimeString,
} from '@/lib/utils/date';

describe('isValidDateInput', () => {
  it('accepts parseable strings', () => {
    expect(isValidDateInput('2026-03-01T12:00:00.000Z')).toBe(true);
    expect(isValidDateInput('2026-03-01')).toBe(true);
  });

  it('rejects null, undefined, empty, and garbage', () => {
    expect(isValidDateInput(null)).toBe(false);
    expect(isValidDateInput(undefined)).toBe(false);
    expect(isValidDateInput('')).toBe(false);
    expect(isValidDateInput('   ')).toBe(false);
    expect(isValidDateInput('not-a-date')).toBe(false);
  });
});

describe('toIsoDateTimeString', () => {
  it('normalises Date and string inputs to UTC ISO', () => {
    expect(toIsoDateTimeString(new Date('2026-03-01T12:00:00.000Z'))).toBe(
      '2026-03-01T12:00:00.000Z'
    );
    expect(toIsoDateTimeString('2026-03-01T12:00:00.000Z')).toBe('2026-03-01T12:00:00.000Z');
  });

  it('returns null for absent or unparseable input', () => {
    expect(toIsoDateTimeString(null)).toBeNull();
    expect(toIsoDateTimeString(undefined)).toBeNull();
    expect(toIsoDateTimeString('garbage')).toBeNull();
    expect(toIsoDateTimeString(new Date('garbage'))).toBeNull();
  });
});

describe('toDateTimeLocalValue / fromDateTimeLocalValue', () => {
  it('round-trips through the datetime-local representation', () => {
    const iso = '2026-03-01T12:34:00.000Z';
    const localValue = toDateTimeLocalValue(iso);
    expect(localValue).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    // Round-trip preserves the instant.
    expect(fromDateTimeLocalValue(localValue)).toBe(iso);
  });

  it('returns empty string for invalid datetime-local input', () => {
    expect(toDateTimeLocalValue(null)).toBe('');
    expect(toDateTimeLocalValue('')).toBe('');
    expect(toDateTimeLocalValue('garbage')).toBe('');
  });

  it('returns null for empty or invalid datetime-local values', () => {
    expect(fromDateTimeLocalValue(null)).toBeNull();
    expect(fromDateTimeLocalValue('')).toBeNull();
    expect(fromDateTimeLocalValue('  ')).toBeNull();
    expect(fromDateTimeLocalValue('garbage')).toBeNull();
  });
});

describe('startOfLocalDay / differenceInCalendarDays', () => {
  it('zeroes the time-of-day', () => {
    const start = startOfLocalDay(new Date(2026, 2, 15, 23, 59, 59));
    expect(start.getHours()).toBe(0);
    expect(start.getMinutes()).toBe(0);
  });

  it('counts whole calendar days ignoring time of day', () => {
    const from = new Date(2026, 2, 10, 23, 0);
    expect(differenceInCalendarDays(new Date(2026, 2, 12, 1, 0), from)).toBe(2);
    expect(differenceInCalendarDays(new Date(2026, 2, 10, 0, 30), from)).toBe(0);
    expect(differenceInCalendarDays(new Date(2026, 2, 8, 12, 0), from)).toBe(-2);
  });
});

describe('isOverdue', () => {
  const now = new Date(2026, 2, 10, 12, 0);

  it('is false for completed tasks regardless of due date', () => {
    expect(isOverdue('2026-03-01T00:00:00.000Z', true, now)).toBe(false);
  });

  it('is false for missing or invalid due dates', () => {
    expect(isOverdue(null, false, now)).toBe(false);
    expect(isOverdue(undefined, false, now)).toBe(false);
    expect(isOverdue('garbage', false, now)).toBe(false);
  });

  it('is false while the due day is still in progress (grace until day end)', () => {
    // Due "today at 09:00" — before noon, but the due day is not over.
    const dueToday = new Date(2026, 2, 10, 9, 0).toISOString();
    expect(isOverdue(dueToday, false, now)).toBe(false);
  });

  it('is true once the due day has fully passed', () => {
    const dueYesterday = new Date(2026, 2, 9, 23, 59).toISOString();
    expect(isOverdue(dueYesterday, false, now)).toBe(true);
  });

  it('is false for future due dates', () => {
    const dueTomorrow = new Date(2026, 2, 11, 9, 0).toISOString();
    expect(isOverdue(dueTomorrow, false, now)).toBe(false);
  });
});

describe('isDueToday', () => {
  const now = new Date(2026, 2, 10, 12, 0);

  it('matches only the same local calendar day', () => {
    expect(isDueToday(new Date(2026, 2, 10, 23, 30).toISOString(), false, now)).toBe(true);
    expect(isDueToday(new Date(2026, 2, 11, 0, 30).toISOString(), false, now)).toBe(false);
    expect(isDueToday(new Date(2026, 2, 10, 23, 30).toISOString(), true, now)).toBe(false);
    expect(isDueToday(null, false, now)).toBe(false);
    expect(isDueToday('garbage', false, now)).toBe(false);
  });
});

describe('formatters', () => {
  const now = new Date(2026, 2, 10, 12, 0);

  it('formatDueDate renders relative labels around today', () => {
    expect(formatDueDate(new Date(2026, 2, 10, 9, 0).toISOString(), now)).toBe('Today');
    expect(formatDueDate(new Date(2026, 2, 11, 9, 0).toISOString(), now)).toBe('Tomorrow');
    expect(formatDueDate(new Date(2026, 2, 9, 9, 0).toISOString(), now)).toBe('Yesterday');
  });

  it('formatDueDate returns empty string for absent input', () => {
    expect(formatDueDate(null, now)).toBe('');
    expect(formatDueDate('garbage', now)).toBe('');
  });

  it('formatDateTime returns empty string for absent input', () => {
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime('garbage')).toBe('');
  });

  it('formatAbsoluteTimestamp renders an em dash for absent input', () => {
    expect(formatAbsoluteTimestamp(null)).toBe('—');
    expect(formatAbsoluteTimestamp('garbage')).toBe('—');
  });

  it('formatRelativeTime degrades through minutes/hours/days', () => {
    expect(formatRelativeTime(new Date(2026, 2, 10, 11, 59, 55).toISOString(), now)).toBe(
      'just now'
    );
    expect(formatRelativeTime(new Date(2026, 2, 10, 11, 30).toISOString(), now)).toBe('30m ago');
    expect(formatRelativeTime(new Date(2026, 2, 10, 8, 0).toISOString(), now)).toBe('4h ago');
    expect(formatRelativeTime(new Date(2026, 2, 5, 12, 0).toISOString(), now)).toBe('5d ago');
    expect(formatRelativeTime(new Date(2026, 2, 12, 12, 0).toISOString(), now)).toBe('in 2d');
    expect(formatRelativeTime(null, now)).toBe('');
  });

  it('formatCompletionRate clamps to the 0-100 integer range', () => {
    expect(formatCompletionRate(0)).toBe('0%');
    expect(formatCompletionRate(66.66666)).toBe('67%');
    expect(formatCompletionRate(100)).toBe('100%');
    expect(formatCompletionRate(-10)).toBe('0%');
    expect(formatCompletionRate(150)).toBe('100%');
    expect(formatCompletionRate(Number.NaN)).toBe('0%');
    expect(formatCompletionRate(Number.POSITIVE_INFINITY)).toBe('0%');
  });
});
