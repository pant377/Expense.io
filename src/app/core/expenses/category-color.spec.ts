import { categoryColor } from './category-color';
import { EXPENSE_CATEGORIES } from './expense.model';

describe('categoryColor', () => {
  it('gives every built-in category its own color', () => {
    const colors = EXPENSE_CATEGORIES.map((category) => categoryColor(category));

    expect(new Set(colors).size).toBe(EXPENSE_CATEGORIES.length);
  });

  it('keeps a custom category color stable regardless of casing and spacing', () => {
    expect(categoryColor('Pets')).toBe(categoryColor('  pets '));
  });

  it('returns a hex color for names that collide with object properties', () => {
    expect(categoryColor('constructor')).toMatch(/^#[0-9a-f]{6}$/);
    expect(categoryColor('')).toMatch(/^#[0-9a-f]{6}$/);
  });
});
