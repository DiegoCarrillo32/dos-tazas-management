"use client";

import { useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { b2bOrderSchema, orderSchema } from "@/lib/schemas";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { CustomerForm } from "@/components/CustomerForm";
import { FormCard } from "@/components/ui/form-card";
import { GenericModal } from "@/components/ui/GenericModal";
import type { CustomerRecord, OrderInsertParams, InventoryRecord, UserSettingsRecord } from "@/types";
import { useTranslation } from "@/i18n/LanguageProvider";
import { useCreateOrder, useUpdateOrder, usePartners, usePartnerPricing, useBagTypes } from '@/hooks/queries';
import { errorText } from "@/i18n/dictionaries";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/format";
import { PREPARATION_METHODS, ROAST_LEVELS } from "@/config/orderOptions";
import { roastLossPercentage as calculateRoastLossPercentage } from "@/utils/calculations";



type OrderFormValues = z.infer<typeof orderSchema>;

interface OrderFormProps {
  customers: CustomerRecord[];
  inventoryItems?: InventoryRecord[];
  settings?: UserSettingsRecord;
  initialData?: OrderInsertParams & { id?: string };
  onSuccess?: () => void;
  onCancel?: () => void;
  isB2B?: boolean;
}

export function OrderForm({
  customers: initialCustomers,
  inventoryItems = [],
  settings,
  initialData,
  onSuccess,
  onCancel,
  isB2B = false,
}: OrderFormProps) {
  const { t } = useTranslation();

  const [customersList, setCustomersList] = useState(initialCustomers);
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);

  const {
    control,
    handleSubmit,
    setValue,
    register,
    reset,
    watch,
    formState: { errors, touchedFields },
  } = useForm<OrderFormValues>({
    // The B2B form has no customer picker, so it needs the extra rule that a
    // partner or a company name must identify the buyer.
    resolver: zodResolver(isB2B ? b2bOrderSchema : orderSchema),
    defaultValues: initialData
      ? {
          customer_id: initialData.customer_id,
          inventory_id: initialData.inventory_id || undefined,
          preparation_method: initialData.preparation_method,
          roast_level: initialData.roast_level,
          amount_grams: initialData.amount_grams,
          bag_count: initialData.bag_count || 1,
          bag_type_id: initialData.bag_type_id || undefined,
          total_price: initialData.total_price || 0,
          origin_notes: initialData.origin_notes || "",
          pos_reference: initialData.pos_reference || "",
          company_name: initialData.company_name || "",
          partner_id: initialData.partner_id || undefined,
        }
      : {
          customer_id: isB2B ? "B2B_AUTO" : "",
          inventory_id: undefined,
          preparation_method: "Whole Bean",
          roast_level: "Medium",
          amount_grams: 250,
          bag_count: 1,
          bag_type_id: undefined,
          total_price: 0,
          origin_notes: "",
          pos_reference: "",
          company_name: "",
          partner_id: undefined,
        },
  });

  const createMutation = useCreateOrder();
  const updateMutation = useUpdateOrder();
  const { data: partnersData } = usePartners();
  const partners = Array.isArray(partnersData) ? partnersData : [];
  const { data: bagTypes } = useBagTypes();
  const isPending = createMutation.isPending || updateMutation.isPending;

  const roastLossPercentage = settings ? calculateRoastLossPercentage(settings) : 20;

  // --- B2B custom pricing ------------------------------------------------
  // When the roaster has a price/kg on file for this partner + bean, prefill
  // the total instead of making them do the arithmetic. Only while they have
  // not typed a price themselves, and never when editing an existing order.
  const selectedPartnerId = watch('partner_id') || '';
  const selectedInventoryId = watch('inventory_id') || '';
  const watchedAmountGrams = watch('amount_grams');
  const { data: partnerPricing } = usePartnerPricing(isB2B ? selectedPartnerId : '');

  const customPricePerKg = isB2B && selectedInventoryId
    ? partnerPricing?.find((row) => row.inventory_id === selectedInventoryId)?.price_per_kg ?? null
    : null;

  const autoTotalPrice = customPricePerKg != null && Number(watchedAmountGrams) > 0
    ? Math.round((Number(watchedAmountGrams) / 1000) * Number(customPricePerKg) * 100) / 100
    : null;

  const priceIsUserEdited = !!touchedFields.total_price;

  useEffect(() => {
    if (initialData?.id) return;
    if (priceIsUserEdited) return;
    if (autoTotalPrice == null) return;
    setValue('total_price', autoTotalPrice);
  }, [autoTotalPrice, initialData?.id, priceIsUserEdited, setValue]);

  const handleCustomerCreated = (newCustomer: CustomerRecord) => {
    setCustomersList((prev) => [...prev, newCustomer]);
    setValue('customer_id', newCustomer.id, { shouldValidate: true });
    setIsCreatingCustomer(false);
  };

  const onSubmit = (data: OrderFormValues) => {
    const payload = {
      customer_id: data.customer_id,
      preparation_method: data.preparation_method,
      roast_level: data.roast_level,
      amount_grams: data.amount_grams,
      total_price: data.total_price,
      origin_notes: data.origin_notes || null,
      pos_reference: data.pos_reference?.trim() || null,
      inventory_id: data.inventory_id || null,
      bag_count: data.bag_count,
      bag_type_id: data.bag_type_id || null,
      company_name: data.company_name || null,
      partner_id: data.partner_id || null,
    };

    const onMutationSuccess = (result?: { stock_went_negative?: boolean }) => {
      toast.success(initialData?.id ? t('of_order_updated') : t('of_order_created'));
      if (result?.stock_went_negative) toast.warning(t('order_stock_negative'));
      if (onSuccess) onSuccess();
      if (!onSuccess && !initialData) {
        reset();
      }
    };

    const onMutationError = (err: Error) => {
      toast.error(errorText(t, err, 'of_order_failed'));
    };

    if (initialData?.id) {
      updateMutation.mutate(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { id: initialData.id, params: payload as any },
        { onSuccess: onMutationSuccess, onError: onMutationError }
      );
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      createMutation.mutate(payload as any, {
        onSuccess: onMutationSuccess,
        onError: onMutationError,
      });
    }
  };

  const title = initialData?.id ? t('order_form_edit') : t('order_form_new');

  const footer = (
    <>
      {onCancel && (
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isPending}
          className="text-expresso"
        >
          {t('cancel')}
        </Button>
      )}
      <Button
        type="submit"
        disabled={isPending}
        className="bg-coffee-fruit hover:bg-warm-roast text-white"
      >
        {isPending
          ? t('loading')
          : initialData?.id
            ? t('order_form_update')
            : t('order_form_create')}
      </Button>
    </>
  );

  return (
    <>
    <form onSubmit={handleSubmit(onSubmit)} className="w-full">
      <FormCard title={title} footer={footer}>

        {!isB2B && (
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <Label htmlFor="customer_id" className="text-expresso font-bold tracking-tight">
                {t('order_form_customer')} *
              </Label>
              <button
                type="button"
                onClick={() => setIsCreatingCustomer(true)}
                className="text-xs font-medium text-coffee-fruit hover:text-warm-roast transition-colors hover:underline focus:outline-none"
              >
                Create a new Customer
              </button>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <Controller
                  name="customer_id"
                  control={control}
                  render={({ field }) => (
                    <Popover open={customerOpen} onOpenChange={setCustomerOpen}>
                      <PopoverTrigger
                        render={
                          <Button
                            variant="outline"
                            role="combobox"
                            aria-expanded={customerOpen}
                            className={cn(
                              "w-full justify-between bg-white-pergamino border-warm-roast/20 hover:bg-white-pergamino hover:text-expresso focus:ring-coffee-fruit h-12 rounded-xl transition-all font-normal text-base flex items-center",
                              !field.value && "text-muted-foreground",
                              errors.customer_id && "border-red-500 ring-1 ring-red-500"
                            )}
                          />
                        }
                      >
                          {field.value
                            ? <span className="truncate">{customersList.find((c) => c.id === field.value)?.full_name}</span>
                            : "Select a customer..."}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </PopoverTrigger>
                      <PopoverContent className="w-[300px] sm:w-[400px] p-0 bg-white-pergamino border-warm-roast/10 rounded-xl overflow-hidden shadow-xl" align="start">
                        <Command>
                          <CommandInput placeholder="Search customers..." className="h-10 text-base sm:text-sm" />
                          <CommandList>
                            <CommandEmpty className="py-6 text-center text-sm text-expresso/60">No customer found.</CommandEmpty>
                            <CommandGroup className="max-h-[300px] overflow-auto">
                              {customersList.map((c) => (
                                <CommandItem
                                  key={c.id}
                                  value={c.full_name}
                                  onSelect={() => {
                                    field.onChange(c.id);
                                    setCustomerOpen(false);
                                  }}
                                  className="focus:bg-warm-roast/5 focus:text-coffee-fruit cursor-pointer rounded-lg m-1 py-2 px-2"
                                >
                                  <Check
                                    className={cn(
                                      "mr-2 h-4 w-4 shrink-0",
                                      c.id === field.value ? "opacity-100" : "opacity-0"
                                    )}
                                  />
                                  <span className="font-medium truncate">{c.full_name}</span>
                                  {c.company_name && <span className="text-xs text-expresso/60 ml-2 truncate">({c.company_name})</span>}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  )}
                />
                {errors.customer_id && (
                  <p className="text-xs text-red-500 mt-1 font-medium">{errors.customer_id.message}</p>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="inventory_id" className="text-expresso">
            {t('order_form_coffee_bean')} <span className="text-expresso/50 font-normal text-xs ml-1">{t('order_form_optional')}</span>
          </Label>
          <Controller
            control={control}
            name="inventory_id"
            render={({ field }) => (
              <Select
                value={field.value || "none"}
                onValueChange={(val) => field.onChange(val === "none" ? "" : val)}
                disabled={!!initialData?.id}
              >
                <SelectTrigger className="w-full border-warm-roast/30 focus:ring-coffee-fruit">
                  <SelectValue placeholder={t('order_form_select_bean')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('order_form_none_manual')}</SelectItem>
                  {inventoryItems.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.item_name} — {(item.stock_grams / 1000).toFixed(2)} {t('order_form_raw_stock')}
                    </SelectItem>
                  ))}
                  {initialData?.inventory_id && !inventoryItems.find(i => i.id === initialData.inventory_id) && (
                    <SelectItem value={initialData.inventory_id}>
                      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                      {(initialData as any).inventory?.item_name || 'Unknown Coffee Bean'}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            )}
          />
          {!initialData?.id && (
            <p className="text-xs text-expresso/60">
              {t('order_form_deduct_info').replace('{loss}', roastLossPercentage.toFixed(1))}
            </p>
          )}
          {initialData?.id && (
            <p className="text-xs text-orange-600/80">
              {t('order_form_inventory_warning')}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="preparation_method" className="text-expresso">
              {t('order_form_preparation')} <span className="text-red-500">*</span>
            </Label>
            <Controller
              control={control}
              name="preparation_method"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full border-warm-roast/30 focus:ring-coffee-fruit">
                    <SelectValue placeholder={t('order_form_select_method')} />
                  </SelectTrigger>
                  <SelectContent>
                    {PREPARATION_METHODS.map((method) => (
                      <SelectItem key={method.value} value={method.value}>
                        {t(method.labelKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.preparation_method && <p className="text-red-500 text-xs font-medium">{errors.preparation_method.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="roast_level" className="text-expresso">
              {t('order_form_roast_level')} <span className="text-red-500">*</span>
            </Label>
            <Controller
              control={control}
              name="roast_level"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full border-warm-roast/30 focus:ring-coffee-fruit">
                    <SelectValue placeholder={t('order_form_select_roast')} />
                  </SelectTrigger>
                  <SelectContent>
                    {ROAST_LEVELS.map((roast) => (
                      <SelectItem key={roast.value} value={roast.value}>
                        {t(roast.labelKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.roast_level && <p className="text-red-500 text-xs font-medium">{errors.roast_level.message}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="amount_grams" className="text-expresso">
              {t('order_form_amount')} <span className="text-red-500">*</span>
            </Label>
            <Input
              id="amount_grams"
              type="number"
              placeholder="e.g. 2000"
              {...register('amount_grams', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
              className=""
            />
            {errors.amount_grams && <p className="text-red-500 text-xs font-medium">{errors.amount_grams.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="bag_count" className="text-expresso">
              {t('order_bag_count')} <span className="text-red-500">*</span>
            </Label>
            <Input
              id="bag_count"
              type="number"
              min="1"
              step="1"
              {...register('bag_count', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
              className=""
            />
            {errors.bag_count && <p className="text-red-500 text-xs font-medium">{errors.bag_count.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="total_price" className="text-expresso">
              {t('order_form_total_price')} <span className="text-red-500">*</span>
            </Label>
            <Input
              id="total_price"
              type="number"
              step="0.01"
              placeholder="0.00"
              {...register('total_price', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
              className=""
            />
            {customPricePerKg != null && !initialData?.id && (
              <p className="text-xs text-coffee-fruit">
                {t('of_price_from_custom').replace('{price}', formatCurrency(customPricePerKg, settings))}
              </p>
            )}
            {errors.total_price && <p className="text-red-500 text-xs font-medium">{errors.total_price.message}</p>}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="bag_type_id" className="text-expresso">
            {t('order_bag_type')} <span className="text-expresso/50 font-normal text-xs ml-1">{t('order_form_optional')}</span>
          </Label>
          <Controller
            control={control}
            name="bag_type_id"
            render={({ field }) => (
              <Select
                value={field.value || "none"}
                onValueChange={(val) => field.onChange(val === "none" ? "" : val)}
              >
                <SelectTrigger className="w-full border-warm-roast/30 focus:ring-coffee-fruit">
                  <SelectValue placeholder={t('order_bag_type_select')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('order_bag_type_none')}</SelectItem>
                  {(bagTypes || []).map((bt) => (
                    <SelectItem key={bt.id} value={bt.id}>
                      {bt.name}{bt.size_grams ? ` (${bt.size_grams} g)` : ''} — {formatCurrency(bt.cost, settings)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="origin_notes" className="text-expresso">
              {t('order_form_origin_notes')}
            </Label>
            <Input
              id="origin_notes"
              placeholder={t('order_form_origin_notes_placeholder')}
              {...register('origin_notes')}
              className=""
            />
          </div>

          {!isB2B && (
            <div className="space-y-2">
              <Label htmlFor="pos_reference" className="text-expresso">
                {t('order_form_pos_reference')} <span className="text-xs text-expresso/50 font-normal ml-1">{t('order_form_optional')}</span>
              </Label>
              <Input
                id="pos_reference"
                placeholder={t('order_form_pos_reference_placeholder')}
                {...register('pos_reference')}
              />
            </div>
          )}

          {isB2B && (
            <div className="space-y-4 col-span-2 mt-2">
              <div className="space-y-2 border border-warm-roast/10 bg-warm-roast/5 p-4 rounded-xl">
                <Label htmlFor="partner_id" className="text-expresso font-bold">
                  {t('of_partner_link')} <span className="text-xs text-expresso/50 font-normal ml-1">{t('order_form_optional')}</span>
                </Label>
                <p className="text-xs text-expresso/70 mb-2">{t('of_partner_link_desc')}</p>
                <Controller
                  control={control}
                  name="partner_id"
                  render={({ field }) => (
                    <Select value={field.value || "none"} onValueChange={(val) => {
                      field.onChange(val === "none" ? "" : val)
                      if (val === "none") {
                        // Don't leave the previous partner's name behind on a
                        // now-unlinked order.
                        setValue('company_name', '', { shouldValidate: true })
                        return
                      }
                      const selectedPartner = partners.find(p => p.id === val)
                      if (selectedPartner) {
                        setValue('company_name', selectedPartner.company_name, { shouldValidate: true })
                      }
                    }}>
                      <SelectTrigger className="w-full bg-card border-warm-roast/30 focus:ring-coffee-fruit">
                        <SelectValue placeholder={t('of_partner_select')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t('of_partner_none')}</SelectItem>
                        {partners.map((p) => (
                          <SelectItem key={p.id} value={p.id}>{p.company_name}</SelectItem>
                        ))}
                        {initialData?.partner_id && !partners.find(p => p.id === initialData.partner_id) && (
                          <SelectItem value={initialData.partner_id}>
                            {initialData.company_name || 'Unknown Partner'}
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="company_name" className="text-expresso">
                  {t('common_company')} <span className="text-xs text-expresso/50 font-normal ml-1">{t('of_company_hint')}</span>
                </Label>
                <Input
                  id="company_name"
                  placeholder={t('of_company_placeholder')}
                  {...register('company_name')}
                  className=""
                />
                {errors.company_name && <p className="text-red-500 text-xs font-medium">{errors.company_name.message}</p>}
              </div>
            </div>
          )}
        </div>
      </FormCard>
    </form>

    <GenericModal
      isOpen={isCreatingCustomer}
      onOpenChange={setIsCreatingCustomer}
      contentClassName="sm:w-full sm:max-w-[500px] bg-white-pergamino p-0 border-warm-roast/10 shadow-2xl overflow-hidden"
      hideTitle={true}
      hideFooter={true}
      title={t('cust_form_add') || "Add Customer"}
    >
      <div className="p-6">
        <div className="text-xl font-heading text-expresso mb-4">
          {t('cust_form_add')}
        </div>
        <CustomerForm
          inline={true}
          onSuccess={handleCustomerCreated}
          onCancel={() => setIsCreatingCustomer(false)}
        />
      </div>
    </GenericModal>
    </>
  );
}
