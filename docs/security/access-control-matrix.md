# Access control matrix

## Legend

`R` read; `C` create/invite; `U` update; `D` delete/revoke; `X` privileged audited action. “Proposed” roles/capabilities are not currently provisioned. Default deny applies; resource and client scope still apply even where a cell grants access.

| Capability/resource | Head of Agency (proposed) | Developer (proposed) | Agency Member (proposed) | Finance Operator (open) | Finance Reviewer (open) | Finance Admin (open) |
|---|---:|---:|---:|---:|---:|---:|
| Studio overview/client portfolio | R/U | R, technical support | R/U | - unless separately granted | - unless separately granted | - unless separately granted |
| Creative workflow and publishing | R/C/U/X | R/C/U per assigned membership | R/C/U per ordinary workflow | - | - | - |
| Review and approval | R/C/X | R/C per assigned workflow | R/C/X per assignment | - | - | - |
| Performance/reports | R/C/U/X | R per operational role | R/C/U by reporting permission | - | - | - |
| Assets/document archive | R/C/U/archive | R/C/U for support scope | R/C/U | Evidence scope only if granted | Evidence scope only if granted | Evidence scope only if granted |
| Read member list | R | - | limited directory only | - | - | - |
| Invite/resend/revoke member | C/U/D | - | - | - | - | - |
| Change role/deactivate/reactivate | X | - | - | - | - | - |
| Workspace settings | R/U/X | technical settings only | - | - | - | - |
| Integrations/technical settings | scoped X | X with approved integration permission | - | - | - | - |
| Read finance transactions/journals | - by default | - | - | R | R | R |
| Create/edit finance draft | - | - | - | C/U draft only | - or draft review | C/U draft only if assigned |
| Approve/post journal | - | - | - | - | X approve/post under separation policy | X only if separately approved |
| Reverse posted journal | - | - | - | - | X with reason | X with reason/approval |
| Close/reopen period | - | - | - | - | X close | X close/reopen with extra audit |
| View financial reports | - | - | - | R | R | R |
| Manage accounts/categories | - | - | - | - | - | X |
| Audit log | operational scope | technical scope | own/action-limited | finance scope | finance scope | finance scope |

This earlier proposed-role matrix is not the Phase 1 product policy. Phase 1 maps `owner/admin/member` to explicit finance capabilities: Owner has an override; Admin and Member require finance grants. See [phase-1-permission-matrix.md](./phase-1-permission-matrix.md). Finance grants, creator/approver separation and break-glass controls still require staging validation before rollout.

## Current implementation comparison

The source migrations define `owner/admin/member`. `can_manage_agency_members()` grants the owner or the member designated by `agency_settings.access_manager_member_id`; the `admin` label alone is not sufficient. Existing operational RLS policies grant broad routine access to active members. The source policies previously allowed active-member invoice/payment reads; the local Phase 1 migration replaces those reads with explicit finance capabilities, but it has not been executed. Therefore this repository change is not evidence of a deployed finance boundary. See [phase-1-permission-matrix.md](./phase-1-permission-matrix.md) for the mapped Member/Admin/Owner policy and limitations.

## Finance action permissions (proposed keys)

| Permission | Operator | Reviewer | Finance Admin |
|---|---:|---:|---:|
| `finance.read` | yes | yes | yes |
| `finance.transaction.draft.write` | yes | no/limited | yes |
| `finance.journal.approve` | no | yes | optional, avoid self-approval |
| `finance.journal.post` | no | yes after approval | optional by explicit policy |
| `finance.journal.reverse` | no | yes with reason, possibly second approver | yes with audit |
| `finance.period.close` | no | yes if designated controller | yes if designated |
| `finance.period.reopen` | no | no | separate elevated capability |
| `finance.report.read` | yes | yes | yes |
| `finance.account.manage` | no | no | yes |
| `finance.category.manage` | no | no | yes |

Do not assign these keys to any named person until finance authority is approved. Implement as permission grants, not `if user.name === ...` or hardcoded email checks.
