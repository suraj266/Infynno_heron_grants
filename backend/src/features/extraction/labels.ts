/**
 * The labels that application forms use. To teach the system a new one, add it here.
 *
 * Each label is written once, in lower case. `match-label.ts` knows that "Organization" is
 * "organisation", "No." is "number", "E-mail" is "email" and "/" is "or", and it skips words such as
 * "your" and "proposed". So "Name of your organization" is found as "name of organisation".
 */
import type { ApplicationField } from '@heron/shared';

/** What a label can announce. The end date is only used to work out the duration. */
export type LabelledField = ApplicationField | 'projectEndDate';

/** Labels that are equally good evidence for a field. */
interface LabelGroup {
  /** From 0 to 1: how surely the value behind such a label is the one we look for. */
  certainty: number;
  labels: readonly string[];
}

/** Means exactly this value. Not 1, because a form can still be filled in wrongly. */
const EXACT = 0.95;
/** Usually means this value, but could be about something else. */
const LOOSE = 0.8;
/** So short that it only counts if the form has nothing better. */
const VAGUE = 0.55;

/** Announce two dates, so they give the start and also the duration. */
const START_AND_END = `
        start or end, start or end date, start and end, start and end date, start and end dates,
        project start and end, project start and end dates`;

/** The labels of the values we look for. The same label can announce more than one value. */
export const FIELD_LABELS: Record<LabelledField, readonly LabelGroup[]> = {
  applicantName: [
    {
      certainty: EXACT,
      labels: list(`
        organisation name, name of organisation, legal name of organisation,
        organisation legal name, organisation or group name, name of organisation or group,
        applicant organisation, applicant organisation name, name of applicant organisation,
        lead organisation, name of lead organisation, charity name, name of charity, group name,
        name of group, school name, name of school, what is name of organisation,
        what is organisation name, what is organisation called`),
    },
    {
      // Just below: a form that asks for both often means the person who filled it in.
      certainty: EXACT - 0.01,
      labels: list(`
        applicant, applicant name, name of applicant, applicant or organisation,
        applicant or organisation name, organisation or applicant,
        organisation or applicant name, lead applicant, organisation, charity`),
    },
    {
      certainty: LOOSE,
      labels: list(`
        legal name, registered name, company name, club name, name of club, group, school,
        applying organisation, organisation applying, submitted by, who is applying`),
    },
    { certainty: VAGUE, labels: list('name, who are you, who we are') },
  ],

  charityNumber: [
    {
      certainty: EXACT,
      labels: list(`
        charity number, charity registration number, charity registration,
        charity registered number, charity commission number,
        charity commission registration number, registered charity, registered charity number,
        organisation charity number, applicant charity number, lead applicant charity number,
        what is charity number, what is registered charity number`),
    },
    {
      certainty: LOOSE,
      labels: list(`
        charity id, ein, registration number, registered number,
        organisation registration number, charity or company number, company or charity number,
        registered charity or company number, charity or company registration number,
        company or charity registration number`),
    },
  ],

  projectTitle: [
    {
      certainty: EXACT,
      labels: list(`
        project title, title of project, project name, name of project, project title or name,
        project name or title, name or title of project, title or name of project,
        proposal title, title of proposal, application title, title of application,
        what is project called, what is name of project, what is title of project`),
    },
    {
      certainty: LOOSE,
      labels: list('project, proposal, activity title, name of activity, grant title'),
    },
    { certainty: VAGUE, labels: list('title, activity, initiative') },
  ],

  amountRequestedMinor: [
    {
      certainty: EXACT,
      labels: list(`
        amount requested, requested amount, total amount requested, total requested,
        total requested amount, amount of grant requested, amount of funding requested,
        amount of money requested, grant requested, total grant requested,
        grant amount requested, requested grant, requested grant amount, funding requested,
        total funding requested, funding amount requested, requested funding,
        requested funding amount, budget requested, sum requested, amount sought,
        amount of funding sought, funding sought, total funding sought, grant sought,
        amount applied for, amount being applied for, amount being requested, amount asked for,
        amount you are requesting, amount you are applying for, how much are you asking for,
        how much are you asking us for, how much are you applying for, how much are you requesting,
        how much money are you asking for, how much funding are you asking for,
        how much funding are you applying for, how much funding are you requesting,
        how much would you like, how much would you like to apply for`),
    },
    {
      certainty: LOOSE,
      labels: list(`
        grant amount, amount of grant, size of grant, funding amount, amount of funding,
        funding request, grant request, total request, request, ask, total ask, amount needed,
        amount required, requested, funding needed, funding required, grant required, how much do you need,
        how much money do you need, how much funding do you need, how much we need,
        how much we are asking for`),
    },
    { certainty: VAGUE, labels: list('amount, total amount, grant, funding, sum') },
  ],

  projectStartDate: [
    {
      certainty: EXACT,
      labels: list(`
        project start, project start date, start date, start date of project, start of project,
        project starts, project starts on, commencement, commencement date, date of commencement,
        project commencement, project commencement date, project commences, project begins,
        when will project start, when will project begin, when will it start,
        when does project start, when do you want to start, when would you like to start,
        when would you like to begin, when do you plan to start, when do you hope to start,
        when will you start, ${START_AND_END}`),
    },
    {
      certainty: LOOSE,
      labels: list(`
        start, starts, starting, starting date, begins, when we want to start,
        when we want to begin, project dates, dates of project, project period, grant period,
        funding period, delivery period, delivery dates, timescale, project timescale`),
    },
    { certainty: VAGUE, labels: list('dates, period, when, timeline') },
  ],

  projectEndDate: [
    {
      certainty: EXACT,
      labels: list(`
        project end, project end date, end date, end date of project, end of project,
        project ends, finish date, project finish date, completion date, project completion date,
        when will project end, when will project finish`),
    },
    { certainty: LOOSE, labels: list('end, ends, finish, completion') },
  ],

  durationMonths: [
    {
      certainty: EXACT,
      labels: list(`
        duration, project duration, duration of project, project length, length of project,
        project term, grant duration, duration of grant, length of grant, length of time,
        number of months, how long will project last, how long will project run,
        how long will project take, how long will it last, how long will it take,
        how long will it run`),
    },
    {
      certainty: LOOSE,
      labels: list(`
        term, length, grant term, funding term, time period, timeframe, timescale,
        project timescale, project period, grant period, funding period, delivery period,
        project dates, dates of project, lasts, project lasts, ${START_AND_END}`),
    },
    { certainty: VAGUE, labels: list('period, dates, timeline, how long, for how long') },
  ],

  contactEmail: [
    {
      certainty: EXACT,
      labels: list(`
        contact, contact email, contact email address, email, email address, email contact,
        main contact email, main contact email address, email of main contact,
        email address of main contact, applicant email, applicant email address,
        organisation email, organisation email address, project contact email,
        email address for correspondence, email for correspondence, what is email address`),
    },
    {
      certainty: LOOSE,
      labels: list(`
        main contact, primary contact, project contact, contact person, contact name,
        name of contact, contact details, contact information, contact us, contact at,
        correspondence, correspondence address, how to reach us, how to contact us,
        how can we reach you, how can we contact you`),
    },
  ],

  programme: [
    {
      certainty: EXACT,
      labels: list('programme, programme area, funding programme, grant programme'),
    },
    {
      certainty: LOOSE,
      labels: list(`
        theme, funding theme, priority theme, priority area, focus area, area of focus,
        area of work, funding area, funding stream, category, project category, project theme,
        project type, type of project, sector, cause`),
    },
  ],
};

