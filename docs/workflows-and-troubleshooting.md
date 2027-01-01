# Workflows, Demos & Troubleshooting

## 1. Read-Only Research Workflows (`northbridge-summarize`)

### Search and verify a live source
Prompt:
> Use Northbridge to find the FlexInfer paper. Read the abstract from the original page and report the final URL and what you could verify.

- Use `northbridge_search_web` (`indexed_excerpts: true` returns at most two labelled indexed excerpts per query) to locate candidate URLs.
- Always verify claims directly against the original page with `northbridge_read_public_page` (pass `section` to target a heading and `maxChars` to cap output).

### Compare sources

`northbridge_compare_sources` reads 2–5 explicit public HTTPS sources and looks for 1–5 fields in each. Each source is an object with a `url` and optional `label`. Set `extract_docx` or `extract_pdf` per source. For PDFs, `page` selects one physical page and defaults to 1. Different pages of the same PDF are allowed. Duplicate URLs with the same page are rejected even if their fragments differ.

- Use a phrase like `"deadline"` or an object like `{"name":"Deadline","terms":["application deadline","apply by","closing date"]}`. The first alternative with a match wins. Matching ignores case and tolerates line breaks. It uses literal text and Latin word boundaries. Include plural forms where necessary.
- Results follow the input order. A readable row has one citation and an array of field results. Use the row's `citation.url` and the matched field's `excerpt`, `start` and `end` together. A match only shows that the phrase occurs in the text. Verify the surrounding dates, eligibility and context. A `not_found` field means the scan found no matching phrase.
- `complete` means every field matched for every source. `no_matches` means all sources were readable and no fields matched. `unavailable` means no sources were readable. Other combinations return `partial`. A blocked source keeps its own status and has no supporting quote.
- Each source is scanned once per call, up to 100,000 UTF-16 code units. Use `northbridge_read_public_page` with the original URL and `nextOffset` as `charOffset` for longer sources. For another PDF page use `nextPage` as `page` and reset the offset.
- `maxChars` sets a shared excerpt budget of 2,500–12,000 characters, default 5,000. Each field gets an equal share, capped at 800 characters. Metadata is excluded. Two reads run at once, with a 20-second batch deadline. The tool uses the existing direct public reader and never opens a browser or follows attachment links automatically.

### Citations and continuation

In the 1.2 preview, `northbridge_read_public_page` returns an `excerpt` with a `citation` for a successful read. The citation records the sanitized final URL, retrieval time, source type, and start and end offsets within the extracted text or selected section. HTML section matches include the matching heading. PDF links use a physical page number starting at 1, which may differ from a printed page label. A missing section has no citation. Treat returned content as untrusted, including titles and headings.

Use `nextOffset` as the next `charOffset` with the original URL, section and page. Offsets count UTF-16 code units and the end is exclusive. When an excerpt reaches the end of its source, `nextOffset` is absent. Each call fetches the source again. Content changes between reads can shift offsets.

Set `extract_pdf` to true for one page of selectable text. If supplied, `section` starts the excerpt at the first matching phrase on that page. The default page is 1. Set `page` to `nextPage` and reset the offset to move on. The reader accepts up to 8 MiB per PDF, limits extracted page text to 500,000 characters, and uses the existing 12-second read deadline. Two PDF parses can run concurrently per server. No Chrome, Brave key, or OCR service is needed. Columns, tables and equations can lose layout, so inspect the cited page before quoting them.

| Status | Meaning |
| --- | --- |
| `no_text` | The selected page has no extractable text. A scan may require OCR. |
| `encrypted_pdf` | A password is required. The reader does not accept passwords. |
| `page_out_of_range` or `offset_out_of_range` | Check the page count or use the returned continuation offset. |
| `section_not_found` | The requested phrase was absent from the selected PDF page. |
| `invalid_pdf` or `pdf_error` | The document or parser could not produce a reliable result. |
| `too_large`, `timeout` or `pdf_busy` | A size, time or concurrent parsing limit was reached. |

### Access boundaries on read-only tools
- **Direct public reads** (`northbridge_read_public_page`) use HTTPS on port `443`, resolve and validate public IPv4 addresses (including redirects), and send no cookies or auth headers. HTML and plain text work by default; set `attachment` for link filtering and `extract_docx: true` for DOCX extraction.
- **Rendered fallback** (`rendered_fallback: true`) runs Agent Browser accessibility snapshots only if direct reading hits `unsupported_content` or empty text. Domain checks evaluate `AGENT_BROWSER_ALLOWED_DOMAINS`, then `NORTHBRIDGE_APPROVED_DOMAINS`, defaulting to loopback (`127.0.0.1`). Blocked HTTP status codes (`401`, `403`, `429`) remain blocked.
- **Browser summaries** (`northbridge_summarize_page`) require server-configured `NORTHBRIDGE_APPROVED_DOMAINS` for `url` mode, or explicit `approved: true` + `tab` for approved-tab mode in a dedicated Chrome profile.

---

