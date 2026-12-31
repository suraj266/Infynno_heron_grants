/** What the reports show is kept in the address, as it is for the application list. */
import { rankingSchema } from '@heron/shared';
import { z } from 'zod';
import { withQuery } from '../../api/client';

export const REPORTS_PATH = '/reports';

const { shape } = rankingSchema;

/** What isn't valid counts as not being there. */
const addressSchema = z.object({
  view: z.enum(['ranking', 'budget', 'workload']).catch('ranking'),
  round: shape.round.optional().catch(undefined),
  from: shape.from.catch(undefined),
  to: shape.to.catch(undefined),
  cursor: shape.cursor.catch(undefined),
});

/** Which report is shown, and for what. The round and the page only matter for the ranking. */
export type ReportsView = z.infer<typeof addressSchema>;

/** New choices, as text from the controls. Empty text takes one away. */
export type ReportChanges = Partial<Record<'round' | 'from' | 'to', string>>;

/** Reads the choices from the address. */
export function readReportsView(search: string): ReportsView {
  return addressSchema.parse(Object.fromEntries(new URLSearchParams(search)));
}

/** The address of a report. The ranking comes first, so it goes without saying. */
export function reportsAddress({
  view,
  ...choices
}: Partial<Record<keyof ReportsView, string | number>>): string {
  return withQuery(REPORTS_PATH, { view: view === 'ranking' ? undefined : view, ...choices });
}
