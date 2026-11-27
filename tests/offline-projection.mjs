import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from '../src/demo.ts';
import {project} from '../src/engine.ts';

const fixtureFile = ext => readFileSync(new URL(`./fixtures/projection-review.${ext}`, import.meta.url));
const ledger = JSON.parse(fixtureFile('expected.json'));
const normalized = text => text.replace(/\s+/g,' ').trim();
const money = cents => normalized(new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents / 100));

export async function verifyProjection({page, cdp, url, heading, inspect}) {
  const observations = [];
  const name = 'Projeção do lote';
  const route = page.getByRole('button',{name, exact:true});
  const select = page.getByLabel('Cobertura fixada');
  const calculate = page.getByRole('button',{name:'Calcular projeção do lote'});
  const region = page.getByRole('region',{name:'Tabela dos saldos do lote'});
  const result = page.getByRole('region',{name:'Resultado da projeção'});
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await page.getByRole('button',{name:'Ver demonstração'}).click();
    await openSecondaryRoutes(page);
    assert.equal(await route.count(),1,'Demo 06 exposes the separate batch projection route');
    // Delay loading the integration module so the same journey proves RED on Demo 05.
    const {projectionExercise, projectionInput} = await import('../src/import/projection-exercise.ts');
    const {projectActivatedReview} = await import('../src/import/project.ts');
    const exercise = projectionExercise(fixtureFile('csv'));
    async function tabTo(locator) {
      for (let n=0; n<20 && !await locator.evaluate(el=>el===document.activeElement); n++) await page.keyboard.press('Tab');
      assert.ok(await locator.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
    }
    await tabTo(route);
    await page.keyboard.press('Enter');
    await heading(name);
    assert.ok(await page.locator('h1').evaluate(el=>el===document.activeElement));
    assert.equal(await result.count(),0);
    await page.getByText('ERP-sintetico',{exact:true}).waitFor();
    await page.getByText(exercise.snapshot.version,{exact:true}).waitFor();
    await page.getByText(exercise.approval.reviewId,{exact:true}).waitFor();
    await page.getByText('02/03/2024',{exact:true}).waitFor();
    assert.equal(await page.getByText('Avaliação',{exact:true}).locator('xpath=following-sibling::dd').innerText(),'05/03/2024');
    await page.getByText('reserva-sintetica / v1',{exact:true}).waitFor();
    const results = {};
    for (const [choice, reason] of [['missing','Sem cobertura registrada'],['complete','Cobertura completa'],['estimated','Folha de pagamento: estimativa não confirma'],['expired','Impostos: confirmação vencida'],['refused','Nenhum saldo conciliado está datado no corte']]) {
      await select.selectOption(choice);
      assert.equal(await result.count(),0,'changing inputs clears the previous result');
      const input = projectionInput(exercise,choice);
      const expected = projectActivatedReview(input);
      await tabTo(calculate);
      await page.keyboard.press('Enter');
      await result.waitFor();
      assert.ok(await result.getByRole('heading',{name:'Resultado da projeção'}).evaluate(el=>el===document.activeElement));
      await result.getByText(reason,{exact:false}).first().waitFor();
      if (expected.status==='refused') {
        assert.equal(choice,'refused');
        assert.equal(expected.reason,'no_reconciled_balance');
        assert.equal(await region.count(),0);
        assert.equal(await result.locator('code').count(),0);
        results[choice] = {reason:expected.reason};
      } else {
        const { projection } = expected;
        assert.equal(await result.locator('[data-projection-hash]').textContent(),projection.inputHash);
        await page.getByText(input.coverageVersion ?? 'Sem versão registrada',{exact:true}).first().waitFor();
        await result.getByText(projection.versions.rules,{exact:true}).waitFor();
        assert.equal(await result.getByText('Saldo negativo',{exact:true}).count(), choice==='complete'?2:0);
        assert.equal(await result.getByText('Folga sobre a reserva',{exact:true}).count(), choice==='complete'?1:0);
        const summary = result.getByRole('table',{name:'Resumo das opções do lote'});
        for (const [idx, key] of ['none','cash'].entries()) {
          const col = summary.locator('tbody tr').nth(idx);
          assert.equal(normalized(await col.locator('[data-worst]').innerText()), money(ledger.worst[key].balanceCents));
          assert.equal(await col.locator('time').getAttribute('datetime'),ledger.worst[key].date);
          if (choice==='complete') assert.equal(normalized(await col.locator('[data-headroom]').innerText()),money(ledger.headroom[key]));
        }
        await result.getByText('Ver saldos do lote dia a dia',{exact:true}).click();
        const rows = await region.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[row.querySelector('time').dateTime,...[...row.cells].slice(1).map(cell=>cell.innerText)]));
        const cents = ledger.segments.flatMap(({days,none,cash})=>Array.from({length:days},()=>[money(none),money(cash)]));
        assert.deepEqual(rows,ledger.dates.map((d,i)=>[d,...cents[i]]));
        assert.ok(await region.locator('.amount').evaluateAll(nodes=>nodes.every(node=>{const r=document.createRange();r.selectNodeContents(node);return r.getClientRects().length===1;})));
        if (width===320 && choice==='complete') {
          const summaryRegion = result.getByRole('region',{name:'Resumo das opções'});
          await page.keyboard.press('Shift+Tab');
          assert.ok(await summaryRegion.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          await page.keyboard.press('ArrowRight');
          await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
          assert.equal(await page.evaluate(()=>window.scrollX),0);
          const summaryToggle = result.getByText('Ver saldos do lote dia a dia',{exact:true});
          await page.keyboard.press('Tab');
          assert.ok(await summaryToggle.evaluate(el=>el===document.activeElement));
          await page.keyboard.press('Tab');
          assert.ok(await region.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          assert.ok(await region.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint((r.left+r.right)/2,Math.max(0,r.top)+10));}));
          await page.keyboard.press('Shift+Tab');
          assert.ok(await summaryToggle.evaluate(el=>el===document.activeElement));
        }
        results[choice] = {hash:projection.inputHash,coverage:input.coverageVersion,days:rows.length};
      }
      await inspect(`projecao-${choice}`,width,true);
    }
    assert.equal(new Set(Object.values(results).map(x=>x.hash).filter(Boolean)).size,4);
    await select.selectOption('complete');
    await calculate.click();
    assert.equal(await result.locator('[data-projection-hash]').textContent(),results.complete.hash);
    const ax = await cdp.send('Accessibility.getFullAXTree');
    const named = (role,name) => ax.nodes.some(node=>!node.ignored && node.role?.value===role && node.name?.value===name);
    assert.ok(named('heading','Resultado da projeção') && named('combobox','Cobertura fixada'));
    await page.getByRole('button',{name:'Início',exact:true}).click();
    assert.equal(await page.locator('#input-hash').textContent(),project(fixture('complete')).inputHash);
    await page.getByLabel('Perfil de demonstração').selectOption('consult');
    assert.equal(await route.count(),0);
    await page.getByLabel('Perfil de demonstração').selectOption('finance');
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await result.count(),0);
    await page.reload();
    await page.getByRole('button',{name:'Ver demonstração'}).click();
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await select.inputValue(),'missing');
    assert.equal(await result.count(),0);
    observations.push({width,snapshot:exercise.snapshot.version,review:exercise.approval.reviewId,results,ax:true});
  }
  return observations;
}
