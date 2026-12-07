import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ENV_PATH = path.join(ROOT, ".env");
const ENV_EXAMPLE_PATH = path.join(ROOT, ".env.example");

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return "";
  return fs.readFileSync(filePath, "utf8");
}

function hasNonEmptyEnvKey(content, key) {
  const regex = new RegExp(`^\\s*${key}\\s*=\\s*(.+)\\s*$`, "m");
  const match = content.match(regex);
  if (!match) return false;
  const raw = match[1].trim().replace(/^(['"])(.*)\1$/, "$2").trim();
  return raw.length > 0;
}

function upsertEnvKey(content, key, value) {
  const line = `${key}="${value}"`;
  const regex = new RegExp(`^\\s*#?\\s*${key}\\s*=.*$`, "m");
  if (regex.test(content)) {
    return content.replace(regex, line);
  }
  const suffix = content.length > 0 && !content.endsWith("\n") ? "\n" : "";
  return `${content}${suffix}${line}\n`;
}

function main() {
  // Never mutate .env inside containers; Docker receives secrets via compose env.
  if (fs.existsSync("/.dockerenv")) {
    return;
  }

  if (process.env.HEARTH_SESSION_SECRET && process.env.HEARTH_SESSION_SECRET.trim().length > 0) {
    return;
  }

  let envContent = readEnvFile(ENV_PATH);
  if (hasNonEmptyEnvKey(envContent, "HEARTH_SESSION_SECRET")) {
    return;
  }

  if (!fs.existsSync(ENV_PATH) && fs.existsSync(ENV_EXAMPLE_PATH)) {
    envContent = readEnvFile(ENV_EXAMPLE_PATH);
  }

  const secret = crypto.randomBytes(32).toString("hex");
  const updated = upsertEnvKey(envContent, "HEARTH_SESSION_SECRET", secret);
  fs.writeFileSync(ENV_PATH, updated, { encoding: "utf8", mode: 0o600 });

  console.warn(
    "\n[WARN] Generated HEARTH_SESSION_SECRET in .env. Back this up. If you lose it, all sessions are invalidated.\n"
  );
}

main();
