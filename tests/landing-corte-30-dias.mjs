import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import chromium from '@sparticuz/chromium';
import {chromium as playwright} from 'playwright-core';

const [artifact, output] = process.argv.slice(2);
assert.ok(artifact && output && process.argv.length === 4, 'usage: node tests/landing-corte-30-dias.mjs HTML EVIDENCE');
const url = pathToFileURL(resolve(artifact)).href;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const html = readFileSync(artifact, 'utf8');
const demo = readFileSync(new URL('../dist/lavic-demo-10.1.html', import.meta.url));
const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
mkdirSync(output, {recursive:true});
const browser = await playwright.launch({executablePath:process.env.CHROMIUM_BIN || await chromium.executablePath(),
  // Use Playwright defaults, not the package's web-security relaxations.
  args:['--disable-gpu','--disable-software-rasterizer','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>']});
const requests = [], errors = [], observations = [], captures = [];
const sizes = [[800,320],[844,390],[767,320],[768,320],[320,640],[320,360],[640,320],[390,844],[768,900],[1440,900]];
const labels = ['Destacar impacto à vista','Destacar pagamento após 30 dias'];
const selectors = ['[data-fact="cash"]','[data-fact="future"]'];
async function audit(target) {
  await target.evaluate(axe);
  const result = await target.evaluate(async () => {
    const {testEngine, violations, incomplete, passes} = await axe.run();
    return {version:testEngine.version, violations:violations.map(r => [r.id,r.nodes.map(n => n.target)]),
      incomplete:incomplete.map(r => r.id), passes:passes.length};
  });
  assert.deepEqual(result.violations, []);
  return result;
}
async function shot(page, name) {
  const bytes = await page.screenshot({path:resolve(output, `${name}.png`)});
  captures.push({name, viewport:page.viewportSize(), sha256:sha(bytes)});
}
async function setup(options) {
  const context = await browser.newContext(options);
  await context.route(/^(https?|wss?):/, route => {requests.push(route.request().url()); return route.abort();});
  context.on('request', req => {if (/^(https?|wss?):/.test(req.url()) || (req.url().startsWith('file:') && req.url() !== url)) requests.push(req.url());});
  const page = await context.newPage();
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', entry => {if (entry.type() === 'error') errors.push(entry.text());});
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', {urls:['http://*','https://*','ws://*','wss://*']});
  cdp.on('Network.requestWillBeSent', ({request}) => {if (/^(https?|wss?):/.test(request.url)) requests.push(request.url);});
  return {context,page,cdp};
}
const focus = el => el === el.ownerDocument.activeElement && el.matches(':focus-visible');
async function tab(page, target, key = 'Tab', limit = 80) {
  for (let n = 0; n < limit && !await target.evaluate(focus); n++) await page.keyboard.press(key);
  assert.ok(await target.evaluate(focus), `visible keyboard focus: ${await target.textContent()}`);
  assert.ok(await target.evaluate(el => {
    const {left,top,width,height} = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left + width/2, top + height/2)) && getComputedStyle(el).outlineStyle !== 'none';
  }), `focused control is not obscured: ${await target.textContent()}`);
}
async function ready(page) {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
}
const readFacts = page => page.locator('.example .amount, #worst-day, [data-fact="future"], #horizon-note').evaluateAll(nodes => nodes.map(el => {
  const range = document.createRange();
  range.selectNodeContents(el);
  const {x,y,width,height} = el.getBoundingClientRect();
  return {text:el.textContent.trim(), box:[x,y+scrollY,width,height], lines:range.getClientRects().length,
    visible:getComputedStyle(el).visibility === 'visible' && +getComputedStyle(el).opacity === 1};
}));
const pressed = page => page.getByRole('button', {name:/^Destacar/}).evaluateAll(nodes => nodes.map(el => el.getAttribute('aria-pressed')));
const active = page => page.evaluate(() => document.getAnimations().map(a => ({fact:a.effect.target.previousElementSibling.dataset.fact,
  duration:a.effect.getTiming().duration})));

