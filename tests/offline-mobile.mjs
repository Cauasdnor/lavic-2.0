import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const names = ['Início','Simulação','Comparativo'];
const exercises = ['Prévia de CSV','Comparar lotes','Ativar lote','Confirmar cobertura','Projeção do lote','Residual não faturado','Resultados anteriores'];
const normalized = text => text.replace(/\s+/g,' ').trim();
const brl = cents => normalized(new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100));
const date = iso => iso.split('-').reverse().join('/');
const reserve = ['Acima da reserva','Saldo negativo','Acima da reserva','Abaixo da reserva'];
const box = el => { const {top,bottom,left,right} = el.getBoundingClientRect(); return {top,bottom,left,right}; };

export async function verifyMobile({page,cdp,url,heading,inspect,captureViewport,out,oracle}) {
  const button = name => page.getByRole('button',{name,exact:true});
  const nav = page.getByRole('navigation',{name:'Demonstração'});
  const menu = nav.locator('summary').filter({hasText:'Outras rotas'});
  const detailed = page.locator('summary').filter({hasText:'Ver tabela detalhada'});
  const table = page.getByRole('region',{name:'Tabela do comparativo'});
  const options = page.getByRole('region',{name:'Resumo das opções'});
  const isFocused = locator => locator.evaluate(el=>el===document.activeElement);
  async function tabTo(locator, direction='Tab') {
    const visited=[];
    for(let n=0;n<40;n++) {
      visited.push(await page.evaluate(()=>`${document.activeElement.tagName}: ${document.activeElement.getAttribute('type') ?? document.activeElement.innerText?.slice(0,60)}`));
      if(await isFocused(locator)) {
        assert.ok(await locator.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.matches(':focus-visible') && el.contains(document.elementFromPoint(r.x+Math.min(r.width/2,10),r.y+Math.min(r.height/2,10)));
        }), 'keyboard target has visible, unobscured focus');
        return n;
      }
      await page.keyboard.press(direction);
    }
    assert.fail(`keyboard target ${locator} not reached; focus order: ${visited.join(' / ')}`);
  }
  async function enter(locator,direction) { const tabs=await tabTo(locator,direction); await page.keyboard.press('Enter'); return tabs; }
  async function route(name) { await heading(name); assert.ok(await isFocused(page.getByRole('heading',{level:1,name}))); }
  async function start(width) {
    await page.setViewportSize({width,height:width===320?740:940});
    await page.goto(url);
    await button('Ver demonstração').click();
    await route('Início');
    await page.evaluate(async()=>{ await document.fonts.ready; window.scrollTo(0,0); });
  }
  const rendered = async (name,width) => {
    // Activate CSS/media conditions in the real browser. Keep the snapshot local and omit the embedded font bytes.
    const dom = await page.evaluate(() => `<html lang="pt-BR"><head><meta name="viewport" content="width=device-width"><title>${document.title}</title>${[...document.querySelectorAll('style')].map(s=>s.outerHTML.replace(/data:font[^)]+/g,'')).join('')}</head><body>${document.body.cloneNode(true).outerHTML.replace(/^<body>|<\/body>$/g,'').replace(/<script[\s\S]*?<\/script>/g,'')}</body></html>`);
    writeFileSync(resolve(out,`rendered/${name}-${width}.html`),dom);
  };
  const home = [], compare = [], access = [], insets = [];
  for(const width of [320,768,1440]) {
    await start(width);
    const worst=page.locator('#cash-worst');
    assert.equal(normalized(await worst.innerText()),brl(oracle.none.worst[1]));
    const worstDate=page.locator('.readout time');
    assert.equal(await worstDate.innerText(),date(oracle.none.worst[0]));
    const simulate=button('Simular compra');
    const worstBox=await worst.evaluate(box), dateBox=await worstDate.evaluate(box);
    if(width===320) {
      assert.ok([worstBox,dateBox].every(r=>r.top>=0 && r.bottom<=740),`lowest balance and date must be above the 740px fold: ${JSON.stringify({worstBox,dateBox})}`);
    }
    assert.equal(await simulate.count(),1,'Início has a direct Simular compra action');
    const actionBox=await simulate.evaluate(box);
    if(width===320) assert.ok(actionBox.top>=0 && actionBox.bottom<=740,`Simular compra must be above the fold: ${JSON.stringify(actionBox)}`);
    await inspect('gestor-inicio',width);
    const capture=await captureViewport(`gestor-inicio-dobra-${width}`);
    await rendered('inicio',width);
    home.push({width,worstBox,dateBox,actionBox,...capture,tabsToSimulate:await enter(simulate)});
    await route('Simulação');
    await inspect('gestor-simulacao',width,true);
    await rendered('simulacao',width);
    await enter(button('Comparar opções'));
    await route('Comparativo');
    if(width!==1440) {
      assert.equal(await options.count(),1,'Comparativo offers a visible narrow-screen summary');
      assert.equal(await table.count(),0,'detailed table is initially collapsed');
      assert.deepEqual(await options.getByRole('heading',{level:3}).allTextContents(),['Não comprar','À vista','A prazo','Em etapas']);
      const records = await options.locator('li').evaluateAll(rows=>rows.map(row=>({
        values:[...row.querySelectorAll('dd')].map(dd=>dd.innerText.replace(/\s+/g,' ').trim()),
        fits:row.scrollWidth<=row.clientWidth,
        singleLine:[...row.querySelectorAll('.amount, time')].every(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length===1;})
      })));
      assert.deepEqual(records.map(r=>r.values),Object.values(oracle).map(({worst,after},i)=>[
        `${brl(worst[1])} em ${date(worst[0])}`,reserve[i],brl(after.reduce((total,[,cents])=>total+cents,0))
      ]));
      assert.ok(records.every(r=>r.fits&&r.singleLine));
      compare.push({width,records});
      await inspect('gestor-comparativo-resumo',width,true);
      await rendered('comparativo',width);
      await enter(detailed);
      await page.keyboard.press('Tab');
      assert.equal(await tabTo(table),0);
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.activeElement.scrollLeft>0);
      assert.equal(await page.evaluate(()=>window.scrollX),0);
      const inset = await table.evaluate(el=>{
        const th=el.querySelector('th'), r=document.createRange();r.selectNodeContents(th);
        return r.getBoundingClientRect().left-th.getBoundingClientRect().left;
      });
      assert.ok(inset>=8,'table text is inset inside the header cell, not the scroll wrapper');
      insets.push({width,tableHeader:inset});
      await inspect('gestor-comparativo-detalhes-abertos',width,true);
      await rendered('comparativo-detalhes',width);
      await enter(detailed,'Shift+Tab');
      assert.equal(await table.count(),0);
      assert.ok(await isFocused(detailed));
    } else {
      assert.equal(await menu.count(),0);
      assert.equal(await options.count(),0);
      assert.equal(await table.count(),1);
      await inspect('gestor-comparativo-amplo',width,true);
      await rendered('comparativo',width);
    }
  }
  await start(320);
  assert.deepEqual(await nav.getByRole('button').allTextContents(),names.slice(0,2));
  assert.equal(await menu.getAttribute('aria-expanded'),null,'native disclosure has no redundant ARIA state');
  await enter(menu,'Shift+Tab');
  const tree = await cdp.send('Accessibility.getFullAXTree');
  const axDisclosure = tree.nodes.find(n=>!n.ignored && n.name?.value==='Outras rotas');
  assert.equal(axDisclosure?.properties?.find(p=>p.name==='expanded')?.value?.value,true);
  assert.deepEqual(await nav.getByRole('button').allTextContents(),[...names.slice(0,2),...exercises,'Acessos']);
  await inspect('gestor-menu-expandido',320,true);
  await rendered('menu-expandido',320);
  for(const name of [...exercises,'Acessos']) {
    if(!(await button(name).count())) await enter(menu,'Shift+Tab');
    await enter(button(name));
    await route(name);
    assert.equal(await button(name).count(),0,'secondary menu closes after navigation');
    await enter(menu,'Shift+Tab');
    assert.equal(await button(name).getAttribute('aria-current'),'page');
    await enter(menu,'Shift+Tab');
    access.push(name);
  }
  const profile=page.getByLabel('Perfil de demonstração');
  const coverage=page.getByLabel('Cobertura sintética');
  await profile.selectOption('finance');
  await route('Início');
  await enter(menu,'Shift+Tab');
  assert.deepEqual(await nav.getByRole('button').allTextContents(),[...names.slice(0,2),...exercises]);
  await profile.selectOption('consult');
  assert.equal(await menu.count(),0);
  assert.deepEqual(await nav.getByRole('button').allTextContents(),names.slice(0,1));
  assert.equal(await button('Simular compra').count(),0);
  await profile.selectOption('manager');
  await coverage.selectOption('empty');
  assert.equal(await button('Simular compra').count(),0);
  assert.deepEqual(await nav.getByRole('button').allTextContents(),names.slice(0,1));
  await coverage.selectOption('partial');
  await page.evaluate(()=>window.scrollTo(0,0));
  const partialFold = await Promise.all([page.locator('#cash-worst'),page.locator('.readout time'),button('Simular compra')].map(el=>el.evaluate(box)));
  assert.ok(partialFold.every(r=>r.top>=0 && r.bottom<=740),`preliminary minimum, date and action must also fit the fold: ${JSON.stringify(partialFold)}`);
  const partialCapture=await captureViewport('gestor-inicio-parcial-dobra-320');
  await rendered('inicio-parcial',320);
  await enter(button('Simular compra'));
  await route('Simulação');
  await enter(button('Comparar opções'));
  await route('Comparativo');
  assert.equal(await options.getByText('Menor saldo conhecido',{exact:true}).count(),4);
  assert.equal(await options.getByText(/reserva/i).count(),0);
  assert.deepEqual(await options.locator('li dl > div:last-child dd').allTextContents().then(xs=>xs.map(normalized)), Object.values(oracle).map(({after})=>brl(after.reduce((total,[,cents])=>total+cents,0))));
  assert.equal(await page.getByText(/Os saldos conhecidos não permitem concluir sobre a reserva/).count(),1);
  await inspect('gestor-comparativo-parcial',320,true);
  await rendered('comparativo-parcial',320);
  await enter(button('Simulação'),'Shift+Tab');
  await page.getByRole('group',{name:'A prazo',exact:true}).getByLabel('Fornecedor ofereceu').uncheck();
  await enter(button('Comparar opções'));
  await route('Comparativo');
  const missing=options.getByRole('listitem').filter({has:page.getByRole('heading',{name:'A prazo',exact:true})});
  assert.equal(await missing.getByText('Condição não informada').count(),1);
  assert.equal(await missing.locator('dl').count(),0);
  await inspect('gestor-comparativo-sem-condicao',320,true);
  await rendered('comparativo-sem-condicao',320);
  await enter(button('Simulação'),'Shift+Tab');
  for(const name of ['À vista','Em etapas']) await page.getByRole('group',{name,exact:true}).getByLabel('Fornecedor ofereceu').uncheck();
  const term = page.getByRole('group',{name:'A prazo',exact:true});
  await term.getByLabel('Fornecedor ofereceu').check();
  await page.getByLabel('Valor da compra em reais').fill('90.071.992.547.409,90');
  await term.getByLabel('Encargos em reais').fill('0,03');
  await term.getByLabel('Valor do pagamento 1').fill('90.071.992.547.409,90');
  await term.getByLabel('Valor do pagamento 2').fill('0,03');
  await enter(button('Comparar opções'));
  await route('Comparativo');
  assert.equal(normalized(await missing.locator('dl > div:last-child dd').innerText()),'R$ 90.071.992.547.409,93','future instalments retain exact cents even when the total exceeds the safe integer limit');

  await start(320);
  await enter(menu,'Shift+Tab');
  await tabTo(coverage);
  await page.keyboard.press('ArrowDown');
  assert.equal(await coverage.inputValue(),'partial');
  assert.equal(await menu.locator('..').getAttribute('open'),null);
  assert.equal(await page.getByRole('heading',{level:1}).innerText(),'Início');
  assert.ok(await isFocused(coverage),'changing coverage on Início closes Outras rotas without stealing selector focus');
  assert.equal(await page.getByText('Leitura preliminar.',{exact:true}).count(),1);
  assert.equal(await tabTo(coverage),0);
  const coverageCapture = await captureViewport('gestor-foco-cobertura-320');

  await start(320);
  await enter(button('Simular compra'));
  await enter(button('Comparar opções'));
  await route('Comparativo');
  await enter(detailed);
  await page.keyboard.press('Tab');
  assert.equal(await tabTo(table),0);
  const original = await table.elementHandle();
  const tableFocus = [];
  for (const width of [1000,320]) {
    await page.setViewportSize({width,height:740});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const state = await original.evaluate(el=>({
      width:innerWidth, same:el===document.querySelector('[aria-label="Tabela do comparativo"]'),
      focused:el===document.activeElement, active:document.activeElement.tagName,
      open:el.closest('details')?.open, focusVisible:el.matches(':focus-visible'),
      unobscured:el.contains(document.elementFromPoint(el.getBoundingClientRect().left+10,el.getBoundingClientRect().top+10)),
    }));
    tableFocus.push(state);
  }
  assert.deepEqual(tableFocus,[1000,320].map(width=>({width,same:true,focused:true,active:'DIV',open:true,focusVisible:true,unobscured:true})),
    'resizing keeps focus on the same table region and leaves the narrow disclosure open');
  assert.equal(await table.count(),1);
  assert.equal(await tabTo(table),0);
  const tableCapture = await captureViewport('gestor-foco-tabela-redimensionada-320');
  await enter(detailed,'Shift+Tab');
  assert.equal(await table.count(),0);
  return {home,partialHome:{width:320,boxes:partialFold,...partialCapture},compare,access,insets,axDisclosure:{role:axDisclosure.role.value,expanded:true},focus:{coverage:{width:320,value:'partial',menuOpen:false,focused:true,...coverageCapture},table:tableFocus,tableCapture}};
}
