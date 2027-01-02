'use client'

import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import type { PrintedColor, StickerColor } from '@/utils/stickerColor'
import { unwrap } from '@/lib/action-result'
import type {
  OrderWithCustomer,
  CustomerWithLastPurchase,
  CustomerRecord,
  InventoryRecord,
  UserSettingsRecord,
  OrderInsertParams,
  OrderUpdateParams,
  CustomerInsertParams,
  CustomerUpdateParams,
  InventoryInsertParams,
  InventoryUpdateParams,
  BagTypeRecord,
  BagTypeInsertParams,
  BagTypeUpdateParams,
  GreenCoffeeLotRecord,
  GreenCoffeeLotInsertParams,
  GreenCoffeeLotUpdateParams,
  B2BPartnerRecord,
  B2BPricingRecord,
  B2BRecurringOrderRecord,
  B2BRecurringOrderInsertParams,
  B2BRecurringOrderUpdateParams,
  RoastingOrderWithPartner,
  RoastingOrderStatus,
} from '@/types'
import {
  createOrder,
  updateOrder,
  updateFulfillmentStatus,
  updatePaymentStatus,
  deleteOrder,
} from '@/actions/orders'
import { createCustomer, updateCustomer, deleteCustomer } from '@/actions/customers'
import {
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
} from '@/actions/inventory'
import {
  createBagType,
  updateBagType,
  deleteBagType,
} from '@/actions/bagTypes'
import {
  createGreenCoffeeLot,
  updateGreenCoffeeLot,
  deleteGreenCoffeeLot,
  shipGreenCoffeeLot,
} from '@/actions/greenCoffeeLots'
import { updateSettings } from '@/actions/settings'
import {
  generateInvite,
  acceptInvite,
  revokePartner,
  restorePartner,
  deletePartner,
} from '@/actions/b2bPartners'
import {
  setPartnerPricing,
  deletePartnerPricing,
} from '@/actions/b2bPricing'
import {
  createRecurringOrder,
  updateRecurringOrder,
  deleteRecurringOrder,
  confirmOrderFromTemplate,
} from '@/actions/b2bRecurring'
import {
  createRoastingOrder,
  cancelRoastingOrder,
  updateRoastingOrderStatus,
  type RoastingOrderInput,
} from '@/actions/roastingOrders'
import type { FulfillmentStatus, PaymentStatus, UserSettingsUpdateParams } from '@/types'
import { packOrders, printStickers, setLotCoffee, undoPick } from '@/actions/picking'
import { printSample, takeSample, undoSample } from '@/actions/samples'
import type { RoastAppStock, RoastAppSample, StickerRoll } from '@/types/roastApp'
import type { PickPart } from '@/utils/picking'
import type { RepeatableOrder } from '@/utils/repeatOrders'

// ─── Query Keys ──────────────────────────────────────────────
export const queryKeys = {
  orders: ['orders'] as const,
  completedOrders: ['orders', 'completed'] as const,
  customers: ['customers'] as const,
  // Under `orders`, so any order change refreshes it.
  customerOrders: (customerId: string) => ['orders', 'customer', customerId] as const,
  inventory: ['inventory'] as const,
  roastAppStock: ['roast_app_stock'] as const,
  stickerPrinter: ['sticker_printer'] as const,
  samples: ['samples'] as const,
  stickerColors: (pedidoId: string) => ['sticker-colors', pedidoId] as const,
  settings: ['settings'] as const,
  bagTypes: ['bag_types'] as const,
  greenCoffeeLots: (inventoryId: string) => ['green_coffee_lots', inventoryId] as const,
  allGreenCoffeeLots: ['green_coffee_lots', 'all'] as const,
  b2bPartners: ['b2b_partners'] as const,
  b2bPartnerPricing: (partnerId: string) => ['b2b_pricing', partnerId] as const,
  b2bRecurringOrders: (partnerId: string) => ['b2b_recurring_orders', partnerId] as const,
  b2bOrders: (partnerId?: string) => ['b2b_orders', partnerId || 'all'] as const,
  roastingOrders: ['roasting_orders'] as const,
  teamMembers: ['team_members'] as const,
  teamTimeLogs: ['team_time_logs'] as const,
  workerTimeLogs: ['worker_time_logs'] as const,
}

