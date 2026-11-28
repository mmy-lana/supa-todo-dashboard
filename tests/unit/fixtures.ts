import type { Category, TodoWithCategory } from '@/lib/types/domain';

/**
 * Shared fixtures for the `lib/utils` unit tests (REL-001).
 * Builders return full, valid rows; tests override only what they assert.
 */

let counter = 0;

export function makeCategory(overrides: Partial<Category> = {}): Category {
  counter += 1;
  return {
    id: `cat-${counter}`,
    user_id: 'user-1',
    name: `Category ${counter}`,
    color_hex: '#3366ff',
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Category;
}

export function makeTodo(overrides: Partial<TodoWithCategory> = {}): TodoWithCategory {
  counter += 1;
  return {
    id: `todo-${counter}`,
    user_id: 'user-1',
    category_id: null,
    title: `Task ${counter}`,
    description: null,
    priority: 'medium',
    is_completed: false,
    completed_at: null,
    due_date: null,
    position: counter,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    category: null,
    ...overrides,
  } as TodoWithCategory;
}
