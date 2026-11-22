import React from 'react'
import { Button } from '@/components/ui/button'

export default function EmptyState({ icon: Icon, title, description, action, actionLabel }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      {Icon && <Icon className="h-12 w-12 text-muted-foreground/40 mb-4" />}
      <h3 className="text-lg font-semibold mb-1">{title}</h3>
      {description && <p className="text-muted-foreground text-sm mb-4 max-w-sm">{description}</p>}
      {action && <Button onClick={action}>{actionLabel}</Button>}
    </div>
  )
}
