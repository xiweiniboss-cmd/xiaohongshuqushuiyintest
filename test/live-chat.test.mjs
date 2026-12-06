import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqliteD1 } from './helpers/d1.mjs';
import worker from '../_worker.js';

const ORIGIN = 'https://xiaohongshuqushuiyin.pages.dev';
const ctx = { waitUntil() {} };

function makeR2(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    async get(k) {
      const o = m.get(k);
      return o ? { body: o.data, size: o.data.length, httpMetadata: { contentType: o.type } } : null;
    },
    async put(k, val, opts) {
      let data = val;
      if (val && typeof val.getReader === 'function') {
        const reader = val.getReader();
        const chunks = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
        }
        const total = chunks.reduce((a, c) => a + c.byteLength, 0);
        data = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { data.set(c, off); off += c.byteLength; }
      }
      m.set(k, { data, type: (opts && opts.httpMetadata && opts.httpMetadata.contentType) || 'application/octet-stream' });
    },
    async delete(k) { m.delete(k); },
  };
}

test('小红书解析站：在线对话收发、拉黑拦截、桌宠素材读取与旧反馈接口下线', async () => {
  const db = sqliteD1();
  const r2 = makeR2({ 'pet/idle.webp': { data: new Uint8Array([0x52, 0x49, 0x46, 0x46]), type: 'image/webp' } });
  const env = {
    PARSE_DB: db,
    FEEDBACK_BUCKET: r2,
    ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
  };

  // 1. 旧 /api/feedback 已移除
  const oldFb = await worker.fetch(new Request(ORIGIN + '/api/feedback', { method: 'POST' }), env, ctx);
  assert.equal(oldFb.status, 404);

  // 2. 桌宠素材读取
  const pet = await worker.fetch(new Request(ORIGIN + '/api/pet/idle.webp'), env, ctx);
  assert.equal(pet.status, 200);
  assert.equal(pet.headers.get('content-type'), 'image/webp');

  // 3. 访客发消息 + 带截图
  const fd = new FormData();
  fd.append('body', '博士，这条笔记解析失败');
  fd.append('page', ORIGIN + '/');
  fd.append('image', new File([new Uint8Array([1, 2, 3, 4])], 'err.png', { type: 'image/png' }));
  const sendRes = await worker.fetch(new Request(ORIGIN + '/api/chat/send', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '198.51.100.8', origin: ORIGIN },
    body: fd,
  }), env, ctx);
  assert.equal(sendRes.status, 200);
  const sent = await sendRes.json();
  assert.equal(sent.ok, true);
  assert.match(sent.sessionId, /^ch_/);
  assert.match(sent.message.attKey, /^chat\//);

  // 4. 访客凭 token 拉取消息和查看截图
  const msgRes = await worker.fetch(new Request(ORIGIN + '/api/chat/messages?sessionId=' + sent.sessionId, {
    headers: { 'X-Chat-Token': sent.token },
  }), env, ctx);
  const msgs = await msgRes.json();
  assert.equal(msgs.ok, true);
  assert.equal(msgs.messages.length, 1);

  const imgRes = await worker.fetch(new Request(ORIGIN + '/api/chat/file?key=' + encodeURIComponent(sent.message.attKey) + '&sid=' + sent.sessionId + '&token=' + sent.token), env, ctx);
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get('content-type'), 'image/png');

  // 5. 被拉黑的 IP 无法发言
  db.db.prepare("INSERT INTO blocklist (type, value, note, created_at) VALUES ('ip', '198.51.100.99', 'spam', 1)").run();
  const blk = await worker.fetch(new Request(ORIGIN + '/api/chat/send', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '198.51.100.99', origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'spam' }),
  }), env, ctx);
  assert.equal(blk.status, 403);
});

test('前端页面已移除旧反馈表单并包含可露希尔桌宠与在线对话入口', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('id="fbBtn"'), '旧反馈按钮应已删除');
  assert.ok(!html.includes('/api/feedback'), '旧反馈接口调用应已删除');
  assert.ok(html.includes('id="clPetWrap"'), '应包含可露希尔桌宠容器');
  assert.ok(html.includes('博士，遇到什么问题了吗？'), '应包含可露希尔提示语');
  assert.ok(html.includes('我需要反馈'), '应包含我需要反馈按钮');
  assert.ok(html.includes('/api/chat/send'), '应包含在线对话接口调用');
});
