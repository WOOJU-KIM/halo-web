/**
 * Halo Web chunked-upload backend (tus protocol).
 *
 * Browser --(tus: POST/HEAD/PATCH chunks)--> this server --> disk (UPLOAD_DIR)
 *   -> on finish: move to COMPLETED_DIR with original filename
 *   -> optional: relay to an FTP target (basic-ftp) when FTP_* env is set.
 *
 * Chunks are streamed to disk by @tus/file-store; nothing is buffered in
 * memory, so multi-hundred-GB files only cost network + disk I/O.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server } from '@tus/server';
import { FileStore } from '@tus/file-store';
import { Client as FtpClient } from 'basic-ftp';

// ---------------------------------------------------------------------------
// Config (env only; secrets never hard-coded or logged)
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT ?? 8080);
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? './uploads');
const COMPLETED_DIR = path.resolve(process.env.COMPLETED_DIR ?? './completed');
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES ?? 300 * 1024 ** 3); // 300 GiB
const CORS_ORIGINS = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
// Optional shared-token auth. Unset = no auth (local dev only). Before any
// real deployment, set UPLOAD_TOKEN or replace requireToken() with proper
// session/JWT auth — this middleware is the slot for it.
const UPLOAD_TOKEN = process.env.UPLOAD_TOKEN ?? '';

const FTP = {
  host: process.env.FTP_HOST ?? '',
  port: Number(process.env.FTP_PORT ?? 21),
  user: process.env.FTP_USER ?? '',
  password: process.env.FTP_PASSWORD ?? '',
  remoteDir: process.env.FTP_REMOTE_DIR ?? '/',
  secure: process.env.FTP_SECURE === 'true',
};
const ftpRelayConfigured = Boolean(FTP.host && FTP.user);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(COMPLETED_DIR, { recursive: true });

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function sanitizeFilename(name: string | null | undefined, fallback: string): string {
  const base = path.basename((name ?? '').trim());
  const cleaned = base.replace(/[\0-\x1f\x7f/\\:*?"<>|]/g, '_').replace(/^\.+/, '');
  return cleaned || fallback;
}

async function uniquePath(dir: string, filename: string): Promise<string> {
  const ext = path.extname(filename);
  const stem = filename.slice(0, filename.length - ext.length);
  let candidate = path.join(dir, filename);
  for (let i = 1; fs.existsSync(candidate); i++) {
    candidate = path.join(dir, `${stem} (${i})${ext}`);
  }
  return candidate;
}

/** Relay a finished file to the FTP target. Fire-and-forget: a 300GB relay
 *  must not block the tus finish response. Result is logged. */
async function relayToFtp(localPath: string, filename: string, destination?: string | null) {
  if (!ftpRelayConfigured) {
    log(`[ftp] relay not configured (FTP_HOST/FTP_USER unset), keeping local file: ${localPath}`);
    return;
  }
  const remoteDir = destination?.startsWith('/') ? destination : FTP.remoteDir;
  const client = new FtpClient();
  try {
    await client.access({
      host: FTP.host,
      port: FTP.port,
      user: FTP.user,
      password: FTP.password,
      secure: FTP.secure,
    });
    await client.ensureDir(remoteDir);
    const remotePath = `${remoteDir.replace(/\/$/, '')}/${filename}`;
    log(`[ftp] relay start: ${localPath} -> ${FTP.host}:${FTP.port}${remotePath}`);
    await client.uploadFrom(localPath, remotePath);
    log(`[ftp] relay done: ${remotePath}`);
  } catch (err) {
    log(`[ftp] relay FAILED for ${filename}:`, err instanceof Error ? err.message : err);
  } finally {
    client.close();
  }
}

// ---------------------------------------------------------------------------
// tus server
// ---------------------------------------------------------------------------
const tusServer = new Server({
  path: '/files',
  datastore: new FileStore({ directory: UPLOAD_DIR }),
  maxSize: MAX_UPLOAD_BYTES,
  relativeLocation: true,
  allowedOrigins: CORS_ORIGINS,
  exposedHeaders: [
    'Upload-Offset',
    'Upload-Length',
    'Tus-Version',
    'Tus-Resumable',
    'Tus-Max-Size',
    'Tus-Extension',
    'Location',
  ],
  allowedHeaders: ['Authorization', 'Upload-Metadata', 'Upload-Length', 'Upload-Offset', 'Tus-Resumable', 'Content-Type'],
  onUploadCreate: async (_req, upload) => {
    log(
      `[tus] create id=${upload.id} size=${upload.size} filename=${upload.metadata?.filename ?? '-'} destination=${upload.metadata?.destination ?? '-'}`,
    );
    return {};
  },
  onUploadFinish: async (_req, upload) => {
    const filename = sanitizeFilename(upload.metadata?.filename, upload.id);
    const src = upload.storage?.path ?? path.join(UPLOAD_DIR, upload.id);
    const dest = await uniquePath(COMPLETED_DIR, filename);
    try {
      await fsp.rename(src, dest);
    } catch (err) {
      // Cross-device rename (different volumes): fall back to copy+unlink.
      if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
        await fsp.copyFile(src, dest);
        await fsp.unlink(src);
      } else {
        throw err;
      }
    }
    const { size } = await fsp.stat(dest);
    log(`[tus] finish id=${upload.id} filename=${filename} bytes=${size} -> ${dest}`);
    void relayToFtp(dest, path.basename(dest), upload.metadata?.destination);
    return {};
  },
});

