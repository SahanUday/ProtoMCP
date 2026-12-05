/**
 * SSRF guard for the MCP proxy.
 *
 * The proxy forwards browser-supplied URLs, so on a public deployment it must never be
 * allowed to reach loopback, private networks, link-local ranges or cloud metadata
 * endpoints. Every URL (and every redirect hop / SSE endpoint) goes through
 * `assertPublicUrl` before a request is made.
 *
 * Limitation: DNS is resolved here and again by `fetch`, so a hostile DNS server could
 * answer differently the second time (DNS rebinding). On serverless there is no private
 * network to reach and no metadata service on the function's loopback, which keeps the
 * residual risk low; this is a defence in depth, not a perimeter.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedUrlError";
  }
}

export type Resolver = (hostname: string) => Promise<string[]>;

const defaultResolver: Resolver = async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => r.address);
};

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local + cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

function isBlockedIPv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  return V4_BLOCKS.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (n & mask) === (ipv4ToInt(base) & mask);
  });
}

/** Expand an IPv6 address into eight 16-bit groups. */
function expandIPv6(ip: string): number[] | null {
  let addr = ip.split("%")[0]!.toLowerCase();
  // Embedded IPv4 tail (::ffff:1.2.3.4) -> two hex groups.
  const tail = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const v4 = tail[1]!;
    if (!net.isIPv4(v4)) return null;
    const n = ipv4ToInt(v4);
    addr = addr.slice(0, -v4.length) + ((n >>> 16) & 0xffff).toString(16) + ":" + (n & 0xffff).toString(16);
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (groups.length !== 8) return null;
  const out = groups.map((g) => parseInt(g, 16));
  return out.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff) ? null : out;
}

function isBlockedIPv6(ip: string): boolean {
  const g = expandIPv6(ip);
  if (!g) return true; // unparseable -> refuse
  const allZeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
  const embedded = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (allZeroUpTo(7) && (g[7] === 0 || g[7] === 1)) return true; // :: and ::1
  if (allZeroUpTo(5) && g[5] === 0xffff) return isBlockedIPv4(embedded(g[6]!, g[7]!)); // ::ffff:a.b.c.d
  if (allZeroUpTo(6)) return isBlockedIPv4(embedded(g[6]!, g[7]!)); // deprecated IPv4-compatible
  if (g[0] === 0x64 && g[1] === 0xff9b) return isBlockedIPv4(embedded(g[6]!, g[7]!)); // NAT64
  if (g[0] === 0x2002) return isBlockedIPv4(embedded(g[1]!, g[2]!)); // 6to4
  if ((g[0]! & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0]! & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0]! & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
}

export function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isBlockedIPv4(ip);
  if (net.isIPv6(ip)) return isBlockedIPv6(ip);
  return true;
}

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa"];

/**
 * Parse `raw`, require http(s), and make sure every address it resolves to is public.
 * Throws BlockedUrlError otherwise.
 */
export async function assertPublicUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError("Invalid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedUrlError("Only http:// and https:// URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new BlockedUrlError("URLs with embedded credentials are not allowed; use the auth settings instead.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) throw new BlockedUrlError("URL has no host.");
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new BlockedUrlError(
      "That address is local to the server, so ProtoMCP's hosted proxy can't reach it. Expose it with a tunnel (see docs) or run ProtoMCP locally.",
    );
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new BlockedUrlError("Private, loopback and link-local addresses are not allowed.");
    return url;
  }
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new BlockedUrlError(`Could not resolve host "${host}".`);
  }
  if (addresses.length === 0) throw new BlockedUrlError(`Could not resolve host "${host}".`);
  if (addresses.some(isBlockedIp)) {
    throw new BlockedUrlError("That host resolves to a private or loopback address, which is not allowed.");
  }
  return url;
}
