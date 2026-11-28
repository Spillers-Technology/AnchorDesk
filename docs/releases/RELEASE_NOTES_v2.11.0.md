# AnchorDesk 2.11.0 — Project Bearings (minor)

Open a ticket and see the description as it was meant to read, alongside the
project, contract, and deadlines that apply to the work.

## Tickets and projects

- Ticket descriptions render Markdown, including headings, lists, tables,
  links, and fenced code. Rich HTML descriptions still render.
- In **Admin → Projects & contracts**, create a project, select its contract,
  and add the technicians who work on it. A technician can belong to multiple
  projects. Use the project filter on the board or save it as part of a view.
- Tickets inherit the assigned project's contract, including its service
  expectations and response and resolution targets. The SLA clock starts when
  the ticket was created. Moving the ticket to another project recalculates
  the target from that original start time.
- MCP can list projects, filter tickets by project, and set or clear a ticket's
  project.

## Device inventory

The Devices view lists devices with their provider references and linked tickets.
NetViz 1.2 owns site topology, probe enrollment, and company assignments.
AnchorDesk keeps inventory, ticket links, and RMM run and schedule actions on the
same device record.

Set `NETVIZ_URL` and `NETVIZ_INVENTORY_KEY` on AnchorDesk to enable the pull.
Use **Admin → Probes** to check the sync or run it immediately. Existing probes
can continue reporting directly as scanners are moved individually to NetViz.

## Upgrade

Migrations `2_project_contracts` and `3_netviz_inventory` apply on upgrade.
Take a database backup before upgrading. The upgrade check from 2.10.0 preserved
existing devices, direct probe credentials, and ticket links. The
[provider guide](../providers.md#netviz-inventory) covers the NetViz cutover.
