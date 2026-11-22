import React, { useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'
import kushwahaLogo from '@/assets/kushwaha-logo.png'

export default function LoginPage() {
  const { signIn } = useAuth()
  const { lang } = useLang()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    try {
      await signIn(email, password)
      toast.success(t('welcome_back', lang))
    } catch (err) {
      toast.error(err.message || 'Login failed. Please check your credentials.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Logo */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-white rounded-2xl shadow-lg p-1">
            <img src={kushwahaLogo} alt="Kushwaha Borwell" className="w-full h-full object-contain rounded-xl" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Kushwaha Borwell</h1>
          <p className="text-gray-500">Borewell Drilling Management System</p>
        </div>

        <Card className="shadow-xl">
          <CardHeader>
            <CardTitle>{t('sign_in', lang)}</CardTitle>
            <CardDescription>{t('sign_in_subtitle', lang)}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">{t('email', lang)}</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">{t('password', lang)}</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {loading ? (lang === 'hi' ? 'साइन इन हो रहा है...' : lang === 'hl' ? 'Sign in ho raha hai...' : 'Signing in...') : t('sign_in', lang)}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-center space-y-1">
          <p className="text-xs font-semibold text-blue-700">🧪 Demo Mode — Use these credentials:</p>
          <p className="text-xs text-blue-600 font-mono">admin@borwell.com</p>
          <p className="text-xs text-blue-600 font-mono">demo1234</p>
        </div>
      </div>
    </div>
  )
}
