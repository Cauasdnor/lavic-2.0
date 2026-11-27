import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import chromium from '@sparticuz/chromium';
import { chromium as playwright } from 'playwright-core';
import { project } from '../src/engine.ts';
import { fixture } from '../src/demo.ts';
import { verifyImport } from './offline-import.mjs';
import { verifyReconcile } from './offline-reconcile.mjs';
import { verifyActivation } from './offline-activation.mjs';
import { verifyCoverage } from './offline-coverage.mjs';
import { verifyProjection } from './offline-projection.mjs';
import { verifyResidual } from './offline-residual.mjs';
import { verifyAccess } from "./offline-access.mjs";
import { verifyHistory } from './offline-history.mjs';
import { verifyMobile } from './offline-mobile.mjs';

const artifact = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
const journeys = process.argv.slice(4);
const supported = ['--mobile-gestor','--access-audit','--result-history','--import-preview','--batch-comparison','--batch-activation','--coverage-confirmation','--batch-projection','--residual-projection'];
assert.ok(journeys.every(flag=>supported.includes(flag)), `Unknown offline journey: ${journeys.filter(flag=>!supported.includes(flag)).join(', ')}`);
const html = readFileSync(artifact, 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');
const source = /<meta name="lavic-source" content="([a-f0-9]{40})">/.exec(html)?.[1];
assert.ok(source, 'full source pin in HTML');
const script = /<script>([\s\S]+)<\/script>/.exec(html)?.[1];
assert.ok(script && html.includes(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`));
assert.match(html, /connect-src 'none'/);
const url = pathToFileURL(artifact).href;
const oracle = JSON.parse(execFileSync('python3', ['tests/oracle.py']));
const normalized = text => text.replace(/\s+/g, ' ').trim();
const money = cents => normalized(new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(cents / 100));
const date = iso => iso.split('-').reverse().join('/');
const observations = [];
mkdirSync(out, { recursive: true });
const browser = await playwright.launch({ executablePath: process.env.CHROMIUM_BIN || await chromium.executablePath(), headless: true,
  args: [...chromium.args, '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=<-loopback>'] });
try {
  // Keep a blank control context alive because the packaged Chromium uses single-process mode.
  await browser.newPage();
  const context = await browser.newContext({ viewport: { width: 1440, height: 940 }, bypassCSP: false });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  const network = new Set(), errors = [];
  cdp.on('Network.requestWillBeSent', ({request}) => {
    if (/^(?:https?|wss?):/.test(request.url) || (request.url.startsWith('file:') && request.url !== url)) network.add(request.url);
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
  async function heading(text) {
    await page.getByRole('heading', { level: 1, name: text }).waitFor({timeout:4000});
  }
  async function openComparisonDetails() {
    const summary=page.locator('.comparison-details:not([open]) > summary');
    if(await summary.count()) await summary.press('Enter');
  }
  async function inspect(screen, width, screenshot = false) {
    const size = await page.evaluate(() => ({viewport:innerWidth, page:document.documentElement.clientWidth, scroll:document.documentElement.scrollWidth}));
    assert.equal(size.viewport, width);
    assert.equal(size.page, size.scroll, `${screen} at ${width}px must reflow`);
    const axeSource = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
    await page.evaluate(axeSource); // DevTools evaluation, not a page network load or CSP exception.
    const axe = await page.evaluate(async () => { const {testEngine, violations, passes, incomplete} = await axe.run();
      return {version:testEngine.version, violations:violations.map(({id,nodes}) => ({id,targets:nodes.map(n=>n.target)})), passes:passes.length, incomplete:incomplete.map(r=>r.id)}; });
    assert.deepEqual(axe.violations, [], `${screen} at ${width}px`);
    const capture = screenshot ? `${screen}-${width}.png` : null;
    if (capture) {
      await page.evaluate(() => window.scrollTo(0,0));
      await page.screenshot({ path: resolve(out, capture), fullPage: true });
    }
    observations.push({screen, ...size, axe, ...(capture ? {capture, sha256:sha(readFileSync(resolve(out,capture)))} : {})});
  }
  async function captureViewport(name) {
    const capture = `${name}.png`;
    await page.screenshot({path:resolve(out, capture)});
    return {capture, sha256:sha(readFileSync(resolve(out,capture)))};
  }
  let mobileChecks;
  if(journeys.includes('--mobile-gestor')) {
    mkdirSync(resolve(out,'rendered'),{recursive:true});
    mobileChecks = await verifyMobile({page,cdp,url,heading,inspect,captureViewport,out,oracle});
  }
  const accessChecks = process.argv.includes("--access-audit")
    ? await verifyAccess({page, cdp, url, heading, inspect}) : undefined;
  const historyChecks = process.argv.includes('--result-history')
    ? await verifyHistory({page, cdp, url, heading, inspect}) : undefined;
  const importChecks = process.argv.includes('--import-preview')
    ? await verifyImport({page, cdp, url, source, heading, inspect, captureViewport}) : undefined;
  const reconcileChecks = process.argv.includes('--batch-comparison')
    ? await verifyReconcile({page, cdp, url, heading, inspect, captureViewport}) : undefined;
  const activationChecks = process.argv.includes('--batch-activation')
    ? await verifyActivation({page, cdp, url, heading, inspect}) : undefined;
  const coverageChecks = process.argv.includes('--coverage-confirmation')
    ? await verifyCoverage({page, cdp, url, heading, inspect}) : undefined;
  const projectionChecks = process.argv.includes('--batch-projection')
    ? await verifyProjection({page, cdp, url, heading, inspect}) : undefined;
  const residualChecks = process.argv.includes('--residual-projection')
    ? await verifyResidual({page, cdp, url, heading, inspect}) : undefined;
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await heading(/repor o estoque/i);
    await page.getByText(/R\$\s*40\.000,00/).first().waitFor();
    const font = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = [...document.fonts].some(f => f.family === 'Manrope' && f.status === 'loaded');
      const span = document.createElement('span');
      span.className = 'amount'; span.style.display = 'inline-block'; span.style.fontSize = '24px';
      document.body.append(span);
      const widths = Array.from('0123456789', digit => { span.textContent = digit; return span.getBoundingClientRect().width; });
      span.remove();
      return { loaded, widths };
    });
    assert.equal(font.loaded, true);
    assert.ok(font.widths[0] > 0 && new Set(font.widths).size === 1, JSON.stringify(font));
    await inspect('landing', width, width !== 768);
    const cta = page.getByRole('button', {name:'Ver demonstração'});
    if (width === 320) {
      for (let n=0; n<8 && !(await cta.evaluate(el=>el===document.activeElement));n++) await page.keyboard.press('Tab');
      assert.ok(await cta.evaluate(el=>el.matches(':focus-visible')));
      await page.keyboard.press('Enter');
    } else await cta.click();
    await heading('Início');
    assert.ok(await page.locator('h1').evaluate(el=>el===document.activeElement));
    assert.equal(normalized(await page.locator('#cash-worst').innerText()), money(oracle.none.worst[1]));
    assert.equal(normalized(await page.locator('#cash-headroom').innerText()), money(oracle.none.headroom));
    const marker = await page.locator('.plot circle').evaluate(el => [el.getAttribute('cx'),el.getAttribute('cy')].join(','));
    const point = (await page.locator('.plot polyline').getAttribute('points')).split(' ')[oracle.none.daily.findIndex(([d])=>d===oracle.none.worst[0])];
    assert.equal(marker,point);
    assert.equal(await page.locator('#input-hash').textContent(), project(fixture('complete')).inputHash);
    assert.deepEqual(await page.locator('#daily tbody tr').evaluateAll(rows=>rows.map(row=>[...row.cells].map(cell=>cell.textContent))),
      oracle.none.daily.map(([d,c])=>[date(d),money(c)]));
    await inspect('inicio', width, width !== 768);
    await page.getByRole('button',{name:'Simulação',exact:true}).click();
    await heading('Simulação');
    await page.getByText('Quarenta mil reais', {exact:false}).waitFor();
    await inspect('simulacao', width, width === 1440);
    await page.getByRole('button',{name:'Comparar opções'}).click();
    await heading('Comparativo');
    await openComparisonDetails();
    for (const [key, expected] of Object.entries(oracle)) {
      const row = page.locator(`[data-scenario=${key}]`);
      assert.equal(normalized(await row.locator('[data-worst]').innerText()), money(expected.worst[1]));
      assert.equal(normalized(await row.locator('[data-headroom]').innerText()), money(expected.headroom));
      await row.getByText(date(expected.worst[0]), {exact:true}).waitFor();
      for (const [d,c] of expected.after) await row.getByText(`${date(d)}: ${money(c)}`,{exact:true}).waitFor();
    }
    await inspect('comparativo', width, width !== 768);
    if (width === 320) {
      const region = page.getByRole('region',{name:'Tabela do comparativo'});
      assert.ok(await region.evaluate(el=>el.scrollWidth > el.clientWidth));
      for (let n=0; n<12 && !(await region.evaluate(el=>el===document.activeElement));n++) await page.keyboard.press('Tab');
      assert.ok(await region.evaluate(el=>el.matches(':focus-visible')));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
      assert.equal(await page.evaluate(() => window.scrollX),0);
    }
  }
  await page.getByLabel('Cobertura sintética').selectOption('partial');
  await heading('Início');
  await page.getByText(/Folha de pagamento não confirmada/).waitFor();
  assert.equal(await page.locator('.plot .reserve,#cash-headroom').count(),0);
  await page.getByRole('button',{name:'Simulação',exact:true}).click();
  await page.getByRole('button',{name:'Comparar opções'}).click();
  await heading('Comparativo');
  assert.equal(await page.locator('[data-headroom]').count(),0);
  assert.equal(await page.locator('#input-hash').textContent(),project(fixture('partial')).inputHash);
  await inspect('parcial',1440,true);
  await page.getByRole('button',{name:'Simulação',exact:true}).click();
  const term = page.getByRole('group',{name:'A prazo',exact:true});
  await term.getByLabel('Fornecedor ofereceu').uncheck();
  assert.equal(await term.getByLabel('Encargos em reais').count(),0);
  await page.getByRole('button',{name:'Comparar opções'}).click();
  const missing = page.locator('[data-scenario=term]');
  await missing.getByText('Condição não informada').waitFor();
  assert.equal(await missing.locator('[data-worst]').count(),0);
  await page.getByRole('button',{name:'Simulação',exact:true}).click();
  await page.getByRole('group',{name:'À vista',exact:true}).getByLabel('Data do pagamento').fill('2026-11-18');
  await page.getByRole('button',{name:'Comparar opções'}).click();
  assert.match(await page.getByRole('alert').innerText(), /data válida/);
  await page.getByRole('group',{name:'À vista',exact:true}).getByLabel('Data do pagamento').fill('2026-11-20');
  await page.getByLabel('Valor da compra em reais').fill('40.000,01');
  await page.getByRole('button',{name:'Comparar opções'}).click();
  assert.match(await page.getByRole('alert').innerText(), /soma dos pagamentos/);
  await page.getByRole('group',{name:'Em etapas',exact:true}).getByLabel('Valor do pagamento 1').fill('20.000,01');
  await page.getByRole('button',{name:'Comparar opções'}).click();
  await heading('Comparativo');
  assert.equal(normalized(await page.locator('[data-scenario=cash] [data-worst]').innerText()), money(-880001));
  await page.getByLabel('Perfil de demonstração').selectOption('consult');
  await heading('Início');
  await page.getByText('Peça revisão ao financeiro').waitFor();
  assert.equal(await page.getByRole('button',{name:'Simulação'}).count(),0);
  await page.getByLabel('Perfil de demonstração').selectOption('finance');
  await page.getByRole('button',{name:'Simulação'}).waitFor();
  await page.getByLabel('Cobertura sintética').selectOption('empty');
  await page.getByText('Nenhum retrato disponível').waitFor();
  assert.equal(await page.locator('#cash-worst,#daily,#input-hash,main svg').count(),0);
  assert.equal(await page.getByRole('button',{name:'Simulação'}).count(),0);
  await inspect('sem-dados',1440);
  await page.reload();
  await heading(/repor o estoque/i);
  await page.getByRole('button',{name:'Ver demonstração'}).click();
  assert.equal(await page.getByLabel('Cobertura sintética').inputValue(),'complete');
  assert.equal(await page.getByLabel('Perfil de demonstração').inputValue(),'manager');
  await page.getByRole('button',{name:'Simulação',exact:true}).click();
  assert.equal(await page.getByLabel('Valor da compra em reais').inputValue(),'40.000,00');
  assert.equal(await term.getByLabel('Fornecedor ofereceu').isChecked(),true);
  assert.deepEqual([...network], []);
  assert.deepEqual(errors, []);
  const report = {source, artifact:artifact.split('/').pop(), sha256:sha(readFileSync(artifact)), chromium:browser.version(),
    network:[...network], errors, journeys, observations, mobileChecks, importChecks, reconcileChecks, activationChecks, coverageChecks, projectionChecks, residualChecks, historyChecks, accessChecks, checks: ['30 daily baseline values plus all four option summaries, dates and future payments against the Python oracle at each width',
    'Complete and partial input SHA-256 match native Node', 'Manrope loaded; measured tabular digits at all widths',
    'Trusted Tab/Enter activation and route focus; ArrowRight moves only the comparison table at 320px',
    'Partial, missing terms, bad date, cent mismatch, one-cent edit, three profiles, empty state, reset on reload'],
    limits:['No real screen reader, other browser engine, backend, or production authorization tested.']};
  writeFileSync(resolve(out,'browser.json'), JSON.stringify(report,null,2)+'\n');
  console.log(`${observations.length} browser observations; zero axe violations, network attempts or page errors (${browser.version()})`);
} finally { await browser.close(); }
