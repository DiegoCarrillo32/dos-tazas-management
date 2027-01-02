'use client'

import { Archive, Leaf, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { useInventory, useRoastAppStock, useSetLotCoffee } from '@/hooks/queries'
import { useTranslation } from '@/i18n/LanguageProvider'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ResponsiveList, type ResponsiveListColumn } from '@/components/ui/responsive-list'
import { StatusBadge } from '@/components/ui/status-badge'
import { LoadError } from '@/components/LoadError'
import { formatKg, formatRoastDates } from '@/lib/format'
import type { RoastAppContainer, RoastAppGreenLot, RoastAppLotRef } from '@/types/roastApp'

/** Coffee balances from the roasting app. Renders nothing when the connection is off. */
export function RoastAppStock() {
  const { t } = useTranslation()
  const { data, isError, refetch } = useRoastAppStock()
  const { data: inventory } = useInventory()
  const setLotCoffee = useSetLotCoffee()

  if (isError) return <LoadError onRetry={() => refetch()} />
  if (!data?.enabled) return null

  const { containers, greenLots, lotCoffees } = data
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
          {c.sin_batch_pct > 0 && (
            <StatusBadge tone="neutral">{t('roast_app_no_batch').replace('{pct}', String(c.sin_batch_pct))}</StatusBadge>
          )}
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
    { id: 'roasted', header: t('roast_app_col_roasted'), cell: (c) => formatRoastDates(c.tostado) },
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

  // Roasted coffee can outlive its green lot, so containers count too.
  const lots = [
    ...new Map(
      [...greenLots, ...containers.filter((c) => !c.de_cliente).flatMap((c) => c.lotes)]
        .filter((l) => !('de_cliente' in l && l.de_cliente))
        .map((l) => [l.codigo, l as RoastAppLotRef])
    ).values(),
  ]
  const coffees = (inventory ?? []).filter((i) => i.category === 'green_coffee')

  const lotColumns: ResponsiveListColumn<RoastAppLotRef>[] = [
    {
      id: 'code',
      role: 'title',
      header: t('roast_app_col_lot'),
      cell: (l) => <span className="font-medium text-expresso">{l.codigo}</span>,
    },
    {
      id: 'name',
      role: 'meta',
      header: t('roast_app_col_coffee'),
      cell: (l) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {l.nombre}
          {!lotCoffees[l.codigo] && <StatusBadge tone="warning">{t('roast_app_unlinked')}</StatusBadge>}
        </span>
      ),
    },
    {
      id: 'coffee',
      header: t('roast_app_lot_coffee'),
      cardFullWidth: true,
      cell: (l) => (
        <select
          aria-label={`${t('roast_app_lot_coffee')}: ${l.codigo}`}
          value={lotCoffees[l.codigo] ?? ''}
          disabled={setLotCoffee.isPending}
          onChange={(e) =>
            setLotCoffee.mutate({ lotCode: l.codigo, inventoryId: e.target.value || null }, {
              onSuccess: () => toast.success(t('roast_app_lot_saved')),
              onError: (err) => toast.error(err.message),
            })
          }
          className="w-full max-md:min-h-11 bg-warm-roast/5 border border-warm-roast/10 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-coffee-fruit/20 text-expresso font-bold"
        >
          <option value="">{t('roast_app_unlinked')}</option>
          {coffees.map((i) => <option key={i.id} value={i.id}>{i.item_name}</option>)}
        </select>
      ),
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

      {lots.length > 0 && (
        <Card className="shadow-lg border-warm-roast/10">
          <CardHeader className="bg-white-pergamino dark:bg-card border-b border-warm-roast/5 dark:border-border py-4">
            <CardTitle className="text-xl font-heading text-expresso flex items-center gap-2">
              <Link2 className="h-5 w-5 text-coffee-fruit" />
              {t('roast_app_lots_title')}
            </CardTitle>
            <CardDescription className="text-expresso/60">{t('roast_app_lots_desc')}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <ResponsiveList
              data={lots}
              columns={lotColumns}
              rowKey={(l) => l.codigo}
              minTableWidth="min-w-full"
              caption={t('roast_app_lots_title')}
              emptyState={null}
            />
          </CardContent>
        </Card>
      )}
    </div>
  )
}
