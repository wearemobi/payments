import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ShiftDrawerDialog, type ShiftApiAdapter } from "@wearemobi/pay/shift";

const shiftApi = vi.hoisted(() => ({
  fetchCurrentShift: vi.fn(),
  fetchShiftReport: vi.fn(),
  openShift: vi.fn(),
  recordShiftMovement: vi.fn(),
  closeShift: vi.fn(),
  finishShift: vi.fn(),
  amendShiftCount: vi.fn(),
  fetchPendingFinishedShift: vi.fn(),
  getPendingZ: vi.fn(),
  closeZ: vi.fn(),
  getZClosure: vi.fn(),
  getCurrentEmissionPoint: vi.fn(() => "M001"),
  resolveTenantId: vi.fn(() => "tenant_test"),
  getShiftSettings: vi.fn(),
  getCurrentShiftByPoint: vi.fn(),
  handoffShift: vi.fn(),
  fetchCashiers: vi.fn(),
  upsertShiftSettings: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  state: {
    operatorId: "op1",
    operatorName: "Cajero 1",
    businessId: "biz1",
    tenantId: "tenant_test",
    roles: ["MANAGER"] as string[],
    logout: vi.fn(),
  },
}));

const shiftAdapter: ShiftApiAdapter = {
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

function renderShiftDialog(onClose = vi.fn()) {
  return render(
    <ShiftDrawerDialog
      open
      onClose={onClose}
      api={shiftAdapter}
      operator={{ id: "op1", name: "Cajero 1", businessId: "biz1" }}
      roles={authState.state.roles}
      emissionPoint="M001"
      onLogout={authState.state.logout}
    />,
  );
}

const baseOpenShift = {
  id: "shift-1",
  status: "OPEN" as const,
  emission_point: "M001",
  operator_id: "op1",
  opening_cash: 50000,
  expected_cash: 160000,
};

const enrichedShift = {
  ...baseOpenShift,
  operator_name: "Alice",
  opened_at: "2026-12-18T14:30:00Z",
  cash_sales: 324000,
  card_sales: 189000,
  transfer_sales: 41000,
  total_sales: 554000,
  cash_in: 20000,
  cash_out: 5000,
  expected_cash: 389000,
};

const enrichedReport = {
  shift: enrichedShift,
  movements: [],
  movement_count: 6,
  generated_at: "2026-12-18T15:04:05Z",
  breakdown: [
    { movement_type: "SALE_CASH", count: 2, amount: 324000 },
    { movement_type: "SALE_CARD", count: 1, amount: 189000 },
    { movement_type: "SALE_TRANSFER", count: 1, amount: 41000 },
    { movement_type: "CASH_IN", count: 1, amount: 20000 },
    { movement_type: "CASH_OUT", count: 1, amount: 5000 },
  ],
  sale_count: 4,
};

describe("ShiftDrawerDialog (SPEC-WPAY9)", () => {
  beforeEach(() => {
    authState.state.roles = ["MANAGER"];
    authState.state.logout.mockReset();
    shiftApi.fetchCurrentShift.mockReset();
    shiftApi.fetchShiftReport.mockReset();
    shiftApi.openShift.mockReset();
    shiftApi.recordShiftMovement.mockReset();
    shiftApi.closeShift.mockReset();
    shiftApi.finishShift.mockReset();
    shiftApi.amendShiftCount.mockReset();
    shiftApi.fetchPendingFinishedShift.mockReset();
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.getPendingZ.mockReset();
    shiftApi.getPendingZ.mockResolvedValue(emptyPendingZ);
    shiftApi.closeZ.mockReset();
    shiftApi.getZClosure.mockReset();
    shiftApi.getShiftSettings.mockReset();
    shiftApi.getShiftSettings.mockResolvedValue({ mode: "PARALLEL" });
    shiftApi.getCurrentShiftByPoint.mockReset();
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(null);
    shiftApi.handoffShift.mockReset();
    shiftApi.fetchCashiers.mockReset();
    shiftApi.fetchCashiers.mockResolvedValue([]);
  });
  afterEach(() => cleanup());

  it("shows enriched X totals, metadata and server breakdown", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue(enrichedReport);

    renderShiftDialog();

    expect(await screen.findByText("Desglose por tipo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Detalles del turno/i })).toBeInTheDocument();
    for (const label of [
      "Fondo inicial",
      "Ventas efectivo",
      "Ventas tarjeta",
      "Ventas transferencia",
      "Total ventas",
      "Entradas",
      "Salidas",
      "Efectivo esperado",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/Ventas: 4/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Desglose por tipo/i }));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("2");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("$32.40");
    expect(within(table).getByText("Venta tarjeta").closest("tr")).toHaveTextContent("$18.90");
    expect(within(table).getByText("Venta transferencia").closest("tr")).toHaveTextContent("$4.10");
    expect(within(table).getByText("Entrada").closest("tr")).toHaveTextContent("$2.00");
    expect(within(table).getByText("Salida").closest("tr")).toHaveTextContent("$0.50");
  });

  it("computes breakdown and sale_count from movements when backend omits them", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: baseOpenShift,
      movement_count: 4,
      movements: [
        { id: "m1", movement_type: "SALE_CASH", amount: 10000, reason: "venta" },
        { id: "m2", movement_type: "SALE_CASH", amount: 10000, reason: "venta" },
        { id: "m3", movement_type: "SALE_CARD", amount: 5000, reason: "venta" },
        { id: "m4", movement_type: "CASH_IN", amount: 2000, reason: "cambio" },
      ],
    });

    renderShiftDialog();

    expect(await screen.findByText(/Ventas: 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Desglose por tipo/i }));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("2");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("$2.00");
    expect(within(table).getByText("Venta tarjeta").closest("tr")).toHaveTextContent("1");
    expect(within(table).getByText("Venta tarjeta").closest("tr")).toHaveTextContent("$0.50");
    expect(within(table).getByText("Entrada").closest("tr")).toHaveTextContent("$0.20");
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    fireEvent.click(screen.getByRole("button", { name: /Caja chica y Movimientos/i }));
    expect(await screen.findByText("Movimientos (4)")).toBeInTheDocument();
  });

  it("shows local control difference without closing or persisting", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: baseOpenShift, movements: [], movement_count: 0 });

    renderShiftDialog();
    await screen.findByText("Desglose por tipo");
    expect(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    await screen.findByText("Conteo de control X");

    expect(screen.getByText("Control local: no cierra el turno ni se guarda.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Conteo de control \(USD\)/i), { target: { value: "15.00" } });
    expect(screen.getByText(/Diferencia local:/i)).toBeInTheDocument();
    expect(screen.getByText("-$1.00")).toBeInTheDocument();
    expect(shiftApi.closeShift).not.toHaveBeenCalled();
    expect(shiftApi.finishShift).not.toHaveBeenCalled();
    expect(screen.getByText("Abierto")).toBeInTheDocument();
  });

  it("distinguishes supervisor Z route from signed X handover route for managers", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: baseOpenShift, movements: [], movement_count: 0 });

    renderShiftDialog();
    await screen.findByText("Desglose por tipo");
    expect(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));

    expect(await screen.findByText(/Ruta con supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Ruta sin supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Corte X de entrega/i)).toBeInTheDocument();
    expect(screen.getByText(/un supervisor debe cerrar el Z/i)).toBeInTheDocument();
  });

  it("hides the Z close option from a cashier without regression", async () => {
    authState.state.roles = ["CASHIER"];
    shiftApi.fetchCurrentShift.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: baseOpenShift, movements: [], movement_count: 0 });

    renderShiftDialog();

    await screen.findByText("Desglose por tipo");
    expect(screen.queryByRole("button", { name: /Cierre Z \(supervisor\)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cierre Definitivo Z/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reporte X/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByText(/Ruta con supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Ruta sin supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Corte X de entrega/i)).toBeInTheDocument();
  });

  it("prints the X ticket with control legend, signatures and width selector", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue(enrichedReport);

    renderShiftDialog();
    await screen.findByText("Desglose por tipo");
    fireEvent.click(screen.getByRole("button", { name: /Reporte X/i }));

    expect(await screen.findByText("CORTE X (CONTROL)")).toBeInTheDocument();
    expect(screen.getByText("M.O.B.I. Payments")).toBeInTheDocument();
    expect(screen.getByText("DOCUMENTO DE CONTROL — NO CIERRA TURNO")).toBeInTheDocument();
    expect(screen.getByText(/^Entregó:/i)).toBeInTheDocument();
    expect(screen.getByText(/^Recibió:/i)).toBeInTheDocument();
    expect(screen.getByText(/^Supervisor:/i)).toBeInTheDocument();
    expect(screen.getByText("Venta efectivo x2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Imprimir Corte X/i })).toBeInTheDocument();

    const width80 = screen.getByRole("button", { name: "80mm" });
    const width58 = screen.getByRole("button", { name: "58mm" });
    expect(width80).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(width58);
    expect(width58).toHaveAttribute("aria-pressed", "true");
    expect(width80).toHaveAttribute("aria-pressed", "false");
  });

  it("finishes shift (X) requiring difference reason and prints count receipt in FINISHED panel", async () => {
    const finishedShift = {
      ...enrichedShift,
      status: "FINISHED" as const,
      counted_cash: 384000,
      difference_cash: -5000,
      difference_reason: "faltante de cambio",
      finished_at: "2026-12-18T15:10:00Z",
    };
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue(enrichedReport);
    shiftApi.finishShift.mockResolvedValue({
      shift: finishedShift,
      report: {
        ...enrichedReport,
        shift: finishedShift,
        generated_at: "2026-12-18T15:10:00Z",
      },
    });

    renderShiftDialog();
    await screen.findByText("Desglose por tipo");
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    await screen.findByTestId("finish-shift-section");

    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "38.40" } });
    const finishBtn = screen.getByRole("button", { name: /Finalizar turno \(Corte X\)/i });
    expect(finishBtn).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Motivo de diferencia/i), { target: { value: "faltante de cambio" } });
    expect(finishBtn).toBeEnabled();
    fireEvent.click(finishBtn);
    await waitFor(() =>
      expect(shiftApi.finishShift).toHaveBeenCalledWith("shift-1", {
        counted_cash: 384000,
        difference_reason: "faltante de cambio",
        notes: undefined,
      }),
    );

    expect(await screen.findByTestId("shift-finished-panel")).toBeInTheDocument();
    expect(screen.getByText("REPORTE DE CONTEO")).toBeInTheDocument();
    expect(screen.getByText("Venta efectivo x2")).toBeInTheDocument();

    const width58 = screen.getByRole("button", { name: "58mm" });
    fireEvent.click(width58);
    expect(width58).toHaveAttribute("aria-pressed", "true");

    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: /Imprimir Reporte de Conteo/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });

  it("requires receipt reference on CASH_OUT and sends it to recordShiftMovement", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: baseOpenShift, movements: [], movement_count: 0 });
    shiftApi.recordShiftMovement.mockResolvedValue({
      shift: baseOpenShift,
      movement: { id: "m-out", movement_type: "CASH_OUT", amount: 10000, reason: "Compra hielo" },
    });

    renderShiftDialog();
    await screen.findByText("Desglose por tipo");
    fireEvent.click(screen.getByRole("button", { name: /Caja chica y Movimientos/i }));
    await screen.findByText("Movimiento de caja chica");

    fireEvent.click(screen.getByRole("button", { name: "Salida" }));
    const submitBtn = screen.getByRole("button", { name: /Registrar movimiento/i });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Monto \(USD\)/i), { target: { value: "1.00" } });
    fireEvent.change(screen.getByLabelText(/^Razón$/i), { target: { value: "Compra hielo" } });
    fireEvent.change(screen.getByLabelText(/Comprobante \/ referencia/i), { target: { value: "FAC-001" } });
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(shiftApi.recordShiftMovement).toHaveBeenCalledWith("shift-1", {
        movement_type: "CASH_OUT",
        amount: 10000,
        reason: "Compra hielo",
        reference: "FAC-001",
        operator_id: "op1",
      }),
    );
  });

  it("rounds negative sub-cent finish difference to $0.00 in count receipt and excludes LATE_SALE in fallback", async () => {
    const subCentShift = { ...enrichedShift, expected_cash: 156604 };
    const finishedSubCent = {
      ...subCentShift,
      status: "FINISHED" as const,
      counted_cash: 156600,
      difference_cash: -4,
      finished_at: "2026-12-18T15:15:00Z",
    };
    shiftApi.fetchCurrentShift.mockResolvedValue(subCentShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: subCentShift,
      movement_count: 2,
      movements: [
        { id: "m1", movement_type: "SALE_CASH", amount: 100000, reason: "venta", created_at: "2026-12-18T09:00:00Z" },
        { id: "m2", movement_type: "LATE_SALE", amount: 50000, reason: "tardia", created_at: "2026-12-18T09:05:00Z" },
      ],
    });
    shiftApi.finishShift.mockResolvedValue({
      shift: finishedSubCent,
      report: {
        ...enrichedReport,
        shift: finishedSubCent,
        generated_at: "2026-12-18T15:15:00Z",
      },
    });

    renderShiftDialog();
    expect(await screen.findByText(/Ventas: 1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    fireEvent.change(screen.getByLabelText(/Conteo de control \(USD\)/i), {
      target: { value: "16.00" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));

    fireEvent.click(screen.getByRole("button", { name: /Reporte X/i }));
    const xHeading = await screen.findByText("CORTE X (CONTROL)");
    expect(xHeading.closest("article")?.textContent).toContain("$16.00");
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));

    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "15.66" } });
    fireEvent.click(screen.getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));
    await waitFor(() => expect(shiftApi.finishShift).toHaveBeenCalled());

    const countHeading = await screen.findByText("REPORTE DE CONTEO");
    const countTicket = countHeading.closest("article");
    expect(countTicket?.textContent).toContain("Diferencia");
    expect(countTicket?.textContent).toContain("$0.00");
    expect(countTicket?.textContent).not.toContain("-$0.00");
  });

  it("supports supervisor count amendment with evidence and consolidated Z closure printing (SPEC-WPAY14)", async () => {
    const finishedShift = {
      ...enrichedShift,
      status: "FINISHED" as const,
      counted_cash: 384000,
      difference_cash: -5000,
      difference_reason: "faltante inicial",
      finished_at: "2026-12-18T15:10:00Z",
    };
    const amendedShift = {
      ...finishedShift,
      counted_cash: 389000,
      difference_cash: 0,
      original_counted_cash: 384000,
      count_amended_by: "sup-1",
      count_amended_at: "2026-12-18T15:12:00Z",
      count_amend_reason: "Billete de $0.50 encontrado en bandeja",
      count_amend_evidence_ref: "ACTA-2026-12-18",
    };
    const closedShift = {
      ...amendedShift,
      status: "CLOSED" as const,
      z_folio: 21,
      z_closure_id: "z-21",
      closed_at: "2026-12-18T15:20:00Z",
    };
    const pendingBeforeAmend = {
      emission_point: "M001",
      business_id: "biz1",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-1",
          report: { ...enrichedReport, shift: finishedShift },
        },
      ],
      totals: {
        opening_cash: 50000,
        cash_sales: 324000,
        card_sales: 189000,
        transfer_sales: 41000,
        total_sales: 554000,
        cash_in: 20000,
        cash_out: 5000,
        expected_cash: 389000,
        counted_cash: 384000,
        difference_cash: -5000,
      },
    };
    const pendingAfterAmend = {
      ...pendingBeforeAmend,
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-1",
          report: { ...enrichedReport, shift: amendedShift },
        },
      ],
      totals: {
        ...pendingBeforeAmend.totals,
        counted_cash: 389000,
        difference_cash: 0,
      },
    };

    shiftApi.getShiftSettings.mockResolvedValue({
      mode: "PARALLEL",
      strategy: "PARALLEL_FLEX",
      block_next_operator_while_finished: false,
      allow_same_operator_reopen_before_z: true,
      allow_supervisor_finish_open: true,
      allow_admin_amend_count: true,
    });
    shiftApi.fetchCurrentShift.mockResolvedValue(null);
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(finishedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ ...enrichedReport, shift: finishedShift });
    shiftApi.getPendingZ
      .mockResolvedValueOnce(pendingBeforeAmend)
      .mockResolvedValueOnce(pendingBeforeAmend)
      .mockResolvedValue(pendingAfterAmend);
    shiftApi.amendShiftCount.mockResolvedValue({
      shift: amendedShift,
      report: { ...enrichedReport, shift: amendedShift, generated_at: "2026-12-18T15:12:00Z" },
    });
    shiftApi.closeZ.mockResolvedValue({
      closure: {
        id: "z-21",
        emission_point: "M001",
        business_id: "biz1",
        z_folio: 21,
        closed_by_user_id: "op1",
        closed_at: "2026-12-18T15:20:00Z",
        shift_count: 1,
        notes: "Cierre turno tarde",
        totals: pendingAfterAmend.totals,
      },
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-1",
          report: { ...enrichedReport, shift: closedShift },
        },
      ],
    });

    renderShiftDialog();

    expect(await screen.findByTestId("shift-finished-panel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Abrir nuevo turno/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    await screen.findByTestId("z-pending-view");

    fireEvent.click(await screen.findByRole("button", { name: /Corregir conteo/i }));
    const amendForm = await screen.findByTestId("amend-count-form");
    fireEvent.change(within(amendForm).getByLabelText(/Efectivo verificado \(USD\)/i), {
      target: { value: "38.90" },
    });
    fireEvent.change(within(amendForm).getByLabelText(/Motivo del ajuste/i), {
      target: { value: "Billete de $0.50 encontrado en bandeja" },
    });
    fireEvent.change(within(amendForm).getByLabelText(/Ref\. comprobante \/ acta/i), {
      target: { value: "ACTA-2026-12-18" },
    });
    fireEvent.click(within(amendForm).getByRole("button", { name: /Guardar ajuste/i }));

    await waitFor(() =>
      expect(shiftApi.amendShiftCount).toHaveBeenCalledWith("shift-1", {
        counted_cash: 389000,
        reason: "Billete de $0.50 encontrado en bandeja",
        evidence_ref: "ACTA-2026-12-18",
      }),
    );

    const receiptBanner = await screen.findByTestId("z-count-receipt-banner");
    fireEvent.click(within(receiptBanner).getByRole("button", { name: /Imprimir reporte de conteo/i }));
    expect(await screen.findByText("AJUSTE DE ARQUEO")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Notas del cierre/i), {
      target: { value: "Cierre turno tarde" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ejecutar Cierre Z/i }));

    await waitFor(() =>
      expect(shiftApi.closeZ).toHaveBeenCalledWith({
        emission_point: "M001",
        business_id: "biz1",
        notes: "Cierre turno tarde",
      }),
    );

    expect(await screen.findByTestId("z-closure-view")).toBeInTheDocument();
    expect(screen.getAllByText("CIERRE Z CONSOLIDADO").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Z-000021/i).length).toBeGreaterThanOrEqual(2);

    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: /Imprimir Cierre Z/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });
});

