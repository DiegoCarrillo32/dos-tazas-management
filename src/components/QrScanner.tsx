'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n/LanguageProvider'

/** The phone's camera, reading QR codes until it is taken off the screen. */
export function QrScanner({ onRead }: { onRead: (text: string) => void }) {
  const { t } = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const read = useRef(onRead)
  const [failed, setFailed] = useState(false)

  useEffect(() => { read.current = onRead })

  useEffect(() => {
    let stop: (() => void) | undefined
    let closed = false
    // Loaded here only: nobody else needs the decoder.
    import('qr-scanner').then(async ({ default: Scanner }) => {
      if (closed || !video.current) return
      const scanner = new Scanner(video.current, (result) => read.current(result.data), {
        preferredCamera: 'environment',
        highlightScanRegion: true,
      })
      stop = () => scanner.destroy()
      await scanner.start()
    }).catch(() => { if (!closed) setFailed(true) })
    return () => {
      closed = true
      stop?.()
    }
  }, [])

  if (failed) return <p className="text-sm text-coffee-fruit">{t('box_camera_failed')}</p>
  return <video ref={video} className="aspect-square w-full rounded-xl bg-expresso/10 object-cover" muted playsInline />
}
