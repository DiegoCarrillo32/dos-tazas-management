'use client'

import { useState } from 'react'
import { PackageCheck, Printer, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GenericModal } from '@/components/ui/GenericModal'
import { FormCard } from '@/components/ui/form-card'
import { StickerPreview, useRoll } from '@/components/StickerPreview'
import { StickerColorFields, useStickerColors, type StickerColors } from '@/components/StickerColor'
import { LoadError } from '@/components/LoadError'
import { usePackOrders, usePrintStickers, useRoastAppStock, useStickerColorsOf, useStickerPrinter, useUndoPick } from '@/hooks/queries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { errorText } from '@/i18n/dictionaries'
import { formatKg, formatRoastDates, formatWeight } from '@/lib/format'
import { bagGrams, containersFor, nextPedidoId, partBags, pickedBags, pickedParts, suggestBags } from '@/utils/picking'
import { readColor, type StickerColor } from '@/utils/stickerColor'
import type { OrderWithCustomer } from '@/types'
import type { OrderPicking, RoastAppContainer } from '@/types/roastApp'

/** What was packed of a line, each time with its stickers and undo, and the button for what's left. Nothing when picking is off. */
export function OrderPickingSection({ order, onPick }: {
  order: OrderWithCustomer
  onPick: () => void
}) {
  const { t } = useTranslation()
  const { data, isError, refetch } = useRoastAppStock()

  if (isError) return <LoadError onRetry={() => refetch()} />
  if (!data?.enabled || !data.picking) return null

  return (
    <>
      {pickedParts(order).map((part) => <PickedPart key={part.pedido_id} order={order} part={part} />)}
      {order.fulfillment_status === 'pending' && (
        <Button
          onClick={onPick}
          className="w-full min-h-11 bg-warm-roast hover:bg-coffee-fruit text-white gap-2 rounded-full font-bold"
        >
          <PackageCheck className="h-5 w-5" />
          {t(order.picking ? 'pick_rest' : 'order_next_pick')}
        </Button>
      )}
    </>
  )
}

function PickedPart({ order, part }: { order: OrderWithCustomer; part: OrderPicking }) {
  const { t } = useTranslation()
  const undo = useUndoPick()
  const { shapeFor, setShape } = useStickerShapes()
  const colors = useStickerColors()
  const grams = bagGrams(order)
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="bg-card rounded-lg p-4 border border-border space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-heading text-base text-expresso flex items-center gap-2">
          <PackageCheck className="h-4 w-4 text-coffee-fruit" />
          {t('pick_done')}
        </h3>
        <span className="text-xs text-expresso/60">{new Date(part.fecha).toLocaleString()}</span>
      </div>
      {part.salidas.map((out) => (
        <div key={out.id} className="text-sm text-expresso">
          <div className="flex justify-between gap-2">
            <span className="font-bold">{out.envase} · {out.cafe ?? '—'}</span>
            <span className="font-bold shrink-0">{out.gramos} g</span>
          </div>
          <div className="text-xs text-expresso/60">
            {t('roast_app_col_roasted')} {formatRoastDates(out.tostado)}
            {out.batches.length > 0 && ` · ${out.batches.map((b) => b.codigo).join(', ')}`}
          </div>
        </div>
      ))}
      {partBags(part) > 0 && <StickerShape grams={grams} value={shapeFor(grams)} onChange={(shape) => setShape(grams, shape)} />}
      <StickerPrinting order={order} picking={part} shape={shapeFor(grams)} colors={colors} />
      <Button
        variant="outline"
        size="sm"
        disabled={undo.isPending}
        onClick={() => setConfirming(true)}
        className="gap-2 max-md:min-h-11"
      >
        <Undo2 className="h-4 w-4" />
        {t('pick_undo')}
      </Button>
      <GenericModal
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        title={t('pick_undo')}
        confirmText={t('pick_undo')}
        cancelText={t('cancel')}
        confirmVariant="destructive"
        onConfirm={() => undo.mutateAsync({ id: order.id, pedidoId: part.pedido_id }).then(
          () => toast.success(t('pick_undone')),
          (err: Error) => toast.error(errorText(t, err, 'order_update_failed'))
        )}
      >
        <p>{t('pick_undo_confirm')}</p>
      </GenericModal>
    </div>
  )
}

type Shape = 'vertical' | 'horizontal'

/** Bag sizes whose 4x3 sticker goes horizontal unless told otherwise. */
const HORIZONTAL_BAGS = [340, 1000]

/** How the 4x3 sticker goes on each bag size. This device remembers the last one chosen for it. */
export function useStickerShapes() {
  const [saved, setSaved] = useState<Partial<Record<string, Shape>>>(() => {
    try {
      return JSON.parse(localStorage.getItem('sticker-shapes') ?? '{}')
    } catch {
      return {}
    }
  })
  return {
    shapeFor: (grams: number): Shape => saved[grams] ?? (HORIZONTAL_BAGS.includes(grams) ? 'horizontal' : 'vertical'),
    setShape: (grams: number, shape: Shape) => {
      const next = { ...saved, [grams]: shape }
      localStorage.setItem('sticker-shapes', JSON.stringify(next))
      setSaved(next)
    },
  }
}