// ─── Fetch Helpers ───────────────────────────────────────────
async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || `Failed to fetch ${url}`)
  }
  return res.json()
}

// ─── Query Hooks ─────────────────────────────────────────────
export function useOrders() {
  return useQuery<OrderWithCustomer[]>({
    queryKey: queryKeys.orders,
    queryFn: () => fetchJson('/api/orders'),
    refetchInterval: 60_000, // for a screen left open on the board
  })
}

export function useCompletedOrders(page: number = 1, limit: number = 10, search: string = '') {
  return useQuery<{ data: OrderWithCustomer[]; total: number }>({
    queryKey: [...queryKeys.completedOrders, page, limit, search],
    queryFn: () => fetchJson(`/api/orders/completed?page=${page}&limit=${limit}&q=${encodeURIComponent(search)}`),
    placeholderData: keepPreviousData,
  })
}

export function useCustomers() {
  return useQuery<CustomerWithLastPurchase[]>({
    queryKey: queryKeys.customers,
    queryFn: () => fetchJson('/api/customers'),
  })
}

/** A customer's latest orders, to repeat one. */
export function useCustomerOrders(customerId: string) {
  return useQuery<RepeatableOrder[]>({
    queryKey: queryKeys.customerOrders(customerId),
    queryFn: () => fetchJson(`/api/customers/${customerId}/orders`),
    enabled: !!customerId,
  })
}

export function useInventory() {
  return useQuery<InventoryRecord[]>({
    queryKey: queryKeys.inventory,
    queryFn: () => fetchJson('/api/inventory'),
  })
}

export function useRoastAppStock() {
  return useQuery<RoastAppStock>({
    queryKey: queryKeys.roastAppStock,
    queryFn: () => fetchJson('/api/roast-app'),
    staleTime: 60_000, // another service, slow to answer
  })
}

/** The samples taken out in the last days. */
export function useSamples() {
  return useQuery<RoastAppSample[]>({
    queryKey: queryKeys.samples,
    queryFn: () => fetchJson('/api/roast-app/samples'),
  })
}

/** Whether the roastery's printer is on right now. */
export function useStickerPrinter() {
  return useQuery<{ ready: boolean; lastRoll: StickerRoll | null }>({
    queryKey: queryKeys.stickerPrinter,
    queryFn: () => fetchJson('/api/roast-app/printer'),
  })
}

export function useSettings() {
  return useQuery<UserSettingsRecord>({
    queryKey: queryKeys.settings,
    queryFn: () => fetchJson('/api/settings'),
  })
}

export function useBagTypes() {
  return useQuery<BagTypeRecord[]>({
    queryKey: queryKeys.bagTypes,
    queryFn: () => fetchJson('/api/bag-types'),
  })
}

export function useGreenCoffeeLots(inventoryId: string) {
  return useQuery<GreenCoffeeLotRecord[]>({
    queryKey: queryKeys.greenCoffeeLots(inventoryId),
    queryFn: () => fetchJson(`/api/inventory/${inventoryId}/lots`),
    enabled: !!inventoryId,
  })
}

export function useAllGreenCoffeeLots() {
  return useQuery<GreenCoffeeLotRecord[]>({
    queryKey: queryKeys.allGreenCoffeeLots,
    queryFn: () => fetchJson('/api/inventory/all-lots'),
  })
}

// --- B2B Portal Hooks ---
export function usePartners() {
  return useQuery<B2BPartnerRecord[] | B2BPartnerRecord>({
    queryKey: queryKeys.b2bPartners,
    queryFn: () => fetchJson('/api/b2b/partners'),
  })
}

export function usePartnerPricing(partnerId: string) {
  return useQuery<B2BPricingRecord[]>({
    queryKey: queryKeys.b2bPartnerPricing(partnerId),
    queryFn: () => fetchJson(`/api/b2b/pricing/${partnerId}`),
    enabled: !!partnerId,
  })
}