async function pointer(page, cdp, i, {clipped = false, partial = false, touch = false, capture} = {}) {
  const target = page.locator(selectors[i]);
  const control = page.getByRole('button', {name:labels[i],exact:true});
  // Set only the starting scroll position. Use raw pointer coordinates afterwards so
  // Playwright cannot auto-scroll the control or bring its data into view.
  if (clipped) await control.evaluate(el => window.scrollTo(0, scrollY + el.getBoundingClientRect().top + 8));
  else if (!i) await control.evaluate((el,delta) => window.scrollTo(0, scrollY + el.getBoundingClientRect().bottom - innerHeight + delta), partial ? -12 : 8);
  else if (await page.evaluate(() => innerWidth < 768)) await target.evaluate(el => window.scrollTo(0, scrollY + el.getBoundingClientRect().top - 46));
  const rect = await control.boundingBox();
  const height = await page.evaluate(() => innerHeight);
  assert.ok(clipped ? rect.y < 0 && rect.y + rect.height > 0 :
    partial ? rect.y > 0 && rect.y < height && rect.y + rect.height > height : rect.y >= 0 && rect.y + rect.height <= height);
  const data = await target.boundingBox();
  assert.ok(clipped ? data.y + data.height < 0 : data.y >= 0 && data.y + data.height <= Math.min(height,rect.y));
  const other = await page.locator(selectors[1-i]).boundingBox();
  const before = await readFacts(page);
  const scroll = await page.evaluate(() => [scrollX,scrollY]);
  await control.evaluate(el => el.addEventListener('click', event => {
    window.lastHighlight = {trusted:event.isTrusted, pointer:event.pointerType};
  }, {once:true}));
  // Slow only the capture clock so a live intermediate frame survives CDP round trips.
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', {playbackRate:0.1});
  const x = rect.x + rect.width/2, y = (Math.max(0,rect.y) + Math.min(height,rect.y + rect.height))/2;
  assert.ok(await control.evaluate((el, [x,y]) => el.contains(document.elementFromPoint(x,y)), [x,y]));
  if (touch) await page.touchscreen.tap(x,y);
  else await page.mouse.click(x,y);
  assert.deepEqual(await page.evaluate(() => window.lastHighlight), {trusted:true,pointer:touch ? 'touch' : 'mouse'});
  assert.deepEqual(await pressed(page), i ? ['false','true'] : ['true','false']);
  const animations = await active(page);
  assert.deepEqual(animations, clipped ? [] : [{fact:i ? 'future' : 'cash',duration:200}]);
  let frame = null;
  if (!clipped) {
    await page.waitForFunction(() => {
      const a = document.getAnimations()[0];
      if (!a || a.currentTime <= 0) return false;
      const scale = new DOMMatrix(getComputedStyle(a.effect.target).transform).a;
      return scale > 0.3 && scale < 1;
    });
    frame = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.getAnimations()[0].effect.target).transform).a);
    assert.ok(frame > 0.3 && frame < 1);
  }
  if (capture) await shot(page,capture);
  assert.deepEqual(await page.evaluate(() => [scrollX,scrollY]), scroll);
  assert.deepEqual(await readFacts(page),before);
  const outline = await control.evaluate(el => el === document.activeElement);
  assert.equal(outline,true);
  return {i,clipped,partial,touch,rect,data,other,scroll,animations,frame};
}

