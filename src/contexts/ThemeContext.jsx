import React, { createContext, useContext, useState, useEffect } from 'react'

const ThemeContext = createContext(null)

const STORAGE_KEY = 'borwell_theme'

// Apply theme to <html> element immediately (called synchronously)
function applyTheme(theme) {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark')
  } else {
    document.documentElement.classList.remove('dark')
  }
}

// Read & apply theme before first render to avoid flash
const initialTheme = (() => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'dark' || stored === 'light') {
      applyTheme(stored)
      return stored
    }
  } catch {}
  return 'light'
})()

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(initialTheme)

  function setTheme(newTheme) {
    setThemeState(newTheme)
    applyTheme(newTheme)
    try { localStorage.setItem(STORAGE_KEY, newTheme) } catch {}
  }

  // Ensure the class is applied even after hydration
  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
