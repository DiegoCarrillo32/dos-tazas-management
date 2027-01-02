'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, Check, PackageCheck, Plus, Printer, QrCode, Trash2 } from 'lucide-react'
import { QuantityStepper, Stepper } from 'dos-tazas-design-system'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { GenericModal, useConfirm } from '@/components/ui/GenericModal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { OrderForm } from '@/components/OrderForm'
import { StickerPrinting, StickerShape, useStickerShape } from '@/components/OrderPickingSection'
import { QrScanner } from '@/components/QrScanner'
import { optionLabel, PREPARATION_METHODS } from '@/config/orderOptions'
import { useOrders, usePackOrders, usePrintStickers, useRoastAppStock, useStickerPrinter } from '@/hooks/queries'
import { errorText } from '@/i18n/dictionaries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { formatKg, formatRoastDates, formatWeight } from '@/lib/format'
import type { CustomerRecord, InventoryRecord, OrderWithCustomer, UserSettingsRecord } from '@/types'
import type { OrderPicking, RoastAppStock } from '@/types/roastApp'
import { bagsMissing, gramsToFinish, gramsToShare, NO_SHARE, partsByLine, readContainerCode, tidy, type Share, type Take } from '@/utils/boxPacking'
import { bagGrams, containerCoffee, nextPedidoId, type PickPart } from '@/utils/picking'

type Stock = Extract<RoastAppStock, { enabled: true }>

interface Draft {
  takes: Take[]
  /** What was sent and hasn't been answered: only this same thing can be sent again. */
  sent: { id: string; pedidoId: string; parts: PickPart[] }[] | null
}

const DRAFT_KEY = 'box-packing-takes'
const EMPTY: Draft = { takes: [], sent: null }

function readDraft(): Draft {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '') ?? EMPTY
  } catch {
    return EMPTY
  }
}

const customerName = (line?: OrderWithCustomer) => line?.customers?.full_name || line?.company_name || '—'

interface BoxPackingProps {
  stock: Stock
  orders: OrderWithCustomer[]
  customers: CustomerRecord[]
  inventoryItems: InventoryRecord[]
  settings?: UserSettingsRecord
}

