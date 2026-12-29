import { createMobiApiClient, parseApiError, type paths } from "@wearemobi/api";
import type { Cashier, PinLoginResponse } from "@wearemobi/satellite";
import type {
  AmendShiftCountInput,
  CashShift,
  CashShiftMovement,
  CashShiftReport,
  CashShiftSettings,
  CloseShiftInput,
  CloseZInput,
  FinishShiftInput,
  FinishShiftResult,
  HandoffShiftInput,
  HandoffShiftResult,
  OpenShiftInput,
  RecordShiftMovementInput,
  ShiftApiAdapter,
  ShiftMode,
  ZClosureReport,
  ZPendingReport,
} from "@wearemobi/pay/shift";
import { useAuthStore } from "../store/auth";
import {
  getEmissionPoint as getStoredEmissionPoint,
  setEmissionPoint as setStoredEmissionPoint,
} from "./emissionPoint";

export const TENANT_STORAGE_KEY = "ware-pay.tenant";
const DEFAULT_TENANT_ID = "tenant_demo_sv";
const LOGIN_PIN_PATH = "/v1/auth/login-pin";

/** True when the request targets the PIN login endpoint itself. */
function isPinLoginRequest(url: string): boolean {
  try {
    return new URL(url).pathname === LOGIN_PIN_PATH;
  } catch {
    return url.split("?")[0].endsWith(LOGIN_PIN_PATH);
  }
}

export function resolveTenantId(storageKey = TENANT_STORAGE_KEY): string {
  if (typeof window === "undefined") {
    return DEFAULT_TENANT_ID;
  }
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get("t") ?? params.get("tenant");
  if (fromQuery && fromQuery.trim() !== "") {
    const clean = fromQuery.trim();
    try {
      window.localStorage.setItem(storageKey, clean);
    } catch {
      // restricted storage: keep the in-memory tenant for this request
    }
    return clean;
  }
  try {
    const fromStorage = window.localStorage.getItem(storageKey);
    if (fromStorage && fromStorage.trim() !== "") {
      return fromStorage.trim();
    }
  } catch {
    // restricted storage: fall back to default tenant
  }
  return DEFAULT_TENANT_ID;
}

export function createApiClient(options: {
  resolveTenantId: () => string;
  getToken: () => string | null;
  onUnauthorized?: () => void;
  baseUrl?: string;
}) {
  const envBaseUrl = (
    import.meta as unknown as { env?: { VITE_API_BASE_URL?: string } }
  ).env?.VITE_API_BASE_URL;

  const baseUrl = options.baseUrl ?? envBaseUrl ?? "https://api.mobiware.app";

  const client = createMobiApiClient({
    baseUrl,
    getToken: options.getToken,
    getTenantId: options.resolveTenantId,
  });

  let lastRejectedToken: string | null = null;

  client.use({
    onResponse({ request, response }) {
      if (response.status !== 401) {
        return response;
      }
      // A rejected PIN must surface as "PIN incorrecto", not as a session
      // expiry: the login screen intentionally holds no token.
      if (isPinLoginRequest(request.url)) {
        return response;
      }
      const token = options.getToken();
      if (!token || token === lastRejectedToken) {
        return response;
      }
      // Several requests may be in flight when the session dies; notify once
      // per token so polling cannot trigger repeated logout cascades.
      lastRejectedToken = token;
      options.onUnauthorized?.();
      return response;
    },
  });

  return client;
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
export type {
  AmendShiftCountInput,
  CashShift,
  CashShiftMovement,
  CashShiftReport,
  CashShiftSettings,
  CloseZInput,
  FinishShiftInput,
  FinishShiftResult,
  HandoffShiftInput,
  HandoffShiftResult,
  ShiftMode,
  ShiftMovementSummary,
  ShiftPolicy,
  ShiftPolicyPreset,
  ShiftSettings,
  ZClosure,
  ZClosureReport,
  ZClosureTotals,
  ZOpenShiftSummary,
  ZOperatorReport,
  ZPendingReport,
} from "@wearemobi/pay/shift";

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

type OpenApiOrderCheckoutRequest =
  paths["/v1/orders/{id}/checkout"]["post"]["requestBody"]["content"]["application/json"];

export type OrderCheckoutRequest = Omit<OpenApiOrderCheckoutRequest, "document_type"> & {
  document_type?: "01" | "03" | "NONE";
};

export type OrderCheckoutResponse =
  paths["/v1/orders/{id}/checkout"]["post"]["responses"]["200"]["content"]["application/json"];

export interface TenantFiscalPolicy {
  allowDeferredDte: boolean;
  legalName?: string;
  tradeName?: string;
  nit?: string;
  nrc?: string;
  address?: string;
}

function fiscalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function fiscalAddress(direccion: unknown): string | undefined {
  if (!direccion || typeof direccion !== "object") return undefined;
  const record = direccion as Record<string, unknown>;
  const parts = [record.complemento, record.municipio, record.departamento]
    .map(fiscalString)
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : undefined;
}

/** Reads the tenant fiscal policy from GET /v1/organization (SPEC-WPAY15). Fail-closed. */
export async function fetchTenantFiscalPolicy(): Promise<TenantFiscalPolicy> {
  try {
    const { data, error } = await api.GET("/v1/organization", {
      params: { header: { "X-Tenant-Id": resolveTenantId() } },
    });
    if (error || !data) return { allowDeferredDte: false };

    const record = data as unknown as Record<string, unknown>;
    const rawMeta = record.fiscal_metadata;
    const meta =
      rawMeta && typeof rawMeta === "object"
        ? (rawMeta as Record<string, unknown>)
        : {};

    return {
      allowDeferredDte: meta.allow_deferred_dte === true,
      legalName: fiscalString(record.legal_name),
      tradeName: fiscalString(record.commercial_name),
      nit: fiscalString(meta.nit) ?? fiscalString(record.tax_id),
      nrc: fiscalString(meta.nrc),
      address: fiscalAddress(meta.direccion),
    };
  } catch {
    return { allowDeferredDte: false };
  }
}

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
  const { data, error } = await api.GET("/v1/auth/cashiers", {
    params: { header: { "X-Tenant-Id": resolveTenantId() } },
  });
  if (error || !data) {
    throw new Error("No fue posible cargar los operadores de este tenant.");
  }
  return data.cashiers ?? [];
}

