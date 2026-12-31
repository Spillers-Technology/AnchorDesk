import { EventEmitter } from 'node:events';
import type { Mailbox } from '@prisma/client';
import { ImapFlow } from 'imapflow';
import { recordPoll } from '../repositories/mailboxRepository';
import { pollMailbox } from './imapService';

jest.mock('imapflow', () => ({ ImapFlow: jest.fn() }));
jest.mock('mailparser', () => ({}));
jest.mock('../repositories/mailboxRepository', () => ({
  password: () => 'fixture', recordPoll: jest.fn(),
}));

const mailbox = { id: 7, name: 'Support', lastUid: 45, folder: 'INBOX' } as Mailbox;

function createClient() {
  const release = jest.fn();
  const client = Object.assign(new EventEmitter(), {
    connect: jest.fn(async () => {}),
    getMailboxLock: jest.fn(async () => ({ release })),
    fetch: async function* () { yield { uid: 45 }; },
    logout: jest.fn(async () => {}),
    close: jest.fn(),
  });
  jest.mocked(ImapFlow).mockImplementationOnce(() => client as unknown as ImapFlow);
  return { client, release };
}

beforeEach(() => { jest.clearAllMocks(); });

it('handles a disconnect event even if logout resolves and another error arrives after teardown', async () => {
  const { client, release } = createClient();
  client.logout.mockImplementationOnce(async () => {
    client.emit('error', Object.assign(new Error('Connection lost'), { code: 'NoConnection' }));
  });
  expect((await pollMailbox(mailbox)).error).toBe('Connection lost [NoConnection]');
  expect(release).toHaveBeenCalledTimes(1);
  expect(recordPoll).toHaveBeenCalledWith(7, undefined, 'Connection lost [NoConnection]');
  expect(client.close).toHaveBeenCalled();
  expect(() => client.emit('error', new Error('Socket closed'))).not.toThrow();
  expect(recordPoll).toHaveBeenCalledTimes(1);
});

it('keeps the command failure when closing an already failed poll emits an error', async () => {
  const { client } = createClient();
  client.connect.mockRejectedValueOnce(new Error('Connection refused'));
  client.close.mockImplementation(() => client.emit('error', new Error('Closed')));
  expect((await pollMailbox(mailbox)).error).toBe('Connection refused');
  expect(recordPoll).toHaveBeenCalledWith(7, undefined, 'Connection refused');
});

it('records an ordinary poll once without replaying the last UID', async () => {
  const { client } = createClient();
  expect(await pollMailbox(mailbox)).toMatchObject({ processed: 0, skipped: 0 });
  expect(recordPoll).toHaveBeenCalledWith(7, 45, null);
  expect(client.close).not.toHaveBeenCalled();
});