/** Pack several orders at once, starting from the containers. Nothing is deducted until the last step. */
export function BoxPacking({ stock, orders, customers, inventoryItems, settings }: BoxPackingProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(readDraft)
  const [step, setStep] = useState(draft.sent ? 1 : 0)
  const [packed, setPacked] = useState<{ line: OrderWithCustomer; part: OrderPicking }[]>([])
  const [creatingFor, setCreatingFor] = useState<Take | null>(null)
  const { refetch: refetchOrders } = useOrders()
  const pack = usePackOrders()
  const { confirm, confirmDialog } = useConfirm()

  useEffect(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)), [draft])

  const pending = orders.filter((o) => o.fulfillment_status === 'pending')
  const takes = draft.sent ? draft.takes : tidy(draft.takes, pending)
  const setTakes = (next: Take[]) => setDraft({ takes: next, sent: null })
  const coffeeName = (id: string) => inventoryItems.find((i) => i.id === id)?.item_name ?? '—'

  const giveToNew = async (take: Take, id?: string) => {
    setCreatingFor(null)
    const { data } = await refetchOrders()
    const line = data?.find((o) => o.id === id)
    if (!data || !line || line.inventory_id !== take.coffeeId) return
    const bags = Math.min(Math.floor(gramsToShare(take, data) / bagGrams(line)), line.bag_count || 1)
    if (bags < 1) return
    setDraft((prev) => ({
      sent: null,
      takes: prev.takes.map((t) => (t.id === take.id ? { ...t, to: { ...t.to, [line.id]: { ...NO_SHARE, bags } } } : t)),
    }))
  }

  const send = () => {
    const sent = draft.sent ?? partsByLine(takes, pending).map(({ id, parts }) => ({
      id,
      parts,
      pedidoId: nextPedidoId(pending.find((o) => o.id === id)!),
    }))
    setDraft({ takes, sent })
    pack.mutate({ orders: sent }, {
      onSuccess: (result) => {
        const done = result?.packed ?? []
        setPacked(done.flatMap(({ id, part }) => {
          const line = orders.find((o) => o.id === id)
          return line ? [{ line, part }] : []
        }))
        setDraft(EMPTY)
        setStep(2)
        // Something earlier, sent with other data, is what was deducted.
        if (result?.recovered) toast.warning(t('box_recovered'))
        else toast.success(t('box_success'))
      },
      onError: (err) => {
        // Without a clear no, the coffee may be out already.
        const unsure = err instanceof TypeError || err.message === 'pick_no_answer' || err.message === 'pick_not_saved'
        // The screen then says so itself, and offers to send the same again.
        if (unsure) return
        setDraft({ takes, sent: null })
        toast.error(errorText(t, err, 'pick_failed'))
      },
    })
  }

  const allGiven = takes.length > 0 &&
    takes.every((take) => Object.keys(take.to).length > 0 && gramsToShare(take, pending) === 0) &&
    pending.every((line) => gramsToFinish(line, takes) === 0)
  const discard = () => confirm({
    title: t('box_discard'),
    message: t(draft.sent ? 'box_discard_sent' : 'box_discard_confirm'),
    confirmText: t('box_discard'),
    cancelText: t('cancel'),
    onConfirm: () => { setDraft(EMPTY); setStep(0) },
  })

  return (
    <div className="space-y-6">
      <Stepper
        current={step}
        steps={[{ label: t('box_step_take') }, { label: t('box_step_confirm') }, { label: t('box_step_print') }]}
      />

      {step === 0 && (
        <>
          <TakeCoffee stock={stock} takes={takes} pending={pending} coffeeName={coffeeName} onAdd={(take) => setTakes([take, ...takes])} />
          {takes.map((take) => (
            <TakeCard
              key={take.id}
              take={take}
              takes={takes}
              pending={pending}
              coffee={coffeeName(take.coffeeId)}
              onChange={(next) => setTakes(takes.map((other) => (other.id === take.id ? next : other)))}
              onRemove={() => setTakes(takes.filter((other) => other.id !== take.id))}
              onNewOrder={() => setCreatingFor(take)}
            />
          ))}
        </>
      )}

      {step === 1 && (
        <>
          {draft.sent && !pack.isPending && <p className="text-sm font-bold text-coffee-fruit">{t('box_sent_hint')}</p>}
          {(draft.sent ?? partsByLine(takes, pending)).map(({ id, parts }) => {
            const line = orders.find((o) => o.id === id)
            return (
              <section key={id} className="space-y-2 rounded-2xl border border-warm-roast/10 bg-card p-4 text-sm text-expresso">
                <h2 className="font-heading text-base">{customerName(line)}</h2>
                {line && (
                  <p>{line.inventory?.item_name ?? '—'} · {optionLabel(PREPARATION_METHODS, line.preparation_method, t)}</p>
                )}
                {parts.map((part) => (
                  <div key={part.container} className="flex justify-between gap-2">
                    <span>{part.container}{part.bags > 0 && ` · ${t('box_bags').replace('{count}', String(part.bags))}`}</span>
                    <span className="font-bold">{part.grams ?? part.bags * (line ? bagGrams(line) : 0)} g</span>
                  </div>
                ))}
              </section>
            )
          })}
          <p className="text-sm text-expresso/70">{t('box_confirm_hint')}</p>
        </>
      )}

      {step === 2 && <PrintPacked packed={packed} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {step < 2 && takes.length > 0 ? (
          <Button variant="ghost" disabled={pack.isPending} onClick={discard} className="text-red-600 max-md:min-h-11 dark:text-red-400">
            {t('box_discard')}
          </Button>
        ) : <span />}
        <div className="flex gap-3">
          {step === 1 && !draft.sent && (
            <Button variant="outline" onClick={() => setStep(0)} className="max-md:min-h-11">{t('box_back')}</Button>
          )}
          {step === 0 && takes.length > 0 && (
            <Button
              disabled={!allGiven}
              onClick={() => setStep(1)}
              className="gap-2 bg-warm-roast text-white hover:bg-coffee-fruit max-md:min-h-11"
            >
              {t('box_review')}
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
          {step === 1 && (
            <Button
              disabled={pack.isPending || (!draft.sent && !allGiven)}
              onClick={send}
              className="gap-2 bg-coffee-fruit text-white hover:bg-warm-roast max-md:min-h-11"
            >
              <PackageCheck className="h-4 w-4" />
              {pack.isPending ? t('loading') : t(draft.sent ? 'box_retry' : 'box_confirm')}
            </Button>
          )}
          {step === 2 && (
            <Button variant="outline" onClick={() => { setPacked([]); setStep(0) }} className="max-md:min-h-11">{t('box_again')}</Button>
          )}
        </div>
      </div>

      <GenericModal
        variant="bare"
        keepOpenOnOutsidePress
        isOpen={!!creatingFor}
        onOpenChange={(open) => { if (!open) setCreatingFor(null) }}
        title={t('orders_create_new')}
        contentClassName="sm:max-w-[480px]"
      >
        {creatingFor && (
          <OrderForm
            customers={customers}
            inventoryItems={inventoryItems}
            settings={settings}
            initialData={{
              customer_id: '',
              inventory_id: creatingFor.coffeeId,
              preparation_method: 'Whole Bean',
              roast_level: 'Medium',
              bag_count: 1,
              amount_grams: 0,
              total_price: 0,
            }}
            onSuccess={(id) => giveToNew(creatingFor, id)}
            onCancel={() => setCreatingFor(null)}
          />
        )}
      </GenericModal>
      {confirmDialog}
    </div>
  )
}

interface TakeCardProps {
  take: Take
  takes: Take[]
  pending: OrderWithCustomer[]
  coffee: string
  onChange: (take: Take) => void
  onRemove: () => void
  onNewOrder: () => void
}

/** What was taken out of a container, shared among the orders for that coffee. */
function TakeCard({ take, takes, pending, coffee, onChange, onRemove, onNewOrder }: TakeCardProps) {
  const { t } = useTranslation()
  const left = gramsToShare(take, pending)
  const lines = pending.filter((l) =>
    l.inventory_id === take.coffeeId && (take.to[l.id] || bagsMissing(l, takes) > 0 || gramsToFinish(l, takes) > 0)
  )

  const give = (lineId: string, change: Partial<Share>) => {
    const share = { ...NO_SHARE, ...take.to[lineId], ...change }
    const to = { ...take.to, [lineId]: share }
    if (share.bags + share.start + share.finish === 0) delete to[lineId]
    onChange({ ...take, to })
  }

  return (
    <section className="space-y-4 rounded-2xl border border-warm-roast/10 bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-sm text-expresso">
          <h2 className="font-heading text-base">{take.container} · {formatWeight(take.grams)}</h2>
          <p>{coffee}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={left > 0 ? 'text-sm font-bold text-coffee-fruit' : 'flex items-center gap-1 text-sm font-bold text-expresso'}>
            {left > 0 ? t('box_left').replace('{grams}', formatWeight(left)) : <><Check className="h-4 w-4" />{t('box_all_given')}</>}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('box_remove')}
            onClick={onRemove}
            className="text-red-600 max-md:size-11 dark:text-red-400"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {lines.length === 0 && <p className="text-sm text-expresso/70">{t('box_no_orders')}</p>}
      {lines.map((line) => {
        const share = take.to[line.id] ?? NO_SHARE
        const size = bagGrams(line)
        const missing = bagsMissing(line, takes)
        const toFinish = gramsToFinish(line, takes)
        return (
          <div key={line.id} className="space-y-3 border-t border-warm-roast/10 pt-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm text-expresso">
                <p className="truncate font-bold">{customerName(line)}</p>
                <p className="text-xs text-expresso/70">
                  {t('box_line')
                    .replace('{missing}', String(missing))
                    .replace('{total}', String(line.bag_count || 1))
                    .replace('{size}', formatWeight(size))} · {optionLabel(PREPARATION_METHODS, line.preparation_method, t)}
                </p>
              </div>
              <QuantityStepper
                value={share.bags}
                max={share.bags + Math.max(0, Math.min(missing, Math.floor(left / size)))}
                onValueChange={(bags) => give(line.id, { bags, grams: null })}
                className="shrink-0 max-md:[&>button]:size-11"
              />
            </div>
            {share.bags > 0 && (
              <div className="flex items-center gap-3">
                <Label htmlFor={`${take.id}-${line.id}`} className="text-xs text-expresso/70">{t('box_weighed')}</Label>
                <Input
                  id={`${take.id}-${line.id}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  placeholder={String(share.bags * size)}
                  value={share.grams ?? ''}
                  onChange={(e) => give(line.id, { grams: Number(e.target.value) || null })}
                  className="w-28"
                />
              </div>
            )}
            {share.start > 0 ? (
              <Button variant="outline" size="sm" onClick={() => give(line.id, { start: 0 })} className="max-md:min-h-11">
                {t('box_unstart').replace('{grams}', String(share.start))}
              </Button>
            ) : left > 0 && left < size && missing > 0 && toFinish === 0 && (
              <Button variant="outline" size="sm" onClick={() => give(line.id, { start: left })} className="max-md:min-h-11">
                {t('box_start').replace('{grams}', String(left))}
              </Button>
            )}
            {share.finish > 0 && (
              <Button variant="outline" size="sm" onClick={() => give(line.id, { finish: 0 })} className="max-md:min-h-11">
                {t('box_unfinish').replace('{grams}', String(share.finish))}
              </Button>
            )}
            {toFinish > 0 && (share.start > 0 || left < toFinish ? (
              <p className="text-sm font-bold text-coffee-fruit">{t('box_unfinished').replace('{grams}', String(toFinish))}</p>
            ) : (
              <Button variant="outline" size="sm" onClick={() => give(line.id, { finish: toFinish })} className="max-md:min-h-11">
                {t('box_finish').replace('{grams}', String(toFinish))}
              </Button>
            ))}
          </div>
        )
      })}

      <div className="flex flex-wrap gap-2">
        {left > 0 && (
          <Button variant="outline" size="sm" onClick={onNewOrder} className="gap-2 max-md:min-h-11">
            <Plus className="h-4 w-4" />
            {t('orders_new')}
          </Button>
        )}
        {left > 0 && left < take.grams && (
          <Button variant="outline" size="sm" onClick={() => onChange({ ...take, grams: take.grams - left })} className="max-md:min-h-11">
            {t('box_lower').replace('{grams}', formatWeight(take.grams - left))}
          </Button>
        )}
      </div>
    </section>
  )
}

interface TakeCoffeeProps {
  stock: Stock
  takes: Take[]
  pending: OrderWithCustomer[]
  coffeeName: (id: string) => string
  onAdd: (take: Take) => void
}

/** Choose a container, by its QR or from the list, and say how much comes out of it. */
function TakeCoffee({ stock, takes, pending, coffeeName, onAdd }: TakeCoffeeProps) {
  const { t } = useTranslation()
  const { refetch } = useRoastAppStock()
  const [scanning, setScanning] = useState(false)
  const [code, setCode] = useState('')
  const [kg, setKg] = useState('')

  const usable = stock.containers.filter((c) => containerCoffee(c, stock.lotCoffees))
  const container = usable.find((c) => c.codigo === code)
  const leftIn = (c: { codigo: string; gramos: number }) =>
    c.gramos - takes.reduce((sum, take) => sum + (take.container === c.codigo ? take.grams : 0), 0)

  const scanned = async (text: string) => {
    setScanning(false)
    const found = readContainerCode(text)
    if (found === 'green') return toast.error(t('box_scan_green'))
    if (!found) return toast.error(t('box_scan_unknown'))
    const { data } = await refetch()
    const containers = data?.enabled ? data.containers : stock.containers
    const match = containers.find((c) => Number(c.codigo.replace(/\D/g, '')) === found.number)
    if (!match) return toast.error(t('box_scan_empty').replace('{code}', `E-${String(found.number).padStart(2, '0')}`))
    if (!containerCoffee(match, stock.lotCoffees)) return toast.error(t('box_scan_unrelated').replace('{code}', match.codigo))
    setCode(match.codigo)
  }

  const grams = Math.round(Number(kg.replace(',', '.')) * 1000) || 0
  const left = container ? leftIn(container) : 0
  const coffeeId = container ? containerCoffee(container, stock.lotCoffees)! : ''
  // What the pending orders for this coffee still need.
  const needed = pending
    .filter((l) => l.inventory_id === coffeeId)
    .reduce((sum, l) => sum + bagsMissing(l, takes) * bagGrams(l) + gramsToFinish(l, takes), 0)

  const add = () => {
    onAdd({ id: crypto.randomUUID(), container: code, coffeeId, grams, to: {} })
    setCode('')
    setKg('')
  }

  const containerLabel = (c: (typeof usable)[number]) =>
    `${c.codigo} · ${coffeeName(containerCoffee(c, stock.lotCoffees)!)} · ${t('pick_left').replace('{kg}', formatKg(leftIn(c)))}`

  return (
    <section className="space-y-4 rounded-2xl border border-warm-roast/10 bg-card p-4">
      <Button onClick={() => setScanning(true)} className="min-h-11 w-full gap-2 rounded-full bg-warm-roast font-bold text-white hover:bg-coffee-fruit">
        <QrCode className="h-5 w-5" />
        {t('box_scan')}
      </Button>
      <div className="space-y-1">
        <Label htmlFor="box-container">{t('box_choose')}</Label>
        <Select value={code || null} onValueChange={(value) => setCode(value ?? '')}>
          <SelectTrigger id="box-container" className="w-full border-warm-roast/30">
            <SelectValue placeholder={t('box_choose')}>
              {container ? containerLabel(container) : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {usable.map((c) => <SelectItem key={c.codigo} value={c.codigo}>{containerLabel(c)}</SelectItem>)}
          </SelectContent>
        </Select>
        {container && (
          <p className="text-xs text-expresso/60">
            {t('roast_app_col_roasted')} {formatRoastDates(container.tostado)}
            {container.primero && ` · ${t('roast_app_use_first')}`}
          </p>
        )}
      </div>

      {container && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (grams > 0 && grams <= left) add()
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <Label htmlFor="box-kg">{t('box_how_much')}</Label>
            <Input id="box-kg" inputMode="decimal" autoComplete="off" value={kg} onChange={(e) => setKg(e.target.value)} />
            {grams > left
              ? <p className="text-sm font-bold text-coffee-fruit">{t('pick_left').replace('{kg}', formatKg(left))}</p>
              : <p className="text-xs text-expresso/60">{t('box_needed').replace('{kg}', formatKg(needed))}</p>}
          </div>
          <Button type="submit" variant="outline" disabled={grams <= 0 || grams > left} className="min-h-11 w-full gap-2">
            <Plus className="h-4 w-4" />
            {t('box_take')}
          </Button>
        </form>
      )}

      <GenericModal isOpen={scanning} onClose={() => setScanning(false)} title={t('box_scan')} hideFooter>
        {scanning && <QrScanner onRead={scanned} />}
      </GenericModal>
    </section>
  )
}

/** Stickers of what was just packed: all of it, an order's, or a single one. */
function PrintPacked({ packed }: { packed: { line: OrderWithCustomer; part: OrderPicking }[] }) {
  const { t } = useTranslation()
  const { data: printer } = useStickerPrinter()
  const printing = usePrintStickers()
  const [printedAll, setPrintedAll] = useState(false)
  const [shape, setShape] = useStickerShape()

  const printAll = async () => {
    setPrintedAll(true)
    // One call per packing. It stops at the first problem: repeating prints again.
    for (const { line, part } of packed) {
      try {
        await printing.mutateAsync({ id: line.id, pedidoId: part.pedido_id, shape })
      } catch (err) {
        const error = err instanceof TypeError ? new Error('print_no_answer') : (err as Error)
        toast.error(`${customerName(line)}: ${errorText(t, error, 'print_failed')}`)
        return
      }
    }
    toast.success(t('print_sent'))
  }

  return (
    <>
      <StickerShape value={shape} onChange={setShape} />
      {packed.length > 1 && (
        <Button
          disabled={printedAll || printer?.ready === false}
          onClick={printAll}
          className="min-h-11 w-full gap-2 rounded-full bg-coffee-fruit font-bold text-white hover:bg-warm-roast"
        >
          <Printer className="h-5 w-5" />
          {t('box_print_all')}
        </Button>
      )}
      {packed.map(({ line, part }) => (
        <section key={part.pedido_id} className="space-y-3 rounded-2xl border border-warm-roast/10 bg-card p-4">
          <div className="text-sm text-expresso">
            <h2 className="font-heading text-base">{customerName(line)}</h2>
            <p>{line.inventory?.item_name ?? '—'} · {optionLabel(PREPARATION_METHODS, line.preparation_method, t)}</p>
          </div>
          <StickerPrinting order={line} picking={part} shape={shape} />
        </section>
      ))}
      <p className="text-sm text-expresso/70">{t('box_print_later')}</p>
    </>
  )
}
