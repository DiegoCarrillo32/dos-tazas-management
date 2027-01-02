'use client'

import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslation } from '@/i18n/LanguageProvider'
import type { OrderPicking } from '@/types/roastApp'
import { readColor, STICKER_LEVELS, type ColorEdit, type PrintedColor, type StickerColor } from '@/utils/stickerColor'

const SOURCES = { batch: 'sticker_from_batch', perfil: 'sticker_from_profile', a_mano: 'sticker_by_hand' } as const

/**
 * Roast level and Agtron written by hand, kept until printing, which saves them.
 * By container: all the bags filled from one hold the same coffee.
 */
export function useStickerColors() {
  const [edits, setEdits] = useState<Record<string, ColorEdit>>({})
  return {
    edits,
    setEdit: (container: string, edit: ColorEdit) => setEdits((prev) => ({ ...prev, [container]: edit })),
    /** False while an Agtron is mistyped. */
    valid: Object.values(edits).every(readColor),
    colorsFor: (picking: OrderPicking): Record<string, StickerColor> => Object.fromEntries(
      picking.salidas.flatMap((part) => {
        const color = edits[part.envase] && readColor(edits[part.envase])
        return color ? [[part.id, color]] : []
      })
    ),
  }
}

export type StickerColors = ReturnType<typeof useStickerColors>

interface StickerColorFieldsProps {
  container: string
  /** What it says now; undefined until it is known. */
  current: PrintedColor | undefined
  edit: ColorEdit | undefined
  onChange: (edit: ColorEdit) => void
}

export function StickerColorFields({ container, current, edit = {}, onChange }: StickerColorFieldsProps) {
  const { t } = useTranslation()
  const id = useId()
  const edited = Boolean(edit.level || edit.agtron)
  // With only the Agtron written, the roasting app works out the level, unless one was saved.
  const automatic = !edit.level && Boolean(edit.agtron) && current?.source !== 'a_mano'

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}-level`}>{t('sticker_level')}</Label>
          <Select value={edit.level ?? null} onValueChange={(level) => onChange({ ...edit, level: level ?? undefined })}>
            <SelectTrigger id={`${id}-level`} className="w-full border-warm-roast/30">
              <SelectValue>
                {(level: string | null) => level ?? (automatic ? t('sticker_level_auto') : current?.level ?? '—')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {STICKER_LEVELS.map((level) => <SelectItem key={level} value={level}>{level}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-agtron`}>Agtron</Label>
          <Input
            id={`${id}-agtron`}
            type="number"
            inputMode="decimal"
            min={1}
            max={150}
            step="any"
            placeholder={current?.agtron?.toString() ?? '—'}
            value={edit.agtron ?? ''}
            aria-invalid={!readColor(edit)}
            onChange={(e) => onChange({ ...edit, agtron: e.target.value })}
          />
        </div>
      </div>
      {!readColor(edit)
        ? <p role="alert" className="text-xs text-coffee-fruit">{t('sticker_agtron_range')}</p>
        : (edited || current) && (
          <p className="text-xs text-expresso/60">
            {edited
              ? t('sticker_color_edited').replace('{container}', container)
              : t(current?.source ? SOURCES[current.source] : 'sticker_color_missing')}
          </p>
        )}
    </div>
  )
}
