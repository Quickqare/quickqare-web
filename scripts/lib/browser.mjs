// Finds a Chrome/Chromium for the browser-based checks (no browser is downloaded by npm).
import { existsSync } from "node:fs";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

export function chromePath() {
  const p = CANDIDATES.find((c) => existsSync(c));
  if (!p) throw new Error("No Chrome found. Set CHROME_PATH to a Chrome/Chromium executable.");
  return p;
}

export async function launch() {
  const puppeteer = (await import("puppeteer-core")).default;
  return puppeteer.launch({ executablePath: chromePath(), headless: "new", args: ["--no-sandbox"] });
}
