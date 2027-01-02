'use client'
import { useState } from 'react'
import { OrderCard } from '@/components/OrderCard'
import type { OrderWithCustomer, CustomerRecord, InventoryRecord, UserSettingsRecord, FulfillmentStatus } from '@/types'
import { useTranslation } from '@/i18n/LanguageProvider'
import { DndContext, useSensor, useSensors, PointerSensor, DragEndEvent, useDroppable } from '@dnd-kit/core'
import { restrictToWindowEdges } from '@dnd-kit/modifiers'
import { useUpdateFulfillment } from '@/hooks/queries'
import { errorText } from '@/i18n/dictionaries'
import { PickDeliveryForm } from '@/components/OrderPickingSection'
import { GenericModal } from '@/components/ui/GenericModal'
import { usePickingRequired } from '@/hooks/use-order-actions'
import { formatCurrency } from '@/lib/format'
import { groupDeliveries, type Delivery } from '@/utils/deliveries'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

interface ColumnBodyProps {
  title: string
  items: Delivery[]
  customers: CustomerRecord[]
  inventoryItems: InventoryRecord[]
  settings?: UserSettingsRecord
  color: string
  emptyText: string
  onPick: (delivery: Delivery) => void
}

/** The column's contents. Knows nothing about dropping — see DroppableColumn. */
const ColumnBody = ({ title, items, customers, inventoryItems, settings, color, emptyText, onPick, isOver = false }: ColumnBodyProps & { isOver?: boolean }) => {
  const { t } = useTranslation()
  const owed = items
    .flatMap((d) => d.lines)
    .filter((l) => l.payment_status === 'pending')
    .reduce((sum, l) => sum + Number(l.total_price), 0)

  return (
    <div
      className={cn(
        'flex flex-col gap-4 transition-all duration-200 md:min-h-[500px] md:rounded-xl md:border md:p-4 md:shadow-inner',
        isOver
          ? 'border-coffee-fruit bg-coffee-fruit/5 ring-2 ring-coffee-fruit/20 scale-[1.01]'
          : cn('border-warm-roast/10', color)
      )}
    >
      {/* On the phone the selected tab already names the column. */}
      <div>
        <h2 className="hidden items-center justify-between font-heading text-xl text-expresso md:flex">
          {title}
          <span className="rounded-full bg-white-pergamino px-3 py-1 font-sans text-sm font-bold text-expresso shadow-sm">
            {items.length}
          </span>
        </h2>
        {owed > 0 && (
          <p className="text-sm text-expresso/70">
            {t('orders_to_collect')}: <span className="font-bold text-expresso">{formatCurrency(owed, settings)}</span>
          </p>
        )}
      </div>
      {items.map(delivery => <OrderCard key={delivery.id} delivery={delivery} customers={customers} inventoryItems={inventoryItems} settings={settings} onPick={onPick} />)}
      {items.length === 0 && (
        <div className="text-sm text-expresso/60 text-center py-12 border-2 border-dashed border-warm-roast/20 rounded-lg bg-card/50">
          {emptyText}
        </div>
      )}
    </div>
  )
}

/**
 * Only the desktop board is droppable. The mobile branch renders ColumnBody
 * directly: it sits outside the DndContext, so calling useDroppable there was a
 * silent no-op that merely looked like it worked.
 */
const DroppableColumn = ({ status, ...props }: ColumnBodyProps & { status: FulfillmentStatus }) => {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <div ref={setNodeRef}>
      <ColumnBody {...props} isOver={isOver} />
    </div>
  )
}

export function OrdersBoard({ orders, customers, inventoryItems, settings }: { orders: OrderWithCustomer[], customers: CustomerRecord[], inventoryItems: InventoryRecord[], settings?: UserSettingsRecord }) {
  const { t } = useTranslation()
  const [activeStatus, setActiveStatus] = useState<FulfillmentStatus>('pending')

  const deliveries = groupDeliveries(orders)
  const byStatus: Record<FulfillmentStatus, Delivery[]> = {
    pending: deliveries.filter(d => d.status === 'pending'),
    roasted: deliveries.filter(d => d.status === 'roasted'),
    delivered: deliveries.filter(d => d.status === 'delivered'),
  }

  const columns: { status: FulfillmentStatus; title: string; color: string }[] = [
    { status: 'pending', title: t('orders_pending'), color: 'md:bg-yellow-50/50 md:dark:bg-yellow-950/10' },
    { status: 'roasted', title: t('orders_roasted'), color: 'md:bg-orange-50/50 md:dark:bg-orange-950/10' },
    { status: 'delivered', title: t('orders_delivered'), color: 'md:bg-green-50/50 md:dark:bg-green-950/10' },
  ]

  const fulfillmentMutation = useUpdateFulfillment()
  const pickingRequired = usePickingRequired()
  const [picking, setPicking] = useState<Delivery | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    })
  )

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (over && active.id) {
      const newStatus = over.id as FulfillmentStatus

      const delivery = deliveries.find(d => d.id === active.id)
      if (delivery?.status === 'pending' && newStatus !== 'pending' && pickingRequired) {
        setPicking(delivery)
      } else if (delivery && delivery.status !== newStatus) {
        fulfillmentMutation.mutate({ id: delivery.lines[0].id, status: newStatus }, {
          onError: (err) => toast.error(errorText(t, err, 'order_update_failed')),
        })
      }
    }
  }

  return (
    <>
      {/* Mobile: one column at a time, picked from a segmented control. */}
      <div className="md:hidden">
        <div
          role="tablist"
          aria-label={t('orders_title')}
          className="mb-6 flex w-full gap-1 rounded-full border border-warm-roast/10 bg-card p-1"
        >
          {columns.map(({ status, title }) => {
            const isActive = activeStatus === status
            return (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveStatus(status)}
                className={cn(
                  'flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-bold transition-all',
                  isActive
                    ? 'bg-white-pergamino text-expresso shadow-sm'
                    : 'text-expresso/60 hover:text-expresso'
                )}
              >
                <span className="truncate">{title}</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px]',
                    isActive ? 'bg-coffee-fruit text-white' : 'bg-warm-roast/10 text-expresso/70'
                  )}
                >
                  {byStatus[status].length}
                </span>
              </button>
            )
          })}
        </div>

        {columns
          .filter(({ status }) => status === activeStatus)
          .map(({ status, title, color }) => (
            <ColumnBody
              key={status}
              title={title}
              color={color}
              emptyText={t('orders_no_stage_orders')}
              items={byStatus[status]}
              customers={customers}
              inventoryItems={inventoryItems}
              settings={settings}
              onPick={setPicking}
            />
          ))}
      </div>

      {/* Desktop: the full board, with drag between columns. */}
      <DndContext sensors={sensors} onDragEnd={handleDragEnd} modifiers={[restrictToWindowEdges]}>
        <div className="hidden md:grid md:grid-cols-3 gap-6">
          {columns.map(({ status, title, color }) => (
            <DroppableColumn
              key={status}
              status={status}
              title={title}
              color={color}
              emptyText={t('orders_no_stage_orders')}
              items={byStatus[status]}
              customers={customers}
              inventoryItems={inventoryItems}
              settings={settings}
              onPick={setPicking}
            />
          ))}
        </div>
      </DndContext>

      <GenericModal
        variant="bare"
        isOpen={!!picking}
        onClose={() => setPicking(null)}
        title={t('pick_title')}
        contentClassName="sm:max-w-[480px]"
      >
        {picking && <PickDeliveryForm lines={picking.lines} onClose={() => setPicking(null)} />}
      </GenericModal>
    </>
  )
}
