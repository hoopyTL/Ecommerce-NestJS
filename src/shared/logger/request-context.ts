import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { IncomingMessage, ServerResponse } from 'node:http'

export const REQUEST_ID_HEADER = 'X-Request-Id'
export const MAX_REQUEST_ID_LENGTH = 128

const SAFE_HEADER_VALUE_PATTERN = /^[\x20-\x7E]+$/

export interface RequestContextStore {
  requestId: string
}

export const requestContextStorage = new AsyncLocalStorage<RequestContextStore>()

export function getCurrentRequestId(): string | undefined {
  return requestContextStorage.getStore()?.requestId
}

export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestContextStorage.run({ requestId }, fn)
}

export function normalizeRequestId(rawHeader: string | string[] | undefined): string | undefined {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  if (typeof candidate !== 'string') {
    return undefined
  }

  const trimmed = candidate.trim()
  if (trimmed.length === 0 || !SAFE_HEADER_VALUE_PATTERN.test(trimmed)) {
    return undefined
  }

  return trimmed.slice(0, MAX_REQUEST_ID_LENGTH)
}

export function resolveRequestId(req: IncomingMessage & { id?: unknown }, res: ServerResponse): string {
  const existingId = typeof req.id === 'string' && req.id.trim().length > 0 ? req.id.trim() : undefined
  const requestId = existingId ?? normalizeRequestId(req.headers['x-request-id']) ?? randomUUID()

  req.id = requestId
  if (!res.headersSent) {
    res.setHeader(REQUEST_ID_HEADER, requestId)
  }

  return requestId
}
