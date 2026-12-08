export function amountMatches(expected: number, got: number): boolean {
  return Number.isInteger(expected) && Number.isInteger(got) && Math.abs(expected - got) <= 1;
}

export function ipAllowed(forwardedFor: string | null, allowlist: string | undefined): boolean {
  const allowed = (allowlist ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  const ip = (forwardedFor ?? "").split(",")[0]?.trim() ?? "";
  return ip.length > 0 && allowed.includes(ip);
}
