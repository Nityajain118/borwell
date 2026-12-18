import React, { useState, useEffect } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import {
  Download, ChevronDown, FileSpreadsheet, FileText, FileDown, FileStack,
  Share2, MessageCircle, Loader2, CheckCircle2, Info, ExternalLink
} from 'lucide-react'
import { toast } from 'sonner'
import {
  canNativeSharePdfFile,
  sharePdfNative,
  buildWhatsAppReportMessage,
  openWhatsAppWithReportMessage,
  downloadGeneratedPdf,
} from '@/lib/vehicleAccountingExport'
import { localizeAccountingTitleHindi } from '@/lib/whatsapp'

/**
 * Independent Export Dropdown + PDF Ready / WhatsApp Share Dialog.
 * Used separately by Job Accounting and Full Accounting tabs.
 */
export default function AccountingExportMenu({
  reportType,          // 'job' | 'full'
  disabled = false,
  onExportExcel,
  onExportCSV,
  onGeneratePDF,
  onGenerateAccountPDF,
  shareMeta = {},
  buttonSize = 'sm',
  buttonClassName = '',
}) {
  const [busyFormat, setBusyFormat] = useState(null) // 'excel' | 'csv' | 'pdf' | 'account-pdf' | null
  const [pdfResult, setPdfResult]   = useState(null) // { blob, file, filename, url, pageCount, kind }
  const [sharing, setSharing]       = useState(false)

  // Clean up object URL when modal closes or unmounts
  useEffect(() => {
    const urlToRevoke = pdfResult?.url
    return () => {
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke)
    }
  }, [pdfResult?.url])

  const reportBadgeLabel = reportType === 'job' ? 'Job Accounting' : 'Full Accounting'
  const testPrefix = reportType === 'job' ? 'job-export' : 'full-export'

  async function handleExcel() {
    if (busyFormat) return
    setBusyFormat('excel')
    try {
      const filename = await onExportExcel()
      toast.success(`Excel exported: ${filename}`)
    } catch (e) {
      toast.error(e?.message || 'Excel export failed')
    } finally {
      setBusyFormat(null)
    }
  }

  async function handleCSV() {
    if (busyFormat) return
    setBusyFormat('csv')
    try {
      const filename = await onExportCSV()
      toast.success(`CSV exported: ${filename}`)
    } catch (e) {
      toast.error(e?.message || 'CSV export failed')
    } finally {
      setBusyFormat(null)
    }
  }

  async function handlePDF() {
    if (busyFormat) return
    setBusyFormat('pdf')
    try {
      const res = await onGeneratePDF()
      setPdfResult({ ...res, kind: 'normal' })
      toast.success(`${reportBadgeLabel} Normal PDF generated (${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'})`)
    } catch (e) {
      toast.error(e?.message || 'PDF generation failed')
    } finally {
      setBusyFormat(null)
    }
  }

  async function handleAccountPDF() {
    if (busyFormat || !onGenerateAccountPDF) return
    setBusyFormat('account-pdf')
    try {
      const res = await onGenerateAccountPDF()
      setPdfResult({ ...res, kind: 'account' })
      toast.success(`${reportBadgeLabel} Account PDF generated (${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'})`)
    } catch (e) {
      toast.error(e?.message || 'Account PDF generation failed')
    } finally {
      setBusyFormat(null)
    }
  }

  const activeReportTitle = pdfResult?.kind === 'account'
    ? (shareMeta.accountReportTitle || `${reportBadgeLabel.toUpperCase()} — ACCOUNT REPORT`)
    : (shareMeta.reportTitle || `${reportBadgeLabel} Report`)

  const nativeShareSupported = Boolean(pdfResult?.file && canNativeSharePdfFile(pdfResult.file))

  async function handleNativeShare() {
    if (!pdfResult?.file || sharing) return
    setSharing(true)
    try {
      const msg = buildWhatsAppReportMessage({
        reportTitle:  activeReportTitle,
        vehicleName:  shareMeta.vehicleName,
        vehicleReg:   shareMeta.vehicleReg,
        periodLabel:  shareMeta.periodLabel,
        summaryLines: shareMeta.summaryLines || [],
        filename:     pdfResult.filename,
      })
      const out = await sharePdfNative({
        file:  pdfResult.file,
        title: `${localizeAccountingTitleHindi(activeReportTitle)} — ${shareMeta.vehicleName || ''}`.trim(),
        text:  msg,
      })
      if (out.shared) {
        toast.success('Share sheet opened with PDF attached')
      } else if (out.reason === 'unsupported') {
        handleWhatsAppFallback()
      }
    } catch (e) {
      toast.error(e?.message || 'Could not open native share sheet')
    } finally {
      setSharing(false)
    }
  }

  function handleWhatsAppFallback() {
    if (!pdfResult) return
    // Always download the real PDF first so user can attach it in WhatsApp
    downloadGeneratedPdf(pdfResult.blob, pdfResult.filename)
    const msg = buildWhatsAppReportMessage({
      reportTitle:  activeReportTitle,
      vehicleName:  shareMeta.vehicleName,
      vehicleReg:   shareMeta.vehicleReg,
      periodLabel:  shareMeta.periodLabel,
      summaryLines: shareMeta.summaryLines || [],
      filename:     pdfResult.filename,
    })
    openWhatsAppWithReportMessage(msg)
    toast.info('PDF downloaded. Please attach the downloaded file manually inside WhatsApp.')
  }

  const sizeKb = pdfResult?.blob ? Math.max(1, Math.round(pdfResult.blob.size / 1024)) : 0

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            type="button"
            size={buttonSize}
            variant="outline"
            disabled={disabled || Boolean(busyFormat)}
            data-testid={`${testPrefix}-trigger`}
            className={`gap-1.5 shrink-0 ${buttonClassName}`}
          >
            {busyFormat ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {busyFormat === 'account-pdf'
                    ? 'Generating Account PDF…'
                    : busyFormat === 'pdf'
                      ? 'Generating PDF…'
                      : 'Exporting…'}
                </span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </>
            )}
          </Button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-50 min-w-[210px] overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg animate-in fade-in-0 zoom-in-95"
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {reportBadgeLabel}
            </div>
            <DropdownMenu.Separator className="my-1 h-px bg-border" />

            <DropdownMenu.Item
              onSelect={handleExcel}
              data-testid={`${testPrefix}-excel`}
              className="flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-xs sm:text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <FileSpreadsheet className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />
              <span>Export Excel (.xlsx)</span>
            </DropdownMenu.Item>

            <DropdownMenu.Item
              onSelect={handleCSV}
              data-testid={`${testPrefix}-csv`}
              className="flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-xs sm:text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <FileText className="h-4 w-4 text-blue-500 dark:text-blue-400 shrink-0" />
              <span>Export CSV (.csv)</span>
            </DropdownMenu.Item>

            <DropdownMenu.Separator className="my-1 h-px bg-border" />

            <DropdownMenu.Item
              onSelect={handlePDF}
              data-testid={`${testPrefix}-pdf`}
              className="flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-xs sm:text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <FileDown className="h-4 w-4 text-red-500 dark:text-red-400 shrink-0" />
              <div className="leading-tight">
                <div>Normal PDF (.pdf)</div>
                <div className="text-[10px] text-muted-foreground">Standard summary table</div>
              </div>
            </DropdownMenu.Item>

            {onGenerateAccountPDF && (
              <DropdownMenu.Item
                onSelect={handleAccountPDF}
                data-testid={`${testPrefix}-account-pdf`}
                className="flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-xs sm:text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <FileStack className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
                <div className="leading-tight">
                  <div>Account PDF (.pdf)</div>
                  <div className="text-[10px] text-muted-foreground">With job-wise item breakdown</div>
                </div>
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {/* PDF Ready — Preview, Download & WhatsApp Share Dialog */}
      <Dialog open={Boolean(pdfResult)} onOpenChange={open => { if (!open) setPdfResult(null) }}>
        <DialogContent className="sm:max-w-3xl w-[95vw]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
              <span>{activeReportTitle} Ready</span>
              <Badge variant="outline" className="text-xs font-normal">{reportBadgeLabel}</Badge>
              {pdfResult?.kind === 'account' && (
                <Badge variant="secondary" className="text-xs font-normal">Account PDF</Badge>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {shareMeta.vehicleName}{shareMeta.vehicleReg ? ` (${shareMeta.vehicleReg})` : ''} · {shareMeta.periodLabel || 'All Time'}
              {pdfResult ? ` · ${pdfResult.pageCount} ${pdfResult.pageCount === 1 ? 'page' : 'pages'} · ${sizeKb} KB` : ''}
            </DialogDescription>
          </DialogHeader>

          {pdfResult && (
            <div className="space-y-3">
              {/* File Info Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                <span className="font-mono text-foreground truncate">{pdfResult.filename}</span>
                <a
                  href={pdfResult.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline shrink-0"
                >
                  Open in new tab <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {/* Inline PDF Preview (Desktop / Tablet) */}
              <div className="hidden sm:block rounded-lg border overflow-hidden bg-muted/20 h-[360px]">
                <iframe
                  src={pdfResult.url}
                  title={pdfResult.filename}
                  className="w-full h-full border-0"
                />
              </div>

              {/* Honest WhatsApp Fallback Explanation when native file sharing is unavailable */}
              {!nativeShareSupported && (
                <div className="flex items-start gap-2 rounded-lg border border-blue-500/20 bg-blue-500/10 px-3 py-2 text-xs text-muted-foreground">
                  <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                  <p>
                    Your current browser does not support attaching PDF files directly into WhatsApp.
                    Clicking <strong className="text-foreground">Download &amp; Open WhatsApp</strong> will save the PDF to your device and open WhatsApp with a prefilled summary — please attach the downloaded PDF manually in WhatsApp.
                  </p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPdfResult(null)}
              className="w-full sm:w-auto"
            >
              Close
            </Button>

            <Button
              type="button"
              variant="outline"
              data-testid={`${testPrefix}-pdf-download`}
              onClick={() => {
                if (!pdfResult) return
                downloadGeneratedPdf(pdfResult.blob, pdfResult.filename)
                toast.success(`Downloaded ${pdfResult.filename}`)
              }}
              className="w-full sm:w-auto gap-1.5"
            >
              <Download className="h-4 w-4" />
              Download PDF
            </Button>

            {nativeShareSupported ? (
              <Button
                type="button"
                data-testid={`${testPrefix}-pdf-share`}
                onClick={handleNativeShare}
                disabled={sharing}
                className="w-full sm:w-auto gap-1.5 bg-green-600 hover:bg-green-700 text-white"
              >
                {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
                Share PDF / WhatsApp
              </Button>
            ) : (
              <Button
                type="button"
                data-testid={`${testPrefix}-pdf-whatsapp-fallback`}
                onClick={handleWhatsAppFallback}
                className="w-full sm:w-auto gap-1.5 bg-green-600 hover:bg-green-700 text-white"
              >
                <MessageCircle className="h-4 w-4" />
                Download &amp; Open WhatsApp
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
