import React, { useState, useMemo, useRef, useEffect, useId } from 'react'
import { Input } from '@/components/ui/input'
import { MapPin, Plus, Check, Loader2 } from 'lucide-react'
import {
  cleanVillageName,
  normalizeVillageKey,
  filterVillageSuggestions,
  resolveCanonicalVillage,
} from '@/lib/villages'
import { cn } from '@/lib/utils'

function HighlightedVillage({ name, query }) {
  const q = cleanVillageName(query)
  if (!q) return <span>{name}</span>
  const lowerName = name.toLowerCase()
  const lowerQ = q.toLowerCase()
  const idx = lowerName.indexOf(lowerQ)
  if (idx === -1) return <span>{name}</span>
  return (
    <span>
      {name.slice(0, idx)}
      <strong className="font-semibold text-foreground">{name.slice(idx, idx + q.length)}</strong>
      {name.slice(idx + q.length)}
    </span>
  )
}

/**
 * Smart Village / Area searchable autocomplete input.
 * - Filters registered villages dynamically as the user types (prefix-first).
 * - Prevents duplicate entries via case-insensitive, whitespace-trimmed matching.
 * - Allows entering brand-new villages seamlessly (auto-registered on save).
 * - Supports mouse, keyboard (ArrowUp/ArrowDown/Enter/Escape/Tab), and mobile touch.
 */
export default function VillageAutocomplete({
  value = '',
  onChange,
  villages = [],
  isLoading = false,
  placeholder = 'Village or area',
  className = '',
  id,
  disabled = false,
}) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const containerRef = useRef(null)
  const listRef = useRef(null)
  const listboxId = useId()

  const inputValue = value ?? ''
  const cleanedInput = cleanVillageName(inputValue)
  const normalizedInput = normalizeVillageKey(inputValue)

  const suggestions = useMemo(
    () => filterVillageSuggestions(inputValue, villages),
    [inputValue, villages]
  )

  const canonical = useMemo(
    () => resolveCanonicalVillage(inputValue, villages),
    [inputValue, villages]
  )

  // Close when clicking/tapping outside the component
  useEffect(() => {
    if (!open) return
    function handleOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
        setActiveIndex(-1)
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    return () => document.removeEventListener('pointerdown', handleOutside)
  }, [open])

  // Reset highlighted index when filtered list changes
  useEffect(() => {
    if (!open) {
      setActiveIndex(-1)
      return
    }
    setActiveIndex(suggestions.length > 0 && normalizedInput ? 0 : -1)
  }, [normalizedInput, suggestions.length, open])

  // Keep keyboard-highlighted item scrolled into view
  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return
    const el = listRef.current.querySelector(`[data-village-idx="${activeIndex}"]`)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIndex, open])

  function handleSelect(villageName) {
    onChange?.(villageName)
    setOpen(false)
    setActiveIndex(-1)
  }

  function handleInputChange(e) {
    onChange?.(e.target.value)
    if (!open) setOpen(true)
  }

  function handleKeyDown(e) {
    if (disabled) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        if (suggestions.length > 0) setActiveIndex(0)
      } else if (suggestions.length > 0) {
        setActiveIndex(prev => (prev + 1) % suggestions.length)
      }
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        if (suggestions.length > 0) setActiveIndex(suggestions.length - 1)
      } else if (suggestions.length > 0) {
        setActiveIndex(prev => (prev <= 0 ? suggestions.length - 1 : prev - 1))
      }
      return
    }

    if (e.key === 'Enter' && open) {
      if (activeIndex >= 0 && activeIndex < suggestions.length) {
        e.preventDefault()
        handleSelect(suggestions[activeIndex])
      } else if (cleanedInput) {
        e.preventDefault()
        handleSelect(canonical.name)
      }
      return
    }

    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setActiveIndex(-1)
      return
    }

    if (e.key === 'Tab') {
      setOpen(false)
      setActiveIndex(-1)
    }
  }

  const showNewVillageAction = Boolean(cleanedInput) && !canonical.isExisting
  const showDropdown = open && !disabled && (
    isLoading ||
    suggestions.length > 0 ||
    showNewVillageAction
  )

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <Input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          showDropdown && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        value={inputValue}
        onChange={handleInputChange}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        disabled={disabled}
      />

      {showDropdown && (
        <div
          id={listboxId}
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1 bg-background border border-border rounded-md shadow-lg max-h-52 overflow-y-auto overscroll-contain"
        >
          {isLoading && villages.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>Loading registered villages…</span>
            </div>
          ) : (
            <>
              {suggestions.length > 0 && (
                <ul className="py-1">
                  {suggestions.map((v, idx) => {
                    const isExact = normalizedInput && v.toLowerCase() === normalizedInput
                    const isActive = idx === activeIndex
                    return (
                      <li
                        key={v}
                        id={`${listboxId}-opt-${idx}`}
                        role="option"
                        aria-selected={isActive || isExact}
                        data-village-idx={idx}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onMouseDown={(e) => {
                          // Prevent input blur on desktop click; touch relies on normal click so scrolling works
                          e.preventDefault()
                        }}
                        onClick={() => handleSelect(v)}
                        className={cn(
                          'px-3 py-2 text-sm cursor-pointer flex items-center justify-between gap-2 select-none transition-colors',
                          isActive ? 'bg-muted text-foreground' : 'hover:bg-muted/60 text-foreground/90'
                        )}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate">
                            <HighlightedVillage name={v} query={cleanedInput} />
                          </span>
                        </span>
                        {isExact && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-green-600 dark:text-green-400 font-medium shrink-0">
                            <Check className="h-3 w-3" />
                            Registered
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}

              {suggestions.length === 0 && showNewVillageAction && (
                <div className="p-2 space-y-1">
                  <p className="px-2 pt-0.5 text-[11px] text-muted-foreground">
                    No matching registered village found.
                  </p>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(cleanedInput)}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400 font-medium"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Use &ldquo;{cleanedInput}&rdquo; — will register automatically on save
                    </span>
                  </button>
                </div>
              )}

              {suggestions.length > 0 && showNewVillageAction && (
                <div className="border-t px-3 py-1.5 bg-muted/20 text-[11px] text-muted-foreground flex items-center gap-1.5">
                  <Plus className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">
                    New village? Save booking to register &ldquo;{cleanedInput}&rdquo;
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
