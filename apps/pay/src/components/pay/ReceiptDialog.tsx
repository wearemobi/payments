import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { formatScaledMoney } from "@wearemobi/money";
import { Button } from "@wearemobi/ui";
import {
  ThermalReceiptPrint,
  formatMhStatus,
  formatReceiptIssuedAt,
  type ThermalPaperWidth,
  type ThermalReceiptData,
} from "@wearemobi/pay/print";

export interface ReceiptData {
  orderId?: string;
  displayId?: string;
  folio?: number;
  controlNumber?: string;
  generationCode?: string;
  selloRecibido?: string;
  mhStatus?: string;
  ambiente?: "00" | "01" | string;
  totalPaid: number;
  changeDue: number;
  tipAmount: number;
  requiredAmount: number;
  paymentMethod: string;
  status?: "stamped" | "pending" | "ticket";
  documentType?: "01" | "03" | "NONE";
  customerName?: string;
  customerTaxId?: string;
  issuedAt: string;
  subtotal?: number;
  taxAmount?: number;
  items?: ThermalReceiptData["items"];
  businessName?: string;
  tenantId?: string;
  emissionPoint?: string;
  operatorName?: string;
  issuerName?: string;
  issuerTradeName?: string;
  issuerNit?: string;
  issuerNrc?: string;
  issuerAddress?: string;
}

interface Props {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export default function ReceiptDialog({ receipt, onClose }: Props) {
  const [paperWidth, setPaperWidth] = useState<ThermalPaperWidth>("80mm");
  useEffect(() => { setPaperWidth("80mm"); }, [receipt?.orderId, receipt?.generationCode]);

  if (!receipt) return null;

  const isTicket = receipt.documentType === "NONE" || receipt.status === "ticket";
  const documentType = receipt.documentType ?? (isTicket ? "NONE" : "01");

  const thermalData: ThermalReceiptData = {
    businessName: receipt.businessName,
    emissionPoint: receipt.emissionPoint,
    operatorName: receipt.operatorName,
    issuerName: receipt.issuerName,
    issuerTradeName: receipt.issuerTradeName,
    issuerNit: receipt.issuerNit,
    issuerNrc: receipt.issuerNrc,
    issuerAddress: receipt.issuerAddress,
    ambiente: receipt.ambiente,
    selloRecibido: isTicket ? undefined : receipt.selloRecibido,
    documentType,
    controlNumber: isTicket ? undefined : receipt.controlNumber,
    generationCode: isTicket ? undefined : receipt.generationCode,
    mhStatus: isTicket ? undefined : receipt.mhStatus,
    customerName: receipt.customerName,
    customerTaxId: receipt.customerTaxId,
    paymentMethod: receipt.paymentMethod,
    items: receipt.items ?? [],
    subtotal: receipt.subtotal ?? receipt.requiredAmount - (receipt.taxAmount ?? 0) - receipt.tipAmount,
    taxAmount: receipt.taxAmount,
    total: receipt.requiredAmount,
    totalPaid: receipt.totalPaid,
    changeDue: receipt.changeDue,
    issuedAt: receipt.issuedAt,
  };

  const mhStatus = isTicket ? null : formatMhStatus(receipt.mhStatus);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Comprobante de pago"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden="true" />
            <h2 className="text-base font-bold">
              {isTicket ? "Pago registrado · Ticket Interno" : "Pago registrado"}
            </h2>
          </div>
          <Button variant="ghost" size="xs" className="h-8 w-8 px-0" onClick={onClose} aria-label="Cerrar comprobante">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <span className="text-muted-foreground">Orden</span>
              <span className="font-mono text-right">{receipt.displayId ?? receipt.orderId ?? "—"}</span>
              <span className="text-muted-foreground">Documento</span>
              <span className="text-right">
                {documentType === "03" ? "03 · CCF" : documentType === "NONE" ? "Ticket Interno" : "01 · CF"}
              </span>
              {receipt.customerName && <><span className="text-muted-foreground">Cliente</span><span className="text-right">{receipt.customerName}</span></>}
              <span className="text-muted-foreground">Pago</span>
              <span className="text-right">{receipt.paymentMethod}</span>
              {typeof receipt.taxAmount === "number" && <><span className="text-muted-foreground">IVA</span><span className="text-right font-mono">{formatScaledMoney(receipt.taxAmount)}</span></>}
              <span className="text-muted-foreground">Total cobrado</span>
              <span className="text-right font-mono font-semibold">{formatScaledMoney(receipt.requiredAmount)}</span>
              <span className="text-muted-foreground">Pagado</span>
              <span className="text-right font-mono">{formatScaledMoney(receipt.totalPaid)}</span>
              {receipt.tipAmount > 0 && <><span className="text-muted-foreground">Propina</span><span className="text-right font-mono">{formatScaledMoney(receipt.tipAmount)}</span></>}
              {receipt.changeDue > 0 && <><span className="text-muted-foreground">Cambio</span><span className="text-right font-mono text-emerald-600 dark:text-emerald-400">{formatScaledMoney(receipt.changeDue)}</span></>}
              {typeof receipt.folio === "number" && <><span className="text-muted-foreground">Folio</span><span className="text-right font-mono">#{receipt.folio}</span></>}
              {!isTicket && receipt.controlNumber && <><span className="text-muted-foreground">Control</span><span className="text-right font-mono break-all">{receipt.controlNumber}</span></>}
              {!isTicket && receipt.generationCode && <><span className="text-muted-foreground">Generación</span><span className="text-right font-mono break-all">{receipt.generationCode}</span></>}
              {!isTicket && receipt.selloRecibido && <><span className="text-muted-foreground">Sello recepción</span><span className="text-right font-mono break-all">{receipt.selloRecibido}</span></>}
              {mhStatus && <><span className="text-muted-foreground">Estado MH</span><span className="text-right">{mhStatus}</span></>}
              <span className="text-muted-foreground">Emitido</span>
              <span className="text-right">{formatReceiptIssuedAt(receipt.issuedAt) ?? "—"}</span>
            </div>

            <ThermalReceiptPrint data={thermalData} width={paperWidth} onWidthChange={setPaperWidth} />
            <Button variant="accent" onClick={onClose}>Cerrar</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
