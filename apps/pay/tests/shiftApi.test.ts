import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  amendShiftCount,
  closeZ,
  fetchPendingFinishedShift,
  finishShift,
  getPendingZ,
  getShiftSettings,
  getZClosure,
  shiftApiAdapter,
  TENANT_STORAGE_KEY,
} from "../src/lib/api";
import { useAuthStore } from "../src/store/auth";

function jsonResponse(body: unknown, status = 200, contentType = "application/json") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": contentType },
  });
}

describe("SPEC-WPAY14 shift HTTP helpers & policy pass-through", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(TENANT_STORAGE_KEY, "tenant_demo_sv");
    useAuthStore.setState({
      token: "sst.active-token",
      businessId: "biz-1",
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    useAuthStore.setState({ token: "", businessId: "" });
  });

  it("finishShift posts to /v1/shifts/{id}/finish with integer 10^-4 payload and auth headers", async () => {
    const result = {
      shift: {
        id: "shift/1",
        status: "FINISHED",
        opening_cash: 50000,
        expected_cash: 150000,
        counted_cash: 145000,
        difference_cash: -5000,
        difference_reason: "faltante cambio",
      },
      report: {
        shift: { id: "shift/1", status: "FINISHED", opening_cash: 50000 },
        movements: [],
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(result));
    vi.stubGlobal("fetch", fetchMock);

    const out = await finishShift("shift/1", {
      counted_cash: 145000,
      difference_reason: "faltante cambio",
      notes: "Turno AM",
    });

    expect(out).toEqual(result);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/v1\/shifts\/shift%2F1\/finish$/);
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("X-Tenant-Id")).toBe("tenant_demo_sv");
    expect(headers.get("Authorization")).toBe("Bearer sst.active-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      counted_cash: 145000,
      difference_reason: "faltante cambio",
      notes: "Turno AM",
    });
  });

  it("amendShiftCount posts to /v1/shifts/{id}/amend-count with reason and evidence_ref", async () => {
    const result = {
      shift: {
        id: "shift-9",
        status: "FINISHED",
        opening_cash: 100000,
        expected_cash: 250000,
        original_counted_cash: 230000,
        counted_cash: 250000,
        difference_cash: 0,
        count_amended_by: "sup-1",
        count_amend_reason: "Billete doblado en bandeja",
        count_amend_evidence_ref: "ACTA-01",
      },
      report: {
        shift: { id: "shift-9", status: "FINISHED", opening_cash: 100000 },
        movements: [],
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(result));
    vi.stubGlobal("fetch", fetchMock);

    const out = await amendShiftCount("shift-9", {
      counted_cash: 250000,
      reason: "Billete doblado en bandeja",
      evidence_ref: "ACTA-01",
    });

    expect(out).toEqual(result);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/v1\/shifts\/shift-9\/amend-count$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      counted_cash: 250000,
      reason: "Billete doblado en bandeja",
      evidence_ref: "ACTA-01",
    });
  });

  it("fetchPendingFinishedShift queries status=FINISHED, filters defensively and returns first match or null", async () => {
    const finished = {
      id: "shift-fin",
      status: "FINISHED",
      operator_id: "op-1",
      emission_point: "M001",
      opening_cash: 50000,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { id: "shift-open", status: "OPEN", opening_cash: 50000 },
            finished,
          ],
          total: 2,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }));
    vi.stubGlobal("fetch", fetchMock);

    const found = await fetchPendingFinishedShift("op-1", "M001");
    expect(found).toEqual(finished);

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url, "https://api.test");
    expect(parsed.pathname).toBe("/v1/shifts");
    expect(parsed.searchParams.get("status")).toBe("FINISHED");
    expect(parsed.searchParams.get("operator_id")).toBe("op-1");
    expect(parsed.searchParams.get("emission_point")).toBe("M001");
    expect(parsed.searchParams.get("limit")).toBe("10");

    const empty = await fetchPendingFinishedShift("op-1", "M001");
    expect(empty).toBeNull();
  });

  it("getPendingZ sends emission_point and appends business_id only when trimmed non-empty", async () => {
    const pending = {
      emission_point: "M001",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [],
      totals: {
        opening_cash: 100000,
        cash_sales: 50000,
        card_sales: 0,
        transfer_sales: 0,
        total_sales: 50000,
        cash_in: 0,
        cash_out: 0,
        expected_cash: 150000,
        counted_cash: 150000,
        difference_cash: 0,
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(pending))
      .mockResolvedValueOnce(jsonResponse(pending))
      .mockResolvedValueOnce(jsonResponse({ ...pending, business_id: "biz-9" }));
    vi.stubGlobal("fetch", fetchMock);

    await getPendingZ("M001");
    const urlNoBiz = new URL((fetchMock.mock.calls[0] as [string])[0], "https://api.test");
    expect(urlNoBiz.pathname).toBe("/v1/shifts/z-pending");
    expect(urlNoBiz.searchParams.get("emission_point")).toBe("M001");
    expect(urlNoBiz.searchParams.has("business_id")).toBe(false);

    await getPendingZ("M001", "   ");
    const urlBlankBiz = new URL((fetchMock.mock.calls[1] as [string])[0], "https://api.test");
    expect(urlBlankBiz.searchParams.has("business_id")).toBe(false);

    await getPendingZ("M001", "  biz-9  ");
    const urlWithBiz = new URL((fetchMock.mock.calls[2] as [string])[0], "https://api.test");
    expect(urlWithBiz.searchParams.get("business_id")).toBe("biz-9");
  });

  it("closeZ posts to /v1/shifts/z-close and getZClosure fetches /v1/shifts/z-closures/{id}", async () => {
    const closureReport = {
      closure: {
        id: "z/42",
        emission_point: "M001",
        business_id: "biz-1",
        z_folio: 42,
        closed_by_user_id: "sup-1",
        closed_at: "2026-12-29T20:00:00Z",
        shift_count: 2,
        notes: "Cierre nocturno",
        totals: {
          opening_cash: 200000,
          cash_sales: 500000,
          card_sales: 100000,
          transfer_sales: 0,
          total_sales: 600000,
          cash_in: 0,
          cash_out: 0,
          expected_cash: 700000,
          counted_cash: 700000,
          difference_cash: 0,
        },
      },
      operators: [],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(closureReport))
      .mockResolvedValueOnce(jsonResponse(closureReport));
    vi.stubGlobal("fetch", fetchMock);

    const closed = await closeZ({
      emission_point: "M001",
      business_id: "biz-1",
      notes: "Cierre nocturno",
    });
    expect(closed).toEqual(closureReport);
    const [closeUrl, closeInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(closeUrl).toMatch(/\/v1\/shifts\/z-close$/);
    expect(closeInit.method).toBe("POST");
    expect(JSON.parse(String(closeInit.body))).toEqual({
      emission_point: "M001",
      business_id: "biz-1",
      notes: "Cierre nocturno",
    });

    const fetched = await getZClosure("z/42");
    expect(fetched).toEqual(closureReport);
    const [getUrl, getInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(getUrl).toMatch(/\/v1\/shifts\/z-closures\/z%2F42$/);
    expect(getInit.method).toBeUndefined();
  });

  it("getShiftSettings passes through all ShiftPolicy fields without stripping them", async () => {
    const backendSettings = {
      tenant_id: "tenant_demo_sv",
      emission_point: "M001",
      strategy: "STRICT_SUPERVISOR",
      mode: "SEQUENTIAL",
      block_next_operator_while_finished: true,
      allow_same_operator_reopen_before_z: false,
      allow_supervisor_finish_open: false,
      allow_admin_amend_count: false,
      updated_by: "admin-1",
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(backendSettings)));

    const settings = await getShiftSettings("M001");
    expect(settings).toEqual(backendSettings);
  });

  it.each([
    {
      label: "403 amend-count-forbidden",
      status: 403,
      type: "https://wearemobi.com/errors/amend-count-forbidden",
      detail: "Amend count is disabled by shift policy",
      call: () => amendShiftCount("s1", { counted_cash: 10000, reason: "reconteo" }),
    },
    {
      label: "409 z-open-shifts-pending",
      status: 409,
      type: "https://wearemobi.com/errors/z-open-shifts-pending",
      detail: "Open shifts must be finished before Z closure",
      call: () => closeZ({ emission_point: "M001" }),
    },
    {
      label: "422 amend-reason-required",
      status: 422,
      type: "https://wearemobi.com/errors/amend-reason-required",
      detail: "Reason must have at least 4 characters",
      call: () => amendShiftCount("s1", { counted_cash: 10000, reason: "ab" }),
    },
  ])("propagates RFC 7807 status and type for $label", async ({ status, type, detail, call }) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          { type, title: "Error", status, detail },
          status,
          "application/problem+json",
        ),
      ),
    );

    await expect(call()).rejects.toMatchObject({
      status,
      type,
      message: detail,
    });
  });

  it("logs out on 401 from shift endpoints and wires all 6 helpers on shiftApiAdapter", async () => {
    const logoutSpy = vi.spyOn(useAuthStore.getState(), "logout");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            type: "https://wearemobi.com/errors/unauthorized",
            title: "Unauthorized",
            status: 401,
            detail: "Expired token",
          },
          401,
          "application/problem+json",
        ),
      ),
    );

    await expect(getPendingZ("M001")).rejects.toMatchObject({
      status: 401,
      type: "https://wearemobi.com/errors/unauthorized",
    });
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    logoutSpy.mockRestore();

    expect(shiftApiAdapter.finishShift).toBe(finishShift);
    expect(shiftApiAdapter.amendShiftCount).toBe(amendShiftCount);
    expect(shiftApiAdapter.fetchPendingFinishedShift).toBe(fetchPendingFinishedShift);
    expect(shiftApiAdapter.getPendingZ).toBe(getPendingZ);
    expect(shiftApiAdapter.closeZ).toBe(closeZ);
    expect(shiftApiAdapter.getZClosure).toBe(getZClosure);
    expect(typeof shiftApiAdapter.closeShift).toBe("function");
    expect(typeof shiftApiAdapter.handoffShift).toBe("function");
    expect(typeof shiftApiAdapter.openShift).toBe("function");
  });
});
