import { GetHandler } from '#libs/ui-runtime.svelte.ts'

// The documents still owing money (GET.receivables-payables): one delta list per table, each the
// open-debt slice of its delta index (plan/RECEIVABLES_PAYABLES_CALENDAR_PLAN.md §3). A document that
// gets paid, cancelled or annulled leaves its slice and arrives as a removed ID, so the lists hold
// exactly what is owed. Only the columns the calendar reads travel.

/** A sale still owing (Status 1 Pending or 3 Delivered). */
export interface IOpenSale {
  ID: number
  Date: number
  ClientID: number
  SiteID: number
  /** Cents of CurrencyType still owed. */
  DebtAmount: number
  /** 0 without one. */
  PaymentDueDate: number
  CurrencyType: number
  ss: number
  upd: number
}

/** A committed purchase order (Confirmed or Fulfilled) still owing. */
export interface IOpenPurchaseOrder {
  ID: number
  Date: number
  ProviderID: number
  SiteID: number
  DebtAmount: number
  /** 0 without one. */
  PaymentDate: number
  DocIssueDate: number
  DocSeries: string
  DocNumber: number
  CurrencyType: number
  ss: number
  upd: number
}

/** A pending expense (Status 1). */
export interface IOpenExpense {
  ID: number
  Name: string
  Date: number
  /** 0 without one. */
  DueDate: number
  SupplierID: number
  SiteID: number
  ExpenseScheduledID: number
  Amount: number
  PaidAmount: number
  CurrencyType: number
  ss: number
  upd: number
}

/** An asset still held whose purchase is still owed (PaymentStatus 1). */
export interface IOpenAsset {
  ID: number
  Name: string
  AcquisitionDate: number
  /** 0 without one. */
  DueDate: number
  SupplierID: number
  SiteID: number
  PurchaseAmount: number
  PaidAmount: number
  CurrencyType: number
  ss: number
  upd: number
}

interface IReceivablesPayablesResponse {
  Sales?: IOpenSale[]
  PurchaseOrders?: IOpenPurchaseOrder[]
  Expenses?: IOpenExpense[]
  Assets?: IOpenAsset[]
}

/** The four open-debt lists of GET.receivables-payables, each synced by its own delta cursor. */
export class ReceivablesPayablesService extends GetHandler {
  route = 'receivables-payables'
  useCache = { min: 1, ver: 1 }

  sales = $state.raw<IOpenSale[]>([])
  purchaseOrders = $state.raw<IOpenPurchaseOrder[]>([])
  expenses = $state.raw<IOpenExpense[]>([])
  assets = $state.raw<IOpenAsset[]>([])

  handler(result: IReceivablesPayablesResponse): void {
    this.sales = result?.Sales || []
    this.purchaseOrders = result?.PurchaseOrders || []
    this.expenses = result?.Expenses || []
    this.assets = result?.Assets || []
  }
}
