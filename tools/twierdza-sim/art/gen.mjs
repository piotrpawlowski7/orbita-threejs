#!/usr/bin/env node
/**
 * Nano Banana image generation via the Gemini API (generateContent).
 *
 *   npm run nanobanana -- "prompt" --name hero-macro [--aspect 16:9]
 *        [--size 1K|2K|4K|8K|512px] [--model nb3|nb2.1|nb2|pro|<model-id>]
 *        [--ref path.png ...]
 *
 * Output (never into public/): assets-src/textures/generated/<name>.png
 * plus <name>.json with the prompt/model/date, and a ready-made row for
 * docs/asset-register.md. Key: GEMINI_API_KEY from the environment or
 * .env.local (gitignored). The key is never printed or written anywhere.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

// Official model IDs (docs/setup.md; nb3 verified against
// aistudio.google.com/docs/models/gemini-nano-banana-3, Dec 2026).
const MODELS = {
  nb3: "gemini-nano-banana-3",
  "nb2.1": "gemini-nano-banana-2.1",
  nb2: "gemini-3.1-flash-image",
  pro: "gemini-3-pro-image",
};
const ENDPOINT = process.env.NB_ENDPOINT || "https://generativelanguage.googleapis.com/v1/models";
const OUT_DIR = "assets-src/twierdza-hd";
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

function loadEnvLocal() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function parseArgs(argv) {
  const o = { refs: [], aspect: "1:1", size: "1K", model: "nb3", name: null, prompt: [], transparent: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ref") o.refs.push(argv[++i]);
    else if (a === "--aspect") o.aspect = argv[++i];
    else if (a === "--size") o.size = argv[++i];
    else if (a === "--model") o.model = argv[++i];
    else if (a === "--name") o.name = argv[++i];
    else if (a === "--transparent") o.transparent = true;
    else o.prompt.push(a);
  }
  o.prompt = o.prompt.join(" ").trim();
  return o;
}

const o = parseArgs(process.argv.slice(2));
loadEnvLocal();

if (!o.prompt) {
  console.error('Usage: npm run nanobanana -- "prompt" --name <file-name> [--aspect 16:9] [--size 1K] [--model nb3|nb2.1|nb2|pro] [--ref img.png]');
  process.exit(1);
}
if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is not set. Add it to .env.local (see .env.example) or export it in your shell.");
  process.exit(1);
}
if (!/^\d+K$|^512px$/.test(o.size)) {
  console.error("--size must be 512px, 1K, 2K, 4K or 8K (uppercase K).");
  process.exit(1);
}

const model = MODELS[o.model] ?? o.model;
const slug = (o.name ?? o.prompt.slice(0, 40)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "image";
const stamp = new Date().toISOString().slice(0, 10);

const parts = [{ text: o.prompt }];
for (const ref of o.refs) {
  const mime = MIME[extname(ref).toLowerCase()];
  if (!mime || !existsSync(ref)) {
    console.error(`Bad --ref "${ref}" (must exist and be png/jpg/webp).`);
    process.exit(1);
  }
  parts.push({ inline_data: { mime_type: mime, data: readFileSync(ref).toString("base64") } });
}

const body = {
  contents: [{ parts }],
  generationConfig: {
    responseModalities: ["TEXT", "IMAGE"],
    imageConfig: { aspectRatio: o.aspect, imageSize: o.size, ...(o.transparent ? { background: "transparent" } : {}) },
  },
};

console.log(`▸ ${model}  ${o.aspect}  ${o.size}  refs:${o.refs.length}`);
const res = await fetch(`${ENDPOINT}/${model}:generateContent`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
  body: JSON.stringify(body),
});
const json = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`✗ HTTP ${res.status}: ${json?.error?.message ?? res.statusText}`);
  process.exit(1);
}

const out = json.candidates?.[0]?.content?.parts ?? [];
const img = out.find((p) => (p.inlineData ?? p.inline_data)?.data);
const text = out.filter((p) => p.text).map((p) => p.text).join(" ").trim();
if (!img) {
  console.error(`✗ No image returned.${text ? ` Model said: ${text}` : ""} (finishReason: ${json.candidates?.[0]?.finishReason ?? "n/a"})`);
  process.exit(1);
}

const data = img.inlineData ?? img.inline_data;
const ext = (data.mimeType ?? data.mime_type ?? "image/png").includes("jpeg") ? "jpg" : "png";
mkdirSync(OUT_DIR, { recursive: true });
let file = join(OUT_DIR, `${slug}.${ext}`);
if (existsSync(file)) file = join(OUT_DIR, `${slug}-${Date.now()}.${ext}`); // never overwrite
writeFileSync(file, Buffer.from(data.data, "base64"));
writeFileSync(file.replace(/\.\w+$/, ".json"), JSON.stringify({ prompt: o.prompt, model, aspect: o.aspect, size: o.size, refs: o.refs, date: stamp, note: text || undefined }, null, 2) + "\n");

console.log(`✓ saved ${file}`);
if (text) console.log(`  model note: ${text}`);
if (0) console.log("\nAdd to docs/asset-register.md once it ships (after converting to AVIF/WebP in public/assets/images/):");
if (0) console.log(`| ${slug}.avif | generated | Gemini ${model} | ${stamp} | AI-generated — rights review pending | ${file.replace(/\.\w+$/, ".json")} | TODO |`);
