'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Mail, MailCheck } from 'lucide-react'
import { AuthCard } from '@/components/AuthCard'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { requestPasswordReset } from '@/actions/auth'
import { useTranslation } from '@/i18n/LanguageProvider'

export default function ForgotPasswordPage() {
  const { t } = useTranslation()
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')

  async function handleSubmit(formData: FormData) {
    setStatus('sending')
    try {
      await requestPasswordReset(formData)
      setStatus('sent')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <AuthCard title={t('auth_forgot_title')} description={status === 'sent' ? undefined : t('auth_forgot_desc')}>
      {status === 'sent' ? (
        <div role="status" className="flex flex-col items-center gap-3 text-center text-sm font-medium text-expresso">
          <MailCheck className="h-8 w-8 text-warm-roast" />
          <p>{t('auth_forgot_sent')}</p>
        </div>
      ) : (
        <form action={handleSubmit} className="space-y-4">
          {status === 'failed' && (
            <p role="alert" className="bg-destructive/10 text-destructive p-3.5 rounded-2xl text-sm border border-destructive/20 font-medium">
              {t('auth_forgot_failed')}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="email" className="text-expresso text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 pl-1">
              <Mail className="h-3.5 w-3.5 text-warm-roast" />
              {t('auth_email')}
            </Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="border-warm-roast/20 bg-background/60 focus:bg-background focus-visible:ring-coffee-fruit rounded-2xl h-11 pl-4 text-expresso"
            />
          </div>
          <Button
            type="submit"
            disabled={status === 'sending'}
            className="w-full bg-warm-roast hover:bg-coffee-fruit text-white font-bold rounded-2xl h-11"
          >
            {status === 'sending' ? t('auth_forgot_sending') : t('auth_forgot_submit')}
          </Button>
        </form>
      )}
      <Link href="/login" className="block text-center text-sm font-medium text-warm-roast hover:text-coffee-fruit transition-colors mt-3 py-2">
        {t('auth_back_to_login')}
      </Link>
    </AuthCard>
  )
}
