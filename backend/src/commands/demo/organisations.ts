/** Who and what the demo contains. How it is added is in seed-demo.ts. */
import type { Role } from '@heron/shared';
import { NORTHLIGHT_STORY } from './northlight.js';
import { RIVERBANK_STORY } from './riverbank.js';
import type { DemoStory } from './story.js';

/** The password of every demo user. It is meant to be public, in the README. */
export const DEMO_PASSWORD = 'heron-demo-2026';

/** One person in the demo. */
export interface DemoUser {
  email: string;
  name: string;
  role: Role;
  /** Only if it differs from the organisation's. */
  timezone?: string;
}

/** One organisation in the demo, with everyone who works there. */
export interface DemoOrganisation {
  name: string;
  timezone: string;
  currency: string;
  users: readonly DemoUser[];
  /** A read-write key for the public API. Meant to be public, like the password. */
  apiKey: string;
  /** Its applicants, rounds, rules and applications. */
  story: DemoStory;
}

/**
 * Five Reviewers in each, because a rule can ask for four reviews and a conflict of interest must
 * still leave someone to replace a reviewer.
 */
export const DEMO_ORGANISATIONS: readonly DemoOrganisation[] = [
  {
    name: 'Riverbank Foundation',
    timezone: 'Europe/London',
    currency: 'GBP',
    users: [
      { email: 'officer1@riverbank.example', name: 'Amara Okafor', role: 'officer' },
      { email: 'officer2@riverbank.example', name: 'Thomas Whitfield', role: 'officer' },
      { email: 'reviewer1@riverbank.example', name: 'Priya Raman', role: 'reviewer' },
      { email: 'reviewer2@riverbank.example', name: 'Callum Fraser', role: 'reviewer' },
      { email: 'reviewer3@riverbank.example', name: 'Leila Haddad', role: 'reviewer' },
      { email: 'reviewer4@riverbank.example', name: 'Owen Pritchard', role: 'reviewer' },
      {
        email: 'reviewer5@riverbank.example',
        name: 'Ingrid Larsen',
        role: 'reviewer',
        timezone: 'Europe/Oslo',
      },
      { email: 'admin1@riverbank.example', name: 'Helen Ashworth', role: 'admin' },
      { email: 'admin2@riverbank.example', name: 'Samuel Adeyemi', role: 'admin' },
      { email: 'admin3@riverbank.example', name: 'Mei Chen', role: 'admin' },
    ],
    apiKey: 'hg_riverbank-demo-key-2026',
    story: RIVERBANK_STORY,
  },
  {
    name: 'Northlight Trust',
    timezone: 'America/New_York',
    currency: 'USD',
    users: [
      { email: 'officer1@northlight.example', name: 'Marcus Bell', role: 'officer' },
      { email: 'officer2@northlight.example', name: 'Rosa Delgado', role: 'officer' },
      { email: 'reviewer1@northlight.example', name: 'Daniel Kim', role: 'reviewer' },
      { email: 'reviewer2@northlight.example', name: 'Aisha Thompson', role: 'reviewer' },
      { email: 'reviewer3@northlight.example', name: 'Peter Novak', role: 'reviewer' },
      { email: 'reviewer4@northlight.example', name: 'Grace Nakamura', role: 'reviewer' },
      {
        email: 'reviewer5@northlight.example',
        name: 'Luis Ortega',
        role: 'reviewer',
        timezone: 'America/Los_Angeles',
      },
      { email: 'admin1@northlight.example', name: 'Eleanor Brooks', role: 'admin' },
      { email: 'admin2@northlight.example', name: 'David Goldberg', role: 'admin' },
      { email: 'admin3@northlight.example', name: 'Tamsin Reyes', role: 'admin' },
    ],
    apiKey: 'hg_northlight-demo-key-2026',
    story: NORTHLIGHT_STORY,
  },
];
