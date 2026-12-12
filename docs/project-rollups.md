# Project dashboards

Open **Operations → Projects** in the staff app. Choose a project to review its work, members and contract. For an initiative that spans projects, open the parent ticket and select **View child rollup**. Neither action changes a ticket's project, contract or SLA.

## What counts

- A project includes tickets assigned to it and children of its assigned tickets. Each ticket counts once in that dashboard. A child can appear on its own project's dashboard and its parent's dashboard, so adding different project totals can double-count work.
- A parent rollup includes its immediate children only. The parent can have no project. Adding a daily check-in as a child changes the totals, even if yesterday's tasks haven't changed.
- Both views omit deleted and merged tickets. Archived projects remain available for review.
- Ticket completion is resolved plus closed tickets divided by all tickets. Custom external statuses stay open unless mapped to those states.
- Checklist completion is checked items divided by all items, including items on completed tickets. A ticket with no items adds zero to both counts. With no denominator the percentage is unavailable. An open ticket without a checklist appears under unplanned work.
- Waiting uses the ticket status. Overdue includes open tickets past a manual due date (or the resolution target when no manual date exists) and open tickets with any overdue unchecked item. Counts can overlap.
- The next item is the earliest dated unfinished step, followed by undated steps in checklist order. Open a ticket to inspect the underlying notes and acceptance evidence. A note count alone cannot prove acceptance.

## Read API

Use an authenticated staff account. Use local numeric IDs, which can differ from the displayed ticket number.

| Scope | REST | MCP |
| --- | --- | --- |
| Project | GET /projects/8/rollup | get_project_rollup with projectId 8 |
| Parent ticket | GET /tickets/42/rollup | get_project_rollup with parentId 42 |

Supply exactly one scope. Both interfaces accept an optional positive page number (default 1) and filter (all, open, done, waiting, overdue or unplanned). Each response includes the full counts, filteredTotal and a 25-ticket detail page. Filters and pagination leave the denominators unchanged. A missing project or unavailable parent returns HTTP 404 or an MCP tool error.

## Acceptance example

With two children, one resolved with no checklist and one waiting with three of four steps done, ticket progress is 50% and checklist progress is 75%. Filtering to waiting shows one ticket and preserves both percentages. Complete the last step and refresh. Checklist progress becomes 100% while ticket progress stays at 50% until the waiting ticket is resolved or closed.