async function compare(page, launcher) {
  await tab(page,launcher);
  await page.keyboard.press('Enter');
  const back = page.getByRole('button', {name:'Voltar à página principal'});
  assert.ok(await back.evaluate(focus));
  const iframe = page.locator('#frame');
  assert.equal(await iframe.getAttribute('sandbox'),'allow-scripts allow-forms');
  assert.deepEqual(Buffer.from(await iframe.getAttribute('srcdoc')),demo);
  const frame = page.frameLocator('#frame');
  const start = frame.getByRole('button', {name:'Ver demonstração',exact:true});
  await start.waitFor();
  assert.ok(await iframe.evaluate(el => el.contentDocument === null),
    'the parent must not read the rendered sandboxed demo document');
  const profile = frame.getByLabel('Perfil de demonstração');
  assert.equal(await profile.count(), 0, 'profile is not offered on the demo entry screen');
  await tab(page,start);
  await page.keyboard.press('Enter');
  await frame.getByRole('heading', {name:'Início',exact:true}).waitFor();
  assert.equal(await profile.locator('option:checked').textContent(), 'Gestor');
  const simulation = frame.getByRole('button', {name:'Simulação',exact:true});
  await tab(page,simulation);
  await page.keyboard.press('Enter');
  await frame.getByRole('heading', {name:'Simulação',exact:true}).waitFor();
  const submit = frame.getByRole('button', {name:'Comparar opções'});
  assert.equal(await submit.evaluate(el => el.form instanceof HTMLFormElement && el.type === 'submit'),true);
  await tab(page,submit);
  await page.keyboard.press('Enter');
  const heading = frame.getByRole('heading', {name:'Comparativo',exact:true});
  await heading.waitFor();
  assert.ok(await heading.evaluate(focus));
  const result = await audit(page.frames().find(f => f.url() === 'about:srcdoc'));
  await tab(page,back,'Shift+Tab');
  await page.keyboard.press('Space');
  assert.ok(await launcher.evaluate(focus));
  assert.deepEqual(await pressed(page),['false','false']);
  assert.deepEqual(await active(page),[]);
  return {path:'Ver demonstração → Ver demonstração → Início → Simulação → Comparativo → Voltar', defaultProfile:'Gestor', parentContentDocumentNull:true, returnedFocus:true, axe:result};
}

