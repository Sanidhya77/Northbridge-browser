import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import manifest from './package.json' with { type: 'json' };

function npm(cwd, ...args) {
  return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd, encoding: 'utf8', windowsHide: true, timeout: 90_000
  });
}

async function checkServer(script, expected, options) {
  const proc = spawn(process.execPath, [script], { ...options, stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(proc, 'close');
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const timer = setTimeout(() => proc.kill(), 15_000);
  const send = msg => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  async function request(id, method, params = {}) {
    send({ id, method, params });
    const line = await lines.next();
    assert.ok(!line.done, script + ' closed before replying to ' + method);
    const reply = JSON.parse(line.value);
    assert.equal(reply.id, id);
    assert.equal(reply.error, undefined);
    return reply.result;
  }
  try {
    const init = await request(1, 'initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'package-test', version: '1' }
    });
    assert.equal(init.serverInfo.version, manifest.version);
    send({ method: 'notifications/initialized' });
    const result = await request(2, 'tools/list');
    for (const name of [expected].flat()) {
      assert.ok(result.tools?.some(t => t.name === name), script + ' missing ' + name);
    }
  } finally {
    proc.stdin.end();
    const [code] = await closed;
    clearTimeout(timer);
    assert.equal(code, 0, script + ' failed to shut down cleanly');
  }
}

test('installed npm tarball works without global agent-browser', { skip: process.platform !== 'win32' }, async t => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'Northbridge Rīga '));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  writeFileSync(path.join(cwd, 'package.json'), '{"private":true}');
  const [packed] = JSON.parse(npm(import.meta.dirname, 'pack', '--ignore-scripts', '--json', '--pack-destination', cwd));
  npm(cwd, 'install', '--no-audit', '--no-fund', '--prefer-offline', '--no-save', './' + packed.filename);

  // A desktop MCP client runs node directly, outside npm's augmented PATH.
  const root = path.join(cwd, 'node_modules', manifest.name);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toUpperCase() === 'PATH') delete env[key];
  env.PATH = path.join(process.env.SystemRoot, 'System32');
  const options = { cwd, env, windowsHide: true };
  const entry = name => path.join(root, manifest.bin[name]);
  const { readPdfPage } = await import(pathToFileURL(path.join(root, 'pdf-reader.mjs')));
  const handbook = readFileSync(new URL('./fixtures/handbook.pdf', import.meta.url));
  const pdf = await readPdfPage(handbook, 2, AbortSignal.timeout(12_000));
  assert.equal(pdf.status, 'readable');
  assert.match(pdf.text, /Submit by 21 May 2027/);
  const browser = await import(pathToFileURL(path.join(root, 'scopus-workflow.mjs')));
  const binary = browser.findAgentBrowserBinary();
  assert.ok(path.isAbsolute(binary), 'Use the installed dependency instead of PATH');
  const version = execFileSync(binary, ['--version'], options).toString().trim();
  assert.equal(version, 'agent-browser ' + manifest.dependencies['agent-browser']);
  const client = browser.createMcpClient();
  try {
    await client.init();
  } finally {
    await client.close();
  }
  await checkServer(path.join(root, 'bin/northbridge-research.js'), 'agent_browser_open', options);
  await checkServer(entry('northbridge-summarize-mcp'), ['northbridge_read_public_page', 'northbridge_compare_sources'], options);
  await checkServer(entry('northbridge-control-mcp'), 'northbridge_control_start', options);
  assert.match(execFileSync(process.execPath, [entry('northbridge-control'), '--help'], options).toString(), /Usage:/);
});
