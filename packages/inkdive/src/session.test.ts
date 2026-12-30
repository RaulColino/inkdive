import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConflictError, Session } from './session';

let disk: string | null, writes: string[], slow = 0, failure: Error | undefined;
const store = {
  read: async () => disk,
  write: async (source: string, expected: string | null) => {
    if (slow) await new Promise(done => setTimeout(done, slow));
    if (failure) throw failure;
    if (disk !== expected) throw new ConflictError(disk);
    disk = source; writes.push(source);
  },
};
async function open() { const session = new Session(store, undefined, 700); session.start(); await vi.advanceTimersByTimeAsync(0); return session; }
beforeEach(() => { vi.useFakeTimers(); disk = 'one'; writes = []; slow = 0; failure = undefined; });
afterEach(() => { vi.useRealTimers(); });

it('loads, then saves once after a pause', async () => {
  const session = await open();
  expect(session.state).toMatchObject({ source: 'one', status: 'saved' });
  session.edit('one t'); await vi.advanceTimersByTimeAsync(400);
  session.edit('one two'); await vi.advanceTimersByTimeAsync(699);
  expect(writes).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(writes).toEqual(['one two']);
  expect(session.state.status).toBe('saved');
});
it('saves what was typed during a save, without overlapping it', async () => {
  const session = await open(); slow = 1000;
  session.edit('a'); await vi.advanceTimersByTimeAsync(800);
  session.edit('ab'); await vi.advanceTimersByTimeAsync(5000);
  expect(writes).toEqual(['a', 'ab']);
  expect(session.state.status).toBe('saved');
});
it('shows an outside change when there are no edits', async () => {
  const session = await open(); disk = 'pulled'; await session.check();
  expect(session.state).toMatchObject({ source: 'pulled', status: 'saved' });
});
it('never saves over an outside change, and lets either version win', async () => {
  for (const keep of [true, false]) {
    disk = 'one'; const session = await open();
    session.edit('mine'); disk = 'theirs'; await vi.advanceTimersByTimeAsync(5000);
    expect(session.state).toMatchObject({ source: 'mine', status: 'conflict', disk: 'theirs' });
    expect(disk).toBe('theirs');
    session.edit('mine 2'); await vi.advanceTimersByTimeAsync(5000);
    expect(disk).toBe('theirs');
    if (keep) await session.keepMine(); else session.useDisk();
    expect(disk).toBe(keep ? 'mine 2' : 'theirs');
    expect(session.state).toMatchObject({ source: disk, status: 'saved' });
  }
});
it('keeps the text of a deleted file, and can save it again', async () => {
  const session = await open(); session.edit('mine'); disk = null; await session.check();
  expect(session.state).toMatchObject({ source: 'mine', status: 'missing' });
  await session.keepMine();
  expect(disk).toBe('mine');
});
it('settles when a deleted file comes back as it was', async () => {
  const session = await open(); session.edit('mine'); disk = null; await session.check();
  disk = 'one'; await session.check(); await vi.advanceTimersByTimeAsync(700);
  expect(disk).toBe('mine');
});
it('reports a failed save and tries again', async () => {
  const session = await open(); failure = new Error('Offline.');
  session.edit('a'); await vi.advanceTimersByTimeAsync(700);
  expect(session.state).toMatchObject({ status: 'error', error: 'Offline.', source: 'a' });
  failure = undefined; await session.save();
  expect(disk).toBe('a');
});
it('saves the last edit when it stops', async () => {
  const session = await open(); session.edit('last'); session.stop(); await vi.advanceTimersByTimeAsync(0);
  expect(disk).toBe('last');
});
