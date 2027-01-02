"use client";

import { useEffect, useRef, useState } from "react";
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
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { CustomerForm } from "@/components/CustomerForm";
import { FormCard } from "@/components/ui/form-card";
import { GenericModal } from "@/components/ui/GenericModal";
import type { CustomerRecord, OrderInsertParams, OrderWithCustomer, InventoryRecord, UserSettingsRecord } from "@/types";
import { useTranslation } from "@/i18n/LanguageProvider";
import { useCreateOrder, useUpdateOrder, useUpdatePayment, usePartners, usePartnerPricing, useBagTypes, useCustomerOrders, useOrders, useRoastAppStock } from '@/hooks/queries';
import { errorText, type DictionaryKey } from "@/i18n/dictionaries";
import { toast } from "sonner";
import { formatBags, formatCurrency, formatKg, formatWeight, normalizeText } from "@/lib/format";
import { BAG_SIZES, optionLabel, PREPARATION_METHODS, ROAST_LEVELS } from "@/config/orderOptions";
import { roastLossPercentage as calculateRoastLossPercentage } from "@/utils/calculations";
import { containersFor } from "@/utils/picking";
import { groupDeliveries } from "@/utils/deliveries";
import { splitGrind } from "@/utils/splitGrind";
import { distinctOrders, type RepeatableOrder } from "@/utils/repeatOrders";



type OrderFormValues = z.infer<typeof orderSchema>;

interface OrderFormProps {
  customers: CustomerRecord[];
  inventoryItems?: InventoryRecord[];
  settings?: UserSettingsRecord;
  /** The order to edit or, without an id, what a new one starts with. */
  initialData?: OrderInsertParams & { id?: string } & Partial<Pick<OrderWithCustomer, 'fulfillment_status' | 'payment_status' | 'picking'>>;
  /** A new order brings its id. */
  onSuccess?: (id?: string) => void;
  /** Hands the new order over instead of saving it: its coffee, or two lines if its bags have different grinds. */
  onDraft?: (lines: OrderInsertParams[], customer: string) => void;
  /** Orders handed over before, which this one can go together with. */
  drafts?: OrderWithCustomer[];
  onCancel?: () => void;
  isB2B?: boolean;
  /** Any line of the order this coffee belongs to, which already says who the customer is. */
  joins?: OrderWithCustomer;
}

