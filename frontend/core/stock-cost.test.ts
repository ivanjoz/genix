import { describe, expect, it } from 'vitest'
import { productAverageCosts } from './stock-cost.ts'

const RICE_ID = 10
const SALT_ID = 11

describe('productAverageCosts', () => {
  it('divides the summed value by the summed units over every warehouse, sub-units included', () => {
    const averageCosts = productAverageCosts([
      // 2 kg + 500 g at divisor 1000 worth 1000 cents, and 1.5 kg worth 600 cents: 1600 / 4 kg.
      { ProductID: RICE_ID, Quantity: 2, SubQuantity: 500, SubDivisor: 1000, StockValue: 1000 },
      { ProductID: RICE_ID, Quantity: 1, SubQuantity: 0, DetailQuantity: 0, DetailSubQuantity: 500, SubDivisor: 1000, StockValue: 600 },
    ])
    expect(averageCosts.get(RICE_ID)).toBe(400)
  })

  it('keeps the last cost of a used-up product, and leaves out one without any cost', () => {
    const averageCosts = productAverageCosts([
      { ProductID: RICE_ID, Quantity: 0, SubQuantity: 0, StockValue: 0, AverageCost: 300 },
      { ProductID: RICE_ID, Quantity: 0, SubQuantity: 0, StockValue: 0, AverageCost: 500 },
      { ProductID: SALT_ID, Quantity: 3, SubQuantity: 0 },
    ])
    expect(averageCosts.get(RICE_ID)).toBe(400)
    expect(averageCosts.has(SALT_ID)).toBe(false)
  })
})
