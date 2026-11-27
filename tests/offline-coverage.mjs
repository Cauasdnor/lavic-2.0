import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import { recordCoverage } from '../src/import/coverage.ts';
import { native } from './offline-activation.mjs';

const snapshot = { synthetic:true, companyId:'empresa-sintetica', version:`activation-v0:${native.reviewId}` };
const proof = { confirmedBy:'financeiro-sintetico', confirmedOn:'2024-03-02', validThrough:'2024-03-05' };
const absent = { state:'confirmed-absent', ...proof };
const complete = { balances:{state:'confirmed',amountCents:10835,...proof}, arrears:{state:'confirmed',amountCents:0,...proof},
  payroll:absent, taxes:absent, unbilledOrders:absent };
const v1 = recordCoverage(snapshot, complete);
const v2 = recordCoverage(snapshot, {...complete, payroll:{state:'estimated',amountCents:8000}}, v1);
const v3 = recordCoverage(snapshot, {...complete, taxes:{...absent,validThrough:'2024-03-03'}}, v2);

export async function verifyCoverage({page, cdp, url, heading, inspect}) {
  const observations = [];
  const button = name => page.getByRole('button',{name,exact:true});
  const route = button('Confirmar cobertura');
  const review = button('Revisar cobertura');
  const save = button('Registrar versão de cobertura');
  const cancel = button('Cancelar revisão de cobertura');
  const picker = page.getByLabel('Exemplo de cobertura');
  const active = page.getByRole('region',{name:'Cobertura do retrato ativo'});
  const archive = page.getByRole('region',{name:'Versão anterior de cobertura'});
  const proposed = page.getByRole('region',{name:'Checklist em revisão'});
  const status = page.getByRole('status');
  const cash = () => page.locator('#cash-worst,#cash-headroom,#input-hash,#daily tbody').allTextContents();
  const activeSnapshot = () => page.getByRole('region',{name:'Retrato ativo do exercício'}).innerText();
  const previousSnapshot = () => page.getByRole('region',{name:'Retrato anterior do exercício'}).innerText();
  const focused = el => el.evaluate(node=>node===document.activeElement && node.matches(':focus-visible'));
  async function tabTo(el, direction = 'Tab') {
    for (let i=0; i<30 && !await focused(el); i++) await page.keyboard.press(direction);
    assert.equal(await focused(el),true);
    assert.ok(await el.evaluate(node=>{
      const r=node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'focused control is not obscured');
  }
  async function enter(el) { await tabTo(el); await page.keyboard.press('Enter'); }
  async function unsaved() {
    const text = await active.innerText();
    assert.equal((text.match(/Não informado/g) ?? []).length,5);
    assert.match(text,/Cobertura parcial/);
    assert.doesNotMatch(text,/coverage-v0:/);
    assert.equal(await archive.count(),0);
  }
  async function record(expected, width) {
    const savedBefore = await active.innerText();
    await enter(review);
    assert.ok(await focused(proposed.getByRole('heading')));
    assert.equal(await active.innerText(),savedBefore);
    if (width) await inspect('cobertura-revisao',width,true);
    await enter(save);
    assert.match(await status.innerText(),/Versão de cobertura registrada/);
    assert.ok(await focused(status));
    assert.equal(await active.locator('code').first().innerText(),expected.version);
    if (expected.previousVersion) assert.match(await active.innerText(),new RegExp(expected.previousVersion));
  }
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await button('Ver demonstração').click();
    const reference = await cash();
    assert.equal(reference.length,4);
    await openSecondaryRoutes(page);
    assert.equal(await route.count(),1,'Demo 05 exposes coverage as a separate exercise');
    await enter(route);
    await heading('Confirmar cobertura');
    assert.ok(await focused(page.locator('h1')));
    assert.match(await status.innerText(),/Ative um lote apto/);
    assert.equal(await picker.count()+await save.count()+await active.count(),0);
    await openSecondaryRoutes(page);
    await enter(button('Ativar lote'));
    await page.getByLabel('Lote sintético a ativar').selectOption('blocked');
    await openSecondaryRoutes(page);
    await enter(route);
    assert.match(await status.innerText(),/Ative um lote apto/);
    assert.equal(await picker.count()+await save.count()+await active.count(),0);
    await openSecondaryRoutes(page);
    await enter(button('Ativar lote'));
    await enter(button('Revisar lote'));
    await enter(button('Confirmar ativação sintética'));
    const snapshots = [await activeSnapshot(),await previousSnapshot()];
    await openSecondaryRoutes(page);
    await enter(route);
    await unsaved();
    assert.match(await page.locator('main').innerText(),/05\/03\/2024/);
    assert.match(await page.locator('main').innerText(),new RegExp(snapshot.version));
    await inspect('cobertura-nao-confirmada',width,true);
    await enter(review);
    assert.equal(await save.count(),1);
    await enter(cancel);
    assert.ok(await focused(review));
    await unsaved();
    await page.keyboard.press('Enter');
    await tabTo(picker,'Shift+Tab');
    await page.keyboard.press('End');
    assert.equal(await picker.inputValue(),'expired');
    assert.equal(await save.count()+await proposed.count(),0);
    await unsaved();
    await page.keyboard.press('Home');
    await enter(review);
    await openSecondaryRoutes(page);
    await enter(button('Ativar lote'));
    await openSecondaryRoutes(page);
    await enter(route);
    assert.equal(await proposed.count()+await save.count(),0);
    await unsaved();
    await record(v1,width);
    assert.match(await active.innerText(),/Cobertura completa/);
    assert.match(await active.innerText(),/Atrasos\s*Confirmado com valor\s*R\$\s*0,00/);
    const payroll = active.getByRole('listitem').filter({hasText:'Folha de pagamento'});
    assert.match(await payroll.innerText(),/Folha de pagamento\s*Ausência confirmada[\s\S]*financeiro-sintetico/);
    assert.doesNotMatch(await payroll.innerText(),/R\$/);
    assert.match(await active.innerText(),/02\/03\/2024.*05\/03\/2024/s);
    const frozen = await active.locator('ul').innerText();
    const ax = (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored);
    for (const [role,name] of [['combobox','Exemplo de cobertura'],['region','Cobertura do retrato ativo'],['status','']]) {
      assert.ok(ax.some(n=>n.role?.value===role && n.name?.value===name),`AX ${role}: ${name}`);
    }
    await inspect('cobertura-completa',width,true);
    await tabTo(picker,'Shift+Tab');
    await page.keyboard.press('ArrowDown');
    assert.equal(await picker.inputValue(),'estimated');
    assert.equal(await active.locator('code').first().innerText(),v1.version);
    await record(v2);
    assert.match(await active.innerText(),/Cobertura parcial.*Folha de pagamento.*Estimado.*R\$\s*80,00.*Estimativa não confirma/s);
    assert.equal(await archive.locator('code').first().innerText(),v1.version);
    assert.equal(await archive.locator('ul').innerText(),frozen);
    await inspect('cobertura-estimada',width,true);
    const second = await active.locator('ul').innerText();
    await tabTo(picker,'Shift+Tab');
    await page.keyboard.press('End');
    await record(v3);
    assert.match(await active.innerText(),/Cobertura parcial.*Impostos.*Vencido.*03\/03\/2024/s);
    assert.equal(await archive.locator('code').first().innerText(),v2.version);
    assert.equal(await archive.locator('ul').innerText(),second);
    await inspect('cobertura-vencida',width,true);
    await openSecondaryRoutes(page);
    await enter(button('Ativar lote'));
    assert.deepEqual([await activeSnapshot(),await previousSnapshot()],snapshots);
    await page.getByLabel('Lote sintético a ativar').selectOption('blocked');
    await openSecondaryRoutes(page);
    await enter(route);
    assert.equal(await active.locator('code').first().innerText(),v3.version);
    const persona = page.getByLabel('Perfil de demonstração');
    await persona.selectOption('finance');
    await heading('Início');
    assert.deepEqual(await cash(),reference);
    await openSecondaryRoutes(page);
    await enter(route);
    assert.equal(await active.locator('code').first().innerText(),v3.version);
    await persona.selectOption('consult');
    await heading('Início');
    assert.equal(await route.count()+await active.count()+await archive.count(),0);
    assert.deepEqual(await cash(),reference);
    await page.reload();
    await button('Ver demonstração').click();
    await openSecondaryRoutes(page);
    await enter(route);
    assert.match(await status.innerText(),/Ative um lote apto/);
    assert.equal(await active.count()+await archive.count(),0);
    assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]]);
    observations.push({width,snapshot:snapshot.version,nativeVersions:[v1.version,v2.version,v3.version],
      trustedKeyboard:true,accessibilityTree:true,explicitConfirmation:true,blockedReadOnly:true,draftDiscarded:true,
      zeroDistinctFromAbsence:true,estimatedPartial:true,expiredPartial:true,archiveIntact:true,snapshotsUnchanged:true,
      cashUnchanged:true,consultRouteAbsent:true,reloadReset:true});
  }
  return observations;
}
