/**
 * Tell IndexNow-enabled search engines (Bing, Yandex, Naver, Seznam, Yep) which URLs changed.
 * Reads the URL list from the live sitemap. The ownership key is the name of the single
 * public/<key>.txt file, which is also served at https://<host>/<key>.txt.
 *
 *   node scripts/indexnow.mjs            # ping
 *   node scripts/indexnow.mjs --dry-run  # print the payload only
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://protomcp.sahanuday.work";
const ENDPOINT = "https://api.indexnow.org/indexnow";

const keyFiles = readdirSync(join(root, "public")).filter((f) => /^[a-f0-9]{32}\.txt$/.test(f));
if (keyFiles.length !== 1) throw new Error(`expected exactly one IndexNow key file in public/, found ${keyFiles.length}`);
const key = keyFiles[0].replace(".txt", "");
if (readFileSync(join(root, "public", keyFiles[0]), "utf8").trim() !== key) throw new Error("key file content must equal its file name");

const sitemap = await (await fetch(`${SITE}/sitemap.xml`)).text();
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!urlList.length) throw new Error("no URLs found in sitemap");

const payload = { host: new URL(SITE).host, key, keyLocation: `${SITE}/${key}.txt`, urlList };
if (process.argv.includes("--dry-run")) {
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

// the key file must already be live, or engines will reject the submission
const live = await fetch(payload.keyLocation);
if (!live.ok || (await live.text()).trim() !== key) throw new Error(`key file not live at ${payload.keyLocation} (HTTP ${live.status})`);

const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(payload) });
console.log(`IndexNow: ${urlList.length} URLs submitted, HTTP ${res.status}`);
if (res.status !== 200 && res.status !== 202) throw new Error(`IndexNow rejected the submission: ${res.status} ${await res.text()}`);
