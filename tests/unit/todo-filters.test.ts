import { describe, expect, it } from 'vitest';

import { applyTodoFilters, countOverdue, hasActiveFilters } from '@/lib/utils/todo-filters';
import { DEFAULT_TODO_FILTERS, type TodoFilterParams } from '@/lib/types/domain';
import { makeCategory, makeTodo } from './fixtures';

const NOW = new Date(2026, 2, 10, 12, 0); // local wall-clock, matches lib semantics

const filters = (overrides: Partial<TodoFilterParams> = {}): TodoFilterParams => ({
  ...DEFAULT_TODO_FILTERS,
  ...overrides,
});

describe('applyTodoFilters — status', () => {
  const todos = [makeTodo({ is_completed: true }), makeTodo({ is_completed: false })];

  it('returns everything for status "all"', () => {
    expect(applyTodoFilters(todos, filters({ status: 'all' }))).toHaveLength(2);
  });

  it('keeps only active tasks for status "active"', () => {
    const result = applyTodoFilters(todos, filters({ status: 'active' }));
    expect(result).toHaveLength(1);
    expect(result[0].is_completed).toBe(false);
  });

  it('keeps only completed tasks for status "completed"', () => {
    const result = applyTodoFilters(todos, filters({ status: 'completed' }));
    expect(result).toHaveLength(1);
    expect(result[0].is_completed).toBe(true);
  });
});

describe('applyTodoFilters — category and priority', () => {
  it('filters by category id, allowing null only through "all"', () => {
    const todos = [
      makeTodo({ category_id: 'cat-a' }),
      makeTodo({ category_id: 'cat-b' }),
      makeTodo({ category_id: null }),
    ];

    expect(applyTodoFilters(todos, filters({ categoryId: 'cat-a' }))).toHaveLength(1);
    expect(applyTodoFilters(todos, filters({ categoryId: null }))).toHaveLength(3);
  });

  it('filters by priority, where "all" passes every level', () => {
    const todos = [
      makeTodo({ priority: 'low' }),
      makeTodo({ priority: 'urgent' }),
      makeTodo({ priority: 'urgent' }),
    ];

    expect(applyTodoFilters(todos, filters({ priority: 'urgent' }))).toHaveLength(2);
    expect(applyTodoFilters(todos, filters({ priority: 'low' }))).toHaveLength(1);
    expect(applyTodoFilters(todos, filters({ priority: 'all' }))).toHaveLength(3);
  });
});

describe('applyTodoFilters — search', () => {
  const category = makeCategory({ name: 'Engineering' });
  const todos = [
    makeTodo({ title: 'Refactor the parser', description: 'needs cleanup' }),
    makeTodo({ title: 'Write docs', description: null, category }),
    makeTodo({ title: 'urgent fix', priority: 'urgent' }),
  ];

  it('matches title, description, category name, and priority (case-insensitive)', () => {
    expect(applyTodoFilters(todos, filters({ searchQuery: 'refactor' }))).toHaveLength(1);
    expect(applyTodoFilters(todos, filters({ searchQuery: 'CLEANUP' }))).toHaveLength(1);
    expect(applyTodoFilters(todos, filters({ searchQuery: 'engineering' }))).toHaveLength(1);
    expect(applyTodoFilters(todos, filters({ searchQuery: 'urgent' }))).toHaveLength(1);
  });

  it('trims the query and returns everything for empty search', () => {
    expect(applyTodoFilters(todos, filters({ searchQuery: '   ' }))).toHaveLength(3);
    expect(applyTodoFilters(todos, filters({ searchQuery: '' }))).toHaveLength(3);
  });

  it('returns an empty array when nothing matches', () => {
    expect(applyTodoFilters(todos, filters({ searchQuery: 'zzz-no-match' }))).toHaveLength(0);
  });
});

