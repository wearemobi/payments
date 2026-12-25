import {
  createApiClient,
  fetchCashiers as commonFetchCashiers,
  loginWithPin as commonLoginWithPin,
  parseApiError,
  resolveTenantId as commonResolveTenantId,
  type Cashier,
  type PinLoginResponse,
  type paths,
} from "@payments/common";
import { useAuthStore } from "../store/auth";
import { getEmissionPoint as getStoredEmissionPoint } from "./emissionPoint";

export const TENANT_STORAGE_KEY = "ware-pay.tenant";

export function resolveTenantId(): string {
  return commonResolveTenantId(TENANT_STORAGE_KEY);
}

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (import.meta.env.MODE === "development" ? "" : "https://api.mobiware.app");

export const api = createApiClient({
  resolveTenantId,
  getToken: () => useAuthStore.getState().token,
  onUnauthorized: () => useAuthStore.getState().logout(),
  baseUrl: API_BASE_URL,
});

export type { Cashier, PinLoginResponse };

export type Customer = NonNullable<
  paths["/v1/customers"]["get"]["responses"]["200"]["content"]["application/json"]["items"]
>[number];

type OrdersListPayload =
  paths["/v1/orders"]["get"]["responses"]["200"]["content"]["application/json"];

export type Order = NonNullable<OrdersListPayload["items"]>[number];

type OrderDetailPayload =
  paths["/v1/orders/{id}"]["get"]["responses"]["200"]["content"]["application/json"];

export type OrderDetailResponse = OrderDetailPayload;
export type OrderItem = NonNullable<OrderDetailPayload["items"]>[number];

export type OrderCheckoutRequest =
  paths["/v1/orders/{id}/checkout"]["post"]["requestBody"]["content"]["application/json"];

export type OrderCheckoutResponse =
  paths["/v1/orders/{id}/checkout"]["post"]["responses"]["200"]["content"]["application/json"];

export interface Business {
  id?: string;
  tenant_id?: string;
  name?: string;
  display_prefix?: string;
  status?: "ACTIVE" | "INACTIVE";
  created_at?: string;
  updated_at?: string;
}

export type UnpaidOrderOrigin = "ALL" | "KITCHEN" | "RETAIL";

export interface UnpaidOrdersFilter {
  search?: string;
  businessId?: string | null;
  origin?: UnpaidOrderOrigin;
}

const KITCHEN_TYPES = new Set(["DINE_IN", "TAKEAWAY", "DELIVERY"]);
const RETAIL_CHANNELS = new Set(["POS", "WHATSAPP", "INSTAGRAM", "WEB", "ECOMMERCE", "CALL_CENTER"]);

export function classifyOrderOrigin(order: Order): "KITCHEN" | "RETAIL" {
  const appId = String((order as { app_id?: string }).app_id ?? "").trim().toLowerCase();
  if (appId === "ware-kitchen") return "KITCHEN";
  if (appId === "ware-retail") return "RETAIL";

  const channel = String(order.source_channel ?? "").trim().toUpperCase();
  if (channel === "KITCHEN") return "KITCHEN";
  if (RETAIL_CHANNELS.has(channel)) return "RETAIL";

  const type = String(order.order_type ?? "").trim().toUpperCase();
  if (KITCHEN_TYPES.has(type)) return "KITCHEN";
  return "RETAIL";
}

export function matchesOrigin(order: Order, origin: UnpaidOrderOrigin): boolean {
  if (origin === "ALL") return true;
  return classifyOrderOrigin(order) === origin;
}

export async function fetchCashiers(): Promise<Cashier[]> {
  return commonFetchCashiers(api, resolveTenantId());
}

export async function loginWithPin(username: string, pin: string): Promise<PinLoginResponse> {
  return commonLoginWithPin(api, resolveTenantId(), username, pin);
}

export async function fetchCustomers(search: string): Promise<Customer[]> {
  const term = search.trim();
  if (term.length < 2) return [];
  const { data, error } = await api.GET("/v1/customers", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
      query: { search: term, size: 8, sort: "legal_name,asc" },
    },
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No fue posible buscar clientes."));
  }
  return data.items ?? (data as any).customers ?? [];
}

