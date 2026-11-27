import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const expected = JSON.parse(readFileSync(new URL('./fixtures/reconcile.expected.json', import.meta.url)));
const focused = target => target.evaluate(el => el === document.activeElement && el.matches(':focus-visible'));


export async function verifyReconcile({ page, cdp, url, heading, inspect, captureViewport }) {
  const checks = [];
  const start = page.getByRole('button', { name:'Ver demonstração' });
  const route = page.getByRole('button', { name:'Comparar lotes', exact:true });
  const home = page.getByRole('button', { name:'Início', exact:true });
  const sample = page.getByLabel('Lote sintético a comparar');
  const filter = page.getByLabel('Estado da diferença');
  const status = page.getByRole('status');
  const region = page.getByRole('region', { name:'Diferenças entre lotes' });
  const diagnostics = page.getByRole('region', { name:'Diagnóstico de linhas' });
  const rows = region.locator('tbody tr');
  const cash = () => page.locator('#cash-worst,#cash-headroom,#input-hash,#daily tbody').allTextContents();
  async function tabTo(target) {
    for (let i=0; i<20 && !(await focused(target)); i++) await page.keyboard.press('Tab');
    assert.equal(await focused(target), true, 'trusted Tab reaches a visible focus outline');
  }
  const labels = { alterado:'Alterado', preservado:'Preservado', inalterado:'Inalterado', 'baixado?':'Baixado?', pendente:'Pendente', novo:'Novo' };

  for (const width of [320,768,1440]) {
    await page.setViewportSize({ width, height:940 });
    await page.goto(url);
    await start.click();
    await heading('Início');
    const reference = await cash();
    assert.equal(reference.length,4);
    await openSecondaryRoutes(page);
    assert.equal(await route.count(),1, 'Demo 03 exposes the batch comparison route');
    await tabTo(route);
    await page.keyboard.press('Enter');
    await heading('Comparar lotes');
    assert.equal(await focused(page.locator('h1')),true);
    assert.equal(await status.innerText(),'13 de 13 diferenças exibidas.');
    assert.match(await page.locator('main').innerText(), /não confirma pagamento/i);
    const table = await rows.evaluateAll(all => all.map(row => [...row.cells].map(cell => cell.innerText.replace(/\s+/g,' ').trim())));
    assert.equal(table.length,expected.length);
    for (const [i, [identity, state, before, after, lines]] of expected.entries()) {
      const row = table[i];
      const identityText = identity[1] === 'TITULO' ? `TITULO ${identity[3]} / ${identity[4]} ${identity[2] === 'P' ? 'A pagar' : 'A receber'} · ${identity[0]}` : `${identity[1]} ${identity[2]} ${identity[0]}`;
      assert.equal(row[0],identityText);

      assert.ok(row[1].startsWith(labels[state]), `${i}: ${row[1]}`);
      for (const line of before) assert.match(row[2], new RegExp(`Linha ${i === 11 ? 2 : line}\\b`));
      if (!before.length) assert.equal(row[2],'Sem posição anterior');
      if (after !== null) assert.match(row[3], new RegExp(`Linha ${after}\\b`));
      else assert.equal(row[3],'Sem posição proposta');
      assert.equal(row[4],lines.join(', ') || '—');
    }
    assert.match(table[3][2], /lote-01.*29\/02\/2024.*01\/03\/2024.*R\$ 5,00/);
    assert.match(table[3][3], /lote-02.*02\/03\/2024.*04\/03\/2024.*R\$ 3,00/);
    assert.match(table[11][2], /outro-ERP-sintetico.*outro-lote.*01\/02\/2024/);
    const ax = (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored);
    for (const [role,name] of [['combobox','Lote sintético a comparar'],['combobox','Estado da diferença'],['region','Diferenças entre lotes'],['columnheader','Posição anterior'],['columnheader','Posição proposta'],['status','']]) {
      assert.ok(ax.some(n=>n.role?.value===role && n.name?.value===name), `AX ${role}: ${name}`);
    }
    await inspect('lotes-revisao',width,true);
    await tabTo(filter);
    await page.keyboard.press('End');
    assert.equal(await focused(filter),true);
    assert.equal(await status.innerText(),'1 de 13 diferenças exibidas.');
    assert.equal(await rows.count(),1);
    assert.match(await rows.first().innerText(), /não confirma pagamento/i);
    await page.keyboard.press('Home');
    assert.equal(await rows.count(),13);
    let scroll;
    if (width !== 1440) {
      await tabTo(region);
      assert.equal(await region.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left+8, Math.max(8,r.top+8));
        return el.contains(hit);
      }),true);
      assert.ok(await region.evaluate(el=>el.scrollWidth>el.clientWidth && el.scrollLeft===0));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.activeElement.scrollLeft>0);
      for (let i=0; i<26; i++) await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>{const el=document.activeElement; return Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft)<=1;});
      scroll = await region.evaluate(el=>({pageX:window.scrollX, localX:el.scrollLeft, amountSingleLine:[...el.querySelectorAll('.amount')].every(amount=>{const r=new Range();r.selectNodeContents(amount);return r.getClientRects().length===1;})}));
      assert.equal(scroll.pageX,0);
      assert.equal(scroll.amountSingleLine,true);
      if (width===320) Object.assign(scroll,await captureViewport('lotes-rolagem-320'));
      await page.keyboard.press('Shift+Tab');
      assert.equal(await focused(filter),true);
    }
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focused(sample),true);
    await page.keyboard.press('End');
    assert.equal(await focused(sample),true);
    await page.getByRole('heading',{name:'Lote bloqueado'}).waitFor();
    assert.equal(await region.count(),0);
    assert.equal(await filter.count(),0);
    assert.equal(await status.innerText(),'Lote bloqueado. Apenas diagnóstico; sem proposta.');
    assert.match(await page.locator('main').innerText(), /Linha 5: Tipo de registro desconhecido/);
    assert.doesNotMatch(await page.locator('main').innerText(), /MARCADOR-REJEITADO|R\$|Posição anterior|Posição proposta/);
    assert.deepEqual(await diagnostics.locator('tbody tr').evaluateAll(all=>all.map(row=>[...row.cells].slice(0,3).map(cell=>cell.innerText))),[['1','LOTE','Aceito'],['2','CONTA','Aceito'],['3','TITULO','Pendente'],['4','TITULO','Rejeitado'],['5','—','Rejeitado']]);
    assert.equal(await page.locator('input[type=file],a[download]').count(),0);
    assert.equal(await page.locator('.batch-review').getByRole('button',{name:/ativar|aplicar|confirmar|salvar|importar/i}).count(),0);
    await inspect('lotes-bloqueado',width,true);
    await page.keyboard.press('Home');
    assert.equal(await rows.count(),13);
    assert.equal(await filter.inputValue(),'all');
    await home.click();
    await heading('Início');
    assert.deepEqual(await cash(),reference);
    const profile = page.getByLabel('Perfil de demonstração');
    await profile.selectOption('finance');
    await openSecondaryRoutes(page);
    await route.click();
    await heading('Comparar lotes');
    await profile.selectOption('consult');
    await heading('Início');
    assert.equal(await route.count(),0);
    assert.equal(await region.count(),0);
    assert.deepEqual(await cash(),reference);
    await page.reload();
    await start.click();
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await sample.inputValue(),'review');
    assert.equal(await filter.inputValue(),'all');
    assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]]);
    checks.push({width,differences:13,blockedDiagnosticRows:5,accessibilityTree:true,trustedKeyboard:true,scroll,cashUnchanged:true,consultRouteAbsent:true,reloadReset:true});
  }
  return checks;
}
