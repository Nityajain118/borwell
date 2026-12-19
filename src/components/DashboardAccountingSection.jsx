import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useReactToPrint } from 'react-to-print'
import { formatCurrency, formatDate } from '@/lib/format'
import { exportOverallAccountingCSV, exportVehicleSummaryCSV } from '@/lib/exportUtils'
import { PrintBrandingHeader, PrintBrandingFooter } from '@/components/PrintBrandingHeader'
import { InvoiceBreakdown } from '@/components/VehicleAccountingTab'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  ArrowUp, ArrowDown, Fuel, Truck, ChevronRight, ChevronDown, AlertCircle, BookOpen, Building2,
  Download, Printer, Plus, Minus
} from 'lucide-react'

const PRESET_OPTIONS = [
  ['today', 'Today'],
  ['week',  'This Week'],
  ['month', 'This Month'],
  ['all',   'All Time'],
  ['custom','Custom'],
]

export function DashboardDateFilterBar({
  preset,
  onPresetChange,
  customFrom,
  onCustomFromChange,
  customTo,
  onCustomToChange,
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PRESET_OPTIONS.map(([key, label]) => (
        <Button
          key={key}
          type="button"
          size="sm"
          variant={preset === key ? 'default' : 'outline'}
          onClick={() => onPresetChange(key)}
          className="h-8 px-3 text-xs"
        >
          {label}
        </Button>
      ))}
      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-1.5 ml-0 sm:ml-1">
          <Input
            type="date"
            aria-label="From date"
            value={customFrom}
            onChange={e => onCustomFromChange(e.target.value)}
            className="h-8 w-36 text-xs"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="To date"
            value={customTo}
            onChange={e => onCustomToChange(e.target.value)}
            className="h-8 w-36 text-xs"
          />
        </div>
      )}
    </div>
  )
}

function SummaryMetricCard({ label, value, valueClass = '', sub }) {
  return (
    <Card className="h-full">
      <CardContent className="p-3">
        <p className="text-[11px] font-medium text-muted-foreground leading-tight">{label}</p>
        <p className={`text-base sm:text-lg font-bold mt-1 truncate tabular-nums ${valueClass}`}>
          {value}
        </p>
        {sub && (
          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{sub}</p>
        )}
      </CardContent>
    </Card>
  )
}