export async function fetchUnpaidOrders(filter: UnpaidOrdersFilter = {}): Promise<Order[]> {
  const term = (filter.search ?? "").trim();
  const business = (filter.businessId ?? "").trim();
  const { data, error } = await api.GET("/v1/orders", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
      query: {
        payment_status: "UNPAID",
        exclude_cancelled: true,
        page: 1,
        size: 100,
        ...(business ? { business } : {}),
        ...(term ? { search: term } : {}),
      } as any,
    },
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No se pudieron cargar las órdenes pendientes de cobro."));
  }
  const items = data.items ?? [];
  const origin = filter.origin ?? "ALL";
  return items.filter((order) => matchesOrigin(order, origin));
}

export async function fetchOrderDetail(orderId: string): Promise<OrderDetailResponse> {
  const { data, error } = await api.GET("/v1/orders/{id}", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
      path: { id: orderId },
    },
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No se pudo cargar el detalle de la orden."));
  }
  return data;
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pay-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function submitOrderCheckout(
  orderId: string,
  payload: OrderCheckoutRequest,
  idempotencyKey: string,
): Promise<OrderCheckoutResponse> {
  const { data, error } = await api.POST("/v1/orders/{id}/checkout", {
    params: {
      header: {
        "X-Tenant-Id": resolveTenantId(),
        "Idempotency-Key": idempotencyKey,
      },
      path: { id: orderId },
    },
    body: payload,
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No se pudo liquidar la orden."));
  }
  return data;
}

/** GET /v1/orders/businesses (the OpenAPI document only types POST today). */
export async function fetchBusinesses(): Promise<Business[]> {
  const { data, error } = await (api as any).GET("/v1/orders/businesses", {
    params: { header: { "X-Tenant-Id": resolveTenantId() } },
  });
  if (error) {
    throw new Error(parseApiError(error, "No se pudieron cargar los negocios."));
  }
  if (Array.isArray(data)) return data as Business[];
  if (Array.isArray((data as any)?.items)) return (data as any).items as Business[];
  return [];
}

// --- SPEC-WPAY2: cash shifts (SPEC-W135 backend) ---
export type ShiftMode = "PARALLEL" | "SEQUENTIAL";

export interface CashShiftMovement {
  id: string;
  shift_id: string;
  movement_type: "CASH_IN" | "CASH_OUT";
  amount: number; // 10^-4 scale
  reason: string;
  reference?: string;
  operator_id?: string;
  created_at?: string;
}

export interface CashShift {
  id: string;
  tenant_id?: string;
  business_id?: string;
  emission_point: string;
  operator_id: string;
  operator_name?: string;
  status: "OPEN" | "CLOSED";
  opening_cash: number;
  cash_sales?: number;
  card_sales?: number;
  transfer_sales?: number;
  other_sales?: number;
  total_sales?: number;
  cash_in?: number;
  cash_out?: number;
  expected_cash?: number;
  counted_cash?: number | null;
  difference_cash?: number | null;
  difference_reason?: string;
  z_folio?: number | null;
  opened_at?: string;
  closed_at?: string | null;
  notes?: string;
  handover_from_shift_id?: string | null;
  handover_by_user_id?: string | null;
}

export interface ShiftMovementSummary {
  movement_type: string;
  count: number;
  amount: number; // 10^-4
}

export interface CashShiftReport {
  shift: CashShift;
  movements?: CashShiftMovement[];
  movement_count?: number;
  generated_at?: string;
  breakdown?: ShiftMovementSummary[];
  sale_count?: number;
  totals?: {
    cash_sales?: number;
    card_sales?: number;
    transfer_sales?: number;
    other_sales?: number;
    total_sales?: number;
    cash_in?: number;
    cash_out?: number;
    expected_cash?: number;
  };
}

export interface CashShiftSettings {
  tenant_id?: string;
  emission_point?: string;
  mode: ShiftMode;
  updated_by?: string;
  created_at?: string;
  updated_at?: string;
}

export interface HandoffShiftInput {
  counted_cash: number;
  difference_reason?: string;
  incoming_operator_id: string;
  notes?: string;
}

export interface HandoffShiftResult {
  outgoing_shift: CashShift;
  incoming_shift: CashShift;
  report: CashShiftReport;
}

function normalizeShiftMode(value: unknown): ShiftMode {
  return value === "SEQUENTIAL" ? "SEQUENTIAL" : "PARALLEL";
}

async function shiftFetch<T>(path: string, init: RequestInit = {}, fallback: string): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers = new Headers(init.headers);
  headers.set("X-Tenant-Id", resolveTenantId());
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  if (response.status === 401) {
    useAuthStore.getState().logout();
  }
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const err = new Error(parseApiError(data, fallback)) as Error & { status?: number; type?: string };
    err.status = response.status;
    const problemType = (data as { type?: unknown } | null)?.type;
    if (typeof problemType === "string" && problemType.trim() !== "") {
      err.type = problemType.trim();
    }
    throw err;
  }
  if (text && data === null) {
    throw new Error(fallback);
  }
  return data as T;
}

