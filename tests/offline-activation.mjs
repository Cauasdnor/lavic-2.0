import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { previewCsv } from '../src/import/csv.ts';
import { reviewActivation } from '../src/import/activate.ts';

const bytes = name => readFileSync(new URL(`./fixtures/activation-${name}.csv`, import.meta.url));
const company = { synthetic:true, companyId:'empresa-sintetica' };
const seed = { ...company, version:'retrato-ativacao-01', coverageVersion:'cobertura-exemplo-01', positions:
  previewCsv(bytes('before')).rows.slice(1).map(({ kind, value, line }) => ({ kind, value,
    origin:{ source:'ERP-sintetico', batchId:'lote-ativacao-01', baseDate:'2024-02-29', line } })) };
export const native = reviewActivation(seed, { ...company, batchId:'lote-ativacao-02', bytes:bytes('incoming') });
const focused = target => target.evaluate(el => el === document.activeElement && el.matches(':focus-visible'));

export async function verifyActivation({page, cdp, url, heading, inspect}) {
  const checks = [];
  const nav = name => page.getByRole('button',{name,exact:true});
  const route = nav('Ativar lote');
  const review = nav('Revisar lote');
  const confirm = nav('Confirmar ativação sintética');
  const cancel = nav('Cancelar revisão');
  const sample = page.getByLabel('Lote sintético a ativar');
  const active = page.getByRole('region',{name:'Retrato ativo do exercício'});
  const previous = page.getByRole('region',{name:'Retrato anterior do exercício'});
  const status = page.getByRole('status');
  const proposal = page.getByRole('region',{name:'Mudanças para revisão'});
  const cash = () => page.locator('#cash-worst,#cash-headroom,#input-hash,#daily tbody').allTextContents();
  const normalized = target => target.innerText().then(s => s.replace(/\s+/g,' ').trim());
  const inventory = target => target.locator('tbody tr').evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.innerText.replace(/\s+/g,' ').trim())));
  const opening = [['A','R$ 20,00','ERP-sintetico · lote-ativacao-01 · 29/02/2024 · Linha 2'],
    ['B','R$ 30,00','ERP-sintetico · lote-ativacao-01 · 29/02/2024 · Linha 3'],
    ['D','R$ 40,00','ERP-sintetico · lote-ativacao-01 · 29/02/2024 · Linha 4']];
  const successor = [['A','R$ 25,01','ERP-sintetico · lote-ativacao-02 · 02/03/2024 · Linha 2'],
    opening[1],opening[2],['C','R$ 12,34','ERP-sintetico · lote-ativacao-02 · 02/03/2024 · Linha 3']];
  async function tabTo(target) {
    for (let n=0; n<26 && !(await focused(target)); n++) await page.keyboard.press('Tab');
    assert.equal(await focused(target),true,'trusted Tab reaches '+await target.innerText());
    assert.equal(await target.evaluate(el => { const r=el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+Math.min(12,r.height/2))); }),true);
  }
  async function blocked(expected) {
    await page.getByRole('heading',{name:'Ativação indisponível'}).waitFor();
    assert.match(await status.innerText(),/Lote bloqueado/);
    assert.equal(await review.count()+await confirm.count()+await proposal.count(),0);
    const diagnostic = page.getByRole('region',{name:'Diagnóstico do lote'});
    assert.match(await diagnostic.innerText(), /Linha 5: Tipo de registro desconhecido/);
    assert.deepEqual(await diagnostic.locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.cells[2].textContent)),
      ['Aceito','Aceito','Pendente','Rejeitado','Rejeitado']);
    assert.deepEqual(await inventory(active),expected);
  }
  assert.equal(native.status,'reviewable');
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await nav('Ver demonstração').click();
    await heading('Início');
    const reference = await cash();
    assert.equal(reference.length,4);
    await openSecondaryRoutes(page);
    assert.equal(await route.count(),1,'Demo 04 exposes the separate activation route');
    await tabTo(route);
    await page.keyboard.press('Enter');
    await heading('Ativar lote');
    assert.equal(await focused(page.locator('h1')),true);
    assert.deepEqual(await inventory(active),opening);
    assert.equal(await confirm.count()+await previous.count()+await proposal.count(),0);
    assert.equal(await page.locator('input[type=file],a[download]').count(),0);
    await tabTo(review);
    await page.keyboard.press('Enter');
    assert.equal(await focused(page.getByRole('heading',{name:'Mudanças para revisão'})),true);
    assert.deepEqual(await proposal.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[...row.cells].map(cell=>cell.innerText.replace(/\s+/g,' ').trim()))),
      [['A','Alterado','R$ 20,00','R$ 25,01'],['B','Preservado','R$ 30,00','R$ 30,00'],['D','Preservado','R$ 40,00','R$ 40,00'],['C','Novo','—','R$ 12,34']]);
    assert.deepEqual(await inventory(active),opening);
    const ax = (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored);
    for (const [role,name] of [['combobox','Lote sintético a ativar'],['button','Confirmar ativação sintética'],['region','Mudanças para revisão'],['status','']]) {
      assert.ok(ax.some(n=>n.role?.value===role && n.name?.value===name),`AX ${role}: ${name}`);
    }
    await inspect('ativacao-revisao',width,true);
    if (width === 320) {
      const table = page.getByRole('region',{name:'Saldos anteriores e propostos'});
      await tabTo(table);
      assert.ok(await table.evaluate(el=>el.scrollWidth>el.clientWidth));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.activeElement.scrollLeft > 0);
      assert.equal(await page.evaluate(()=>window.scrollX),0);
    }
    await tabTo(cancel);
    await page.keyboard.press('Enter');
    assert.equal(await focused(review),true);
    assert.equal(await confirm.count(),0);
    assert.deepEqual(await inventory(active),opening);
    await page.keyboard.press('Enter');
    await tabTo(sample);
    await page.keyboard.press('End');
    assert.equal(await focused(sample),true);
    await blocked(opening);
    assert.equal(await previous.count(),0);
    await inspect('ativacao-bloqueada',width,true);
    await page.keyboard.press('Home');
    assert.equal(await confirm.count(),0,'changing fixtures discards review');
    await tabTo(review);
    await page.keyboard.press('Enter');
    await tabTo(confirm);
    await page.keyboard.press('Enter');
    assert.match(await status.innerText(),/Lote ativado.*Cobertura não confirmada/);
    assert.equal(await focused(status),true);
    assert.match(await normalized(active),new RegExp(`activation-v0:${native.reviewId}`));
    assert.match(await normalized(active),/Cobertura não confirmada/);
    assert.doesNotMatch(await normalized(active),/cobertura-exemplo-01/);
    assert.deepEqual(await inventory(active),successor);
    assert.match(await normalized(previous),/retrato-ativacao-01.*cobertura-exemplo-01/);
    assert.deepEqual(await inventory(previous),opening);
    assert.equal(await review.count()+await confirm.count(),0);
    await inspect('ativacao-concluida',width,true);
    await tabTo(sample);
    await page.keyboard.press('End');
    await blocked(successor);
    assert.deepEqual(await inventory(previous),opening);
    await nav('Início').click();
    await heading('Início');
    assert.deepEqual(await cash(),reference);
    const profile = page.getByLabel('Perfil de demonstração');
    await profile.selectOption('finance');
    await openSecondaryRoutes(page);
    await route.click();
    assert.deepEqual(await inventory(active),successor);
    assert.deepEqual(await inventory(previous),opening);
    await profile.selectOption('consult');
    await heading('Início');
    assert.equal(await route.count()+await previous.count()+await active.count(),0);
    assert.deepEqual(await cash(),reference);
    await page.reload();
    await nav('Ver demonstração').click();
    await openSecondaryRoutes(page);
    await route.click();
    assert.equal(await sample.inputValue(),'eligible');
    assert.deepEqual(await inventory(active),opening);
    assert.equal(await previous.count()+await confirm.count(),0);
    assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]]);
    checks.push({width,nativeReviewId:native.reviewId,trustedKeyboard:true,accessibilityTree:true,explicitApproval:true,reviewDiscarded:true,
      blockedReadOnly:true,priorIntact:true,provenancePreserved:true,coverageUnconfirmed:true,cashUnchanged:true,consultRouteAbsent:true,reloadReset:true});
  }
  return checks;
}
