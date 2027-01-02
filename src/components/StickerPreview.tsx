'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { LoadError } from '@/components/LoadError'
import { useConfirm } from '@/components/ui/GenericModal'
import { Skeleton } from '@/components/ui/skeleton'
import { useStickerPrinter } from '@/hooks/queries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { cn } from '@/lib/utils'
import type { StickerColor } from '@/utils/stickerColor'
import type { StickerRoll } from '@/types/roastApp'

const SIZES = {
  vertical: { width: 609, height: 812, className: 'max-w-56' },
  horizontal: { width: 812, height: 609, className: 'max-w-80' },
  circulo: { width: 406, height: 406, className: 'max-w-48' },
}

/** The sticker as the roasting app will print it. It only exists once the bag is packed. */
export function StickerPreview({ pedidoId, partId, shape, color = {} }: {
  pedidoId: string
  partId: number
  shape: keyof typeof SIZES
  /** Written by hand and not printed yet. */
  color?: StickerColor
}) {
  const { t } = useTranslation()
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const written = new URLSearchParams(Object.entries(color).flatMap(([name, value]) => (value ? [[name, String(value)]] : []))).toString()
  const [shown, setShown] = useState(written)
  // Waits for the typing to stop: each change draws it again.
  useEffect(() => {
    const timer = setTimeout(() => setShown(written), 500)
    return () => clearTimeout(timer)
  }, [written])
  const src = `/api/roast-app/sticker?pedido=${pedidoId}&part=${partId}&shape=${shape}&attempt=${attempt}${shown && `&${shown}`}`
  const { className, ...size } = SIZES[shape]

  if (failed === src) return <LoadError onRetry={() => setAttempt(attempt + 1)} />
  return (
    <div className={cn('relative mx-auto w-full', className)}>
      {loaded !== src && <Skeleton className="absolute inset-0 rounded-lg" />}
      <Image
        key={src}
        src={src}
        alt={t('print_preview')}
        {...size}
        unoptimized
        onLoad={() => setLoaded(src)}
        onError={() => setFailed(src)}
        className={cn('h-auto w-full border border-warm-roast/20 bg-white', shape === 'circulo' ? 'rounded-full' : 'rounded-lg', loaded !== src && 'opacity-0')}
      />
    </div>
  )
}

/** Ask for the right roll before printing, unless the last sticker came out on it. Render `rollDialog` once. */
export function useRoll() {
  const { t } = useTranslation()
  const { refetch } = useStickerPrinter()
  const { confirm, confirmDialog } = useConfirm()

  const withRoll = async (roll: StickerRoll, print: () => void) => {
    const { data } = await refetch()
    if (data?.lastRoll === roll) return print()
    confirm({
      title: t('roll_title'),
      message: t(roll === '2x2' ? 'roll_round' : 'roll_bags'),
      confirmText: t('roll_ready'),
      cancelText: t('cancel'),
      onConfirm: print,
    })
  }
  return { withRoll, rollDialog: confirmDialog }
}
