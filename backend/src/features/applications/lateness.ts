/**
 * An application is late when it was received at the round's closing moment or after it. This is
 * worked out each time and never stored, because an Admin can extend the closing time.
 */
export function isLate(receivedAt: Date, closesAt: Date): boolean {
  return receivedAt >= closesAt;
}
