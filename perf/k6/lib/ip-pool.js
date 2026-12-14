// RFC 5737 TEST-NET synthetic IP pool (750 distinct public-format test IPs)
// Keeps AppThrottlerGuard 100% active with TRUST_PROXY=1 (0 backdoors in src/)

export function getRfc5737Ip(index) {
  const safeIdx = Math.abs(Math.trunc(index)) % 750
  const block = Math.floor(safeIdx / 250)
  const lastOctet = (safeIdx % 250) + 1
  if (block === 0) return `192.0.2.${lastOctet}`
  if (block === 1) return `198.51.100.${lastOctet}`
  return `203.0.113.${lastOctet}`
}