export function DashboardOverallAccounting({
  accounting,
  isLoading,
  error,
  from,
  periodLabel = 'All Time',
  sortOrder,
  onSortOrderChange,
}) {
  const [showDetails, setShowDetails] = useState(false)
  const [expandedRowId, setExpandedRowId] = useState(null)
  const printRef = useRef(null)
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Kushwaha-Overall-Accounting-${periodLabel}`,
  })

  if (error) {
    return (
      <Card className="border-destructive/40 bg-destructive/5">
        <CardContent className="p-4 flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Failed to load overall accounting data: {error.message || 'Unknown error'}</span>
        </CardContent>
      </Card>
    )
  }

  const { totals, fuelSummary, rows, openingBalance, hasOpeningBalance, closingBalance, isDateFiltered } = accounting

  return (
    <div className="space-y-3.5 min-w-0">
      {/* Collapsible Details Bar (DEFAULT OFF — tap "+ More Details" to expand Summary Cards & Fuel Accounting) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border bg-card px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground leading-tight">Accounting &amp; Fuel Details</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {showDetails
              ? 'Showing summary cards and overall fuel breakdown.'
              : 'Tap More Details to view summary cards and fuel breakdown.'}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowDetails(v => !v)}
          aria-expanded={showDetails}
          className="h-8 px-3 text-xs gap-1.5 shrink-0"
        >
          {showDetails ? (
            <>
              <Minus className="h-3.5 w-3.5" />
              Hide Details
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              More Details
            </>
          )}
        </Button>
      </div>

      {/* Collapsible Summary Cards + Compact Overall Fuel Accounting */}
      {showDetails && (
        <div className="space-y-3 min-w-0">
          {/* 8 Compact Financial Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <SummaryMetricCard
              label="Total Job Revenue"
              value={formatCurrency(totals.totalJobRevenue)}
              valueClass="text-blue-500"
              sub={`${totals.jobCount} job${totals.jobCount === 1 ? '' : 's'} · Owner: ${formatCurrency(totals.totalOwnerShare)}`}
            />
            <SummaryMetricCard
              label="Co. Share After Cost"
              value={formatCurrency(totals.totalCompanyShare)}
              valueClass={totals.totalCompanyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}
              sub={`Only Comm ${formatCurrency(totals.totalServiceComm)} + Mat/Pipe ${formatCurrency(totals.totalPipeShare)}`}
            />
            <SummaryMetricCard
              label="Payments Received"
              value={formatCurrency(totals.totalPaymentsReceived)}
              valueClass="text-emerald-600 dark:text-emerald-400"
              sub={`${totals.paymentCount} payment${totals.paymentCount === 1 ? '' : 's'} collected`}
            />
            <SummaryMetricCard
              label="Outstanding Amount"
              value={formatCurrency(totals.outstandingAmount)}
              valueClass={totals.outstandingAmount > 0 ? 'text-red-500' : 'text-green-600 dark:text-green-400'}
              sub={isDateFiltered ? 'Customer receivable as of period end' : 'Pending from customers'}
            />
            <SummaryMetricCard
              label="Total Fuel Expense"
              value={formatCurrency(totals.totalFuel)}
              valueClass="text-teal-600 dark:text-teal-300"
              sub={`${totals.fuelEntryCount} ${totals.fuelEntryCount === 1 ? 'entry' : 'entries'} · ${totals.totalLitres} L`}
            />
            <SummaryMetricCard
              label="Labor & Wages"
              value={formatCurrency(totals.totalLaborExpenses)}
              valueClass="text-red-500"
              sub={`${totals.laborEntryCount} ${totals.laborEntryCount === 1 ? 'entry' : 'entries'}`}
            />
            <SummaryMetricCard
              label="Total Cash / Owner Payments"
              value={formatCurrency(totals.totalCashPayments)}
              valueClass="text-purple-600 dark:text-purple-400"
              sub={`${totals.cashPaymentCount} ${totals.cashPaymentCount === 1 ? 'payment' : 'payments'} to vehicle owners`}
            />
            <SummaryMetricCard
              label={hasOpeningBalance ? 'Closing Balance' : 'Net Profit'}
              value={formatCurrency(hasOpeningBalance ? closingBalance : totals.netProfit)}
              valueClass={(hasOpeningBalance ? closingBalance : totals.netProfit) >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}
              sub={
                hasOpeningBalance
                  ? `B/F ${formatCurrency(openingBalance)} · Period ${formatCurrency(totals.netProfit)}`
                  : 'Total Job Revenue − Fuel, Labor & Cash'
              }
            />
          </div>

          {/* Compact Overall Fuel Accounting Card */}
          <Card className="min-w-0">
            <CardHeader className="py-2 px-3.5 flex flex-row flex-wrap items-center justify-between gap-2 border-b">
              <CardTitle className="text-xs sm:text-sm font-semibold flex items-center gap-1.5">
                <Fuel className="h-3.5 w-3.5 text-teal-600 dark:text-teal-300 shrink-0" />
                Overall Fuel Accounting
              </CardTitle>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>Entries: <strong className="text-foreground">{fuelSummary.total.entries}</strong></span>
                <span>Qty: <strong className="text-foreground">{fuelSummary.total.litres} L</strong></span>
                <span>Total: <strong className="text-teal-600 dark:text-teal-300">{formatCurrency(fuelSummary.total.amount)}</strong></span>
              </div>
            </CardHeader>
            <CardContent className="p-3">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                {/* Compact Fuel Type Table */}
                <div className="lg:col-span-7 rounded-md border overflow-x-auto">
                  <table className="w-full text-xs min-w-[300px]">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="text-left px-2.5 py-1.5 font-medium">Fuel Type</th>
                        <th className="text-right px-2.5 py-1.5 font-medium">Entries</th>
                        <th className="text-right px-2.5 py-1.5 font-medium">Total Quantity</th>
                        <th className="text-right px-2.5 py-1.5 font-medium">Total Amount</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      <tr className="border-t">
                        <td className="px-2.5 py-1.5 font-medium">Diesel</td>
                        <td className="px-2.5 py-1.5 text-right text-muted-foreground">{fuelSummary.diesel.entries}</td>
                        <td className="px-2.5 py-1.5 text-right font-medium">{fuelSummary.diesel.litres} L</td>
                        <td className="px-2.5 py-1.5 text-right font-semibold text-teal-600 dark:text-teal-300">{formatCurrency(fuelSummary.diesel.amount)}</td>
                      </tr>
                      <tr className="border-t">
                        <td className="px-2.5 py-1.5 font-medium">Petrol</td>
                        <td className="px-2.5 py-1.5 text-right text-muted-foreground">{fuelSummary.petrol.entries}</td>
                        <td className="px-2.5 py-1.5 text-right font-medium">{fuelSummary.petrol.litres} L</td>
                        <td className="px-2.5 py-1.5 text-right font-semibold text-teal-600 dark:text-teal-300">{formatCurrency(fuelSummary.petrol.amount)}</td>
                      </tr>
                      {fuelSummary.unspecified.entries > 0 && (
                        <tr className="border-t">
                          <td className="px-2.5 py-1.5 font-medium text-muted-foreground">Untagged / General</td>
                          <td className="px-2.5 py-1.5 text-right text-muted-foreground">{fuelSummary.unspecified.entries}</td>
                          <td className="px-2.5 py-1.5 text-right font-medium">{fuelSummary.unspecified.litres} L</td>
                          <td className="px-2.5 py-1.5 text-right font-semibold text-teal-600 dark:text-teal-300">{formatCurrency(fuelSummary.unspecified.amount)}</td>
                        </tr>
                      )}
                      <tr className="border-t bg-muted/60 font-bold">
                        <td className="px-2.5 py-1.5">Total</td>
                        <td className="px-2.5 py-1.5 text-right">{fuelSummary.total.entries}</td>
                        <td className="px-2.5 py-1.5 text-right">{fuelSummary.total.litres} L</td>
                        <td className="px-2.5 py-1.5 text-right text-teal-600 dark:text-teal-300">{formatCurrency(fuelSummary.total.amount)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Compact Vehicle-wise Fuel Spend */}
                <div className="lg:col-span-5 rounded-md border p-2.5 space-y-2">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                    Vehicle-wise Fuel Spend
                  </p>
                  {fuelSummary.byVehicle.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2 text-center">
                      No fuel entries recorded for this period.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {fuelSummary.byVehicle.map(vf => {
                        const pct = fuelSummary.total.amount > 0
                          ? Math.round((vf.amount / fuelSummary.total.amount) * 100)
                          : 0
                        return (
                          <div key={vf.vehicleId || 'general'} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0 truncate">
                                <span className="font-medium text-foreground">{vf.vehicleName}</span>
                                <span className="text-muted-foreground ml-1">
                                  ({vf.litres} L · {vf.entries})
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                <span className="text-[10px] text-muted-foreground">{pct}%</span>
                                <span className="font-semibold text-teal-600 dark:text-teal-300">{formatCurrency(vf.amount)}</span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                              <div className="h-full bg-teal-500/80 dark:bg-teal-400/80 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Consolidated Ledger Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
            Consolidated Business Ledger
          </span>
          <Badge variant="outline" className="text-[11px] font-normal">
            {rows.length} {rows.length === 1 ? 'entry' : 'entries'}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <div className="inline-flex items-center gap-1" role="group" aria-label="Sort overall accounting entries">
            <Button
              type="button"
              size="sm"
              variant={sortOrder === 'asc' ? 'default' : 'outline'}
              onClick={() => onSortOrderChange('asc')}
              className="h-7 px-2 text-xs gap-1"
              aria-pressed={sortOrder === 'asc'}
            >
              Oldest First
              <ArrowUp className="h-3 w-3" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant={sortOrder === 'desc' ? 'default' : 'outline'}
              onClick={() => onSortOrderChange('desc')}
              className="h-7 px-2 text-xs gap-1"
              aria-pressed={sortOrder === 'desc'}
            >
              Newest First
              <ArrowDown className="h-3 w-3" />
            </Button>
          </div>
          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs gap-1"
              onClick={() => {
                const file = exportOverallAccountingCSV(accounting, { from, periodLabel, sortOrder })
                toast.success(`Exported ${file}`)
              }}
            >
              <Download className="h-3 w-3" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs gap-1"
              onClick={handlePrint}
            >
              <Printer className="h-3 w-3" />
              Print
            </Button>
          </div>
        </div>
      </div>

      {/* Main Consolidated Ledger Table
          • Laptop/Desktop (lg >= 1024px, incl. MacBook 1280/1440px): Fixed percentage colgroup fits 100% with ZERO horizontal scroll
          • Mobile/Narrow Tablet (< 1024px): Smooth touch horizontal scrolling inside card */}
      {isLoading ? (
        <p className="text-center py-8 text-muted-foreground text-sm">Loading consolidated accounting…</p>
      ) : rows.length === 0 && !hasOpeningBalance ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            No accounting transactions found for this period.
          </CardContent>
        </Card>
      ) : (
        <div data-ledger-scroll="true" className="rounded-lg border overflow-x-auto lg:overflow-x-hidden overflow-y-auto max-h-[74vh] bg-card">
          <table className="w-full min-w-[920px] lg:min-w-0 lg:table-fixed text-[11px] lg:text-[9.5px] xl:text-[10.5px] 2xl:text-[11.5px] border-collapse">
            <colgroup>
              <col className="w-[2.8%]" />
              <col className="w-[6.0%]" />
              <col className="w-[7.2%]" />
              <col className="w-[7.8%]" />
              <col className="w-[8.6%]" />
              <col className="w-[8.0%]" />
              <col className="w-[6.8%]" />
              <col className="w-[6.0%]" />
              <col className="w-[6.2%]" />
              <col className="w-[6.8%]" />
              <col className="w-[6.8%]" />
              <col className="w-[6.5%]" />
              <col className="w-[5.1%]" />
              <col className="w-[5.1%]" />
              <col className="w-[8.3%]" />
              <col className="w-[2.0%]" />
            </colgroup>
            <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr>
                <th className="text-center px-0.5 xl:px-1 py-2 font-medium leading-[1.15] align-bottom">S.No.</th>
                <th className="text-left px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Date</th>
                <th className="text-left px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Vehicle</th>
                <th className="text-left px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Particulars</th>
                <th className="text-left px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Customer / Village</th>
                <th className="text-left px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Invoice / Ref</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Job Amount</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-green-500 leading-[1.15] align-bottom">Only Commission</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-blue-400 leading-[1.15] align-bottom">Material / Pipe Share</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-green-600 dark:text-green-400 leading-[1.15] align-bottom">Co. Share After Cost</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-orange-400 leading-[1.15] align-bottom">Owner Share</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-teal-600 dark:text-teal-300 leading-[1.15] align-bottom">Fuel Expense</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-red-500 leading-[1.15] align-bottom">Labor Expense</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium text-purple-600 dark:text-purple-400 leading-[1.15] align-bottom">Cash</th>
                <th className="text-right px-1 xl:px-1 2xl:px-1.5 py-2 font-medium leading-[1.15] align-bottom">Balance</th>
                <th className="px-0.5 py-2"></th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {/* Opening Balance (B/F) at top when Oldest First ↑ */}
              {hasOpeningBalance && sortOrder === 'asc' && (
                <tr className="border-t bg-muted/30">
                  <td className="px-0.5 xl:px-1 py-1.5 text-center text-muted-foreground">—</td>
                  <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-muted-foreground leading-tight">{from ? formatDate(from) : '—'}</td>
                  <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 font-semibold text-muted-foreground" colSpan={12}>
                    Opening Balance (B/F from prior period)
                  </td>
                  <td className={`px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-bold whitespace-nowrap ${openingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                    {formatCurrency(openingBalance)}
                  </td>
                  <td className="px-0.5 py-1.5"></td>
                </tr>
              )}

              {rows.map((row, idx) => {
                const isJobExpandable = row.sourceType === 'job' && Boolean(row.invoice)
                const isExpanded = isJobExpandable && expandedRowId === row.id
                return (
                <React.Fragment key={row.id}>
                  <tr
                    className={`border-t hover:bg-muted/30 transition-colors ${isJobExpandable ? 'cursor-pointer' : ''}`}
                    onClick={isJobExpandable ? () => setExpandedRowId(isExpanded ? null : row.id) : undefined}
                  >
                    <td className="px-0.5 xl:px-1 py-1.5 text-center text-muted-foreground align-top">{idx + 1}</td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-muted-foreground align-top leading-tight 2xl:whitespace-nowrap">
                      <div>{formatDate(row.date)}</div>
                      {row.time && (
                        <div className="text-[9px] text-muted-foreground/80 leading-tight">{row.time}</div>
                      )}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 align-top break-words">
                      {row.vehicleId ? (
                        <div>
                          <div className="font-medium leading-tight">{row.vehicleName}</div>
                          {row.vehicleReg && (
                            <div className="text-[9.5px] text-muted-foreground leading-tight">{row.vehicleReg}</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">General</span>
                      )}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 align-top break-words">
                      <div className={`font-medium leading-tight ${
                        row.sourceType === 'job'
                          ? 'text-foreground'
                          : row.sourceType === 'fuel'
                            ? 'text-teal-600 dark:text-teal-300'
                            : row.sourceType === 'labor'
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-purple-600 dark:text-purple-400'
                      }`}>
                        {row.particulars}
                      </div>
                      {row.particularsSub && (
                        <div className="text-[9.5px] text-muted-foreground mt-0.5 leading-tight">{row.particularsSub}</div>
                      )}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 align-top break-words">
                      <div className="font-medium leading-tight">{row.party}</div>
                      {row.partySub && <div className="text-[9.5px] text-muted-foreground leading-tight">{row.partySub}</div>}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 align-top">
                      {row.reference !== '—' ? (
                        <Badge variant="outline" className="text-[9px] xl:text-[9.5px] px-1 py-0 font-mono leading-snug max-w-full truncate inline-block">
                          {row.reference}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-semibold whitespace-nowrap align-top">
                      {row.jobAmount != null ? formatCurrency(row.jobAmount) : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className={`px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right whitespace-nowrap align-top ${row.svcComm != null && row.svcComm < 0 ? 'text-red-500' : 'text-green-500'}`}>
                      {row.svcComm != null ? formatCurrency(row.svcComm) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className={`px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right whitespace-nowrap align-top ${row.pipeShare != null && row.pipeShare < 0 ? 'text-red-500' : 'text-blue-400'}`}>
                      {row.pipeShare != null ? formatCurrency(row.pipeShare) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className={`px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-bold whitespace-nowrap align-top ${row.coShare != null && row.coShare < 0 ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                      {row.coShare != null ? formatCurrency(row.coShare) : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-bold text-orange-400 whitespace-nowrap align-top">
                      {row.ownerShare != null ? formatCurrency(row.ownerShare) : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-semibold text-teal-600 dark:text-teal-300 whitespace-nowrap align-top">
                      {row.fuelExpense != null ? formatCurrency(row.fuelExpense) : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-semibold text-red-500 whitespace-nowrap align-top">
                      {row.laborExpense != null ? formatCurrency(row.laborExpense) : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-semibold text-purple-600 dark:text-purple-400 whitespace-nowrap align-top">
                      {row.cashPayment != null ? formatCurrency(row.cashPayment) : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className={`px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-bold whitespace-nowrap align-top ${row.balance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                      {formatCurrency(row.balance)}
                    </td>
                    <td className="px-0.5 py-1.5 text-center align-top text-muted-foreground">
                      {isJobExpandable && (isExpanded ? <ChevronDown className="h-3 w-3 inline" /> : <ChevronRight className="h-3 w-3 inline" />)}
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr>
                      <td colSpan={16} className="p-0">
                        <InvoiceBreakdown invoice={row.invoice} compact />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
                )
              })}

              {/* Opening Balance (B/F) below oldest row when Newest First ↓ */}
              {hasOpeningBalance && sortOrder === 'desc' && (
                <tr className="border-t bg-muted/30">
                  <td className="px-0.5 xl:px-1 py-1.5 text-center text-muted-foreground">—</td>
                  <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 text-muted-foreground leading-tight">{from ? formatDate(from) : '—'}</td>
                  <td className="px-1 xl:px-1 2xl:px-1.5 py-1.5 font-semibold text-muted-foreground" colSpan={12}>
                    Opening Balance (B/F from prior period)
                  </td>
                  <td className={`px-1 xl:px-1 2xl:px-1.5 py-1.5 text-right font-bold whitespace-nowrap ${openingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                    {formatCurrency(openingBalance)}
                  </td>
                  <td className="px-0.5 py-1.5"></td>
                </tr>
              )}

              {/* Total Row (ALWAYS pinned at bottom in both sort orders) */}
              <tr className="border-t bg-muted/60 font-bold">
                <td colSpan={6} className="px-1.5 py-2 text-right">Total</td>
                <td className="px-1 xl:px-1 2xl:px-1.5 py-2 text-right whitespace-nowrap">{formatCurrency(totals.totalJobRevenue)}</td>
                <td className={`px-1 xl:px-1 2xl:px-1.5 py-2 text-right whitespace-nowrap ${totals.totalServiceComm >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(totals.totalServiceComm)}</td>
                <td className={`px-1 xl:px-1 2xl:px-1.5 py-2 text-right whitespace-nowrap ${totals.totalPipeShare >= 0 ? 'text-blue-400' : 'text-red-500'}`}>{formatCurrency(totals.totalPipeShare)}</td>
                <td className={`px-1 xl:px-1 2xl:px-1.5 py-2 text-right whitespace-nowrap ${totals.totalCompanyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(totals.totalCompanyShare)}</td>
                <td className="px-1 xl:px-1 2xl:px-1.5 py-2 text-right text-orange-400 whitespace-nowrap">{formatCurrency(totals.totalOwnerShare)}</td>
                <td className="px-1 xl:px-1 2xl:px-1.5 py-2 text-right text-teal-600 dark:text-teal-300 whitespace-nowrap">{formatCurrency(totals.totalFuel)}</td>
                <td className="px-1 xl:px-1 2xl:px-1.5 py-2 text-right text-red-500 whitespace-nowrap">{formatCurrency(totals.totalLaborExpenses)}</td>
                <td className="px-1 xl:px-1 2xl:px-1.5 py-2 text-right text-purple-600 dark:text-purple-400 whitespace-nowrap">{formatCurrency(totals.totalCashPayments)}</td>
                <td className={`px-1 xl:px-1 2xl:px-1.5 py-2 text-right whitespace-nowrap ${closingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                  {formatCurrency(closingBalance)}
                </td>
                <td className="px-0.5"></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Hidden Printable Report (Branded A4 Landscape) */}
      <div style={{ display: 'none' }}>
        <div ref={printRef} style={{ padding: '20px', fontFamily: 'Arial, sans-serif', color: '#111', fontSize: '11px' }}>
          <PrintBrandingHeader />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', fontSize: '12px' }}>
            <div><strong>Overall Business Accounting</strong> &nbsp;|&nbsp; Period: {periodLabel}</div>
            <div>Sort: {sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px', marginBottom: '14px' }}>
            <div style={{ border: '1px solid #ddd', padding: '6px 8px', borderRadius: '4px' }}><div style={{ color: '#666', fontSize: '10px' }}>Job Revenue</div><strong>{formatCurrency(totals.totalJobRevenue)}</strong></div>
            <div style={{ border: '1px solid #ddd', padding: '6px 8px', borderRadius: '4px' }}><div style={{ color: '#666', fontSize: '10px' }}>Co. Share After Cost</div><strong>{formatCurrency(totals.totalCompanyShare)}</strong></div>
            <div style={{ border: '1px solid #ddd', padding: '6px 8px', borderRadius: '4px' }}><div style={{ color: '#666', fontSize: '10px' }}>Fuel &amp; Labor</div><strong>{formatCurrency(totals.totalFuel + totals.totalLaborExpenses)}</strong></div>
            <div style={{ border: '1px solid #ddd', padding: '6px 8px', borderRadius: '4px' }}><div style={{ color: '#666', fontSize: '10px' }}>Cash / Owner Payments</div><strong>{formatCurrency(totals.totalCashPayments)}</strong></div>
            <div style={{ border: '1px solid #ddd', padding: '6px 8px', borderRadius: '4px' }}><div style={{ color: '#666', fontSize: '10px' }}>{hasOpeningBalance ? 'Closing Balance' : 'Net Profit'}</div><strong>{formatCurrency(hasOpeningBalance ? closingBalance : totals.netProfit)}</strong></div>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
            <thead>
              <tr style={{ background: '#f3f4f6' }}>
                {['S.No.','Date','Vehicle','Particulars','Customer / Village','Invoice / Ref','Job Amount','Only Commission','Material / Pipe Share','Co. Share After Cost','Owner Share','Fuel Expense','Labor Expense','Cash','Balance'].map(h => (
                  <th key={h} style={{ border: '1px solid #ccc', padding: '4px', textAlign: h === 'S.No.' ? 'center' : ['Date','Vehicle','Particulars','Customer / Village','Invoice / Ref'].includes(h) ? 'left' : 'right' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hasOpeningBalance && sortOrder === 'asc' && (
                <tr style={{ background: '#f9fafb' }}>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'center' }}>—</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px' }}>{from ? formatDate(from) : '—'}</td>
                  <td colSpan={12} style={{ border: '1px solid #ddd', padding: '4px', fontWeight: 'bold' }}>Opening Balance (B/F from prior period)</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(openingBalance)}</td>
                </tr>
              )}
              {rows.map((r, idx) => (
                <tr key={r.id}>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'center' }}>{idx + 1}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', whiteSpace: 'nowrap' }}>{formatDate(r.date)}{r.time ? ` ${r.time}` : ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px' }}>{r.vehicleName}{r.vehicleReg ? ` (${r.vehicleReg})` : ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px' }}>{r.particulars}{r.particularsSub ? ` (${r.particularsSub})` : ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px' }}>{r.party}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px' }}>{r.reference}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.jobAmount != null ? formatCurrency(r.jobAmount) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.svcComm != null ? formatCurrency(r.svcComm) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.pipeShare != null ? formatCurrency(r.pipeShare) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.coShare != null ? formatCurrency(r.coShare) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.ownerShare != null ? formatCurrency(r.ownerShare) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.fuelExpense != null ? formatCurrency(r.fuelExpense) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.laborExpense != null ? formatCurrency(r.laborExpense) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right' }}>{r.cashPayment != null ? formatCurrency(r.cashPayment) : '—'}</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(r.balance)}</td>
                </tr>
              ))}
              {hasOpeningBalance && sortOrder === 'desc' && (
                <tr style={{ background: '#f9fafb' }}>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'center' }}>—</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px' }}>{from ? formatDate(from) : '—'}</td>
                  <td colSpan={12} style={{ border: '1px solid #ddd', padding: '4px', fontWeight: 'bold' }}>Opening Balance (B/F from prior period)</td>
                  <td style={{ border: '1px solid #ddd', padding: '4px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(openingBalance)}</td>
                </tr>
              )}
              <tr style={{ background: '#eef2ff', fontWeight: 'bold' }}>
                <td colSpan={6} style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>Total</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalJobRevenue)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalServiceComm)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalPipeShare)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalCompanyShare)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalOwnerShare)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalFuel)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalLaborExpenses)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(totals.totalCashPayments)}</td>
                <td style={{ border: '1px solid #ccc', padding: '5px', textAlign: 'right' }}>{formatCurrency(closingBalance)}</td>
              </tr>
            </tbody>
          </table>
          <PrintBrandingFooter />
        </div>
      </div>
    </div>
  )
}

