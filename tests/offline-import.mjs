import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';

const text = locator => locator.innerText();
const focused = locator => locator.evaluate(el => el === document.activeElement && el.matches(':focus-visible'));
const clean = value => value.replace(/\s+/g, ' ').trim();

export async function verifyImport({page, cdp, url, source, heading, inspect, captureViewport}) {
  const checks = [];
  const start = page.getByRole('button', {name:'Ver demonstração'});
  const route = page.getByRole('button', {name:'Prévia de CSV', exact:true});
  const home = page.getByRole('button', {name:'Início', exact:true});
  const sample = page.getByLabel('Exemplo sintético');
  const filter = page.getByLabel('Estado da linha');
  const status = page.getByRole('status');
  const region = page.getByRole('region', {name:'Inventário de linhas'});
  const rows = () => region.locator('tbody tr').evaluateAll(all => all.map(row => [...row.cells].map(cell => cell.innerText)));
  const cash = () => page.locator('#cash-worst,#cash-headroom,#input-hash,#daily tbody').allTextContents();
  const profile = page.getByLabel('Perfil de demonstração');
  async function tabTo(target) {
    for (let i=0; i<15 && !(await focused(target)); i++) await page.keyboard.press('Tab');
    assert.equal(await focused(target), true, 'trusted Tab reaches a visible focus outline');
  }
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await start.click();
    await heading('Início');
    const reference = await cash();
    assert.equal(reference.length, 4);
    const changes = page.locator('.build summary');
    await tabTo(changes);
    await page.keyboard.press('Enter');
    assert.equal(await text(page.locator('.build code')), source);
    assert.match(await text(page.locator('.build')), /Dados sintéticos • Demo (?:0[2-9]|10(?:\.1)?) • \d{2}\/\d{2}\/\d{4}/);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.build details').getAttribute('open'), null);
    await openSecondaryRoutes(page);
    assert.equal(await route.count(), 1, 'Demo 02 exposes the synthetic CSV preview route to Gestor');
    await tabTo(route);
    await page.keyboard.press('Enter');
    await heading('Prévia de CSV');
    assert.equal(await focused(page.locator('h1')), true);
    assert.equal(await page.locator('input[type=file],a[download]').count(), 0);
    assert.equal(await text(status), 'Exemplo selecionado: estrutura válida, 5 de 5 registros exibidos.');
    await page.getByText('Estrutura válida para prévia', {exact:true}).waitFor();
    const metadata = clean(await text(page.getByRole('region', {name:'Metadados do lote'})));
    assert.match(metadata, /manual.*v0.*29\/02\/2024.*Pessoa Sintética.*UTF-8.*CONTA, TITULO, COMPROMISSO.*C001/);
    assert.deepEqual((await rows()).map(row => row.slice(0,4)), [
      ['1','LOTE','Aceito','Sem ressalvas'], ['2','CONTA','Aceito','Sem ressalvas'],
      ['4','TITULO','Aceito','Sem ressalvas'], ['5','TITULO','Aceito','Sem ressalvas'],
      ['6','COMPROMISSO','Aceito','Sem ressalvas'],
    ]);
    assert.match(await text(region), /-R\$ 12,34/);
    assert.match(await text(region), /R\$ 20,05/);
    assert.match(await text(region), /06\/03\/2024: R\$ 100,25/);
    await inspect('csv-valido', width, width === 1440);
    await tabTo(sample);
    await page.keyboard.press('ArrowDown');
    assert.equal(await sample.inputValue(), 'blocked');
    assert.equal(await focused(sample), true);
    await page.getByText('Lote bloqueado', {exact:true}).waitFor();
    await page.getByText(/Linhas recuperadas servem apenas para diagnóstico/).waitFor();
    assert.equal(await text(status), 'Exemplo selecionado: lote bloqueado, 5 de 5 registros exibidos.');
    const diagnostics = clean(await text(page.getByRole('region', {name:'Problemas do lote'})));
    assert.match(diagnostics, /Linha 5: Tipo de registro desconhecido/);
    const inventory = await rows();
    assert.deepEqual(inventory.map(row => row.slice(0,4)), [
      ['1','LOTE','Aceito','Sem ressalvas'], ['2','CONTA','Aceito','Sem ressalvas'],
      ['3','TITULO','Pendente','Conta informada não consta entre as contas aceitas'],
      ['4','TITULO','Rejeitado','Valor em aberto maior que o original'],
      ['5','—','Rejeitado','Tipo de registro desconhecido'],
    ]);
    assert.doesNotMatch(await text(page.locator('main')), /MARCADOR-REJEITADO/);
    assert.equal(await page.locator('.csv-preview').getByRole('button',{name:/ativar|aplicar|confirmar|salvar|importar/i}).count(),0);
    await inspect('csv-bloqueado', width, true);
    const ax = (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored);
    for (const [role,name] of [['combobox','Exemplo sintético'],['combobox','Estado da linha'],['region','Inventário de linhas'],['table','Registros do CSV por linha de origem'],['columnheader','Motivo'],['status','']]) {
      assert.ok(ax.some(n=>n.role?.value===role && n.name?.value===name), `AX ${role}: ${name}`);
    }
    await tabTo(filter);
    await page.keyboard.press('End');
    assert.equal(await filter.inputValue(), 'rejeitado');
    assert.equal(await focused(filter), true);
    assert.equal(await text(status), 'Filtro atualizado (Rejeitado): lote bloqueado, 2 de 5 registros exibidos.');
    assert.deepEqual((await rows()).map(row => row[0]), ['4','5']);
    await page.keyboard.press('ArrowUp');
    assert.deepEqual((await rows()).map(row => row[0]), ['3']);
    await page.keyboard.press('ArrowUp');
    assert.deepEqual((await rows()).map(row => row[0]), ['1','2']);
    await page.keyboard.press('Home');
    assert.deepEqual(await rows(), inventory);
    let localKeyboardScroll;
    if (width === 320) {
      await tabTo(region);
      assert.ok(await region.evaluate(el=>el.scrollWidth>el.clientWidth && el.scrollLeft===0));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.activeElement.scrollLeft>0);
      for (let i=0; i<24; i++) await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>{const el=document.activeElement; return Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft)<=1;});
      const geometry = await region.evaluate(el=>{
        const amount = el.querySelector('.amount');
        const range = new Range(); range.selectNodeContents(amount);
        const box = range.getBoundingClientRect(), pane = el.getBoundingClientRect();
        return {pageX:window.scrollX, left:el.scrollLeft, extent:el.scrollWidth-el.clientWidth,
          amountOnOneLine:range.getClientRects().length===1, amountWithinPane:box.left>=pane.left && box.right<=pane.right};
      });
      assert.equal(geometry.pageX,0);
      assert.equal(geometry.amountOnOneLine,true);
      assert.equal(geometry.amountWithinPane,true);
      localKeyboardScroll = {...geometry, ...await captureViewport('csv-bloqueado-scroll-direita-320')};
    }
    await filter.selectOption('rejeitado');
    await sample.selectOption('valid');
    assert.equal(await filter.inputValue(), 'rejeitado');
    assert.equal(await rows().then(r=>r.length), 0);
    await page.getByText('Nenhum registro com este estado. Escolha outro filtro.').waitFor();
    assert.equal(await text(status), 'Exemplo selecionado: estrutura válida, 0 de 5 registros exibidos.');
    await home.click();
    await heading('Início');
    assert.deepEqual(await cash(), reference);
    await profile.selectOption('finance');
    await openSecondaryRoutes(page);
    await route.click();
    await heading('Prévia de CSV');
    await profile.selectOption('consult');
    await heading('Início');
    assert.equal(await route.count(),0);
    assert.equal(await sample.count(),0);
    assert.deepEqual(await cash(),reference);
    await page.reload();
    await start.click();
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await sample.inputValue(),'valid');
    assert.equal(await filter.inputValue(),'all');
    assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]]);
    checks.push({width, rowsValid:5, rowsBlocked:5, issues:1, filtered:{aceito:2,pendente:1,rejeitado:2}, accessibilityTree:true,
      trustedKeyboard:true, localKeyboardScroll, cashUnchanged:true, consultRouteAbsent:true, reloadReset:true});
  }
  return checks;
}
