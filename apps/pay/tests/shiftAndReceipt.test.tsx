import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThermalReceiptPrint } from "@wearemobi/pay/print";
import { ShiftDrawerDialog, type ShiftApiAdapter } from "@wearemobi/pay/shift";

const shiftApi = vi.hoisted(() => ({
  fetchCurrentShift: vi.fn(),
  fetchShiftReport: vi.fn(),
  openShift: vi.fn(),
  recordShiftMovement: vi.fn(),
  closeShift: vi.fn(),
  finishShift: vi.fn(),
  amendShiftCount: vi.fn(),
  fetchPendingFinishedShift: vi.fn(() => Promise.resolve(null)),
  getPendingZ: vi.fn(),
  closeZ: vi.fn(),
  getZClosure: vi.fn(),
  getCurrentEmissionPoint: vi.fn(() => "M001"),
  resolveTenantId: vi.fn(() => "tenant_test"),
  getShiftSettings: vi.fn(() => Promise.resolve({ mode: "PARALLEL" as const })),
  getCurrentShiftByPoint: vi.fn(() => Promise.resolve(null)),
  handoffShift: vi.fn(),
  fetchCashiers: vi.fn(() => Promise.resolve([])),
  upsertShiftSettings: vi.fn(),
}));

vi.mock("../src/lib/api", () => ({
  ...shiftApi,
  shiftApiAdapter: {
    getShiftSettings: shiftApi.getShiftSettings,
    upsertShiftSettings: shiftApi.upsertShiftSettings,
    fetchCurrentShift: shiftApi.fetchCurrentShift,
    getCurrentShiftByPoint: shiftApi.getCurrentShiftByPoint,
    fetchShiftReport: shiftApi.fetchShiftReport,
    openShift: shiftApi.openShift,
    recordShiftMovement: shiftApi.recordShiftMovement,
    closeShift: shiftApi.closeShift,
    finishShift: shiftApi.finishShift,
    amendShiftCount: shiftApi.amendShiftCount,
    fetchPendingFinishedShift: shiftApi.fetchPendingFinishedShift,
    getPendingZ: shiftApi.getPendingZ,
    closeZ: shiftApi.closeZ,
    getZClosure: shiftApi.getZClosure,
    fetchCashiers: shiftApi.fetchCashiers,
    handoffShift: shiftApi.handoffShift,
  },
}));

const adapter: ShiftApiAdapter = {
  getShiftSettings: shiftApi.getShiftSettings,
  upsertShiftSettings: shiftApi.upsertShiftSettings,
  fetchCurrentShift: shiftApi.fetchCurrentShift,
  getCurrentShiftByPoint: shiftApi.getCurrentShiftByPoint,
  fetchShiftReport: shiftApi.fetchShiftReport,
  openShift: shiftApi.openShift,
  recordShiftMovement: shiftApi.recordShiftMovement,
  closeShift: shiftApi.closeShift,
  finishShift: shiftApi.finishShift,
  amendShiftCount: shiftApi.amendShiftCount,
  fetchPendingFinishedShift: shiftApi.fetchPendingFinishedShift,
  getPendingZ: shiftApi.getPendingZ,
  closeZ: shiftApi.closeZ,
  getZClosure: shiftApi.getZClosure,
  fetchCashiers: shiftApi.fetchCashiers,
  handoffShift: shiftApi.handoffShift,
};