export async function loginWithPin(username: string, pin: string): Promise<PinLoginResponse> {
  const { data, error, response } = await api.POST("/v1/auth/login-pin", {
    params: { header: { "X-Tenant-Id": resolveTenantId() } },
    body: { username, pin },
  });
  if (error || !data) {
    const detail =
      response.status === 401
        ? "PIN incorrecto para este operador."
        : "No fue posible iniciar sesión.";
    throw new Error(detail);
  }
  return data;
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

export async function openShift(input: OpenShiftInput): Promise<CashShift> {
  return shiftFetch<CashShift>("/v1/shifts/open", { method: "POST", body: JSON.stringify(input) }, "No se pudo abrir el turno.");
}

export async function recordShiftMovement(
  shiftId: string,
  input: RecordShiftMovementInput,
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
  input: CloseShiftInput,
): Promise<{ shift: CashShift; report: CashShiftReport }> {
  return shiftFetch<{ shift: CashShift; report: CashShiftReport }>(
    `/v1/shifts/${shiftId}/close`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo cerrar el turno.",
  );
}

// --- SPEC-WPAY14: operator X finish, audited amend-count and consolidated Z ---
export async function finishShift(
  shiftId: string,
  input: FinishShiftInput,
): Promise<FinishShiftResult> {
  return shiftFetch<FinishShiftResult>(
    `/v1/shifts/${encodeURIComponent(shiftId)}/finish`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo finalizar el turno.",
  );
}

export async function amendShiftCount(
  shiftId: string,
  input: AmendShiftCountInput,
): Promise<FinishShiftResult> {
  return shiftFetch<FinishShiftResult>(
    `/v1/shifts/${encodeURIComponent(shiftId)}/amend-count`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo corregir el conteo del turno.",
  );
}

export async function fetchPendingFinishedShift(
  operatorId: string,
  emissionPoint = getCurrentEmissionPoint(useAuthStore.getState().businessId),
): Promise<CashShift | null> {
  const qs = new URLSearchParams({
    status: "FINISHED",
    operator_id: operatorId,
    emission_point: emissionPoint,
    limit: "10",
  });
  const data = await shiftFetch<{ items?: CashShift[] } | CashShift[]>(
    `/v1/shifts?${qs.toString()}`,
    {},
    "No se pudo consultar el turno finalizado pendiente de Z.",
  );
  const rawItems = Array.isArray(data) ? data : (data?.items ?? []);
  const items = rawItems.filter((item) => item.status === "FINISHED");
  return items[0] ?? null;
}

export async function getPendingZ(
  emissionPoint = getCurrentEmissionPoint(useAuthStore.getState().businessId),
  businessId?: string,
): Promise<ZPendingReport> {
  const qs = new URLSearchParams({ emission_point: emissionPoint });
  const trimmedBusinessId = businessId?.trim();
  if (trimmedBusinessId) {
    qs.set("business_id", trimmedBusinessId);
  }
  return shiftFetch<ZPendingReport>(
    `/v1/shifts/z-pending?${qs.toString()}`,
    {},
    "No se pudo consultar el estado del Cierre Z.",
  );
}

export async function closeZ(input: CloseZInput): Promise<ZClosureReport> {
  return shiftFetch<ZClosureReport>(
    "/v1/shifts/z-close",
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo ejecutar el Cierre Z.",
  );
}

export async function getZClosure(id: string): Promise<ZClosureReport> {
  return shiftFetch<ZClosureReport>(
    `/v1/shifts/z-closures/${encodeURIComponent(id)}`,
    {},
    "No se pudo consultar el Cierre Z.",
  );
}

export function getCurrentEmissionPoint(businessId?: string): string {
  return getStoredEmissionPoint(businessId ?? "");
}

/** Thin adapter injected into the SDK shift dialogs (transport stays in this app). */
export const shiftApiAdapter: ShiftApiAdapter = {
  getShiftSettings,
  upsertShiftSettings,
  fetchCurrentShift,
  getCurrentShiftByPoint,
  fetchShiftReport,
  openShift,
  recordShiftMovement,
  closeShift,
  finishShift,
  amendShiftCount,
  fetchPendingFinishedShift,
  getPendingZ,
  closeZ,
  getZClosure,
  fetchCashiers: async () => {
    const cashiers = await fetchCashiers();
    return cashiers
      .filter((cashier): cashier is Cashier & { id: string } => typeof cashier.id === "string" && cashier.id.trim() !== "")
      .map((cashier) => ({
        id: cashier.id,
        username: cashier.username,
        display_name: cashier.display_name,
      }));
  },
  handoffShift,
  getEmissionPoint: () => getCurrentEmissionPoint(useAuthStore.getState().businessId),
  setEmissionPoint: (emissionPoint) =>
    setStoredEmissionPoint(useAuthStore.getState().businessId, emissionPoint),
};
