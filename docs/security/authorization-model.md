# Authorization model

## Verified current model

The current schema uses `agency_members.role` values `owner`, `admin`, and `member`; active membership ID is expected to equal `auth.uid()`. Migration SQL prevents non-owners from assigning/removing owner status and protects the last active owner. The current `can_manage_agency_members()` returns true for an active owner or the member designated by `agency_settings.access_manager_member_id`; an `admin` role alone is not sufficient. Source has no invitation or member-management screen/actions; settings actions currently save agency settings, billing profile and task notification preferences.

The proposed roles in the product brief do not map 1:1 to those current roles. Do not hardcode named people in authorization code or use display labels as permission checks.

## Target model

Separate identity, membership, role and permission:

`auth.users.id → user_profiles → workspace_memberships → membership_role_assignments → workspace_roles → workspace_role_permissions → permissions`.

RLS and server authorization check a permission key against the caller's active membership and workspace. Role is a manageable bundle; permission is the actual decision. Client scope can further narrow access where the agency explicitly needs client-level separation. Role grants and removals go through server-side validated RPC/action, append an audit event and prevent self-elevation. UI hiding is convenience only.

### Proposed role mapping (requires owner approval)

| Product role | Suggested capability bundle | Explicit non-grants |
|---|---|---|
| `HEAD_OF_AGENCY` | Studio/client/creative/report access; `members.invite`, `members.manage`, `settings.manage`, operational report access | No finance permission by title alone; cannot remove/demote final workspace owner without ownership transfer flow |
| `DEVELOPER` | Normal operational membership plus `integrations.manage`, technical diagnostics/docs access and maintenance capability where needed | Not workspace owner; no member-role changes, owner transfer, finance read/post/close or RLS bypass by title |
| `AGENCY_MEMBER` | Studio overview, client portfolio, creative workflow, reviews, publishing, performance, reports, assets and archive under ordinary workspace policy | No member administration, auth administration, workspace configuration or finance permissions by default |
| Finance capability bundles | See separate matrix in `access-control-matrix.md` | Not assigned until finance authority is approved |

Suggested permission keys: `studio.read`, `clients.read/write`, `content.read/write`, `approval.request/review`, `publishing.manage`, `performance.read/write`, `reports.read/write/finalize`, `assets.read/write`, `documents.read/write`, `members.read/invite/manage`, `settings.read/manage`, `integrations.read/manage`, plus finance-specific capabilities. Keep permission catalog scoped and stable; avoid a generic `admin=true` shortcut.

## Team & Members screen contract

Path: `Studio Settings → Team & Members`.

- Overview: name, email, effective application role, account/invitation state, invited/joined date, last active if a reliable and privacy-reviewed timestamp is available. Do not infer “last active” from unsafe session metadata.
- Invite: validate normalized email, uniqueness within workspace, approved role and inviter grant. Create pending invitation first, then call Auth admin invite from server; if provider call fails, retain a retryable/error state with no active membership. Use rate limit/cooldown and idempotency.
- Change role: server re-checks inviter permission and cannot self-elevate; prevent assignment of roles the actor cannot grant. Record old/new role, actor, target, reason and timestamp. Existing sessions must use database-current grants or a documented short refresh window.
- Deactivate/reactivate: transition status through server operation; disable membership access immediately, disable Auth user/revoke sessions where supported, retain authored content/approval history and append audit event. Never delete the identity or historical rows as a shortcut.
- Invite list: pending, accepted, expired, revoked. Resend invalidates previous link and sets a new expiry. Revoke is terminal for that invite. A resend does not activate membership.
- Last owner protection: never permit removal/deactivation/demotion of the last active owner. Owner transfer requires explicit confirmation, audited action and transactional invariant.

```mermaid
sequenceDiagram
  actor Head as Authorized member manager
  participant UI as Team & Members
  participant Server as Server action
  participant DB as Membership / audit DB
  participant Auth as Supabase Auth Admin
  Head->>UI: Submit name, email and allowed role
  UI->>Server: Invite request + CSRF/session context
  Server->>DB: Verify active permission, unique invite, role grant and rate limit
  Server->>DB: Insert pending invite + audit intent
  Server->>Auth: inviteUserByEmail (server secret only)
  Auth-->>Server: Provider result
  Server->>DB: Record provider ref/status or retryable failure
  Server-->>UI: Generic success/failure response
```

