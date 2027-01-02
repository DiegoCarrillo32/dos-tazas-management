'use client'

import { useState } from 'react'
import { PackageCheck, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GenericModal } from '@/components/ui/GenericModal'
import { FormCard } from '@/components/ui/form-card'
import { LoadError } from '@/components/LoadError'
import { usePickOrder, useRoastAppStock, useUndoPick } from '@/hooks/queries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { errorText } from '@/i18n/dictionaries'
import { formatKg, formatRoastDates } from '@/lib/format'
import { bagGrams, containersFor, suggestBags } from '@/utils/picking'
import type { OrderWithCustomer } from '@/types'
import type { RoastAppContainer } from '@/types/roastApp'

/** Pick an order from the roasting app's containers, or undo it. Nothing when picking is off. */
export function OrderPickingSection({ order, onPick, onDone }: {
  order: OrderWithCustomer
  onPick: () => void
  onDone?: () => void
}) {
  const { t } = useTranslation()
  const { data, isError, refetch } = useRoastAppStock()
  const undo = useUndoPick()
  const [confirming, setConfirming] = useState(false)

  if (isError) return <LoadError onRetry={() => refetch()} />
  if (!data?.enabled || !data.picking) return null

  if (order.picking) {
    return (
      <div className="bg-card rounded-lg p-4 border border-border space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-heading text-base text-expresso flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-coffee-fruit" />
            {t('pick_done')}
          </h3>
          <span className="text-xs text-expresso/60">{new Date(order.picking.fecha).toLocaleString()}</span>
        </div>
        {order.picking.salidas.map((part) => (
          <div key={part.id} className="text-sm text-expresso">
            <div className="flex justify-between gap-2">
              <span className="font-bold">{part.envase} · {part.cafe ?? '—'}</span>
              <span className="font-bold shrink-0">{part.gramos} g</span>
            </div>
            <div className="text-xs text-expresso/60">
              {t('roast_app_col_roasted')} {formatRoastDates(part.tostado)}
              {part.batches.length > 0 && ` · ${part.batches.map((b) => b.codigo).join(', ')}`}
            </div>
          </div>
        ))}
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
          onConfirm={() => undo.mutate(order.id, {
            onSuccess: () => {
              toast.success(t('pick_undone'))
              onDone?.()
            },
            onError: (err) => toast.error(errorText(t, err, 'order_update_failed')),
          })}
        >
          <p>{t('pick_undo_confirm')}</p>
        </GenericModal>
      </div>
    )
  }

  if (order.fulfillment_status !== 'pending') return null

  return (
    <Button
      onClick={onPick}
      className="w-full min-h-11 bg-warm-roast hover:bg-coffee-fruit text-white gap-2 rounded-full font-bold"
    >
      <PackageCheck className="h-5 w-5" />
      {t('pick_title')}
    </Button>
  )
}

interface PickOrderFormProps {
  order: OrderWithCustomer
  onCancel: () => void
  onSuccess: () => void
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

function PickForm({ order, containers, onCancel, onSuccess }: PickOrderFormProps & { containers: RoastAppContainer[] }) {
  const { t } = useTranslation()
  const pick = usePickOrder()
  const bagCount = order.bag_count || 1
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
    pick.mutate({ id: order.id, parts: parts.filter((p) => p.bags > 0 || p.grams) }, {
      onSuccess: (result) => {
        if (result?.recovered) toast.warning(t('pick_recovered'))
        else toast.success(t('pick_success'))
        onSuccess()
      },
      onError: (err) => toast.error(errorText(t, err, 'pick_failed')),
    })

  return (
    <FormCard
      title={t('pick_title')}
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>{t('cancel')}</Button>
          <Button
            onClick={submit}
            disabled={pick.isPending || assigned !== bagCount}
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
          <p className={assigned === bagCount ? 'text-sm font-bold text-expresso' : 'text-sm font-bold text-coffee-fruit'}>
            {t('pick_assigned').replace('{done}', String(assigned)).replace('{total}', String(bagCount))}
          </p>
          <p className="text-xs text-expresso/60">{t('pick_scale_hint')}</p>
        </>
      )}
    </FormCard>
  )
}
