import Fastify from 'fastify';
import { projectRoutes } from './projects';
import { getProjectRollup } from '../repositories/projectRollup';
import { isPublic } from '../middleware/publicPaths';

jest.mock('../repositories/projectRollup', () => ({ getProjectRollup: jest.fn() }));
jest.mock('../repositories/projectRepository', () => ({ listProjects: jest.fn(), listContracts: jest.fn() }));
jest.mock('../middleware/auth', () => ({ requireRole: () => async () => {} }));

describe('project rollup routes', () => {
  const app = Fastify();
  beforeAll(async () => { await app.register(projectRoutes); });
  afterAll(async () => { await app.close(); });
  beforeEach(() => jest.clearAllMocks());

  it('reads the chosen scope and keeps both routes off the public allowlist', async () => {
    const body = { total: 8, filteredTotal: 2, items: [] };
    (getProjectRollup as jest.Mock).mockResolvedValue(body);
    for (const [url, scope] of [
      ['/projects/7/rollup', { projectId: 7 }],
      ['/tickets/9/rollup', { parentId: 9 }],
    ] as const) {
      expect(isPublic(url, 'GET')).toBe(false);
      const response = await app.inject({ method: 'GET', url: url + '?page=2&filter=unplanned' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(body);
      expect(getProjectRollup).toHaveBeenLastCalledWith(scope, 2, 'unplanned');
    }
  });

  it.each(['0/rollup', '2147483648/rollup', '1/rollup?filter=missing', '1/rollup?page=1.5',
    '1/rollup?page=0', '1/rollup?filter=open&filter=done', '1/rollup?parentId=3'])(
    'rejects invalid parameters on %s before reading', async (suffix) => {
      const result = await app.inject({ method: 'GET', url: '/projects/' + suffix });
      expect(result.statusCode).toBe(400);
      expect(getProjectRollup).not.toHaveBeenCalled();
    },
  );

  it('distinguishes a missing subject from an empty rollup', async () => {
    jest.mocked(getProjectRollup).mockResolvedValueOnce(null);
    const result = await app.inject({ method: 'GET', url: '/tickets/4/rollup' });
    expect(result.statusCode).toBe(404);
  });
});