export function StickerShape({ grams, value, onChange }: { grams: number; value: Shape; onChange: (shape: Shape) => void }) {
  const { t } = useTranslation()
  const label = t('print_shape').replace('{size}', formatWeight(grams))
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <span className="text-sm text-expresso">{label}</span>
      <div className="grid max-w-80 grid-cols-2 gap-2 max-md:max-w-none">
        {(['vertical', 'horizontal'] as const).map((shape) => (
          <Button
            key={shape}
            size="sm"
            variant={value === shape ? 'secondary' : 'outline'}
            aria-pressed={value === shape}
            onClick={() => onChange(shape)}
            className="max-md:min-h-11"
          >
            {t(shape === 'vertical' ? 'print_vertical' : 'print_horizontal')}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** Print the picked bags' stickers: all of them, or one that came out wrong. */
export function StickerPrinting({ order, picking, shape, colors }: {
  order: OrderWithCustomer
  picking: OrderPicking
  shape: Shape
  colors: StickerColors
}) {
  const { t } = useTranslation()
  const { data: printer } = useStickerPrinter()
  const { data: current } = useStickerColorsOf(picking.pedido_id)
  const { isPending, print } = useStickerPrint()
  const { withRoll, rollDialog } = useRoll()
  // A part without bags only topped up another one's.
  const parts = picking.salidas.filter((part) => part.bolsas)
  const total = partBags(picking)
  if (total === 0) return null

  return (
    <div className="space-y-3">
      {parts.map((part) => (
        <div key={part.id} className="space-y-3">
          <StickerPreview
            pedidoId={picking.pedido_id}
            partId={part.id}
            shape={shape}
            color={readColor(colors.edits[part.envase] ?? {}) ?? undefined}
          />
          <StickerColorFields
            container={part.envase}
            current={current?.[part.id]}
            edit={colors.edits[part.envase]}
            onChange={(edit) => colors.setEdit(part.envase, edit)}
          />
        </div>
      ))}
      <p className="text-xs text-expresso/60">{t('print_preview_qr')}</p>
      <Button
        disabled={isPending || !colors.valid}
        onClick={() => withRoll('4x3', () => print({ id: order.id, pedidoId: picking.pedido_id, shape, colors: colors.colorsFor(picking) }))}
        className="w-full min-h-11 bg-warm-roast hover:bg-coffee-fruit text-white gap-2 rounded-full font-bold"
      >
        <Printer className="h-5 w-5" />
        {t('print_all').replace('{count}', String(total))}
      </Button>
      {printer?.ready === false && <p className="text-xs text-coffee-fruit">{t('print_off')}</p>}
      {total > 1 && (
        <div className="flex flex-wrap gap-2">
          {parts.map((part) => (
            <Button
              key={part.id}
              variant="outline"
              size="sm"
              disabled={isPending || !colors.valid}
              onClick={() => withRoll('4x3', () => print({ id: order.id, pedidoId: picking.pedido_id, partId: part.id, shape, colors: colors.colorsFor(picking) }))}
              className="gap-2 max-md:min-h-11"
            >
              <Printer className="h-4 w-4" />
              {t('print_one')}{parts.length > 1 && ` · ${part.envase}`}
            </Button>
          ))}
        </div>
      )}
      {rollDialog}
    </div>
  )
}

/** The toasts outlive the picking form, which closes as soon as it is saved. */
function useStickerPrint() {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = usePrintStickers()
  const print = (input: { id: string; pedidoId: string; partId?: number; shape: Shape; colors?: Record<string, StickerColor> }) =>
    mutateAsync(input).then(
      () => toast.success(t('print_sent')),
      (err: Error) => toast.error(errorText(t, err instanceof TypeError ? new Error('print_no_answer') : err, 'print_failed'))
    )
  return { isPending, print }
}

interface PickOrderFormProps {
  order: OrderWithCustomer
  /** Which of the order's lines this is, e.g. 1/2. */
  step?: string
  onCancel: () => void
  onSuccess: () => void
}

/** Pack an order's lines one after another. Closing halfway keeps what was packed. */
export function PickDeliveryForm({ lines, onClose }: { lines: OrderWithCustomer[]; onClose: () => void }) {
  // Fixed on opening: the list changes as its lines get packed.
  const [pending] = useState(() => lines.filter((l) => l.fulfillment_status === 'pending'))
  const [step, setStep] = useState(0)
  return (
    <PickOrderForm
      key={step}
      order={pending[step]}
      step={pending.length > 1 ? `${step + 1}/${pending.length}` : undefined}
      onCancel={onClose}
      onSuccess={() => (step + 1 < pending.length ? setStep(step + 1) : onClose())}
    />
  )
}

export function PickOrderForm(props: PickOrderFormProps) {
  const { t } = useTranslation()
  const { data, isError, refetch } = useRoastAppStock()
  if (!data?.enabled) {
    return (
      <FormCard title={t('pick_title')} footer={<Button variant="outline" onClick={props.onCancel}>{t('cancel')}</Button>}>
        {isError ? <LoadError onRetry={() => refetch()} /> : <p className="text-sm text-expresso/70">{t('pick_loading')}</p>}
      </FormCard>
    )
  }
  return <PickForm {...props} containers={containersFor(props.order.inventory_id, data.containers, data.lotCoffees)} />
}

function PickForm({ order, step, containers, onCancel, onSuccess }: PickOrderFormProps & { containers: RoastAppContainer[] }) {
  const { t } = useTranslation()
  const pick = usePackOrders()
  const { print } = useStickerPrint()
  const { shapeFor } = useStickerShapes()
  const { data: printer } = useStickerPrinter()
  // Fixed on opening, so that trying again never packs a second time.
  const [pedidoId] = useState(() => nextPedidoId(order))
  const [bagCount] = useState(() => (order.bag_count || 1) - pickedBags(order))
  const [rows, setRows] = useState<Record<string, { bags: string; grams: string }>>(() => {
    const bags = suggestBags(containers, bagCount, bagGrams(order))
    return Object.fromEntries(containers.map((c, i) => [c.codigo, { bags: String(bags[i] || ''), grams: '' }]))
  })

  const parts = Object.entries(rows).map(([container, row]) => ({
    container,
    bags: Number(row.bags) || 0,
    grams: Number(row.grams) || null,
  }))
  const assigned = parts.reduce((sum, p) => sum + p.bags, 0)

  const setRow = (code: string, field: 'bags' | 'grams', value: string) =>
    setRows((prev) => ({ ...prev, [code]: { ...prev[code], [field]: value } }))

  const submit = () =>
    pick.mutate({ orders: [{ id: order.id, pedidoId, parts: parts.filter((p) => p.bags > 0 || p.grams) }] }, {
      onSuccess: (result) => {
        // With the round roll on, print from the order, which asks to change it.
        const action = printer?.lastRoll === '2x2'
          ? undefined
          : { label: t('print_action'), onClick: () => { print({ id: order.id, pedidoId, shape: shapeFor(bagGrams(order)) }) } }
        if (result?.recovered) toast.warning(t('pick_recovered'), { action })
        else toast.success(t(assigned < bagCount ? 'pick_success_part' : 'pick_success'), { action })
        onSuccess()
      },
      onError: (err) => toast.error(errorText(t, err, 'pick_failed')),
    })

  return (
    <FormCard
      title={step ? `${t('pick_title')} · ${step}` : t('pick_title')}
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>{t('cancel')}</Button>
          <Button
            onClick={submit}
            disabled={pick.isPending || assigned < 1 || assigned > bagCount}
            className="bg-coffee-fruit hover:bg-warm-roast text-white"
          >
            {t('pick_title')}
          </Button>
        </>
      }
    >
      <p className="font-bold text-expresso">
        {t('pick_intro')
          .replace('{bags}', String(bagCount))
          .replace('{grams}', String(bagGrams(order)))
          .replace('{coffee}', order.inventory?.item_name ?? '—')}
      </p>

      {containers.length === 0 ? (
        <p className="text-sm text-expresso/70">{t(order.inventory_id ? 'pick_no_containers' : 'pick_no_coffee')}</p>
      ) : (
        <>
          {containers.map((c) => (
            <div key={c.codigo} className="rounded-xl border border-warm-roast/10 bg-warm-roast/5 p-3 space-y-3">
              <div>
                <div className="flex justify-between gap-2 text-sm font-bold text-expresso">
                  <span>{c.codigo} · {c.cafe ?? '—'}</span>
                  <span className="shrink-0">{t('pick_left').replace('{kg}', formatKg(c.gramos))}</span>
                </div>
                <p className="text-xs text-expresso/60">
                  {t('roast_app_col_roasted')} {formatRoastDates(c.tostado)}
                  {c.sin_batch_pct > 0 && ` · ${t('roast_app_no_batch').replace('{pct}', String(c.sin_batch_pct))}`}
                  {c.primero && ` · ${t('roast_app_use_first')}`}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor={`bags-${c.codigo}`}>{t('pick_bags')}</Label>
                  <Input
                    id={`bags-${c.codigo}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={rows[c.codigo]?.bags ?? ''}
                    onChange={(e) => setRow(c.codigo, 'bags', e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`grams-${c.codigo}`}>{t('pick_scale')}</Label>
                  <Input
                    id={`grams-${c.codigo}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={rows[c.codigo]?.grams ?? ''}
                    onChange={(e) => setRow(c.codigo, 'grams', e.target.value)}
                  />
                </div>
              </div>
            </div>
          ))}
          <p className={assigned <= bagCount ? 'text-sm font-bold text-expresso' : 'text-sm font-bold text-coffee-fruit'}>
            {t('pick_assigned').replace('{done}', String(assigned)).replace('{total}', String(bagCount))}
            {assigned > 0 && assigned < bagCount && ` · ${t('pick_part_hint')}`}
          </p>
          <p className="text-xs text-expresso/60">{t('pick_scale_hint')}</p>
        </>
      )}
    </FormCard>
  )
}
