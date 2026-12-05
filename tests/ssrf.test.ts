import { describe, expect, test } from "bun:test";
import { assertPublicUrl, BlockedUrlError, isBlockedIp } from "../server/ssrf.js";

const publicResolver = async () => ["93.184.216.34"];

describe("isBlockedIp", () => {
  test.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1",
    "::ffff:7f00:1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:db8::1", "::127.0.0.1",
  ])("blocks %s", (ip) => expect(isBlockedIp(ip)).toBe(true));

  test.each(["93.184.216.34", "8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "2001:4860:4860::8888"])("allows %s", (ip) =>
    expect(isBlockedIp(ip)).toBe(false),
  );

  test("refuses unparseable input", () => expect(isBlockedIp("not-an-ip")).toBe(true));
});

describe("assertPublicUrl", () => {
  test("accepts public https", async () => {
    expect((await assertPublicUrl("https://example.com/mcp", publicResolver)).hostname).toBe("example.com");
  });

  test.each([
    "ftp://example.com", "file:///etc/passwd", "javascript:alert(1)", "builtin://x", "not a url",
    "http://localhost:3000", "http://foo.localhost", "http://printer.local", "http://svc.internal/x",
    "http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "http://2130706433/", "http://0x7f.1/",
    "http://user:pw@example.com/", "http://[::ffff:169.254.169.254]/",
  ])("rejects %s", async (u) => {
    await expect(assertPublicUrl(u, publicResolver)).rejects.toBeInstanceOf(BlockedUrlError);
  });

  test("rejects hosts that resolve to private space (any record)", async () => {
    await expect(assertPublicUrl("https://evil.example", async () => ["93.184.216.34", "10.0.0.5"])).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("https://evil.example", async () => ["::1"])).rejects.toBeInstanceOf(BlockedUrlError);
  });

  test("rejects unresolvable hosts", async () => {
    await expect(assertPublicUrl("https://nope.example", async () => { throw new Error("ENOTFOUND"); })).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("https://nope.example", async () => [])).rejects.toBeInstanceOf(BlockedUrlError);
  });
});
