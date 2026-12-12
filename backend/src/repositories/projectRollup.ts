import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import { TERMINAL_TICKET_STATUSES } from '../services/ticketVocab';

type Scope = { projectId: number } | { parentId: number };
export type RollupFilter = 'all' | 'waiting' | 'overdue' | 'unplanned' | 'done' | 'open';
const pageSize = 25;

interface Summary {
  total: number;
  done: number;
  waiting: number;
  overdue: number;
  unplanned: number;
  checklistTotal: number;
  checklistDone: number;
  filteredTotal: number;
}

interface TicketRow {
  id: number;
  ticketNumber: string;
  title: string;
  status: string;
  priority: string;
  assignee: string | null;
  projectId: number | null;
  parentId: number | null;
  dueAt: Date | null;
  checklistDone: number;
  checklistTotal: number;
  noteCount: number;
  lastNoteAt: Date | null;
  nextText: string | null;
  nextDueAt: Date | null;
  overdue: boolean;
  done: boolean;
}

const predicates: Record<RollupFilter, Prisma.Sql> = {
  all: Prisma.sql`TRUE`,
  waiting: Prisma.sql`waiting`,
  overdue: Prisma.sql`overdue`,
  unplanned: Prisma.sql`unplanned`,
  done: Prisma.sql`done`,
  open: Prisma.sql`NOT done`,
};

/**
 * One PostgreSQL statement keeps totals, deadlines and the selected page on the
 * same snapshot. Tickets can have a single level of children. UNION counts a
 * child linked both directly and through a parent only once, without changing
 * its own project, contract or SLA. A parent view includes only its children.
 */
export async function getProjectRollup(scope: Scope, page = 1, filter: RollupFilter = 'all') {
  const subject = 'projectId' in scope
    ? Prisma.sql`SELECT id, name FROM projects WHERE id = ${scope.projectId}`
    : Prisma.sql`
        SELECT id, '#' || COALESCE(ticket_number, id::text) || ' ' || title AS name
        FROM tickets WHERE id = ${scope.parentId} AND status <> 'Deleted' AND merged_into_id IS NULL
      `;
  const candidateIds = 'projectId' in scope
    ? Prisma.sql`
        SELECT t.id FROM tickets t JOIN subject s ON t.project_id = s.id
        UNION
        SELECT c.id FROM tickets c JOIN tickets p ON p.id = c.parent_id
        JOIN subject s ON p.project_id = s.id
        WHERE p.status <> 'Deleted' AND p.merged_into_id IS NULL
      `
    : Prisma.sql`SELECT t.id FROM tickets t JOIN subject s ON t.parent_id = s.id`;

  // Carry only IDs and metrics through the full aggregation. Fetch ticket
  // details, note metadata and the next incomplete task for the page alone.
  const order = Prisma.sql`p.done, p.overdue DESC, p.waiting DESC, p.target NULLS LAST, p.id`;
  const rows = await prisma.$queryRaw<Array<{ name: string; summary: Summary } & (TicketRow | { id: null })>>`
    WITH subject AS (${subject}), candidates AS (${candidateIds}),
    facts AS (
      SELECT t.id, t.status IN (${Prisma.join([...TERMINAL_TICKET_STATUSES])}) AS done,
             t.status = 'Waiting' AS waiting,
             COALESCE(t.due_at, t.resolution_due_at) AS due,
             c.item_count, c.checked, c.next_due
      FROM candidates JOIN tickets t ON t.id = candidates.id
      CROSS JOIN LATERAL (
        SELECT COUNT(*)::int AS item_count, (COUNT(*) FILTER (WHERE done))::int AS checked,
               MIN(due_at) FILTER (WHERE NOT done) AS next_due
        FROM checklist_items WHERE ticket_id = t.id
      ) c
      WHERE t.status <> 'Deleted' AND t.merged_into_id IS NULL
    ), scored AS (
      SELECT *, LEAST(due, next_due) AS target,
             NOT done AND COALESCE(LEAST(due, next_due) < (now() AT TIME ZONE 'UTC'), FALSE) AS overdue,
             NOT done AND item_count = 0 AS unplanned
      FROM facts
    ), totals AS (
      SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE done) AS done,
             COUNT(*) FILTER (WHERE waiting) AS waiting,
             COUNT(*) FILTER (WHERE overdue) AS overdue,
             COUNT(*) FILTER (WHERE unplanned) AS unplanned,
             COALESCE(SUM(item_count), 0) AS "checklistTotal",
             COALESCE(SUM(checked), 0) AS "checklistDone",
             COUNT(*) FILTER (WHERE ${predicates[filter]}) AS "filteredTotal"
      FROM scored
    ), selected AS (
      SELECT * FROM scored p WHERE ${predicates[filter]}
      ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ), evidence AS (
      SELECT n.ticket_id, COUNT(*)::int AS note_count, MAX(n.created_at) AS last_note
      FROM notes n JOIN selected p ON n.ticket_id = p.id
      WHERE n.note_type = 'note' GROUP BY n.ticket_id
    )
    SELECT s.name, row_to_json(totals) AS summary, p.id,
           COALESCE(t.ticket_number, t.id::text) AS "ticketNumber", t.title, t.status,
           COALESCE(t.priority, '') AS priority, t.assignee,
           t.project_id AS "projectId", t.parent_id AS "parentId", p.due AS "dueAt",
           p.checked AS "checklistDone", p.item_count AS "checklistTotal",
           COALESCE(e.note_count, 0) AS "noteCount", e.last_note AS "lastNoteAt",
           task.text AS "nextText", task.due_at AS "nextDueAt", p.overdue, p.done
    FROM subject s CROSS JOIN totals
    LEFT JOIN selected p ON TRUE
    LEFT JOIN tickets t ON t.id = p.id
    LEFT JOIN evidence e ON e.ticket_id = p.id
    LEFT JOIN LATERAL (
      SELECT text, due_at FROM checklist_items
      WHERE ticket_id = p.id AND NOT done
      ORDER BY due_at NULLS LAST, sort_order, id LIMIT 1
    ) task ON TRUE
    ORDER BY ${order}
  `;

  // No subject returns zero rows. An empty page still returns its totals.
  if (!rows.length) return null;
  const items = rows.flatMap((row) => {
    if (row.id === null) return [];
    const { name, summary, nextText, nextDueAt, ...ticket } = row;
    return [{ ...ticket, nextItem: nextText === null ? null : { text: nextText, dueAt: nextDueAt } }];
  });
  return { name: rows[0].name, ...rows[0].summary, page, pageSize, items };
}
