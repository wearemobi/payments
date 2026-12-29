import { useState } from "react";
import { CreditCard } from "lucide-react";
import { formatScaledMoney } from "@wearemobi/money";
import { Card } from "@wearemobi/ui";
import { formatFullDateTime, formatRelativeTime, fromScaled } from "@wearemobi/satellite";
import {
  computePaymentTotals,
  parseAmountToScaled,
  type CustomerOption,
  type PaymentMethod as SdkPaymentMethod,
  type PaymentSubmission,
  type ReceiptSummary,
} from "@wearemobi/pay";
import { PaymentForm, PaymentReceipt } from "@wearemobi/pay/ui";
import {
  fetchCustomers,
  getCurrentEmissionPoint,
  newIdempotencyKey,
  submitOrderCheckout,
  type Customer,
  type Order,
  type OrderCheckoutRequest,
  type OrderItem,
  type TenantFiscalPolicy,
} from "../../lib/api";
import { useAuthStore } from "../../store/auth";
import ReceiptDialog, { type ReceiptData } from "./ReceiptDialog";

interface Props {
  order: Order | null;
  items: OrderItem[];
  itemsLoading: boolean;
  onSettled: () => void;
  /** Tenant fiscal policy loaded from GET /v1/organization (SPEC-WPAY15). */
  fiscalPolicy?: TenantFiscalPolicy;
  /** Optional receipt PDF export, delegated to the SDK screen. */
  onDownloadPdf?: () => void | Promise<void>;
  /** Optional receipt email delivery, delegated to the SDK screen. */
  onSendEmail?: () => void | Promise<void>;
}

function mapPaymentMethod(method: SdkPaymentMethod): "CASH" | "CREDIT_CARD" | "TRANSFER" {
  switch (method) {
    case "CASH":
      return "CASH";
    case "CARD":
      return "CREDIT_CARD";
    case "TRANSFER":
      return "TRANSFER";
    case "CHECK":
      throw new Error("El método de pago Cheque no está disponible para este cobro.");
  }
}

const PAYMENT_METHOD_LABELS: Record<SdkPaymentMethod, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
  CHECK: "Cheque",
};

function toCustomerOption(customer: Customer): CustomerOption {
  const id =
    customer.id !== undefined
      ? String(customer.id)
      : (customer.tax_id ?? customer.legal_name ?? "");

  return {
    id,
    name: customer.legal_name ?? customer.commercial_name ?? "Cliente",
    taxId: customer.tax_id?.trim() || undefined,
  };
}

function scaledFromMoney(
  value: string | number | undefined,
  fallback: number,
): number {
  if (value === undefined || value === null) return fallback;
  return parseAmountToScaled(String(value)) ?? fallback;
}

function receiptStatus(mhStatus?: string): ReceiptSummary["status"] {
  const normalized = (mhStatus ?? "").trim().toUpperCase();
  return normalized && normalized !== "PENDING" ? "stamped" : "pending";
}

