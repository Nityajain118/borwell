export const JOB_STATUS = {
  pending:          { label: 'Pending',          color: 'warning'     },
  vehicle_assigned: { label: 'Vehicle Assigned', color: 'secondary'   },
  dispatched:       { label: 'Dispatched',        color: 'default'     },
  in_progress:      { label: 'In Progress',       color: 'default'     },
  completed:        { label: 'Completed',         color: 'success'     },
  cancelled:        { label: 'Cancelled',         color: 'destructive' },
}

export const BILLING_STATUS = {
  not_billed:        { label: 'Not Billed',        color: 'outline'     },
  invoice_generated: { label: 'Invoice Generated', color: 'default'     },
}

export const INVOICE_STATUS = {
  unpaid:          { label: 'Unpaid',         color: 'destructive' },
  partially_paid:  { label: 'Partially Paid', color: 'warning'     },
  paid:            { label: 'Paid',           color: 'success'     },
}

export const PAYMENT_MODES = [
  { value: 'cash',          label: 'Cash'          },
  { value: 'upi',           label: 'UPI'           },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'cheque',        label: 'Cheque'        },
  { value: 'other',         label: 'Other'         },
]

export const BUSINESS_NAME = 'Borwell Drilling Services'

// Job statuses in lifecycle order
export const JOB_STATUS_ORDER = [
  'pending',
  'vehicle_assigned',
  'dispatched',
  'in_progress',
  'completed',
  'cancelled',
]
