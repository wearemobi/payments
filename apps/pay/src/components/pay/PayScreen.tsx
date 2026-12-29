import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertCircle, CreditCard, RefreshCw, Settings, Wallet } from "lucide-react";
import { formatScaledMoney } from "@wearemobi/money";
import { cn, type ThemeMode } from "@wearemobi/ui";
import { SatelliteHeader, useDebouncedValue } from "@wearemobi/satellite";
import { DeviceSettingsDialog, ShiftDrawerDialog } from "@wearemobi/pay/shift";
import {
  fetchBusinesses,
  fetchCurrentShift,
  fetchOrderDetail,
  fetchTenantFiscalPolicy,
  fetchUnpaidOrders,
  getCurrentEmissionPoint,
  resolveTenantId,
  shiftApiAdapter,
  type Business,
  type CashShift,
  type Order,
  type OrderItem,
  type TenantFiscalPolicy,
  type UnpaidOrderOrigin,
} from "../../lib/api";
import { storedBusinessId, useAuthStore } from "../../store/auth";
import OrderQueuePanel from "./OrderQueuePanel";
import OrderSettlementPanel from "./OrderSettlementPanel";

function RibbonAction({
  icon,
  label,
  active = false,
  disabled = false,
  ariaLabel,
  title,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  disabled?: boolean;
  ariaLabel: string;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      className={cn(
        "flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-tint/40 disabled:pointer-events-none disabled:opacity-50 sm:h-10 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:px-3 sm:py-0 sm:text-xs",
        active
          ? "border-transparent bg-app-tint text-app-tint-foreground hover:opacity-95"
          : "border-border/70 bg-background text-foreground/85 hover:bg-muted/70 hover:text-foreground",
      )}
    >
      <span className="flex items-center justify-center">{icon}</span>
      <span className="leading-none whitespace-nowrap">{label}</span>
    </button>
  );
}

type FontScale = "sm" | "base" | "lg";
const SCALE_KEY = "ware-pay.fontScale";

function readScale(): FontScale {
  try {
    const v = window.localStorage.getItem(SCALE_KEY);
    return v === "sm" || v === "lg" ? v : "base";
  } catch { return "base"; }
}
function scaleMultiplier(s: FontScale): number { return s === "sm" ? 0.92 : s === "lg" ? 1.1 : 1; }

interface Props { theme?: ThemeMode; onToggleTheme?: () => void; }

function readInitialOrderId(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get("order")?.trim();
    return id || null;
  } catch {
    return null;
  }
}

function clearOrderUrlParam(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("order")) return;
    url.searchParams.delete("order");
    window.history.replaceState({}, "", url.toString());
  } catch {
    // ignore in restricted environments
  }
}

