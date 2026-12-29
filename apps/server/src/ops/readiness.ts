export class Readiness {
  private state: 'starting' | 'ready' | 'draining' = 'starting';

  get ok(): boolean {
    return this.state === 'ready';
  }

  setReady(): void {
    if (this.state === 'starting') this.state = 'ready';
  }

  setDraining(): void {
    this.state = 'draining';
  }
}
