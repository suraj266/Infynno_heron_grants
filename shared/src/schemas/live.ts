/** What goes through the WebSocket for live updates (docs/decisions/008-live-updates.md). */
import { z } from 'zod';
import { idSchema, type NamedRecord } from './common.js';

export const LIVE_PATH = '/api/live';

/** What a page tells the API: the application it shows now, or null for none. */
export const liveRequestSchema = z.strictObject({ viewing: idSchema.nullable() });
export type LiveRequest = z.infer<typeof liveRequestSchema>;

/**
 * What the API tells a page. Never what changed: the page asks for that in the normal way, so a
 * message can't give away anything that this person may not see.
 */
export type LiveMessage =
  /** Nothing new. Sent regularly, so that a page notices when its connection is dead. */
  | { type: 'alive' }
  /** Some application of the organisation changed, so any list may look different now. */
  | { type: 'list_changed' }
  /** The application that the page shows has changed. */
  | { type: 'application_changed'; applicationId: number }
  /** Who else has the application open that the page shows. */
  | { type: 'viewers'; applicationId: number; viewers: NamedRecord[] };
