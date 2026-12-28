export class PubSimulator {
  startSession(input: { participantId: string; observerId: string; consent: boolean; durationTicks: number; seed: number }): Promise<unknown>;
  advanceTicks(sessionId: string, ticks: number): Promise<unknown>;
  recover(sessionId: string): Promise<unknown>;
  cancel(sessionId: string): Promise<unknown>;
  getReceipt(sessionId: string): unknown;
  verifyAudit(receipt: unknown): Promise<boolean>;
}
