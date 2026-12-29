import { isIPv6 } from 'node:net';

const PER_ADDRESS = 20;
const TOTAL = 200;

export class StreamLimits {
  private readonly open = new Map<string, number>();
  private total = 0;

  take(address: string): (() => void) | 'address' | 'total' {
    const key = network(address);
    const count = this.open.get(key) ?? 0;
    if (count >= PER_ADDRESS) return 'address';
    if (this.total >= TOTAL) return 'total';
    this.open.set(key, count + 1);
    this.total++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.release(key);
    };
  }

  private release(key: string): void {
    const left = (this.open.get(key) ?? 0) - 1;
    if (left > 0) this.open.set(key, left);
    else this.open.delete(key);
    this.total--;
  }
}

function network(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return mapped[1];
  if (!isIPv6(address)) return address;
  const [head = '', tail] = address.split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - start.length - end.length;
  const groups = [...start, ...Array<string>(Math.max(0, zeros)).fill('0'), ...end];
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}
