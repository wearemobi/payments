import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import OrderQueuePanel from "../src/components/pay/OrderQueuePanel";
import OrderSettlementPanel from "../src/components/pay/OrderSettlementPanel";
import { classifyOrderOrigin, fetchTenantFiscalPolicy, fetchUnpaidOrders, matchesOrigin, submitOrderCheckout, type Order, type OrderItem } from "../src/lib/api";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@wearemobi/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@wearemobi/api")>();
  return {
    ...actual,
    createMobiApiClient: () => ({
      GET: apiMock.get,
      POST: apiMock.post,
      use: vi.fn(),
    }),
    parseApiError: (_: unknown, fallback: string) => fallback,
  };
});

vi.mock("../src/store/auth", () => {
  const state = {
    token: "tok",
    tenantId: "tenant_test",
    operatorId: "op1",
    operatorName: "Cajero",
    roles: [],
    expiresAtUnix: 0,
    businessId: "b1",
    login: vi.fn(),
    logout: vi.fn(),
    setBusinessId: vi.fn(),
  };
  const useAuthStore = (selector?: (value: typeof state) => unknown) =>
    selector ? selector(state) : state;
  useAuthStore.getState = () => state;
  useAuthStore.setState = vi.fn();
  useAuthStore.subscribe = vi.fn();
  return { useAuthStore, storedBusinessId: () => "" };
});

const order = {
  id: "o1",
  display_id: "#ORD-1",
  customer_name: "Ana",
  total_amount: 250_000,
  subtotal: 200_000,
  tax_total: 50_000,
} as Order;

const items: OrderItem[] = [
  {
    id: "i1",
    name: "Café",
    quantity: 10_000,
    unit_price: 250_000,
    line_total: 250_000,
  } as OrderItem,
];

function checkoutResponse(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      order_id: "o1",
      display_id: "#ORD-1",
      total_amount: "25.0000",
      total_paid: "25.0000",
      change_amount: "0.0000",
      tip_amount: "0.0000",
      fiscal_document: {
        id: "f1",
        control_number: "DTE-01-M001-000000000001",
        mh_status: "PENDING",
      },
      ...overrides,
    },
    error: null,
  };
}

describe("SPEC-WPAY1 payments satellite", () => {
  afterEach(() => {
    cleanup();
    apiMock.get.mockReset();
    apiMock.post.mockReset();
  });

  it("filters UNPAID queue by origin", () => {
    const kitchen: Order = { id: "1", order_type: "DINE_IN", app_id: "ware-kitchen" } as any;
    const retail: Order = { id: "2", order_type: "WHATSAPP", app_id: "ware-retail" } as any;
    expect(matchesOrigin(kitchen, "KITCHEN")).toBe(true);
    expect(matchesOrigin(kitchen, "RETAIL")).toBe(false);
    expect(matchesOrigin(retail, "RETAIL")).toBe(true);
    expect(matchesOrigin(retail, "ALL")).toBe(true);
  });

  it("requests UNPAID orders excluding cancelled and filters by business", async () => {
    apiMock.get.mockResolvedValueOnce({
      data: { items: [
        { id: "o1", business_id: "b1", order_type: "DINE_IN", payment_status: "UNPAID" },
        { id: "o2", business_id: "b2", order_type: "DINE_IN", payment_status: "UNPAID" },
      ]},
      error: null,
    });
    const orders = await fetchUnpaidOrders({ businessId: "b1", origin: "KITCHEN" });
    expect(orders.map((o) => o.id)).toEqual(["o1", "o2"]); // API filtered by business; origin filter client-side
    expect(apiMock.get).toHaveBeenCalledWith("/v1/orders", expect.objectContaining({
      params: expect.objectContaining({
        query: expect.objectContaining({ payment_status: "UNPAID", exclude_cancelled: true, business: "b1" }),
      }),
    }));
  });

  it("submits checkout with Idempotency-Key to /v1/orders/{id}/checkout", async () => {
    apiMock.post.mockResolvedValueOnce({ data: { order_id: "o1", total_paid: "10.0000" }, error: null });
    await submitOrderCheckout("o1", { document_type: "01", payments: [{ payment_method: "CASH", amount: 10 }] } as any, "idem-1");
    expect(apiMock.post).toHaveBeenCalledWith("/v1/orders/{id}/checkout", expect.objectContaining({
      params: expect.objectContaining({
        path: { id: "o1" },
        header: expect.objectContaining({ "Idempotency-Key": "idem-1" }),
      }),
    }));
  });

  it("renders queue and allows selecting an UNPAID order", () => {
    const onSelect = vi.fn();
    render(
      <OrderQueuePanel
        orders={[
          { id: "o1", display_id: "#ORD-1", customer_name: "Ana", total_amount: 125000, order_type: "DINE_IN", source_channel: "KITCHEN", status: "READY", created_at: new Date().toISOString() } as any,
        ]}
        selectedOrderId={null}
        onSelect={onSelect}
        search=""
        onSearchChange={vi.fn()}
        origin="ALL"
        onOriginChange={vi.fn()}
        businesses={[]}
        activeBusinessId=""
        onBusinessChange={vi.fn()}
        loading={false}
        error=""
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText("#ORD-1")).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /#ORD-1/i }));
    expect(onSelect).toHaveBeenCalled();
  });
});

