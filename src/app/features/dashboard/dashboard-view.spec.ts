import { UrlSegment } from '@angular/router';

import {
  DASHBOARD_VIEWS,
  dashboardViewFromPath,
  dashboardViewMatcher,
  dashboardViewPath,
} from './dashboard-view';

function segments(url: string): UrlSegment[] {
  return url
    .split('/')
    .filter(Boolean)
    .map((path) => new UrlSegment(path, {}));
}

describe('dashboard views', () => {
  it('round-trips every view through its path', () => {
    for (const view of DASHBOARD_VIEWS) {
      expect(dashboardViewFromPath(dashboardViewPath(view))).toBe(view);
    }
  });

  it('falls back to home for unknown or missing paths', () => {
    expect(dashboardViewFromPath(undefined)).toBe('home');
    expect(dashboardViewFromPath(null)).toBe('home');
    expect(dashboardViewFromPath('reports')).toBe('home');
  });

  it('matches the root URL as the home view', () => {
    expect(dashboardViewMatcher(segments('/'))).toEqual({ consumed: [] });
  });

  it('matches view URLs and exposes the view parameter', () => {
    const match = dashboardViewMatcher(segments('/transactions'));

    expect(match?.consumed.length).toBe(1);
    expect(match?.posParams?.['view'].path).toBe('transactions');
  });

  it('leaves other URLs to the remaining routes', () => {
    expect(dashboardViewMatcher(segments('/about'))).toBeNull();
    expect(dashboardViewMatcher(segments('/reports'))).toBeNull();
    expect(dashboardViewMatcher(segments('/transactions/42'))).toBeNull();
  });
});
