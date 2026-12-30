import { dirname, join } from 'node:path'
import { resolveSessionDbPath } from './session-models.ts'

export type Handoff = { sender: string; receiver: string; fromBot: string; toBot: string }

// A run address is not a chat. Only its recorded coordinator can be the recipient.
export async function readHandoffs(sessionDb = resolveSessionDbPath()): Promise<Handoff[]> {
  if (!sessionDb) return []
  try {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(dirname(sessionDb), 'orchestration.db'), { readOnly: true })
    try {
      return db.prepare(`
        SELECT DISTINCT CASE WHEN m.from_handle GLOB 'orca_session_id:*'
            THEN substr(m.from_handle, 17) ELSE d.assignee_orca_session_id END sender,
          CASE WHEN m.to_handle GLOB 'orca_session_id:*' THEN substr(m.to_handle, 17)
               ELSE r.coordinator_orca_session_id END receiver,
          b.from_bot_id fromBot, b.to_bot_id toBot
        FROM bot_requests b JOIN messages m ON m.id = b.message_id
        LEFT JOIN runs r ON m.to_handle GLOB 'run:*' AND r.id = substr(m.to_handle, 5)
        LEFT JOIN message_dispatch_provenance p ON p.message_id = b.message_id
        LEFT JOIN dispatch_contexts d ON d.id = p.dispatch_id
        WHERE b.purpose IN ('handoff', 'question') AND b.from_bot_id <> b.to_bot_id
          AND sender IS NOT NULL AND receiver IS NOT NULL
          -- The host stores a named existing chat in slot 4. A null slot still
          -- needs the board's non-Home check to distinguish a new conversation.
          AND json_valid(b.send_key) AND json_type(b.send_key, '$[4]') = 'null'
          AND EXISTS (SELECT 1 FROM bot_conversation_acts_for a WHERE a.session_id = receiver)
      `).all() as Handoff[]
    } finally {
      db.close()
    }
  } catch {
    // Optional host schema. Keep the original groups when evidence is unavailable.
    return []
  }
}
