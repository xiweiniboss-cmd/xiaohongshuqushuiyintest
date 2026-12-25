import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { page, response, limit, flush } from './helpers/save-fixture.mjs';

const html = readFileSync('index.html','utf8');
function setup(media) {
  const p = page(media);
  const c = p.context;
  const url = 'https://media.test/video';
  const get = key => {
    const node = p.get(key);
    node.addEventListener = (k,fn) => { node['on'+k] = fn; };
    node.classList = {add(){}, remove(){}};
    return node;
  };
  Object.assign(c, {$:get, toast(){}, url});

  c.currentData = {video_url:url,title:'x',_sizeP:Promise.resolve(2048)};
  c.mediaProxy = u => '/api/media?url='+encodeURIComponent(u);
  c.openHttp = () => { p.opened = true; };
  runInNewContext(html.slice(html.indexOf('let sheetAction'),html.indexOf('function copyText(')),c);
  p.download = async () => {
    await c.downloadVideo();
    if (!c.window.JxVideoSave) await get('sheetConfirm').click();
  };
  p.trigger = get('dlVideoBtn');
  p.status = get('sheetProg');

  return p;
}

test('original download button reuses the File even when clicked later',async()=>{
  const p = setup(response());
  await p.download();
  await flush();
  await p.click('share');
  p.click('close');
  p.tick(4000);
  await p.download();
  await flush();
  await p.click('share');
  assert.equal(p.requests.length,1);
  assert.equal(p.shared.length,2);
  assert.equal(p.shared[0],p.shared[1]);
  assert.match(p.trigger.next.textContent,/再次保存/);
});

test('without the common script a misleading estimate cannot bypass the cap',async()=>{
  for (const length of [null,limit+1]) {
    const media = response(length,[limit,1]);
    const p = setup(media);
    delete p.context.window.JxVideoSave;
    await p.download();
    await flush();
    assert.equal(p.links.length,1);
    assert.match(p.links[0],/^\/api\/media\?/);
    assert.equal(media.state.cancels,1);
    assert.equal(media.state.reads,length ? 0 : 2);
    assert.equal(p.shared.length,0);
    p.tick(2000);
    assert.equal(p.timers.size,0);
  }
});

test('a truncated legacy response cannot complete or be shared',async()=>{
  const media = response(4096,[2048]);
  const p = setup(media);
  delete p.context.window.JxVideoSave;
  await p.download();
  await flush();
  assert.equal(media.state.releases,1);
  assert.doesNotMatch(p.status.textContent,/100%/);
  assert.equal(p.shared.length,0);
});

test('click does not wait for the size probe to finish',async()=>{
  const p=setup(response());
  p.context.currentData._sizeP=new Promise(()=>{});
  const action=p.download();
  await flush();
  assert.equal(p.requests.length,1);
  await action;
  await p.click('share');
  assert.equal(p.shared[0].size,2048);
});

test('gallery keeps source order with at most three concurrent requests',async()=>{
  const p=setup(), c=p.context;
  let active=0, max=0;
  c.fetch=async url=>{
    active++; max=Math.max(max, active);
    await flush();
    if(url.endsWith('0')) await flush();
    active--;
    const size = 1024+Number(url.at(-1));
    return new Response(new Uint8Array(size), {headers:{'content-type':'image/png'}});
  };
  const files=await c.prepareImages(Array.from({length:7},(_,i)=>({url_png:String(i)})),'photo');
  assert.equal(max,3);
  assert.deepEqual(Array.from(files,f=>f.size),Array.from({length:7},(_,i)=>1024+i));
  assert.equal(p.timers.size,0);
});

test('gallery rejects invalid lengths, error pages and oversized files without sharing',async()=>{
  for(const [type,length] of [['text/html',3],['image/jpeg',4],['image/png',limit+1]]) {
    const p=setup(), c=p.context;
    c.fetch=async()=>new Response('bad',{headers:{'content-type':type,'content-length':String(length)}});
    await assert.rejects(c.prepareImages([{url_png:'photo'}],'photo'));
    assert.equal(p.shared.length,0);
    assert.equal(p.timers.size,0);
  }
});

test('lazy size check and fallback retain the current media ETag', async () => {
  for (const legacy of [false, true]) {
    const media = response(1, [], 206);
    media.headers.set('Content-Range', 'bytes 0-0/2048');
    media.headers.set('ETag', '"current"');
    const p = setup(media);
    const c = p.context;
    c.currentData = { type: 'video', title: "a'b", video_url: c.url };
    c.requestAnimationFrame = () => {};
    runInNewContext(html.slice(html.indexOf('function esc(s)'), html.indexOf('// ---------- 灯箱')), c);
    c.renderResult(c.currentData);
    await flush();
    assert.equal(p.requests.length, 0);
    assert.match(p.get('result').innerHTML, /a&#39;b/);
    if (legacy) {
      delete c.window.JxVideoSave;
      await c.downloadVideo();
    } else {
      await p.get('checkSizeBtn').click();
    }
    assert.equal(p.requests.length, 1);
    assert.equal(p.requests[0].opts.headers.Range, 'bytes=0-0');
    assert.equal(c.currentData._videoETag, '"current"');
    assert.equal(c.currentData._videoSize, 2048);
  }
});
