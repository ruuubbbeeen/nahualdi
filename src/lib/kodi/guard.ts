/** Centavos enteros. Un reporte en 0 no es un pago: no liquida el cobro. */
export function amountMatches(paidCents: number, expectedCents: number): boolean {
  if (!Number.isInteger(paidCents) || !Number.isInteger(expectedCents)) return false;
  if (paidCents < 1 || expectedCents < 1) return false;
  return Math.abs(paidCents - expectedCents) <= 1;
}
