import { LayoutGrid, Search, Store, UtensilsCrossed } from "lucide-react";
import { formatScaledMoney } from "@wearemobi/money";
import { Badge, Button, Card, Input, cn } from "@wearemobi/ui";
import { formatFullDateTime, formatRelativeTime } from "@wearemobi/satellite";
import { classifyOrderOrigin, type Business, type Order, type UnpaidOrderOrigin } from "../../lib/api";

interface Props {
  orders: Order[];
  selectedOrderId: string | null;
  onSelect: (order: Order) => void;
  search: string;
  onSearchChange: (value: string) => void;
  origin: UnpaidOrderOrigin;
  onOriginChange: (origin: UnpaidOrderOrigin) => void;
  businesses: Business[];
  activeBusinessId: string;
  onBusinessChange: (id: string) => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
}

const ORIGIN_TABS: { value: UnpaidOrderOrigin; label: string }[] = [
  { value: "ALL", label: "Todas" },
  { value: "KITCHEN", label: "Cocina" },
  { value: "RETAIL", label: "Tienda" },
];

function channelLabel(order: Order): string {
  const type = String(order.order_type ?? "").trim().toUpperCase();
  const channel = String(order.source_channel ?? "").trim().toUpperCase();

  if (channel === "WHATSAPP" || type === "WHATSAPP") return "WhatsApp";
  if (channel === "INSTAGRAM" || type === "INSTAGRAM") return "Instagram";
  if (channel === "WEB" || channel === "ECOMMERCE" || type === "ECOMMERCE") return "Web";
  return classifyOrderOrigin(order) === "KITCHEN" ? "Cocina" : "Tienda";
}

function statusLabel(status?: string): string {
  const normalized = (status ?? "").trim().toUpperCase();
  if (normalized === "PENDING") return "Pendiente";
  if (normalized === "PAID") return "Pagada";
  if (normalized === "CANCELLED") return "Cancelada";
  return status ?? "";
}

export default function OrderQueuePanel({
  orders,
  selectedOrderId,
  onSelect,
  search,
  onSearchChange,
  origin,
  onOriginChange,
  businesses,
  activeBusinessId,
  onBusinessChange,
  loading,
  error,
  onRetry,
}: Props) {
  return (
    <Card className="flex min-h-[18rem] min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-col gap-3 border-b border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Órdenes por cobrar</h2>
          <Badge variant="outline" className="font-mono text-[11px]">
            {orders.length}
          </Badge>
        </div>

        <div className="flex h-10 items-center gap-5 border-b border-border">
          {ORIGIN_TABS.map((tab, index) => {
            const active = origin === tab.value;
            return (
              <div key={tab.value} className="flex h-full shrink-0 items-center gap-5">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onOriginChange(tab.value)}
                  className={cn(
                    "flex h-full shrink-0 items-center gap-1.5 border-b-2 text-sm font-medium transition-colors",
                    active
                      ? "border-app-tint text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.value === "ALL" && (
                    <LayoutGrid className="size-3.5" aria-hidden="true" />
                  )}
                  {tab.label}
                </button>
                {index === 0 && (
                  <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Buscar #ORD o cliente…"
              aria-label="Buscar orden"
              className="pl-9"
            />
          </div>
          {businesses.length > 1 && (
            <select
              aria-label="Filtrar por negocio"
              value={activeBusinessId}
              onChange={(e) => onBusinessChange(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background px-2 text-xs font-medium"
            >
              <option value="">Todos los negocios</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading && <p className="p-3 text-sm text-muted-foreground">Cargando órdenes…</p>}
        {!loading && error && (
          <div className="flex flex-col gap-2 p-3">
            <p role="alert" className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={onRetry} className="self-start">Reintentar</Button>
          </div>
        )}
        {!loading && !error && orders.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
            <p className="text-sm font-medium">No hay órdenes pendientes</p>
            <p className="text-xs text-muted-foreground">Las órdenes UNPAID aparecerán aquí.</p>
          </div>
        )}
        {!loading && !error && orders.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Órdenes pendientes de cobro">
            {orders.map((order) => {
              const id = order.id ?? "";
              const selected = id === selectedOrderId;
              const relativeTime = order.created_at ? formatRelativeTime(order.created_at) : null;
              const fullDateTime = order.created_at ? formatFullDateTime(order.created_at) : "";
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelect(order)}
                    className={cn(
                      "flex w-full flex-col gap-2 rounded-xl border p-3 text-left transition-colors",
                      selected
                        ? "border-accent-brand bg-accent-brand-soft"
                        : "border-border bg-background hover:bg-muted/40",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-mono text-sm font-semibold">
                          {order.display_id || `#${id.slice(0, 8)}`}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {order.customer_name || "Consumidor Final"}
                        </span>
                      </div>
                      <span className="font-mono text-sm font-bold">
                        {formatScaledMoney(order.total_amount ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        {classifyOrderOrigin(order) === "KITCHEN" ? (
                          <UtensilsCrossed className="size-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <Store className="size-3 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate font-medium text-foreground/75">
                          {channelLabel(order)}
                        </span>
                        {order.status && (
                          <>
                            <span aria-hidden="true" className="text-muted-foreground/50">
                              ·
                            </span>
                            <span>{statusLabel(order.status)}</span>
                          </>
                        )}
                      </span>
                      {relativeTime && (
                        <span
                          className="shrink-0"
                          title={fullDateTime || undefined}
                        >
                          {relativeTime}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
