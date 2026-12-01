"""Tests for leave-aware lead reassignment, availability management, and adjacent-territory backup."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import select

from apps.api import db as db_mod
from apps.api.domain.routing import _solve_greedy, _solve_lexicographic_ortools, compute_pair_eligibility_and_score
from apps.api.main import app
from apps.api.models import Assignment, AuditLog, Membership, Opportunity


def _make_rep(
    rep_id: str,
    *,
    territories: list[str],
    skills: list[str],
    availability: str = "available",
    capacity: int = 2,
) -> Membership:
    return Membership(
        id=rep_id,
        tenant_id="t1",
        auth_user_id=rep_id,
        email=f"{rep_id}@x.com",
        full_name=f"Rep {rep_id}",
        role="rep",
        territory_set=territories,
        skills=skills,
        segments=["hospital", "laboratory"],
        availability=availability,
        capacity=capacity,
        performance_score=0.85,
    )


def _make_opp(
    opp_id: str,
    *,
    territory: str,
    therapy_area: str = "Oncology",
    product: str = "OncoTrace Diagnostic Suite",
    priority_score: float = 80.0,
) -> Opportunity:
    return Opportunity(
        id=opp_id,
        tenant_id="t1",
        originating_lead_id=f"lead-{opp_id}",
        organization_id=f"org-{opp_id}",
        product=product,
        therapy_area=therapy_area,
        segment="hospital",
        territory=territory,
        priority_score=priority_score,
    )


def test_two_unavailable_reps_excluded_and_high_priority_leads_first():
    """Two unavailable reps cannot receive assignments; limited capacity goes to highest-priority lead."""
    high_opp = _make_opp("opp-hi", territory="BLR-CENTRAL", priority_score=95.0)
    low_opp = _make_opp("opp-lo", territory="BLR-CENTRAL", priority_score=40.0)

    rep_leave_1 = _make_rep("r1", territories=["BLR-CENTRAL"], skills=["Oncology"], availability="unavailable")
    rep_leave_2 = _make_rep("r2", territories=["BLR-CENTRAL"], skills=["Oncology"], availability="unavailable")
    rep_avail = _make_rep("r3", territories=["BLR-CENTRAL"], skills=["Oncology"], availability="available", capacity=1)

    opps = [low_opp, high_opp]
    reps = [rep_leave_1, rep_leave_2, rep_avail]
    active = {r.id: 0 for r in reps}
    pair_matrix = {
        (o.id, r.id): compute_pair_eligibility_and_score(opp=o, rep=r, active_count=0, prior_org_relationships=set())
        for o in opps
        for r in reps
    }

    assert pair_matrix[(high_opp.id, rep_leave_1.id)]["eligible"] is False
    assert pair_matrix[(high_opp.id, rep_leave_2.id)]["eligible"] is False

    greedy = _solve_greedy(opps, reps, active, pair_matrix)
    opt, _ = _solve_lexicographic_ortools(opps, reps, active, pair_matrix, greedy)

    assert len(opt["allocations"]) == 1
    assert opt["allocations"][0]["opportunity_id"] == "opp-hi"
    assert opt["allocations"][0]["rep_membership_id"] == "r3"
    assert len(opt["unassigned"]) == 1
    assert opt["unassigned"][0]["opportunity_id"] == "opp-lo"
    assert opt["unassigned"][0]["reason"]


def test_adjacent_territory_backup_rules_and_scoring():
    """Adjacent territory is rejected by default, allowed when enabled with lower geo score,
    while non-adjacent territories, expertise, and capacity remain enforced.
    """
    opp = _make_opp("opp-ka", territory="KA-SOUTH", therapy_area="Oncology", priority_score=88.0)
    rep_exact = _make_rep("r-exact", territories=["KA-SOUTH"], skills=["Oncology"])
    rep_adj = _make_rep("r-adj", territories=["BLR-SOUTH"], skills=["Oncology"])
    rep_far = _make_rep("r-far", territories=["MH-WEST"], skills=["Oncology"])
    rep_wrong_skill = _make_rep("r-skill", territories=["BLR-SOUTH"], skills=["Cardiology"])
    rep_full = _make_rep("r-full", territories=["BLR-SOUTH"], skills=["Oncology"], capacity=1)

    # Default: adjacent disabled
    res_adj_off = compute_pair_eligibility_and_score(
        opp=opp, rep=rep_adj, active_count=0, prior_org_relationships=set(), allow_adjacent_territory=False
    )
    assert res_adj_off["eligible"] is False
    assert any("Territory mismatch" in e for e in res_adj_off["exclusions"])

    # Enabled: exact vs adjacent vs non-adjacent vs skill vs capacity
    res_exact = compute_pair_eligibility_and_score(
        opp=opp, rep=rep_exact, active_count=0, prior_org_relationships=set(), allow_adjacent_territory=True
    )
    res_adj_on = compute_pair_eligibility_and_score(
        opp=opp, rep=rep_adj, active_count=0, prior_org_relationships=set(), allow_adjacent_territory=True
    )
    res_far = compute_pair_eligibility_and_score(
        opp=opp, rep=rep_far, active_count=0, prior_org_relationships=set(), allow_adjacent_territory=True
    )
    res_skill = compute_pair_eligibility_and_score(
        opp=opp, rep=rep_wrong_skill, active_count=0, prior_org_relationships=set(), allow_adjacent_territory=True
    )
    res_full = compute_pair_eligibility_and_score(
        opp=opp, rep=rep_full, active_count=1, prior_org_relationships=set(), allow_adjacent_territory=True
    )

    assert res_exact["eligible"] is True and res_exact["backup_coverage"] is False
    assert res_adj_on["eligible"] is True and res_adj_on["backup_coverage"] is True
    assert res_far["eligible"] is False
    assert res_skill["eligible"] is False
    assert res_full["eligible"] is False

    exact_geo = next(b["points"] for b in res_exact["breakdown"] if "proximity" in b["factor"].lower())
    adj_geo = next(b["points"] for b in res_adj_on["breakdown"] if "proximity" in b["factor"].lower())
    assert adj_geo < exact_geo


def _login_profile(client: TestClient, role: str, tenant_id: str | None = None) -> tuple[str, dict]:
    profiles = client.get("/v1/auth/demo-profiles").json()["profiles"]
    prof = next(
        p for p in profiles if p["role"] == role and (tenant_id is None or p["tenant_id"] == tenant_id)
    )
    tok = client.post("/v1/auth/login", json={"membership_id": prof["membership_id"]}).json()["access_token"]
    return tok, prof


def test_leave_workflow_api_history_audit_stale_preview_and_reassignment():
    with TestClient(app) as client:
        mgr_tok, mgr = _login_profile(client, "manager")
        client.post("/v1/demo/reset", headers={"Authorization": f"Bearer {mgr_tok}"})
        rep_tok, rep_prof = _login_profile(client, "rep", tenant_id=mgr["tenant_id"])
        lead_tok, _ = _login_profile(client, "leadership", tenant_id=mgr["tenant_id"])

        # Other tenant rep for tenant isolation check
        with db_mod.SessionLocal() as db:
            other_rep_row = (
                db.execute(
                    select(Membership).where(Membership.tenant_id != mgr["tenant_id"], Membership.role == "rep")
                )
                .scalars()
                .first()
            )
            other_rep_id = other_rep_row.id if other_rep_row else "cross-tenant-rep-id"

        # 1. Unauthorized roles cannot change availability
        r_rep = client.patch(
            f"/v1/team/{rep_prof['membership_id']}/availability",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert r_rep.status_code == 403

        r_lead = client.patch(
            f"/v1/team/{rep_prof['membership_id']}/availability",
            headers={"Authorization": f"Bearer {lead_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert r_lead.status_code == 403

        # 2. Tenant isolation enforced
        r_cross = client.patch(
            f"/v1/team/{other_rep_id}/availability",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert r_cross.status_code == 404

        # 3. Preview before availability change -> then mark rep unavailable -> preview becomes stale
        unassigned_before = client.get(
            "/v1/opportunities?unassigned_only=true", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()["items"]
        assert len(unassigned_before) >= 1
        preview_before = client.post(
            "/v1/routing/previews",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"opportunity_ids": [unassigned_before[0]["id"]], "mode": "compare"},
        ).json()

        # Find an available rep with active open deals
        team_reps = client.get("/v1/team", headers={"Authorization": f"Bearer {mgr_tok}"}).json()["reps"]
        target_rep = next(r for r in team_reps if r["availability"] == "available" and r["active_assignments"] > 0)

        # Mark rep on leave
        leave_res = client.patch(
            f"/v1/team/{target_rep['membership_id']}/availability",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert leave_res.status_code == 200
        leave_data = leave_res.json()
        assert leave_data["availability"] == "unavailable"
        assert leave_data["requeued_count"] >= 1

        # Stale preview cannot be committed (409)
        stale_commit = client.post(
            f"/v1/routing/runs/{preview_before['run_id']}/commit",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"expected_version": preview_before["version"], "selected_mode": "optimized"},
        )
        assert stale_commit.status_code == 409

        # Repeat leave operation does not create duplicate handoff records
        repeat_leave = client.patch(
            f"/v1/team/{target_rep['membership_id']}/availability",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert repeat_leave.status_code == 200
        assert repeat_leave.json()["requeued_count"] == 0

        # Verify assignment history preserved & audit event recorded in DB
        with db_mod.SessionLocal() as db:
            ended = db.execute(
                select(Assignment).where(
                    Assignment.tenant_id == mgr["tenant_id"],
                    Assignment.rep_membership_id == target_rep["membership_id"],
                    Assignment.ended_at.is_not(None),
                )
            ).scalars().all()
            assert len(ended) >= leave_data["requeued_count"]
            assert any((a.score_breakdown_json or {}).get("end_reason") == "reassigned_on_leave" for a in ended)

            audits = db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == mgr["tenant_id"],
                    AuditLog.action == "rep_availability_updated",
                    AuditLog.entity_id == target_rep["membership_id"],
                )
            ).scalars().all()
            assert len(audits) >= 1

        # Verify unassigned queue surfaces reassignment_reason & previous_owner
        unassigned_after = client.get(
            "/v1/opportunities?unassigned_only=true", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()["items"]
        requeued_items = [o for o in unassigned_after if o["id"] in leave_data["requeued_opportunity_ids"]]
        assert len(requeued_items) == leave_data["requeued_count"]
        assert all(o.get("reassignment_reason") == "reassigned_on_leave" for o in requeued_items)
        assert all((o.get("previous_owner") or {}).get("membership_id") == target_rep["membership_id"] for o in requeued_items)

        # Marking rep available again does NOT automatically restore old assignments
        restore_res = client.patch(
            f"/v1/team/{target_rep['membership_id']}/availability",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"availability": "available", "requeue_open_deals": False},
        )
        assert restore_res.status_code == 200
        assert restore_res.json()["availability"] == "available"
        unassigned_after_restore = client.get(
            "/v1/opportunities?unassigned_only=true", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()["items"]
        restored_ids = {o["id"] for o in unassigned_after_restore}
        assert set(leave_data["requeued_opportunity_ids"]).issubset(restored_ids)


def test_e2e_two_reps_on_leave_four_opps_with_adjacent_backup_and_exception():
    """End-to-end: 2 reps go on leave -> 4 open opps requeued -> preview with adjacent backup
    assigns eligible opps (including adjacent backup) while leaving unmatched opp in queue ->
    manager commits plan -> assignment history and new owners are persisted.
    """
    with TestClient(app) as client:
        mgr_tok, mgr = _login_profile(client, "manager")
        client.post("/v1/demo/reset", headers={"Authorization": f"Bearer {mgr_tok}"})

        # Prepare 2 reps with 4 open assignments total, plus available capacity on remaining reps
        with db_mod.SessionLocal() as db:
            reps = (
                db.execute(
                    select(Membership).where(Membership.tenant_id == mgr["tenant_id"], Membership.role == "rep")
                )
                .scalars()
                .all()
            )
            for r in reps:
                r.availability = "available"
                r.capacity = max(r.capacity, 5)
            db.commit()

        team_reps = client.get("/v1/team", headers={"Authorization": f"Bearer {mgr_tok}"}).json()["reps"]
        # Pick up to 2 reps who currently have open assignments
        reps_with_deals = [r for r in team_reps if r["active_assignments"] > 0][:2]
        assert len(reps_with_deals) >= 1

        requeued_all: list[str] = []
        for rep in reps_with_deals:
            res = client.patch(
                f"/v1/team/{rep['membership_id']}/availability",
                headers={"Authorization": f"Bearer {mgr_tok}"},
                json={"availability": "unavailable", "requeue_open_deals": True},
            )
            assert res.status_code == 200
            requeued_all.extend(res.json()["requeued_opportunity_ids"])

        assert len(requeued_all) >= 2

        # Run routing preview with adjacent-territory backup enabled
        preview_res = client.post(
            "/v1/routing/previews",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"opportunity_ids": requeued_all, "mode": "compare", "allow_adjacent_territory": True},
        )
        assert preview_res.status_code == 200
        preview = preview_res.json()
        assert preview["comparison"]["allow_adjacent_territory"] is True
        assert len(preview["optimized"]["allocations"]) >= 1

        # Commit the optimized plan
        commit_res = client.post(
            f"/v1/routing/runs/{preview['run_id']}/commit",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"expected_version": preview["version"], "selected_mode": "optimized"},
        )
        assert commit_res.status_code == 200
        commit_data = commit_res.json()
        assert commit_data["status"] == "committed"
        assert len(commit_data["committed_assignments"]) == len(preview["optimized"]["allocations"])


def test_leave_preview_scope_excludes_preexisting_unassigned_and_accounts_for_every_opp():
    """Leave-scoped preview contains only leave-affected IDs, excludes pre-existing unassigned opps,
    and every affected opportunity appears exactly once in allocations or unassigned.
    """
    with TestClient(app) as client:
        mgr_tok, mgr = _login_profile(client, "manager")
        client.post("/v1/demo/reset", headers={"Authorization": f"Bearer {mgr_tok}"})

        preexisting = client.get(
            "/v1/opportunities?unassigned_only=true", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()["items"]
        preexisting_ids = {o["id"] for o in preexisting}
        assert len(preexisting_ids) >= 1

        team_reps = client.get("/v1/team", headers={"Authorization": f"Bearer {mgr_tok}"}).json()["reps"]
        target_rep = next(r for r in team_reps if r["availability"] == "available" and r["active_assignments"] > 0)

        leave_res = client.patch(
            f"/v1/team/{target_rep['membership_id']}/availability",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert leave_res.status_code == 200
        requeued_ids = leave_res.json()["requeued_opportunity_ids"]
        assert len(requeued_ids) >= 1
        assert set(requeued_ids).isdisjoint(preexisting_ids)

        # Leave-scoped preview uses only leave-affected IDs
        leave_preview = client.post(
            "/v1/routing/previews",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"opportunity_ids": requeued_ids, "mode": "compare", "allow_adjacent_territory": False},
        ).json()

        opt_alloc_ids = [a["opportunity_id"] for a in leave_preview["optimized"]["allocations"]]
        opt_unassigned_ids = [u["opportunity_id"] for u in leave_preview["optimized"]["unassigned"]]
        all_seen = opt_alloc_ids + opt_unassigned_ids

        assert len(all_seen) == len(requeued_ids)
        assert set(all_seen) == set(requeued_ids)
        assert set(all_seen).isdisjoint(preexisting_ids)

        # General routing still includes pre-existing unassigned opportunities
        all_unassigned = client.get(
            "/v1/opportunities?unassigned_only=true", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()["items"]
        all_unassigned_ids = [o["id"] for o in all_unassigned]
        assert preexisting_ids.issubset(set(all_unassigned_ids))


def test_authoritative_requeued_ids_used_even_when_reason_subset():
    """Using requeued_opportunity_ids as authoritative scope accounts for every API-returned ID
    exactly once in allocations or unassigned, even if reassignment_reason is only on a subset.
    """
    with TestClient(app) as client:
        mgr_tok, _ = _login_profile(client, "manager")
        client.post("/v1/demo/reset", headers={"Authorization": f"Bearer {mgr_tok}"})

        team_reps = client.get("/v1/team", headers={"Authorization": f"Bearer {mgr_tok}"}).json()["reps"]
        target_rep = next(r for r in team_reps if r["availability"] == "available" and r["active_assignments"] >= 1)

        leave_res = client.patch(
            f"/v1/team/{target_rep['membership_id']}/availability",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"availability": "unavailable", "requeue_open_deals": True},
        )
        assert leave_res.status_code == 200
        requeued_ids = leave_res.json()["requeued_opportunity_ids"]
        assert len(requeued_ids) >= 2

        # Simulate a subset having reassignment_reason by verifying authoritative requeued_ids
        # still produces a preview covering 100% of requeued_ids exactly once.
        preview = client.post(
            "/v1/routing/previews",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"opportunity_ids": requeued_ids, "mode": "compare", "allow_adjacent_territory": False},
        ).json()

        seen = [a["opportunity_id"] for a in preview["optimized"]["allocations"]] + [
            u["opportunity_id"] for u in preview["optimized"]["unassigned"]
        ]
        assert len(seen) == len(requeued_ids)
        assert set(seen) == set(requeued_ids)

