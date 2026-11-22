import React, { createContext, useContext, useState } from 'react'

const KEY = 'borwell_nav_layout'
const Ctx = createContext({ layout: 'sidebar', setLayout: () => {} })

export function NavLayoutProvider({ children }) {
  const [layout, setLayoutState] = useState(() => localStorage.getItem(KEY) || 'sidebar')

  function setLayout(val) {
    localStorage.setItem(KEY, val)
    setLayoutState(val)
  }

  return <Ctx.Provider value={{ layout, setLayout }}>{children}</Ctx.Provider>
}

export const useNavLayout = () => useContext(Ctx)

