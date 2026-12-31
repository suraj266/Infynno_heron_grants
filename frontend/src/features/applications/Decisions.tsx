import {
  DEFAULT_REVIEW_PLAN,
  DEFAULT_RULE_NAME,
  describeConditions,
  describeOutcome,
  formatMoney,
  type ApplicationDetail,
  type DecidingRule,
} from '@heron/shared';
import { Award, Ban, Banknote, CalendarCheck, Route, Send } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Card } from '../../components/Card';
import { DescriptionList, type Description } from '../../components/DescriptionList';
import { SectionLabel } from '../../components/SectionLabel';
import { formatDateTime } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './Decisions.module.css';

/** Everything that was decided about an application so far, in the order in which it happens. */
export function Decisions({ application }: { application: ApplicationDetail }) {
  const { timezone, organisation } = useCurrentUser();
  const titleId = useId();
  const decisions = describe(application, {
    formatTime: (utcTime) => formatDateTime(utcTime, timezone),
    ruleCurrency: organisation.currency,
  });

  if (decisions.length === 0) return null;
  return (
    <Card>
      <section className={styles.decisions} aria-labelledby={titleId}>
        <SectionLabel as="h3" id={titleId}>
          Decisions
        </SectionLabel>
        <DescriptionList items={decisions} />
      </section>
    </Card>
  );
}

interface Formats {
  formatTime: (utcTime: string) => string;
  /** Rules compare amounts as they are, so they have the currency of the organisation. */
  ruleCurrency: string;
}

function describe(
  application: ApplicationDetail,
  { formatTime, ruleCurrency }: Formats,
): Description[] {
  const { lateAccepted, sentToReview, decidingRule, decision, payment } = application;
  const inCurrency = (minor: number) => formatMoney(minor, application.round.currency);
  const decisions: Description[] = [];

  if (lateAccepted) {
    decisions.push({
      icon: CalendarCheck,
      label: 'Accepted late',
      value: <Decision main={lateAccepted.reason} details={[formatTime(lateAccepted.at)]} />,
    });
  }
  if (sentToReview) {
    decisions.push({
      icon: Send,
      label: 'Sent to review',
      value: `${formatTime(sentToReview.at)} by ${sentToReview.by.name}`,
    });
  }
  // Without a rule, the default decided about everything that went to review.
  if (decidingRule || sentToReview) {
    decisions.push({
      icon: Route,
      label: 'Review rule',
      value: decidingRule ? (
        <Decision main={decidingRule.name} details={describeRule(decidingRule, ruleCurrency)} />
      ) : (
        <Decision
          main={DEFAULT_RULE_NAME}
          details={[
            'No other rule matched.',
            describeOutcome({ type: 'require_reviews', people: [], ...DEFAULT_REVIEW_PLAN }),
          ]}
        />
      ),
    });
  }
  if (decision?.declineReason) {
    decisions.push({
      icon: Ban,
      label: 'Declined',
      value: <Decision main={decision.declineReason} details={[formatTime(decision.at)]} />,
    });
  }
  if (decision?.awardedMinor) {
    decisions.push({
      icon: Award,
      label: 'Awarded',
      value: (
        <Decision main={inCurrency(decision.awardedMinor)} details={[formatTime(decision.at)]} />
      ),
    });
  }
  if (payment) {
    decisions.push({
      icon: Banknote,
      label: 'Paid',
      value: (
        <Decision
          main={`Reference ${payment.reference}`}
          details={[`${formatTime(payment.paidAt)} by ${payment.recordedBy}`]}
        />
      ),
    });
  }
  return decisions;
}

/** The rule as it was when it decided. It may have changed since, or be gone. */
function describeRule(rule: DecidingRule, currency: string): string[] {
  return [
    describeConditions(rule, { applicants: rule.applicants, currency }),
    describeOutcome(rule.outcome),
  ];
}

/** What was decided, with the facts about it in smaller text below. */
function Decision({ main, details }: { main: ReactNode; details: readonly string[] }) {
  return (
    <>
      <p className={styles.main}>{main}</p>
      {details.map((detail) => (
        <p key={detail} className={styles.detail}>
          {detail}
        </p>
      ))}
    </>
  );
}
