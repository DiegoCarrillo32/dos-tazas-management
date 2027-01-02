'use client'

import { toast } from 'sonner'
import { useRoastAppStock, useUpdateFulfillment, useUpdatePayment } from '@/hooks/queries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { errorText } from '@/i18n/dictionaries'
import type { Delivery } from '@/utils/deliveries'
import type { FulfillmentStatus, PaymentStatus } from '@/types'

/**
 * Move or charge an order, with an undo in the toast: a changed order often
 * leaves the screen, so a wrong tap would otherwise be hard to find again.
 */
export function useOrderActions(delivery: Delivery) {
  const { t } = useTranslation()
  const fulfillment = useUpdateFulfillment()
  const payment = useUpdatePayment()

  const run = (action: () => Promise<unknown>, message: string, undo?: () => Promise<unknown>) =>
    action().then(
      () => {
        toast.success(message, undo && { action: { label: t('undo'), onClick: () => run(undo, t('undone')) } })
        return true
      },
      (err: Error) => {
        toast.error(errorText(t, err, 'order_update_failed'))
        return false
      }
    )

  // Any of its lines moves the whole order.
  const { id } = delivery.lines[0]
  const setStage = (status: FulfillmentStatus) => fulfillment.mutateAsync({ id, status })
  const setPayment = (status: PaymentStatus) => payment.mutateAsync({ id, status })

  return {
    isPending: fulfillment.isPending || payment.isPending,
    moveTo: (status: FulfillmentStatus) => {
      const previous = delivery.status
      const stage = t(STAGE_LABELS[status])
      return run(() => setStage(status), t('orders_moved_to').replace('{stage}', stage), status === 'pending' ? undefined : () => setStage(previous)) // picking may not allow it back
    },
    togglePaid: () => {
      const paid = delivery.payment === 'pending'
      return run(
        () => setPayment(paid ? 'paid' : 'pending'),
        t(paid ? 'order_marked_paid' : 'order_marked_unpaid'),
        () => setPayment(delivery.payment)
      )
    },
  }
}

export const STAGE_LABELS = {
  pending: 'orders_pending',
  roasted: 'orders_roasted',
  delivered: 'orders_delivered',
} as const

/**
 * Whether a pending order must be picked to move on. True while the roasting
 * app hasn't answered: the picking form then says so, instead of offering a
 * move the server would refuse.
 */
export function usePickingRequired(): boolean {
  const { data } = useRoastAppStock()
  return !data || (data.enabled && data.picking)
}
