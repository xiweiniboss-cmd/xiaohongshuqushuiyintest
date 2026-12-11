import { permitted } from './helpers/permit.mjs';
import {sqliteD1} from './helpers/d1.mjs';
// 分享域名白名单：App 新的 xhslink.cn 短链要认，冒充域名要拒。运行：node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../_worker.js', import.meta.url)), 'utf8');
const file = join(mkdtempSync(join(tmpdir(), 'xhs-')), 'w.mjs');
writeFileSync(file, src);
const mod = (await import(file)).default;

function memKV() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => void m.set(k, String(v)), delete: async (k) => void m.delete(k), list: async () => ({ keys: [...m.keys()].map((name) => ({ name })), list_complete: true }) };
}
const NOTE = '6a9d0eb2000000002a024480';
let calls = [];
globalThis.fetch = async (u, init = {}) => {
  const url = String(u && u.url ? u.url : u);
  calls.push(url);
  const h = new URL(url).hostname;
  if (h === 'xhslink.cn' || h === 'xhslink.com')
    return new Response('', { status: 302, headers: { location: `https://www.xiaohongshu.com/discovery/item/${NOTE}?xsec_source=app_share&xsec_token=TOKEN` } });
  return new Response('upstream broken', { status: 500 });
};
let n = 0;
async function parse(text) {
  calls = [];
  const env = { PARSE_DB:sqliteD1(), TURNSTILE_DISABLED: '1', FEEDBACK_KV: memKV(), ...permitted, REDFOX_API_KEY: 'fake', ASSETS: { fetch: async () => new Response('asset') } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const req = new Request('https://xiaohongshuqushuiyin.pages.dev/api/parse?url=' + encodeURIComponent(text), { headers: { 'cf-connecting-ip': '198.51.100.' + (++n) } });
  const r = await mod.fetch(req, env, ctx);
  return { status: r.status, body: await r.text(), calls };
}
const REJECT = '只支持小红书链接';

for (const link of [
  'https://xhslink.cn/o/AxnRePgIokn',
  'http://xhslink.cn/o/46qXj6whIts',
  'http://xhslink.com/o/8xYzAb',
  `https://www.xiaohongshu.com/explore/${NOTE}?xsec_token=T`,
  `https://www.rednote.com/explore/${NOTE}?xsec_token=T`,
]) {
  test('接受 ' + link, async () => {
    const r = await parse('93 【小红薯的笔记 | 小红书】 😆 Xy9Zw8 😆 ' + link + ' 复制本条信息，打开【小红书】App查看精彩内容！');
    assert.ok(!r.body.includes(REJECT), r.status + ' ' + r.body.slice(0, 160));
  });
}

test('xhslink.cn 短链会被跟随到 xiaohongshu.com 笔记页', async () => {
  const r = await parse('https://xhslink.cn/o/AxnRePgIokn');
  assert.ok(r.calls.some((u) => u.startsWith('https://xhslink.cn/o/AxnRePgIokn')), r.calls.join('\n'));
});

for (const link of [
  'https://xhslink.cn.evil.example/o/x',
  'https://evilxhslink.cn/o/x',
  'https://xhslink.cn-evil.com/o/x',
  'https://xhslink.co/o/x',
  'https://evil.example/?u=https://xhslink.cn/o/x',
]) {
  test('拒绝冒充域名 ' + link, async () => {
    const r = await parse(link);
    assert.equal(r.status, 400, r.body.slice(0, 160));
    assert.ok(r.body.includes(REJECT), r.body.slice(0, 160));
    assert.ok(!r.calls.some((u) => /evil|xhslink\.co\//.test(u)), '不该去抓冒充域名：' + r.calls.join(','));
  });
}

// 没写 https:// 的裸链接
for (const text of [
  'xhslink.cn/o/AxnRePgIokn',
  '93 【小红薯的笔记】 😆 Xy9Zw8 😆 xhslink.cn/o/AxnRePgIokn 复制本条信息，打开【小红书】App查看精彩内容！',
  `www.xiaohongshu.com/explore/${NOTE}?xsec_token=T`,
  'XHSLINK.COM/o/8xYzAb',
]) {
  test('裸链接补 https:// 后接受 ' + text.slice(0, 40), async () => {
    const r = await parse(text);
    assert.ok(!r.body.includes(REJECT) && !r.body.includes('没有找到'), r.status + ' ' + r.body.slice(0, 160));
    assert.ok(r.calls.length > 0 && r.calls.every((u) => /^https:\/\/((www\.)?(xhslink|xiaohongshu)\.(cn|com)|redfox\.hk)\//i.test(u)), r.calls.join('\n'));
  });
}
for (const text of [
  'xhslink.cn.evil.example/o/x',
  'evilxhslink.cn/o/x',
  'xhslink.cn-evil.com/o/x',
  'evil.example/?u=xhslink.cn/o/x',
  'evil.example/xhslink.cn/o/x',
  'user@xhslink.cn/o/x',
]) {
  test('裸链接冒充域名仍拒 ' + text, async () => {
    const r = await parse(text);
    assert.equal(r.status, 400, r.body.slice(0, 160));
    assert.ok(r.body.includes(REJECT) || r.body.includes('没有找到'), r.body.slice(0, 160));
    assert.equal(r.calls.length, 0, '不该去抓：' + r.calls.join(','));
  });
}
test('没有链接的文字仍提示没找到', async () => {
  const r = await parse('今天天气真好 3.5 分');
  assert.equal(r.status, 400);
  assert.ok(r.body.includes('没有找到'), r.body.slice(0, 160));
});

// 裸链接 / 带协议链接后面紧贴中文或全角标点时，不能把后面的字吃进网址
for (const [text, path] of [
  ['xhslink.cn/o/abc打开', '/o/abc'],
  ['https://xhslink.cn/o/abc打开', '/o/abc'],
  ['xhslink.cn/o/abc。打开App', '/o/abc'],
  ['复制xhslink.cn/o/abc，打开【小红书】', '/o/abc'],
  ['xhslink.cn/o/abc　打开', '/o/abc'],
]) {
  test('紧贴中文时截断 ' + text, async () => {
    const r = await parse(text);
    assert.ok(!r.body.includes(REJECT) && !r.body.includes('没有找到'), r.status + ' ' + r.body.slice(0, 160));
    const grabbed = r.calls.filter((u) => /xhslink\.cn/.test(u));
    assert.ok(grabbed.length > 0, '没去抓短链：' + r.calls.join('\n'));
    assert.ok(grabbed.every((u) => {
      const x = new URL(u);
      return x.pathname === path && !/[\u0080-\uFFFF]/.test(u);
    }), '链接不该带中文：' + grabbed.join('\n'));
  });
}

function installImageNoteMock(t, upstream) {
  const prior = globalThis.fetch;
  t.after(() => { globalThis.fetch = prior; });
  const requests = [];
  const link = 'https://xhslink.cn/o/' + (process.env.XHS_REGRESSION_SHORT_ID || 'fixture-image-note');
  const id = process.env.XHS_REGRESSION_NOTE_ID || NOTE;
  globalThis.fetch = async (url, init) => {
    const target = new URL(url);
    if (target.hostname === 'xhslink.cn') {
      return new Response(null, { status: 302, headers: {
        location: 'https://www.xiaohongshu.com/discovery/item/' + id +
          '?app_platform=ios&type=normal&xsec_token=token%2B%3D&xsec_source=app_share&share_id=not-needed',
      } });
    }
    assert.equal(target.hostname, 'redfox.hk');
    const call = { path: target.pathname, body: JSON.parse(init.body) };
    requests.push(call);
    return Response.json(upstream(call, requests.length));
  };
  return { requests, link, id };
}

test('图文短链先走笔记详情，保留 App 的令牌与分享来源', async (t) => {
  const { requests, link, id } = installImageNoteMock(t, () => ({
    code: 2000,
    data: { workTitle: '图文笔记', workImages: [{ urlDefault: 'https://sns-img-qc.xhscdn.com/photo' }] },
  }));
  const r = await parse('笔记分享 ' + link + ' 打开【小红书】');
  assert.equal(r.status, 200);
  assert.deepEqual(requests, [{
    path: '/story/api/xhsUser/queryWorkDetail',
    body: {
      workLink: 'https://www.xiaohongshu.com/explore/' + id + '?xsec_token=token%2B%3D&xsec_source=app_share',
      source: 'xhs-dl-pages',
    },
  }]);
  const body = JSON.parse(r.body);
  assert.equal(body.type, 'image');
  assert.equal(body.note_id, id);
  assert.equal(body.title, '图文笔记');
  assert.deepEqual(body.images.map((im) => im.url_webp), ['https://sns-img-qc.xhscdn.com/photo']);
});

test('图文首次未返回正文图片时用 ID 查询，不把头像当成解析结果', async (t) => {
  const { requests, link, id } = installImageNoteMock(t, (_, n) => ({
    code: 2000,
    data: n === 1 ? { avatar: 'https://sns-img-qc.xhscdn.com/avatar' } :
      { imageList: ['https://sns-img-qc.xhscdn.com/photo'] },
  }));
  const r = await parse(link);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].path, '/story/api/xhsUser/queryWorkDetail');
  assert.equal(requests[1].body.workId, id);
  assert.deepEqual(JSON.parse(r.body).images.map((im) => im.url_webp), ['https://sns-img-qc.xhscdn.com/photo']);
});

test('图文上游无图片：提示正确阶段，不返回上游原始消息或分享令牌', async (t) => {
  const { requests, link } = installImageNoteMock(t, () => ({ code: 5000, msg: 'provider internal data' }));
  const r = await parse(link);
  assert.equal(JSON.parse(r.body).ok, false);
  assert.match(JSON.parse(r.body).error, /已识别为小红书图文笔记/);
  assert.doesNotMatch(r.body, /provider internal data|token%/);
  assert.ok(requests.length <= 5);
});
