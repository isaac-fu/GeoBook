export class RoutingCache {
  private values = new Map<string, { expires: number; value: Promise<any> }>();
  constructor(private ttl = 60000, private limit = 256, private clock = Date.now) {}
  get<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const old = this.values.get(key);
    if (old && old.expires > this.clock()) return old.value;
    this.values.delete(key);
    while (this.values.size >= this.limit) this.values.delete(this.values.keys().next().value!);
    const value = loader(); const entry = { expires: this.clock() + this.ttl, value };
    this.values.set(key, entry);
    void value.catch(() => { if (this.values.get(key) === entry) this.values.delete(key); });
    return value;
  }
}
