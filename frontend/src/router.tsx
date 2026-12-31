import {
  Building2,
  CalendarRange,
  ChartColumn,
  CircleUserRound,
  ClipboardPen,
  Files,
  History,
  House,
  KeyRound,
  ListOrdered,
  Scale,
  Settings,
  Users,
  Webhook,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { AppLayout } from './components/AppLayout';
import { ButtonLink } from './components/ButtonLink';
import { ErrorPage } from './components/ErrorPage';
import { MessagePage } from './components/MessagePage';
import type { NavigationItem } from './components/Navigation';
import { StandalonePage } from './components/StandalonePage';
import { ApiKeysPage } from './features/api-keys/ApiKeysPage';
import { ApplicantsPage } from './features/applicants/ApplicantsPage';
import { ApplicationDrawer } from './features/applications/ApplicationDrawer';
import { ApplicationsPage } from './features/applications/ApplicationsPage';
import { UploadDrawer } from './features/applications/UploadDrawer';
import { UploadLink } from './features/applications/UploadLink';
import { RequirePermission } from './features/auth/RequirePermission';
import { RequireSession } from './features/auth/RequireSession';
import { SIGN_IN_PATH } from './features/auth/returnAddress';
import { SignInPage } from './features/auth/SignInPage';
import { ConflictsPage } from './features/conflicts/ConflictsPage';
import { ExportsDrawer } from './features/exports/ExportsDrawer';
import { HistoryPage } from './features/history/HistoryPage';
import { HomePage } from './features/home/HomePage';
import { ProfilePage } from './features/profile/ProfilePage';
import { REPORTS_PATH } from './features/reports/reportAddress';
import { ReportsPage } from './features/reports/ReportsPage';
import { REVIEWS_PATH } from './features/reviews/reviewAddress';
import { ReviewsPage } from './features/reviews/ReviewsPage';
import { RoundsPage } from './features/rounds/RoundsPage';
import { RulesPage } from './features/rules/RulesPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { UsersPage } from './features/users/UsersPage';
import { WebhooksPage } from './features/webhooks/WebhooksPage';

/** A page for signed-in people, with the permission it needs. */
export interface Page extends NavigationItem {
  Component: ComponentType;
  /**
   * What can open on top of the page, at addresses that continue the page's own. The page has to
   * show it with `useOutlet`.
   */
  drawers?: readonly Pick<Page, 'path' | 'permission' | 'Component'>[];
}

/** Every page in the navigation, in order. One line here adds the route and the link to it. */
export const PAGES: readonly Page[] = [
  { path: '/', title: 'Home', icon: House, Component: HomePage },
  {
    path: '/applications',
    title: 'Applications',
    icon: Files,
    group: 'Work',
    permission: 'applications.view_all',
    description: 'Find an application, check its values and pick it up',
    Component: ApplicationsPage,
    drawers: [
      { path: 'upload', permission: 'applications.upload', Component: UploadDrawer },
      { path: 'exports', permission: 'applications.export', Component: ExportsDrawer },
      { path: ':applicationId', Component: ApplicationDrawer },
    ],
  },
  {
    path: REVIEWS_PATH,
    title: 'Reviews',
    icon: ClipboardPen,
    group: 'Work',
    permission: 'reviews.take',
    description: 'Take a review place and give your scores',
    Component: ReviewsPage,
    drawers: [{ path: ':applicationId', Component: ApplicationDrawer }],
  },
  {
    path: '/applicants',
    title: 'Applicants',
    icon: Building2,
    group: 'Work',
    permission: 'applicants.manage',
    description: 'Add an applicant or enter their bank account',
    Component: ApplicantsPage,
  },
  {
    path: '/conflicts',
    title: 'Conflicts',
    icon: Scale,
    group: 'Work',
    permission: 'reviews.take',
    description: 'Say which applicants you are too close to',
    Component: ConflictsPage,
  },
  {
    path: REPORTS_PATH,
    title: 'Reports',
    icon: ChartColumn,
    group: 'Manage',
    permission: 'reports.view',
    description: 'Compare scores, budgets and how long decisions take',
    Component: ReportsPage,
    drawers: [{ path: ':applicationId', Component: ApplicationDrawer }],
  },
  {
    path: '/rounds',
    title: 'Rounds',
    icon: CalendarRange,
    group: 'Manage',
    permission: 'applications.view_all',
    description: 'See closing times and what is left of each budget',
    Component: RoundsPage,
  },
  {
    path: '/rules',
    title: 'Review rules',
    icon: ListOrdered,
    group: 'Manage',
    permission: 'rules.manage',
    description: 'Decide who reviews which applications',
    Component: RulesPage,
  },
  {
    path: '/users',
    title: 'Users',
    icon: Users,
    group: 'Manage',
    permission: 'users.manage',
    description: 'Add people and decide what they can do',
    Component: UsersPage,
  },
  {
    path: '/api-keys',
    title: 'API keys',
    icon: KeyRound,
    group: 'Manage',
    permission: 'api_keys.manage',
    description: 'Give partner systems access, and take it away',
    Component: ApiKeysPage,
  },
  {
    path: '/webhooks',
    title: 'Webhooks',
    icon: Webhook,
    group: 'Manage',
    permission: 'webhooks.manage',
    description: 'Tell your own systems what happens to applications',
    Component: WebhooksPage,
  },
  {
    path: '/settings',
    title: 'Settings',
    icon: Settings,
    group: 'Manage',
    permission: 'settings.manage',
    description: 'Choose the timezone, currency and closing time',
    Component: SettingsPage,
  },
  {
    path: '/history',
    title: 'History',
    icon: History,
    group: 'Manage',
    permission: 'audit.view',
    description: 'Look up who changed what, and when',
    Component: HistoryPage,
  },
  {
    path: '/profile',
    title: 'Profile',
    icon: CircleUserRound,
    group: 'Account',
    description: 'Change your timezone or password',
    Component: ProfilePage,
  },
];

/** The app's routes. Takes the pages as input so that tests can try the guards with their own. */
export function createRoutes(pages: readonly Page[] = PAGES): RouteObject[] {
  // For errors outside the layout, such as an API that doesn't answer when the app starts.
  const standaloneError = (
    <StandalonePage>
      <ErrorPage />
    </StandalonePage>
  );

  return [
    { path: SIGN_IN_PATH, element: <SignInPage />, errorElement: standaloneError },
    {
      element: <RequireSession />,
      errorElement: standaloneError,
      children: [
        {
          element: <AppLayout navigation={pages} mainAction={<UploadLink />} />,
          children: [
            ...pages.map(toRoute),
            {
              path: '*',
              element: (
                <MessagePage
                  title="Page not found"
                  explanation="Nothing is at this address. It may have been typed or copied incompletely."
                  action={<ButtonLink to="/">Go to Home</ButtonLink>}
                />
              ),
            },
          ],
        },
      ],
    },
  ];
}

/** Each page has its own guard and error page, so the navigation stays usable whatever happens. */
function toRoute({ drawers = [], ...page }: Page): RouteObject {
  return {
    path: page.path,
    element: guarded(page),
    errorElement: <ErrorPage />,
    children: drawers.map((drawer) => ({ path: drawer.path, element: guarded(drawer) })),
  };
}

function guarded({ permission, Component }: Pick<Page, 'permission' | 'Component'>): ReactNode {
  return (
    <RequirePermission permission={permission}>
      <Component />
    </RequirePermission>
  );
}
