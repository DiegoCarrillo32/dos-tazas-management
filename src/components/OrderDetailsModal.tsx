"use client";

import { toast } from "sonner";
import { useState } from "react";
import {
  Plus,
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
import { PickDeliveryForm } from "@/components/OrderPickingSection";
import { OrderLine } from "@/components/OrderLine";
import type { Delivery } from "@/utils/deliveries";
import { useDeleteOrder } from "@/hooks/queries";
import { STAGE_LABELS, useOrderActions, usePickingRequired } from "@/hooks/use-order-actions";
import { formatBags, formatCurrency } from "@/lib/format";
import { GenericModal } from "@/components/ui/GenericModal";
import { StatusBadge } from "@/components/ui/status-badge";

interface OrderDetailsModalProps {
  delivery: Delivery;
  customers: CustomerRecord[];
  inventoryItems: InventoryRecord[];
  settings?: UserSettingsRecord;
  onClose?: () => void;
}

export function OrderDetailsModal({
  delivery,
  customers,
  inventoryItems,
  settings,
  onClose,
}: OrderDetailsModalProps) {
  const { t } = useTranslation();
  const { lines } = delivery;
  const order = lines[0];
  const isSingle = lines.length === 1;
  const [editing, setEditing] = useState<OrderWithCustomer | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [picking, setPicking] = useState<OrderWithCustomer[] | null>(null);
  const deleteMutation = useDeleteOrder();
  const { moveTo, isPending: isMoving } = useOrderActions(delivery);
  const pickingRequired = usePickingRequired();

  // Leave out the moves the server refuses: a pending order moves on by being
  // picked, and a picked one goes back by undoing that.
  const stages = FULFILLMENT_STAGES.filter((stage) =>
    stage !== delivery.status &&
    !(delivery.status === 'pending' && pickingRequired) &&
    !(stage === 'pending' && lines.some((l) => l.picking))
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

  const confirmDelete = (toDelete: OrderWithCustomer[]) => {
    // The server refuses these, and only after deleting the ones before.
    if (toDelete.some((l) => l.picking)) {
      toast.error(t('pick_undo_before_delete'));
      return;
    }
    const isWhole = toDelete.length === lines.length;
    showConfirm(
      t(isWhole ? 'order_delete_title' : 'order_remove_coffee'),
      t(isWhole ? 'delete_confirm' : 'order_remove_confirm'),
      async () => {
        try {
          for (const line of toDelete) await deleteMutation.mutateAsync(line.id);
          if (isWhole) onClose?.();
        } catch (err) {
          toast.error(errorText(t, err as Error, 'order_delete_failed'));
        }
      },
      "destructive"
    );
  };

  if (editing || isAdding) {
    return (
      <div className="bg-background rounded-xl overflow-hidden w-full">
        <OrderForm
          customers={customers}
          inventoryItems={inventoryItems}
          settings={settings}
          initialData={editing ?? undefined}
          joins={isAdding || !isSingle ? order : undefined}
          onSuccess={() => {
            setEditing(null);
            setIsAdding(false);
            if (isSingle && editing) onClose?.();
          }}
          onCancel={() => {
            setEditing(null);
            setIsAdding(false);
          }}
          isB2B={!!order.partner_id || !!order.company_name}
        />
      </div>
    );
  }

  if (picking) {
    return <PickDeliveryForm lines={picking} onClose={() => setPicking(null)} />;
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
            {formatCurrency(delivery.total, settings)}
          </div>
          <div className="text-sm text-white/70 dark:text-muted-foreground">
            {lines.map(formatBags).join(' + ')}
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-6 max-sm:p-4">
        {/* Status Badges */}
        <div className="flex gap-3">
          <StatusBadge
            tone={
              delivery.status === "pending"
                ? "warning"
                : delivery.status === "roasted"
                  ? "accent"
                  : "success"
            }
            className="px-3 py-1 rounded-full text-sm"
          >
            {fulfillmentIcons[delivery.status]}
            <span className="capitalize">
              {stageLabel(delivery.status)}
            </span>
          </StatusBadge>
          <StatusBadge
            tone={delivery.payment === "paid" ? "emerald" : "danger"}
            className="px-3 py-1 rounded-full text-sm"
          >
            <DollarSign className="h-4 w-4" />
            <span className="capitalize">
              {delivery.payment === "pending" ? t('order_unpaid') : t('order_paid')}
            </span>
          </StatusBadge>
        </div>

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

        {lines.map((line) => (
          <OrderLine
            key={line.id}
            order={line}
            settings={settings}
            isOnly={isSingle}
            onPick={() => setPicking([line])}
            onEdit={() => setEditing(line)}
            onDelete={() => confirmDelete([line])}
          />
        ))}

        {delivery.status !== 'delivered' && (
          <Button variant="outline" onClick={() => setIsAdding(true)} className="w-full gap-2 max-md:min-h-11">
            <Plus className="h-4 w-4" />
            {t('order_add_coffee')}
          </Button>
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
            onClick={() => confirmDelete(lines)}
            disabled={deleteMutation.isPending}
            className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 gap-2 mr-auto"
          >
            <Trash2 className="h-4 w-4" />
            {t('delete')}
          </Button>
          <Button variant="outline" onClick={onClose} className="text-foreground">
            {t('order_close')}
          </Button>
          {isSingle && (
            <Button
              onClick={() => setEditing(order)}
              className="bg-coffee-fruit hover:bg-warm-roast text-white gap-2"
            >
              <Edit className="h-4 w-4" />
              {t('order_form_edit')}
            </Button>
          )}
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
