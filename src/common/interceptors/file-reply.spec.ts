/// <reference types="jest" />

import { Logger, StreamableFile } from '@nestjs/common';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AddressInfo } from 'node:net';
import http from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { prepareFileReply } from './file-reply';

/** Stands in for an R2 object body: a chunk every few ms, or a failure after `failAfter` chunks. */
function r2Body(failAfter?: number) {
  let chunks = 0;
  return new Readable({
    read() {
      chunks += 1;
      if (failAfter !== undefined && chunks > failAfter) {
        this.destroy(new Error('aborted'));
        return;
      }
      setTimeout(() => this.push(Buffer.alloc(64 * 1024, 1)), 10);
    },
  });
}

/**
 * A real server that answers like Nest does for a StreamableFile route: wait `delayMs` (DB + R2),
 * run prepareFileReply, then hand the result to Nest's own ExpressAdapter.reply.
 */
async function serve(body: Readable, delayMs: number, abortAfterMs?: number) {
  const adapter = new ExpressAdapter();
  let replyError: unknown;
  let replied!: () => void;
  const done = new Promise<void>((resolve) => (replied = resolve));
  const server = http.createServer((_req, res) => {
    void sleep(delayMs).then(() => {
      try {
        const file = prepareFileReply(
          new StreamableFile(body, { type: 'image/png' }),
          res,
        );
        // Nest's reply calls Express' res.send(), which a bare node response lacks.
        Object.assign(res, { send: () => res.end() });
        adapter.reply(res, file);
      } catch (err) {
        replyError = err;
      }
      res.once('close', replied);
      if (res.destroyed) replied();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;

  const controller = new AbortController();
  if (abortAfterMs !== undefined)
    setTimeout(() => controller.abort(), abortAfterMs);
  const status = await fetch(`http://127.0.0.1:${port}/`, {
    signal: controller.signal,
  })
    .then(async (r) => (await r.arrayBuffer(), r.status))
    .catch(() => 'aborted' as const);

  await done;
  await sleep(50); // let the pipeline callback run
  server.close();
  return { status, replyError };
}

describe('prepareFileReply', () => {
  let logged: jest.SpyInstance;
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => logged.mockRestore());

  it('streams the file when the client stays', async () => {
    const body = Readable.from([Buffer.from('png bytes')]);
    const { status, replyError } = await serve(body, 0);
    expect(replyError).toBeUndefined();
    expect(status).toBe(200);
    expect(logged).not.toHaveBeenCalled();
  });

  it('closes the R2 stream and logs nothing when the client left before the file opened', async () => {
    const body = r2Body();
    const { status, replyError } = await serve(body, 150, 30);
    expect(status).toBe('aborted');
    expect(replyError).toBeUndefined();
    expect(body.destroyed).toBe(true);
    expect(logged).not.toHaveBeenCalled();
  });

  it('logs nothing when the client leaves during the transfer', async () => {
    const body = r2Body();
    const { status } = await serve(body, 0, 80);
    expect(status).toBe('aborted');
    expect(body.destroyed).toBe(true);
    expect(logged).not.toHaveBeenCalled();
  });

  it('still logs a failure of R2 while the client is there', async () => {
    await serve(r2Body(3), 0);
    expect(logged).toHaveBeenCalledWith('aborted', expect.any(String));
  });
});
