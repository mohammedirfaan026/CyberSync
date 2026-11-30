# PharmaLead AI workspace redesign

The interface uses three entry points in the existing Next.js and FastAPI application. The manager and company views use staff authentication. The customer portal has a separate navigation and a restricted public status endpoint.

## Implementation plan and delivery

1. Build the shared navy and teal design system around the manager dashboard. Connect the KPI cards, acquisition trend, status distribution, conversion funnel and team performance to existing API records.
2. Route dashboard actions into the existing workflows. Move lead search, filters and pagination to the server. Keep evidence and qualification attached to the same lead and opportunity. Add a live approval queue and a follow-up schedule.
3. Give administrators and operations a company view. Connect organization editing, representative capacity and territory coverage, workspace role changes, and customer portfolio publishing to auditable tenant-scoped commands. Link spreadsheet upload to the existing import workflow.
4. Connect the customer inquiry form to the tenant's published portfolio. Return a private code at submission and recognize it on the separate tracking page. The response exposes a receipt reference, submission time and status. The database holds only the code digest.
5. Verify the normal UI entry points using a local seeded workspace, then run the API suite against SQLite and a restricted PostgreSQL test role.

## Entry points

| Experience | Where to open it |
|---|---|
| Manager | Open `/` and sign in as a sales manager. Use **Lead management**, **AI lead assignment**, **Follow-ups** and **Approval centre** for live work queues. |
| Company administration | Sign in as a workspace administrator. **Company directory** covers organizations, product visibility, territory coverage and workspace roles. **Sales representatives** manages capacity and availability. |
| Company leadership | Sign in as executive leadership to view **Company overview** and **Analytics & reports**. |
| Customer | Open `/inquiry` to submit, then open `/inquiry/track` with the private code. |

For PostgreSQL deployments, apply `003_public_inquiry_receipts.sql` with the repository migration runner before starting the updated API. Ensure the restricted runtime role has `SELECT` and `INSERT` on `public_inquiry_receipts` and remains subject to its tenant policy. Set `NEXT_PUBLIC_INQUIRY_FORM_KEY` to an active key for the intended tenant before building the web app. Optionally set `NEXT_PUBLIC_COMPANY_SUPPORT_EMAIL` to the company's actual support address. The local demo defaults to the seeded form key.

Product publishing changes which existing catalog products appear in the portal. The qualification taxonomy remains configured in the existing application. Approval Centre opens the underlying lead or routing decision. Rejecting a routing plan closes that preview and records the reason while the opportunities stay available for a later assignment.

## Verification

The production Next.js build and all 29 API tests passed. PostgreSQL was tested with a restricted runtime role. A browser smoke test exercised the dashboard, lead filters and pagination, approval and rejection, company portfolio publishing, and customer submission and tracking. Responsive navigation and page width were checked on a 390-pixel viewport.

The previews show a disposable demo workspace with fictional records. [Manager dashboard](ui-previews/dashboard.png) · [Company directory](ui-previews/company.png) · [Customer portal](ui-previews/portal.png) · [Mobile dashboard](ui-previews/mobile.png)