export function usePartnerRecurringOrders(partnerId: string) {
  return useQuery<B2BRecurringOrderRecord[]>({
    queryKey: queryKeys.b2bRecurringOrders(partnerId),
    queryFn: () => fetchJson(`/api/b2b/recurring/${partnerId}`),
    enabled: !!partnerId,
  })
}

export function useB2BOrders(partnerId?: string) {
  return useQuery<OrderWithCustomer[]>({
    queryKey: queryKeys.b2bOrders(partnerId),
    queryFn: () => {
      const url = partnerId ? `/api/b2b/orders?partnerId=${partnerId}` : '/api/b2b/orders'
      return fetchJson(url)
    },
  })
}

export function useRoastingOrders() {
  return useQuery<RoastingOrderWithPartner[]>({
    queryKey: queryKeys.roastingOrders,
    queryFn: () => fetchJson('/api/roasting-orders'),
  })
}

// ─── Mutation Hooks ──────────────────────────────────────────

export function useCreateRoastingOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: RoastingOrderInput) => createRoastingOrder(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.roastingOrders })
    },
  })
}

export function useCancelRoastingOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => cancelRoastingOrder(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.roastingOrders })
    },
  })
}

export function useUpdateRoastingOrderStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: RoastingOrderStatus }) =>
      updateRoastingOrderStatus(id, status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.roastingOrders })
    },
  })
}

export function useCreateOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: OrderInsertParams) => {
      const res = await createOrder(params)
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['b2b_orders'] })
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
    },
  })
}

export function useUpdateOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, params }: { id: string; params: OrderUpdateParams }) => {
      const res = await updateOrder({ id, params })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['b2b_orders'] })
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.completedOrders })
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
    },
  })
}

export function useDeleteOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await deleteOrder({ id })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['b2b_orders'] })
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.completedOrders })
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
    },
  })
}

export function useUpdateFulfillment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: FulfillmentStatus }) => {
      const res = await updateFulfillmentStatus({ id, status })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.completedOrders })
    },
  })
}

/** Picking moves coffee in the roasting app, so the balances refresh too. */
function usePickingMutation<T, R>(run: (input: T) => Promise<{ data?: R; serverError?: string; validationErrors?: unknown } | undefined>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: T) => {
      const res = await run(input)
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.roastAppStock })
      qc.invalidateQueries({ queryKey: queryKeys.samples })
    },
  })
}

export const usePackOrders = () =>
  usePickingMutation((input: { orders: { id: string; pedidoId: string; parts: PickPart[] }[] }) => packOrders(input))

export const useUndoPick = () => usePickingMutation((input: { id: string; pedidoId: string }) => undoPick(input))

/** The roast level and Agtron each sticker of a packing will say, by part id. */
export const useStickerColorsOf = (pedidoId: string) =>
  useQuery({
    queryKey: queryKeys.stickerColors(pedidoId),
    queryFn: () => fetchJson<Record<string, PrintedColor>>(`/api/roast-app/sticker/colors?pedido=${pedidoId}`),
  })

export function usePrintStickers() {
  const qc = useQueryClient()
  return useMutation({
    onSuccess: (_, { pedidoId }) => qc.invalidateQueries({ queryKey: queryKeys.stickerColors(pedidoId) }),
    mutationFn: async (input: { id: string; pedidoId: string; partId?: number; shape: 'vertical' | 'horizontal'; colors?: Record<string, StickerColor> }) => {
      const res = await printStickers(input)
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
    },
  })
}

export const useTakeSample = () =>
  usePickingMutation((input: { id: string; container: string; bags: number; grams: number; grind: string }) => takeSample(input))

export const useUndoSample = () => usePickingMutation((input: { id: string }) => undoSample(input))

export const usePrintSample = () =>
  usePickingMutation((input: { id: string; partId: number; copies: number }) => printSample(input))

export const useSetLotCoffee = () =>
  usePickingMutation((input: { lotCode: string; inventoryId: string | null }) => setLotCoffee(input))

export function useUpdatePayment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: PaymentStatus }) => {
      const res = await updatePaymentStatus({ id, status })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.completedOrders })
    },
  })
}

