import { UrlMatchResult, UrlSegment } from '@angular/router';

export const DASHBOARD_VIEWS = ['home', 'activity', 'analytics', 'settings'] as const;

export type DashboardView = (typeof DASHBOARD_VIEWS)[number];

const VIEW_PATHS: Record<DashboardView, string> = {
  home: '',
  activity: 'transactions',
  analytics: 'analytics',
  settings: 'settings',
};

/** URL path (without the leading slash) that shows a dashboard view. */
export function dashboardViewPath(view: DashboardView): string {
  return VIEW_PATHS[view];
}

export function dashboardViewFromPath(path: string | null | undefined): DashboardView {
  return DASHBOARD_VIEWS.find((view) => VIEW_PATHS[view] === (path ?? '')) ?? 'home';
}

/**
 * Matches `/`, `/transactions`, `/analytics` and `/settings` with a single route, so moving
 * between views reuses the dashboard component instead of recreating it.
 */
export function dashboardViewMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (!segments.length) {
    return { consumed: [] };
  }

  const [segment] = segments;
  const isViewPath =
    segments.length === 1 &&
    DASHBOARD_VIEWS.some(
      (view) => view !== 'home' && VIEW_PATHS[view] === segment.path,
    );

  return isViewPath ? { consumed: segments, posParams: { view: segment } } : null;
}
