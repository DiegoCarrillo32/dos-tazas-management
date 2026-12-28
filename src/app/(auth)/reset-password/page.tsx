'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'
import { CircleCheck, KeyRound } from 'lucide-react'
import { AuthCard } from '@/components/AuthCard'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useTranslation } from '@/i18n/LanguageProvider'
import type { DictionaryKey } from '@/i18n/dictionaries'

const linkClass =
  'flex items-center justify-center w-full bg-warm-roast hover:bg-coffee-fruit text-white text-sm font-bold rounded-2xl h-11 mt-5 transition-colors'

export default function ResetPasswordPage() {
  const { t } = useTranslation()
  // Kept in memory only: the session from the email link is used to change the
  // password and never becomes the browser's signed-in session, or the reverse.
  const [supabase] = useState(() =>
    createClient(typeof window === 'undefined' ? 'http://localhost' : window.location.origin, 'stub', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  )
  const [status, setStatus] = useState<'checking' | 'invalid' | 'ready' | 'saving' | 'done'>('checking')
  const [error, setError] = useState<DictionaryKey | null>(null)

  useEffect(() => {
    async function openLink() {
      const params = new URLSearchParams(window.location.hash.slice(1))
      const access_token = params.get('access_token')
      const refresh_token = params.get('refresh_token')
      if (params.get('type') !== 'recovery' || !access_token || !refresh_token) {
        setStatus('invalid')
        return
      }
      const { error } = await supabase.auth.setSession({ access_token, refresh_token })
      // Don't leave the tokens in the address bar or history.
      window.history.replaceState(null, '', window.location.pathname)
      setStatus(error ? 'invalid' : 'ready')
    }
    openLink()
  }, [supabase])

  async function handleSubmit(formData: FormData) {
    const password = formData.get('password') as string
    if (password !== formData.get('confirm')) {
      setError('auth_reset_mismatch')
      return
    }

    setStatus('saving')
    setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setError(
        error.code === 'same_password' ? 'auth_reset_same'
        : error.code === 'weak_password' ? 'auth_reset_weak'
        : 'auth_reset_failed'
      )
      setStatus('ready')
      return
    }
    await supabase.auth.signOut({ scope: 'local' })
    setStatus('done')
  }

  if (status === 'checking') {
    return (
      <AuthCard title={t('auth_reset_title')}>
        <p role="status" className="text-center text-sm text-expresso/60">{t('loading')}</p>
      </AuthCard>
    )
  }

  if (status === 'invalid') {
    return (
      <AuthCard title={t('auth_reset_title')}>
        <p role="alert" className="text-center text-sm font-medium text-expresso">{t('auth_reset_invalid')}</p>
        <Link href="/forgot-password" className={linkClass}>{t('auth_reset_new_link')}</Link>
      </AuthCard>
    )
  }

  if (status === 'done') {
    return (
      <AuthCard title={t('auth_reset_title')}>
        <div role="status" className="flex flex-col items-center gap-3 text-center text-sm font-medium text-expresso">
          <CircleCheck className="h-8 w-8 text-warm-roast" />
          <p>{t('auth_reset_done')}</p>
        </div>
        <Link href="/login" className={linkClass}>{t('auth_reset_sign_in')}</Link>
      </AuthCard>
    )
  }

  return (
    <AuthCard title={t('auth_reset_title')} description={t('auth_reset_desc')}>
      {/* onSubmit, not action: an action would clear both fields after an error */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          handleSubmit(new FormData(e.currentTarget))
        }}
        className="space-y-4"
      >
        {error && (
          <p role="alert" className="bg-destructive/10 text-destructive p-3.5 rounded-2xl text-sm border border-destructive/20 font-medium">
            {t(error)}
          </p>
        )}
        {(['password', 'confirm'] as const).map((name) => (
          <div key={name} className="space-y-2">
            <Label htmlFor={name} className="text-expresso text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 pl-1">
              <KeyRound className="h-3.5 w-3.5 text-warm-roast" />
              {t(name === 'password' ? 'auth_reset_new' : 'auth_reset_confirm')}
            </Label>
            <Input
              id={name}
              name={name}
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="border-warm-roast/20 bg-background/60 focus:bg-background focus-visible:ring-coffee-fruit rounded-2xl h-11 pl-4 text-expresso"
            />
          </div>
        ))}
        <Button
          type="submit"
          disabled={status === 'saving'}
          className="w-full bg-warm-roast hover:bg-coffee-fruit text-white font-bold rounded-2xl h-11"
        >
          {status === 'saving' ? t('auth_reset_saving') : t('auth_reset_submit')}
        </Button>
      </form>
    </AuthCard>
  )
}