export function OrderForm({
  customers: initialCustomers,
  inventoryItems = [],
  settings,
  initialData,
  onSuccess,
  onDraft,
  drafts = [],
  onCancel,
  isB2B = false,
  joins: initialJoins,
}: OrderFormProps) {
  const { t } = useTranslation();
  // Saving with "add another coffee" goes on here, with a new line of that order.
  const [joins, setJoins] = useState<{ id: string; customer?: string } | undefined>(initialJoins && { id: initialJoins.id, customer: initialJoins.customers?.full_name });
  const addsAnother = useRef(false);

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
    formState: { errors, touchedFields, isSubmitted, isSubmitting },
  } = useForm<OrderFormValues>({
    // The B2B form has no customer picker, so it needs the extra rule that a
    // partner or a company name must identify the buyer.
    // `focusFirstError` does it: the bag fields aren't registered ones.
    shouldFocusError: false,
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
          total_price: initialData.total_price || (initialData.id ? 0 : undefined),
          origin_notes: initialData.origin_notes || "",
          pos_reference: initialData.pos_reference || "",
          company_name: initialData.company_name || "",
          partner_id: initialData.partner_id || undefined,
        }
      : {
          customer_id: initialJoins?.customer_id ?? (isB2B ? "B2B_AUTO" : ""),
          inventory_id: undefined,
          preparation_method: "Whole Bean",
          roast_level: "Medium",
          amount_grams: undefined,
          bag_count: 1,
          bag_type_id: undefined,
          total_price: undefined,
          origin_notes: "",
          pos_reference: "",
          company_name: initialJoins?.company_name ?? "",
          partner_id: initialJoins?.partner_id ?? undefined,
        },
  });

  const createMutation = useCreateOrder();
  const updateMutation = useUpdateOrder();
  const { data: partnersData } = usePartners();
  const partners = Array.isArray(partnersData) ? partnersData : [];
  const { data: bagTypes } = useBagTypes();
  const updatePayment = useUpdatePayment();
  const isPending = isSubmitting;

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

  // --- Bags ----------------------------------------------------------------
  // The order stores the total grams; the form asks for one bag's.
  const [bagCount, setBagCount] = useState(String(initialData?.bag_count || 1));
  const [bagSize, setBagSize] = useState(
    initialData?.amount_grams ? String(Math.round(initialData.amount_grams / (initialData.bag_count || 1))) : ""
  );
  const setBags = (size: string, count: string) => {
    setBagSize(size);
    setBagCount(count);
    setValue('bag_count', Number(count), { shouldValidate: isSubmitted });
    setValue('amount_grams', Number(size) * (Number(count) || 1), { shouldValidate: isSubmitted });
  };

  // --- Bags with another grind ------------------------------------------------
  // They are saved as another line of the same order. The ids are kept, so that
  // saving again after an error doesn't repeat what was already saved.
  const isPacked = !!initialData?.id && !!initialData.picking;
  const [otherGrind, setOtherGrind] = useState<{ id: string; mainId: string; bags: string; grind: string } | null>(null);
  const canSplit = Number(bagCount) > 1 && (!initialData?.id || (!isPacked && initialData.fulfillment_status === 'pending'));
  const other = canSplit ? otherGrind : null;
  const otherBags = Number(other?.bags);
  const otherError = !other ? null
    : !Number.isInteger(otherBags) || otherBags < 1 || otherBags >= Number(bagCount)
      ? t('order_split_bags_error').replace('{max}', String(Number(bagCount) - 1))
      : !other.grind || other.grind === watch('preparation_method') ? t('order_split_grind_error') : null;

  // --- Roasted coffee -------------------------------------------------------
  // Orders are packed from the roasting app's containers, so that is the
  // balance to show. Accounts without that app keep their green stock. Running
  // short only warns: the coffee can still be roasted before packing.
  const { data: roastApp, isError: roastAppFailed } = useRoastAppStock();
  const roastedGrams = (inventoryId: string) =>
    roastApp?.enabled
      ? containersFor(inventoryId, roastApp.containers, roastApp.lotCoffees).reduce((sum, c) => sum + c.gramos, 0)
      : null;
  const coffeeLabel = (item: InventoryRecord) => {
    if (!roastApp) return item.item_name;
    const roasted = roastedGrams(item.id);
    return roasted === null
      ? `${item.item_name} — ${(item.stock_grams / 1000).toFixed(2)} ${t('order_form_raw_stock')}`
      : `${item.item_name} — ${t('order_form_roasted_stock').replace('{kg}', formatKg(roasted))}`;
  };
  const isUnpacked = (initialData?.fulfillment_status ?? 'pending') === 'pending';
  const selectedRoasted = selectedInventoryId ? roastedGrams(selectedInventoryId) : null;
  const isShort = isUnpacked && selectedRoasted !== null && Number(watchedAmountGrams) > selectedRoasted;

  // --- Repeat an earlier order ----------------------------------------------
  // The customer may be waiting for something else, and get it all at once.
  const { data: openOrders } = useOrders();
  const [joinTo, setJoinTo] = useState<string | null>(null);
  const waiting = isB2B || initialData?.id || joins || !watch('customer_id')
    ? []
    : groupDeliveries([...(openOrders ?? []), ...drafts].filter((o) => o.customer_id === watch('customer_id'))).filter((d) => d.status !== 'delivered');
  const joined = waiting.find((d) => d.id === joinTo);

  const { data: customerOrders } = useCustomerOrders(isB2B || initialData?.id ? '' : watch('customer_id'));
  const repeatable = distinctOrders(customerOrders ?? []);
  const [repeatedId, setRepeatedId] = useState<string | null>(null);
  const repeat = (order: RepeatableOrder) => {
    setRepeatedId(order.id);
    const coffee = inventoryItems.find((i) => i.id === order.inventory_id);
    setValue('inventory_id', coffee?.id ?? '');
    setValue('preparation_method', order.preparation_method);
    setValue('roast_level', order.roast_level);
    setValue('bag_type_id', order.bag_type_id ?? '');
    setValue('total_price', Number(order.total_price), { shouldValidate: isSubmitted });
    setBags(String(Math.round(order.amount_grams / (order.bag_count || 1))), String(order.bag_count || 1));
  };

  // Changing the coffee moves stock between items, so it stays fixed once set.
  // An order saved without one can still get it: without coffee it can't be picked.
  const coffeeIsFixed = !!initialData?.id && !!initialData.inventory_id;

  const errorMessage = (error?: { message?: string }) => t((error?.message ?? '') as DictionaryKey);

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

  const onSubmit = async (data: OrderFormValues) => {
    if (otherError) {
      document.getElementById('other_bags')?.focus();
      return;
    }
    const payload = {
      customer_id: data.customer_id,
      preparation_method: data.preparation_method,
      roast_level: data.roast_level,
      amount_grams: data.amount_grams,
      total_price: data.total_price,
      origin_notes: data.origin_notes || null,
      pos_reference: data.pos_reference?.trim() || null,
      inventory_id: data.inventory_id || null,
      bag_count: data.bag_count ?? 1,
      bag_type_id: data.bag_type_id || null,
      company_name: data.company_name || null,
      partner_id: data.partner_id || null,
    };

    const [main, split] = other ? splitGrind(payload, { bags: otherBags, grind: other.grind }) : [payload];

    if (onDraft) {
      onDraft([main, ...(split ? [split] : [])].map((line) => ({ ...line, delivery_id: joined?.id ?? null })), customersList.find((c) => c.id === data.customer_id)?.full_name ?? '');
      return;
    }

    const onMutationSuccess = (result?: { id?: string; stock_went_negative?: boolean }) => {
      toast.success(initialData?.id ? t('of_order_updated') : t('of_order_created'));
      if (result?.stock_went_negative && !roastApp?.enabled) toast.warning(t('order_stock_negative'));
      if (addsAnother.current && result?.id) {
        setJoins({ id: result.id, customer: joins?.customer ?? customersList.find((c) => c.id === data.customer_id)?.full_name });
        setRepeatedId(null);
        reset({ ...data, inventory_id: undefined, amount_grams: undefined, bag_count: 1, total_price: undefined, origin_notes: "", pos_reference: "" });
        setBagSize("");
        setBagCount("1");
        setOtherGrind(null);
        return;
      }
      if (onSuccess) onSuccess(result?.id);
      if (!onSuccess && !initialData) {
        reset();
      }
    };

    let saved: { id?: string; stock_went_negative?: boolean } | undefined;
    try {
      saved = initialData?.id
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? await updateMutation.mutateAsync({ id: initialData.id, params: main as any })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        : await createMutation.mutateAsync({ ...main, id: other?.mainId, delivery_id: joins?.id ?? joined?.lines[0].id } as any);
    } catch (err) {
      toast.error(errorText(t, err as Error, 'of_order_failed'));
      return;
    }

    if (split && other) {
      const id = initialData?.id ?? saved?.id;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await createMutation.mutateAsync({ ...split, id: other.id, delivery_id: id } as any);
        // New lines start unpaid.
        if (id && initialData?.payment_status === 'paid') await updatePayment.mutateAsync({ id, status: 'paid' });
      } catch (err) {
        console.error('Error saving the other grind:', err);
        toast.error(t('order_split_unsaved'));
        return;
      }
    }
    onMutationSuccess(saved);
  };

  const focusFirstError = (invalid: typeof errors) => {
    const id = invalid.customer_id ? 'customer_id'
      : invalid.amount_grams || invalid.bag_count ? 'bag_size'
        : invalid.total_price ? 'total_price'
          : 'company_name';
    document.getElementById(id)?.focus();
  };

  const title = initialData?.id ? t('order_form_edit') : joins ? t('order_add_coffee') : t('order_form_new');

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
      {!initialData?.id && !onDraft && (
        <Button
          // Not a submit button: Enter would press it, being the form's first.
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={(e) => {
            addsAnother.current = true;
            e.currentTarget.form?.requestSubmit();
          }}
          className="text-expresso max-sm:order-first max-sm:min-w-full"
        >
          {t('order_form_save_add')}
        </Button>
      )}
      <Button
        type="submit"
        disabled={isPending}
        onClick={() => { addsAnother.current = false }}
        className="bg-coffee-fruit hover:bg-warm-roast text-white"
      >
        {isPending
          ? t('loading')
          : initialData?.id
            ? t('order_form_update')
            : t(onDraft ? 'order_form_draft' : joins ? 'order_add_coffee' : 'order_form_create')}
      </Button>
    </>
  );

  return (
    <>
    <form onSubmit={handleSubmit(onSubmit, focusFirstError)} className="w-full">
      <FormCard title={title} footer={footer}>
        {onDraft && <p className="text-sm text-expresso/70">{t('order_form_draft_hint')}</p>}

        {joins?.customer && (
          <p className="text-expresso">
            {t('order_form_for')} <span className="font-bold">{joins.customer}</span>
          </p>
        )}

        {!isB2B && !joins && (
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <Label htmlFor="customer_id" className="text-expresso font-bold tracking-tight">
                {t('order_form_customer')} *
              </Label>
              <button
                type="button"
                onClick={() => setIsCreatingCustomer(true)}
                className="text-xs font-medium text-coffee-fruit hover:text-warm-roast transition-colors hover:underline max-md:min-h-11"
              >
                {t('order_form_add_customer')}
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
                        id="customer_id"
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
                            : t('order_form_select_customer')}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </PopoverTrigger>
                      <PopoverContent className="w-[300px] sm:w-[400px] p-0 bg-white-pergamino border-warm-roast/10 rounded-xl overflow-hidden shadow-xl" align="start">
                        <Command filter={(value, search, keywords) =>
                          normalizeText([value, ...(keywords ?? [])].join(" ")).includes(normalizeText(search)) ? 1 : 0
                        }>
                          <CommandInput placeholder={t('order_form_search_customer')} className="h-10 text-base sm:text-sm" />
                          <CommandList>
                            <CommandEmpty className="py-6 text-center text-sm text-expresso/60">{t('order_form_customer_not_found')}</CommandEmpty>
                            <CommandGroup className="max-h-[300px] overflow-auto">
                              {customersList.map((c) => (
                                <CommandItem
                                  key={c.id}
                                  value={c.id}
                                  keywords={[c.full_name, c.company_name ?? "", c.phone ?? ""]}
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
                  <p className="text-xs text-red-500 mt-1 font-medium">{errorMessage(errors.customer_id)}</p>
                )}
              </div>
            </div>
          </div>
        )}

        {waiting.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-expresso">{t('order_form_together')}</legend>
            <div className="flex flex-col gap-2">
              {[undefined, ...waiting].map((delivery) => (
                <Button
                  key={delivery?.id ?? 'apart'}
                  type="button"
                  variant={joined === delivery ? 'secondary' : 'outline'}
                  aria-pressed={joined === delivery}
                  onClick={() => setJoinTo(delivery?.id ?? null)}
                  className="h-auto justify-start whitespace-normal py-2 text-left max-md:min-h-11"
                >
                  {delivery
                    ? `${t('order_form_join')} ${delivery.lines.map((l) => `${formatBags(l)} ${l.inventory?.item_name ?? ''}`.trim()).join(' + ')}`
                    : t('order_form_apart')}
                </Button>
              ))}
            </div>
          </fieldset>
        )}

        {repeatable.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-expresso">{t('order_form_repeat')}</p>
            <div className="flex flex-col gap-2">
              {repeatable.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  aria-pressed={repeatedId === order.id}
                  onClick={() => repeat(order)}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm text-expresso transition-colors",
                    repeatedId === order.id
                      ? "border-coffee-fruit bg-coffee-fruit/10"
                      : "border-warm-roast/20 bg-warm-roast/5 hover:bg-warm-roast/10"
                  )}
                >
                  {repeatedId === order.id && <Check className="h-4 w-4 shrink-0 text-coffee-fruit" />}
                  <span className="flex-1">
                    <span className="font-bold">
                      {formatBags(order)} · {inventoryItems.find((i) => i.id === order.inventory_id)?.item_name ?? t('order_no_coffee')}
                    </span>
                    <span className="block text-xs text-expresso/70">{optionLabel(PREPARATION_METHODS, order.preparation_method, t)}</span>
                  </span>
                  <span className="shrink-0 font-bold">{formatCurrency(order.total_price, settings)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="inventory_id" className="text-expresso">
            {t('order_form_coffee_bean')}
          </Label>
          <Controller
            control={control}
            name="inventory_id"
            render={({ field }) => (
              <Select
                value={field.value || "none"}
                onValueChange={(val) => field.onChange(val === "none" ? "" : val)}
                disabled={coffeeIsFixed}
              >
                <SelectTrigger className="w-full border-warm-roast/30 focus:ring-coffee-fruit">
                  <SelectValue placeholder={t('order_form_select_bean')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('order_form_none_manual')}</SelectItem>
                  {inventoryItems.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {coffeeLabel(item)}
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
          {!coffeeIsFixed && (
            <p className="text-xs text-expresso/60">
              {roastApp?.enabled
                ? t('order_form_roasted_info')
                : t('order_form_deduct_info').replace('{loss}', roastLossPercentage.toFixed(1))}
            </p>
          )}
          {roastAppFailed && !roastApp && (
            <p className="text-xs text-expresso/60">{t('order_form_roasted_unknown')}</p>
          )}
          {isShort && (
            <p className="text-sm font-bold text-coffee-fruit">
              {t('order_form_roasted_short').replace('{kg}', formatKg(selectedRoasted))}
            </p>
          )}
          {coffeeIsFixed && (
            <p className="text-xs text-orange-600/80">
              {t('order_form_inventory_warning')}
            </p>
          )}
        </div>

        <div>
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
            {errors.preparation_method && <p className="text-red-500 text-xs font-medium">{errorMessage(errors.preparation_method)}</p>}
          </div>

        </div>

        {/* Bag size times bags, rather than the order's total grams: typing the
            total in one box and the bags in another is easy to mix up. */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="bag_size" className="text-expresso">
              {t('order_form_bag_size')} <span className="text-red-500">*</span>
            </Label>
            <Input
              id="bag_size"
              type="number"
              inputMode="numeric"
              min="1"
              value={bagSize}
              onChange={(e) => setBags(e.target.value, bagCount)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="bag_count" className="text-expresso">
              {t('order_bag_count')} <span className="text-red-500">*</span>
            </Label>
            <Input
              id="bag_count"
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={bagCount}
              onChange={(e) => setBags(bagSize, e.target.value)}
            />
          </div>

          <div className="col-span-2 flex flex-wrap items-center gap-2">
            {BAG_SIZES.map((size) => (
              <Button
                key={size}
                type="button"
                variant={Number(bagSize) === size ? "secondary" : "outline"}
                aria-pressed={Number(bagSize) === size}
                onClick={() => setBags(String(size), bagCount)}
                className="max-md:min-h-11"
              >
                {formatWeight(size)}
              </Button>
            ))}
            {Number(watchedAmountGrams) > 0 && (
              <span className="ml-auto text-sm font-bold text-expresso">
                {t('order_form_bags_total').replace('{total}', formatWeight(watchedAmountGrams))}
              </span>
            )}
          </div>
          {errors.bag_count
            ? <p className="col-span-2 text-red-500 text-xs font-medium">{errorMessage(errors.bag_count)}</p>
            : errors.amount_grams && <p className="col-span-2 text-red-500 text-xs font-medium">{errorMessage(errors.amount_grams)}</p>}
        </div>

        {isPacked && Number(bagCount) > 1 && <p className="text-xs text-expresso/60">{t('order_split_packed')}</p>}
        {canSplit && !other && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setOtherGrind({ id: crypto.randomUUID(), mainId: crypto.randomUUID(), bags: '1', grind: '' })}
            className="w-full gap-2 max-md:min-h-11"
          >
            <Plus className="h-4 w-4" />
            {t('order_split')}
          </Button>
        )}
        {other && (
          <fieldset className="space-y-3 rounded-xl border border-warm-roast/20 bg-warm-roast/5 p-3">
            <legend className="sr-only">{t('order_split')}</legend>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="other_bags" className="text-expresso">{t('order_split_bags')}</Label>
                <Input
                  id="other_bags"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={Number(bagCount) - 1}
                  step="1"
                  value={other.bags}
                  onChange={(e) => setOtherGrind({ ...other, bags: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="other_grind" className="text-expresso">{t('order_split_grind')}</Label>
                <Select value={other.grind || null} onValueChange={(grind) => setOtherGrind({ ...other, grind: grind ?? '' })}>
                  <SelectTrigger id="other_grind" className="w-full border-warm-roast/30 focus:ring-coffee-fruit">
                    <SelectValue>{(grind: string | null) => (grind ? optionLabel(PREPARATION_METHODS, grind, t) : t('order_split_choose'))}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {PREPARATION_METHODS.filter((m) => m.value !== watch('preparation_method')).map((m) => (
                      <SelectItem key={m.value} value={m.value}>{t(m.labelKey)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {otherError
              ? <p className={cn("text-xs", isSubmitted ? "font-medium text-red-500" : "text-expresso/60")}>{otherError}</p>
              : (
                <p className="text-xs text-expresso/70">
                  {t('order_split_summary')
                    .replace('{main}', `${Number(bagCount) - otherBags} ${optionLabel(PREPARATION_METHODS, watch('preparation_method'), t)}`)
                    .replace('{other}', `${otherBags} ${optionLabel(PREPARATION_METHODS, other.grind, t)}`)}
                </p>
              )}
            <Button type="button" variant="outline" size="sm" onClick={() => setOtherGrind(null)} className="max-md:min-h-11">
              {t('order_split_remove')}
            </Button>
          </fieldset>
        )}

        <div>
          <div className="space-y-2">
            <Label htmlFor="total_price" className="text-expresso">
              {t('order_form_total_price').replace('{symbol}', settings?.currency_symbol || '$')} <span className="text-red-500">*</span>
            </Label>
            <Input
              // A new line starts without the price of the one before.
              key={joins?.id}
              id="total_price"
              type="number"
              inputMode="decimal"
              step="0.01"
              {...register('total_price', { setValueAs: (v) => v === '' ? undefined : Number(v) })}
              className=""
            />
            {customPricePerKg != null && !initialData?.id && (
              <p className="text-xs text-coffee-fruit">
                {t('of_price_from_custom').replace('{price}', formatCurrency(customPricePerKg, settings))}
              </p>
            )}
            {errors.total_price && <p className="text-red-500 text-xs font-medium">{errorMessage(errors.total_price)}</p>}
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

          {isB2B && !joins && (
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
                {errors.company_name && <p className="text-red-500 text-xs font-medium">{errorMessage(errors.company_name)}</p>}
              </div>
            </div>
          )}
        </div>
        <details open={initialData && (initialData.roast_level !== "Medium" || !!initialData.pos_reference)}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-coffee-fruit">
            {t('order_form_more')}
          </summary>
          <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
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
            {errors.roast_level && <p className="text-red-500 text-xs font-medium">{errorMessage(errors.roast_level)}</p>}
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
          </div>
        </details>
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
