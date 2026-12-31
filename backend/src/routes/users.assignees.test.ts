import Fastify from 'fastify';
import { listAssignable } from '../repositories/userRepository';
import { getPortal } from '../services/settingsService';
import { portalProfileAvatarUrl } from '../services/portalProfileAvatar';
import { userRoutes } from './users';

jest.mock('openid-client', () => ({}));
jest.mock('../repositories/userRepository', () => ({ listAssignable: jest.fn() }));
jest.mock('../services/settingsService', () => ({ getPortal: jest.fn() }));

const profile = { optedIn: true, avatarStorageKey: 'private/key.png', avatarContentType: 'image/png' };
const person = { id: 12, username: 'jo', displayName: 'Jo Rivera', role: 'technician' as const };

it.each(['named', 'anonymous'] as const)('limits photos to opted-in named profiles in %s mode', async technicianIdentity => {
  jest.mocked(getPortal).mockResolvedValue({
    enabled: true, technicianIdentity, ticketScope: 'own', allowAttachments: true, allowSelfSolve: true,
  });
  jest.mocked(listAssignable).mockResolvedValue([
    { ...person, portalProfile: profile },
    { ...person, id: 13, portalProfile: { ...profile, optedIn: false } },
    { ...person, id: 14, portalProfile: null },
    { ...person, id: 15, portalProfile: { ...profile, avatarContentType: null } },
    { ...person, id: 16, portalProfile: { ...profile, avatarStorageKey: null } },
  ]);
  const app = Fastify();
  app.register(userRoutes);
  try {
    const response = await app.inject({ method: 'GET', url: '/assignees' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([12, 13, 14, 15, 16].map(id => ({
      ...person, id,
      avatarUrl: id === person.id && technicianIdentity === 'named'
        ? portalProfileAvatarUrl(id, profile.avatarStorageKey) : null,
    })));
  } finally {
    await app.close();
  }
});