export default function OrderSettlementPanel({
  order,
  items,
  itemsLoading,
  onSettled,
  fiscalPolicy,
  onDownloadPdf,
  onSendEmail,
}: Props) {
  const activeBusinessId = useAuthStore((state) => state.businessId);
  const operatorName = useAuthStore((state) => state.operatorName);
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null);
  const [ticketReceipt, setTicketReceipt] = useState<ReceiptData | null>(null);

  const allowDeferredDte = fiscalPolicy?.allowDeferredDte === true;
  const orderTotal = order?.total_amount ?? 0;

  async function handleSearchCustomers(term: string): Promise<CustomerOption[]> {
    const customers = await fetchCustomers(term);
    return customers.map(toCustomerOption);
  }

  async function handleConfirm(submission: PaymentSubmission) {
    if (!order?.id) {
      throw new Error("Selecciona una orden antes de cobrar.");
    }
    if (submission.documentType === "03" && !submission.customer?.taxId) {
      throw new Error(
        "El cliente seleccionado no tiene NIT para Crédito Fiscal.",
      );
    }

    const totals = computePaymentTotals(
      orderTotal,
      submission.tipScaled,
      submission.payments,
    );
    if (totals.remainingScaled > 0) {
      throw new Error("El pago no cubre el total a cobrar.");
    }

    const payload: OrderCheckoutRequest = {
      document_type: submission.documentType,
      emission_point: getCurrentEmissionPoint(activeBusinessId),
      payments: submission.payments.map((line) => ({
        payment_method: mapPaymentMethod(line.method),
        amount: fromScaled(line.amountScaled),
      })),
      pricing_mode: "NET",
      payment_condition: "CASH",
      tip_amount: fromScaled(submission.tipScaled).toFixed(4),
    };

    if (submission.documentType === "03" && submission.customer) {
      payload.customer = {
        customer_id: submission.customer.id,
        name: submission.customer.name,
        tax_id: submission.customer.taxId ?? "",
        document_type: "36",
      };
    }

    const response = await submitOrderCheckout(
      order.id,
      payload,
      newIdempotencyKey(),
    );

    const issuedAt = new Date().toISOString();
    const tipScaled = scaledFromMoney(response.tip_amount, submission.tipScaled);
    const changeDueScaled = scaledFromMoney(
      response.change_amount,
      totals.changeDueScaled,
    );
    const totalPaidScaled = scaledFromMoney(
      response.total_paid,
      submission.totalPaidScaled,
    );

    if (submission.documentType === "NONE") {
      setReceipt(null);
      setTicketReceipt({
        orderId: order.id,
        displayId: response.display_id ?? order.display_id,
        status: "ticket",
        documentType: "NONE",
        totalPaid: totalPaidScaled,
        changeDue: changeDueScaled,
        tipAmount: tipScaled,
        requiredAmount: totals.requiredScaled,
        paymentMethod: submission.payments
          .map((line) => PAYMENT_METHOD_LABELS[line.method])
          .join(" + "),
        issuedAt,
        subtotal: order.subtotal ?? orderTotal,
        taxAmount: order.tax_total,
        items: items.map((item) => ({
          description: item.name ?? item.sku ?? "Ítem",
          quantity: item.quantity ?? 0,
          unitPrice: item.unit_price ?? 0,
          lineTotal:
            item.line_total ??
            Math.round(
              ((item.quantity ?? 0) * (item.unit_price ?? 0)) / 10000,
            ),
        })),
        businessName: fiscalPolicy?.tradeName ?? fiscalPolicy?.legalName,
        emissionPoint: getCurrentEmissionPoint(activeBusinessId),
        operatorName,
        issuerName: fiscalPolicy?.legalName,
        issuerTradeName: fiscalPolicy?.tradeName,
        issuerNit: fiscalPolicy?.nit,
        issuerNrc: fiscalPolicy?.nrc,
        issuerAddress: fiscalPolicy?.address,
      });
    } else {
      setTicketReceipt(null);
      setReceipt({
        status: receiptStatus(response.fiscal_document?.mh_status),
        documentType: submission.documentType,
        totalScaled: totals.requiredScaled,
        controlNumber: response.fiscal_document?.control_number,
        tipScaled,
        changeDueScaled,
        customerName:
          submission.documentType === "03"
            ? submission.customer?.name
            : undefined,
        issuedAt,
      });
    }
    onSettled();
  }

  return (
    <>
      {order ? (
        <Card className="flex min-h-[18rem] flex-1 flex-col overflow-hidden">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="truncate text-sm font-semibold">
              Liquidación{" "}
              {order.display_id?.trim() || `#${(order.id ?? "").slice(0, 8)}`}
            </h2>
            {order.created_at && (
              <span
                className="shrink-0 text-[11px] text-muted-foreground"
                title={formatFullDateTime(order.created_at) || undefined}
              >
                {formatRelativeTime(order.created_at)}
              </span>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <div className="flex flex-col gap-4">
              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Ítems
                </h3>
                {itemsLoading ? (
                  <p className="text-xs text-muted-foreground">Cargando ítems…</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {items.map((item, index) => (
                      <li
                        key={item.id ?? index}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="min-w-0 truncate">
                          {item.name ?? item.sku ?? "Ítem"}{" "}
                          <span className="text-muted-foreground">
                            x{fromScaled(item.quantity ?? 0)}
                          </span>
                        </span>
                        <span className="font-mono">
                          {formatScaledMoney(
                            item.line_total ??
                              Math.round(
                                ((item.quantity ?? 0) *
                                  (item.unit_price ?? 0)) /
                                  10000,
                              ),
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <PaymentForm
                totalScaled={orderTotal}
                showDocumentType
                showSkipDte={allowDeferredDte}
                showTip
                showMixedPayments
                onSearchCustomers={handleSearchCustomers}
                onConfirm={handleConfirm}
                onCancel={onSettled}
              />
            </div>
          </div>
        </Card>
      ) : (
        <Card className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
          <CreditCard className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium">Selecciona una orden</p>
          <p className="text-xs text-muted-foreground">
            El detalle y liquidación aparecerán aquí.
          </p>
        </Card>
      )}

      {receipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Comprobante de pago"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto">
            <PaymentReceipt
              summary={receipt}
              onDownloadPdf={onDownloadPdf}
              onSendEmail={onSendEmail}
              onClose={() => setReceipt(null)}
            />
          </div>
        </div>
      )}

      {ticketReceipt && (
        <ReceiptDialog
          receipt={ticketReceipt}
          onClose={() => setTicketReceipt(null)}
        />
      )}
    </>
  );
}
