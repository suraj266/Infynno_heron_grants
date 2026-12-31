/** The names in the large data. They are put together from short lists, so none is needed twice. */
import type { ApplicantType, Programme } from '@heron/shared';

const PLACES =
  `Ashford Barrow Bexley Bridgend Burnley Buxton Camborne Carlisle Chorley Corby Crewe Dover
  Dudley Falmouth Fleetwood Grimsby Halifax Hexham Hythe Keswick Kendal Lancing Ludlow Malton Margate
  Matlock Morpeth Newquay Oakham Penrith Redcar Ripon Selby Skipton Stroud Thirsk Torquay Whitby Wigan
  Workington`.split(/\s+/);

const AREAS = ['', 'North ', 'South ', 'East ', 'West '];

const KINDS: readonly (readonly [string, ApplicantType])[] = [
  ['Youth Choir', 'charity'],
  ['Food Bank', 'charity'],
  ['Hospice', 'charity'],
  ['Wildlife Trust', 'charity'],
  ['Carers Centre', 'charity'],
  ['Literacy Project', 'charity'],
  ['Heritage Trust', 'charity'],
  ['Women’s Centre', 'charity'],
  ['Mind Matters', 'charity'],
  ['Animal Rescue', 'charity'],
  ['Repair Shop', 'social_enterprise'],
  ['Community Bakery', 'social_enterprise'],
  ['Energy Co-op', 'social_enterprise'],
  ['Print Studio', 'social_enterprise'],
  ['Farm Collective', 'social_enterprise'],
  ['Allotment Society', 'community_group'],
  ['Residents Group', 'community_group'],
  ['Running Club', 'community_group'],
  ['Knitting Circle', 'community_group'],
  ['Friends of the Park', 'community_group'],
  ['Chess Club', 'community_group'],
  ['Primary School', 'school'],
  ['High School', 'school'],
  ['Sixth Form College', 'school'],
  ['Nursery School', 'school'],
];

const ACTIVITIES: Readonly<Record<Programme, readonly string[]>> = {
  education: ['Homework club', 'Coding for beginners', 'Reading mentors', 'Science weekends'],
  health: ['Walking for wellbeing', 'Dementia café', 'Counselling for teenagers', 'Chair yoga'],
  environment: ['Tree planting', 'River clean-up', 'Wildflower meadow', 'Solar panels'],
  arts_culture: ['Summer theatre', 'Mural project', 'Folk music festival', 'Pottery classes'],
  community: ['Winter lunch club', 'Tool library', 'Welcome group for newcomers', 'Street party'],
  other: ['New minibus', 'Rescue equipment', 'Roof repairs', 'Volunteer training'],
};

/** An applicant of the large data. */
export interface LargeApplicant {
  name: string;
  type: ApplicantType;
}

/** 5,000 applicants with different names. */
export const LARGE_APPLICANTS: readonly LargeApplicant[] = AREAS.flatMap((area) =>
  PLACES.flatMap((place) =>
    KINDS.map(([kind, type]) => ({ name: `${area}${place} ${kind}`, type })),
  ),
);

/** 960 projects, such as "River clean-up in Whitby". */
export const LARGE_PROJECTS = Object.entries(ACTIVITIES).flatMap(([programme, activities]) =>
  activities.flatMap((activity) =>
    PLACES.map((place) => ({
      title: `${activity} in ${place}`,
      programme: programme as Programme,
    })),
  ),
);
