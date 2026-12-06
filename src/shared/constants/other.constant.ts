export const ALL_LANGUAGE_CODE = 'all'

export const OrderBy = {
  Price: 'price',
  CreatedAt: 'createdAt',
  Sale: 'sale',
} as const

export const SortBy = {
  Asc: 'asc',
  Desc: 'desc',
} as const

export type OrderByType = (typeof OrderBy)[keyof typeof OrderBy]
export type SortByType = (typeof SortBy)[keyof typeof SortBy]
