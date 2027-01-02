"use client";

import { Coffee, Edit, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { OrderPickingSection } from "@/components/OrderPickingSection";
import { useTranslation } from "@/i18n/LanguageProvider";
import { optionLabel, PREPARATION_METHODS, ROAST_LEVELS } from "@/config/orderOptions";
import { formatBags, formatCurrency } from "@/lib/format";
import type { OrderWithCustomer, UserSettingsRecord } from "@/types";

interface OrderLineProps {
  order: OrderWithCustomer;
  settings?: UserSettingsRecord;
  /** The order has a single coffee, so its header and footer already cover this line. */
  isOnly: boolean;
  onPick: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One coffee of an order: what was packed of it, its details and its cost. */
export function OrderLine({ order, settings, isOnly, onPick, onEdit, onDelete }: OrderLineProps) {
  const { t } = useTranslation();

  return (
    <section className={isOnly ? "space-y-6" : "space-y-4 rounded-2xl border border-warm-roast/20 p-4"}>
      {!isOnly && (
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-heading text-base text-expresso">{order.inventory?.item_name ?? t('order_no_coffee')}</h3>
            <p className="text-sm text-expresso/70">
              {formatBags(order)} · {optionLabel(PREPARATION_METHODS, order.preparation_method, t)}
            </p>
          </div>
          <span className="shrink-0 font-bold text-expresso">{formatCurrency(order.total_price, settings)}</span>
        </div>
      )}

      <OrderPickingSection order={order} onPick={onPick} />

      {isOnly && (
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
      )}

        {isOnly && order.total_cost != null && (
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

      {!isOnly && (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onEdit} className="gap-2 max-md:min-h-11">
            <Edit className="h-4 w-4" />
            {t('edit')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onDelete} className="gap-2 text-red-600 max-md:min-h-11 dark:text-red-400">
            <Trash2 className="h-4 w-4" />
            {t('order_remove_coffee')}
          </Button>
        </div>
      )}
    </section>
  );
}
