# IndexNow

Tells Bing (and Yandex, Seznam, Naver) which public pages changed. Google does not use IndexNow.

**Status: implemented, not enabled.** Nothing is sent until the steps in "Turning it on" are done.

## Parts

| Part | Where |
| --- | --- |
| Key file | `public/92a648da0044b8bf4964cc6658148673.txt` → `https://quickqare.in/92a648da0044b8bf4964cc6658148673.txt` after the next release. Public by design. |
| Notifier | `scripts/indexnow.mjs` |
| Automated step | "Notify IndexNow" in `.github/workflows/rebuild-site.yml`, runs only if repo variable `INDEXNOW_ENABLED` is `true` |
| Tests | `scripts/indexnow.test.mjs`, `scripts/workflow.test.mjs` |

## How it decides what to send

It reads the live sitemap and pages and compares a fingerprint of each page (title, description, structured data,
visible text, image alt text) with the fingerprints saved after the last accepted submission.

- **Added**: in the sitemap, not in the state file.
- **Modified**: fingerprint differs. New bundle names or CSS classes alone do not count.
- **Removed**: left the sitemap *and* the URL now answers 301, 308, 404, 410 or noindex.
- **Never sent**: private and transactional routes, noindex pages, pages canonicalised elsewhere, other hosts, URLs with a query string.
- **Duplicates**: the state advances after a 200/202, so a second run for the same content sends nothing.
- **Retries**: 429, 5xx and network errors are retried after 5 s, 30 s and 120 s (longer if `Retry-After` says so).
  400/403/422 are not retried. After a failure the state is unchanged, so the next run sends the same URLs.
- **Failures**: exit code stays 0, and the workflow step is `continue-on-error`. It cannot fail or roll back a release.

## Turning it on (needs approval)

1. Release the website, so the key file is live. Check that the URL above shows the key.
2. Record the baseline (sends nothing):
   `node scripts/indexnow.mjs --state %USERPROFILE%\quickqare-releases\indexnow-state.json --init`
3. **Manual releases** (`make-release.ps1`, what is used today): after a release passes its health check, preview with
   the same command without `--init`, then send with
   `$env:INDEXNOW_ENABLED="true"; node scripts/indexnow.mjs --state $env:USERPROFILE\quickqare-releases\indexnow-state.json --send`
4. **Automated releases** (only once the rebuild workflow itself is enabled): copy the baseline to
   `/var/www/quickqare-web/indexnow-state.json` on the server and set the repository variable `INDEXNOW_ENABLED=true`.

To switch it off, unset the repository variable / do not pass `--send`.