```mermaid
sequenceDiagram
  actor Head as Authorized member manager
  participant Server as Server action
  participant DB as Membership / audit DB
  Head->>Server: Change role for target membership
  Server->>DB: Lock actor and target; check permission, scope, self-elevation and owner invariant
  DB->>DB: Update role assignment and append before/after audit event atomically
  DB-->>Server: Result
  Server-->>Head: Updated membership
```

```mermaid
sequenceDiagram
  actor Head as Authorized member manager
  participant Server as Server action
  participant DB as Membership / audit DB
  participant Auth as Supabase Auth Admin
  Head->>Server: Deactivate member
  Server->>DB: Check authority and last-owner invariant
  Server->>DB: Mark membership suspended/deactivated; append audit event
  Server->>Auth: Ban user / revoke sessions where supported
  Auth-->>Server: Result recorded for follow-up
  Note over DB: RLS denies access immediately from current membership state
```

## Authorization request flow

```mermaid
flowchart TD
  A[Request] --> B[Validate Supabase session on server]
  B -->|No valid user| C[401 / login]
  B --> D[Resolve active workspace membership]
  D -->|Absent, suspended or deactivated| E[403 / no workspace]
  D --> F[Check requested permission and client scope]
  F -->|Denied| G[403 + security event]
  F --> H[Server action or query]
  H --> I[Database RLS repeats membership and permission check]
  I -->|Denied| G
  I --> J[Return minimum authorized result]
```

Every server action, API route, worker operation and database query must enforce authorization at its own trust boundary. `proxy.ts` path matching and navigation visibility are defense-in-depth only. Do not rely solely on stale JWT `user_metadata`/role claims. Privileged Auth Admin requests use a server-only client and are never callable directly from browser code.

## Open mapping

On 2026-11-08, the requester explicitly approved multiple workspace owners and approved Imam Gunawan and Ananda Abiyyu Saqib for the existing `owner` role. The guarded database assignment is documented in `../database/approved-owner-role-assignment.sql` and remains pending execution by an authorized Supabase operator. This conflicts with the current single-owner guard; do not treat either policy as deployed or change the invariant without an explicit resolution. This approval does not grant separate finance capabilities. Other roster provisioning and developer capability decisions remain open.

## Phase 1 local hardening

The local, unexecuted Phase 1 migration maps archive/restore to an active owner or an active admin with the separate `operational.archive.manage` grant. Only an active Owner can grant or revoke it, and both operations require a reason and produce an audit event. `can_manage_agency_members()` does not imply archive capability. The local workspace-access migration permits multiple active Owners while retaining last-active-Owner protection and Owner-only Admin assignment. Phase 1 denies authenticated hard delete on listed operational and finance tables, restricts invoice/payment/document/PDF access to explicit finance capabilities, and adds operation audit events. Owners receive explicit finance override; admin/member finance access remains grant-based. See [phase-1-permission-matrix.md](./phase-1-permission-matrix.md) for action-level detail and rollout caveats.

The local Finance schema remains incomplete: checked-in migrations do not define `finance_permission_grants` or `finance_report_export_logs`. Phase 1 accesses these optional objects only through existence checks and dynamic SQL; it does not create replacement tables. The migration chain is not validated for rollout until the missing Finance schema dependencies are reconciled.

## Permission-aware navigation implementation

The sidebar configuration is centralized in `src/lib/workspace-navigation.ts`. Finance entries use the existing `finance.*` grant identifiers, and Leader Hub visibility uses the existing `leader_access` assignment. The navigation access endpoint returns user-scoped, non-cacheable data; unresolved or unavailable access fails closed for those menu groups. Saved and recent-page shortcuts are filtered using the same visible routes.

Finance and Leader Hub pages and API operations retain their existing server-side checks. Invoice read pages require `finance.read` through the shared finance page-access helper. Invoice create, edit, issue, cancel, payment, revision, and export controls and server actions use the corresponding existing `finance.transaction.*` and `finance.report.export` capabilities specified by the local Phase 1 permission matrix; no new permission identifiers are introduced. This repository does not currently define a workspace feature-entitlement catalog, so feature-restricted navigation remains hidden unless a supported feature source explicitly enables it. This implementation does not modify database schemas or RLS policies; the local Phase 1 migration remains unexecuted and must be reconciled before rollout.
