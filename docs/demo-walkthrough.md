# 6-Minute Walkthrough Guide

Start the prototype using `./scripts/start_local.ps1`, open `http://localhost:3000`, and walk through these six steps:

1. **0:00-0:50 | Capture & Evidence Extraction**
   - Go to **Submit Lead** -> **Upload Registration (PDF / Text)** and click **Test with sample conference registration** (or upload `fixtures/hospital_oncology_registration.pdf`).
   - Click **Inspect & Match Hospital**: see extracted fields (`Medical Oncology`, `OncoTrace Diagnostic Suite`), quoted line spans, and `Clinician Specialty` left blank (`unknown`).

2. **0:50-1:30 | One Hospital, Two Departments, One Canonical Inquiry**
   - Notice the warning banner inside `Apex Oncology & Multispecialty Hospital`: its `Central Diagnostic Laboratory` deal (`Automated Hematology Analyzer`, stage `evaluation`) is already open and stays independent.
   - Go to **Submit Lead** -> **Bulk Spreadsheet (CSV)**, load `fixtures/repeat_conference_leads.csv` (or the built-in sample CSV), and run import. Confirm the repeat row links to the existing inquiry (`Repeat Merged`) without creating a duplicate deal.

3. **1:30-2:15 | Explainable Score & Simulated 60-Day Prediction**
   - Return to **Inquiries**, click **Score & Approve for Sales** on the Medical Oncology lead, then click **Open Active Deal**.
   - Expand **See how this score adds up** on any lead to verify factor weights and points, and inspect the **60-day likelihood to close** card clearly labeled `Simulated estimate · synthetic training data`.

4. **2:15-3:20 | Smart Team Match vs Standard Order**
   - Open **Assign Leads** as Sales Manager (`Siddharth Kulkarni`) and click **Compare Assignment Plans**.
   - Compare **Standard Order (Greedy)** (`6 / 8` covered, leaves Oncology uncovered) vs **Smart Team Match** (`7 / 8` covered, assigns Diagnostics to Karthik and Oncology to Ananya, while flagging Mysuru Vaccines as unassigned because Vikram is on leave).
   - Click **Approve Smart Team Match**.

5. **3:20-4:15 | Rep Workspace, Alerts & Consent Gate**
   - Switch account in the top-right dropdown to **Ananya Rao (Field Rep)**, open the **Alerts** bell, click her new assignment alert, and run **Suggest Next Step** in the Sales Assistant.
   - Switch to **Rohan Deshmukh (Field Rep)** and open `Dr. Vikram Hegde Clinic`: ask the assistant for a next step and verify outbound email/phone is blocked with `Internal team task` because consent is missing.

6. **4:15-6:00 | Time Simulator, Escalation & Management Overview**
   - Switch to **Karthik Nair**, open `Sahyadri Diagnostic Centre (Clinical Biochemistry)`, enter the call outcome, tick **Customer interaction completed**, and set the next follow-up to **In 7 days**.
   - Click **+3 Days** then **+1 Day** in the top Demo Simulator bar: verify `Bengaluru Cancer Care Centre (Radiation Oncology)` escalates to Manager **Siddharth Kulkarni**, while Karthik's control case stays `On schedule`.
   - Open **Overview**, click **Overdue / stalled deals** to drill down to the exact escalated record, and expand **View model evaluation** to inspect held-out Brier score, ROC-AUC, and calibration bins.

For a separate outcome verification, choose an assigned opportunity as the sales manager, select **Closed (Won)** and submit a fictional purchase order reference. Reload the workspace and find the record under **Closed**. The current owner slot is released and the manager's analytics still credit the representative at closure.

[Verified close-won screen with fictional data](demo-close-won.png)
