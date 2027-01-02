'use client'

import { useState } from 'react'
import { Calendar, CheckCircle, Coffee, DollarSign, PackageCheck } from 'lucide-react'
import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { GenericModal } from '@/components/ui/GenericModal'
import { StatusBadge } from '@/components/ui/status-badge'
import { OrderDetailsModal } from '@/components/OrderDetailsModal'
import { useOrderActions, usePickingRequired } from '@/hooks/use-order-actions'
import { useTranslation } from '@/i18n/LanguageProvider'
import { optionLabel, PREPARATION_METHODS, ROAST_LEVELS } from '@/config/orderOptions'
import { formatBags, formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { OrderWithCustomer, CustomerRecord, InventoryRecord, UserSettingsRecord } from '@/types'

interface OrderCardProps {
  order: OrderWithCustomer
  customers: CustomerRecord[]
  inventoryItems: InventoryRecord[]
  settings?: UserSettingsRecord
  /** Opens the picking form for this order. */
  onPick?: (order: OrderWithCustomer) => void
}

export function OrderCard({ order, customers, inventoryItems, settings, onPick }: OrderCardProps) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const { moveTo, togglePaid, isPending } = useOrderActions(order)
  const pickingRequired = usePickingRequired()

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: order.id })

  const isPaid = order.payment_status === 'paid'
  const nextStep =
    order.fulfillment_status === 'pending'
      ? pickingRequired
        ? { label: t('order_next_pick'), icon: PackageCheck, run: () => onPick?.(order) }
        : { label: t('order_next_pack'), icon: PackageCheck, run: () => moveTo('roasted') }
      : order.fulfillment_status === 'roasted'
        ? { label: t('order_next_deliver'), icon: CheckCircle, run: () => moveTo('delivered') }
        : null

  return (
    <Card
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), opacity: isDragging ? 0.4 : 1 }}
      className="w-full gap-0 border-warm-roast/20 transition-shadow hover:shadow-md"
    >
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="w-full cursor-pointer space-y-2 p-4 text-left active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-words font-heading text-lg leading-6 text-expresso">
            {order.customers?.full_name || t('order_unknown_customer')}
          </span>
          <span className="shrink-0 text-lg font-bold leading-6 text-expresso">
            {formatCurrency(order.total_price, settings)}
          </span>
        </div>

        <div className="flex items-start gap-2 text-sm text-expresso">
          <Coffee className="mt-0.5 h-4 w-4 shrink-0 text-coffee-fruit" />
          <div>
            <div className="font-bold">
              {formatBags(order)} · {order.inventory?.item_name ?? t('order_no_coffee')}
            </div>
            <div className="text-expresso/70">
              {optionLabel(PREPARATION_METHODS, order.preparation_method, t)}
              {/* Nearly every order is medium, so only the exceptions say it. */}
              {order.roast_level !== 'Medium' &&
                ` · ${t('order_form_roast_level')}: ${optionLabel(ROAST_LEVELS, order.roast_level, t)}`}
            </div>
          </div>
        </div>

        {order.origin_notes && (
          <p className="line-clamp-2 rounded-lg bg-warm-roast/5 px-2.5 py-1.5 text-sm text-expresso/80">
            {order.origin_notes}
          </p>
        )}

        <div className="flex items-center gap-2 text-xs text-expresso/70">
          <Calendar className="h-3.5 w-3.5" />
          {new Date(order.order_date).toLocaleDateString()}
          {order.picking && <StatusBadge tone="success">{t('pick_done')}</StatusBadge>}
        </div>
      </button>

      <div className="flex gap-2 border-t border-warm-roast/10 p-3">
        {nextStep && (
          <Button
            variant="secondary"
            onClick={nextStep.run}
            disabled={isPending}
            className="min-h-11 flex-1 gap-2 md:min-h-9"
          >
            <nextStep.icon className="h-4 w-4" />
            {nextStep.label}
          </Button>
        )}
        <Button
          variant={isPaid || nextStep ? 'outline' : 'secondary'}
          onClick={togglePaid}
          disabled={isPending}
          aria-pressed={isPaid}
          className={cn(
            'min-h-11 flex-1 gap-2 md:min-h-9',
            isPaid && 'border-transparent bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300'
          )}
        >
          {isPaid ? <CheckCircle className="h-4 w-4" /> : <DollarSign className="h-4 w-4" />}
          {isPaid ? t('order_paid') : t('order_mark_paid')}
        </Button>
      </div>

      <GenericModal
        variant="bare"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title={t('b2b_order_details')}
        contentClassName="sm:max-w-[480px]"
      >
        <OrderDetailsModal order={order} customers={customers} inventoryItems={inventoryItems} settings={settings} onClose={() => setIsOpen(false)} />
      </GenericModal>
    </Card>
  )
}