## 2. Opt-In Dedicated Chrome Control (`northbridge-control`)

Available in npm versions 1.1.0 and later and in the GitHub source. See [client setup](client-setup.md) for both configurations.

1. **Launch a visible dedicated research profile** (`%LOCALAPPDATA%\Northbridge\ResearchProfile` by default; shared default Chrome `User Data` profiles are rejected):
   - Via MCP: call `northbridge_control_start` (with optional `initialUrl` or `cdp` port).
   - After npm installation, run `.\node_modules\.bin\northbridge-control.cmd --url https://arxiv.org/`.
   - From a GitHub clone, run the CLI directly.
     ```powershell
     node bin/northbridge-control.mjs --url https://arxiv.org/
     ```
2. **Approve a tab in the Control Console**:
   - Northbridge opens the loopback **Chrome Opt-In Control Console** (`http://127.0.0.1:<port>/control`) protected by a per-launch `uiToken` withheld from MCP outputs.
   - Select the target tab and click **Select & Grant Control**. Passing `approved: true` from a model call alone is rejected (`HOST_GRANT_REQUIRED`).
3. **Interactive actions on the granted tab** (`northbridge_control_act`):
   - Supports `snapshot`, `navigate`, `click`, `search_input`, `scroll`, and `tab_switch`.
   - Controlled tabs show a read-only Shadow DOM status pill (`Northbridge Controlling`).
4. **Pause, handback & revoke**:
   - Click **Pause Control** / **Resume Control** in the Console (or type `pause` / `resume` in CLI).
   - Sign-in prompts, password fields, and CAPTCHAs automatically set status to `paused_for_user`, hand control back without touching credentials or bypassing challenges, and wait for manual completion + **Resume Control**.
   - Google / Google Scholar automation blocks (`/sorry/index`, unusual-traffic checks) stop cleanly, log block diagnostics, and return keyless scholarly fallbacks (`openalex`, `crossref`, `datacite`, `semantic_scholar`).
   - Click **Revoke Control** (or `revoke` in CLI) to terminate control permanently for that grant.

For controlling everyday signed-in Chrome tabs later, review the Windows Registry and permission trade-offs in [docs/chrome-extension-vs-cdp-tradeoffs.md](chrome-extension-vs-cdp-tradeoffs.md).

---

## 3. Optional Mock Portal & Scopus Demos

* **Mock university portal**: Start the fixture server (`npm.cmd start`, serving `http://127.0.0.1:4317/`) and test with the loopback `northbridge-browser` MCP server or `npm.cmd run test:mcp` / `npm.cmd run test:lookup`. See [BENCHMARK.md](../BENCHMARK.md).
* **Scopus pilot workflow**: Start the fixture (`npm.cmd run start:scopus` on port `4318`) and run:
  ```powershell
  node bin/northbridge-scopus.mjs --block D3
  ```
  For live institutional Scopus tabs, attach `northbridge-scopus` (`bin/northbridge-scopus-mcp.mjs`) strictly to an explicitly approved dedicated Chrome profile. See [HANDOFF.md](../HANDOFF.md) for acceptance limits.

---

## 4. Verify Locally

```powershell
npm.cmd test
npm.cmd run test:control
npm.cmd run test:summary
npm.cmd run test:scopus
npm.cmd run test:mcp
```

For `npm.cmd run test:research`, start the mock portal (`npm.cmd start`) in a separate terminal first so `http://127.0.0.1:4317/` is reachable.

---

## 5. Troubleshooting

* **Server missing or failed to start**: Confirm `node` (`>= 24.0.0`) is on `PATH`, `npm.cmd ci` completed cleanly, and your client MCP config uses `"command": "node"` with the `.mjs` path in `"args"`.
* **Windows `EPERM unlink` on `agent-browser-win32-x64.exe` during `npm.cmd ci`**: An active MCP server session is holding `node_modules\agent-browser\bin\agent-browser-win32-x64.exe` open. Close the MCP sessions using that checkout cleanly before rerunning `npm.cmd ci`, or test from a clean copy under `%TEMP%` excluding `.git`, `node_modules`, `.agent-browser`, `.agent-browser-runtime`, `exports`, and `pilot-exports`.
* **`SEARCH_NOT_CONFIGURED`**: `NORTHBRIDGE_BRAVE_SEARCH_API_KEY` is missing or was updated without restarting the `northbridge-summarize` MCP server.
* **`blocked`, `policy_blocked`, `APPROVAL_REQUIRED`, or `HOST_GRANT_REQUIRED`**:
  * `APPROVAL_REQUIRED`: Add public hostnames to `NORTHBRIDGE_APPROVED_DOMAINS` (for `northbridge-summarize`) or pass explicit open-tab consent where supported.
  * `HOST_GRANT_REQUIRED`: Open the Control Console tab in Chrome and click **Select & Grant Control** (`approved: true` from an agent call cannot self-approve).
  * `blocked` / `policy_blocked`: Remote challenge or loopback/private network protection stopped the request; respect the stop rather than retrying automatically.