tusServer.on('POST_TERMINATE', (_req, _res, id) => log(`[tus] terminated id=${id}`));

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');

app.use((req: Request, res: Response, next: NextFunction) => {
  const started = Date.now();
  res.on('finish', () => log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`));
  next();
});

// CORS for the JSON endpoints (tus routes handle their own CORS above).
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS' && !req.path.startsWith('/files')) {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,HEAD,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,Tus-Resumable,Upload-Length,Upload-Metadata,Upload-Offset');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
    return;
  }
  next();
});

/** Auth slot: shared bearer token when UPLOAD_TOKEN is set. */
function requireToken(req: Request, res: Response, next: NextFunction) {
  if (!UPLOAD_TOKEN) return next();
  if (req.headers.authorization === `Bearer ${UPLOAD_TOKEN}`) return next();
  res.status(401).json({ error: 'unauthorized' });
}

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'halo-web-upload-backend',
    tusEndpoint: '/files',
    maxUploadBytes: MAX_UPLOAD_BYTES,
    ftpRelayConfigured,
  });
});

/** List in-progress uploads (tus metadata) and completed files. */
app.get('/uploads', requireToken, async (_req, res) => {
  try {
    const inProgress: unknown[] = [];
    for (const entry of await fsp.readdir(UPLOAD_DIR)) {
      if (!entry.endsWith('.json')) continue;
      // Finished uploads keep their metadata file but the data file has been
      // moved to COMPLETED_DIR — don't list those as in-progress.
      if (!fs.existsSync(path.join(UPLOAD_DIR, entry.slice(0, -'.json'.length)))) continue;
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(UPLOAD_DIR, entry), 'utf8'));
        inProgress.push({
          id: meta.id,
          filename: meta.metadata?.filename ?? null,
          destination: meta.metadata?.destination ?? null,
          size: meta.size ?? null,
          offset: meta.offset ?? 0,
          createdAt: meta.creation_date ?? null,
        });
      } catch {
        /* skip unreadable metadata */
      }
    }
    const completed: unknown[] = [];
    for (const entry of await fsp.readdir(COMPLETED_DIR)) {
      const stat = await fsp.stat(path.join(COMPLETED_DIR, entry));
      if (stat.isFile()) {
        completed.push({ filename: entry, bytes: stat.size, modifiedAt: stat.mtime.toISOString() });
      }
    }
    res.json({ inProgress, completed });
  } catch (err) {
    log('[uploads] list failed:', err);
    res.status(500).json({ error: 'failed to list uploads' });
  }
});

// tus routes (creation / resume HEAD / PATCH chunks / termination).
const tusHandler = (req: Request, res: Response) => {
  tusServer.handle(req, res).catch((err) => {
    log('[tus] handler error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'tus handler error' });
  });
};
app.all('/files', requireToken, tusHandler);
app.all('/files/:id', requireToken, tusHandler);

app.use((_req, res) => res.status(404).json({ error: 'not found' }));

const server = app.listen(PORT, () => {
  log(`halo-web upload backend listening on :${PORT}`);
  log(`  tus endpoint : /files (max ${MAX_UPLOAD_BYTES} bytes)`);
  log(`  upload dir   : ${UPLOAD_DIR}`);
  log(`  completed dir: ${COMPLETED_DIR}`);
  log(`  cors origins : ${CORS_ORIGINS.join(', ')}`);
  log(`  auth         : ${UPLOAD_TOKEN ? 'bearer token required' : 'DISABLED (set UPLOAD_TOKEN before real deployment)'}`);
  log(`  ftp relay    : ${ftpRelayConfigured ? `${FTP.host}:${FTP.port}${FTP.remoteDir}` : 'not configured'}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    log(`received ${signal}, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
