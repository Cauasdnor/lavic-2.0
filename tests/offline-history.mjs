import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ResultArchive} from '../src/import/result-archive.ts';
import {projectionExercise, projectionInput} from '../src/import/projection-exercise.ts';
import {project} from '../src/engine.ts';
import {fixture} from '../src/demo.ts';

const files = ext => readFileSync(new URL(`./fixtures/projection-review.${ext}`, import.meta.url));
const ledger = JSON.parse(files('expected.json'));
const normalize = text => text.replace(/\s+/g, ' ').trim();
const money = cents => normalize(new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(cents / 100));
const civil = iso => iso.split('-').reverse().join('/');

export async function verifyHistory({page, cdp, url, heading, inspect}) {
  const route = page.getByRole('button', {name:'Resultados anteriores', exact:true});
  await page.goto(url);
  await page.getByRole('button', {name:'Ver demonstração'}).click();
  await openSecondaryRoutes(page);
  assert.equal(await route.count(), 1, 'Demo 08 exposes the separate archived history route');
  assert.match(await page.locator('.build').innerText(), /Dados sintéticos • Demo (?:0[89]|10(?:\.1)?) • \d{2}\/\d{2}\/\d{4}/);

  const exercise = projectionExercise(files('csv'));
  const context = {synthetic:true, companyId:exercise.input.companyId};
  const native = new ResultArchive();
  const entries = ['complete','estimated'].map(choice => {
    const registered = native.record(context, projectionInput(exercise, choice));
    assert.equal(registered.status, 'recorded', registered.message);
    return registered.entry;
  });
  const [old, newer] = entries;
  assert.equal(newer.input.coverage.previousVersion, old.input.coverageVersion);
  assert.notEqual(newer.result.projection.inputHash, old.result.projection.inputHash);
  const expectedRows = ledger.segments.flatMap(({days,none,cash})=>Array.from({length:days},()=>[money(none),money(cash)]));
  const observations = [];
  const snapshot = page.getByLabel('Filtrar por retrato');
  const coverage = page.getByLabel('Filtrar por cobertura');
  const detail = page.getByRole('region', {name:'Resultado arquivado'});
  const listing = page.getByRole('region', {name:'Histórico de resultados sintéticos'});
  const buttons = entries.map((_, i) => listing.getByRole('button', {name:`Abrir registro ${i+1}`}));
  const replay = detail.getByRole('button', {name:'Reexecutar resultado arquivado'});
  const daily = detail.getByRole('region', {name:'Tabela dos saldos do lote'});
  async function tabTo(locator) {
    for (let n=0; n<24 && !(await locator.evaluate(el=>el===document.activeElement)); n++) await page.keyboard.press('Tab');
    assert.ok(await locator.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
  }
  async function enter(locator) { await tabTo(locator); await page.keyboard.press('Enter'); }
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await page.getByRole('button', {name:'Ver demonstração'}).click();
    await openSecondaryRoutes(page);
    await enter(route);
    await heading('Resultados anteriores');
    assert.ok(await page.locator('h1').evaluate(el=>el===document.activeElement));
    assert.equal(await listing.getByRole('listitem').count(), 2);
    await inspect('historico-lista', width, true);

    await snapshot.selectOption(old.input.snapshotVersion);
    assert.equal(await listing.getByRole('listitem').count(), 2);
    for (const [i, entry] of [[1,newer],[0,old]]) {
      await coverage.selectOption(entry.input.coverageVersion);
      assert.equal(await detail.count(), 0);
      assert.equal(await listing.getByRole('listitem').count(), 1);
      assert.equal(await buttons[1-i].count(), 0);
      await enter(buttons[i]);
      assert.ok(await detail.getByRole('heading', {name:'Resultado arquivado'}).evaluate(el=>el===document.activeElement));
      for (const [label, value] of [
        ['Registro',entry.id], ['Empresa',context.companyId], ['Retrato',entry.input.snapshotVersion],
        ['Cobertura',entry.input.coverageVersion], ['Data-base',civil(entry.input.baseDate)],
        ['Avaliação',civil(entry.input.evaluationDate)], ['Premissa',`${entry.input.premise.id} / ${entry.input.premise.version}`],
        ['Regras',entry.result.projection.versions.rules], ['Hash de entrada',entry.result.projection.inputHash],
      ]) assert.equal(await detail.getByText(label,{exact:true}).locator('xpath=following-sibling::dd').innerText(),value,label);
      assert.equal(await detail.getByText('Folga sobre a reserva',{exact:true}).count(),i ? 0 : 1);
      assert.equal(await detail.getByText('Saldo negativo',{exact:true}).count(),i ? 0 : 2);
      if (i) await detail.getByText(/Leitura preliminar/).waitFor();
      const summary = detail.getByRole('table',{name:'Resumo das opções do lote'});
      for (const [idx,key] of ['none','cash'].entries()) {
        const row = summary.locator('tbody tr').nth(idx);
        assert.equal(await row.locator('time').getAttribute('datetime'),ledger.worst[key].date);
        assert.equal(normalize(await row.locator('[data-worst]').innerText()),money(ledger.worst[key].balanceCents));
        if (!i) assert.equal(normalize(await row.locator('[data-headroom]').innerText()),money(ledger.headroom[key]));
      }
      await enter(replay);
      assert.ok(await replay.evaluate(el=>el===document.activeElement));
      await detail.getByRole('status').getByText(/Reexecução conferida/).waitFor();
      assert.equal(await detail.locator('[data-projection-hash]').textContent(),entry.result.projection.inputHash);
      const toggle = detail.getByText('Ver saldos do lote dia a dia',{exact:true});
      await enter(toggle);
      const rows = await daily.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[row.querySelector('time').dateTime,...[...row.cells].slice(1).map(cell=>cell.innerText.replace(/\s+/g,' ').trim())]));
      assert.deepEqual(rows,ledger.dates.map((d,index)=>[d,...expectedRows[index]]));
      assert.ok(await daily.locator('.amount').evaluateAll(nodes=>nodes.every(node=>{const r=document.createRange();r.selectNodeContents(node);return r.getClientRects().length===1;})));
      if (width===320 && i===0) {
        await tabTo(daily);
        assert.ok(await daily.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint((r.left+r.right)/2,Math.max(0,r.top)+10));}));
        await page.keyboard.press('Shift+Tab');
        assert.ok(await toggle.evaluate(el=>el===document.activeElement));
        await page.keyboard.press('Shift+Tab');
        const summaryRegion = detail.getByRole('region',{name:'Resumo das opções'});
        assert.ok(await summaryRegion.evaluate(el=>el===document.activeElement && el.scrollWidth>el.clientWidth));
        await page.keyboard.press('ArrowRight');
        await page.waitForFunction(()=>document.activeElement.scrollLeft>0,undefined,{timeout:3000});
        assert.equal(await page.evaluate(()=>window.scrollX),0);
        await page.keyboard.press('Tab');
        assert.ok(await toggle.evaluate(el=>el===document.activeElement));
      }
      await inspect(i ? 'historico-preliminar' : 'historico-reexecutado',width,true);
    }
    const ax = await cdp.send('Accessibility.getFullAXTree');
    const named = (role,name) => ax.nodes.some(node=>!node.ignored && node.role?.value===role && node.name?.value===name);
    assert.ok(named('combobox','Filtrar por cobertura') && named('heading','Resultado arquivado') && named('status',''));
    await coverage.selectOption('');
    assert.equal(await listing.getByRole('listitem').count(), 2);
    assert.equal(await detail.count(), 0);
    await page.getByRole('button',{name:'Início',exact:true}).click();
    assert.equal(await page.locator('#input-hash').textContent(),project(fixture('complete')).inputHash);
    const profile = page.getByLabel('Perfil de demonstração');
    await profile.selectOption('consult');
    assert.equal(await route.count(),0);
    await profile.selectOption('finance');
    await openSecondaryRoutes(page);
    await route.click();
    await heading('Resultados anteriores');
    assert.equal(await detail.count(),0);
    await page.reload();
    await page.getByRole('button',{name:'Ver demonstração'}).click();
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await snapshot.inputValue(),'');
    assert.equal(await coverage.inputValue(),'');
    assert.equal(await detail.count(),0);
    assert.equal(await listing.getByRole('listitem').count(),2);
    observations.push({width, ax:true, days:ledger.dates.length, entries:entries.map(({id,input,result})=>({id, snapshot:input.snapshotVersion,
      coverage:input.coverageVersion, evaluation:input.evaluationDate, rules:result.projection.versions.rules, hash:result.projection.inputHash}))});
  }
  return observations;
}
