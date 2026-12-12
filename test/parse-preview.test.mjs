import { permitted } from './helpers/permit.mjs';
// 解析记录预览卡片（parse-log v3）：成功解析时把封面 / 标题 / 类型写进 D1 parse_log；线上库没迁移时照样能写。运行：node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const src = readFileSync(fileURLToPath(new URL('../_worker.js', import.meta.url)), 'utf8');
const file = join(mkdtempSync(join(tmpdir(), 'pv-')), 'w.mjs');
writeFileSync(file, src);
const worker = (await import(file)).default;

const BASE = `CREATE TABLE parse_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, site TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', ok INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', device_id TEXT NOT NULL DEFAULT '', ua TEXT NOT NULL DEFAULT '', fp TEXT NOT NULL DEFAULT '');
CREATE TABLE blocklist (type TEXT NOT NULL, value TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY (type, value));
CREATE TABLE rate_counter (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, exp INTEGER NOT NULL DEFAULT 0);`;
const MIGRATION = `ALTER TABLE parse_log ADD COLUMN cover TEXT DEFAULT ''; ALTER TABLE parse_log ADD COLUMN title TEXT DEFAULT ''; ALTER TABLE parse_log ADD COLUMN media TEXT DEFAULT '';`;
function fakeD1(migrated) {
  const db = new DatabaseSync(':memory:');
  db.exec(BASE); if (migrated) db.exec(MIGRATION);
  return { db, prepare(sql) {
    let args = [];
    const st = { bind(...a) { args = a; return st; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async first() { return db.prepare(sql).get(...args) || null; },
      async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; } };
    return st;
  } };
}
let ipN = 10;
async function run(d1, data, failure, link = LINK, calls = []) {
  const jobs = []; const ctx = { waitUntil: (p) => jobs.push(p) };
  const orig = globalThis.fetch;
  globalThis.fetch = async (u) => {
    const target = String(u && u.url ? u.url : u);
    if (target.includes('/story/api/')) {
      calls.push(new URL(target).pathname);
      return failure?.(target) || new Response(JSON.stringify({ code: 2000, data }));
    }
    return new Response('', { status: 404 });
  };
  try {
    const r = new Request('https://example-site.pages.dev/api/parse?url=' + encodeURIComponent(link), { headers: { 'cf-connecting-ip': '198.51.100.' + (ipN++), 'x-device-id': '11111111-2222-4333-8444-555555555555' } });
    Object.defineProperty(r, 'cf', { value: { country: 'CN' } });
    const resp = await worker.fetch(r, { TURNSTILE_DISABLED: '1', PARSE_DB: d1, ...permitted, REDFOX_API_KEY: 'fake' }, ctx);
    while (jobs.length) await jobs.shift();
    return resp;
  } finally { globalThis.fetch = orig; }
}
const LINK = 'https://www.xiaohongshu.com/explore/0123456789abcdef01234567';

test('小红书图文没有封面字段：用第一张图', async () => {
  const d1 = fakeD1(true);
  const r = await run(d1, { title: '小红书笔记', desc: '正文', images_list: ['https://sns-img-qc.xhscdn.com/a', 'https://sns-img-qc.xhscdn.com/b'] });
  assert.equal(r.status, 200, await r.clone().text());
  const row = d1.db.prepare('SELECT ok, cover, title, media FROM parse_log').get();
  assert.deepEqual({ ...row }, { ok: 1, cover: 'https://sns-img-qc.xhscdn.com/a', title: '小红书笔记', media: 'images' });
});

test('线上库还没迁移：照样记一行（退回旧列），解析响应不受影响', async () => {
  const d1 = fakeD1(false);
  const r = await run(d1, { title: 't', images_list: ['https://sns-img-qc.xhscdn.com/a'] });
  assert.equal(r.status, 200);
  const rows = d1.db.prepare('SELECT ok FROM parse_log').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ok, 1);
});


test('上游鉴权失败保留准确后台状态码，但不会公开或记录原始响应', async () => {
  const d1 = fakeD1(true);
  let calls = 0;
  const r = await run(d1, null, () => {
    calls++;
    return Response.json({ code: '4001', msg: 'sensitive literal https://example.org/?secret=abc' });
  });
  const result = await r.json();
  assert.equal(result.ok, false);
  assert.match(result.error, /上游凭证验证失败/);
  assert.equal(calls, 1, '确定凭证失败时不再尝试其他计费请求');
  const row = d1.db.prepare('SELECT ok, reason FROM parse_log').get();
  assert.equal(row.ok, 0);
  assert.equal(row.reason, 'XHS note:other:no_token / download:auth:200:4001');
  assert.doesNotMatch(JSON.stringify([result, row]), /sensitive literal|secret=abc/);
});

test('网关直接返回非 JSON 的 429 仍给出上游限流提示', async () => {
  const d1 = fakeD1(true);
  let calls = 0;
  const r = await run(d1, null, () => {
    calls++;
    return new Response('slow down', { status: 429 });
  });
  assert.match((await r.json()).error, /上游解析服务暂时限流/);
  assert.equal(calls, 1);
  const row = d1.db.prepare('SELECT reason FROM parse_log').get();
  assert.match(row.reason, /rate_limit:429/);
});

test('小红书带分享令牌的图文笔记先调用 queryWorkDetail', async () => {
  const d1 = fakeD1(true);
  const calls = [];
  const share = LINK + '?xsec_token=test-token&type=normal&xsec_source=app_share';
  const r = await run(d1, {
    title: '图文笔记',
    images_list: ['https://sns-img-qc.xhscdn.com/a'],
  }, null, share, calls);
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(calls, ['/story/api/xhsUser/queryWorkDetail']);
  assert.equal((await r.json()).type, 'image');
});

test('小红书视频笔记调用 videoDownload/xhs', async () => {
  const d1 = fakeD1(true);
  const calls = [];
  const r = await run(d1, {
    title: '视频笔记',
    video_url: 'https://sns-video-hw.xhscdn.com/test.mp4',
  }, null, LINK, calls);
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(calls, ['/story/api/parseWork/videoDownload/xhs']);
  assert.equal((await r.json()).type, 'video');
});
