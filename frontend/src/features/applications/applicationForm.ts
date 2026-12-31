/** Turns an application into the text of form fields, and that text into a change to send. */
import { parseAmount, toAmountText, type ApplicationDetail } from '@heron/shared';

/** What the fields show for an application. An empty field stands for a missing value. */
export function toFieldValues(application: ApplicationDetail) {
  const { applicant, amountRequestedMinor, durationMonths } = application;
  return {
    applicantId: applicant ? String(applicant.id) : '',
    applicantName: application.applicantName ?? '',
    charityNumber: application.charityNumber ?? '',
    projectTitle: application.projectTitle ?? '',
    amountRequestedMinor: amountRequestedMinor === null ? '' : toAmountText(amountRequestedMinor),
    projectStartDate: application.projectStartDate ?? '',
    durationMonths: durationMonths === null ? '' : String(durationMonths),
    contactEmail: application.contactEmail ?? '',
    programme: application.programme ?? '',
  };
}

type FieldValues = ReturnType<typeof toFieldValues>;

/** The request body for what is in the fields. The shared schema still has to check it. */
export function toUpdate(values: FieldValues) {
  return {
    applicantId: unlessEmpty(values.applicantId, Number),
    applicantName: values.applicantName,
    charityNumber: values.charityNumber,
    projectTitle: values.projectTitle,
    // Not undefined, which would mean "leave the amount as it is".
    amountRequestedMinor: unlessEmpty(
      values.amountRequestedMinor,
      (text) => parseAmount(text) ?? Number.NaN,
    ),
    projectStartDate: unlessEmpty(values.projectStartDate),
    durationMonths: unlessEmpty(values.durationMonths, Number),
    contactEmail: unlessEmpty(values.contactEmail),
    programme: unlessEmpty(values.programme),
  };
}

/** Null for an empty field, which empties the value. */
function unlessEmpty<Value = string>(
  text: string,
  read: (text: string) => Value | string = (value) => value,
): Value | string | null {
  return text.trim() === '' ? null : read(text);
}