describe("SPEC-WPAY2 shifts and thermal receipt", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders thermal receipt with fiscal data and switches width", () => {
    const onWidth = vi.fn();
    const { container } = render(
      <ThermalReceiptPrint
        width="80mm"
        onWidthChange={onWidth}
        data={{
          businessName: "Mobi Coffee",
          emissionPoint: "M001",
          operatorName: "Cajero 1",
          documentType: "01",
          controlNumber: "DTE-01-M001-00000001",
          generationCode: "ABC-123",
          mhStatus: "PROCESSED",
          paymentMethod: "Efectivo",
          items: [{ description: "Cafe", quantity: 10000, unitPrice: 25000, lineTotal: 25000 }],
          subtotal: 25000,
          total: 25000,
          totalPaid: 30000,
          changeDue: 5000,
          issuedAt: "2026-11-22T10:00:00Z",
        }}
      />,
    );

    expect(screen.getByText(/DTE-01-M001-00000001/)).toBeInTheDocument();
    expect(screen.getAllByText(/ABC-123/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Tenant:/i)).not.toBeInTheDocument();
    expect(container.querySelector("svg")).toBeTruthy();
    expect(container.querySelector('img[src*="api.qrserver.com"]')).toBeNull();
    expect(screen.getByText(/MH: Timbrado/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "58mm" }));
    expect(onWidth).toHaveBeenCalledWith("58mm");
  });

  it("opens, finishes (X) and closes a shift with consolidated Z flow", async () => {
    const openShiftData = {
      id: "s1",
      status: "OPEN" as const,
      emission_point: "M001",
      operator_id: "op1",
      operator_name: "Cajero 1",
      opening_cash: 100000,
      cash_sales: 200000,
      card_sales: 0,
      transfer_sales: 0,
      total_sales: 200000,
      cash_in: 0,
      cash_out: 0,
      expected_cash: 300000,
    };
    const finishedShiftData = {
      ...openShiftData,
      status: "FINISHED" as const,
      counted_cash: 300000,
      difference_cash: 0,
      finished_at: "2026-12-29T18:00:00Z",
    };
    const closedShiftData = {
      ...finishedShiftData,
      status: "CLOSED" as const,
      z_folio: 1,
      z_closure_id: "z-1",
      closed_at: "2026-12-29T18:05:00Z",
    };
    const zTotals = {
      opening_cash: 100000,
      cash_sales: 200000,
      card_sales: 0,
      transfer_sales: 0,
      total_sales: 200000,
      cash_in: 0,
      cash_out: 0,
      expected_cash: 300000,
      counted_cash: 300000,
      difference_cash: 0,
    };
    const emptyPendingZ = {
      emission_point: "M001",
      business_id: "biz1",
      can_close: false,
      open_shift_count: 0,
      finished_shift_count: 0,
      open_shifts: [],
      operators: [],
      totals: {
        opening_cash: 0,
        cash_sales: 0,
        card_sales: 0,
        transfer_sales: 0,
        total_sales: 0,
        cash_in: 0,
        cash_out: 0,
        expected_cash: 0,
        counted_cash: 0,
        difference_cash: 0,
      },
    };
    const readyPendingZ = {
      emission_point: "M001",
      business_id: "biz1",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [
        {
          operator_id: "op1",
          operator_name: "Cajero 1",
          shift_id: "s1",
          report: { shift: finishedShiftData, movements: [], movement_count: 0 },
        },
      ],
      totals: zTotals,
    };

    shiftApi.fetchCurrentShift.mockResolvedValue(null);
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: openShiftData,
      movements: [],
      movement_count: 0,
    });
    shiftApi.openShift.mockResolvedValue(openShiftData);
    shiftApi.finishShift.mockResolvedValue({
      shift: finishedShiftData,
      report: { shift: finishedShiftData, movements: [], movement_count: 0 },
    });
    shiftApi.getPendingZ
      .mockResolvedValueOnce(emptyPendingZ)
      .mockResolvedValue(readyPendingZ);
    shiftApi.closeZ.mockResolvedValue({
      closure: {
        id: "z-1",
        emission_point: "M001",
        business_id: "biz1",
        z_folio: 1,
        closed_by_user_id: "op1",
        closed_at: "2026-12-29T18:05:00Z",
        shift_count: 1,
        totals: zTotals,
      },
      operators: [
        {
          operator_id: "op1",
          operator_name: "Cajero 1",
          shift_id: "s1",
          report: { shift: closedShiftData, movements: [], movement_count: 0 },
        },
      ],
    });

    const onShiftChange = vi.fn();
    render(
      <ShiftDrawerDialog
        open
        onClose={vi.fn()}
        onShiftChange={onShiftChange}
        api={adapter}
        operator={{ id: "op1", name: "Cajero 1", businessId: "biz1" }}
        roles={["MANAGER"]}
        emissionPoint="M001"
        onLogout={vi.fn()}
      />,
    );

    await screen.findByText(/Apertura de Turno/i);
    fireEvent.change(screen.getByLabelText(/Fondo inicial \(USD\)/i), { target: { value: "10.00" } });
    fireEvent.click(screen.getByRole("button", { name: /Abrir caja/i }));
    await waitFor(() => expect(shiftApi.openShift).toHaveBeenCalled());

    const countOption = await screen.findByRole("button", { name: /Conteo de caja/i });
    fireEvent.click(countOption);
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "30.00" } });
    fireEvent.click(screen.getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));
    await waitFor(() =>
      expect(shiftApi.finishShift).toHaveBeenCalledWith("s1", {
        counted_cash: 300000,
        difference_reason: undefined,
        notes: undefined,
      }),
    );

    expect(await screen.findByTestId("shift-finished-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    const executeZ = await screen.findByRole("button", { name: /Ejecutar Cierre Z/i });
    await waitFor(() => expect(executeZ).toBeEnabled());
    fireEvent.click(executeZ);
    await waitFor(() =>
      expect(shiftApi.closeZ).toHaveBeenCalledWith({
        emission_point: "M001",
        business_id: "biz1",
        notes: undefined,
      }),
    );
    expect(await screen.findByText(/Cierre Z consolidado registrado/i)).toBeInTheDocument();
  });
});