export function useCreateCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: CustomerInsertParams) => {
      const res = await createCustomer(params)
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data as CustomerRecord
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.customers })
    },
  })
}

export function useUpdateCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, params }: { id: string; params: CustomerUpdateParams }) => {
      const res = await updateCustomer({ id, params })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data as CustomerRecord
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.customers })
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.completedOrders })
    },
  })
}

export function useDeleteCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await deleteCustomer({ id })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.customers })
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.completedOrders })
    },
  })
}

export function useCreateInventoryItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: InventoryInsertParams) => createInventoryItem(params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
    },
  })
}

export function useUpdateInventoryItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, params }: { id: string; params: InventoryUpdateParams }) =>
      updateInventoryItem(id, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
    },
  })
}

export function useDeleteInventoryItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteInventoryItem(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
      qc.invalidateQueries({ queryKey: queryKeys.allGreenCoffeeLots })
    },
  })
}

export function useUpdateSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: UserSettingsUpdateParams) => unwrap(await updateSettings(params)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.settings })
    },
  })
}

export function useCreateBagType() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: BagTypeInsertParams) => createBagType(params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.bagTypes })
    },
  })
}

export function useUpdateBagType() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, params }: { id: string; params: BagTypeUpdateParams }) =>
      updateBagType(id, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.bagTypes })
    },
  })
}

export function useDeleteBagType() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteBagType(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.bagTypes })
    },
  })
}

export function useCreateGreenCoffeeLot(inventoryId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: GreenCoffeeLotInsertParams) => createGreenCoffeeLot(params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.greenCoffeeLots(inventoryId) })
      qc.invalidateQueries({ queryKey: queryKeys.allGreenCoffeeLots })
    },
  })
}

export function useUpdateGreenCoffeeLot(inventoryId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, params }: { id: string; params: GreenCoffeeLotUpdateParams }) =>
      updateGreenCoffeeLot(id, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.greenCoffeeLots(inventoryId) })
      qc.invalidateQueries({ queryKey: queryKeys.allGreenCoffeeLots })
    },
  })
}

export function useDeleteGreenCoffeeLot(inventoryId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteGreenCoffeeLot(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.greenCoffeeLots(inventoryId) })
      qc.invalidateQueries({ queryKey: queryKeys.allGreenCoffeeLots })
    },
  })
}

export function useShipGreenCoffeeLot(inventoryId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, kgToShip }: { id: string; kgToShip: number }) =>
      unwrap(await shipGreenCoffeeLot(id, kgToShip)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.greenCoffeeLots(inventoryId) })
      qc.invalidateQueries({ queryKey: queryKeys.allGreenCoffeeLots })
    },
  })
}

// --- B2B Portal Mutations ---

export function useGenerateInvite() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ companyName, contactName, contactPhone, inviteEmail }: { companyName: string, contactName: string | null, contactPhone: string | null, inviteEmail: string | null }) => 
      generateInvite(companyName, contactName, contactPhone, inviteEmail),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bPartners })
    },
  })
}

export function useAcceptInvite() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (inviteCode: string) => acceptInvite(inviteCode),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bPartners })
    },
  })
}

export function useRevokePartner() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (partnerId: string) => revokePartner(partnerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.b2bPartners })
    }
  })
}

export function useRestorePartner() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (partnerId: string) => restorePartner(partnerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.b2bPartners })
    }
  })
}

export function useDeletePartner() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (partnerId: string) => deletePartner(partnerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.b2bPartners })
    }
  })
}

export function useSetPartnerPricing(partnerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ inventoryId, pricePerKg }: { inventoryId: string, pricePerKg: number }) => 
      setPartnerPricing(partnerId, inventoryId, pricePerKg),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bPartnerPricing(partnerId) })
    },
  })
}

export function useDeletePartnerPricing(partnerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (pricingId: string) => deletePartnerPricing(pricingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bPartnerPricing(partnerId) })
    },
  })
}

export function useCreateRecurringOrder(partnerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (params: B2BRecurringOrderInsertParams) => {
      const res = await createRecurringOrder(params)
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bRecurringOrders(partnerId) })
    },
  })
}

