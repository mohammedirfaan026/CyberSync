"""Idempotent demo seed creating Bengaluru Life Sciences + an isolated second tenant."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from ml.predictor import build_qualification_features, predict_conversion_60d
from apps.api.config import load_settings
from apps.api.domain.scoring import DEFAULT_POLICY, compute_confidence_score, compute_priority_score
from apps.api.models import (
    Activity,
    Assignment,
    Base,
    Contact,
    Lead,
    LeadEvidence,
    Membership,
    Notification,
    Opportunity,
    Organization,
    PublicFormKey,
    Tenant,
)

# Fixed deterministic UUIDs for repeatable walkthroughs & testing
TENANT_DEMO_ID = "11111111-1111-4111-8111-111111111111"
TENANT_ISOLATED_ID = "22222222-2222-4222-8222-222222222222"

MEM_ADMIN_ID = "10000000-0000-4000-8000-000000000001"
MEM_MANAGER_ID = "10000000-0000-4000-8000-000000000002"
MEM_OPS_ID = "10000000-0000-4000-8000-000000000003"
MEM_LEADER_ID = "10000000-0000-4000-8000-000000000004"

REP_ANANYA_ID = "10000000-0000-4000-8000-000000000011"  # Oncology + Diagnostics, BLR, cap 3, active 2 (1 slot left!)
REP_KARTHIK_ID = "10000000-0000-4000-8000-000000000012"  # Diagnostics only, BLR, cap 3, active 1 (2 slots left!)
REP_MEERA_ID = "10000000-0000-4000-8000-000000000013"  # Cardiology + Diagnostics, BLR, cap 3, active 1
REP_ROHAN_ID = "10000000-0000-4000-8000-000000000014"  # Oncology + Diagnostics, BLR, cap 2, active 2 (0 slots - overloaded!)
REP_VIKRAM_ID = "10000000-0000-4000-8000-000000000015"  # Vaccines + Cardiology, KA-SOUTH, cap 3, active 1 (UNAVAILABLE - on leave!)
REP_PRIYA_ID = "10000000-0000-4000-8000-000000000016"  # Diagnostics + Oncology + Cardiology, TS-HYD & MH-WEST, cap 4, active 1

MEM_OTHER_TENANT_MGR_ID = "20000000-0000-4000-8000-000000000001"
OTHER_TENANT_LEAD_ID = "20000000-0000-4000-8000-000000000099"


def seed_database(db: Session) -> None:
    existing = db.execute(select(Tenant).where(Tenant.id == TENANT_DEMO_ID)).scalar_one_or_none()
    if existing is not None:
        fixture = db.get(Tenant, TENANT_ISOLATED_ID)
        if fixture and db.get(Membership, MEM_OTHER_TENANT_MGR_ID):
            fixture.is_demo = True
        return

    base_now = datetime(2026, 11, 30, 9, 0, tzinfo=timezone.utc)
    settings = load_settings()

    # 1. Tenants + public intake form keys
    demo_tenant = Tenant(
        id=TENANT_DEMO_ID,
        name="Bengaluru Life Sciences",
        is_demo=True,
        policy_json=DEFAULT_POLICY,
        policy_version=1,
        demo_clock_offset_hours=0.0,
        created_at=base_now - timedelta(days=30),
    )
    other_tenant = Tenant(
        id=TENANT_ISOLATED_ID,
        name="MedVantage West",
        is_demo=True,
        policy_json=DEFAULT_POLICY,
        policy_version=1,
        demo_clock_offset_hours=0.0,
        created_at=base_now - timedelta(days=30),
    )
    db.add_all([demo_tenant, other_tenant])
    db.flush()

    db.add(
        PublicFormKey(
            form_key="bls-web-intake-2026",
            tenant_id=TENANT_DEMO_ID,
            channel_label="website",
            active=True,
        )
    )

    # 2. Memberships (Staff & Field Team)
    members = [
        Membership(
            id=MEM_ADMIN_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="demo-admin",
            email="admin@pharmalead.demo",
            full_name="Arjun Mehta (Workspace Admin)",
            role="admin",
            territory_set=["BLR-CENTRAL", "BLR-SOUTH", "KA-SOUTH", "MH-WEST", "TS-HYD"],
            skills=[],
            segments=[],
            availability="available",
            capacity=0,
        ),
        Membership(
            id=MEM_MANAGER_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="demo-manager",
            email="siddharth@pharmalead.demo",
            full_name="Siddharth Kulkarni (Sales Manager)",
            role="manager",
            territory_set=["BLR-CENTRAL", "BLR-SOUTH", "KA-SOUTH", "MH-WEST", "TS-HYD"],
            skills=[],
            segments=[],
            availability="available",
            capacity=0,
        ),
        Membership(
            id=MEM_OPS_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="demo-ops",
            email="divya@pharmalead.demo",
            full_name="Divya Sharma (Commercial Operations)",
            role="operations",
            territory_set=["BLR-CENTRAL", "BLR-SOUTH", "KA-SOUTH", "MH-WEST", "TS-HYD"],
            skills=[],
            segments=[],
            availability="available",
            capacity=0,
        ),
        Membership(
            id=MEM_LEADER_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="demo-leader",
            email="nandini@pharmalead.demo",
            full_name="Nandini Verma (VP Commercial)",
            role="leadership",
            territory_set=["BLR-CENTRAL", "BLR-SOUTH", "KA-SOUTH", "MH-WEST", "TS-HYD"],
            skills=[],
            segments=[],
            availability="available",
            capacity=0,
        ),
        Membership(
            id=REP_ANANYA_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="rep-ananya",
            email="ananya.rao@pharmalead.demo",
            full_name="Ananya Rao",
            role="rep",
            manager_id=MEM_MANAGER_ID,
            territory_set=["BLR-CENTRAL", "BLR-SOUTH"],
            skills=["Oncology", "Diagnostics"],
            segments=["hospital", "laboratory", "hcp"],
            availability="available",
            capacity=3,
            performance_score=0.92,
        ),
        Membership(
            id=REP_KARTHIK_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="rep-karthik",
            email="karthik.nair@pharmalead.demo",
            full_name="Karthik Nair",
            role="rep",
            manager_id=MEM_MANAGER_ID,
            territory_set=["BLR-CENTRAL", "BLR-SOUTH"],
            skills=["Diagnostics"],
            segments=["laboratory", "hospital"],
            availability="available",
            capacity=3,
            performance_score=0.78,
        ),
        Membership(
            id=REP_MEERA_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="rep-meera",
            email="meera.iyer@pharmalead.demo",
            full_name="Meera Iyer",
            role="rep",
            manager_id=MEM_MANAGER_ID,
            territory_set=["BLR-CENTRAL", "BLR-SOUTH"],
            skills=["Cardiology", "Diagnostics"],
            segments=["hospital", "clinic"],
            availability="available",
            capacity=3,
            performance_score=0.84,
        ),
        Membership(
            id=REP_ROHAN_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="rep-rohan",
            email="rohan.d@pharmalead.demo",
            full_name="Rohan Deshmukh",
            role="rep",
            manager_id=MEM_MANAGER_ID,
            territory_set=["BLR-CENTRAL", "BLR-SOUTH"],
            skills=["Oncology", "Diagnostics"],
            segments=["hospital", "hcp"],
            availability="available",
            capacity=2,
            performance_score=0.81,
        ),
        Membership(
            id=REP_VIKRAM_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="rep-vikram",
            email="vikram.shetty@pharmalead.demo",
            full_name="Vikram Shetty",
            role="rep",
            manager_id=MEM_MANAGER_ID,
            territory_set=["KA-SOUTH"],
            skills=["Vaccines", "Cardiology"],
            segments=["distributor", "hospital"],
            availability="unavailable",
            capacity=3,
            performance_score=0.76,
        ),
        Membership(
            id=REP_PRIYA_ID,
            tenant_id=TENANT_DEMO_ID,
            auth_user_id="rep-priya",
            email="priya.menon@pharmalead.demo",
            full_name="Priya Menon",
            role="rep",
            manager_id=MEM_MANAGER_ID,
            territory_set=["TS-HYD", "MH-WEST"],
            skills=["Diagnostics", "Oncology", "Cardiology"],
            segments=["distributor", "hospital", "research", "laboratory"],
            availability="available",
            capacity=4,
            performance_score=0.88,
        ),
        Membership(
            id=MEM_OTHER_TENANT_MGR_ID,
            tenant_id=TENANT_ISOLATED_ID,
            auth_user_id="west-manager",
            email="mgr@medvantage.demo",
            full_name="Kiran Patel (MedVantage)",
            role="manager",
            territory_set=["MH-WEST"],
            skills=[],
            segments=[],
            availability="available",
            capacity=0,
        ),
    ]
    db.add_all(members)
    db.flush()

    # 3. Organizations & Contacts
    orgs_data = [
        ("org-apex", TENANT_DEMO_ID, "Apex Oncology & Multispecialty Hospital", ["Apex Hospital", "Apex Hospital BLR"], "hospital", "Bengaluru", "BLR-CENTRAL", "apexhospital.in"),
        ("org-sahyadri", TENANT_DEMO_ID, "Sahyadri Diagnostic Centre", ["Sahyadri Labs"], "laboratory", "Bengaluru", "BLR-CENTRAL", "sahyadridiag.in"),
        ("org-stmarthas", TENANT_DEMO_ID, "St. Martha's Cardiac Institute", ["St Marthas Cardiac"], "hospital", "Bengaluru", "BLR-CENTRAL", "stmarthascardiac.in"),
        ("org-deccan", TENANT_DEMO_ID, "Deccan Care Distributors", ["Deccan Pharma"], "distributor", "Mysuru", "KA-SOUTH", "deccancare.in"),
        ("org-kaveri", TENANT_DEMO_ID, "Kaveri Research Clinics", ["Kaveri Clinical"], "research", "Pune", "MH-WEST", "kaveriresearch.org"),
        ("org-telangana", TENANT_DEMO_ID, "Telangana MedSupply Partners", ["TS MedSupply"], "distributor", "Hyderabad", "TS-HYD", "telanganamed.in"),
        ("org-indira", TENANT_DEMO_ID, "Indira Multispecialty Clinic", ["Indira Clinic BLR"], "clinic", "Bengaluru", "BLR-SOUTH", "indiraclinic.in"),
        ("org-bci", TENANT_DEMO_ID, "Bengaluru Cancer Care Centre", ["BCCC"], "hospital", "Bengaluru", "BLR-SOUTH", "blrcc.in"),
        ("org-hegde", TENANT_DEMO_ID, "Dr. Vikram Hegde Clinic", ["Hegde Oncology"], "hcp", "Bengaluru", "BLR-SOUTH", "hegdeclinic.in"),
        ("org-west-priv", TENANT_ISOLATED_ID, "Sahyadri West Private Hospital", [], "hospital", "Mumbai", "MH-WEST", "sahyadriwest.in"),
    ]
    org_map: dict[str, Organization] = {}
    for oid, tid, name, aliases, otype, city, terr, dom in orgs_data:
        o = Organization(
            id=oid, tenant_id=tid, canonical_name=name, aliases=aliases,
            org_type=otype, city=city, territory=terr, domain=dom, created_at=base_now - timedelta(days=20),
        )
        org_map[oid] = o
        db.add(o)
    db.flush()

    contacts_data = [
        ("cnt-apex-lab", TENANT_DEMO_ID, "org-apex", "Ramesh Gowda", "Head of Lab Procurement", "Pathology", "lab.procurement@apexhospital.in", "+91-9845100999", True, True),
        ("cnt-apex-onco", TENANT_DEMO_ID, "org-apex", "Dr. Nandini Deshpande", "Chief Medical Oncologist", None, "n.deshpande@apexhospital.in", "+91-9845100401", True, True),
        ("cnt-sahyadri", TENANT_DEMO_ID, "org-sahyadri", "Dr. Kavita Rao", "Director of Diagnostics", "Molecular Pathology", "kavita.rao@sahyadridiag.in", "+91-9845011223", True, True),
        ("cnt-stmarthas", TENANT_DEMO_ID, "org-stmarthas", "Dr. Prakash Nair", "Lead Cardiologist", "Cardiology", "p.nair@stmarthascardiac.in", "+91-9845200101", True, True),
        ("cnt-deccan", TENANT_DEMO_ID, "org-deccan", "Suresh Babu", "Supply Director", None, "suresh@deccancare.in", "+91-9900233445", True, True),
        ("cnt-kaveri", TENANT_DEMO_ID, "org-kaveri", "Dr. Sanjay Kulkarni", "Clinical Lead", "Oncology", "s.kulkarni@kaveriresearch.org", "+91-9822011122", True, True),
        ("cnt-telangana", TENANT_DEMO_ID, "org-telangana", "Anita Reddy", "VP Distribution", None, "anita@telanganamed.in", "+91-9849012345", True, True),
        ("cnt-indira", TENANT_DEMO_ID, "org-indira", "Dr. Asha Shetty", "Medical Director", "Cardiology", "asha@indiraclinic.in", "+91-9845500202", True, True),
        ("cnt-bci", TENANT_DEMO_ID, "org-bci", "Dr. Mahesh Hegde", "Surgical Oncology Lead", "Oncology", "m.hegde@blrcc.in", "+91-9845600303", True, True),
        # Explicitly NO email/phone consent for HCP consent-block testing!
        ("cnt-hegde", TENANT_DEMO_ID, "org-hegde", "Dr. Vikram Hegde", "Consultant Oncologist", "Oncology", "v.hegde@hegdeclinic.in", "+91-9880122334", False, False),
    ]
    for cid, tid, oid, cname, role_t, spec, em, ph, c_em, c_ph in contacts_data:
        db.add(
            Contact(
                id=cid,
                tenant_id=tid,
                organization_id=oid,
                full_name=cname,
                role_title=role_t,
                specialty=spec,
                email=em,
                phone=ph,
                normalized_email=em.lower(),
                normalized_phone=ph.replace("+91-", "").replace("-", ""),
                consent_json={"email": c_em, "phone": c_ph, "source": "consent_registry", "captured_at": (base_now - timedelta(days=10)).isoformat()},
            )
        )
    db.flush()

    def make_scored_lead_and_opp(
        *,
        lead_id: str,
        opp_id: str | None,
        source: str,
        ext_id: str | None,
        org_id: str,
        cnt_id: str,
        dept: str,
        product: str,
        therapy: str,
        seg: str,
        terr: str,
        intent: str,
        urgency: str,
        val: float,
        status: str,
        stage: str | None = None,
        opened_delta_hours: int = 24,
        rep_id: str | None = None,
        has_rel: bool = False,
        prior_cnt: int = 0,
    ):
        opened = base_now - timedelta(hours=opened_delta_hours)
        prio = compute_priority_score(
            policy=DEFAULT_POLICY,
            segment=seg,
            intent=intent,
            product=product,
            therapy_area=therapy,
            estimated_value=val,
            source=source,
            urgency=urgency,
            has_territory_coverage=(terr != "NONE"),
            prior_interactions_count=prior_cnt,
        )
        conf = compute_confidence_score(
            policy=DEFAULT_POLICY,
            field_states={
                "organization_or_contact": "verified",
                "segment": "verified",
                "product": "verified",
                "territory": "verified",
                "intent": "verified",
                "contact_channel": "verified",
            },
        )
        ld = Lead(
            id=lead_id,
            tenant_id=TENANT_DEMO_ID,
            source=source,
            external_id=ext_id,
            origin_time=opened - timedelta(hours=1),
            organization_id=org_id,
            contact_id=cnt_id,
            raw_organization_name=org_map[org_id].canonical_name,
            raw_city=org_map[org_id].city,
            department=dept,
            product=product,
            therapy_area=therapy,
            segment=seg,
            territory=terr,
            intent=intent,
            urgency=urgency,
            estimated_value=val,
            currency="INR",
            status=status,
            priority_score=prio["score"],
            priority_band=prio["band"],
            confidence_score=conf["score"],
            score_breakdown_json=prio,
            confidence_breakdown_json=conf,
            policy_version=1,
            created_at=opened - timedelta(hours=1),
            updated_at=opened,
        )
        db.add(ld)
        db.add(
            LeadEvidence(
                tenant_id=TENANT_DEMO_ID,
                lead_id=lead_id,
                field_name="product",
                observed_text=f"Inquiry for {product} ({dept})",
                page_row_span=f"Source: {source}",
                normalized_value=product,
                extraction_method="direct",
                verification_state="verified",
                confidence_weight=1.0,
                created_by="Seed Importer",
            )
        )
        db.flush()

        if opp_id and stage:
            feats = build_qualification_features(
                segment=seg,
                source=source,
                intent=intent,
                urgency=urgency,
                territory=terr,
                prior_interactions_count=prior_cnt,
                has_territory_coverage=True,
                evidence_completeness=conf["score"] / 100.0,
                estimated_value_lakhs=val / 100000.0,
            )
            pred = predict_conversion_60d(feats, prediction_time=opened, artifact_path=settings.model_path)
            opp = Opportunity(
                id=opp_id,
                tenant_id=TENANT_DEMO_ID,
                originating_lead_id=lead_id,
                organization_id=org_id,
                contact_id=cnt_id,
                department=dept,
                product=product,
                therapy_area=therapy,
                segment=seg,
                territory=terr,
                stage=stage,
                amount=val,
                currency="INR",
                priority_score=prio["score"],
                opened_at=opened,
                closed_at=(opened + timedelta(hours=40)) if stage in {"won", "lost"} else None,
                close_reason="Signed annual diagnostic reagent supply agreement." if stage == "won" else None,
                last_engaged_at=(opened + timedelta(hours=4)) if rep_id and stage not in {"qualified"} else None,
                followup_due_at=(base_now + timedelta(hours=48)) if rep_id and stage not in {"won", "lost"} else None,
                sla_status="closed" if stage in {"won", "lost"} else "on_track",
                prediction_json=pred,
            )
            db.add(opp)
            db.flush()
            db.add(
                Activity(
                    tenant_id=TENANT_DEMO_ID,
                    opportunity_id=opp_id,
                    actor_membership_id=MEM_MANAGER_ID,
                    kind="stage_change",
                    is_completed_interaction=False,
                    occurred_at=opened,
                    note=f"Qualified from {source} inquiry ({dept}).",
                )
            )
            if rep_id:
                db.add(
                    Assignment(
                        tenant_id=TENANT_DEMO_ID,
                        opportunity_id=opp_id,
                        rep_membership_id=rep_id,
                        started_at=opened,
                        ended_at=(opened + timedelta(hours=40)) if stage in {"won", "lost"} else None,
                        match_score=89.5,
                        score_breakdown_json={"factors": [{"factor": "Therapy & product match", "points": 35, "max": 35}]},
                        policy_version=1,
                        decision_mode="manual",
                    )
                )
                if stage not in {"won", "lost"}:
                    db.add(
                        Notification(
                            tenant_id=TENANT_DEMO_ID,
                            event_key=f"assigned:{opp_id}:v1:{rep_id}",
                            recipient_membership_id=rep_id,
                            opportunity_id=opp_id,
                            notification_type="assignment",
                            title=f"Assigned: {org_map[org_id].canonical_name}",
                            message=f"{dept} - {product}. Follow-up due in 48 hours.",
                            due_at=base_now + timedelta(hours=48),
                            due_version=1,
                            severity="info",
                            created_at=opened,
                        )
                    )

    # A) Existing open Laboratory procurement at Apex Oncology & Multispecialty Hospital!
    # Assigned to Ananya Rao (Active slot 1 of 3) — stays open when Oncology inquiry arrives!
    make_scored_lead_and_opp(
        lead_id="lead-apex-lab-open",
        opp_id="opp-apex-lab-open",
        source="field_rep",
        ext_id="FIELD-APEX-LAB-01",
        org_id="org-apex",
        cnt_id="cnt-apex-lab",
        dept="Central Diagnostic Laboratory",
        product="Automated Hematology Analyzer",
        therapy="Diagnostics",
        seg="laboratory",
        terr="BLR-CENTRAL",
        intent="quotation_request",
        urgency="immediate",
        val=2400000,
        status="qualified",
        stage="evaluation",
        opened_delta_hours=72,
        rep_id=REP_ANANYA_ID,
        prior_cnt=2,
    )

    # B) Control assigned deal 1 (for SLA Demo - Ananya's active slot 2 of 3; untouched -> escalates at Day 4!)
    make_scored_lead_and_opp(
        lead_id="lead-sla-stale",
        opp_id="opp-sla-stale",
        source="website",
        ext_id="WEB-SLA-001",
        org_id="org-bci",
        cnt_id="cnt-bci",
        dept="Radiation Oncology",
        product="OncoTrace Diagnostic Suite",
        therapy="Oncology",
        seg="hospital",
        terr="BLR-SOUTH",
        intent="demo_request",
        urgency="immediate",
        val=2100000,
        status="qualified",
        stage="qualified",
        opened_delta_hours=12,
        rep_id=REP_ANANYA_ID,
    )

    # C) Control assigned deal 2 (for SLA Demo - Karthik's active slot 1 of 3; rep logs call before Day 3!)
    make_scored_lead_and_opp(
        lead_id="lead-sla-control",
        opp_id="opp-sla-control",
        source="conference",
        ext_id="CONF-SLA-002",
        org_id="org-sahyadri",
        cnt_id="cnt-sahyadri",
        dept="Clinical Biochemistry",
        product="ImmunoPulse Reagent Pack",
        therapy="Diagnostics",
        seg="laboratory",
        terr="BLR-CENTRAL",
        intent="product_inquiry",
        urgency="this_quarter",
        val=1200000,
        status="qualified",
        stage="qualified",
        opened_delta_hours=12,
        rep_id=REP_KARTHIK_ID,
    )

    # D) Active HCP case with MISSING CONSENT (assigned to Rohan slot 1 of 2) for Copilot consent guard demo!
    make_scored_lead_and_opp(
        lead_id="lead-hcp-noconsent",
        opp_id="opp-hcp-noconsent",
        source="webinar",
        ext_id="WEB-NOCONSENT-01",
        org_id="org-hegde",
        cnt_id="cnt-hegde",
        dept="Outpatient Oncology",
        product="Targeted Biologic Support",
        therapy="Oncology",
        seg="hcp",
        terr="BLR-SOUTH",
        intent="scientific_inquiry",
        urgency="this_quarter",
        val=450000,
        status="qualified",
        stage="contacted",
        opened_delta_hours=36,
        rep_id=REP_ROHAN_ID,
    )

    # E) Fill Rohan's slot 2 of 2 (Overloaded rep), Meera's slot 1 of 3, Vikram's slot 1 of 3, Priya's slot 1 of 4, and 1 Closed-Won historical deal
    make_scored_lead_and_opp(
        lead_id="lead-rohan-slot2",
        opp_id="opp-rohan-slot2",
        source="field_rep",
        ext_id="FIELD-ROHAN-02",
        org_id="org-bci",
        cnt_id="cnt-bci",
        dept="Medical Oncology",
        product="OncoScreen NGS Panel",
        therapy="Oncology",
        seg="hospital",
        terr="BLR-SOUTH",
        intent="quotation_request",
        urgency="immediate",
        val=2600000,
        status="qualified",
        stage="proposal",
        opened_delta_hours=96,
        rep_id=REP_ROHAN_ID,
    )
    make_scored_lead_and_opp(
        lead_id="lead-meera-slot1",
        opp_id="opp-meera-slot1",
        source="website",
        ext_id="WEB-MEERA-01",
        org_id="org-stmarthas",
        cnt_id="cnt-stmarthas",
        dept="Cardiac Intensive Care",
        product="CardioFlow Biomarker Assay",
        therapy="Cardiology",
        seg="hospital",
        terr="BLR-CENTRAL",
        intent="demo_request",
        urgency="this_quarter",
        val=1500000,
        status="qualified",
        stage="evaluation",
        opened_delta_hours=80,
        rep_id=REP_MEERA_ID,
    )
    make_scored_lead_and_opp(
        lead_id="lead-vikram-slot1",
        opp_id="opp-vikram-slot1",
        source="distributor_portal",
        ext_id="DIST-VIKRAM-01",
        org_id="org-deccan",
        cnt_id="cnt-deccan",
        dept="Regional Distribution",
        product="OncoVax Cold-Chain Kit",
        therapy="Vaccines",
        seg="distributor",
        terr="KA-SOUTH",
        intent="product_inquiry",
        urgency="this_quarter",
        val=1900000,
        status="qualified",
        stage="contacted",
        opened_delta_hours=64,
        rep_id=REP_VIKRAM_ID,
    )
    make_scored_lead_and_opp(
        lead_id="lead-priya-slot1",
        opp_id="opp-priya-slot1",
        source="crm_import",
        ext_id="CRM-PRIYA-01",
        org_id="org-kaveri",
        cnt_id="cnt-kaveri",
        dept="Biomarker Trials",
        product="OncoScreen NGS Panel",
        therapy="Oncology",
        seg="research",
        terr="MH-WEST",
        intent="demo_request",
        urgency="this_quarter",
        val=1750000,
        status="qualified",
        stage="evaluation",
        opened_delta_hours=110,
        rep_id=REP_PRIYA_ID,
    )
    make_scored_lead_and_opp(
        lead_id="lead-closed-won-1",
        opp_id="opp-closed-won-1",
        source="conference",
        ext_id="CONF-WON-2026",
        org_id="org-sahyadri",
        cnt_id="cnt-sahyadri",
        dept="Hematology Wing",
        product="Automated Hematology Analyzer",
        therapy="Diagnostics",
        seg="laboratory",
        terr="BLR-CENTRAL",
        intent="quotation_request",
        urgency="immediate",
        val=2250000,
        status="qualified",
        stage="won",
        opened_delta_hours=240,
        rep_id=REP_KARTHIK_ID,
        prior_cnt=2,
    )

    # F) 8 UNASSIGNED Qualified Opportunities for the Batch Routing Optimizer Showcase!
    # Key pair:
    #   1) opp-batch-1 (Sahyadri Diagnostics, Priority ~92.5, Diagnostics) -> Greedy grabs Ananya; CP-SAT gives Karthik!
    #   2) opp-batch-2 (Bengaluru Cancer Care Surgical Oncology, Priority ~85, Oncology) -> Greedy misses! CP-SAT gives Ananya!
    #   3) opp-batch-3..7 -> Fill Karthik's 2nd slot, Meera's 2 slots, Priya's 2 slots!
    #   8) opp-batch-8 (Deccan Care Mysuru Vaccines) -> Unassigned exception because Vikram is on leave!
    batch_opps = [
        ("lead-batch-1", "opp-batch-1", "field_rep", "BATCH-01", "org-sahyadri", "cnt-sahyadri", "Molecular Pathology", "ImmunoPulse Reagent Pack", "Diagnostics", "laboratory", "BLR-CENTRAL", "quotation_request", "immediate", 4200000, 14, 3),
        ("lead-batch-2", "opp-batch-2", "conference", "BATCH-02", "org-bci", "cnt-bci", "Surgical Oncology", "OncoScreen NGS Panel", "Oncology", "hospital", "BLR-SOUTH", "quotation_request", "immediate", 3100000, 10, 0),
        ("lead-batch-3", "opp-batch-3", "website", "BATCH-03", "org-indira", "cnt-indira", "Diagnostics Desk", "Automated Hematology Analyzer", "Diagnostics", "clinic", "BLR-SOUTH", "demo_request", "this_quarter", 950000, 16, 0),
        ("lead-batch-4", "opp-batch-4", "website", "BATCH-04", "org-stmarthas", "cnt-stmarthas", "Interventional Cardiology", "CardioFlow Biomarker Assay", "Cardiology", "hospital", "BLR-CENTRAL", "demo_request", "immediate", 2150000, 18, 1),
        ("lead-batch-5", "opp-batch-5", "field_rep", "BATCH-05", "org-indira", "cnt-indira", "Preventive Cardiology", "CardioFlow Biomarker Assay", "Cardiology", "clinic", "BLR-SOUTH", "product_inquiry", "this_quarter", 850000, 20, 0),
        ("lead-batch-6", "opp-batch-6", "distributor_portal", "BATCH-06", "org-telangana", "cnt-telangana", "Hospital Distribution", "CardioFlow Biomarker Assay", "Cardiology", "distributor", "TS-HYD", "quotation_request", "this_quarter", 3600000, 12, 0),
        ("lead-batch-7", "opp-batch-7", "crm_import", "BATCH-07", "org-kaveri", "cnt-kaveri", "Genomics Unit", "OncoScreen NGS Panel", "Oncology", "research", "MH-WEST", "demo_request", "this_quarter", 1900000, 22, 1),
        ("lead-batch-8", "opp-batch-8", "distributor_portal", "BATCH-08", "org-deccan", "cnt-deccan", "Cold Chain Supply", "OncoVax Cold-Chain Kit", "Vaccines", "distributor", "KA-SOUTH", "quotation_request", "immediate", 3200000, 8, 1),
    ]
    for lid, oid, src, ext, orgi, cnti, dpt, prod, th, seg, tr, itn, urg, val, hrs, prior in batch_opps:
        make_scored_lead_and_opp(
            lead_id=lid,
            opp_id=oid,
            source=src,
            ext_id=ext,
            org_id=orgi,
            cnt_id=cnti,
            dept=dpt,
            product=prod,
            therapy=th,
            seg=seg,
            terr=tr,
            intent=itn,
            urgency=urg,
            val=val,
            status="qualified",
            stage="qualified",
            opened_delta_hours=hrs,
            rep_id=None,
            prior_cnt=prior,
        )

    # G) Two leads in 'review' queue for Operations (1 fuzzy match, 1 missing product/territory)
    review_lead_1 = Lead(
        id="lead-review-fuzzy",
        tenant_id=TENANT_DEMO_ID,
        source="webinar",
        external_id="WEB-FUZZY-44",
        origin_time=base_now - timedelta(hours=5),
        raw_organization_name="Apex Hospital BLR",
        raw_contact_name="Dr. Nandini Deshpande",
        raw_email="n.deshpande@apexhospital.in",
        raw_city="Bengaluru",
        department="Medical Oncology",
        product="OncoTrace Diagnostic Suite",
        therapy_area="Oncology",
        segment="hospital",
        territory="BLR-CENTRAL",
        intent="demo_request",
        urgency="this_quarter",
        estimated_value=1800000,
        status="review",
        priority_score=74.5,
        priority_band="medium",
        confidence_score=75.0,
        candidate_matches_json=[
            {
                "organization_id": "org-apex",
                "canonical_name": "Apex Oncology & Multispecialty Hospital",
                "city": "Bengaluru",
                "territory": "BLR-CENTRAL",
                "org_type": "hospital",
                "similarity": 88.0,
                "domain_match": True,
                "reason": "matching domain (apexhospital.in); 88% similar name in Bengaluru",
            }
        ],
        created_at=base_now - timedelta(hours=5),
        updated_at=base_now - timedelta(hours=5),
    )
    review_lead_2 = Lead(
        id="lead-review-incomplete",
        tenant_id=TENANT_DEMO_ID,
        source="website",
        external_id="WEB-INC-71",
        origin_time=base_now - timedelta(hours=3),
        raw_organization_name="Kaveri Research Clinics",
        raw_contact_name="Dr. Sanjay Kulkarni",
        raw_city="Pune",
        department="Translational Medicine",
        product=None,
        therapy_area=None,
        segment="research",
        territory=None,
        intent="product_inquiry",
        urgency="exploratory",
        estimated_value=None,
        notes="Asked about diagnostic test panels for Phase II oncology study; territory & specific product left blank.",
        status="review",
        priority_score=31.3,
        priority_band="low",
        confidence_score=40.0,
        created_at=base_now - timedelta(hours=3),
        updated_at=base_now - timedelta(hours=3),
    )
    db.add_all([review_lead_1, review_lead_2])

    # H) Isolated Tenant 2 lead (must NEVER leak to Bengaluru Life Sciences users!)
    db.add(
        Lead(
            id=OTHER_TENANT_LEAD_ID,
            tenant_id=TENANT_ISOLATED_ID,
            source="website",
            external_id="WEST-PRIV-001",
            origin_time=base_now - timedelta(hours=10),
            organization_id="org-west-priv",
            raw_organization_name="Sahyadri West Private Hospital",
            raw_city="Mumbai",
            department="Oncology",
            product="OncoTrace Diagnostic Suite",
            therapy_area="Oncology",
            segment="hospital",
            territory="MH-WEST",
            intent="quotation_request",
            urgency="immediate",
            estimated_value=5000000,
            status="ready",
            priority_score=85.0,
            priority_band="high",
            confidence_score=95.0,
            created_at=base_now - timedelta(hours=10),
            updated_at=base_now - timedelta(hours=10),
        )
    )

    db.commit()


def reset_seeded_demo_tenant(db: Session) -> None:
    """Restore the primary fixture while preserving every unrelated tenant."""
    fixture_engine = create_engine("sqlite://")
    try:
        Base.metadata.create_all(fixture_engine)
        with Session(fixture_engine) as fixture:
            seed_database(fixture)
            tables = Base.metadata.sorted_tables
            for table in reversed(tables):
                tenant_column = table.c.id if table is Tenant.__table__ else table.c.tenant_id
                db.execute(table.delete().where(tenant_column == TENANT_DEMO_ID))
            for table in tables:
                tenant_column = table.c.id if table is Tenant.__table__ else table.c.tenant_id
                rows = fixture.execute(select(table).where(tenant_column == TENANT_DEMO_ID)).mappings().all()
                if rows:
                    db.execute(table.insert(), [dict(row) for row in rows])
    finally:
        fixture_engine.dispose()
