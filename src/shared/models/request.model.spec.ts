import { PaginationQuerySchema } from './request.model'

describe('PaginationQuerySchema', () => {
  it('defaults to the first page with ten items when query parameters are omitted', () => {
    expect(PaginationQuerySchema.parse({})).toEqual({ page: 1, limit: 10 })
  })

  it('converts HTTP query strings to numbers', () => {
    expect(PaginationQuerySchema.parse({ page: '2', limit: '25' })).toEqual({ page: 2, limit: 25 })
  })

  it('defaults each omitted parameter independently', () => {
    expect(PaginationQuerySchema.parse({ page: '3' })).toEqual({ page: 3, limit: 10 })
    expect(PaginationQuerySchema.parse({ limit: '20' })).toEqual({ page: 1, limit: 20 })
  })

  it('accepts the maximum page size of one hundred', () => {
    expect(PaginationQuerySchema.parse({ limit: '100' })).toEqual({ page: 1, limit: 100 })
  })

  it.each(['0', '-1', '1.5', 'abc', '', 'Infinity'])('rejects an invalid page: %j', (page) => {
    expect(PaginationQuerySchema.safeParse({ page }).success).toBe(false)
  })

  it.each(['0', '-1', '1.5', 'abc', '', 'Infinity', '101'])('rejects an invalid page size: %j', (limit) => {
    expect(PaginationQuerySchema.safeParse({ limit }).success).toBe(false)
  })
})