export function DashboardVehicleSummary({ accounting, isLoading, error, periodLabel = 'All Time' }) {
  const navigate = useNavigate()
  const printRef = useRef(null)
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Kushwaha-Vehicle-Summary-${periodLabel}`,
  })

  if (error) {
    return (
      <Card className="border-destructive/40 bg-destructive/5">
        <CardContent className="p-4 flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Failed to load vehicle-wise summary: {error.message || 'Unknown error'}</span>
        </CardContent>
      </Card>
    )
  }

  const { vehicleRows, generalRow, grandTotal } = accounting.vehicleSummary

  if (isLoading) {
    return <p className="text-center py-8 text-muted-foreground text-sm">Loading vehicle-wise financial summary…</p>
  }

  if (vehicleRows.length === 0 && !generalRow) {
    return (
      <Card>
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          No vehicles registered yet.
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Compact Fleet Totals Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SummaryMetricCard
          label="Vehicles Included"
          value={vehicleRows.length}
          valueClass="text-foreground"
          sub={`${grandTotal.totalJobs} billed job${grandTotal.totalJobs === 1 ? '' : 's'}`}
        />
        <SummaryMetricCard
          label="Combined Job Revenue"
          value={formatCurrency(grandTotal.jobRevenue)}
          valueClass="text-blue-500"
          sub={`Co. Share After Cost: ${formatCurrency(grandTotal.companyShare)}`}
        />
        <SummaryMetricCard
          label="Combined Outflows"
          value={formatCurrency(grandTotal.totalExpenses)}
          valueClass="text-red-500"
          sub={`Fuel ${formatCurrency(grandTotal.fuelExpense)} · Labor ${formatCurrency(grandTotal.laborExpense)} · Cash ${formatCurrency(grandTotal.cashPayments)}`}
        />
        <SummaryMetricCard
          label="Combined Net Profit"
          value={formatCurrency(grandTotal.netProfit)}
          valueClass={grandTotal.netProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}
          sub="Total Job Revenue − Total Expenses"
        />
      </div>

      {/* Vehicle-wise Financial Comparison Table */}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="py-3 px-4 border-b flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Truck className="h-4 w-4 text-primary shrink-0" />
            Vehicle-wise Financial Comparison
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground hidden sm:inline">
              Click any vehicle to open its Accounting details
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs gap-1"
              onClick={() => {
                const file = exportVehicleSummaryCSV(accounting, { periodLabel })
                toast.success(`Exported ${file}`)
              }}
            >
              <Download className="h-3 w-3" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs gap-1"
              onClick={handlePrint}
            >
              <Printer className="h-3 w-3" />
              Print
            </Button>
          </div>
        </CardHeader>
        <div className="overflow-auto max-h-[72vh]">
          <table className="w-full text-xs sm:text-sm min-w-[780px] border-collapse">
            <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr>
                <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">Vehicle</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Total Jobs</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Job Revenue</th>
                <th className="text-right px-3 py-2.5 font-medium text-green-600 dark:text-green-400 whitespace-nowrap">Co. Share After Cost</th>
                <th className="text-right px-3 py-2.5 font-medium text-orange-600 dark:text-orange-400 whitespace-nowrap">Fuel Expense</th>
                <th className="text-right px-3 py-2.5 font-medium text-red-500 whitespace-nowrap">Labor Expense</th>
                <th className="text-right px-3 py-2.5 font-medium text-purple-600 dark:text-purple-400 whitespace-nowrap">Cash</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Net Profit</th>
                <th className="w-8 px-2 py-2.5" aria-label="Open vehicle" />
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {vehicleRows.map(v => (
                <tr
                  key={v.vehicleId}
                  onClick={() => navigate(`/vehicles/${v.vehicleId}`)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      navigate(`/vehicles/${v.vehicleId}`)
                    }
                  }}
                  tabIndex={0}
                  role="link"
                  aria-label={`Open ${v.vehicleName} accounting details`}
                  className="border-t hover:bg-muted/40 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-md bg-blue-500/10 text-blue-500 shrink-0">
                        <Truck className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground leading-tight flex items-center gap-1.5">
                          <span className="truncate">{v.vehicleName}</span>
                          {!v.isActive && (
                            <Badge variant="outline" className="text-[10px] px-1 py-0">Inactive</Badge>
                          )}
                        </div>
                        {v.vehicleReg && (
                          <div className="text-xs text-muted-foreground">{v.vehicleReg}</div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold whitespace-nowrap">{v.totalJobs}</td>
                  <td className="px-3 py-3 text-right font-semibold whitespace-nowrap">{formatCurrency(v.jobRevenue)}</td>
                  <td className={`px-3 py-3 text-right font-bold whitespace-nowrap ${v.companyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(v.companyShare)}</td>
                  <td className="px-3 py-3 text-right font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap">
                    <div>{formatCurrency(v.fuelExpense)}</div>
                    {v.fuelLitres > 0 && (
                      <div className="text-[11px] font-normal text-muted-foreground">{v.fuelLitres} L</div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-red-500 whitespace-nowrap">{formatCurrency(v.laborExpense)}</td>
                  <td className="px-3 py-3 text-right font-semibold text-purple-600 dark:text-purple-400 whitespace-nowrap">{formatCurrency(v.cashPayments)}</td>
                  <td className={`px-3 py-3 text-right font-bold whitespace-nowrap ${v.netProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                    {formatCurrency(v.netProfit)}
                  </td>
                  <td className="px-2 py-3 text-right text-muted-foreground">
                    <ChevronRight className="h-4 w-4 inline-block" />
                  </td>
                </tr>
              ))}

              {/* General / Business non-vehicle row (shown only when non-vehicle expenses/jobs exist in period) */}
              {generalRow && (
                <tr className="border-t bg-muted/20">
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-md bg-muted text-muted-foreground shrink-0">
                        <Building2 className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-muted-foreground leading-tight">General / Business</div>
                        <div className="text-xs text-muted-foreground">Unassigned to a specific vehicle</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right text-muted-foreground whitespace-nowrap">{generalRow.totalJobs}</td>
                  <td className="px-3 py-3 text-right text-muted-foreground whitespace-nowrap">{formatCurrency(generalRow.jobRevenue)}</td>
                  <td className="px-3 py-3 text-right text-muted-foreground whitespace-nowrap">{formatCurrency(generalRow.companyShare)}</td>
                  <td className="px-3 py-3 text-right text-muted-foreground whitespace-nowrap">{formatCurrency(generalRow.fuelExpense)}</td>
                  <td className="px-3 py-3 text-right font-semibold text-red-500 whitespace-nowrap">{formatCurrency(generalRow.laborExpense)}</td>
                  <td className="px-3 py-3 text-right font-semibold text-purple-600 dark:text-purple-400 whitespace-nowrap">{formatCurrency(generalRow.cashPayments)}</td>
                  <td className={`px-3 py-3 text-right font-bold whitespace-nowrap ${generalRow.netProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                    {formatCurrency(generalRow.netProfit)}
                  </td>
                  <td className="px-2 py-3" />
                </tr>
              )}

              {/* Grand Total Row */}
              <tr className="border-t bg-muted/60 font-bold text-xs sm:text-sm">
                <td className="px-3 py-3">Grand Total</td>
                <td className="px-3 py-3 text-right whitespace-nowrap">{grandTotal.totalJobs}</td>
                <td className="px-3 py-3 text-right whitespace-nowrap">{formatCurrency(grandTotal.jobRevenue)}</td>
                <td className={`px-3 py-3 text-right whitespace-nowrap ${grandTotal.companyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(grandTotal.companyShare)}</td>
                <td className="px-3 py-3 text-right text-orange-600 dark:text-orange-400 whitespace-nowrap">{formatCurrency(grandTotal.fuelExpense)}</td>
                <td className="px-3 py-3 text-right text-red-500 whitespace-nowrap">{formatCurrency(grandTotal.laborExpense)}</td>
                <td className="px-3 py-3 text-right text-purple-600 dark:text-purple-400 whitespace-nowrap">{formatCurrency(grandTotal.cashPayments)}</td>
                <td className={`px-3 py-3 text-right whitespace-nowrap ${grandTotal.netProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                  {formatCurrency(grandTotal.netProfit)}
                </td>
                <td className="px-2 py-3" />
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Hidden Printable Vehicle-wise Comparison */}
      <div style={{ display: 'none' }}>
        <div ref={printRef} style={{ padding: '20px', fontFamily: 'Arial, sans-serif', color: '#111', fontSize: '12px' }}>
          <PrintBrandingHeader />
          <div style={{ marginBottom: '12px' }}>
            <strong>Vehicle-wise Financial Summary</strong> &nbsp;|&nbsp; Period: {periodLabel}
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
            <thead>
              <tr style={{ background: '#f3f4f6' }}>
                {['Vehicle','Jobs','Job Revenue','Co. Share After Cost','Fuel Expense','Labor Expense','Cash','Net Profit'].map(h => (
                  <th key={h} style={{ border: '1px solid #ccc', padding: '6px', textAlign: h === 'Vehicle' ? 'left' : 'right' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {vehicleRows.map(v => (
                <tr key={v.vehicleId}>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}><strong>{v.vehicleName}</strong>{v.vehicleReg ? ` (${v.vehicleReg})` : ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{v.totalJobs}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(v.jobRevenue)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(v.companyShare)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(v.fuelExpense)}{v.fuelLitres > 0 ? ` (${v.fuelLitres} L)` : ''}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(v.laborExpense)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(v.cashPayments)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(v.netProfit)}</td>
                </tr>
              ))}
              {generalRow && (
                <tr style={{ background: '#f9fafb' }}>
                  <td style={{ border: '1px solid #ddd', padding: '6px' }}>General / Business (Unassigned)</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{generalRow.totalJobs}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(generalRow.jobRevenue)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(generalRow.companyShare)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(generalRow.fuelExpense)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(generalRow.laborExpense)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right' }}>{formatCurrency(generalRow.cashPayments)}</td>
                  <td style={{ border: '1px solid #ddd', padding: '6px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(generalRow.netProfit)}</td>
                </tr>
              )}
              <tr style={{ background: '#eef2ff', fontWeight: 'bold' }}>
                <td style={{ border: '1px solid #ccc', padding: '6px' }}>Grand Total</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{grandTotal.totalJobs}</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{formatCurrency(grandTotal.jobRevenue)}</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{formatCurrency(grandTotal.companyShare)}</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{formatCurrency(grandTotal.fuelExpense)}</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{formatCurrency(grandTotal.laborExpense)}</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{formatCurrency(grandTotal.cashPayments)}</td>
                <td style={{ border: '1px solid #ccc', padding: '6px', textAlign: 'right' }}>{formatCurrency(grandTotal.netProfit)}</td>
              </tr>
            </tbody>
          </table>
          <PrintBrandingFooter />
        </div>
      </div>
    </div>
  )
}
