'use client'

import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { inventorySchema } from '@/lib/schemas'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FormCard } from '@/components/ui/form-card'
import type { InventoryRecord, UserSettingsRecord } from '@/types'
import { useTranslation } from '@/i18n/LanguageProvider'
import { useCreateInventoryItem, useRoastAppStock, useUpdateInventoryItem } from '@/hooks/queries'
import { roastLossPercentage as calculateRoastLossPercentage } from '@/utils/calculations'
import { toast } from 'sonner'



type InventoryFormValues = z.infer<typeof inventorySchema>

interface InventoryFormProps {
  initialData?: InventoryRecord
  settings?: UserSettingsRecord
  onSuccess?: () => void
  onCancel?: () => void
  inline?: boolean
}

export function InventoryForm({ initialData, settings, onSuccess, onCancel, inline = false }: InventoryFormProps) {
  const { t } = useTranslation()
  const { data: roastApp } = useRoastAppStock()

  const { register, handleSubmit, control, watch, setValue, formState: { errors }, reset } = useForm<InventoryFormValues>({
    resolver: zodResolver(inventorySchema),
    defaultValues: {
      item_name: initialData?.item_name || '',
      category: initialData?.category || 'green_coffee',
      stock_grams: initialData?.stock_grams ?? ('' as unknown as number),
      cost_per_kg: initialData?.cost_per_kg ?? ('' as unknown as number),
      cost_currency: initialData?.cost_currency ?? null,
      notes: initialData?.notes || '',
      low_stock_threshold_kg: initialData?.low_stock_threshold_kg ?? ('' as unknown as number),
    }
  })

  // eslint-disable-next-line react-hooks/incompatible-library
  const category = watch('category')
  // Counted in the roasting app, so there is nothing to write down here.
  const countedElsewhere = category === 'green_coffee' && !!roastApp?.enabled
  const stockGrams = watch('stock_grams')
  const costCurrency = watch('cost_currency')

  const defaultSymbol = settings?.currency_symbol || '$'
  const usdSymbol = '$'
  // Available currency options: user's default + USD (deduplicated)
  const currencyOptions = defaultSymbol === usdSymbol
    ? [{ symbol: usdSymbol, label: 'USD' }]
    : [
        { symbol: defaultSymbol, label: 'Default' },
        { symbol: usdSymbol, label: 'USD' },
      ]
  const activeCurrency = costCurrency ?? defaultSymbol

  const createMutation = useCreateInventoryItem()
  const updateMutation = useUpdateInventoryItem()
  const isPending = createMutation.isPending || updateMutation.isPending

  const roastLossPercentage = settings ? calculateRoastLossPercentage(settings) : 20
  const lossRatio = 1 - (roastLossPercentage / 100)

  // Calculate estimated yield immediately for the UI
  const rawGrams = Number(stockGrams) || 0
  const estimatedRoastedYield = Math.floor(rawGrams * lossRatio)

  const onSubmit = (data: InventoryFormValues) => {
    const payload = {
      item_name: data.item_name,
      category: data.category,
      stock_grams: data.stock_grams,
      cost_per_kg: data.cost_per_kg || null,
      cost_currency: data.cost_currency || null,
      notes: data.notes || null,
      low_stock_threshold_kg: data.low_stock_threshold_kg || null,
    }

    const onMutationSuccess = () => {
      toast.success(initialData ? t('inv_toast_updated') : t('inv_toast_created'))
      if (onSuccess) onSuccess()
      if (!onSuccess && !initialData) {
        reset()
      }
    }

    const onMutationError = (err: Error) => {
      toast.error(err.message || t('inv_toast_error'))
    }

    if (initialData?.id) {
      // Unchanged stock is left out so a stale form value can't overwrite
      // deductions made by orders while the form was open.
      const { stock_grams, ...rest } = payload
      const params = countedElsewhere || stock_grams === initialData.stock_grams ? rest : payload
      updateMutation.mutate(
        { id: initialData.id, params },
        { onSuccess: onMutationSuccess, onError: onMutationError }
      )
    } else {
      createMutation.mutate(payload, {
        onSuccess: onMutationSuccess,
        onError: onMutationError,
      })
    }
  }

  const submit = (e?: React.BaseSyntheticEvent) => {
    // These fields aren't shown, and an old balance below zero would block the form.
    if (countedElsewhere) {
      setValue('stock_grams', Math.max(0, initialData?.stock_grams ?? 0))
      setValue('low_stock_threshold_kg', initialData?.low_stock_threshold_kg ?? null)
    }
    return handleSubmit(onSubmit)(e)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (inline && e.key === 'Enter') {
      e.preventDefault()
      submit()
    }
  }

  const title = initialData ? t('inv_form_edit') : t('inv_form_add')

  const footer = (
    <>
      {onCancel && (
        <Button type="button" variant="outline" size={inline ? "sm" : "default"} onClick={onCancel} disabled={isPending} className="text-expresso">
          {t('cancel')}
        </Button>
      )}
      <Button type="submit" size={inline ? "sm" : "default"} disabled={isPending} className="bg-coffee-fruit hover:bg-warm-roast text-white">
        {isPending ? t('loading') : t('inv_form_save')}
      </Button>
    </>
  )

  return (
    <form onSubmit={submit} onKeyDown={handleKeyDown} className="w-full">
      <FormCard inline={inline} title={title} footer={footer}>
        <div className="space-y-2">
          <Label htmlFor="item_name" className="text-expresso">{t('inv_form_name')} <span className="text-red-500">*</span></Label>
          <Input 
            id="item_name" 
            placeholder={t('inv_form_name_placeholder')} 
            {...register('item_name')}
            className=""
          />
          {errors.item_name && <p className="text-red-500 text-xs font-medium">{errors.item_name.message}</p>}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="category" className="text-expresso">{t('inv_form_category')}</Label>
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="border-warm-roast/30 focus:ring-coffee-fruit">
                    <SelectValue placeholder={t('inv_form_select_cat')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="green_coffee">{t('inv_form_cat_green')}</SelectItem>
                    <SelectItem value="supplies">{t('inv_form_cat_merch')}</SelectItem>
                    <SelectItem value="equipment">{t('inv_form_cat_equipment')}</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
            {errors.category && <p className="text-red-500 text-xs font-medium">{errors.category.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cost_per_kg" className="text-expresso">{t('inv_form_cost')}</Label>
            <div className="flex gap-1">
              {currencyOptions.length > 1 && (
                <div className="flex rounded-md border border-warm-roast/30 overflow-hidden shrink-0">
                  {currencyOptions.map((opt) => (
                    <button
                      key={opt.symbol}
                      type="button"
                      onClick={() => setValue('cost_currency', activeCurrency === opt.symbol ? null : opt.symbol)}
                      className={`px-2.5 py-1.5 text-xs font-bold transition-colors ${
                        activeCurrency === opt.symbol
                          ? 'bg-warm-roast text-white'
                          : 'bg-transparent text-expresso/60 hover:bg-warm-roast/10'
                      }`}
                    >
                      {opt.symbol}
                    </button>
                  ))}
                </div>
              )}
              {currencyOptions.length === 1 && (
                <span className="inline-flex items-center px-2.5 rounded-md border border-warm-roast/30 text-xs font-bold text-expresso/60 bg-warm-roast/5">
                  {activeCurrency}
                </span>
              )}
              <Input
                id="cost_per_kg"
                type="number"
                step="0.01"
                placeholder="0.00"
                {...register('cost_per_kg', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
                className="flex-1"
              />
            </div>
            {errors.cost_per_kg && <p className="text-red-500 text-xs font-medium">{errors.cost_per_kg.message}</p>}
          </div>
        </div>

        {countedElsewhere ? (
          <p className="text-sm text-expresso/70">{t('inv_form_counted_elsewhere')}</p>
        ) : (<div className="space-y-2">
          <Label htmlFor="stock_grams" className="text-expresso">
            {category === 'green_coffee' ? t('inv_form_raw_stock') : t('inv_form_quantity')} <span className="text-red-500">*</span>
          </Label>
          <Input 
            id="stock_grams" 
            type="number"
            placeholder={category === 'green_coffee' ? "e.g. 20000" : "e.g. 50"}
            {...register('stock_grams', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
            className=""
          />
          {errors.stock_grams && <p className="text-red-500 text-xs font-medium">{errors.stock_grams.message}</p>}
          
          {category === 'green_coffee' && !Number.isNaN(rawGrams) && rawGrams > 0 && (
            <p className="text-xs text-expresso/70 font-medium">
              {t('inv_form_yield_est').replace('{loss}', roastLossPercentage.toFixed(1))} <span className="text-coffee-fruit font-bold">{(estimatedRoastedYield / 1000).toFixed(2)} kg</span>
            </p>
          )}
        </div>)}

        {category === 'green_coffee' && !countedElsewhere && (
          <div className="space-y-2">
            <Label htmlFor="low_stock_threshold_kg" className="text-expresso">
              {t('inv_form_low_stock_threshold')}
            </Label>
            <Input
              id="low_stock_threshold_kg"
              type="number"
              step="0.1"
              min="0"
              placeholder="e.g. 50 — alert when available lots drop below this"
              {...register('low_stock_threshold_kg', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
            />
            {errors.low_stock_threshold_kg && <p className="text-red-500 text-xs font-medium">{errors.low_stock_threshold_kg.message}</p>}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="notes" className="text-expresso">{t('inv_form_notes')}</Label>
          <Input
            id="notes"
            placeholder={t('inv_form_notes_placeholder')}
            {...register('notes')}
            className=""
          />
          {errors.notes && <p className="text-red-500 text-xs font-medium">{errors.notes.message}</p>}
        </div>
      </FormCard>
    </form>
  )
}
