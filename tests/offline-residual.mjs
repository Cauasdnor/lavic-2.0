import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectActivatedReview} from '../src/import/project.ts';
import {fixture} from '../src/demo.ts';
import {project} from '../src/engine.ts';

const ledger = JSON.parse(readFileSync(new URL('./fixtures/projection-residual.json', import.meta.url)));
const norm = value => value.replace(/\s+/g,' ').trim();
const money = cents => norm(new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100));
const title = 'Residual não faturado';

export async function verifyResidual({page, cdp, url, heading, inspect}) {
  const observations = [];
  const route = page.getByRole('button',{name:title,exact:true});
  const select = page.getByLabel('Caso sintético');
  const run = page.getByRole('button',{name:'Calcular projeção residual'});
  const result = page.getByRole('region',{name:'Resultado da projeção residual'});
  async function tabTo(locator) {
    for (let n=0; n<24 && !await locator.evaluate(el=>el===document.activeElement);n++) await page.keyboard.press('Tab');
    assert.ok(await locator.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
  }
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await page.getByRole('button',{name:'Ver demonstração'}).click();
    await openSecondaryRoutes(page);
    assert.equal(await route.count(),1,'Demo 07 exposes the separate residual exercise');
    assert.match(await page.locator('.build').innerText(),/Dados sintéticos • Demo (?:0[7-9]|10(?:\.1)?) • \d{2}\/\d{2}\/\d{4}/);
    const {residualExercise} = await import('../src/import/residual-exercise.ts');
    await tabTo(route);
    await page.keyboard.press('Enter');
    await heading(title);
    assert.ok(await page.locator('h1').evaluate(el=>el===document.activeElement));
    assert.equal(await page.locator('main input[type=file]').count(),0);
    assert.equal(await result.count(),0);
    const cases = {};
    for (const choice of ['partial','paid','zero','conflict','refused']) {
      await select.selectOption(choice);
      assert.equal(await result.count(),0,'changing case removes stale results');
      const {input} = residualExercise(ledger,choice);
      const expected = projectActivatedReview(input);
      const context = page.getByRole('region',{name:'Contexto fixado do residual'});
      for (const pin of [input.snapshotVersion,input.approval.reviewId,input.coverageVersion]) {
        await context.getByText(pin,{exact:true}).waitFor();
      }
      await tabTo(run);
      await page.keyboard.press('Enter');
      await result.waitFor();
      assert.ok(await result.getByRole('heading',{name:'Resultado da projeção residual'}).evaluate(el=>el===document.activeElement));
      if (choice==='refused') {
        assert.equal(expected.reason,'unreconciled_commitment');
        await result.getByText(/Atestação.*incompleta/i).waitFor();
        assert.equal(await result.locator('table, [data-projection-hash], [data-residual-total]').count(),0);
        cases[choice] = {reason:expected.reason};
      } else {
        assert.equal(expected.status,'projected');
        const {projection} = expected;
        const spec = ledger.cases[choice==='conflict'?'partial':choice];
        const residual = choice==='zero'?0:6565;
        assert.equal(norm(await result.locator('[data-residual-total]').innerText()),money(residual));
        assert.equal(norm(await result.locator('[data-linked-open]').innerText()),money(spec.open));
        assert.deepEqual(await result.locator('[data-residual-schedule] li').evaluateAll(rows=>rows.map(row=>[row.querySelector('time').dateTime,row.querySelector('.amount').innerText])),spec.schedule.map(({date,amountCents})=>[date,money(amountCents)]));
        assert.equal(await result.locator('[data-projection-hash]').textContent(),projection.inputHash);
        await result.getByText(projection.versions.rules,{exact:true}).waitFor();
        const series = spec.segments.flatMap(([days,...cents])=>Array.from({length:days},()=>cents));
        const published = choice!=='conflict';
        assert.equal(await result.getByText('Acima da reserva',{exact:true}).count(),published?2:0);
        assert.equal(await result.locator('[data-headroom]').count(),published?2:0);
        if (!published) await result.getByText(/ausência confirmada.*residual positivo/i).waitFor();
        for (const i of [0,1]) {
          const min = Math.min(...series.map(cents=>cents[i]));
          const row = result.getByRole('table',{name:'Resumo das opções do residual'}).locator('tbody tr').nth(i);
          assert.equal(norm(await row.locator('[data-worst]').innerText()),money(min));
          assert.equal(await row.locator('time').getAttribute('datetime'),ledger.dates[series.findIndex(cents=>cents[i]===min)]);
          if (published) assert.equal(norm(await row.locator('[data-headroom]').innerText()),money(min-2000));
        }
        const toggle = result.getByText('Ver saldos do residual dia a dia',{exact:true});
        await tabTo(toggle);
        await page.keyboard.press('Enter');
        const region = result.getByRole('region',{name:'Tabela dos saldos do residual'});
        const rows = await region.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[row.querySelector('time').dateTime,...[...row.cells].slice(1).map(cell=>cell.innerText)]));
        assert.deepEqual(rows,ledger.dates.map((date,i)=>[date,...series[i].map(money)]));
        assert.ok(await region.locator('.amount').evaluateAll(nodes=>nodes.every(node=>{const range=document.createRange();range.selectNodeContents(node);return range.getClientRects().length===1;})));
        if (width===320 && choice==='partial') {
          await page.keyboard.press('Tab');
          assert.ok(await region.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          await page.keyboard.press('ArrowRight');
          await page.waitForFunction(()=>document.activeElement.scrollLeft>0);
          assert.equal(await page.evaluate(()=>scrollX),0);
          await page.keyboard.press('Shift+Tab');
          assert.ok(await toggle.evaluate(el=>el===document.activeElement));
        }
        cases[choice] = {snapshot:input.snapshotVersion,review:input.approval.reviewId,coverage:input.coverageVersion,hash:projection.inputHash,days:rows.length,residual,open:spec.open};
      }
      await inspect(`residual-${choice}`,width,true);
    }
    assert.equal(new Set(Object.values(cases).map(x=>x.hash).filter(Boolean)).size,4);
    await select.selectOption('partial');
    await run.click();
    assert.equal(await result.locator('[data-projection-hash]').textContent(),cases.partial.hash);
    const ax = await cdp.send('Accessibility.getFullAXTree');
    assert.ok(ax.nodes.some(node=>!node.ignored && node.role?.value==='combobox' && node.name?.value==='Caso sintético'));
    await page.getByRole('button',{name:'Início',exact:true}).click();
    assert.equal(await page.locator('#input-hash').textContent(),project(fixture('complete')).inputHash);
    await page.getByLabel('Perfil de demonstração').selectOption('consult');
    assert.equal(await route.count(),0);
    await page.getByLabel('Perfil de demonstração').selectOption('finance');
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await select.inputValue(),'partial');
    assert.equal(await result.count(),0);
    await select.selectOption('paid');
    await run.click();
    await page.reload();
    await page.getByRole('button',{name:'Ver demonstração'}).click();
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await select.inputValue(),'partial');
    assert.equal(await result.count(),0);
    observations.push({width,cases,ax:true});
  }
  return observations;
}