export async function getCurrentShiftByPoint(
  emissionPoint = getCurrentEmissionPoint(useAuthStore.getState().businessId),
): Promise<CashShift | null> {
  const qs = new URLSearchParams({ emission_point: emissionPoint });
  try {
    return await shiftFetch<CashShift>(
      `/v1/shifts/current?${qs.toString()}`,
      {},
      "No se pudo consultar el turno del punto de emisión.",
    );
  } catch (e) {
    if ((e as { status?: number } | null)?.status === 404) return null;
    throw e;
  }
}

export async function getShiftSettings(
  emissionPoint = getCurrentEmissionPoint(useAuthStore.getState().businessId),
): Promise<CashShiftSettings> {
  const qs = new URLSearchParams({ emission_point: emissionPoint });
  const data = await shiftFetch<CashShiftSettings>(
    `/v1/shifts/settings?${qs.toString()}`,
    {},
    "No se pudo consultar la modalidad de caja.",
  );
  return { ...(data ?? {}), mode: normalizeShiftMode(data?.mode) };
}

export async function upsertShiftSettings(input: {
  emission_point: string;
  mode: ShiftMode;
}): Promise<CashShiftSettings> {
  const data = await shiftFetch<CashShiftSettings>(
    "/v1/shifts/settings",
    { method: "PUT", body: JSON.stringify(input) },
    "No se pudo guardar la modalidad de caja.",
  );
  return { ...(data ?? {}), mode: normalizeShiftMode(data?.mode) };
}

export async function handoffShift(
  shiftId: string,
  input: HandoffShiftInput,
): Promise<HandoffShiftResult> {
  return shiftFetch<HandoffShiftResult>(
    `/v1/shifts/${encodeURIComponent(shiftId)}/handoff`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo completar el cambio de turno.",
  );
}

export async function fetchCurrentShift(
  operatorId: string,
  emissionPoint = getCurrentEmissionPoint(useAuthStore.getState().businessId),
): Promise<CashShift | null> {
  const qs = new URLSearchParams({ operator_id: operatorId, emission_point: emissionPoint });
  try {
    return await shiftFetch<CashShift>(`/v1/shifts/current?${qs.toString()}`, {}, "No se pudo consultar el turno actual.");
  } catch (e) {
    if ((e as { status?: number } | null)?.status === 404) return null;
    throw e;
  }
}

export async function openShift(input: {
  business_id?: string;
  emission_point?: string;
  operator_id: string;
  operator_name: string;
  opening_cash: number;
  notes?: string;
}): Promise<CashShift> {
  return shiftFetch<CashShift>("/v1/shifts/open", { method: "POST", body: JSON.stringify(input) }, "No se pudo abrir el turno.");
}

export async function recordShiftMovement(
  shiftId: string,
  input: {
    movement_type: "CASH_IN" | "CASH_OUT";
    amount: number;
    reason: string;
    reference?: string;
    operator_id?: string;
  },
): Promise<{ shift: CashShift; movement: CashShiftMovement }> {
  return shiftFetch<{ shift: CashShift; movement: CashShiftMovement }>(
    `/v1/shifts/${shiftId}/movements`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo registrar el movimiento.",
  );
}

export async function fetchShiftReport(shiftId: string): Promise<CashShiftReport> {
  return shiftFetch<CashShiftReport>(`/v1/shifts/${shiftId}/report`, {}, "No se pudo obtener el corte de caja.");
}

export async function closeShift(
  shiftId: string,
  input: { counted_cash: number; difference_reason?: string; notes?: string },
): Promise<{ shift: CashShift; report: CashShiftReport }> {
  return shiftFetch<{ shift: CashShift; report: CashShiftReport }>(
    `/v1/shifts/${shiftId}/close`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo cerrar el turno.",
  );
}

export function getCurrentEmissionPoint(businessId?: string): string {
  return getStoredEmissionPoint(businessId ?? "");
}
