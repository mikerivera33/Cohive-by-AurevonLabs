/// <reference types="vite/client" />
/**
 * Launch scope — which product surfaces this build ships.
 *
 *   VITE_LAUNCH_SCOPE=trips   group trip planning only (Bucketlist): no Nest or
 *                             Table tabs, home cards, onboarding choices or
 *                             People facts. The data and API stay intact, so
 *                             turning them back on later needs no migration.
 *   unset / anything else     full: trips, homes (Nest) and dinners (Table).
 *
 * Set at build time (`VITE_LAUNCH_SCOPE=trips npm run build`); every surface
 * reads it from here, never from import.meta.env directly.
 */
import type { TabId } from '../types';

export type LaunchScope = 'trips' | 'full';

export function scopeFrom(raw: unknown): LaunchScope {
  return String(raw ?? '').trim().toLowerCase() === 'trips' ? 'trips' : 'full';
}

export const LAUNCH_SCOPE: LaunchScope = scopeFrom(import.meta.env.VITE_LAUNCH_SCOPE);

const TRIPS_ONLY_HIDDEN: ReadonlySet<TabId> = new Set<TabId>(['nest', 'table']);

/** Whether a primary tab exists in this build. */
export function tabInScope(tab: TabId, scope: LaunchScope = LAUNCH_SCOPE): boolean {
  return scope === 'full' || !TRIPS_ONLY_HIDDEN.has(tab);
}

/** How the product describes itself: "trips, homes and dinners" or "group trips". */
export const WHAT_WE_PLAN = LAUNCH_SCOPE === 'trips' ? 'group trips' : 'trips, homes and dinners';
