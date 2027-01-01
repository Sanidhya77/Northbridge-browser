# Northbridge Browser

Northbridge gives AI assistants two local Model Context Protocol (MCP) servers for Windows. Read public pages, Word documents and PDF pages with source citations, or grant an assistant access to a specific tab in a dedicated Chrome profile. Browser tools use accessibility snapshots by default.

## Choose a server

- **Public research** — read known HTTPS URLs, compare sources and extract PDF or DOCX text with `northbridge-summarize-mcp`. Web search through Brave requires a Brave Search API key.
- **Opt-in Chrome control** — use `northbridge-control-mcp` or the `northbridge-control` launcher to work in a dedicated research profile with tab approval, pause and revoke controls.

## Quickest Setup

Source comparison is in the 1.2.0-rc.1 preview. Use this branch or its packed tarball to try it. The 1.1.x releases support HTML, text and DOCX.

### Install from npm

Use Node.js 24 or newer. Run this in the workspace where you want to use Northbridge.

```powershell
npm.cmd install @sanidhya77/northbridge-browser
```

For VS Code, add the research server to `.vscode/mcp.json`. Direct HTTPS reads and DOCX extraction need neither Chrome nor a search key.

```json
{
  "servers": {
    "northbridge-summarize": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/node_modules/@sanidhya77/northbridge-browser/bin/northbridge-summarize-mcp.mjs"]
    }
  }
}
```

Try “Use `northbridge_read_public_page` to read https://example.com/ and return the title and final URL.” See [client setup](docs/client-setup.md) to add Chrome control, configure Codex, Cursor or Antigravity, or enable Brave Search.

### Run from GitHub

```powershell
git clone --branch feat/multi-source-research https://github.com/Sanidhya77/Northbridge-browser.git
Set-Location Northbridge-browser
npm.cmd ci
.\node_modules\.bin\agent-browser.cmd install
```

Use the [GitHub clone configuration](docs/client-setup.md#vs-code-with-github-copilot) for this installation.

---

## Compare up to five sources

Ask your assistant to use `northbridge_compare_sources` to compare the dataset descriptions on a paper’s abstract page and its first PDF page. This works without a search key or Chrome.

```json
{
  "sources": [
    { "label": "Abstract", "url": "https://arxiv.org/abs/2206.01062" },
    { "label": "Paper", "url": "https://arxiv.org/pdf/2206.01062", "extract_pdf": true, "page": 1 }
  ],
  "fields": ["dataset", { "name": "Annotation", "terms": ["annotated pages", "annotations"] }],
  "maxChars": 3000
}
```

For an admissions comparison, give the tool official programme URLs and use fields such as `["deadline", {"name":"Funding","terms":["scholarships","financial aid","funding"]}]`. Ask the assistant to cite each row, flag missing evidence, and check whether dates apply to the same intake. [How matching and limits work](docs/workflows-and-troubleshooting.md#compare-sources).

## Read and cite one PDF page

Ask your assistant to use `northbridge_read_public_page` with the following arguments.

```json
{"url":"https://arxiv.org/pdf/2206.01062","extract_pdf":true,"page":1,"maxChars":600}
```

Use `excerpt` for the extracted text and `citation.url` to open the [source page](https://arxiv.org/pdf/2206.01062#page=1). To continue on that page, send `nextOffset` as `charOffset`. For the next page, send `nextPage` as `page` and reset `charOffset` to zero. An image-only page returns `no_text`. See [reader limits and citation details](docs/workflows-and-troubleshooting.md#citations-and-continuation).

## Example Workflow (Two-Call Public Attachment to DOCX)

No Brave key or Chrome window is needed to read known public URLs:

> Use Northbridge to open `https://cse.sustech.edu.cn/en/graduate/3796.html` and find Annex 2. Open the returned DOCX with Northbridge and summarize its headings, minimum length, and signature fields with the final URL.

1. Find the attachment URL with `northbridge_read_public_page`:
   ```json
   {"url":"https://cse.sustech.edu.cn/en/graduate/3796.html","attachment":"Annex 2"}
   ```
2. Extract readable text, headings, and tables from the returned DOCX URL:
   ```json
   {"url":"https://gs.sustech.edu.cn/static/upload/file/20261102/17935877682607.docx","extract_docx":true,"maxChars":3000}
   ```

---

## Dedicated Chrome Control: Approve, Pause & Revoke

`northbridge-control` launches a visible Chrome window isolated to `%LOCALAPPDATA%\Northbridge\ResearchProfile` (shared default Chrome `User Data` profiles are rejected) alongside the loopback **Chrome Opt-In Control Console** (`http://127.0.0.1:<port>/control`):

1. **Start** by calling `northbridge_control_start` in MCP or running `.\node_modules\.bin\northbridge-control.cmd --url https://arxiv.org/` after npm installation.
2. **Approve**: Select a research tab in the Control Console and click **Select & Grant Control**. Agent self-approval (`approved: true` alone) is rejected.
3. **Pause & Handback**: Click **Pause Control** in the Console (or type `pause` in CLI), then **Resume Control** when ready. Sign-in screens, password inputs, and CAPTCHAs automatically pause (`paused_for_user`) so you complete them manually; Google automation blocks log diagnostics and return keyless fallbacks.
4. **Revoke**: Click **Revoke Control** (or type `revoke` in CLI) to end control immediately.

---

## Docs & Local Verification

- [Client Setup (VS Code, Codex, Antigravity, Cursor, Brave)](docs/client-setup.md)
- [Workflows, Demos & Troubleshooting](docs/workflows-and-troubleshooting.md)
- [Windows Permissions & Trade-Offs: MV3 Extension vs. CDP Adapter](docs/chrome-extension-vs-cdp-tradeoffs.md)
- [Pilot handoff](https://github.com/Sanidhya77/Northbridge-browser/blob/main/HANDOFF.md) and [benchmark notes](https://github.com/Sanidhya77/Northbridge-browser/blob/main/BENCHMARK.md)
- [MIT license](LICENSE)

From a GitHub clone, run these checks in PowerShell. The package test installs a temporary copy of the npm tarball and checks the browser dependency and MCP servers without a global Agent Browser installation.

```powershell
npm.cmd test
npm.cmd run test:package
npm.cmd run test:control
```
