import { Logger, StreamableFile } from '@nestjs/common';
import type { ServerResponse } from 'node:http';

const logger = new Logger('StreamableFile');

/**
 * Readies a file for Nest to stream, for a client that may already have gone. Browsers cancel
 * image requests all the time (the panels abort an image's fetch when it unmounts), often while the
 * file is still being opened in R2.
 * - Gone before the file opened: the R2 stream is closed here, so its connection goes back to the
 *   pool, and nothing is sent (Nest would throw ERR_STREAM_UNABLE_TO_PIPE and keep the stream open).
 * - Gone during the transfer: Nest closes the R2 stream; the error that follows is not logged.
 * A failure of R2 itself, while the client is still there, is still logged.
 */
export function prepareFileReply(
  file: StreamableFile,
  response: ServerResponse,
): StreamableFile | undefined {
  const stream = file.getStream();
  if (response.destroyed) {
    stream.on('error', () => {}).destroy();
    return undefined;
  }

  // Client gone: the response closes first, and the R2 stream fails after it.
  // R2 failure: the R2 stream fails first, and the response is closed after it.
  let sourceFailed = false;
  let clientLeft = false;
  stream.on('error', () => (sourceFailed = true));
  response.once('close', () => {
    clientLeft = !response.writableFinished && !sourceFailed;
  });
  return file.setErrorLogger((err) => {
    if (!clientLeft) logger.error(err.message, err.stack);
  });
}
