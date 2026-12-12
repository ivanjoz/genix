import { quantityDivisorOf } from '#core/quantity.ts'

// The current cost of a product from its stock rows (logistics ProductStock), PEN cents per whole unit,
// net of recoverable IGV. Shared by production (a recipe's estimate) and the cash flow (the cost of
// sales and what restocking it will cost).

// The parts of a stock row the average reads (IProductStock of products-stock).
export interface IStockCostRow {
  ProductID: number
  Quantity: number
  SubQuantity: number
  DetailQuantity?: number
  DetailSubQuantity?: number
  SubDivisor?: number
  StockValue?: number
  AverageCost?: number
}

/**
 * The average cost of one whole unit of each product over every warehouse: Σ StockValue ÷ Σ units
 * held. A product whose stock is used up keeps the cost it last had: the mean of its rows' AverageCost
 * (an emptied row keeps it). A product with neither has no entry.
 */
export const productAverageCosts = (stockRows: IStockCostRow[]): Map<number, number> => {
  const totalsByProductID = new Map<number, { units: number, value: number, lastCostSum: number, lastCostRows: number }>()
  for (const stockRow of stockRows) {
    // Every row carries its own divisor, so a refined sub-unit reads correctly on old rows.
    const divisor = quantityDivisorOf(stockRow.SubDivisor)
    const units = (stockRow.Quantity || 0) + (stockRow.DetailQuantity || 0)
      + ((stockRow.SubQuantity || 0) + (stockRow.DetailSubQuantity || 0)) / divisor
    const totals = totalsByProductID.get(stockRow.ProductID) || { units: 0, value: 0, lastCostSum: 0, lastCostRows: 0 }
    totals.units += units
    totals.value += stockRow.StockValue || 0
    if ((stockRow.AverageCost || 0) > 0) {
      totals.lastCostSum += stockRow.AverageCost!
      totals.lastCostRows++
    }
    totalsByProductID.set(stockRow.ProductID, totals)
  }
  const averageCostByProductID = new Map<number, number>()
  for (const [productID, totals] of totalsByProductID) {
    if (totals.units > 0 && totals.value > 0) averageCostByProductID.set(productID, totals.value / totals.units)
    else if (totals.units <= 0 && totals.lastCostRows > 0) averageCostByProductID.set(productID, totals.lastCostSum / totals.lastCostRows)
  }
  return averageCostByProductID
}
