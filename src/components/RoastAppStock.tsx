'use client'

import { Archive, Leaf } from 'lucide-react'
import { useRoastAppStock } from '@/hooks/queries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ResponsiveList, type ResponsiveListColumn } from '@/components/ui/responsive-list'
import { StatusBadge } from '@/components/ui/status-badge'
import { LoadError } from '@/components/LoadError'
import { formatKg } from '@/lib/format'
import type { RoastAppContainer, RoastAppGreenLot } from '@/types/roastApp'

// Plain dates: going through Date would shift them a day in Costa Rica.
const formatDay = (day: string) => day.split('-').reverse().join('/')

const formatRoasted = (roasted: RoastAppContainer['tostado']) => {
  if (!roasted) return '—'
  return roasted.desde === roasted.hasta
    ? formatDay(roasted.hasta)
    : `${formatDay(roasted.desde)} – ${formatDay(roasted.hasta)}`
}

/** Read-only coffee balances from the roasting app. Renders nothing when the connection is off. */
export function RoastAppStock() {
  const { t } = useTranslation()
  const { data, isError, refetch } = useRoastAppStock()

  if (isError) return <LoadError onRetry={() => refetch()} />
  if (!data?.enabled) return null

  const { containers, greenLots } = data
  const totalKg = (rows: { gramos: number }[]) => formatKg(rows.reduce((sum, r) => sum + r.gramos, 0))

  const containerColumns: ResponsiveListColumn<RoastAppContainer>[] = [
    {
      id: 'coffee',
      role: 'title',
      header: t('roast_app_col_coffee'),
      cell: (c) => <span className="font-medium text-expresso">{c.cafe ?? '—'}</span>,
    },
    {
      id: 'code',
      role: 'meta',
      header: t('roast_app_col_container'),
      cell: (c) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {c.codigo}
          {c.primero && <StatusBadge tone="warning">{t('roast_app_use_first')}</StatusBadge>}
          {c.de_cliente && <StatusBadge tone="neutral">{t('roast_app_customer_coffee')}</StatusBadge>}
        </span>
      ),
    },
    {
      id: 'grams',
      header: t('roast_app_col_left'),
      cell: (c) => <span className="font-bold text-expresso">{formatKg(c.gramos)}</span>,
    },
    { id: 'roasted', header: t('roast_app_col_roasted'), cell: (c) => formatRoasted(c.tostado) },
    { id: 'lots', header: t('roast_app_col_lot'), cell: (c) => c.lotes.map((l) => l.codigo).join(', ') || '—' },
    { id: 'agtron', header: 'Agtron', cell: (c) => c.agtron ?? '—' },
  ]

  const greenColumns: ResponsiveListColumn<RoastAppGreenLot>[] = [
    {
      id: 'name',
      role: 'title',
      header: t('roast_app_col_coffee'),
      cell: (l) => <span className="font-medium text-expresso">{l.nombre}</span>,
    },
    {
      id: 'code',
      role: 'meta',
      header: t('roast_app_col_lot'),
      cell: (l) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {l.codigo}
          {l.de_cliente && <StatusBadge tone="neutral">{t('roast_app_customer_coffee')}</StatusBadge>}
        </span>
      ),
    },
    {
      id: 'grams',
      header: t('roast_app_col_left'),
      cell: (l) => <span className="font-bold text-expresso">{formatKg(l.gramos)}</span>,
    },
  ]

  return (
    <div className="flex flex-col gap-6 mb-6">
      <Card className="shadow-lg border-warm-roast/10">
        <CardHeader className="bg-white-pergamino dark:bg-card border-b border-warm-roast/5 dark:border-border py-4">
          <CardTitle className="text-xl font-heading text-expresso flex items-center gap-2">
            <Archive className="h-5 w-5 text-coffee-fruit" />
            {t('roast_app_roasted_title')}
          </CardTitle>
          <CardDescription className="text-expresso/60">
            {t('roast_app_total').replace('{total}', totalKg(containers))}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <ResponsiveList
            data={containers}
            columns={containerColumns}
            rowKey={(c) => c.codigo}
            caption={t('roast_app_roasted_title')}
            emptyState={t('roast_app_no_containers')}
          />
        </CardContent>
      </Card>

      <Card className="shadow-lg border-warm-roast/10">
        <CardHeader className="bg-white-pergamino dark:bg-card border-b border-warm-roast/5 dark:border-border py-4">
          <CardTitle className="text-xl font-heading text-expresso flex items-center gap-2">
            <Leaf className="h-5 w-5 text-coffee-fruit" />
            {t('roast_app_green_title')}
          </CardTitle>
          <CardDescription className="text-expresso/60">
            {t('roast_app_total').replace('{total}', totalKg(greenLots))}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <ResponsiveList
            data={greenLots}
            columns={greenColumns}
            rowKey={(l) => l.id}
            minTableWidth="min-w-full"
            caption={t('roast_app_green_title')}
            emptyState={t('roast_app_no_green')}
          />
        </CardContent>
      </Card>
    </div>
  )
}
