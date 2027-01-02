"use client";

import { toast } from "sonner";
import { useState } from "react";
import {
  Coffee,
  Phone,
  User,
  Calendar,
  DollarSign,
  Edit,
  CheckCircle,
  Package,
  Clock,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrderForm } from "@/components/OrderForm";
import type { OrderWithCustomer, CustomerRecord, InventoryRecord, UserSettingsRecord, FulfillmentStatus } from "@/types";

const FULFILLMENT_STAGES: FulfillmentStatus[] = ["pending", "roasted", "delivered"];
import { useTranslation } from "@/i18n/LanguageProvider";
import { errorText } from "@/i18n/dictionaries";
import { OrderPickingSection, PickOrderForm } from "@/components/OrderPickingSection";
import { useDeleteOrder } from "@/hooks/queries";
import { STAGE_LABELS, useOrderActions, usePickingRequired } from "@/hooks/use-order-actions";
import { optionLabel, PREPARATION_METHODS, ROAST_LEVELS } from "@/config/orderOptions";
import { formatBags, formatCurrency } from "@/lib/format";
import { GenericModal } from "@/components/ui/GenericModal";
import { StatusBadge } from "@/components/ui/status-badge";

interface OrderDetailsModalProps {
  order: OrderWithCustomer;
  customers: CustomerRecord[];
  inventoryItems: InventoryRecord[];
  settings?: UserSettingsRecord;
  onClose?: () => void;
}

