import { userInitials } from './user-initials';

describe('userInitials', () => {
  it('uses the first and last word of the display name', () => {
    expect(userInitials('Alex Morgan', 'alex@example.com')).toBe('AM');
    expect(userInitials('  maria  eleni   papadopoulou ', null)).toBe('MP');
    expect(userInitials('Παντελής Παπαδόπουλος', null)).toBe('ΠΠ');
  });

  it('uses one letter for a single-word name', () => {
    expect(userInitials('Alex', null)).toBe('A');
  });

  it('falls back to the email address and then to an empty string', () => {
    expect(userInitials('', 'demo@example.com')).toBe('D');
    expect(userInitials(null, undefined)).toBe('');
  });
});