/** Labels of values we don't need. They are here so that they aren't mistaken for a value. */
export const OTHER_LABELS: readonly string[] = [
  // People, and how to reach them
  ...list(`
    address, postal address, registered address, organisation address, postcode, post code,
    zip code, town, city, county, country, region, telephone, telephone number, tel, phone,
    phone number, contact number, contact phone, contact phone number, contact telephone,
    contact telephone number, mobile, mobile number, fax, website, website address, web address,
    web, web site, url, social media, position, position in organisation, role,
    role in organisation, job title, project manager, project lead, project leader,
    project coordinator, director, chief executive, chair, chairperson, treasurer, secretary,
    trustees, number of trustees, number of staff, number of employees, number of volunteers,
    referee, signature, signed, print name`),
  // The organisation
  ...list(`
    about organisation, about you, about applicant, organisation details, applicant details,
    details of applicant, details of organisation, organisation type, type of organisation,
    applicant type, type of applicant, legal status, status, legal structure, company number,
    company registration number, vat number, tax number, date established, year established,
    date founded, founded, annual income, annual turnover, turnover, income, mission,
    mission statement, trading name, also known as, known as, partners, partner organisations,
    bank, bank name, bank details, account name, account number, sort code, iban`),
  // The project
  ...list(`
    about project, project details, details of project, project summary, summary,
    summary of project, executive summary, description, project description,
    description of project, project overview, overview, introduction, background,
    project location, location, location of project, venue, where, aims, project aims,
    aims and objectives, objectives, project objectives, goals, activities, project activities,
    outcomes, outputs, impact, beneficiaries, number of beneficiaries, who will benefit,
    target group, need, evaluation, sustainability, risks, milestones, work plan,
    supporting documents, attachments`),
  // The money
  ...list(`
    budget, project budget, total budget, total project budget, budget summary, budget breakdown,
    cost, costs, project cost, project costs, total cost, total costs, total project cost,
    total project costs, total cost of project, match funding, matched funding, other funding,
    other income, other funders, own contribution, amount secured, amount raised,
    funding secured, previous grants, previous funding, item, items, staff costs, staffing,
    materials, equipment, total`),
  // The form itself
  ...list(`
    application, application form, grant application, application number, application reference,
    application id, application date, date of application, date submitted, submission date, date,
    reference, reference number, funder, fund, round, funding round, grant round, deadline,
    closing date, section, part, page, question, questions, field, details, value, notes,
    comments, office use only, for office use only, declaration, consent, terms and conditions,
    data protection`),
];

/** Separated by commas, because a line for each label would make this file very long. */
function list(labels: string): string[] {
  return labels.split(',').map((label) => label.trim());
}