describe('applyTodoFilters — sorting', () => {
  it('sorts by priority rank with a deterministic order', () => {
    const todos = [
      makeTodo({ priority: 'low' }),
      makeTodo({ priority: 'urgent' }),
      makeTodo({ priority: 'medium' }),
      makeTodo({ priority: 'high' }),
    ];

    const result = applyTodoFilters(todos, filters({ sortBy: 'priority', sortDirection: 'asc' }));
    expect(result.map((t) => t.priority)).toEqual(['low', 'medium', 'high', 'urgent']);

    const reversed = applyTodoFilters(todos, filters({ sortBy: 'priority', sortDirection: 'desc' }));
    expect(reversed.map((t) => t.priority)).toEqual(['urgent', 'high', 'medium', 'low']);
  });

  it('sorts by due date and pushes tasks without one to the end', () => {
    const todos = [
      makeTodo({ due_date: null }),
      makeTodo({ due_date: '2026-03-12T00:00:00.000Z' }),
      makeTodo({ due_date: '2026-03-11T00:00:00.000Z' }),
    ];

    const result = applyTodoFilters(todos, filters({ sortBy: 'due_date', sortDirection: 'asc' }));
    expect(result.map((t) => t.due_date)).toEqual([
      '2026-03-11T00:00:00.000Z',
      '2026-03-12T00:00:00.000Z',
      null,
    ]);
  });

  it('sorts by position numerically', () => {
    const todos = [makeTodo({ position: 30 }), makeTodo({ position: 2 }), makeTodo({ position: 11 })];
    const result = applyTodoFilters(todos, filters({ sortBy: 'position', sortDirection: 'asc' }));
    expect(result.map((t) => t.position)).toEqual([2, 11, 30]);
  });

  it('sorts by created_at as an instant comparison', () => {
    const todos = [
      makeTodo({ created_at: '2026-03-02T00:00:00.000Z' }),
      makeTodo({ created_at: '2026-03-01T00:00:00.000Z' }),
    ];
    const result = applyTodoFilters(todos, filters({ sortBy: 'created_at', sortDirection: 'asc' }));
    expect(result.map((t) => t.created_at)).toEqual([
      '2026-03-01T00:00:00.000Z',
      '2026-03-02T00:00:00.000Z',
    ]);
  });

  it('does not mutate the input array', () => {
    const todos = [makeTodo({ position: 2 }), makeTodo({ position: 1 })];
    const before = todos.map((t) => t.id);
    applyTodoFilters(todos, filters({ sortBy: 'position', sortDirection: 'asc' }));
    expect(todos.map((t) => t.id)).toEqual(before);
  });
});

describe('hasActiveFilters', () => {
  it('is false for the default filter set', () => {
    expect(hasActiveFilters(DEFAULT_TODO_FILTERS)).toBe(false);
    expect(hasActiveFilters(filters())).toBe(false);
    expect(hasActiveFilters(filters({ searchQuery: '   ' }))).toBe(false);
  });

  it('is true whenever a filter deviates from the defaults', () => {
    expect(hasActiveFilters(filters({ status: 'active' }))).toBe(true);
    expect(hasActiveFilters(filters({ categoryId: 'cat-a' }))).toBe(true);
    expect(hasActiveFilters(filters({ priority: 'high' }))).toBe(true);
    expect(hasActiveFilters(filters({ searchQuery: 'x' }))).toBe(true);
  });
});

describe('countOverdue', () => {
  it('counts incomplete tasks past their due day only', () => {
    const todos = [
      makeTodo({ due_date: '2026-03-01T00:00:00.000Z', is_completed: false }),
      makeTodo({ due_date: '2026-03-01T00:00:00.000Z', is_completed: true }),
      makeTodo({ due_date: '2026-03-20T00:00:00.000Z', is_completed: false }),
      makeTodo({ due_date: null, is_completed: false }),
    ];

    expect(countOverdue(todos, NOW)).toBe(1);
    expect(countOverdue([], NOW)).toBe(0);
  });
});
