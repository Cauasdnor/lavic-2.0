import { openSecondaryRoutes } from './offline-menu.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {project} from '../src/engine.ts';
import {fixture} from '../src/demo.ts';

const {grant} = JSON.parse(readFileSync(new URL('./fixtures/access-policy.json', import.meta.url)));
const {companyId: companyA, targetUserId: newcomer, actorUserId: admin, at} = grant.expectedEvent;
const companyB = 'sint-empresa-b';

export async function verifyAccess({page, cdp, url, heading, inspect}) {
  const route = page.getByRole('button', {name:'Acessos', exact:true});
  const open = page.getByRole('button', {name:'Ver demonstração'});
  const profile = page.getByLabel('Perfil de demonstração');
  const company = page.getByLabel('Empresa sintética');
  const target = page.getByLabel('Usuário-alvo sintético');
  const action = page.getByLabel('Ação sintética');
  const review = page.getByRole('button', {name:'Revisar alteração'});
  const confirm = page.getByRole('button', {name:'Confirmar alteração'});
  const cancel = page.getByRole('button', {name:'Cancelar revisão'});
  const memberships = page.getByRole('region', {name:'Vínculos sintéticos'});
  const audit = page.getByRole('region', {name:'Trilha de auditoria'});
  const memberRows = () => memberships.getByRole('listitem').allTextContents();
  const events = () => audit.getByRole('listitem').evaluateAll(rows => rows.map(row => [...row.querySelectorAll('dd')].map(dd => dd.textContent)));
  const status = page.getByRole('status');
  const cashHash = project(fixture('complete')).inputHash;
  async function enter(locator) {
    for (let i=0;i<36 && !(await locator.evaluate(el=>el===document.activeElement));i++) await page.keyboard.press('Tab');
    assert.ok(await locator.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
    await page.keyboard.press('Enter');
  }
  async function prepare(user, operation) {
    await target.selectOption(user);
    await action.selectOption(operation);
    await enter(review);
  }
  async function apply(user, operation) { await prepare(user,operation); await enter(confirm); }
  const observations = [];
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:940});
    await page.goto(url);
    await open.click();
    await openSecondaryRoutes(page);
    assert.equal(await route.count(), 1, 'Gestor exposes the Acessos exercise');
    assert.match(await page.locator('.build').innerText(), /Dados sintéticos • Demo (?:09|10(?:\.1)?) • \d{2}\/\d{2}\/\d{4}/);
    await enter(route);
    await heading('Acessos');
    assert.ok(await page.locator('h1').evaluate(el=>el===document.activeElement));
    assert.match(await page.locator('main').innerText(), /Sem autenticação real, sessão persistente ou RLS/);
    assert.equal(await page.locator('main input').count(), 0);
    assert.equal(await company.inputValue(),companyA);
    const seed = await memberRows();
    assert.equal(seed.length, 2);
    assert.match(seed[1], /sint-operador.*2.*consultar/s);
    assert.deepEqual(await events(), []);
    await inspect('acessos-inicial',width,true);

    await prepare(newcomer,'grant');
    assert.ok(await confirm.evaluate(el=>el!==document.activeElement));
    assert.deepEqual(await memberRows(), seed);
    assert.deepEqual(await events(), []);
    await inspect('acessos-revisao',width,true);
    await enter(cancel);
    assert.equal(await confirm.count(),0);
    assert.ok(await review.evaluate(el=>el===document.activeElement));
    assert.deepEqual(await memberRows(),seed);
    assert.deepEqual(await events(),[]);

    await prepare(newcomer,'grant');
    await page.keyboard.press('Tab');
    assert.ok(await confirm.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    assert.equal(await confirm.count(),0);
    assert.ok(await review.evaluate(el=>el===document.activeElement));
    await prepare(newcomer,'grant');
    await action.selectOption('revoke');
    assert.equal(await confirm.count(),0);
    assert.deepEqual(await memberRows(),seed);
    assert.deepEqual(await events(),[]);

    await prepare(newcomer,'grant');
    await company.selectOption(companyB);
    assert.equal(await confirm.count(),0);
    const seedB = await memberRows();
    assert.equal(seedB.length,2);
    assert.match(seedB[1], /sint-operador.*4.*importar/s);
    assert.deepEqual(await events(),[]);
    assert.equal(await target.locator(`option[value="${newcomer}"]`).count(),0);
    await company.selectOption(companyA);
    assert.deepEqual(await memberRows(),seed);
    await apply(newcomer,'grant');
    await status.getByText(/Alteração registrada/).waitFor();
    assert.ok(await review.evaluate(el=>el===document.activeElement));
    const first = [grant.expectedEvent.id,companyA,admin,'Concessão',newcomer,at,'1'];
    assert.deepEqual(await events(),[first]);
    assert.match((await memberRows()).at(-1), /sint-novo.*1.*importar, consultar/s);

    await apply(newcomer,'revoke');
    await status.getByText(/Alteração registrada/).waitFor();
    const revoked = await memberRows();
    assert.match(revoked.at(-1), /sint-novo.*2.*Revogado/s);
    const trail = [first,['sint-evento-2',companyA,admin,'Revogação',newcomer,'2026-01-02T03:04:06.000Z','2']];
    assert.deepEqual(await events(),trail);
    await inspect('acessos-auditoria',width,true);

    await apply(newcomer,'grant');
    await status.getByText(/Use a restauração explícita/).waitFor();
    assert.deepEqual(await events(),trail);
    assert.deepEqual(await memberRows(),revoked);
    await apply(admin,'revoke');
    await status.getByText(/último administrador ativo/).waitFor();
    assert.deepEqual(await events(),trail);
    assert.deepEqual(await memberRows(),revoked);
    await inspect('acessos-recusado',width,true);
    const ax = await cdp.send('Accessibility.getFullAXTree');
    for (const [role,name] of [['combobox','Empresa sintética'],['region','Trilha de auditoria'],['status','']]) {
      assert.ok(ax.nodes.some(node=>!node.ignored && node.role?.value===role && node.name?.value===name),name);
    }

    await company.selectOption(companyB);
    assert.deepEqual(await memberRows(),seedB);
    assert.deepEqual(await events(),[]);
    await company.selectOption(companyA);
    assert.deepEqual(await memberRows(),revoked);
    assert.deepEqual(await events(),trail);
    await apply(newcomer,'regrant');
    await status.getByText(/Alteração registrada/).waitFor();
    const restored = [...trail,['sint-evento-3',companyA,admin,'Restauração explícita',newcomer,'2026-01-02T03:04:07.000Z','3']];
    assert.deepEqual(await events(),restored);
    assert.match((await memberRows()).at(-1),/sint-novo.*3.*Ativo.*importar, consultar/s);

    await prepare(newcomer,'revoke');
    await profile.selectOption('finance');
    await heading('Início');
    assert.equal(await route.count(),0);
    assert.equal(await audit.count(),0);
    assert.equal(await page.locator('#input-hash').textContent(),cashHash);
    await profile.selectOption('consult');
    assert.equal(await route.count(),0);
    await profile.selectOption('manager');
    await openSecondaryRoutes(page);
    await enter(route);
    assert.equal(await confirm.count(),0);
    assert.deepEqual(await events(),restored);
    await page.reload();
    await open.click();
    await openSecondaryRoutes(page);
    await enter(route);
    assert.deepEqual(await memberRows(),seed);
    assert.deepEqual(await events(),[]);
    observations.push({width, ax:true, keyboard:true, events:restored, refusalUnchanged:true, scopeIsolated:true, cashHash, reloadReset:true});
  }
  return observations;
}
