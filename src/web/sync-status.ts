export const SYNC_STATUS_EVENT = 'brazada:sync-status';

export type SyncState = 'idle' | 'syncing' | 'error' | 'offline';
export interface SyncStatus {
  state: SyncState;
  pending: number;
  lastOkAt: number | null;
}

let status: SyncStatus = { state: 'idle', pending: 0, lastOkAt: null };

export function getSyncStatus(): SyncStatus {
  return status;
}

export function setSyncStatus(patch: Partial<SyncStatus>): void {
  status = { ...status, ...patch };
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SYNC_STATUS_EVENT));
}
