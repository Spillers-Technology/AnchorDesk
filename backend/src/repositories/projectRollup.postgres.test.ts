import { prisma } from '../db/prisma';
import { getProjectRollup } from './projectRollup';

const describePostgres = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;
const past = new Date('2001-01-02T03:00:00Z');
const future = new Date('2099-01-02T03:00:00Z');

describePostgres('project and parent rollups', () => {
  afterAll(() => prisma.$disconnect());

  it('reports the original eight-workstream check-in even without a project on the parent', async () => {
    const { id: parentId } = await prisma.ticket.create({
      data: { title: 'Initiative', ticketNumber: '63001', checklist: { create: { text: 'Parent only' } } },
    });
    const counts = [[6, 7], [4, 5], [3, 3], [0, 11], [0, 1], [0, 0], [0, 0], [0, 0]];
    for (const [index, [done, total]] of counts.entries()) {
      await prisma.ticket.create({ data: {
        parentId, title: `Workstream ${index}`, status: index < 2 ? 'Waiting' : 'New',
        checklist: { create: Array.from({ length: total }, (_, i) => ({ text: `Step ${i}`, done: i < done })) },
      } });
    }
    expect(await getProjectRollup({ parentId })).toMatchObject({
      name: '#63001 Initiative', total: 8, done: 0, waiting: 2, overdue: 0, unplanned: 3,
      checklistDone: 13, checklistTotal: 27, filteredTotal: 8,
    });
    const gaps = await getProjectRollup({ parentId }, 1, 'unplanned');
    expect(gaps?.filteredTotal).toBe(3);
    expect(gaps?.items.map((t) => t.title)).toEqual(['Workstream 5', 'Workstream 6', 'Workstream 7']);
  });

  it('deduplicates direct children, preserves project links and separates deadlines from completion', async () => {
    const { id: projectId } = await prisma.project.create({ data: { name: 'Rollup project' } });
    const other = await prisma.project.create({ data: { name: 'Other rollup project' } });
    const { id: parentId } = await prisma.ticket.create({ data: {
      title: 'Parent', projectId, resolutionDueAt: past, dueAt: future,
    } });
    const blocked = await prisma.ticket.create({ data: {
      title: 'Dependency', projectId, parentId, status: 'Waiting',
      checklist: { create: [{ text: 'Already checked', done: true, dueAt: past }] },
    } });
    const child = await prisma.ticket.create({ data: {
      title: 'Cross-project work', projectId: other.id, parentId,
      checklist: { create: [
        { text: 'Later', dueAt: future },
        { text: 'Tie', dueAt: past, sortOrder: 2 },
        { text: 'First', dueAt: past, sortOrder: 1 },
        { text: 'Undated' },
      ] },
      notes: { create: [
        { content: 'Do not disclose note text', author: 'Staff', createdAt: past },
        { content: 'Message', author: 'Sender', noteType: 'email' },
        { content: 'Hours', author: 'Staff', noteType: 'time_entry' },
      ] },
    } });
    const removed = await prisma.ticket.create({ data: { title: 'Removed', projectId, status: 'Deleted' } });
    await prisma.ticket.createMany({ data: [
      { title: 'Resolved', projectId, status: 'Resolved', dueAt: past },
      { title: 'Closed', parentId, status: 'Closed' },
      { title: 'Hidden', parentId: removed.id },
      { title: 'Deleted', parentId, status: 'Deleted' },
      { title: 'Merged', projectId, status: 'Closed', mergedIntoId: blocked.id },
      { title: 'Unrelated', projectId: other.id },
      { title: 'SLA', projectId, resolutionDueAt: past },
    ] });
    const result = await getProjectRollup({ projectId });
    expect(result).toMatchObject({
      total: 6, done: 2, waiting: 1, overdue: 2, unplanned: 2, checklistTotal: 5, checklistDone: 1,
    });
    expect(result?.items.map((t) => t.title)).toEqual([
      'Cross-project work', 'SLA', 'Dependency', 'Parent', 'Resolved', 'Closed',
    ]);
    expect(result?.items[0]).toMatchObject({
      id: child.id, projectId: other.id, noteCount: 1, lastNoteAt: past, nextItem: { text: 'First', dueAt: past },
      ticketNumber: String(child.id), overdue: true, dueAt: null,
    });
    expect(JSON.stringify(result)).not.toContain('Do not disclose');
    expect(result?.items[1].dueAt).toEqual(past);
    expect(result?.items[2]).toMatchObject({ id: blocked.id, nextItem: null, done: false, overdue: false });
    expect(result?.items[3]).toMatchObject({ id: parentId, overdue: false, dueAt: future });
    for (const [filter, count] of [['done', 2], ['open', 4], ['waiting', 1], ['overdue', 2]] as const) {
      const filtered = await getProjectRollup({ projectId }, 1, filter);
      expect(filtered).toMatchObject({ total: 6, filteredTotal: count, checklistTotal: 5 });
      expect(filtered?.items).toHaveLength(count);
    }
    expect(await getProjectRollup({ parentId: removed.id })).toBeNull();
    await prisma.checklistItem.updateMany({ where: { ticketId: child.id }, data: { done: true } });
    expect(await getProjectRollup({ projectId })).toMatchObject({ overdue: 1, checklistDone: 5 });
  });

  it('distinguishes missing, empty and archived scopes and preserves totals beyond the last page', async () => {
    const { id: projectId } = await prisma.project.create({ data: { name: 'Rollup paging', archived: true } });
    expect(await getProjectRollup({ projectId: -1 })).toBeNull();
    expect(await getProjectRollup({ projectId })).toMatchObject({
      total: 0, checklistTotal: 0, checklistDone: 0, items: [],
    });
    await prisma.ticket.createMany({ data: Array.from({ length: 26 }, (_, i) => ({ projectId, title: `Page ${i}` })) });
    const first = await getProjectRollup({ projectId });
    const second = await getProjectRollup({ projectId }, 2);
    expect(first?.items).toHaveLength(25);
    expect(second).toMatchObject({ total: 26, filteredTotal: 26, page: 2, pageSize: 25, items: [{ title: 'Page 25' }] });
    expect(await getProjectRollup({ projectId }, 3)).toMatchObject({ total: 26, filteredTotal: 26, items: [] });
    expect(await getProjectRollup({ projectId }, 1, 'waiting')).toMatchObject({ total: 26, filteredTotal: 0, items: [] });
  });
});
