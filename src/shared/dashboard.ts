import type { WesternRunMeta } from './western';

export type DashboardRecentExperiment = {
  id: string;
  title: string;
  performedAt: string;
} & (
  | { kind: 'bradford'; status: null }
  | { kind: 'western'; status: WesternRunMeta['status'] }
);