export function OrderDetailsModal({
  order,
  customers,
  inventoryItems,
  settings,
  onClose,
}: OrderDetailsModalProps) {
  const { t } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const deleteMutation = useDeleteOrder();
  const { moveTo, isPending: isMoving } = useOrderActions(order);
  const pickingRequired = usePickingRequired();

  // Leave out the moves the server refuses: a pending order moves on by being
  // picked, and a picked one goes back by undoing that.
  const stages = FULFILLMENT_STAGES.filter((stage) =>
    stage !== order.fulfillment_status &&
    !(order.fulfillment_status === 'pending' && pickingRequired) &&
    !(stage === 'pending' && order.picking)
  );

  const stageLabel = (stage: FulfillmentStatus) =>
    t(STAGE_LABELS[stage]);

  const [modalState, setModalState] = useState<{
    isOpen: boolean
    title?: string
    message?: string
    onConfirm?: () => void
    confirmVariant?: "default" | "destructive"
  }>({ isOpen: false });

  const showConfirm = (title: string, message: string, onConfirm: () => void, confirmVariant: "default" | "destructive" = "default") => {
    setModalState({ isOpen: true, title, message, onConfirm, confirmVariant });
  };

  const handleDelete = () => {
    showConfirm(
      t('order_delete_title'),
      t('delete_confirm') || 'Are you sure you want to delete this order?',
      () => {
        deleteMutation.mutate(order.id, {
          onSuccess: () => {
            if (onClose) onClose();
          },
          onError: (err) => toast.error(errorText(t, err, 'order_delete_failed')),
        });
      },
      "destructive"
    );
  };

  if (isEditing) {
    return (
      <div className="bg-background rounded-xl overflow-hidden w-full">
        <OrderForm
          customers={customers}
          inventoryItems={inventoryItems}
          settings={settings}
          initialData={order}
          onSuccess={() => {
            setIsEditing(false);
            if (onClose) onClose();
          }}
          onCancel={() => setIsEditing(false)}
          isB2B={!!order.partner_id || !!order.company_name}
        />
      </div>
    );
  }

  if (isPicking) {
    return (
      <PickOrderForm
        order={order}
        onCancel={() => setIsPicking(false)}
        onSuccess={() => {
          setIsPicking(false);
          onClose?.();
        }}
      />
    );
  }

  const fulfillmentIcons = {
    pending: <Clock className="h-4 w-4 text-yellow-600" />,
    roasted: <Package className="h-4 w-4 text-orange-600" />,
    delivered: <CheckCircle className="h-4 w-4 text-green-600" />,
  };

  return (
    <div className="flex max-h-[85dvh] flex-col overflow-hidden rounded-xl bg-background sm:max-h-[90dvh]">
      <div className="shrink-0 bg-expresso dark:bg-card p-6 max-sm:p-4 text-white dark:text-foreground flex justify-between items-start">
        <div>
          <h2 className="text-2xl font-heading flex items-center gap-2">
            <User className="h-6 w-6" />
            {order.customers?.full_name}
          </h2>
          <p className="text-white/70 dark:text-muted-foreground flex items-center gap-2 mt-1 text-sm">
            <Calendar className="h-4 w-4" />
            {new Date(order.order_date).toLocaleDateString(undefined, {
              year: "numeric",
              month: "long",
              day: "numeric",
            })}
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold">
            {formatCurrency(order.total_price, settings)}
          </div>
          <div className="text-sm text-white/70 dark:text-muted-foreground">
            {formatBags(order)}
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-6 max-sm:p-4">
        {/* Status Badges */}
        <div className="flex gap-3">
          <StatusBadge
            tone={
              order.fulfillment_status === "pending"
                ? "warning"
                : order.fulfillment_status === "roasted"
                  ? "accent"
                  : "success"
            }
            className="px-3 py-1 rounded-full text-sm"
          >
            {fulfillmentIcons[order.fulfillment_status]}
            <span className="capitalize">
              {stageLabel(order.fulfillment_status)}
            </span>
          </StatusBadge>
          <StatusBadge
            tone={order.payment_status === "paid" ? "emerald" : "danger"}
            className="px-3 py-1 rounded-full text-sm"
          >
            <DollarSign className="h-4 w-4" />
            <span className="capitalize">
              {order.payment_status === "pending" ? t('order_unpaid') : t('order_paid')}
            </span>
          </StatusBadge>
        </div>

        <OrderPickingSection order={order} onPick={() => setIsPicking(true)} onDone={onClose} />

        {/* Any move, to fix a mistake; the card only offers the next step. */}
        {stages.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-expresso/70">{t('orders_move_to')}:</span>
            {stages.map((stage) => (
              <Button
                key={stage}
                variant="outline"
                disabled={isMoving}
                onClick={async () => {
                  if (await moveTo(stage)) onClose?.()
                }}
                className="gap-2 max-md:min-h-11"
              >
                {fulfillmentIcons[stage]}
                {stageLabel(stage)}
              </Button>
            ))}
          </div>
        )}

        {/* Coffee Details */}
        <div className="bg-muted/20 rounded-lg p-4 border border-border grid grid-cols-1 gap-4 sm:grid-cols-2">
          {order.inventory?.item_name && (
            <div className="sm:col-span-2 border-b border-border pb-3">
              <div className="text-xs text-muted-foreground font-bold uppercase tracking-wider mb-1">
                {t('order_form_coffee_bean')}
              </div>
              <div className="flex items-center gap-2 text-foreground font-bold text-base">
                <Coffee className="h-5 w-5 text-coffee-fruit" />
                {order.inventory.item_name}
              </div>
            </div>
          )}
          <div>
            <div className="text-xs text-muted-foreground font-bold uppercase tracking-wider mb-1">
              {t('order_form_roast_level')}
            </div>
            <div className="flex items-center gap-2 text-foreground font-bold">
              <Coffee className="h-4 w-4 text-warm-roast" />
              {optionLabel(ROAST_LEVELS, order.roast_level, t)}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground font-bold uppercase tracking-wider mb-1">
              {t('order_form_preparation')}
            </div>
            <div className="flex items-center gap-2 text-foreground font-bold">
              <span className="text-warm-roast font-bold leading-none">♨</span>
              {optionLabel(PREPARATION_METHODS, order.preparation_method, t)}
            </div>
          </div>
        </div>

        {/* Cost & Profit Breakdown */}
        {order.total_cost != null && (
          <div className="bg-card rounded-lg p-4 border border-border space-y-3">
            <div className="text-xs text-muted-foreground font-bold uppercase tracking-wider border-b border-border pb-1.5 flex justify-between items-center">
              <span>{t('order_cost_breakdown')}</span>
              {order.bag_count != null && (
                <span className="text-[10px] bg-coffee-fruit/10 text-coffee-fruit px-1.5 py-0.5 rounded font-bold">
                  {order.bag_count} {t('order_bag_count')}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('order_cost_coffee')}:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.cost_breakdown?.coffee ?? 0, settings)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('order_cost_bags')}:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.cost_breakdown?.bag ?? 0, settings)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('order_cost_stickers')}:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.cost_breakdown?.sticker ?? 0, settings)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('order_cost_electricity')}:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.cost_breakdown?.electricity ?? 0, settings)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('order_cost_fuel')}:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.cost_breakdown?.fuel ?? 0, settings)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('order_cost_labor')}:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.cost_breakdown?.labor ?? order.cost_breakdown?.roasting_time ?? 0, settings)}
                </span>
              </div>
              {order.cost_breakdown?.overhead != null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('order_cost_overhead')}:</span>
                  <span className="font-bold text-foreground">
                    {formatCurrency(order.cost_breakdown.overhead, settings)}
                  </span>
                </div>
              )}
              {order.cost_breakdown?.grinding != null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('order_cost_grinding')}:</span>
                  <span className="font-bold text-foreground">
                    {formatCurrency(order.cost_breakdown.grinding, settings)}
                  </span>
                </div>
              )}
            </div>

            <div className="border-t border-border pt-2.5 mt-2 flex justify-between items-center text-sm">
              <div className="flex flex-col">
                <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{t('order_cost')}</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(order.total_cost, settings)}
                </span>
              </div>
              
              {(() => {
                const profit = Number(order.total_price) - Number(order.total_cost);
                const margin = Number(order.total_price) > 0 ? (profit / Number(order.total_price)) * 100 : 0;
                const isPositive = profit >= 0;
                return (
                  <div className="text-right flex gap-3 items-center">
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{t('order_profit')}</span>
                      <span className={`font-bold ${isPositive ? 'text-emerald-600' : 'text-red-600'}`}>
                        {isPositive ? '+' : ''}{formatCurrency(profit, settings)}
                      </span>
                    </div>
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{t('order_margin')}</span>
                      <StatusBadge tone={isPositive ? 'emerald' : 'danger'} className="font-bold">
                        {margin.toFixed(1)}%
                      </StatusBadge>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* Notes */}
        {order.origin_notes && (
          <div>
            <div className="text-xs text-muted-foreground font-bold uppercase tracking-wider mb-1">
              {t('order_form_origin_notes')}
            </div>
            <div className="bg-card p-3 rounded-lg border border-border text-sm text-foreground italic">
              &quot;{order.origin_notes}&quot;
            </div>
          </div>
        )}

        {order.pos_reference && (
          <div className="flex justify-between text-sm">
            <span className="text-xs text-muted-foreground font-bold uppercase tracking-wider">{t('order_form_pos_reference')}</span>
            <span className="font-bold text-foreground">{order.pos_reference}</span>
          </div>
        )}

        {/* Customer Contact */}
        {order.customers?.phone && (
          <div className="flex items-center gap-2 text-sm text-foreground border-t border-border pt-4">
            <Phone className="h-4 w-4 text-warm-roast" />
            <a
              href={`tel:${order.customers.phone}`}
              className="hover:underline text-coffee-fruit"
            >
              {order.customers.phone}
            </a>
          </div>
        )}

      </div>

      <div className="flex shrink-0 justify-end gap-2 border-t border-border p-4 max-sm:[&>button]:min-h-11">
          <Button
            variant="ghost"
            onClick={handleDelete}
            disabled={deleteMutation.isPending}
            className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 gap-2 mr-auto"
          >
            <Trash2 className="h-4 w-4" />
            {t('delete')}
          </Button>
          <Button variant="outline" onClick={onClose} className="text-foreground">
            {t('order_close')}
          </Button>
          <Button
            onClick={() => setIsEditing(true)}
            className="bg-coffee-fruit hover:bg-warm-roast text-white gap-2"
          >
            <Edit className="h-4 w-4" />
            {t('order_form_edit')}
          </Button>
      </div>

      <GenericModal
        isOpen={modalState.isOpen}
        onClose={() => setModalState({ ...modalState, isOpen: false })}
        title={modalState.title}
        onConfirm={modalState.onConfirm}
        confirmVariant={modalState.confirmVariant}
      >
        <p>{modalState.message}</p>
      </GenericModal>
    </div>
  );
}
