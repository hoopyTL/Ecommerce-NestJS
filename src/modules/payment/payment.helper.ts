export const MAX_INT4 = 2_147_483_647

const VIETNAM_UTC_OFFSET_MINUTES = 7 * 60
const SEPAY_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/
const ISO_DATE_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/

export interface PaymentSnapshotPriceItem {
  skuPrice: number
  quantity: number
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  const normalized = value?.trim()
  return normalized || null
}

function buildValidatedUtcDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  offsetMinutes: number,
): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }

  const probeMs = Date.UTC(year, month - 1, day, hour, minute, second, millisecond)
  const probe = new Date(probeMs)

  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day ||
    probe.getUTCHours() !== hour ||
    probe.getUTCMinutes() !== minute ||
    probe.getUTCSeconds() !== second
  ) {
    return null
  }

  return new Date(probeMs - offsetMinutes * 60_000)
}

export function parseSepayTransactionDate(rawDate: string): Date | null {
  const trimmed = rawDate.trim()
  if (!trimmed) {
    return null
  }

  const sepayMatch = SEPAY_DATE_REGEX.exec(trimmed)
  if (sepayMatch) {
    return buildValidatedUtcDate(
      Number(sepayMatch[1]),
      Number(sepayMatch[2]),
      Number(sepayMatch[3]),
      Number(sepayMatch[4]),
      Number(sepayMatch[5]),
      Number(sepayMatch[6]),
      0,
      VIETNAM_UTC_OFFSET_MINUTES,
    )
  }

  const isoMatch = ISO_DATE_WITH_TZ_REGEX.exec(trimmed)
  if (!isoMatch) {
    return null
  }

  let offsetMinutes = 0
  if (isoMatch[8] !== 'Z') {
    const offsetHours = Number(isoMatch[10])
    const offsetMins = Number(isoMatch[11])
    if (offsetHours > 23 || offsetMins > 59) {
      return null
    }
    const sign = isoMatch[9] === '+' ? 1 : -1
    offsetMinutes = sign * (offsetHours * 60 + offsetMins)
  }

  const millisecond = isoMatch[7] ? Number(isoMatch[7].slice(0, 3).padEnd(3, '0')) : 0

  return buildValidatedUtcDate(
    Number(isoMatch[1]),
    Number(isoMatch[2]),
    Number(isoMatch[3]),
    Number(isoMatch[4]),
    Number(isoMatch[5]),
    Number(isoMatch[6]),
    millisecond,
    offsetMinutes,
  )
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function extractPaymentId(params: {
  code?: string | null
  content?: string | null
  prefix: string
}): number | null {
  const normalizedPrefix = params.prefix.trim()
  if (!normalizedPrefix) {
    return null
  }

  const pattern = new RegExp(`(?:^|[^A-Za-z0-9])${escapeRegExp(normalizedPrefix)}([1-9]\\d*)(?![A-Za-z0-9])`, 'i')

  const matchPaymentId = (source?: string | null): number | null => {
    const normalized = normalizeOptionalText(source)
    if (!normalized) {
      return null
    }

    const match = pattern.exec(normalized)
    if (!match) {
      return null
    }

    const parsed = Number(match[1])
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_INT4) {
      return null
    }

    return parsed
  }

  return matchPaymentId(params.code) ?? matchPaymentId(params.content)
}

export function calculateExpectedPaymentAmount(snapshots: ReadonlyArray<PaymentSnapshotPriceItem>): number {
  const rawTotal = snapshots.reduce((sum, item) => sum + item.skuPrice * item.quantity, 0)
  return Math.round(rawTotal)
}
