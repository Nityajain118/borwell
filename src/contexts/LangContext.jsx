import React, { createContext, useContext, useState, useEffect } from 'react'
import { setCurrentLang } from '@/lib/i18n'

const KEY = 'borwell_lang'
const Ctx = createContext({ lang: 'en', setLang: () => {} })

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem(KEY) || 'en')

  function setLang(val) {
    localStorage.setItem(KEY, val)
    setCurrentLang(val)
    setLangState(val)
  }

  useEffect(() => { setCurrentLang(lang) }, [lang])

  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>
}

export const useLang = () => useContext(Ctx)
