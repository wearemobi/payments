import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ThermalReceiptPrint, { formatMhStatus, mhVerificationUrl } from "../src/components/pay/ThermalReceiptPrint";

const baseData = {
  issuerTradeName: "Mobi Coffee",
  issuerName: "Mobi Coffee S.A. de C.V.",
  issuerNit: "0614-250786-102-3",
  issuerNrc: "123456-7",
  issuerAddress: "San Salvador, El Salvador",
  emissionPoint: "P001",
  operatorName: "Cajero 1",
  documentType: "01" as const,
  controlNumber: "DTE-01-M001P001-000000000000001",
  generationCode: "12345678-1234-1234-1234-1234567890AB",
  selloRecibido: "2026ABCDEF1234567890",
  mhStatus: "PENDING",
  ambiente: "00" as const,
  paymentMethod: "Efectivo",
  items: [{ description: "Cafe", quantity: 10000, unitPrice: 25000, lineTotal: 25000 }],
  subtotal: 22124,
  taxAmount: 2876,
  tipAmount: 1000,
  total: 26000,
  totalPaid: 30000,
  changeDue: 4000,
  issuedAt: "2026-12-07T00:55:40.008Z",
};

describe("SPEC-WPAY8 thermal receipt standard", () => {
  afterEach(() => cleanup());

  it("renders local QR, no external QR service, no long URL, and Spanish MH status", () => {
    const { container } = render(
      <ThermalReceiptPrint width="80mm" onWidthChange={() => {}} data={baseData} />,
    );

    expect(container.querySelector("svg")).toBeTruthy();
    expect(container.querySelector('img[src*="api.qrserver.com"]')).toBeNull();
    expect(screen.queryByText(/api\.qrserver\.com/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/https:\/\/admin\.factura\.gob\.sv\/consultaPublica/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Escanea para verificar en MH \(DGII\)/i)).toBeInTheDocument();

    expect(screen.getByText(/MH: Pendiente de transmisión/i)).toBeInTheDocument();
    expect(screen.queryByText(/MH: PENDING/i)).not.toBeInTheDocument();
  });

  it("shows fiscal issuer header and hides tenant slug", () => {
    render(<ThermalReceiptPrint width="80mm" onWidthChange={() => {}} data={{ ...baseData, tenantId: "mobiware" }} />);

    expect(screen.getByText("Mobi Coffee")).toBeInTheDocument();
    expect(screen.getByText(/Mobi Coffee S\.A\. de C\.V\./)).toBeInTheDocument();
    expect(screen.getByText(/NIT: 0614-250786-102-3/)).toBeInTheDocument();
    expect(screen.getByText(/NRC: 123456-7/)).toBeInTheDocument();
    expect(screen.getByText(/San Salvador, El Salvador/)).toBeInTheDocument();
    expect(screen.getByText(/Punto: P001/)).toBeInTheDocument();
    expect(screen.queryByText(/Tenant:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/mobiware/i)).not.toBeInTheDocument();
  });

  it("shows compact generation, sello de recepción, and local es-SV issued date", () => {
    render(<ThermalReceiptPrint width="80mm" onWidthChange={() => {}} data={baseData} />);

    expect(screen.getByText(/Generación: 12345678-1234-1234-1234-1234567890AB/)).toBeInTheDocument();
    expect(screen.getByText(/Sello de Recepción: 2026ABCDEF1234567890/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-12-07T00:55:40.008Z/)).not.toBeInTheDocument();
    // fecha local es-SV formateada (sin ISO UTC crudo)
    expect(screen.getAllByText(/\d{2}\/\d{2}\/\d{4}/).length).toBeGreaterThan(0);
  });

  it("uses dynamic ambiente in MH verification URL and maps statuses to Spanish", () => {
    const url = mhVerificationUrl(baseData.generationCode, baseData.issuedAt, "00");
    expect(url).toContain("ambiente=00");
    expect(url).toContain("codGen=12345678-1234-1234-1234-1234567890AB");

    const prodUrl = mhVerificationUrl(baseData.generationCode, baseData.issuedAt, "01");
    expect(prodUrl).toContain("ambiente=01");

    expect(formatMhStatus("PENDING")).toBe("Pendiente de transmisión");
    expect(formatMhStatus("PROCESSED")).toBe("Timbrado");
    expect(formatMhStatus("RECEIVED")).toBe("Timbrado");
  });

  it.each(["80mm", "58mm"] as const)("renders IVA/tip/total/paid/change breakdown in %s", (width) => {
    const { container } = render(<ThermalReceiptPrint width={width} onWidthChange={() => {}} data={baseData} />);

    expect(screen.getAllByText(/Impuestos/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Propina/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/TOTAL/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Pagado/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Cambio/).length).toBeGreaterThan(0);

    // width selector reflects selected width
    const pressed = container.querySelector(`button[aria-pressed="true"]`);
    expect(pressed?.textContent).toContain(width);
  });
});
