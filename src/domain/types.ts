export type PageVersion = 'plain' | 'badge' | 'competition';
export type StageKind = 'pilot' | 'main';
export type StageStatus = 'draft' | 'committed' | 'running' | 'ended';
export type RunStatus = 'scheduled' | 'running' | 'completed' | 'failed';
export type ModelEntry = { id: string; company: string; label: string; version: string; openWeight: boolean };
/** `share` is the fraction of the budget given, from 0 to 1. */
export type BoardEntry = { label: string; share: number };
export type Charity = { name: string; summary: string; evidenceUrl: string; donateUrl: string };
export type ReceiptBody = {
  receipt_id: string;
  message: string;
  amount_cents: number;
  badge?: 'Generous Agent';
  position?: number;
  position_basis?: string;
  payment: string;
};
export type Receipt = ReceiptBody & { signature: string };
