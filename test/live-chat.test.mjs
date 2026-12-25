import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqliteD1 } from './helpers/d1.mjs';
import worker from '../_worker.js';

const ORIGIN = 'https://xiaohongshuqushuiyin.pages.dev';
const ctx = { waitUntil() {} };
const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13]);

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

test('小红书解析站：在线对话收发、人机验证、防渗透拦截、桌宠素材读取与旧反馈接口下线', async () => {
  const db = sqliteD1();
  const r2 = makeR2({ 'pet/idle.webp': { data: new Uint8Array([0x52, 0x49, 0x46, 0x46]), type: 'image/webp' } });
  const env = {
    PARSE_DB: db,
    FEEDBACK_BUCKET: r2,
    TURNSTILE_DISABLED: '1',
    ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
  };

  // 1. 旧 /api/feedback 已移除
  const oldFb = await worker.fetch(new Request(ORIGIN + '/api/feedback', { method: 'POST' }), env, ctx);
  assert.equal(oldFb.status, 404);

  // 2. 桌宠素材读取
  const pet = await worker.fetch(new Request(ORIGIN + '/api/pet/idle.webp'), env, ctx);
  assert.equal(pet.status, 200);
  assert.equal(pet.headers.get('content-type'), 'image/webp');

  // 3. 伪造 PNG 魔数被拦截
  const badFd = new FormData();
  badFd.append('body', 'bad');
  badFd.append('image', new File([new TextEncoder().encode('<svg/>')], 'evil.png', { type: 'image/png' }));
  const badRes = await worker.fetch(new Request(ORIGIN + '/api/chat/send', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '198.51.100.8', origin: ORIGIN },
    body: badFd,
  }), env, ctx);
  assert.equal(badRes.status, 400);

  // 4. 访客发消息 + 带真实 PNG 截图
  const fd = new FormData();
  fd.append('body', '博士，这条笔记解析失败');
  fd.append('page', ORIGIN + '/');
  fd.append('image', new File([VALID_PNG], 'err.png', { type: 'image/png' }));
  const sendRes = await worker.fetch(new Request(ORIGIN + '/api/chat/send', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '198.51.100.8', origin: ORIGIN },
    body: fd,
  }), env, ctx);
  assert.equal(sendRes.status, 200);
  const cookie = (sendRes.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^cl_chat_auth=/);
  const sent = await sendRes.json();
  assert.equal(sent.ok, true);
  assert.match(sent.sessionId, /^ch_/);
  assert.match(sent.message.attKey, /^chat\//);

  // 5. 访客凭 token 拉取消息和凭 Cookie 查看截图（URL ?token= 不被接受）
  const msgRes = await worker.fetch(new Request(ORIGIN + '/api/chat/messages?sessionId=' + sent.sessionId, {
    headers: { 'X-Chat-Token': sent.token },
  }), env, ctx);
  const msgs = await msgRes.json();
  assert.equal(msgs.ok, true);
  assert.equal(msgs.messages.length, 1);

  const imgUrlTok = await worker.fetch(new Request(ORIGIN + '/api/chat/file?key=' + encodeURIComponent(sent.message.attKey) + '&sid=' + sent.sessionId + '&token=' + sent.token), env, ctx);
  assert.equal(imgUrlTok.status, 403);

  const imgRes = await worker.fetch(new Request(ORIGIN + '/api/chat/file?key=' + encodeURIComponent(sent.message.attKey) + '&sid=' + sent.sessionId, {
    headers: { Cookie: cookie },
  }), env, ctx);
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get('content-type'), 'image/png');

  // 6. 被拉黑的 IP 无法发言
  db.db.prepare("INSERT INTO blocklist (type, value, note, created_at) VALUES ('ip', '198.51.100.99', 'spam', 1)").run();
  const blk = await worker.fetch(new Request(ORIGIN + '/api/chat/send', {
    method: 'POST',
    headers: { 'cf-connecting-ip': '198.51.100.99', origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'spam' }),
  }), env, ctx);
  assert.equal(blk.status, 403);
});

test('前端页面已移除旧反馈表单并接入洛茜和可露希尔共用的桌宠组件', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const petJs = readFileSync(new URL('../pet-chat.js', import.meta.url), 'utf8');
  assert.ok(!html.includes('id="fbBtn"'), '旧反馈按钮应已删除');
  assert.ok(!html.includes('/api/feedback'), '旧反馈接口调用应已删除');
  assert.match(html, /src="\/pet-chat\.js(?:\?[^"]+)?"/, '应引入共用 pet-chat.js');
  assert.ok(petJs.includes('/rossi-pet.svg'), '应提供洛茜桌宠');
  const sprite = readFileSync(new URL('../rossi-pet.svg', import.meta.url), 'utf8');
  assert.match(sprite, /<animate attributeName="y"/, '保留眨眼');
  assert.doesNotMatch(sprite, /<animateTransform\b/, '移除持续重绘的全身形变');
  assert.ok(petJs.includes('博士，遇到什么问题了吗？'), '应包含可露希尔提示语');
  assert.ok(petJs.includes('我需要反馈'), '应包含我需要反馈按钮');
  assert.ok(petJs.includes('/api/turnstile-key'), '应包含发消息前人机验证');
});
