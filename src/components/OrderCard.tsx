'use client'

import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useState, useEffect } from 'react'
import { Coffee, Phone, User, Calendar, DollarSign, Maximize2 } from 'lucide-react'
import type { FulfillmentStatus, PaymentStatus, OrderWithCustomer, CustomerRecord, InventoryRecord, UserSettingsRecord } from '@/types'
import { OrderDetailsModal } from './OrderDetailsModal'
import { useTranslation } from '@/i18n/LanguageProvider'
import { errorText } from '@/i18n/dictionaries'
import { useUpdateFulfillment, useUpdatePayment } from '@/hooks/queries'
import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { GenericModal } from '@/components/ui/GenericModal'
import { StatusBadge } from '@/components/ui/status-badge'
import { toast } from 'sonner'

interface OrderCardProps {
  order: OrderWithCustomer
  customers: CustomerRecord[]
  inventoryItems: InventoryRecord[]
  settings?: UserSettingsRecord
}

export function OrderCard({ order, customers, inventoryItems, settings }: OrderCardProps) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const [fulfillment, setFulfillment] = useState<FulfillmentStatus>(order.fulfillment_status)
  const [payment, setPayment] = useState<PaymentStatus>(order.payment_status)

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setFulfillment(order.fulfillment_status)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [order.fulfillment_status])

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setPayment(order.payment_status)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [order.payment_status])

  const fulfillmentMutation = useUpdateFulfillment()
  const paymentMutation = useUpdatePayment()

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: order.id,
  })

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.4 : 1,
  }

  const handlePaymentToggle = () => {
    const previous = payment
    const newStatus = payment === 'pending' ? 'paid' : 'pending'
    setPayment(newStatus)
    paymentMutation.mutate({ id: order.id, status: newStatus }, {
      onError: () => {
        setPayment(previous)
        toast.error(t('order_update_failed'))
      },
    })
  }

  const fulfillmentColors: Record<FulfillmentStatus, string> = {
    pending: 'bg-yellow-100 text-yellow-800 hover:bg-yellow-200 dark:bg-yellow-950/30 dark:text-yellow-300 dark:hover:bg-yellow-950/50',
    roasted: 'bg-orange-100 text-orange-800 hover:bg-orange-200 dark:bg-orange-950/30 dark:text-orange-300 dark:hover:bg-orange-950/50',
    delivered: 'bg-green-100 text-green-800 hover:bg-green-200 dark:bg-green-950/30 dark:text-green-300 dark:hover:bg-green-950/50'
  }

  const paymentColors: Record<PaymentStatus, string> = {
    pending: 'bg-red-100 text-red-800 hover:bg-red-200 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50',
    paid: 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50'
  }

  return (
    <>
      <Card 
        ref={setNodeRef}
        style={style}
        className="w-full min-h-[320px] flex flex-col shadow-md hover:shadow-lg transition-shadow border-warm-roast/20 overflow-hidden group"
      >
        <button type="button" onClick={() => setIsOpen(true)} className="cursor-grab active:cursor-grabbing text-left w-full flex-1 flex flex-col" {...attributes} {...listeners}>
          <CardHeader className="bg-white-pergamino border-b border-warm-roast/10 pt-4 pb-4 relative">
            <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-expresso/5 p-1.5 rounded-md">
              <Maximize2 className="h-4 w-4 text-expresso/50" />
            </div>
            <div className="flex justify-between items-start">
              <div>
                <CardTitle className="text-lg font-heading text-expresso flex items-center gap-2">
                  <User className="h-4 w-4" />
                  {order.customers?.full_name || t('order_unknown_customer')}
                </CardTitle>
                <p className="text-sm text-expresso/70 flex items-center gap-2 mt-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {new Date(order.order_date).toLocaleDateString()}
                </p>
                {order.picking && <StatusBadge tone="success" className="mt-2">{t('pick_done')}</StatusBadge>}
              </div>
              <div className="text-right mr-6">
                <div className="text-lg font-bold text-expresso">{settings?.currency_symbol || '$'}{Number(order.total_price).toFixed(2)}</div>
                <div className="text-xs text-expresso/60">{order.amount_grams}g</div>
                {order.total_cost != null && (
                  <div className="mt-1 flex items-center gap-1.5 justify-end">
                    <span className="text-[10px] font-bold text-expresso/50">{t('order_cost')}: {settings?.currency_symbol || '$'}{Number(order.total_cost).toFixed(2)}</span>
                    <span className={`whitespace-nowrap tracking-tight text-[9px] font-bold px-1.5 py-0.5 rounded-full ${Number(order.total_price) - Number(order.total_cost) >= 0 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-red-100 text-red-700 dark:bg-red-950/30 dark:text-red-300'}`}>
                      {Number(order.total_price) - Number(order.total_cost) >= 0 ? '+' : ''}{settings?.currency_symbol || '$'}{(Number(order.total_price) - Number(order.total_cost)).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </CardHeader>
          
          <CardContent className="pt-4 grid gap-2.5">
            {order.inventory?.item_name && (
              <div className="flex items-center gap-2 text-sm text-expresso bg-coffee-fruit/5 px-2.5 py-1.5 rounded-lg border border-coffee-fruit/10">
                <Coffee className="h-4 w-4 text-coffee-fruit" />
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xs text-expresso/60 font-bold">{t('order_form_coffee_bean').split(' (')[0]}:</span>
                  <span className="font-bold">{order.inventory.item_name}</span>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-warm-roast/5 p-2 rounded-lg border border-warm-roast/10 flex flex-col justify-center">
                <span className="text-expresso/50 font-bold uppercase tracking-wider text-[10px]">{t('order_form_roast_level')}</span>
                <span className="font-bold text-expresso mt-0.5">{order.roast_level}</span>
              </div>
              <div className="bg-warm-roast/5 p-2 rounded-lg border border-warm-roast/10 flex flex-col justify-center">
                <span className="text-expresso/50 font-bold uppercase tracking-wider text-[10px]">{t('order_form_preparation')}</span>
                <span className="font-bold text-expresso mt-0.5">{order.preparation_method}</span>
              </div>
            </div>

            {order.customers?.phone && (
              <div className="flex items-center gap-2 text-sm text-expresso/80">
                <Phone className="h-3.5 w-3.5" />
                {order.customers.phone}
              </div>
            )}

            {order.origin_notes && (
              <div className="text-xs bg-warm-roast/5 p-2 rounded-md italic text-expresso/80 mt-1 border border-warm-roast/10 line-clamp-2">
                &ldquo;{order.origin_notes}&rdquo;
              </div>
            )}
          </CardContent>
        </button>

      <CardFooter className="bg-expresso/5 flex gap-2 pt-4 justify-between border-t border-warm-roast/10 mt-auto">
        <Select
          value={fulfillment}
          onValueChange={(val) => {
            const previous = fulfillment;
            const newStatus = val as FulfillmentStatus;
            setFulfillment(newStatus);
            fulfillmentMutation.mutate({ id: order.id, status: newStatus }, {
              onError: (err) => {
                setFulfillment(previous);
                toast.error(errorText(t, err, 'order_update_failed'));
              },
            });
          }}
        >
          <SelectTrigger size="sm" className={`flex-1 max-md:min-h-11 h-7 py-0 text-[0.8rem] font-bold px-2.5 border-transparent transition-colors rounded-[12px] [&>svg]:size-3.5 ${fulfillmentColors[fulfillment]}`}>
            <SelectValue>{fulfillment === 'pending' ? t('orders_pending') : fulfillment === 'roasted' ? t('orders_roasted') : t('orders_delivered')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">{t('orders_pending')}</SelectItem>
            <SelectItem value="roasted">{t('orders_roasted')}</SelectItem>
            <SelectItem value="delivered">{t('orders_delivered')}</SelectItem>
          </SelectContent>
        </Select>
        <Button 
          variant="outline" 
          size="sm" 
          onClick={handlePaymentToggle}
          disabled={paymentMutation.isPending}
          className={`flex-1 max-md:min-h-11 transition-colors border-transparent ${paymentColors[payment]}`}
        >
          <DollarSign className="h-3.5 w-3.5 mr-1" />
          {payment === 'pending' ? t('order_unpaid') : t('order_paid')}
        </Button>
      </CardFooter>

      <GenericModal
        variant="bare"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title="Order Details"
        contentClassName="sm:max-w-[480px]"
      >
        <OrderDetailsModal order={order} customers={customers} inventoryItems={inventoryItems} settings={settings} onClose={() => setIsOpen(false)} />
      </GenericModal>
    </Card>
  </>
  )
}
