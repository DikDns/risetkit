---
name: risetkit
description: Read and update your RisetKit research workspace (context, projects, artifacts, papers, references, SOTA matrix, Zotero sync, and advising notes) via the RisetKit CLI or MCP server.
---

# RisetKit Agent Bridge

RisetKit exposes a local typed CLI (`risetkit`) and a stdio MCP server (`risetkit-mcp`) backed by scoped API tokens (`rsk_…`) created in `/settings`.

## Configuration

Set environment variables or initialize `~/.config/risetkit/config.json`:

```bash
export RISETKIT_URL="http://localhost:3000"
export RISETKIT_TOKEN="rsk_<your_token>"

# Or persist locally (chmod 0600):
risetkit config init --url "http://localhost:3000" --token "rsk_<your_token>"
```

## Core Workflow

1. **Load concise workspace context before acting:**
   - CLI: `risetkit context` (defaults to Primary Focus) or `risetkit context --slug rainfall-forecast-ml`
   - MCP: `get_context`
2. **Record advising meeting recaps atomically & idempotently:**
   - CLI:
     ```bash
     risetkit advising add \
       --research rainfall-forecast-ml \
       --date 2026-10-14 \
       --title "Baseline feature ablation review" \
       --advisor "Dr. Lee" \
       --decision "Keep lag-6 precipitation window" \
       --actions-json '[{"title":"Run ablation with humidity deltas","dueDate":"2026-10-21"}]' \
       --client-request-id "meeting-2026-10-14-recap"
     ```
   - MCP: `add_advising_note` with `actionItems` and `clientRequestId`
   - Retrying with the same `clientRequestId` returns the existing note without duplicating action items.
3. **Sync deep Zotero subcollection trees (>5 subcollections):**
   - Web sync caps subcollection recursion at 5 collections to stay within serverless timeouts.
   - CLI fallback: `risetkit ref sync-zotero --collection <key> --paper <paperId> --recursive`
   - MCP equivalent: `sync_zotero_collection` with `recursive: true`
4. **Update SOTA cells safely:**
   - Read current `updatedAt` via `risetkit ref list --paper <paperId> --json` (or `list_paper_references`) and pass `--expected-updated-at` when patching SOTA fields (`risetkit ref sota-set` or `update_paper_reference`) to avoid overwriting concurrent web edits.

## Command & Tool Parity (29 Tools)

| Domain | CLI Commands | MCP Tools |
|---|---|---|
| Context | `risetkit context` | `get_context` |
| Research | `risetkit research list\|get\|create\|update\|upsert\|focus\|defer\|archive` | `list_researches`, `get_research`, `upsert_research`, `set_primary_focus` |
| Artifacts | `risetkit artifact list\|upsert\|delete` | `list_artifacts`, `upsert_artifact`, `delete_artifact` |
| Papers & SOTA | `risetkit paper list\|get\|create\|update\|upsert\|set-proposed-row\|update-sota-columns` | `list_papers`, `get_paper`, `upsert_paper`, `set_proposed_row`, `update_sota_columns` |
| References | `risetkit ref list\|search\|upsert\|merge\|link\|unlink\|update\|sota-set\|sync-zotero` | `list_paper_references`, `search_library_references`, `upsert_reference`, `merge_references`, `link_reference`, `unlink_reference`, `update_paper_reference` |
| Zotero | `risetkit zotero collections\|sync\|push` | `list_zotero_collections`, `sync_zotero_collection`, `push_reference_to_zotero` |
| Advising & Actions | `risetkit advising list\|add\|update`, `risetkit action list\|add\|status\|done` | `list_advising_notes`, `add_advising_note`, `update_advising_note`, `list_open_actions`, `add_action_item`, `update_action_status` |

## Web-Only Guardrails

API tokens cannot call destructive or security-sensitive procedures (`research.delete`, `paper.delete`, `reference.delete`, `advising.deleteNote`, `advising.deleteAction`, `zotero.trashRemoteItem`, `security.*`, `auth.changePassword`, `zotero.connect|replaceKey|disconnect`). Use the RisetKit web UI for those operations.
