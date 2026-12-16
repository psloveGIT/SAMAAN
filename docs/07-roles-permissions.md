# 07 — Roles & Permissions (v6.2)

Roles are assigned **per project** (a user approved by the Owner may hold memberships in multiple projects with different roles).

| Permission                                                                                    | owner | supply_manager مدیر تأمین | supervisor سرپرست | specialist کارشناس | storekeeper انباردار | worker کارگر | viewer |
| --------------------------------------------------------------------------------------------- | ----- | ------------------------- | ----------------- | ------------------ | -------------------- | ------------ | ------ |
| View operational data                                                                         | ✓     | ✓                         | ✓                 | ✓                  | ✓                    | ✓            | ✓      |
| Field drafts (guard pre-entry, arrival draft, temp entry, count, location move, photo, label) | ✓     | ✓                         | ✓                 | ✓                  | ✓                    | ✓            | —      |
| Create/edit any document draft                                                                | ✓     | ✓                         | ✓                 | ✓                  | ✓                    | —            | —      |
| Post documents (incl. MIV issues)                                                             | ✓     | ✓                         | ✓                 | ✓                  | ✓                    | —            | —      |
| Approve stock count / storage-class & spare overrides                                         | ✓     | ✓                         | ✓                 | —                  | —                    | —            | —      |
| Reverse posted documents                                                                      | ✓     | ✓                         | ✓                 | —                  | —                    | —            | —      |
| Master data (parties, locations, materials)                                                   | ✓     | ✓                         | ✓                 | ✓                  | —                    | —            | —      |
| View liquidity                                                                                | ✓     | ✓                         | ✓                 | ✓                  | —                    | —            | —      |
| Edit liquidity                                                                                | ✓     | ✓                         | ✓                 | ✓                  | —                    | —            | —      |
| Purchase request & MR: create                                                                 | ✓     | ✓                         | ✓                 | ✓                  | ✓                    | —            | —      |
| Legacy import stage & review                                                                  | ✓     | ✓                         | ✓                 | —                  | —                    | —            | —      |
| Legacy import commit                                                                          | ✓     | ✓                         | —                 | —                  | —                    | —            | —      |
| Form templates & signers                                                                      | ✓     | ✓                         | ✓                 | —                  | —                    | —            | —      |
| Export Excel / print forms                                                                    | ✓     | ✓                         | ✓                 | ✓                  | ✓                    | labels only  | —      |
| Approve membership requests                                                                   | all   | below own                 | worker, viewer    | —                  | —                    | —            | —      |
| Create invites                                                                                | all   | below own                 | worker, viewer    | —                  | —                    | —            | —      |
| Issue password reset codes                                                                    | ✓     | below own                 | worker, viewer    | —                  | —                    | —            | —      |
| Suspend members / change roles                                                                | ✓     | below own                 | —                 | —                  | —                    | —            | —      |
| Grant multi-session permission (`allow_multi_session`)                                        | ✓     | —                         | —                 | —                  | —                    | —            | —      |
| Projects, archive read-only, feature flags, registration mode, backups                        | ✓     | —                         | —                 | —                  | —                    | —            | —      |

## Hard Authorization Rules

- **Zero Role Escalation:** Nobody can grant, approve, or modify a role equal to or above their own.
- **Single Owner:** Created strictly via server CLI (`pnpm samaan:create-owner`), never through public UI.
- **Self-Requestable Roles:** `supervisor`, `specialist`, `storekeeper`, `worker`, `viewer` (never `owner` or `supply_manager`).
- **Customizable Per Project:** Stored as project permission data; defaults apply automatically on new projects.
