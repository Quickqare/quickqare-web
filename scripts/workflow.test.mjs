// Guards the safety properties of the rebuild workflow so an edit cannot silently weaken them.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import YAML from "yaml";

const raw = readFileSync(".github/workflows/rebuild-site.yml", "utf8");
const wf = YAML.parse(raw);
const steps = (job) => wf.jobs[job].steps;

describe("rebuild workflow", () => {
  it("is inert unless WEB_DEPLOY_ENABLED is 'true' (every job)", () => {
    expect(wf.jobs.build.if).toContain("vars.WEB_DEPLOY_ENABLED == 'true'");
    expect(wf.jobs.deploy.needs).toBe("build"); // deploy can only follow the guarded build
  });

  it("triggers: manual/backend dispatch, a six-hourly schedule, pushes to main — and nothing from forks", () => {
    expect(Object.keys(wf.on).sort()).toEqual(["push", "schedule", "workflow_dispatch"]);
    expect(wf.on.schedule).toEqual([{ cron: "17 */6 * * *" }]);
    expect(wf.on.push.branches).toEqual(["main"]);
    expect(raw).not.toMatch(/pull_request/);
  });

  it("one release at a time, never cancelling a running deployment", () => {
    expect(wf.concurrency.group).toBe("web-release");
    expect(wf.concurrency["cancel-in-progress"]).toBe(false);
  });

  it("least privilege: read-only token, secrets only passed through env (never interpolated into scripts)", () => {
    expect(wf.permissions).toEqual({ contents: "read" });
    for (const job of Object.keys(wf.jobs)) {
      for (const s of steps(job)) if (s.run) expect(s.run, s.name).not.toMatch(/\$\{\{\s*secrets\./);
    }
    expect(raw).not.toMatch(/StrictHostKeyChecking=no|ssh-keyscan/); // host key is pinned via a secret
  });

  it("the build is strict and gated by every check before anything is deployed", () => {
    const text = steps("build").map((s) => `${s.name}\n${s.run ?? ""}\n${JSON.stringify(s.env ?? {})}`).join("\n---\n");
    expect(text).toContain("SEO_STRICT");
    for (const cmd of ["tsc --noEmit", "vitest run", "build:ci", "verify:seo", "verify-seo.mjs", "verify-hydration.mjs", "verify-a11y.mjs", "release-manifest.mjs"]) expect(text, cmd).toContain(cmd);
  });

  it("deploys content-identical builds never, via release dir + atomic activate + health check + rollback", () => {
    const build = JSON.stringify(steps("build"));
    expect(build).toContain("contentHash");
    const dep = steps("deploy").map((s) => s.run ?? "").join("\n");
    expect(dep).toContain("web-release.sh' prepare");
    expect(dep).toContain("rsync -az --delete");
    expect(dep).toContain("activate");
    expect(dep).toContain("web-healthcheck.sh");
    expect(dep).toContain("rollback");
    expect(dep.indexOf("activate")).toBeLessThan(dep.indexOf("web-healthcheck.sh"));
  });

  it("IndexNow is opt-in, runs after the health check, and cannot fail the deployment", () => {
    const names = steps("deploy").map((s) => s.name);
    const step = steps("deploy").find((s) => s.name === "Notify IndexNow");
    expect(step.if).toContain("vars.INDEXNOW_ENABLED == 'true'");
    expect(step.if).not.toMatch(/always\(|failure\(/); // default success(): skipped when the health check failed
    expect(step["continue-on-error"]).toBe(true);
    expect(names.indexOf("Notify IndexNow")).toBeGreaterThan(names.indexOf("Health check (roll back automatically on failure)"));
  });

  it("the deploy job runs in the 'production' environment (optional human approval gate)", () => {
    expect(wf.jobs.deploy.environment).toBe("production");
  });

  it("untrusted input (the dispatch reason) is never interpolated into a shell command unquoted", () => {
    for (const job of Object.keys(wf.jobs)) for (const s of steps(job)) if (s.run) expect(s.run, s.name).not.toMatch(/\$\{\{\s*inputs\./);
  });
});
