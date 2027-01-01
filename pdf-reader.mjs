import { Worker, parentPort, workerData } from 'node:worker_threads';

// Only the HTTPS reader fetches data. Give the parser bytes, never a URL or path.
async function extractPage({ bytes, pageNumber }) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: bytes, verbosity: 0, useWorkerFetch: false, useWasm: false,
    disableFontFace: true, useSystemFonts: false, stopAtErrors: true
  });
  try {
    const doc = await task.promise;
    const pageCount = doc.numPages;
    if (pageNumber > pageCount) return { status: 'page_out_of_range', pageCount };
    const page = await doc.getPage(pageNumber);
    const { items } = await page.getTextContent();
    const parts = [];
    let length = 0;
    for (const item of items) {
      if (typeof item.str !== 'string') continue;
      length += item.str.length + 1;
      if (length > 500_000) return { status: 'too_large', pageCount };
      parts.push(item.str, item.hasEOL ? '\n' : '');
    }
    const text = parts.join('').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
    if (!text) return { status: 'no_text', pageCount, reason: 'No selectable text on this page. OCR is unavailable.' };
    const metadata = await doc.getMetadata().catch(() => null);
    const title = String(metadata?.info?.Title || '').trim().slice(0, 220);
    return { status: 'readable', pageCount, text, title };
  } catch (error) {
    return { status: error.name === 'PasswordException' ? 'encrypted_pdf' : 'invalid_pdf' };
  } finally {
    await task.destroy();
  }
}

if (parentPort && workerData?.northbridgePdf) {
  parentPort.postMessage(await extractPage(workerData));
}

let active = 0;
export async function readPdfPage(buffer, pageNumber, signal) {
  if (signal.aborted) return { status: 'timeout' };
  if (!buffer.subarray(0, 1024).includes('%PDF-')) return { status: 'invalid_pdf' };
  if (active >= 2) return { status: 'pdf_busy' };
  active++;
  let worker;
  let abort;
  try {
    const bytes = new Uint8Array(buffer);
    worker = new Worker(new URL(import.meta.url), {
      workerData: { northbridgePdf: true, bytes, pageNumber },
      transferList: [bytes.buffer], execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
      // Third-party diagnostics must never enter the stdio MCP stream.
      stdout: true, stderr: true
    });
    worker.stdout.resume();
    worker.stderr.resume();
    return await new Promise(resolve => {
      abort = () => resolve({ status: 'timeout' });
      signal.addEventListener('abort', abort, { once: true });
      worker.once('message', resolve);
      worker.once('error', err => resolve({
        status: err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'too_large' : 'pdf_error'
      }));
      worker.once('exit', () => resolve({ status: 'pdf_error' }));
    });
  } catch {
    return { status: 'pdf_error' };
  } finally {
    if (abort) signal.removeEventListener('abort', abort);
    await worker?.terminate();
    active--;
  }
}
