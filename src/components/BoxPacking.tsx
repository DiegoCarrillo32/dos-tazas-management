'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, Coffee, PackageCheck, Plus, Printer, QrCode, Trash2 } from 'lucide-react'
import { QuantityStepper, Stepper } from 'dos-tazas-design-system'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { GenericModal, useConfirm } from '@/components/ui/GenericModal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { OrderForm } from '@/components/OrderForm'
import { useStickerColors } from '@/components/StickerColor'
import { StickerPrinting, StickerShape, useStickerShapes } from '@/components/OrderPickingSection'
import { SampleForm } from '@/components/SampleForm'
import { useRoll } from '@/components/StickerPreview'
import { QrScanner } from '@/components/QrScanner'
import { optionLabel, PREPARATION_METHODS } from '@/config/orderOptions'
import { useCreateOrder, useOrders, usePackOrders, usePrintStickers, useRoastAppStock, useStickerPrinter } from '@/hooks/queries'
import { errorText } from '@/i18n/dictionaries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { formatKg, formatWeight } from '@/lib/format'
import type { CustomerRecord, InventoryRecord, OrderInsertParams, OrderWithCustomer, UserSettingsRecord } from '@/types'
import type { OrderPicking, RoastAppStock } from '@/types/roastApp'
import { bagsMissing, removeNew, type NewOrder, gramsToFinish, gramsTaken, NO_SHARE, partsByLine, readContainerCode, tidy, type Share, type Take } from '@/utils/boxPacking'
import { deliveryIdOf } from '@/utils/deliveries'
import { bagGrams, containerCoffee, nextPedidoId, type PickPart } from '@/utils/picking'

type Stock = Extract<RoastAppStock, { enabled: true }>

interface Draft {
  takes: Take[]
  /** Orders added here, saved on confirming. */
  news: NewOrder[]
  /** What was sent and hasn't been answered: only this same thing can be sent again. */
  sent: { id: string; pedidoId: string; parts: PickPart[] }[] | null
}

const DRAFT_KEY = 'box-packing-takes'
const EMPTY: Draft = { takes: [], news: [], sent: null }

function readDraft(): Draft {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '') }
  } catch {
    return EMPTY
  }
}

