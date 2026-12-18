const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { once } = require('events');
const { collectionKey, tryLock, claimWindow, withConfigLock } = require('../src/collectionLock');

let folder;
let key;
beforeEach(async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'naw-lock-'));
  key = await collectionKey(folder);
});
afterEach(async () => {
  await fs.rm(folder, { recursive: true, force: true });
});

test('a junction and the original folder share a single owner', async () => {
  const alias = path.join(folder, 'alias');
  const target = path.join(folder, 'target');
  await fs.mkdir(target);
  await fs.symlink(target, alias, 'junction');
  const focus = jest.fn();
  const release = await claimWindow(await collectionKey(target), focus);
  try {
    expect(await claimWindow(await collectionKey(alias), jest.fn())).toBeNull();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(await tryLock(await collectionKey(target))).toBeNull();
  } finally {
    release();
  }
});

test('a move excludes window opens until released', async () => {
  const release = await tryLock(key);
  try {
    await expect(claimWindow(key, jest.fn())).rejects.toThrow('busy');
  } finally {
    release();
  }
  const next = await claimWindow(key, jest.fn());
  next();
});

test('a crashed process leaves no collection lock behind', async () => {
  const child = spawn(process.execPath, ['-e', `
    require('./src/collectionLock').tryLock(process.argv[1]).then(() => process.send('ready'));
  `, key], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const exited = once(child, 'exit');
  try {
    await once(child, 'message');
    expect(await tryLock(key)).toBeNull();
  } finally {
    child.kill();
    await exited;
  }
  const release = await tryLock(key);
  release();
  expect(await fs.readdir(folder)).toEqual([]);
});

test('config updates serialize and release on error', async () => {
  const order = [];
  const first = withConfigLock(key, async () => {
    order.push(1);
    await new Promise(resolve => setTimeout(resolve, 30));
    order.push(2);
    throw new Error('failed save');
  });
  const second = withConfigLock(key, () => order.push(3));
  await expect(first).rejects.toThrow('failed save');
  await second;
  expect(order).toEqual([1, 2, 3]);
});
