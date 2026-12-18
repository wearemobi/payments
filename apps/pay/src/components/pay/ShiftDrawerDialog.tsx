import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Wallet, X } from "lucide-react";
import { Badge, Button, Input } from "@payments/common";
import {
  closeShift,
  fetchCurrentShift,
  fetchShiftReport,
  getCurrentEmissionPoint,
  openShift,
  recordShiftMovement,
  resolveTenantId,
  type CashShift,
  type CashShiftReport,
} from "../../lib/api";
import { formatScaledMoney, parseMoneyInput, roundToCents } from "../../lib/quantity";
import { useAuthStore } from "../../store/auth";
import ShiftReportPrint, {
  formatReportTimestamp,
  formatShiftZFolio,
  movementTypeLabel,
  resolveShiftBreakdown,
  resolveShiftSaleCount,
  type ShiftReportPrintData,
} from "./ShiftReportPrint";
import type { ThermalPaperWidth } from "./ThermalReceiptPrint";

interface Props {
  open: boolean;
  onClose: () => void;
  onShiftChange?: (shift: CashShift | null) => void;
}

const CLOSE_ROLES = ["MANAGER", "ADMIN"];

function shiftBadge(status?: string) {
  if (status === "OPEN") return <Badge variant="default">OPEN</Badge>;
  if (status === "CLOSED") return <Badge variant="secondary">CLOSED</Badge>;
  return null;
}

function differenceBadge(diff: number | null | undefined) {
  if (diff == null) return null;
  if (diff === 0) return <Badge className="bg-emerald-500/15 text-emerald-600">Cuadrado</Badge>;
  if (diff > 0) return <Badge className="bg-amber-500/15 text-amber-700">Sobrante</Badge>;
  return <Badge className="bg-destructive/15 text-destructive">Faltante</Badge>;
}

function hasCloseRole(roles: string[] | undefined): boolean {
  return (roles ?? []).some((role) => CLOSE_ROLES.includes(role.trim().toUpperCase()));
}