/** Put together what is delivered together. */
function byDelivery<T>(items: T[], lineOf: (item: T) => OrderWithCustomer | undefined): T[][] {
  const groups = new Map<unknown, T[]>()
  for (const item of items) {
    const line = lineOf(item)
    const key = line ? deliveryIdOf(line) : item
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.values()]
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
  const [sampling, setSampling] = useState(false)
  const { refetch: refetchOrders } = useOrders()
  const create = useCreateOrder()
  const pack = usePackOrders()
  const [saving, setSaving] = useState(false)
  const busy = saving || pack.isPending
  const { confirm, confirmDialog } = useConfirm()

  useEffect(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)), [draft])

  // One that is saved already, because packing failed after that, isn't new.
  const news = draft.news.filter((n) => !orders.some((o) => o.id === n.line.id))
  const lines = [...orders, ...news.map((n) => n.line)]
  const isNew = (id: string) => news.some((n) => n.line.id === id)
  const pending = lines.filter((o) => o.fulfillment_status === 'pending')
  const takes = draft.sent ? draft.takes : tidy(draft.takes, pending)
  const setTakes = (next: Take[]) => setDraft({ takes: next, news, sent: null })
  const coffeeName = (id: string) => inventoryItems.find((i) => i.id === id)?.item_name ?? '—'

  const leftIn = (take: Take, lines: OrderWithCustomer[]) =>
    (stock.containers.find((c) => c.codigo === take.container)?.gramos ?? 0) - gramsTaken(take, lines)

  /** Open a container, or bring it to the top if it already is. */
  const openContainer = (container: string, coffeeId: string) => {
    const open = takes.find((take) => take.container === container) ?? { id: crypto.randomUUID(), container, coffeeId, to: {} }
    setTakes([open, ...takes.filter((take) => take !== open)])
  }

  const addNew = (take: Take, orders: OrderInsertParams[], customer: string) => {
    setCreatingFor(null)
    const added: NewOrder[] = []
    let filled = take
    for (const order of orders) {
      // The ones after the first go together with it.
      const params = { ...order, delivery_id: order.delivery_id ?? added[0]?.line.id ?? null }
      const line = {
        ...params,
        id: crypto.randomUUID(),
        order_date: new Date().toISOString(),
        fulfillment_status: 'pending',
        payment_status: 'pending',
        picking: null,
        customers: { full_name: customer, phone: null },
        inventory: params.inventory_id ? { item_name: coffeeName(params.inventory_id) } : null,
      } as OrderWithCustomer
      const left = leftIn(filled, [...pending, ...added.map((n) => n.line)])
      const bags = line.inventory_id === take.coffeeId ? Math.min(Math.floor(left / bagGrams(line)), line.bag_count || 1) : 0
      if (bags > 0) filled = { ...filled, to: { ...filled.to, [line.id]: { ...NO_SHARE, bags } } }
      added.push({ params, line })
    }
    setDraft({ sent: null, news: [...news, ...added], takes: takes.map((t) => (t.id === take.id ? filled : t)) })
  }

  // `tidy` then takes its bags out of the containers.
  const dropNew = (id: string) => setDraft({ takes, news: removeNew(news, id), sent: null })

  const send = async () => {
    const sent = draft.sent ?? partsByLine(takes, pending).map(({ id, parts }) => ({
      id,
      parts,
      pedidoId: nextPedidoId(pending.find((o) => o.id === id)!),
    }))
    let unsaved = news
    if (!draft.sent && news.length > 0) {
      setSaving(true)
      try {
        // In order: one may go together with an earlier one.
        for (const { params, line } of news) await create.mutateAsync({ ...params, id: line.id })
      } catch (err) {
        // Saving them again doesn't repeat them: they keep their id.
        setSaving(false)
        toast.error(errorText(t, err as Error, 'of_order_failed'))
        return
      }
      const { data } = await refetchOrders()
      setSaving(false)
      unsaved = news.filter((n) => !data?.some((o) => o.id === n.line.id))
    }
    setDraft({ takes, news: unsaved, sent })
    pack.mutate({ orders: sent }, {
      onSuccess: (result) => {
        const done = result?.packed ?? []
        setPacked(done.flatMap(({ id, part }) => {
          const line = lines.find((o) => o.id === id)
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
        setDraft({ takes, news: unsaved, sent: null })
        toast.error(errorText(t, err, 'pick_failed'))
      },
    })
  }

  const allGiven = takes.some((take) => Object.keys(take.to).length > 0) &&
    takes.every((take) => leftIn(take, pending) >= 0) &&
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
          <ChooseContainer stock={stock} coffeeName={coffeeName} onChoose={openContainer} onSample={() => setSampling(true)} />
          {takes.map((take) => (
            <TakeCard
              key={take.id}
              take={take}
              takes={takes}
              pending={pending}
              coffee={coffeeName(take.coffeeId)}
              left={leftIn(take, pending)}
              agtron={stock.containers.find((c) => c.codigo === take.container)?.agtron ?? null}
              onChange={(next) => setTakes(takes.map((other) => (other.id === take.id ? next : other)))}
              onRemove={() => setTakes(takes.filter((other) => other.id !== take.id))}
              onNewOrder={() => setCreatingFor(take)}
              isNew={isNew}
              onDropNew={dropNew}
            />
          ))}
        </>
      )}

      {step === 1 && (
        <>
          {draft.sent && !busy && <p className="text-sm font-bold text-coffee-fruit">{t('box_sent_hint')}</p>}
          {byDelivery(draft.sent ?? partsByLine(takes, pending), ({ id }) => lines.find((o) => o.id === id)).map((group) => (
            <section key={group[0].id} className="space-y-3 rounded-2xl border border-warm-roast/10 bg-card p-4 text-sm text-expresso">
              <h2 className="font-heading text-base">{customerName(lines.find((o) => o.id === group[0].id))}</h2>
              {group.map(({ id, parts }) => {
                const line = lines.find((o) => o.id === id)
                return (
                  <div key={id}>
                    {line && (
                      <p className="font-bold">
                        {parts.reduce((sum, part) => sum + part.bags, 0)} × {formatWeight(bagGrams(line))} · {line.inventory?.item_name ?? '—'} · {optionLabel(PREPARATION_METHODS, line.preparation_method, t)}
                      </p>
                    )}
                    {parts.map((part) => (
                      <p key={part.container} className="flex justify-between gap-2 text-expresso/70">
                        <span>{part.container}</span>
                        <span>{part.grams ?? part.bags * (line ? bagGrams(line) : 0)} g</span>
                      </p>
                    ))}
                  </div>
                )
              })}
            </section>
          ))}
          {!draft.sent && news.filter(({ line }) => !takes.some((take) => take.to[line.id])).map(({ line }) => (
            <section key={line.id} className="flex items-center justify-between gap-3 rounded-2xl border border-warm-roast/10 bg-card p-4 text-sm text-expresso">
              <div>
                <h2 className="font-heading text-base">{customerName(line)}</h2>
                <p>{line.bag_count || 1} × {formatWeight(bagGrams(line))} · {line.inventory?.item_name ?? '—'}</p>
                <p className="text-coffee-fruit">{t('box_new_unpacked')}</p>
              </div>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => dropNew(line.id)} className="max-md:min-h-11">{t('box_remove')}</Button>
            </section>
          ))}
          <p className="text-sm text-expresso/70">{t('box_confirm_hint')}</p>
        </>
      )}

      {step === 2 && <PrintPacked packed={packed} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {step < 2 && takes.length + news.length > 0 ? (
          <Button variant="ghost" disabled={busy} onClick={discard} className="text-red-600 max-md:min-h-11 dark:text-red-400">
            {t('box_discard')}
          </Button>
        ) : <span />}
        <div className="flex gap-3">
          {step === 1 && !draft.sent && (
            <Button variant="outline" disabled={busy} onClick={() => setStep(0)} className="max-md:min-h-11">{t('box_back')}</Button>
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
              disabled={busy || (!draft.sent && !allGiven)}
              onClick={send}
              className="gap-2 bg-coffee-fruit text-white hover:bg-warm-roast max-md:min-h-11"
            >
              <PackageCheck className="h-4 w-4" />
              {busy ? t('loading') : t(draft.sent ? 'box_retry' : 'box_confirm')}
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
            drafts={news.map((n) => n.line)}
            onDraft={(orders, customer) => addNew(creatingFor, orders, customer)}
            onCancel={() => setCreatingFor(null)}
          />
        )}
      </GenericModal>
      <GenericModal
        variant="bare"
        keepOpenOnOutsidePress
        isOpen={sampling}
        onClose={() => setSampling(false)}
        title={t('sample_title')}
        contentClassName="sm:max-w-[480px]"
      >
        {sampling && (
          <SampleForm
            containers={stock.containers.flatMap((c) => {
              const coffee = containerCoffee(c, stock.lotCoffees)
              return coffee && c.gramos > 0 ? [{ code: c.codigo, label: `${c.codigo} · ${coffeeName(coffee)}`, grams: c.gramos }] : []
            })}
            initialContainer={takes[0]?.container}
            onClose={() => setSampling(false)}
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
  /** Grams that stay in the container. */
  left: number
  /** How dark the roast is, when it was measured. */
  agtron: number | null
  onChange: (take: Take) => void
  onRemove: () => void
  onNewOrder: () => void
  /** Added here, and not saved yet. */
  isNew: (id: string) => boolean
  onDropNew: (id: string) => void
}

/** A container, and the bags of each order that come out of it. */
function TakeCard({ take, takes, pending, coffee, left, agtron, onChange, onRemove, onNewOrder, isNew, onDropNew }: TakeCardProps) {
  const { t } = useTranslation()
  const taken = gramsTaken(take, pending)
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
          <h2 className="font-heading text-base">{take.container} · {coffee}</h2>
          <p className={left < 0 ? 'font-bold text-coffee-fruit' : undefined}>
            {t('box_taken').replace('{grams}', formatWeight(taken))} · {t('pick_left').replace('{kg}', formatKg(left))}
          </p>
          {agtron !== null && <p className="text-xs text-expresso/70">Agtron {agtron}</p>}
        </div>
        <div className="shrink-0">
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
            {isNew(line.id) && (
              <div className="flex items-center justify-between gap-3 text-xs text-expresso/70">
                {t('box_new')}
                <Button variant="outline" size="sm" onClick={() => onDropNew(line.id)} className="max-md:min-h-11">{t('box_remove')}</Button>
              </div>
            )}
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
            ) : left >= 1 && left < size && missing > 0 && toFinish === 0 && (
              <Button variant="outline" size="sm" onClick={() => give(line.id, { start: Math.floor(left) })} className="max-md:min-h-11">
                {t('box_start').replace('{grams}', String(Math.floor(left)))}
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

      {left > 0 && (
        <Button variant="outline" size="sm" onClick={onNewOrder} className="gap-2 max-md:min-h-11">
          <Plus className="h-4 w-4" />
          {t('box_other_customer')}
        </Button>
      )}
    </section>
  )
}

interface ChooseContainerProps {
  stock: Stock
  coffeeName: (id: string) => string
  onChoose: (container: string, coffeeId: string) => void
  onSample: () => void
}

/** Choose a container, by its QR or from the list. */
function ChooseContainer({ stock, coffeeName, onChoose, onSample }: ChooseContainerProps) {
  const { t } = useTranslation()
  const { refetch } = useRoastAppStock()
  const [scanning, setScanning] = useState(false)
  const usable = stock.containers.filter((c) => containerCoffee(c, stock.lotCoffees))

  const scanned = async (text: string) => {
    setScanning(false)
    const found = readContainerCode(text)
    if (found === 'green') return toast.error(t('box_scan_green'))
    if (!found) return toast.error(t('box_scan_unknown'))
    const { data } = await refetch()
    const containers = data?.enabled ? data.containers : stock.containers
    const match = containers.find((c) => Number(c.codigo.replace(/\D/g, '')) === found.number)
    if (!match) return toast.error(t('box_scan_empty').replace('{code}', `E-${String(found.number).padStart(2, '0')}`))
    const coffee = containerCoffee(match, stock.lotCoffees)
    if (!coffee) return toast.error(t('box_scan_unrelated').replace('{code}', match.codigo))
    onChoose(match.codigo, coffee)
  }

  const choose = (code: string | null) => {
    const container = usable.find((c) => c.codigo === code)
    if (container) onChoose(container.codigo, containerCoffee(container, stock.lotCoffees)!)
  }

  return (
    <section className="space-y-4 rounded-2xl border border-warm-roast/10 bg-card p-4">
      <Button onClick={() => setScanning(true)} className="min-h-11 w-full gap-2 rounded-full bg-warm-roast font-bold text-white hover:bg-coffee-fruit">
        <QrCode className="h-5 w-5" />
        {t('box_scan')}
      </Button>
      <div className="space-y-1">
        <Label htmlFor="box-container">{t('box_choose')}</Label>
        {/* Always empty: what is chosen shows up below. */}
        <Select value={null} onValueChange={choose}>
          <SelectTrigger id="box-container" className="w-full border-warm-roast/30">
            <SelectValue placeholder={t('box_choose')} />
          </SelectTrigger>
          <SelectContent>
            {usable.map((c) => (
              <SelectItem key={c.codigo} value={c.codigo}>
                {c.codigo} · {coffeeName(containerCoffee(c, stock.lotCoffees)!)} · {t('pick_left').replace('{kg}', formatKg(c.gramos))}
                {c.agtron !== null && ` · Agtron ${c.agtron}`}
                {c.primero && ` · ${t('roast_app_use_first')}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button variant="outline" onClick={onSample} className="w-full gap-2 max-md:min-h-11">
        <Coffee className="h-4 w-4" />
        {t('sample_title')}
      </Button>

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
  const { withRoll, rollDialog } = useRoll()
  const { shapeFor, setShape } = useStickerShapes()
  const colors = useStickerColors()
  const sizes = [...new Set(packed.map(({ line }) => bagGrams(line)))].sort((a, b) => a - b)

  const printAll = async () => {
    setPrintedAll(true)
    // One call per packing. It stops at the first problem: repeating prints again.
    for (const { line, part } of packed) {
      try {
        await printing.mutateAsync({ id: line.id, pedidoId: part.pedido_id, shape: shapeFor(bagGrams(line)), colors: colors.colorsFor(part) })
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
      <div className="space-y-2">
        {sizes.map((grams) => (
          <StickerShape key={grams} grams={grams} value={shapeFor(grams)} onChange={(shape) => setShape(grams, shape)} />
        ))}
      </div>
      {packed.length > 1 && (
        <Button
          disabled={printedAll || printer?.ready === false || !colors.valid}
          onClick={() => withRoll('4x3', printAll)}
          className="min-h-11 w-full gap-2 rounded-full bg-coffee-fruit font-bold text-white hover:bg-warm-roast"
        >
          <Printer className="h-5 w-5" />
          {t('box_print_all')}
        </Button>
      )}
      {rollDialog}
      {byDelivery(packed, ({ line }) => line).map((group) => (
        <section key={group[0].part.pedido_id} className="space-y-4 rounded-2xl border border-warm-roast/10 bg-card p-4">
          <h2 className="font-heading text-base text-expresso">{customerName(group[0].line)}</h2>
          {group.map(({ line, part }) => (
            <div key={part.pedido_id} className="space-y-2">
              <p className="text-sm text-expresso">
                {formatWeight(bagGrams(line))} · {line.inventory?.item_name ?? '—'} · {optionLabel(PREPARATION_METHODS, line.preparation_method, t)}
              </p>
              <StickerPrinting order={line} picking={part} shape={shapeFor(bagGrams(line))} colors={colors} />
            </div>
          ))}
        </section>
      ))}
      <p className="text-sm text-expresso/70">{t('box_print_later')}</p>
    </>
  )
}
