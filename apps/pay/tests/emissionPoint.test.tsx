import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ShiftApiAdapter } from "@wearemobi/pay/shift";
import { DEFAULT_EMISSION_POINT, getEmissionPoint, setEmissionPoint } from "../src/lib/emissionPoint";
import { DeviceSettingsDialog } from "@wearemobi/pay/shift";

describe("SPEC-WPAY3 emission point", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    cleanup();
  });

  it("defaults to M001 when missing or invalid", () => {
    expect(getEmissionPoint("biz-1")).toBe(DEFAULT_EMISSION_POINT);
    localStorage.setItem("ware-pay.emissionPoint.biz-1", "bad");
    expect(getEmissionPoint("biz-1")).toBe("M001");
  });

  it("persists valid emission point per business", () => {
    expect(setEmissionPoint("biz-1", "p002")).toBe("P002");
    expect(getEmissionPoint("biz-1")).toBe("P002");
    expect(getEmissionPoint("biz-2")).toBe("M001");
  });

  it("rejects invalid format", () => {
    expect(() => setEmissionPoint("biz-1", "M-1")).toThrow(/4 caracteres alfanuméricos/);
  });
  it("blocks save when shift is open in dialog", async () => {
    const api: ShiftApiAdapter = {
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
      fetchCashiers: vi.fn(async () => []),
      handoffShift: vi.fn(),
      getEmissionPoint: () => "M001",
      setEmissionPoint: (value) => setEmissionPoint("biz-1", value),
    };
    render(
      <DeviceSettingsDialog
        open
        api={api}
        roles={["MANAGER"]}
        emissionPoint="M001"
        currentShift={{ id: "shift-1", status: "OPEN", opening_cash: 0 }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /Guardar/i })).toBeDisabled();
    expect(screen.getByText(/turno abierto/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("Modalidad de caja")).not.toBeDisabled(),
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Punto de emisión" }), {
      target: { value: "P002" },
    });
    expect(screen.getByRole("button", { name: /Guardar/i })).toBeDisabled();
  });
});
