/** A greeting that fits an hour of the day, from 0 to 23. */
export function greetingAt(hour: number): string {
  // Someone working after midnight hasn't started their morning yet.
  if (hour < 5 || hour >= 18) return 'Good evening';
  return hour < 12 ? 'Good morning' : 'Good afternoon';
}
