import type { ReactNode } from 'react'
import Image from 'next/image'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/** Logo + card shell shared by the signed-out password pages; matches the login screen. */
export function AuthCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="relative w-full max-w-md mx-auto z-10 px-4">
      <div className="flex flex-col items-center justify-center mb-8 gap-2">
        <div className="bg-card/90 p-3 rounded-2xl shadow-xl border border-warm-roast/10">
          <Image src="/favicon.svg" alt="Dos Tazas" width={48} height={48} />
        </div>
        <h2 className="font-heading text-4xl text-expresso tracking-tight mt-2">Dos Tazas</h2>
      </div>
      <Card className="shadow-2xl border-warm-roast/10 bg-card/70 backdrop-blur-md rounded-3xl overflow-hidden">
        <CardHeader className="space-y-1.5 text-center pb-4 pt-6">
          <CardTitle className="text-xl font-bold text-expresso">{title}</CardTitle>
          {description && <CardDescription className="text-expresso/60 text-sm">{description}</CardDescription>}
        </CardHeader>
        <CardContent className="pb-8">{children}</CardContent>
      </Card>
    </div>
  )
}
