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
import { StickerPrinting } from '@/components/OrderPickingSection'
import { QrScanner } from '@/components/QrScanner'
import { BAG_SIZES, optionLabel, PREPARATION_METHODS } from '@/config/orderOptions'
import { useOrders, usePackOrders, usePrintStickers, useRoastAppStock, useStickerPrinter } from '@/hooks/queries'
import { errorText } from '@/i18n/dictionaries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { formatBags, formatKg, formatRoastDates, formatWeight } from '@/lib/format'
import type { CustomerRecord, InventoryRecord, OrderWithCustomer, UserSettingsRecord } from '@/types'
import type { OrderPicking, RoastAppStock } from '@/types/roastApp'
import { bagsGiven, bagsMissing, dropStale, gramsTaken, mismatch, partsByLine, readContainerCode, type BoxRow } from '@/utils/boxPacking'
import { containerCoffee, containersFor, nextPedidoId, type PickPart } from '@/utils/picking'

type Stock = Extract<RoastAppStock, { enabled: true }>

interface Draft {
  rows: BoxRow[]
  /** What was sent and hasn't been answered: only this same thing can be sent again. */
  sent: { id: string; pedidoId: string; parts: PickPart[] }[] | null
}

const DRAFT_KEY = 'box-packing'
const EMPTY: Draft = { rows: [], sent: null }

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
  const [step, setStep] = useState(draft.sent ? 2 : 0)
  const [packed, setPacked] = useState<{ line: OrderWithCustomer; part: OrderPicking }[]>([])
  const [creatingFor, setCreatingFor] = useState<BoxRow | null>(null)
  const { refetch: refetchOrders } = useOrders()
  const pack = usePackOrders()
  const { confirm, confirmDialog } = useConfirm()

  useEffect(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)), [draft])

  const pending = orders.filter((o) => o.fulfillment_status === 'pending')
  const rows = draft.sent ? draft.rows : dropStale(draft.rows, pending)
  const setRows = (next: BoxRow[]) => setDraft({ rows: next, sent: null })
  const coffeeName = (id: string) => inventoryItems.find((i) => i.id === id)?.item_name ?? '—'
  const describe = (row: BoxRow) =>
    `${row.bags} × ${formatWeight(row.bagG)} · ${optionLabel(PREPARATION_METHODS, row.grind, t)}`

  const give = (rowId: string, lineId: string, bags: number) =>
    setRows(rows.map((r) => (r.id === rowId ? { ...r, to: { ...r.to, [lineId]: bags } } : r)))

  const giveToNew = async (row: BoxRow, id?: string) => {
    setCreatingFor(null)
    const { data } = await refetchOrders()
    const line = data?.find((o) => o.id === id)
    if (!line || mismatch(row, line)) return
    setDraft((prev) => ({
      sent: null,
      rows: prev.rows.map((r) => r.id === row.id
        ? { ...r, to: { ...r.to, [line.id]: Math.min(row.bags - bagsGiven(row), line.bag_count || 1) } }
        : r),
    }))
  }

  const send = () => {
    const sent = draft.sent ?? partsByLine(rows).map(({ id, parts }) => ({
      id,
      parts,
      pedidoId: nextPedidoId(pending.find((o) => o.id === id)!),
    }))
    setDraft({ rows, sent })
    pack.mutate({ orders: sent }, {
      onSuccess: (result) => {
        const done = result?.packed ?? []
        setPacked(done.flatMap(({ id, part }) => {
          const line = orders.find((o) => o.id === id)
          return line ? [{ line, part }] : []
        }))
        setDraft(EMPTY)
        setStep(3)
        // Something earlier, sent with other data, is what was deducted.
        if (result?.recovered) toast.warning(t('box_recovered'))
        else toast.success(t('box_success'))
      },
      onError: (err) => {
        // Without a clear no, the coffee may be out already.
        const unsure = err instanceof TypeError || err.message === 'pick_no_answer' || err.message === 'pick_not_saved'
        // The screen then says so itself, and offers to send the same again.
        if (unsure) return
        setDraft({ rows, sent: null })
        toast.error(errorText(t, err, 'pick_failed'))
      },
    })
  }

  const allGiven = rows.length > 0 && rows.every((r) => bagsGiven(r) === r.bags)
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
        steps={[{ label: t('box_step_take') }, { label: t('box_step_give') }, { label: t('box_step_confirm') }, { label: t('box_step_print') }]}
      />

      {step === 0 && (
        <>
          <TakeCoffee stock={stock} rows={rows} coffeeName={coffeeName} onAdd={(added) => setRows([...rows, ...added])} />
          {rows.map((row) => (
            <div key={row.id} className="flex items-center justify-between gap-3 rounded-2xl border border-warm-roast/10 bg-card p-4">
              <RowTitle row={row} coffee={coffeeName(row.coffeeId)} detail={describe(row)} />
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('box_remove')}
                onClick={() => setRows(rows.filter((r) => r.id !== row.id))}
                className="shrink-0 text-red-600 max-md:size-11 dark:text-red-400"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </>
      )}

      {step === 1 && rows.map((row) => {
        const fitting = pending.filter((l) => !mismatch(row, l) && ((row.to[l.id] ?? 0) > 0 || bagsMissing(l, rows) > 0))
        const others = pending.filter((l) => mismatch(row, l))
        const left = row.bags - bagsGiven(row)
        return (
          <section key={row.id} className="space-y-4 rounded-2xl border border-warm-roast/10 bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <RowTitle row={row} coffee={coffeeName(row.coffeeId)} detail={describe(row)} />
              <span className={left > 0 ? 'shrink-0 text-sm font-bold text-coffee-fruit' : 'flex shrink-0 items-center gap-1 text-sm font-bold text-expresso'}>
                {left > 0 ? t('box_bags_left').replace('{count}', String(left)) : <><Check className="h-4 w-4" />{t('box_all_given')}</>}
              </span>
            </div>
            {fitting.length === 0 && <p className="text-sm text-expresso/70">{t('box_no_orders')}</p>}
            {fitting.map((line) => {
              const given = row.to[line.id] ?? 0
              return (
                <div key={line.id} className="flex items-center justify-between gap-3 border-t border-warm-roast/10 pt-3">
                  <div className="min-w-0 text-sm text-expresso">
                    <p className="truncate font-bold">{customerName(line)}</p>
                    <p className="text-xs text-expresso/60">
                      {new Date(line.order_date).toLocaleDateString()} · {t('box_missing').replace('{count}', String(bagsMissing(line, rows)))}
                    </p>
                  </div>
                  <QuantityStepper
                    value={given}
                    max={given + Math.min(left, bagsMissing(line, rows))}
                    onValueChange={(bags) => give(row.id, line.id, bags)}
                    className="shrink-0 max-md:[&>button]:size-11"
                  />
                </div>
              )
            })}
            {left > 0 && (
              <Button variant="outline" size="sm" onClick={() => setCreatingFor(row)} className="gap-2 max-md:min-h-11">
                <Plus className="h-4 w-4" />
                {t('orders_new')}
              </Button>
            )}
            {others.length > 0 && (
              <details className="text-sm text-expresso/70">
                <summary className="cursor-pointer py-1">{t('box_not_matching').replace('{count}', String(others.length))}</summary>
                <ul className="mt-2 space-y-2">
                  {others.map((line) => (
                    <li key={line.id}>
                      <span className="font-bold">{customerName(line)}</span> · {formatBags(line)} · {line.inventory?.item_name ?? '—'} · {optionLabel(PREPARATION_METHODS, line.preparation_method, t)}
                      <span className="block text-xs text-coffee-fruit">{t(mismatch(row, line)!)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )
      })}

      {step === 2 && (
        <>
          {draft.sent && !pack.isPending && <p className="text-sm font-bold text-coffee-fruit">{t('box_sent_hint')}</p>}
          {(draft.sent ?? partsByLine(rows)).map(({ id, parts }) => {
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
                    <span className="font-bold">{part.grams ?? part.bags * (rows.find((r) => r.to[id])?.bagG ?? 0)} g</span>
                  </div>
                ))}
              </section>
            )
          })}
          <p className="text-sm text-expresso/70">{t('box_confirm_hint')}</p>
        </>
      )}

      {step === 3 && <PrintPacked packed={packed} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {step < 3 && rows.length > 0 ? (
          <Button variant="ghost" disabled={pack.isPending} onClick={discard} className="text-red-600 max-md:min-h-11 dark:text-red-400">
            {t('box_discard')}
          </Button>
        ) : <span />}
        <div className="flex gap-3">
          {(step === 1 || (step === 2 && !draft.sent)) && (
            <Button variant="outline" onClick={() => setStep(step - 1)} className="max-md:min-h-11">{t('box_back')}</Button>
          )}
          {step < 2 && (
            <Button
              disabled={step === 0 ? rows.length === 0 : !allGiven}
              onClick={() => setStep(step + 1)}
              className="gap-2 bg-warm-roast text-white hover:bg-coffee-fruit max-md:min-h-11"
            >
              {t(step === 0 ? 'box_step_give' : 'box_review')}
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
          {step === 2 && (
            <Button
              disabled={pack.isPending || (!draft.sent && !allGiven)}
              onClick={send}
              className="gap-2 bg-coffee-fruit text-white hover:bg-warm-roast max-md:min-h-11"
            >
              <PackageCheck className="h-4 w-4" />
              {pack.isPending ? t('loading') : t(draft.sent ? 'box_retry' : 'box_confirm')}
            </Button>
          )}
          {step === 3 && (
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
              preparation_method: creatingFor.grind,
              roast_level: 'Medium',
              bag_count: creatingFor.bags - bagsGiven(creatingFor),
              amount_grams: (creatingFor.bags - bagsGiven(creatingFor)) * creatingFor.bagG,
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

function RowTitle({ row, coffee, detail }: { row: BoxRow; coffee: string; detail: string }) {
  return (
    <div className="min-w-0 text-sm text-expresso">
      <p className="font-bold">{coffee}</p>
      <p>{detail}</p>
      <p className="text-xs text-expresso/60">
        {row.container} · {row.grams ?? row.bags * row.bagG} g
        {row.topUp && ` + ${row.topUp.container} · ${row.topUp.grams} g`}
      </p>
    </div>
  )
}

interface TakeCoffeeProps {
  stock: Stock
  rows: BoxRow[]
  coffeeName: (id: string) => string
  onAdd: (rows: BoxRow[]) => void
}

/** Choose a container, by its QR or from the list, and say which bags came out of it. */
function TakeCoffee({ stock, rows, coffeeName, onAdd }: TakeCoffeeProps) {
  const { t } = useTranslation()
  const { refetch } = useRoastAppStock()
  const [scanning, setScanning] = useState(false)
  const [code, setCode] = useState('')
  const [bags, setBags] = useState('')
  const [size, setSize] = useState('')
  const [grind, setGrind] = useState('')
  const [scale, setScale] = useState('')
  const [topUpFrom, setTopUpFrom] = useState('')

  const usable = stock.containers.filter((c) => containerCoffee(c, stock.lotCoffees))
  const container = usable.find((c) => c.codigo === code)
  const coffeeId = container ? containerCoffee(container, stock.lotCoffees)! : null
  const leftIn = (c: { codigo: string; gramos: number }) => c.gramos - gramsTaken(c.codigo, rows)

  const choose = (next: string) => {
    setCode(next)
    setTopUpFrom('')
  }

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
    choose(match.codigo)
  }

  const count = Math.floor(Number(bags)) || 0
  const bagG = Math.round(Number(size)) || 0
  const left = container ? leftIn(container) : 0
  const weighed = Number(scale) || null
  const whole = bagG > 0 ? Math.floor(left / bagG) : 0
  const rest = Math.round(left - whole * bagG)
  const isShort = count > 0 && bagG > 0 && (weighed ?? count * bagG) > left
  // Only the last bag can be finished with another container.
  const canTopUp = isShort && !weighed && count === whole + 1 && rest > 0
  const fillers = canTopUp && container
    ? containersFor(coffeeId, stock.containers, stock.lotCoffees).filter((c) => c.codigo !== code && leftIn(c) >= bagG - rest)
    : []
  const ready = container && coffeeId && count > 0 && bagG > 0 && grind && (!isShort || (canTopUp && topUpFrom))

  const add = () => {
    if (!container || !coffeeId) return
    const row = { container: code, coffeeId, bagG, grind, to: {} }
    onAdd(isShort
      ? [
          ...(whole > 0 ? [{ ...row, id: crypto.randomUUID(), bags: whole, grams: null, topUp: null }] : []),
          { ...row, id: crypto.randomUUID(), bags: 1, grams: rest, topUp: { container: topUpFrom, grams: bagG - rest } },
        ]
      : [{ ...row, id: crypto.randomUUID(), bags: count, grams: weighed, topUp: null }])
    setBags('')
    setSize('')
    setScale('')
    setTopUpFrom('')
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
        <Select value={code || null} onValueChange={(value) => choose(value ?? '')}>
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
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="box-bags">{t('pick_bags')}</Label>
              <Input id="box-bags" type="number" inputMode="numeric" min={1} value={bags} onChange={(e) => setBags(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="box-size">{t('box_bag_size')}</Label>
              <Input id="box-size" type="number" inputMode="numeric" min={1} value={size} onChange={(e) => setSize(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {BAG_SIZES.map((g) => (
              <Button
                key={g}
                size="sm"
                variant={bagG === g ? 'secondary' : 'outline'}
                aria-pressed={bagG === g}
                onClick={() => setSize(String(g))}
                className="max-md:min-h-11"
              >
                {formatWeight(g)}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="box-grind">{t('box_grind')}</Label>
              <Select value={grind || null} onValueChange={(value) => setGrind(value ?? '')}>
                <SelectTrigger id="box-grind" className="w-full border-warm-roast/30">
                  <SelectValue placeholder="—">{grind ? optionLabel(PREPARATION_METHODS, grind, t) : undefined}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PREPARATION_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{t(m.labelKey)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="box-scale">{t('pick_scale')}</Label>
              <Input id="box-scale" type="number" inputMode="decimal" min={0} step="any" value={scale} onChange={(e) => setScale(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-expresso/60">{t('box_scale_hint')}</p>

          {isShort && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-coffee-fruit">
                {weighed
                  ? t('pick_left').replace('{kg}', formatKg(left))
                  : t(canTopUp ? 'box_short_top_up' : 'box_short').replace('{count}', String(whole)).replace('{grams}', String(bagG - rest))}
              </p>
              {canTopUp && (fillers.length === 0 ? <p className="text-sm text-expresso/70">{t('box_no_fillers')}</p> : (
                <div className="flex flex-wrap gap-2">
                  {fillers.map((c) => (
                    <Button
                      key={c.codigo}
                      size="sm"
                      variant={topUpFrom === c.codigo ? 'secondary' : 'outline'}
                      aria-pressed={topUpFrom === c.codigo}
                      onClick={() => setTopUpFrom(c.codigo)}
                      className="max-md:min-h-11"
                    >
                      {c.codigo} · {t('pick_left').replace('{kg}', formatKg(leftIn(c)))}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
          )}

          <Button variant="outline" disabled={!ready} onClick={add} className="min-h-11 w-full gap-2">
            <Plus className="h-4 w-4" />
            {t('box_add')}
          </Button>
        </>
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

  const printAll = async () => {
    setPrintedAll(true)
    // One call per packing. It stops at the first problem: repeating prints again.
    for (const { line, part } of packed) {
      try {
        await printing.mutateAsync({ id: line.id, pedidoId: part.pedido_id })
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
          <StickerPrinting order={line} picking={part} />
        </section>
      ))}
      <p className="text-sm text-expresso/70">{t('box_print_later')}</p>
    </>
  )
}