describe("payments#24 — clasificación mutuamente excluyente de origen", () => {
  afterEach(() => {
    cleanup();
    apiMock.get.mockReset();
    apiMock.post.mockReset();
  });

  it("clasifica ware-retail + TAKEAWAY/DELIVERY solo en Tienda", () => {
    // Regression: payments#24
    for (const orderType of ["TAKEAWAY", "DELIVERY"]) {
      const order = { id: "r1", app_id: "ware-retail", order_type: orderType } as Order;
      expect(classifyOrderOrigin(order)).toBe("RETAIL");
      expect(matchesOrigin(order, "RETAIL")).toBe(true);
      expect(matchesOrigin(order, "KITCHEN")).toBe(false);
    }
  });

  it("clasifica ware-kitchen + POS solo en Cocina", () => {
    // Regression: payments#24
    const order = { id: "k1", app_id: "ware-kitchen", order_type: "POS", source_channel: "POS" } as unknown as Order;
    expect(classifyOrderOrigin(order)).toBe("KITCHEN");
    expect(matchesOrigin(order, "KITCHEN")).toBe(true);
    expect(matchesOrigin(order, "RETAIL")).toBe(false);
  });

  it("respeta source_channel explícito y fallbacks sin app_id con partición exclusiva", () => {
    // Regression: payments#24
    const cases: Array<{ order: Order; expected: "KITCHEN" | "RETAIL" }> = [
      { order: { id: "c1", source_channel: "KITCHEN", order_type: "POS" } as unknown as Order, expected: "KITCHEN" },
      { order: { id: "c2", source_channel: "WHATSAPP", order_type: "TAKEAWAY" } as Order, expected: "RETAIL" },
      { order: { id: "c3", order_type: "DINE_IN" } as Order, expected: "KITCHEN" },
      { order: { id: "c4", order_type: "POS" } as unknown as Order, expected: "RETAIL" },
    ];
    for (const { order, expected } of cases) {
      expect(classifyOrderOrigin(order)).toBe(expected);
      expect(matchesOrigin(order, "KITCHEN")).not.toBe(matchesOrigin(order, "RETAIL"));
      expect(matchesOrigin(order, expected)).toBe(true);
      expect(matchesOrigin(order, "ALL")).toBe(true);
    }
  });

  it("muestra el badge de canal coherente con la pestaña de origen", () => {
    // Regression: payments#24
    render(
      <OrderQueuePanel
        orders={[
          { id: "r9", display_id: "#ORD-9", customer_name: "Ana", total_amount: 125000, app_id: "ware-retail", order_type: "TAKEAWAY", status: "READY", created_at: new Date().toISOString() } as any,
        ]}
        selectedOrderId={null}
        onSelect={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
        origin="RETAIL"
        onOriginChange={vi.fn()}
        businesses={[]}
        activeBusinessId=""
        onBusinessChange={vi.fn()}
        loading={false}
        error=""
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText("#ORD-9")).toBeInTheDocument();
    // 1 tab "Tienda" + 1 badge "Tienda"; "Cocina" solo aparece como tab.
    expect(screen.getAllByText("Tienda")).toHaveLength(2);
    expect(screen.getAllByText("Cocina")).toHaveLength(1);
  });
});

describe("payments#37 — layout landscape", () => {
  afterEach(() => {
    cleanup();
  });

  it("OrderQueuePanel keeps queue cards visible with min-height and scrollable list", () => {
    // Regression: payments#37
    const { container } = render(
      <OrderQueuePanel
        orders={[
          { id: "o1", display_id: "#ORD-1", customer_name: "Ana", total_amount: 125000, order_type: "DINE_IN", source_channel: "KITCHEN", status: "READY", created_at: new Date().toISOString() } as any,
        ]}
        selectedOrderId={null}
        onSelect={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
        origin="ALL"
        onOriginChange={vi.fn()}
        businesses={[]}
        activeBusinessId=""
        onBusinessChange={vi.fn()}
        loading={false}
        error=""
        onRetry={vi.fn()}
      />,
    );

    const rootCard = container.firstElementChild as HTMLElement;
    expect(rootCard.className).toContain("min-h-[18rem]");
    expect(rootCard.className).toContain("overflow-hidden");
    const header = rootCard.firstElementChild as HTMLElement;
    expect(header.className).toContain("shrink-0");
    const list = container.querySelector('ul[aria-label="Órdenes pendientes de cobro"]');
    expect(list).toBeTruthy();
    expect(list?.parentElement?.className).toContain("min-h-0");
    expect(list?.parentElement?.className).toContain("flex-1");
    expect(list?.parentElement?.className).toContain("overflow-y-auto");
    expect(screen.getByText("#ORD-1")).toBeInTheDocument();
  });

  it("OrderSettlementPanel keeps selected order card visible with min-height header", () => {
    // Regression: payments#37
    const { container } = render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={vi.fn()}
      />,
    );

    const selectedCard = Array.from(container.querySelectorAll("div")).find((el) =>
      el.className.includes("min-h-[18rem]") && el.textContent?.includes("Liquidación")
    ) as HTMLElement | undefined;
    expect(selectedCard).toBeTruthy();
    expect(selectedCard?.className).toContain("overflow-hidden");
    const header = selectedCard?.firstElementChild as HTMLElement | undefined;
    expect(header?.className).toContain("shrink-0");
    expect(screen.getByText(/#ORD-1/)).toBeInTheDocument();
  });
});

describe("SPEC-WPAY7 settlement adoption", () => {
  afterEach(() => {
    cleanup();
    apiMock.get.mockReset();
    apiMock.post.mockReset();
  });

  it("delegates the cash charge to @wearemobi/pay/ui and renders the receipt", async () => {
    const onSettled = vi.fn();
    apiMock.post.mockResolvedValueOnce(checkoutResponse());

    render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={onSettled}
      />,
    );

    expect(screen.getByTestId("pay-total")).toHaveTextContent("$25.00");
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar y Emitir" }),
    );

    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    expect(apiMock.post).toHaveBeenCalledWith(
      "/v1/orders/{id}/checkout",
      expect.objectContaining({
        params: expect.objectContaining({
          path: { id: "o1" },
          header: expect.objectContaining({
            "Idempotency-Key": expect.any(String),
          }),
        }),
        body: expect.objectContaining({
          document_type: "01",
          emission_point: "M001",
          payments: [{ payment_method: "CASH", amount: 25 }],
          tip_amount: "0.0000",
        }),
      }),
    );
    expect(onSettled).toHaveBeenCalledTimes(1);

    expect(
      await screen.findByText("DTE-01-M001-000000000001"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("receipt-status")).toHaveTextContent("Pendiente");

    fireEvent.click(screen.getByRole("button", { name: "Listo / Cerrar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("exposes the receipt download and email callbacks through the SDK receipt", async () => {
    const onDownloadPdf = vi.fn();
    const onSendEmail = vi.fn();
    const onSettled = vi.fn();
    apiMock.post.mockResolvedValueOnce(checkoutResponse());

    render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={onSettled}
        onDownloadPdf={onDownloadPdf}
        onSendEmail={onSendEmail}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar y Emitir" }),
    );

    expect(
      await screen.findByTestId("receipt-status"),
    ).toHaveTextContent("Pendiente");

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    await waitFor(() => expect(onDownloadPdf).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Enviar por correo" }));
    await waitFor(() => expect(onSendEmail).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Listo / Cerrar" }));
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("maps SDK card payments to CREDIT_CARD and keeps mixed payments", async () => {
    apiMock.post.mockResolvedValueOnce(checkoutResponse());

    render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Pago mixto" }));
    fireEvent.change(screen.getByLabelText("Método de pago 1"), {
      target: { value: "CARD" },
    });
    fireEvent.change(screen.getByLabelText("Monto de pago 1"), {
      target: { value: "10.00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Agregar pago" }));
    fireEvent.change(screen.getByLabelText("Monto de pago 2"), {
      target: { value: "15.00" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar y Emitir" }),
    );

    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    expect(apiMock.post).toHaveBeenCalledWith(
      "/v1/orders/{id}/checkout",
      expect.objectContaining({
        body: expect.objectContaining({
          payments: [
            { payment_method: "CREDIT_CARD", amount: 10 },
            { payment_method: "CASH", amount: 15 },
          ],
        }),
      }),
    );
  });

  it("searches customers through fetchCustomers and sends the fiscal receiver", async () => {
    apiMock.get.mockResolvedValueOnce({
      data: {
        items: [
          {
            id: 7,
            legal_name: "ACME",
            tax_id: "0614-123456-001-1",
          },
        ],
      },
      error: null,
    });
    apiMock.post.mockResolvedValueOnce(checkoutResponse());

    render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /03 · Crédito Fiscal/ }),
    );
    fireEvent.change(screen.getByLabelText("Buscar cliente"), {
      target: { value: "ACME" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    fireEvent.click(await screen.findByRole("button", { name: /ACME/ }));

    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar y Emitir" }),
    );

    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    expect(apiMock.post).toHaveBeenCalledWith(
      "/v1/orders/{id}/checkout",
      expect.objectContaining({
        body: expect.objectContaining({
          document_type: "03",
          customer: {
            customer_id: "7",
            name: "ACME",
            tax_id: "0614-123456-001-1",
            document_type: "36",
          },
        }),
      }),
    );
  });
});

describe("SPEC-WPAY15 cobro sin DTE y ticket interno", () => {
  afterEach(() => {
    cleanup();
    apiMock.get.mockReset();
    apiMock.post.mockReset();
  });

  it("oculta Sin DTE cuando allow_deferred_dte = false", async () => {
    apiMock.get.mockResolvedValueOnce({
      data: {
        legal_name: "Mobi Coffee S.A. de C.V.",
        fiscal_metadata: { allow_deferred_dte: false },
      },
      error: null,
    });
    const policy = await fetchTenantFiscalPolicy();
    expect(apiMock.get).toHaveBeenCalledWith(
      "/v1/organization",
      expect.objectContaining({
        params: expect.objectContaining({
          header: expect.objectContaining({ "X-Tenant-Id": expect.any(String) }),
        }),
      }),
    );
    expect(policy.allowDeferredDte).toBe(false);

    render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={vi.fn()}
        fiscalPolicy={policy}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Sin DTE · Ticket" }),
    ).not.toBeInTheDocument();
  });

  it("fetchTenantFiscalPolicy falla cerrado ante error o excepción", async () => {
    apiMock.get.mockResolvedValueOnce({
      data: null,
      error: { message: "unavailable" },
    });
    expect((await fetchTenantFiscalPolicy()).allowDeferredDte).toBe(false);

    apiMock.get.mockRejectedValueOnce(new Error("network down"));
    expect((await fetchTenantFiscalPolicy()).allowDeferredDte).toBe(false);
  });

  it("permite cobrar Sin DTE · Ticket y renderiza el ticket térmico no fiscal", async () => {
    apiMock.get.mockResolvedValueOnce({
      data: {
        legal_name: "Mobi Coffee S.A. de C.V.",
        commercial_name: "Mobi Coffee",
        tax_id: "06142507861023",
        fiscal_metadata: {
          allow_deferred_dte: true,
          nit: "0614-250786-102-3",
          nrc: "123456-7",
          direccion: { complemento: "San Salvador" },
        },
      },
      error: null,
    });
    const policy = await fetchTenantFiscalPolicy();
    expect(policy.allowDeferredDte).toBe(true);

    apiMock.post.mockResolvedValueOnce({
      data: {
        order_id: "o1",
        display_id: "#ORD-1",
        total_amount: "25.0000",
        total_paid: "25.0000",
        change_amount: "0.0000",
        tip_amount: "0.0000",
      },
      error: null,
    });

    render(
      <OrderSettlementPanel
        order={order}
        items={items}
        itemsLoading={false}
        onSettled={vi.fn()}
        fiscalPolicy={policy}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sin DTE · Ticket" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar Cobro" }));

    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    const call = apiMock.post.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(call[0]).toBe("/v1/orders/{id}/checkout");
    expect(call[1].body.document_type).toBe("NONE");
    expect(call[1].body.customer).toBeUndefined();

    expect(
      await screen.findByText("Pago registrado · Ticket Interno"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Ticket Interno · Sin DTE (No Fiscal)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Documento interno · Pendiente de DTE"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Comprobante interno no válido para crédito fiscal"),
    ).toBeInTheDocument();
    expect(screen.getByText(/NIT: 0614-250786-102-3/)).toBeInTheDocument();
    expect(screen.queryByText(/Estado MH/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Control:/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Descargar PDF" }),
    ).not.toBeInTheDocument();
  });
});
