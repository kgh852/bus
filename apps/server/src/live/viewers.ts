export interface Viewer {
  routeId: string | null;
  stopId: string | null;
}

export class Viewers {
  private readonly viewers = new Set<Viewer>();

  add(viewer: Viewer): () => void {
    const entry = { ...viewer };
    this.viewers.add(entry);
    return () => void this.viewers.delete(entry);
  }

  get count(): number {
    return this.viewers.size;
  }

  routes(): string[] {
    return unique([...this.viewers].map((viewer) => viewer.routeId));
  }

  stops(): string[] {
    return unique([...this.viewers].map((viewer) => viewer.stopId));
  }
}

function unique(ids: (string | null)[]): string[] {
  return [...new Set(ids.filter((id) => id !== null))];
}
