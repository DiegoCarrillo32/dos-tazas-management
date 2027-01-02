'use client'

import { useOrders, useCustomers, useInventory, useRoastAppStock, useSettings } from '@/hooks/queries'
import { OrdersBoard } from '@/components/OrdersBoard'
import { Button, buttonVariants } from '@/components/ui/button'
import Link from 'next/link'
import { Plus, FileDown, PackageCheck } from 'lucide-react'
import { OrderForm } from '@/components/OrderForm'
import { PageSkeleton } from '@/components/Skeletons'
import { useTranslation } from '@/i18n/LanguageProvider'
import { FormModal } from '@/components/ui/GenericModal'
import { PageHeader } from '@/components/PageHeader'
import { exportOrdersPdf } from '@/utils/exportOrdersPdf'
import { cn } from '@/lib/utils'
import { LoadError } from '@/components/LoadError'

export default function OrdersPage() {
  const { t } = useTranslation()
  const { data: orders, isLoading: loadingOrders, isError, refetch } = useOrders()
  const { data: customers, isLoading: loadingCustomers } = useCustomers()
  const { data: inventoryItems, isLoading: loadingInventory } = useInventory()
  const { data: settings } = useSettings()

  const { data: roastApp } = useRoastAppStock()
  const canPack = roastApp?.enabled && roastApp.picking

  const isLoading = loadingOrders || loadingCustomers || loadingInventory

  if (isLoading) {
    return <PageSkeleton rows={3} />
  }

  const coffeeInventory = (inventoryItems || []).filter(item => item.category === 'green_coffee')

  return (
    <div className="w-full max-w-7xl mx-auto">
      <PageHeader
        title={t('orders_title')}
        subtitle={t('orders_subtitle')}
        action={
          <div className="flex items-center gap-2 max-sm:w-full max-sm:flex-row-reverse max-sm:flex-wrap">
            <Button
              variant="outline"
              onClick={() => exportOrdersPdf(orders || [], settings, t)}
              disabled={!orders || orders.length === 0}
              className="border-warm-roast/30 text-warm-roast hover:bg-warm-roast/5 gap-2 rounded-full px-6 max-sm:min-h-11"
            >
              <FileDown className="h-5 w-5" />
              <span className="max-sm:sr-only font-bold">{t('orders_export_pdf')}</span>
            </Button>
            <FormModal
              title={t('orders_create_new') || "Create New Order"}
              contentClassName="sm:max-w-[480px]"
              trigger={
                <Button className="bg-warm-roast hover:bg-coffee-fruit text-white gap-2 shadow-sm rounded-full px-6 max-sm:min-h-11 max-sm:flex-1">
                  <Plus className="h-5 w-5" />
                  <span className="font-bold">{t('orders_new')}</span>
                </Button>
              }
            >
              {(close) => <OrderForm customers={customers || []} inventoryItems={coffeeInventory} settings={settings} onSuccess={close} onCancel={close} />}
            </FormModal>
            {canPack && (
              <Link
                href="/pack"
                className={cn(buttonVariants({ variant: 'outline' }), 'gap-2 rounded-full border-warm-roast/30 px-6 font-bold text-warm-roast max-sm:min-h-11 max-sm:w-full')}
              >
                <PackageCheck className="h-5 w-5" />
                {t('box_title')}
              </Link>
            )}
          </div>
        }
      />

      {isError && <LoadError onRetry={() => refetch()} />}

      <OrdersBoard orders={orders || []} customers={customers || []} inventoryItems={coffeeInventory} settings={settings} />
    </div>
  )
}
