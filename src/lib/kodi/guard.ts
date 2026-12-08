/** A CoDi report of 0 means Pey omitted the amount; the caller keeps the stored charge. */
export function amountMatches(paidCents: number, expectedCents: number): boolean {
  if (!Number.isFinite(paidCents) || !Number.isFinite(expectedCents) || expectedCents <= 0) return false;
  if (paidCents === 0) return true;
  return Math.abs(paidCents - expectedCents) <= 1;
}
