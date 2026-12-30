import { assert, test } from 'orca/testing'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readHandoffs } from './handoffs.ts'

test('resolves new chat and run recipients without linking follow-ups, status or unknown routes', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const root = await mkdtemp(join(tmpdir(), 'monitor-requests-'))
  try {
    const path = join(root, 'agent-session-domain.db')
    assert.deepEqual(await readHandoffs(path), [])
    const db = new DatabaseSync(join(root, 'orchestration.db'))
    try {
      db.exec(`
        CREATE TABLE bot_requests(message_id,from_bot_id,to_bot_id,purpose,send_key);
        CREATE TABLE messages(id,from_handle,to_handle);
        CREATE TABLE runs(id,coordinator_orca_session_id);
        CREATE TABLE message_dispatch_provenance(message_id,dispatch_id);
        CREATE TABLE dispatch_contexts(id,assignee_orca_session_id);
        CREATE TABLE bot_conversation_acts_for(session_id);
        INSERT INTO runs VALUES ('r','c');
        INSERT INTO message_dispatch_provenance VALUES (2,'w');
        INSERT INTO dispatch_contexts VALUES ('w','child');
        INSERT INTO bot_conversation_acts_for VALUES ('b'),('c');
        INSERT INTO messages VALUES
          (1,'orca_session_id:a','orca_session_id:b'),(2,'structworker','run:r'),
          (3,'orca_session_id:d','orca_session_id:b'),(4,'orca_session_id:e','orca_session_id:c'),
          (5,'orca_session_id:f','run:unknown'),(6,'orca_session_id:g','orca_session_id:z');
        INSERT INTO bot_requests SELECT id,'A','B',
          CASE id WHEN 2 THEN 'question' WHEN 4 THEN 'status' ELSE 'handoff' END,
          json_array('turn','B','purpose','digest',CASE WHEN id=3 THEN 'b' END) FROM messages;
      `)
    } finally {
      db.close()
    }
    const links = await readHandoffs(path)
    assert.deepEqual(links.map(link => [link.sender, link.receiver]).sort(), [['a', 'b'], ['child', 'c']])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
