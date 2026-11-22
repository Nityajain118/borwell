import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import App from './App.jsx'
import { AuthProvider } from './contexts/AuthContext.jsx'
import { NavLayoutProvider } from './contexts/NavLayoutContext.jsx'
import { LangProvider } from './contexts/LangContext.jsx'
import { ThemeProvider } from './contexts/ThemeContext.jsx'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 1000 * 30, retry: 1 },
  },
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <LangProvider>
            <NavLayoutProvider>
              <AuthProvider>
                <App />
                <Toaster position="top-right" richColors />
              </AuthProvider>
            </NavLayoutProvider>
          </LangProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