function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const [whole = "", ...rest] = cleaned.split(".");
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join("").slice(0, 2)}`;
}

export default function ShiftDrawerDialog({ open, onClose, onShiftChange }: Props) {
  const onShiftChangeRef = useRef(onShiftChange);
  onShiftChangeRef.current = onShiftChange;
  const operatorId = useAuthStore((s) => s.operatorId);
  const operatorName = useAuthStore((s) => s.operatorName);
  const businessId = useAuthStore((s) => s.businessId);
  const roles = useAuthStore((s) => s.roles);
  const canCloseShift = hasCloseRole(roles);
  const emissionPoint = getCurrentEmissionPoint(businessId);

  const [shift, setShift] = useState<CashShift | null>(null);
  const [report, setReport] = useState<CashShiftReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openingCash, setOpeningCash] = useState("0.00");
  const [movementType, setMovementType] = useState<"CASH_IN" | "CASH_OUT">("CASH_IN");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [controlCountedCash, setControlCountedCash] = useState("");
  const [ticketWidth, setTicketWidth] = useState<ThermalPaperWidth>("80mm");
  const [showTicket, setShowTicket] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setCountedCash("");
    setControlCountedCash("");
    setShowTicket(false);
    fetchCurrentShift(operatorId, emissionPoint)
      .then(async (current) => {
        if (cancelled) return;
        setShift(current);
        onShiftChangeRef.current?.(current);
        if (current?.id) {
          const rep = await fetchShiftReport(current.id);
          if (!cancelled) setReport(rep);
        } else {
          setReport(null);
        }
      })
      .catch((e: Error) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, operatorId, emissionPoint]);

  if (!open) return null;

  async function refresh(id: string) {
    const [current, rep] = await Promise.all([
      fetchCurrentShift(operatorId, emissionPoint),
      fetchShiftReport(id),
    ]);
    setShift(current);
    setReport(rep);
    onShiftChange?.(current?.status === "OPEN" ? current : null);
  }

  async function handleOpen() {
    const scaled = parseMoneyInput(openingCash);
    if (scaled == null) return setError("Ingresa un fondo inicial válido.");
    setBusy(true); setError("");
    try {
      const created = await openShift({
        business_id: businessId || undefined,
        emission_point: emissionPoint,
        operator_id: operatorId,
        operator_name: operatorName || operatorId,
        opening_cash: scaled,
      });
      setShift(created);
      onShiftChange?.(created);
      setReport(await fetchShiftReport(created.id));
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo abrir el turno."); }
    finally { setBusy(false); }
  }

  async function handleMovement() {
    if (!shift) return;
    const scaled = parseMoneyInput(movementAmount);
    if (scaled == null || scaled <= 0) return setError("Ingresa un monto mayor a 0.");
    if (!movementReason.trim()) return setError("La razón del movimiento es requerida.");
    setBusy(true); setError("");
    try {
      await recordShiftMovement(shift.id, {
        movement_type: movementType,
        amount: scaled,
        reason: movementReason.trim(),
        operator_id: operatorId,
      });
      setMovementAmount(""); setMovementReason("");
      await refresh(shift.id);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo registrar el movimiento."); }
    finally { setBusy(false); }
  }

  async function handleClose() {
    if (!shift) return;
    const scaled = parseMoneyInput(countedCash);
    if (scaled == null) return setError("Ingresa el efectivo contado.");
    setBusy(true); setError("");
    try {
      const result = await closeShift(shift.id, { counted_cash: scaled });
      setShift(result.shift);
      setReport(result.report);
      setCountedCash("");
      setControlCountedCash("");
      setShowTicket(false);
      onShiftChange?.(result.shift.status === "OPEN" ? result.shift : null);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo cerrar el turno."); }
    finally { setBusy(false); }
  }

  const active = shift?.status === "OPEN" ? shift : null;
  const closed = shift?.status === "CLOSED" ? shift : null;
  const totals = report?.totals;
  const reportShift = report?.shift ?? active;
  const activeBreakdown = resolveShiftBreakdown(report);
  const activeSaleCount = resolveShiftSaleCount(report);
  const reportMovements = report?.movements ?? [];

  const openingCashValue = active?.opening_cash ?? 0;
  const cashSales = reportShift?.cash_sales ?? totals?.cash_sales ?? active?.cash_sales ?? 0;
  const cardSales = reportShift?.card_sales ?? totals?.card_sales ?? active?.card_sales ?? 0;
  const transferSales = reportShift?.transfer_sales ?? totals?.transfer_sales ?? active?.transfer_sales ?? 0;
  const totalSales =
    reportShift?.total_sales ??
    totals?.total_sales ??
    active?.total_sales ??
    cashSales + cardSales + transferSales;
  const cashIn = reportShift?.cash_in ?? totals?.cash_in ?? active?.cash_in ?? 0;
  const cashOut = reportShift?.cash_out ?? totals?.cash_out ?? active?.cash_out ?? 0;
  const expectedCash = reportShift?.expected_cash ?? totals?.expected_cash ?? active?.expected_cash ?? 0;

  const parsedCounted = parseMoneyInput(countedCash);
  const countedDifferenceCents =
    parsedCounted != null ? roundToCents(parsedCounted - expectedCash) : null;
  const controlCountedScaled = parseMoneyInput(controlCountedCash);
  const controlDifferenceCents =
    controlCountedScaled != null ? roundToCents(controlCountedScaled - expectedCash) : null;
  const closedRawDifference = closed?.difference_cash ?? report?.shift?.difference_cash;
  const closedDifferenceCents =
    closedRawDifference != null ? roundToCents(closedRawDifference) : null;
  const closedCashSales = closed?.cash_sales ?? report?.shift?.cash_sales ?? 0;
  const closedCardSales = closed?.card_sales ?? report?.shift?.card_sales ?? 0;
  const closedTransferSales = closed?.transfer_sales ?? report?.shift?.transfer_sales ?? 0;

  const xTicketData: ShiftReportPrintData | null = active
    ? {
        kind: "X",
        emissionPoint: active.emission_point || emissionPoint,
        operatorName: active.operator_name || operatorName || operatorId,
        openedAt: active.opened_at,
        generatedAt: report?.generated_at,
        closedAt: active.closed_at,
        openingCash: openingCashValue,
        cashSales,
        cardSales,
        transferSales,
        totalSales,
        cashIn,
        cashOut,
        expectedCash,
        countedCash: controlCountedScaled ?? undefined,
        differenceCash: controlDifferenceCents ?? undefined,
        breakdown: activeBreakdown,
      }
    : null;

  const zTicketData: ShiftReportPrintData | null = closed
    ? {
        kind: "Z",
        emissionPoint: closed.emission_point || report?.shift?.emission_point || emissionPoint,
        operatorName: closed.operator_name || report?.shift?.operator_name || operatorName || operatorId,
        openedAt: closed.opened_at ?? report?.shift?.opened_at,
        generatedAt: report?.generated_at,
        closedAt: closed.closed_at,
        openingCash: closed.opening_cash ?? 0,
        cashSales: closedCashSales,
        cardSales: closedCardSales,
        transferSales: closedTransferSales,
        totalSales:
          closed.total_sales ??
          report?.shift?.total_sales ??
          closedCashSales + closedCardSales + closedTransferSales,
        cashIn: closed.cash_in ?? report?.shift?.cash_in ?? 0,
        cashOut: closed.cash_out ?? report?.shift?.cash_out ?? 0,
        expectedCash: closed.expected_cash ?? report?.shift?.expected_cash ?? 0,
        countedCash: closed.counted_cash ?? report?.shift?.counted_cash ?? undefined,
        differenceCash: closedDifferenceCents ?? undefined,
        differenceReason: closed.difference_reason ?? report?.shift?.difference_reason ?? undefined,
        zFolio: closed.z_folio ?? report?.shift?.z_folio ?? undefined,
        breakdown: activeBreakdown,
      }
    : null;

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Turno de caja"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl ${active || closed ? "max-w-3xl" : "max-w-xl"}`}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-accent-brand" aria-hidden="true" />
            <h2 className="text-base font-bold">Turno de Caja</h2>
            {shiftBadge(shift?.status)}
          </div>
          <Button variant="ghost" size="xs" className="h-8 w-8 px-0" onClick={onClose} disabled={busy} aria-label="Cerrar turno">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="flex flex-col gap-4">
            {loading && <p className="text-sm text-muted-foreground">Cargando turno…</p>}
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {!loading && !active && !closed && (
              <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
                <h3 className="text-sm font-semibold">Apertura de Turno</h3>
                <p className="text-xs text-muted-foreground">Tenant {resolveTenantId()} · Punto {emissionPoint} · Operador {operatorName || operatorId}</p>
                <label className="flex flex-col gap-1 text-xs font-medium">Fondo inicial (USD)
                  <Input inputMode="decimal" value={openingCash} onChange={(e) => setOpeningCash(sanitizeMoneyInput(e.target.value))} />
                </label>
                <Button variant="accent" onClick={() => void handleOpen()} disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  Abrir caja
                </Button>
              </div>
            )}

            {active && (
              <>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Punto de emisión: <strong className="text-foreground">{active.emission_point || emissionPoint}</strong></span>
                  <span>Operador: <strong className="text-foreground">{active.operator_name || operatorName || operatorId}</strong></span>
                  {active.opened_at && <span>Apertura: {formatReportTimestamp(active.opened_at)}</span>}
                  {report?.generated_at && <span>Generado: {formatReportTimestamp(report.generated_at)}</span>}
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Fondo inicial</p><p className="font-bold">{formatScaledMoney(openingCashValue)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Ventas efectivo</p><p className="font-bold">{formatScaledMoney(cashSales)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Ventas tarjeta</p><p className="font-bold">{formatScaledMoney(cardSales)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Ventas transferencia</p><p className="font-bold">{formatScaledMoney(transferSales)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Total ventas</p><p className="font-bold">{formatScaledMoney(totalSales)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Entradas</p><p className="font-bold">{formatScaledMoney(cashIn)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Salidas</p><p className="font-bold">{formatScaledMoney(cashOut)}</p></div>
                  <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Efectivo esperado</p><p className="font-bold">{formatScaledMoney(expectedCash)}</p></div>
                </div>

                <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Desglose por tipo</h3>
                    <span className="text-[11px] text-muted-foreground">Ventas: {activeSaleCount}</span>
                  </div>
                  {activeBreakdown.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Sin movimientos registrados.</p>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-muted-foreground">
                          <th className="py-1 font-medium">Tipo</th>
                          <th className="py-1 text-right font-medium">Cant.</th>
                          <th className="py-1 text-right font-medium">Monto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeBreakdown.map((row) => (
                          <tr key={row.movement_type} className="border-t border-border">
                            <td className="py-1">{movementTypeLabel(row.movement_type)}</td>
                            <td className="py-1 text-right font-mono">{row.count}</td>
                            <td className="py-1 text-right font-mono">{formatScaledMoney(row.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <h3 className="text-sm font-semibold">Conteo de control X</h3>
                  <p className="text-[11px] text-muted-foreground">Control local: no cierra el turno ni se guarda.</p>
                  <label className="flex flex-col gap-1 text-xs font-medium">Conteo de control (USD)
                    <Input inputMode="decimal" value={controlCountedCash} onChange={(e) => setControlCountedCash(sanitizeMoneyInput(e.target.value))} />
                  </label>
                  {controlDifferenceCents != null && (
                    <p className="text-xs text-muted-foreground">
                      Diferencia local: <span className="font-mono font-semibold">{formatScaledMoney(controlDifferenceCents)}</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <h3 className="text-sm font-semibold">Entrega de turno</h3>
                  <p className="text-xs text-muted-foreground">
                    <strong className="text-foreground">Ruta con supervisor (MANAGER/ADMIN):</strong> ejecutar el Cierre Z para sellar la responsabilidad y abrir un turno nuevo con el fondo declarado por el entrante.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <strong className="text-foreground">Ruta sin supervisor:</strong> imprimir el Corte X de entrega con el conteo y las firmas; un supervisor debe cerrar el Z. El turno saliente puede permanecer abierto.
                  </p>
                </div>

                <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <h3 className="text-sm font-semibold">Movimiento de caja chica</h3>
                  <div className="flex gap-2">
                    <Button type="button" variant={movementType === "CASH_IN" ? "default" : "outline"} size="sm" onClick={() => setMovementType("CASH_IN")}>Entrada</Button>
                    <Button type="button" variant={movementType === "CASH_OUT" ? "default" : "outline"} size="sm" onClick={() => setMovementType("CASH_OUT")}>Salida</Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-xs font-medium">Monto (USD)<Input inputMode="decimal" value={movementAmount} onChange={(e) => setMovementAmount(sanitizeMoneyInput(e.target.value))} /></label>
                    <label className="flex flex-col gap-1 text-xs font-medium">Razón<Input value={movementReason} onChange={(e) => setMovementReason(e.target.value)} /></label>
                  </div>
                  <Button variant="outline" onClick={() => void handleMovement()} disabled={busy}>Registrar movimiento</Button>
                </div>

                {reportMovements.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                    <h3 className="text-sm font-semibold">Movimientos ({report?.movement_count ?? reportMovements.length})</h3>
                    <ul className="flex flex-col gap-1 text-xs">
                      {reportMovements.map((m, i) => (
                        <li key={m.id ?? i} className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1">
                          <span>{movementTypeLabel(m.movement_type)} · {m.reason || "—"}</span>
                          <span className="font-mono">{formatScaledMoney(m.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {canCloseShift && (
                  <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                    <h3 className="text-sm font-semibold">Corte X / Cierre Z</h3>
                    <label className="flex flex-col gap-1 text-xs font-medium">Efectivo contado (USD)<Input inputMode="decimal" value={countedCash} onChange={(e) => setCountedCash(sanitizeMoneyInput(e.target.value))} /></label>
                    {countedDifferenceCents != null && (
                      <p className="text-xs text-muted-foreground">
                        Diferencia: <span className="font-mono font-semibold">{formatScaledMoney(countedDifferenceCents)}</span>
                      </p>
                    )}
                    <Button variant="accent" onClick={() => void handleClose()} disabled={busy}>Cerrar turno (Z)</Button>
                  </div>
                )}

                <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Ticket térmico X</h3>
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowTicket((v) => !v)} aria-expanded={showTicket}>
                      {showTicket ? "Ocultar ticket X" : "Ver ticket X"}
                    </Button>
                  </div>
                  {showTicket && xTicketData && (
                    <ShiftReportPrint
                      data={xTicketData}
                      width={ticketWidth}
                      onWidthChange={setTicketWidth}
                      printLabel="Imprimir Corte X"
                    />
                  )}
                </div>
              </>
            )}

            {closed && (
              <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
                <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">Cierre Z</h3>{differenceBadge(closedDifferenceCents)}</div>
                {typeof closed.z_folio === "number" && (
                  <p className="text-sm">Folio Z: <span className="font-mono font-bold">{formatShiftZFolio(closed.z_folio)}</span></p>
                )}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-sm">
                  <div><p className="text-muted-foreground text-xs">Esperado</p><p className="font-bold">{formatScaledMoney(closed.expected_cash ?? 0)}</p></div>
                  <div><p className="text-muted-foreground text-xs">Contado</p><p className="font-bold">{formatScaledMoney(closed.counted_cash ?? 0)}</p></div>
                  <div><p className="text-muted-foreground text-xs">Diferencia</p><p className="font-bold">{formatScaledMoney(closedDifferenceCents ?? 0)}</p></div>
                </div>
                {closed.difference_reason && (
                  <p className="text-xs text-muted-foreground">Motivo: {closed.difference_reason}</p>
                )}
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Ticket térmico Z</h3>
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowTicket((v) => !v)} aria-expanded={showTicket}>
                      {showTicket ? "Ocultar ticket Z" : "Ver ticket Z"}
                    </Button>
                  </div>
                  {showTicket && zTicketData && (
                    <ShiftReportPrint
                      data={zTicketData}
                      width={ticketWidth}
                      onWidthChange={setTicketWidth}
                      printLabel="Imprimir Corte Z"
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