export function useUpdateRecurringOrder(partnerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, params }: { id: string; params: B2BRecurringOrderUpdateParams }) => {
      const res = await updateRecurringOrder({ id, params })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bRecurringOrders(partnerId) })
    },
  })
}

export function useDeleteRecurringOrder(partnerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await deleteRecurringOrder({ id })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.b2bRecurringOrders(partnerId) })
    },
  })
}

export function useConfirmOrderFromTemplate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (recurringId: string) => {
      const res = await confirmOrderFromTemplate({ id: recurringId })
      if (res?.serverError) throw new Error(res.serverError)
      if (res?.validationErrors) throw new Error("Validation Error")
      return res?.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.orders })
      qc.invalidateQueries({ queryKey: queryKeys.b2bOrders() })
      // Generating an order now deducts green coffee, so stock is stale too.
      qc.invalidateQueries({ queryKey: queryKeys.inventory })
    },
  })
}

// ============================================================
// Team & Time Tracker Hooks
// ============================================================
import { getTeamMembers, generateTeamInvite, updateTeamMember, deleteTeamMember } from '@/actions/team'
import { getTeamTimeLogs, getWorkerTimeLogs, logTime, markTimeLogsPaid, deleteTimeLog, updateTimeLogHours, updateWorkerTimeLog, addTimeLogForWorker, revertTimeLogToPending } from '@/actions/tracker'
import { TeamMemberRecord, TimeLogRecord, TeamMemberUpdateParams } from '@/types'

export function useTeamMembers() {
  return useQuery<TeamMemberRecord[]>({
    queryKey: queryKeys.teamMembers,
    queryFn: () => getTeamMembers(),
  })
}

export function useGenerateTeamInvite() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ name, hourlyRate }: { name: string, hourlyRate: number }) => generateTeamInvite(name, hourlyRate),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamMembers })
    },
  })
}

export function useUpdateTeamMember() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, params }: { id: string, params: TeamMemberUpdateParams }) => updateTeamMember(id, params),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamMembers })
    },
  })
}

export function useDeleteTeamMember() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteTeamMember(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamMembers })
    },
  })
}

export function useTeamTimeLogs() {
  return useQuery<TimeLogRecord[]>({
    queryKey: queryKeys.teamTimeLogs,
    queryFn: () => getTeamTimeLogs(),
  })
}

export function useWorkerTimeLogs() {
  return useQuery<TimeLogRecord[]>({
    queryKey: queryKeys.workerTimeLogs,
    queryFn: () => getWorkerTimeLogs(),
  })
}

export function useLogTime() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ startTime, endTime, notes }: { startTime: string, endTime: string, notes: string | null }) =>
      unwrap(await logTime(startTime, endTime, notes)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.workerTimeLogs })
    },
  })
}

export function useMarkTimeLogsPaid() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (logIds: string[]) => markTimeLogsPaid(logIds),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamTimeLogs })
    },
  })
}

export function useDeleteTimeLog() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (logId: string) => deleteTimeLog(logId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.workerTimeLogs })
      qc.invalidateQueries({ queryKey: queryKeys.teamTimeLogs })
    },
  })
}

export function useUpdateTimeLogHours() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      logId,
      adjustedHours,
      adjustmentNote,
    }: {
      logId: string
      adjustedHours: number | null
      adjustmentNote: string | null
    }) => updateTimeLogHours(logId, adjustedHours, adjustmentNote),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamTimeLogs })
    },
  })
}

export function useUpdateWorkerTimeLog() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      logId,
      params,
    }: {
      logId: string
      params: { start_time: string; end_time: string; notes: string | null }
    }) => unwrap(await updateWorkerTimeLog(logId, params)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.workerTimeLogs })
    },
  })
}

export function useAddTimeLogForWorker() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      workerId,
      startTime,
      endTime,
      notes,
    }: {
      workerId: string
      startTime: string
      endTime: string
      notes: string | null
    }) => unwrap(await addTimeLogForWorker(workerId, startTime, endTime, notes)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamTimeLogs })
    },
  })
}

export function useRevertTimeLogToPending() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (logId: string) => revertTimeLogToPending(logId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.teamTimeLogs })
    },
  })
}