describe("ShiftDrawerDialog (SPEC-WPAY10)", () => {
  beforeEach(() => {
    authState.state.roles = ["MANAGER"];
    authState.state.logout.mockReset();
    shiftApi.fetchCurrentShift.mockReset();
    shiftApi.fetchShiftReport.mockReset();
    shiftApi.openShift.mockReset();
    shiftApi.recordShiftMovement.mockReset();
    shiftApi.closeShift.mockReset();
    shiftApi.finishShift.mockReset();
    shiftApi.amendShiftCount.mockReset();
    shiftApi.fetchPendingFinishedShift.mockReset();
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.getPendingZ.mockReset();
    shiftApi.getPendingZ.mockResolvedValue(emptyPendingZ);
    shiftApi.closeZ.mockReset();
    shiftApi.getZClosure.mockReset();
    shiftApi.getShiftSettings.mockReset();
    shiftApi.getShiftSettings.mockResolvedValue({ mode: "PARALLEL" });
    shiftApi.getCurrentShiftByPoint.mockReset();
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(null);
    shiftApi.handoffShift.mockReset();
    shiftApi.fetchCashiers.mockReset();
    shiftApi.fetchCashiers.mockResolvedValue([]);
  });
  afterEach(() => cleanup());

  it("muestra modalidad PARALLEL y no expone handoff", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: baseOpenShift, movements: [], movement_count: 0 });
    renderShiftDialog();
    fireEvent.click(await screen.findByRole("button", { name: /Detalles del turno/i }));
    const badge = await screen.findByTestId("shift-mode-badge");
    await waitFor(() => expect(badge).toHaveTextContent("Paralelo"));
    expect(screen.getByText("Varios operadores pueden vender en paralelo; cada turno es independiente.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    expect(screen.queryByRole("button", { name: "Cambiar turno" })).not.toBeInTheDocument();
  });

  it("en SEQUENTIAL muestra Cambiar turno solo a MANAGER y ejecuta handoff con logout diferido", async () => {
    shiftApi.getShiftSettings.mockResolvedValue({ mode: "SEQUENTIAL" });
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(baseOpenShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: baseOpenShift, movements: [], movement_count: 0 });
    shiftApi.fetchCashiers.mockResolvedValue([{ id: "op1", username: "alice", display_name: "Alice" }, { id: "op2", username: "bob", display_name: "Bob" }]);
    shiftApi.handoffShift.mockResolvedValue({
      outgoing_shift: { ...baseOpenShift, status: "CLOSED", counted_cash: 160000, difference_cash: 0, z_folio: 7, difference_reason: undefined },
      incoming_shift: { id: "shift-2", status: "OPEN", operator_id: "op2", operator_name: "Bob", emission_point: "M001", opening_cash: 160000, expected_cash: 160000 },
      report: { shift: { ...baseOpenShift, status: "CLOSED", counted_cash: 160000, difference_cash: 0, z_folio: 7 }, movements: [] },
    });
    const onClose = vi.fn();
    renderShiftDialog(onClose);
    await screen.findByText("Desglose por tipo");
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByRole("button", { name: "Cambiar turno" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cambiar turno" }));
    const dlg = await screen.findByRole("dialog", { name: "Cambiar turno" });
    await within(dlg).findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(within(dlg).getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "16.00" } });
    fireEvent.change(within(dlg).getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    fireEvent.click(within(dlg).getByRole("button", { name: /Confirmar cambio de turno/i }));
    await waitFor(() => expect(shiftApi.handoffShift).toHaveBeenCalled());
    expect(await screen.findByText(/Cambio de turno completado/i)).toBeInTheDocument();
    expect(screen.getByTestId("handoff-incoming-opening-cash")).toHaveTextContent("$16.00");
    expect(authState.state.logout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar y cerrar sesión" }));
    expect(onClose).toHaveBeenCalled();
    expect(authState.state.logout).toHaveBeenCalledTimes(1);
  });
});
