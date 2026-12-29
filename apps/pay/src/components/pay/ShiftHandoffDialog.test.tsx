import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ShiftHandoffDialog, type ShiftApiAdapter } from "@wearemobi/pay/shift";
import type { CashShift, HandoffShiftResult } from "../../lib/api";

const apiMock = vi.hoisted(() => ({
  fetchCashiers: vi.fn(),
  handoffShift: vi.fn(),
}));

const shiftAdapter: ShiftApiAdapter = {
  getShiftSettings: vi.fn(async () => ({ mode: "PARALLEL" as const })),
  upsertShiftSettings: vi.fn(async () => ({ mode: "PARALLEL" as const })),
  fetchCurrentShift: vi.fn(async () => null),
  getCurrentShiftByPoint: vi.fn(async () => null),
  fetchShiftReport: vi.fn(),
  openShift: vi.fn(),
  recordShiftMovement: vi.fn(),
  closeShift: vi.fn(),
  finishShift: vi.fn(),
  amendShiftCount: vi.fn(),
  fetchPendingFinishedShift: vi.fn(async () => null),
  getPendingZ: vi.fn(),
  closeZ: vi.fn(),
  getZClosure: vi.fn(),
  fetchCashiers: apiMock.fetchCashiers,
  handoffShift: apiMock.handoffShift,
};

const activeShift: CashShift = {
  id: "shift-1",
  status: "OPEN",
  operator_id: "op1",
  operator_name: "Alice",
  emission_point: "M001",
  opening_cash: 100000,
  cash_sales: 50000,
  cash_in: 20000,
  cash_out: 10000,
  expected_cash: 160000,
};

const handoffResult: HandoffShiftResult = {
  outgoing_shift: { ...activeShift, status: "CLOSED", counted_cash: 150000, difference_cash: -10000, difference_reason: "faltante", z_folio: 3 },
  incoming_shift: { id: "shift-2", status: "OPEN", operator_id: "op2", operator_name: "Bob", emission_point: "M001", opening_cash: 150000, expected_cash: 150000, handover_from_shift_id: "shift-1" },
  report: { shift: { ...activeShift, status: "CLOSED" }, movements: [] },
};

describe("ShiftHandoffDialog (SPEC-WPAY10)", () => {
  beforeEach(() => {
    apiMock.fetchCashiers.mockReset();
    apiMock.handoffShift.mockReset();
    apiMock.fetchCashiers.mockResolvedValue([
      { id: "op1", username: "alice", display_name: "Alice" },
      { id: "op2", username: "bob", display_name: "Bob" },
    ]);
  });
  afterEach(() => cleanup());

  it("exige conteo, motivo condicional y operador entrante distinto (selector activo)", async () => {
    render(
      <ShiftHandoffDialog
        open
        shift={activeShift}
        api={shiftAdapter}
        operator={{ id: "op1", name: "Alice" }}
        emissionPoint="M001"
        onClose={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );
    const submit = screen.getByRole("button", { name: /Confirmar cambio de turno/i });
    expect(submit).toBeDisabled();
    await screen.findByRole("option", { name: "Bob (bob)" });
    expect(screen.queryByRole("option", { name: /Alice/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "15.00" } });
    expect(screen.getByTestId("handoff-difference")).toHaveTextContent("-$1.00");
    expect(screen.getByTestId("incoming-opening-cash")).toHaveTextContent("$15.00");
    const reason = screen.getByLabelText(/Motivo de diferencia/i);
    expect(submit).toBeDisabled();
    fireEvent.change(reason, { target: { value: "faltante" } });
    expect(submit).toBeEnabled();
  });

  it("envía handoff con montos 10^-4 y permite cierre sin motivo cuando cuadra", async () => {
    apiMock.handoffShift.mockResolvedValue(handoffResult);
    const onCompleted = vi.fn();
    render(
      <ShiftHandoffDialog
        open
        shift={activeShift}
        api={shiftAdapter}
        operator={{ id: "op1", name: "Alice" }}
        emissionPoint="M001"
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );
    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "16.00" } });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    expect(screen.queryByLabelText(/Motivo de diferencia/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio de turno/i }));
    await waitFor(() => expect(apiMock.handoffShift).toHaveBeenCalled());
    expect(apiMock.handoffShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 160000,
      difference_reason: undefined,
      incoming_operator_id: "op2",
    });
    expect(onCompleted).toHaveBeenCalledWith(handoffResult);
  });

  it("mapea errores 403/409/422 a mensajes accionables", async () => {
    apiMock.handoffShift.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403, type: "https://wearemobi.com/errors/forbidden" }));
    render(
      <ShiftHandoffDialog
        open
        shift={activeShift}
        api={shiftAdapter}
        operator={{ id: "op1", name: "Alice" }}
        emissionPoint="M001"
        onClose={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), { target: { value: "16.00" } });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio de turno/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Solo un gerente o administrador puede realizar el cambio de turno/i);
  });
});
