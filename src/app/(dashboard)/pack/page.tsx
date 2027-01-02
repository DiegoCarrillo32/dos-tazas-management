'use client'

import { useCustomers, useInventory, useOrders, useRoastAppStock, useSettings } from '@/hooks/queries'
import { BoxPacking } from '@/components/BoxPacking'
import { LoadError } from '@/components/LoadError'
import { PageHeader } from '@/components/PageHeader'
import { PageSkeleton } from '@/components/Skeletons'
import { useTranslation } from '@/i18n/LanguageProvider'

export default function PackPage() {
  const { t } = useTranslation()
  const orders = useOrders()
  const customers = useCustomers()
  const inventory = useInventory()
  const stock = useRoastAppStock()
  const { data: settings } = useSettings()

  const queries = [orders, customers, inventory, stock]
  if (queries.some((q) => q.isLoading)) return <PageSkeleton rows={3} />

  const failed = queries.filter((q) => !q.data)
  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title={t('box_title')} subtitle={t('box_subtitle')} />
      {failed.length > 0 ? (
        <LoadError onRetry={() => failed.forEach((q) => q.refetch())} />
      ) : !stock.data?.enabled || !stock.data.picking ? (
        <p className="text-sm text-expresso/70">{t('pick_off')}</p>
      ) : (
        <BoxPacking
          stock={stock.data}
          orders={orders.data!}
          customers={customers.data!}
          inventoryItems={inventory.data!.filter((item) => item.category === 'green_coffee')}
          settings={settings}
        />
      )}
    </div>
  )
}
