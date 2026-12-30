class AIConsentStore {
  private consents: Map<string, boolean> = new Map();

  public getConsent(sessionId?: string): boolean {
    if (!sessionId) return false;
    return this.consents.get(sessionId) === true;
  }

  public setConsent(sessionId: string, granted: boolean): void {
    if (granted) {
      this.consents.set(sessionId, true);
    } else {
      this.consents.delete(sessionId);
    }
  }

  public clearConsent(sessionId?: string): void {
    if (sessionId) {
      this.consents.delete(sessionId);
    }
  }
}

export const aiConsentStore = new AIConsentStore();
