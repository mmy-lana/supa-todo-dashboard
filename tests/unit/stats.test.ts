import { describe, expect, it } from 'vitest';

import { computeTodoStats, countTodosByCategory } from '@/lib/utils/stats';
import { makeTodo } from './fixtures';

const NOW = new Date(2026, 2, 10, 12, 0); // local wall-clock, matches lib semantics

describe('computeTodoStats', () => {
  it('returns zeroed stats for an empty list', () => {
    expect(computeTodoStats([], NOW)).toEqual({
      total: 0,
      active: 0,
      completed: 0,
      overdue: 0,
      completionRate: 0,
    });
  });

  it('counts active vs completed and derives the completion rate', () => {
    const todos = [
      makeTodo({ is_completed: true }),
      makeTodo({ is_completed: true }),
      makeTodo({ is_completed: false }),
    ];

    const stats = computeTodoStats(todos, NOW);
    expect(stats.total).toBe(3);
    expect(stats.completed).toBe(2);
    expect(stats.active).toBe(1);
    expect(stats.overdue).toBe(0);
    // 2/3 rounds at the boundary: never 66.66666666666667.
    expect(stats.completionRate).toBe(67);
  });

  it('rounds the completion rate and clamps to 0-100', () => {
    expect(computeTodoStats([makeTodo({ is_completed: true })], NOW).completionRate).toBe(100);
    expect(
      computeTodoStats([makeTodo({ is_completed: true }), makeTodo({})], NOW).completionRate
    ).toBe(50);
  });

  it('counts only incomplete, past-due-day tasks as overdue', () => {
    const todos = [
      makeTodo({ due_date: new Date(2026, 2, 9, 23, 0).toISOString(), is_completed: false }), // overdue
      makeTodo({ due_date: new Date(2026, 2, 9, 10, 0).toISOString(), is_completed: true }), // completed -> not overdue
      makeTodo({ due_date: new Date(2026, 2, 10, 9, 0).toISOString(), is_completed: false }), // due today -> grace
      makeTodo({ due_date: null, is_completed: false }), // no due date
      makeTodo({ due_date: new Date(2026, 2, 12, 9, 0).toISOString(), is_completed: false }), // future
    ];

    const stats = computeTodoStats(todos, NOW);
    expect(stats.overdue).toBe(1);
    expect(stats.active).toBe(4);
    expect(stats.completed).toBe(1);
    expect(stats.total).toBe(5);
    expect(stats.completionRate).toBe(20);
  });
});

describe('countTodosByCategory', () => {
  it('counts only rows of the requested category (null-safe)', () => {
    const todos = [
      makeTodo({ category_id: 'cat-a' }),
      makeTodo({ category_id: 'cat-a' }),
      makeTodo({ category_id: 'cat-b' }),
      makeTodo({ category_id: null }),
    ];

    expect(countTodosByCategory(todos, 'cat-a')).toBe(2);
    expect(countTodosByCategory(todos, 'cat-b')).toBe(1);
    expect(countTodosByCategory(todos, 'cat-zzz')).toBe(0);
    expect(countTodosByCategory([], 'cat-a')).toBe(0);
  });
});
