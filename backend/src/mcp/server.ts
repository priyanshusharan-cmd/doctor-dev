import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { createMcpHandler } from './protocol';
import { createToolHost } from './tools';

/** Serve MCP on a pair of streams until the input closes. Only protocol messages are written. */
export async function serveMcp(cwd: string, input: Readable = process.stdin, output: Writable = process.stdout): Promise<void> {
  const handle = createMcpHandler(createToolHost(cwd));
  const pending = new Set<Promise<void>>();
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    // Requests run side by side: a ping is answered while a scan is still going
    const task: Promise<void> = handle(line).then((reply) => { if (reply !== null) output.write(`${reply}\n`); }).finally(() => pending.delete(task));
    pending.add(task);
  }
  await Promise.all(pending);
}