export default function PayScreen({ theme, onToggleTheme }: Props) {
  const storedOperatorName = useAuthStore((s) => s.operatorName);
  const operatorName = storedOperatorName || "Cajero";
  const operatorId = useAuthStore((s) => s.operatorId);
  const roles = useAuthStore((s) => s.roles);
  const logout = useAuthStore((s) => s.logout);
  const activeBusinessId = useAuthStore((s) => s.businessId);
  const setBusinessId = useAuthStore((s) => s.setBusinessId);

  const [fontScale, setFontScale] = useState<FontScale>(readScale);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [origin, setOrigin] = useState<UnpaidOrderOrigin>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(readInitialOrderId);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [detailItems, setDetailItems] = useState<OrderItem[]>([]);
  const [detailError, setDetailError] = useState("");
  const [detailRetry, setDetailRetry] = useState(0);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [currentShift, setCurrentShift] = useState<CashShift | null>(null);
  const [emissionVersion, setEmissionVersion] = useState(0);
  const [fiscalPolicy, setFiscalPolicy] = useState<TenantFiscalPolicy>({ allowDeferredDte: false });

  const debouncedSearch = useDebouncedValue(search, 250);
  const emissionPoint = useMemo(() => getCurrentEmissionPoint(activeBusinessId), [activeBusinessId, emissionVersion]);

  useEffect(() => { try { window.localStorage.setItem(SCALE_KEY, fontScale); } catch {} }, [fontScale]);

  useEffect(() => {
    let cancelled = false;
    fetchTenantFiscalPolicy()
      .then((policy) => { if (!cancelled) setFiscalPolicy(policy); })
      .catch(() => { if (!cancelled) setFiscalPolicy({ allowDeferredDte: false }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchBusinesses().then((list) => {
      if (cancelled) return;
      setBusinesses(list);
      const candidate =
        list.find((b) => b.id === activeBusinessId) ??
        list.find((b) => b.id === storedBusinessId(resolveTenantId())) ??
        list[0];
      if (candidate?.id && candidate.id !== activeBusinessId) setBusinessId(candidate.id);
    }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    const operatorId = useAuthStore.getState().operatorId;
    if (!operatorId) return;
    fetchCurrentShift(operatorId, emissionPoint)
      .then((s) => { if (!cancelled) setCurrentShift(s?.status === "OPEN" ? s : null); })
      .catch(() => { if (!cancelled) setCurrentShift(null); });
    return () => { cancelled = true; };
  }, [emissionPoint, emissionVersion]);

  const loadOrders = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetchUnpaidOrders({ search: debouncedSearch, businessId: activeBusinessId || undefined, origin })
      .then((list) => { if (!cancelled) setOrders(list); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debouncedSearch, activeBusinessId, origin]);

  useEffect(() => {
    const cancel = loadOrders();
    return cancel;
  }, [loadOrders, refreshToken]);

  useEffect(() => {
    if (!selectedId) { setDetailOrder(null); setDetailItems([]); setDetailError(""); return; }
    let cancelled = false;
    setItemsLoading(true);
    setDetailError("");
    fetchOrderDetail(selectedId)
      .then((d) => {
        if (!cancelled) {
          setDetailOrder(d.order ?? null);
          setDetailItems(d.items ?? []);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setDetailOrder(null);
          setDetailItems([]);
          setDetailError(err?.message || "No se pudo cargar el detalle de la orden");
        }
      })
      .finally(() => { if (!cancelled) setItemsLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, detailRetry]);

  const handleShiftChange = useCallback((s: CashShift | null) => {
    setCurrentShift(s?.status === "OPEN" ? s : null);
  }, []);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedId) ?? (detailOrder?.id === selectedId ? detailOrder : null),
    [orders, selectedId, detailOrder],
  );
  const pendingTotal = orders.reduce((a, o) => a + (o.total_amount ?? 0), 0);

  function handleSettled() {
    setSelectedId(null);
    setDetailOrder(null);
    setDetailItems([]);
    clearOrderUrlParam();
    setRefreshToken((t) => t + 1);
  }

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <SatelliteHeader
        title="Pagos"
        tenantId={resolveTenantId()}
        icon={<CreditCard className="size-4" aria-hidden="true" />}
        businesses={
          businesses.length > 1
            ? [{ id: "", name: "Todos" }, ...businesses]
            : businesses
        }
        activeBusinessId={activeBusinessId}
        onBusinessChange={setBusinessId}
        operatorName={operatorName}
        bottomSlot={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  En cola
                </span>
                <strong className="text-lg font-bold leading-none tabular-nums text-foreground">
                  {orders.length}
                </strong>
              </div>
              <span aria-hidden="true" className="h-7 w-px shrink-0 bg-border" />
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  Pendiente
                </span>
                <strong className="text-lg font-bold leading-none tabular-nums text-app-tint">
                  {formatScaledMoney(pendingTotal)}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 sm:flex sm:shrink-0 sm:items-center">
              <RibbonAction
                icon={<Wallet className="size-4" aria-hidden="true" />}
                label={currentShift ? "Turno" : "Abrir caja"}
                active={!currentShift}
                ariaLabel={currentShift ? "Turno abierto" : "Abrir caja"}
                title="Turno de caja"
                onClick={() => setShiftOpen(true)}
              />
              <RibbonAction
                icon={
                  <RefreshCw
                    className={cn("size-4", loading && "animate-spin")}
                    aria-hidden="true"
                  />
                }
                label="Actualizar"
                disabled={loading}
                ariaLabel="Actualizar cola de órdenes"
                title="Actualizar cola de órdenes"
                onClick={() => setRefreshToken((t) => t + 1)}
              />
              <RibbonAction
                icon={<Settings className="size-4" aria-hidden="true" />}
                label="Config"
                ariaLabel="Configurar caja"
                title={`Configurar caja (${emissionPoint})`}
                onClick={() => setSettingsOpen(true)}
              />
            </div>
          </div>
        }
        viewOptions={
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              Escala de texto
            </span>
            <div
              role="group"
              aria-label="Escala"
              className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/60 p-0.5 text-xs"
            >
              {(["sm", "base", "lg"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFontScale(s)}
                  aria-pressed={fontScale === s}
                  className={cn(
                    "rounded-md py-1 font-semibold transition-colors",
                    fontScale === s
                      ? "bg-accent-brand text-accent-brand-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {s === "sm" ? "A-" : s === "lg" ? "A+" : "A"}
                </button>
              ))}
            </div>
          </div>
        }
        theme={theme}
        onToggleTheme={onToggleTheme}
        onLogout={logout}
      />

      <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-3" style={{ zoom: scaleMultiplier(fontScale) }}>
        <div className="grid min-h-full grid-cols-1 gap-3 lg:h-full lg:min-h-0 lg:grid-cols-2">
          <OrderQueuePanel
            orders={orders}
            selectedOrderId={selectedId}
            onSelect={(o) => setSelectedId(o.id ?? null)}
            search={search}
            onSearchChange={setSearch}
            origin={origin}
            onOriginChange={setOrigin}
            businesses={businesses}
            activeBusinessId={activeBusinessId}
            onBusinessChange={setBusinessId}
            loading={loading}
            error={error}
            onRetry={() => setRefreshToken((t) => t + 1)}
          />
          <div className="flex min-h-[18rem] min-w-0 flex-col gap-2">
            {detailError && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{detailError}</span>
                <button type="button" className="font-medium underline" onClick={() => setDetailRetry((n) => n + 1)}>Reintentar</button>
              </div>
            )}
            <OrderSettlementPanel
              order={selectedOrder}
              items={detailItems}
              itemsLoading={itemsLoading}
              onSettled={handleSettled}
              fiscalPolicy={fiscalPolicy}
            />
          </div>
        </div>
      </main>

      <DeviceSettingsDialog
        open={settingsOpen}
        api={shiftApiAdapter}
        roles={roles}
        emissionPoint={emissionPoint}
        currentShift={currentShift}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => setEmissionVersion((v) => v + 1)}
      />

      <ShiftDrawerDialog
        open={shiftOpen}
        onClose={() => setShiftOpen(false)}
        api={shiftApiAdapter}
        operator={{ id: operatorId, name: storedOperatorName || operatorId, businessId: activeBusinessId }}
        roles={roles}
        emissionPoint={emissionPoint}
        onShiftChange={handleShiftChange}
        onLogout={logout}
      />
    </div>
  );
}
