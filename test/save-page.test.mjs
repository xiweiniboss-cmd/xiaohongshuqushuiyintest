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
