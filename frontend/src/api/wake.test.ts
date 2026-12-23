import { describe, expect, it, vi } from 'vitest';
import { waitForServer } from './wake';

describe('waitForServer', () => {
  it('keeps trying until a sleeping server answers', async () => {
    const isUp = vi.fn().mockRejectedValueOnce(new Error('503')).mockRejectedValueOnce(new Error('503')).mockResolvedValue('ok');
    await waitForServer(isUp, { pauseMs: 1 });
    expect(isUp).toHaveBeenCalledTimes(3);
  });

  it('gives up with a message for the visitor', async () => {
    await expect(waitForServer(() => Promise.reject(new Error('down')), { timeoutMs: 5, pauseMs: 2 })).rejects.toThrow('did not answer');
  });
});
