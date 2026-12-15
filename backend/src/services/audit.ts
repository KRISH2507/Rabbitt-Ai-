import { getDb } from '../db/client';

export interface AuditEntry {
  actorType: 'human' | 'agent' | 'mcp' | 'prompt';
  actorId: string;
  actorRole: string;
  action: string;
  resource: string;
  details?: Record<string, unknown>;
  status: 'allowed' | 'denied';
}

export function logAudit(entry: AuditEntry): void {
  try {
    const db = getDb();
    db.run(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_role, action, resource, details_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      entry.actorType,
      entry.actorId,
      entry.actorRole,
      entry.action,
      entry.resource,
      JSON.stringify(entry.details || {}),
      entry.status
    );
  } catch (err) {
    console.error('Audit log error:', err);
  }
}
