// Tiny synchronous event bus. Every module talks through this, so nothing needs to import anything else to react to it.
// The full list of event names and payloads lives in docs/ARCHITECTURE.md.

export class Bus {
  constructor() {
    this.map = new Map();
  }
  on(name, fn) {
    if (!this.map.has(name)) this.map.set(name, new Set());
    this.map.get(name).add(fn);
    return () => this.map.get(name)?.delete(fn);
  }
  emit(name, payload = {}) {
    this.map.get(name)?.forEach((fn) => fn(payload));
    this.map.get('*')?.forEach((fn) => fn(name, payload));
  }
}
