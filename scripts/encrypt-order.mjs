#!/usr/bin/env node
// Rendelések titkosítása az admin/rendelesek.html oldalhoz (AES-GCM, PBKDF2-SHA256).
//
//   Titkosítás:   ORDER_PW="jelszó" node scripts/encrypt-order.mjs [orders.plain.json]
//   Visszafejtés: ORDER_PW="jelszó" node scripts/encrypt-order.mjs --decrypt [orders.plain.json]
//
// A nyílt szövegű JSON (alapértelmezés: scripts/orders.plain.json) egy rendelés-TÖMB,
// és SOHA nem kerülhet a repóba (.gitignore: *.plain.json). Új rendelés hozzáadása:
// --decrypt, az új rendelés hozzáírása a tömbhöz, majd újra titkosítás, commit, push.
import { webcrypto as crypto } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "admin", "orders.enc.json");
const ITER = 600000;
const args = process.argv.slice(2);
const decryptMode = args.includes("--decrypt");
const file = args.find(a => !a.startsWith("--")) || join(here, "orders.plain.json");
const raw = process.env.ORDER_PW;
if (!raw) { console.error("Hiányzik az ORDER_PW környezeti változó (a jelszó)."); process.exit(1); }
const password = raw.trim().toLowerCase().replace(/\s+/g, "-");
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => Buffer.from(u).toString("base64");
const ub64 = s => new Uint8Array(Buffer.from(s, "base64"));

async function deriveKey(salt, iter, usage) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base,
    { name: "AES-GCM", length: 256 }, false, [usage]);
}

if (decryptMode) {
  const blob = JSON.parse(readFileSync(OUT, "utf8"));
  const key = await deriveKey(ub64(blob.salt), blob.iter, "decrypt");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub64(blob.iv) }, key, ub64(blob.ct));
  writeFileSync(file, dec.decode(pt));
  console.log("Visszafejtve ide:", file);
} else {
  if (!existsSync(file)) { console.error("Nem találom:", file); process.exit(1); }
  const orders = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(orders)) { console.error("A fájlnak rendelések tömbjének kell lennie."); process.exit(1); }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(salt, ITER, "encrypt");
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(orders)));
  writeFileSync(OUT, JSON.stringify({ v: 1, kdf: "PBKDF2-SHA256", iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) }) + "\n");
  console.log(`Titkosítva: ${orders.length} rendelés -> ${OUT}`);
}
