import React from 'react'
import { Button } from '@/components/ui/button'

export default function PageHeader({ title, description, action, actionLabel, actionIcon: Icon }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground mt-1">{description}</p>}
      </div>
      {action && (
        <Button onClick={action} className="shrink-0">
          {Icon && <Icon className="mr-2 h-4 w-4" />}
          {actionLabel}
        </Button>
      )}
    </div>
  )
}