try {
  const {page,cdp,context} = await setup();
  await page.setViewportSize({width:320,height:640});
  await ready(page);
  assert.equal(await page.getByRole('heading',{name:'Depois dos 30 dias',exact:true}).count(), 1,
    'o pagamento futuro precisa de seu próprio heading, Depois dos 30 dias');
  const encoded = /<script type="application\/json" id="demo-data">("[A-Za-z0-9+/=]+")<\/script>/.exec(html)?.[1];
  assert.deepEqual(Buffer.from(JSON.parse(encoded),'base64'),demo);
  const launcher = page.getByRole('button',{name:'Ver demonstração'}).first();
  const folds = [];
  for (const [width,height] of sizes) {
    await page.setViewportSize({width,height});
    await ready(page);
    const fold = await launcher.evaluate(el => {
      const {left,top,right,bottom} = el.getBoundingClientRect();
      const {clientWidth,scrollWidth} = document.documentElement;
      return {left,top,right,bottom,width:innerWidth,height:innerHeight,scrollY,clientWidth,scrollWidth,
        clickable:el.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2))};
    });
    assert.deepEqual([fold.width,fold.height,fold.scrollY,fold.scrollWidth], [width,height,0,fold.clientWidth]);
    folds.push(fold);
  }
  assert.deepEqual(folds.filter(f => f.left < 0 || f.top < 0 || f.right > f.clientWidth || f.bottom > f.height || !f.clickable), [],
    'CTA must be fully visible and clickable at scrollY=0');
  for (const fold of folds.filter(f => f.width === 800 || f.width === 844)) {
    await page.setViewportSize({width:fold.width,height:fold.height});
    await ready(page);
    await page.mouse.click((fold.left+fold.right)/2,(fold.top+fold.bottom)/2);
    await page.frameLocator('#frame').getByRole('button',{name:'Ver demonstração',exact:true}).waitFor();
    await page.getByRole('button',{name:'Voltar à página principal'}).click();
    assert.ok(await launcher.evaluate(el => el === document.activeElement && scrollY === 0));
    fold.pointerOpenedDemo = true;
  }
  for (const [width,height] of sizes) {
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await ready(page);
    assert.deepEqual(await pressed(page),['false','false']);
    assert.deepEqual(await active(page),[]);
    assert.equal(await page.evaluate(() => typeof window.gsap),'undefined');
    assert.deepEqual(await page.evaluate(() => [innerWidth,innerHeight,document.documentElement.scrollWidth === document.documentElement.clientWidth,
      [...document.fonts].some(f => f.family === 'Manrope' && f.status === 'loaded')]),[width,height,true,true]);
    const button = await launcher.boundingBox();
    const heading = await page.getByRole('heading',{level:1}).boundingBox();
    const example = await page.getByRole('heading',{name:'Uma compra de R$ 40 mil'}).boundingBox();
    assert.ok(width >= 768 ? Math.abs(heading.y-example.y) <= 4 : button.y+button.height < example.y);
    const facts = await readFacts(page);
    assert.deepEqual(facts.slice(0,4).map(m => m.text),['R$ 31.200','−R$ 8.800','R$ 31.200','R$ 11.200']);
    assert.deepEqual(await page.locator('tbody th').allTextContents(),['Sem comprar','À vista','A prazo','Em etapas']);
    assert.match(facts[4].text,/28\/11/);
    assert.match(facts[5].text,/R\$ 40 mil/);
    assert.match(facts[6].text,/A prazo e sem comprar têm o mesmo menor saldo em 30 dias/);
    assert.ok(facts.every(({box:[x,,w,h],visible}) => x >= 0 && x+w <= width && h > 0 && visible));
    assert.ok(facts.slice(0,4).every(f => f.lines === 1));
    assert.equal(await page.locator('#future strong').evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el); return range.getClientRects().length;
    }),1);
    assert.deepEqual(await page.locator('.price').allTextContents(),['R$ 149','R$ 299','R$ 599']);
    assert.deepEqual(await page.locator('.unit').allTextContents(),Array(3).fill('por empresa / mês'));
    assert.match(await page.locator('#planos > p').first().textContent(),/em avaliação.*não aceita contratação/);
    await shot(page,`landing-${width}x${height}`);
    if (process.env.LAVIC_DOM_EVIDENCE) {
      mkdirSync(process.env.LAVIC_DOM_EVIDENCE,{recursive:true});
      const rendered = await page.evaluate(() => {
        const copy = document.documentElement.cloneNode(true);
        copy.querySelectorAll('script').forEach(el => el.remove());
        return copy.outerHTML;
      });
      writeFileSync(resolve(process.env.LAVIC_DOM_EVIDENCE,`landing-${width}x${height}.html`),rendered);
    }
    const axeResult = await audit(page);
    const events = [];
    for (const [i,key] of ['Enter','Space'].entries()) {
      const control = page.getByRole('button',{name:labels[i],exact:true});
      await tab(page,control);
      const scroll = await page.evaluate(() => [scrollX,scrollY]);
      await page.keyboard.press(key);
      assert.deepEqual(await pressed(page),i ? ['false','true'] : ['true','false']);
      assert.ok(await control.evaluate(focus));
      assert.deepEqual(await active(page),[]);
      assert.deepEqual(await page.evaluate(() => [scrollX,scrollY]),scroll);
      assert.deepEqual(await readFacts(page),facts);
      events.push({key,scroll,focus:true,animated:false});
    }
    const {nodes} = await cdp.send('Accessibility.getFullAXTree');
    const ax = labels.map(label => {
      const node = nodes.find(n => n.role?.value === 'button' && n.name?.value === label);
      assert.ok(node);
      return {name:label,pressed:node.properties.find(p => p.name === 'pressed').value.value};
    });
    assert.deepEqual(ax.map(n => n.pressed),['false','true']);
    const journey = [320,768,1440].includes(width) && height !== 360 ? await compare(page,launcher) : null;
    const bottom = button.y + button.height;
    observations.push({width,height,ctaBottom:bottom,fold:folds[observations.length],facts,keyboard:events,ax,axe:axeResult,journey});
  }
  await page.setViewportSize({width:1440,height:900});
  await ready(page);
  const mouse = await pointer(page,cdp,0,{capture:'cash-live-1440'});
  // Same target does not restart/accumulate; select the other target instead.
  const same = page.getByRole('button',{name:labels[0],exact:true});
  const start = await page.evaluate(() => document.getAnimations()[0].startTime);
  await same.click();
  assert.equal(await page.evaluate(() => document.getAnimations()[0].startTime),start);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(() => document.getAnimations().length === 0);
  assert.deepEqual(await pressed(page),['true','false']);
  assert.equal(await same.evaluate(el => el === document.activeElement),true);
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.deepEqual(await active(page),[]);
  const future = await pointer(page,cdp,1,{capture:'future-live-1440'});
  await launcher.click();
  assert.deepEqual(await active(page),[]);
  await page.getByRole('button',{name:'Voltar à página principal'}).click();
  assert.deepEqual(await pressed(page),['false','false']);
  assert.equal(await launcher.evaluate(el => el === document.activeElement),true);
  await cdp.send('Animation.setPlaybackRate',{playbackRate:1});
  await page.emulateMedia({reducedMotion:'reduce'});
  await ready(page);
  await page.getByRole('button',{name:labels[1],exact:true}).click();
  assert.deepEqual(await pressed(page),['false','true']);
  assert.deepEqual(await active(page),[]);
  await shot(page,'future-reduced-1440');

  const touchSession = await setup({hasTouch:true});
  const touch = [];
  for (const [width,height] of [[320,360],[320,640],[390,844],[640,320]]) {
    await touchSession.page.setViewportSize({width,height});
    await ready(touchSession.page);
    for (const i of [0,1]) {
      const result = await pointer(touchSession.page,touchSession.cdp,i,{touch:true,
        capture:height === 360 ? `local-${i}-320x360` : undefined});
      if (height === 360) assert.ok(result.other.y >= height || result.other.y + result.other.height <= 0, 'other fact must be offscreen');
      touch.push({width,height,...result});
    }
    await ready(touchSession.page);
    touch.push({width,height,...await pointer(touchSession.page,touchSession.cdp,0,{touch:true,clipped:true,
      capture:height === 360 ? 'clipped-cash-320x360' : undefined})});
  }

  await touchSession.page.setViewportSize({width:320,height:360});
  await ready(touchSession.page);
  touch.push({width:320,height:360,...await pointer(touchSession.page,touchSession.cdp,0,{touch:true,partial:true,
    capture:'partial-control-cash-320x360'})});

  const withheld = html.replace(/<script data-enhancement="highlight">[\s\S]*?<\/script>/g,'');
  assert.notEqual(withheld,html);
  await context.route(url,route => route.fulfill({contentType:'text/html; charset=utf-8',body:withheld}));
  await page.setViewportSize({width:320,height:640});
  await ready(page);
  assert.deepEqual(await pressed(page),[]);
  assert.deepEqual((await readFacts(page)).map(f => f.text),observations[0].facts.map(f => f.text));
  await tab(page,launcher);
  await page.keyboard.press('Enter');
  await page.frameLocator('#frame').getByRole('button',{name:'Ver demonstração',exact:true}).waitFor();
  assert.deepEqual(requests,[]);
  assert.deepEqual(errors,[]);
  writeFileSync(resolve(output,'browser.json'),JSON.stringify({browser:browser.version(),artifactSha256:sha(html),
    demoSha256:sha(demo),observations,captures,mouse,future,touch,reducedMotion:{changedDuringPlayback:true,initial:true},
    enhancementWithheld:{factsPreserved:true,launcherOperational:true},requests,errors},null,2)+'\n');
  console.log(`PASS: ${observations.length} viewports, ${touch.length} trusted touch cases, ${observations.filter(x => x.journey).length} comparison form journeys; zero requests/errors`);
} catch (error) {
  console.error({requests,errors});
  throw error;
} finally {
  await browser.close();
}
