'use client'

import { useState } from 'react'
import { Printer, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { FormCard } from '@/components/ui/form-card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useConfirm } from '@/components/ui/GenericModal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { LoadError } from '@/components/LoadError'
import { optionLabel, PREPARATION_METHODS } from '@/config/orderOptions'
import { usePrintSample, useSamples, useStickerPrinter, useTakeSample, useUndoSample } from '@/hooks/queries'
import { errorText } from '@/i18n/dictionaries'
import { useTranslation } from '@/i18n/LanguageProvider'
import type { RoastAppSample } from '@/types/roastApp'
import { SAMPLE_PREFIX } from '@/utils/picking'

interface SampleFormProps {
  containers: { code: string; label: string; grams: number }[]
  /** The container being worked on, if any. */
  initialContainer?: string
  onClose: () => void
}

/** Take samples out of a container, and print or undo the latest ones. */
export function SampleForm({ containers, initialContainer, onClose }: SampleFormProps) {
  const { t } = useTranslation()
  const { data: samples, isError, refetch } = useSamples()
  const take = useTakeSample()
  // Kept until it goes through, so that trying again never deducts twice.
  const [id, setId] = useState(newId)
  const [container, setContainer] = useState(initialContainer ?? '')
  const [grams, setGrams] = useState('')
  const [bags, setBags] = useState('1')
  const [grind, setGrind] = useState('Whole Bean')

  const size = Number(grams)
  const count = Number(bags)
  const fits = size > 0 && Number.isInteger(count) && count > 0 &&
    size * count <= (containers.find((c) => c.code === container)?.grams ?? 0)

  const submit = () =>
    take.mutate({ id, container, bags: count, grams: size, grind }, {
      onSuccess: () => {
        // It shows up in the list below, ready to print.
        setId(newId())
        setGrams('')
        setBags('1')
      },
      onError: (err) => toast.error(errorText(t, err instanceof TypeError ? new Error('pick_no_answer') : err, 'pick_failed')),
    })

  return (
    <FormCard
      title={t('sample_title')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>{t('order_close')}</Button>
          <Button disabled={!fits || take.isPending} onClick={submit} className="bg-coffee-fruit text-white hover:bg-warm-roast">
            {take.isPending ? t('loading') : t('sample_take')}
          </Button>
        </>
      }
    >
      <div className="space-y-1">
        <Label htmlFor="sample-container">{t('sample_container')}</Label>
        <Select value={container || null} onValueChange={(code) => setContainer(code ?? '')}>
          <SelectTrigger id="sample-container" className="w-full border-warm-roast/30">
            <SelectValue placeholder={t('box_choose')}>
              {(code: string | null) => containers.find((c) => c.code === code)?.label ?? t('box_choose')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {containers.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="sample-grams">{t('sample_grams')}</Label>
          <Input id="sample-grams" type="number" inputMode="decimal" min={0} step="any" value={grams} onChange={(e) => setGrams(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="sample-bags">{t('sample_count')}</Label>
          <Input id="sample-bags" type="number" inputMode="numeric" min={1} step={1} value={bags} onChange={(e) => setBags(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="sample-grind">{t('order_form_preparation')}</Label>
        <Select value={grind} onValueChange={(value) => value && setGrind(value)}>
          <SelectTrigger id="sample-grind" className="w-full border-warm-roast/30">
            <SelectValue>{(value: string) => optionLabel(PREPARATION_METHODS, value, t)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {PREPARATION_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{t(m.labelKey)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {isError && <LoadError onRetry={() => refetch()} />}
      {samples && samples.length > 0 && (
        <div className="space-y-3 border-t border-warm-roast/10 pt-4">
          <h3 className="font-heading text-base text-expresso">{t('sample_recent')}</h3>
          {samples.map((sample) => <TakenSample key={sample.partId} sample={sample} />)}
        </div>
      )}
    </FormCard>
  )
}

const newId = () => `${SAMPLE_PREFIX}${crypto.randomUUID()}`

function TakenSample({ sample }: { sample: RoastAppSample }) {
  const { t } = useTranslation()
  const { data: printer } = useStickerPrinter()
  const print = usePrintSample()
  const undo = useUndoSample()
  const { confirm, confirmDialog } = useConfirm()

  return (
    <div className="space-y-2 rounded-xl border border-warm-roast/10 bg-warm-roast/5 p-3 text-sm text-expresso">
      <div className="flex justify-between gap-2">
        <span className="font-bold">{sample.bags} × {Math.round(sample.grams / sample.bags)} g · {sample.coffee ?? '—'}</span>
        <span className="shrink-0 text-xs text-expresso/60">{sample.container} · {new Date(sample.date).toLocaleDateString()}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={print.isPending || printer?.ready === false}
          // The printer can't tell which roll it has.
          onClick={() => confirm({
            title: t('sample_print').replace('{count}', String(sample.bags)),
            message: t('sample_roll'),
            confirmText: t('sample_roll_ready'),
            cancelText: t('cancel'),
            onConfirm: () => print.mutate({ id: sample.id, partId: sample.partId, copies: sample.bags }, {
              onSuccess: () => toast.success(t('print_sent')),
              onError: (err) => toast.error(errorText(t, err instanceof TypeError ? new Error('print_no_answer') : err, 'print_failed')),
            }),
          })}
          className="gap-2 bg-warm-roast text-white hover:bg-coffee-fruit max-md:min-h-11"
        >
          <Printer className="h-4 w-4" />
          {t('sample_print').replace('{count}', String(sample.bags))}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={undo.isPending}
          onClick={() => confirm({
            title: t('sample_undo'),
            message: t('sample_undo_confirm'),
            confirmText: t('sample_undo'),
            cancelText: t('cancel'),
            onConfirm: () => undo.mutate({ id: sample.id }, {
              onSuccess: () => toast.success(t('sample_undone')),
              onError: (err) => toast.error(errorText(t, err, 'pick_failed')),
            }),
          })}
          className="gap-2 max-md:min-h-11"
        >
          <Undo2 className="h-4 w-4" />
          {t('sample_undo')}
        </Button>
      </div>
      {printer?.ready === false && <p className="text-xs text-coffee-fruit">{t('sample_printer_off')}</p>}
      {confirmDialog}
    </div>
  )
}
