import { networkInterfaces } from 'node:os';
import { isIP } from 'node:net';

/** Discover the one LAN interface that owns the enrolled private address. */
export function ingressInterface(address: string, interfaces = networkInterfaces()) {
  const family = isIP(address);
  const entries = Object.entries(interfaces).flatMap(([name, interfaces]) =>
    (interfaces ?? []).flatMap(entry => {
      if (entry.address !== address || entry.internal || !entry.cidr || entry.mac === '00:00:00:00:00:00' ||
          !/^[A-Za-z0-9_.-]{1,15}$/.test(name)) return [];
      const prefixLength = Number(entry.cidr.split('/')[1]);
      return Number.isInteger(prefixLength) && prefixLength > 0 && prefixLength < (family === 4 ? 31 : 128)
        ? [{ name, address, prefixLength }] : [];
    }));
  return entries.length === 1 ? entries[0] : undefined;
}
