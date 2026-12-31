/** Tells the time. Passed in wherever time matters, so that tests can choose it. */
export type Clock = () => Date;

/** The real time. */
export const systemClock: Clock = () => new Date();
