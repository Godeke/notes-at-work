const SearchEnrichmentQueue = require('../src/searchEnrichmentQueue');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SearchEnrichmentQueue', () => {
  test('keeps only the newest pending job per slug', async () => {
    const first = deferred();
    const calls = [];
    let firstCall = true;

    const queue = new SearchEnrichmentQueue(async (job) => {
      calls.push(job);
      if (firstCall) {
        firstCall = false;
        await first.promise;
      }
    });

    queue.enqueue({ slug: 'alpha', value: 'first' });
    queue.enqueue({ slug: 'alpha', value: 'second' });
    queue.enqueue({ slug: 'beta', value: 'third' });
    queue.enqueue({ slug: 'beta', value: 'fourth' });

    expect(calls).toHaveLength(1);
    expect(calls[0].value).toBe('first');

    first.resolve();
    await queue.flush();

    expect(calls).toHaveLength(3);
    expect(calls[1]).toEqual(expect.objectContaining({ slug: 'alpha', value: 'second' }));
    expect(calls[2]).toEqual(expect.objectContaining({ slug: 'beta', value: 'fourth' }));
  });
});
