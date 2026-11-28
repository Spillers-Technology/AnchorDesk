import { prisma } from '../db/prisma';
import { saveContract, saveProject } from './projectRepository';
import { create, getById, listPaged, update } from './ticketRepository';

const describePostgres = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;

describePostgres('project contracts', () => {
  afterAll(() => prisma.$disconnect());

  it('assigns technicians across projects and retargets the same ticket clock', async () => {
    const tech = await prisma.user.create({ data: { username: 'project-tech' } });
    const company = await prisma.company.create({ data: { name: 'Project contract test' } });
    const fallback = await prisma.slaPolicy.create({
      data: { name: 'Fallback', companyId: company.id, responseMinutes: 60, resolutionMinutes: 480 },
    });
    const contract = await saveContract(null, {
      name: 'Project care',
      expectations: 'Contact shipping before maintenance.',
      sla: { responseMinutes: 20, resolutionMinutes: 120 },
    }, 'test');
    const members = { archived: false, memberIds: [tech.id] };
    const migration = await saveProject(null, { name: 'Migration', contractId: contract.id, ...members }, 'test');
    const audit = await saveProject(null, { name: 'Audit', contractId: null, ...members }, 'test');
    expect(await prisma.projectMember.count({ where: { userId: tech.id } })).toBe(2);

    const description = '## Checklist\n\n- Run `<health-check>`\n\n```html\n<x-device>ok</x-device>\n```';
    const ticket = await create({ title: 'Cut over', companyId: company.id, projectId: migration.id, description, ticketNumber: '61001' }, 'test');
    expect(ticket.contractId).toBe(contract.id);
    expect(ticket.description).toBe(description);
    expect(ticket.responseDueAt?.getTime()).toBe(ticket.createdAt.getTime() + 20 * 60_000);
    expect((await getById(ticket.id))?.contract?.expectations).toBe('Contact shipping before maintenance.');
    expect((await listPaged({ projectId: migration.id })).items.map((item) => item.id)).toEqual([ticket.id]);
    expect((await listPaged({ projectId: audit.id })).total).toBe(0);

    const ordinary = await create({ title: 'Regular ticket', companyId: company.id, ticketNumber: '61002' }, 'test');
    expect(ordinary.slaPolicyId).toBe(fallback.id);
    const moved = await update(ticket.id, { projectId: audit.id }, 'test');
    expect(moved?.contractId).toBeNull();
    expect(moved?.slaPolicyId).toBe(fallback.id);
    expect(moved?.responseDueAt?.getTime()).toBe(ticket.createdAt.getTime() + 60 * 60_000);
    expect(await prisma.ticketSlaSnapshot.count({ where: { ticketId: ticket.id } })).toBe(2);

    await saveProject(migration.id, { name: 'Migration', contractId: contract.id, ...members, archived: true }, 'test');
    await expect(update(ticket.id, { projectId: migration.id }, 'test')).rejects.toThrow('Choose an active project');
    expect((await getById(ticket.id))?.projectId).toBe(audit.id);
  });
});
