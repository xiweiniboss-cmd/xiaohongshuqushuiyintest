import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../_worker.js';
const dispatch = request => worker.fetch(request,{},{waitUntil(){}});

const source = 'https://v.xhscdn.com/test.mp4';
const url = new URL('https://example.com/api/media?download=1');
url.searchParams.set('url',source);
const get = (range='bytes=5-8') => dispatch(new Request(url,{
  headers:{Range:range,'If-Range':'"v1"',Cookie:'private=1'}
}));

test('single range and If-Range survive the download proxy without forwarding cookies',async t=>{
  let upstream;
  t.mock.method(globalThis,'fetch', async (_,init)=>{
    upstream = new Headers(init.headers);
    return new Response('test',{status:206,headers:{ETag:'"v1"','Content-Range':'bytes 5-8/9',
      'Content-Type':'video/mp4','Set-Cookie':'should-not-leak=1','Content-Length':'4'}});
  });
  const r = await get();
  assert.equal(r.status,206);
  assert.equal(upstream.get('Range'),'bytes=5-8');
  assert.equal(upstream.get('If-Range'),'"v1"');
  assert.equal(upstream.get('Accept-Encoding'),'identity');
  assert.equal(upstream.has('cookie'),false);
  assert.equal(r.headers.get('ETag'),'"v1"');
  assert.equal(r.headers.get('Content-Range'),'bytes 5-8/9');
  assert.equal(r.headers.has('Set-Cookie'),false);
  assert.equal(await r.text(),'test');
});

test('proxy drops invalid ranges, does not advertise encoded offsets, and handles upstream failures',async t=>{
  let headers;
  t.mock.method(globalThis,'fetch',async (_,init)=>{
    headers = new Headers(init.headers);
    return new Response('test',{headers:{ETag:'"v1"','Content-Encoding':'gzip','Content-Length':'4'}});
  });
  const r = await get('bytes=-');
  assert.equal(r.status,200);
  assert.equal(headers.has('range'),false);
  assert.equal(headers.has('if-range'),false);
  assert.equal(r.headers.has('etag'),false);
  assert.equal(r.headers.has('content-length'),false);
  await r.body.cancel();
  globalThis.fetch.mock.mockImplementation(async ()=>{throw Error('offline');});
  assert.equal((await get()).status,502);
});

test('416 retains valid total size and releases the error body', async t=>{
  let cancelled = false;
  t.mock.method(globalThis,'fetch',async ()=>new Response(new ReadableStream({
    cancel(){cancelled=true;}
  }),{status:416,headers:{'Content-Range':'bytes */2'}}));
  const r = await get();
  assert.equal(r.status,416);
  assert.equal(r.headers.get('content-range'),'bytes */2');
  assert.equal(cancelled,true);
});

test('partial media must match the requested offset and identify the exact bytes', async t => {
  let cancelled = 0;
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const headers of [
    { 'Content-Range': 'bytes 5-8/9', 'Content-Encoding': 'gzip' },
    { 'Content-Range': 'bytes 4-7/9' },
    { 'Content-Range': 'bytes 5-8/9', 'Content-Length': '3' },
    { 'Content-Range': 'bytes 5-9/9' },
    {},
  ]) {
    fetch.mock.mockImplementation(async () => new Response(new ReadableStream({
      cancel() { cancelled++; },
    }), { status: 206, headers: { 'Content-Type': 'video/mp4', ...headers } }));
    const response = await get('bytes=5-8');
    if (response.status !== 502) await response.body?.cancel();
    assert.equal(response.status, 502);
    assert.equal(response.headers.has('content-range'), false);
  }
  assert.equal(cancelled, 5);
  fetch.mock.mockImplementation(async () => new Response('test', {status:206, headers:{
    'Content-Range':'bytes 5-8/9', 'Content-Type':'video/mp4', 'Content-Length':'4',
  }}));
  const suffix = await get('bytes=-4');
  assert.equal(suffix.status, 206);
  assert.equal(await suffix.text(), 'test');
});
