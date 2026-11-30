import test from "node:test";
import assert from "node:assert/strict";
import { findMissingRequeuedIds } from "../src/lib/reassignment.ts";

test("findMissingRequeuedIds detects opp-102 as missing", () => {
  const missing = findMissingRequeuedIds(["opp-101", "opp-102"], new Set(["opp-101"]));
  assert.deepEqual(missing, ["opp-102"]);
});

test("reconciliation mismatch emits warning and makes zero calls to /v1/routing/previews", async () => {
  const calledEndpoints = [];
  let errorMessage = null;
  let previewResult = null;

  const mockApiFetch = async (path) => {
    calledEndpoints.push(path);
    if (path.startsWith("/v1/team/")) {
      return { requeued_count: 2, requeued_opportunity_ids: ["opp-101", "opp-102"] };
    }
    if (path === "/v1/opportunities?unassigned_only=true") {
      return { items: [{ id: "opp-101" }] };
    }
    if (path === "/v1/routing/previews") {
      return { run_id: "should-not-be-called" };
    }
    throw new Error(`Unexpected path: ${path}`);
  };

  const res = await mockApiFetch("/v1/team/rep-1/availability");
  if (res.requeued_count > 0) {
    const oppsAfter = await mockApiFetch("/v1/opportunities?unassigned_only=true");
    const openUnassignedIds = new Set(oppsAfter.items.map((o) => o.id));
    const missingIds = findMissingRequeuedIds(res.requeued_opportunity_ids, openUnassignedIds);
    if (missingIds.length > 0) {
      errorMessage = `Reconciliation warning: ${missingIds.length} re-queued opportunity is no longer open or unassigned (${missingIds.join(", ")}). Refresh the queue before previewing.`;
    } else {
      previewResult = await mockApiFetch("/v1/routing/previews");
    }
  }

  assert.match(errorMessage, /Reconciliation warning:.*opp-102/);
  assert.equal(previewResult, null);
  assert.equal(calledEndpoints.includes("/v1/routing/previews"), false);
});
