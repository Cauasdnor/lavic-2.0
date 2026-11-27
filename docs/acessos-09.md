# LAVIC — domínio de acessos e trilha de auditoria

Base congelada: Demo 08 (`924c4c3`). Plano mestre T10, §§7.3–7.5 e ADR-15. Implementar domínio puro para administrar vínculos sintéticos, antes de conectar API ou banco. Não é autenticação nem RLS e não libera dados reais.

1. Congelar fixtures de duas empresas e testes RED. Usar as capacidades `administrar`, `importar`, `consultar`. Contexto explícito deve identificar uma associação ativa e sua versão; revalidar a versão para alterações. Só quem tem `administrar` na empresa pode conceder, substituir ou revogar capacidades. Não permitir afetar outra empresa, restaurar acesso implicitamente ou deixar a empresa sem administrador ativo; documentar esta última decisão provisória.
2. Implementar domínio TypeScript puro com versão incrementada em cada transição e evento sem dados financeiros brutos, gravado como parte do mesmo resultado imutável. Receber instante e ID do evento de forma explícita. Recusas e ações sem mudança não alteram vínculos nem auditoria de transições; nenhum acesso real, serviço, credencial, UI ou efeito externo.
3. Verificar sucesso e recusa com autoridade revogada/desatualizada, separação entre empresas, último administrador, repetição e trilha de auditoria sem referências mutáveis. Rodar toda a suíte Node e mostrar que `dist` continua idêntico ao pin inicial. Commit local, sem push.

## Contrato do módulo sintético

- `createAccessState` recebe vínculos sintéticos iniciais e devolve um estado imutável com auditoria vazia. `hasCapability` exige contexto sintético explícito, empresa, usuário e versão atual de um vínculo ativo. As capacidades são independentes; `administrar` não implica `importar` nem `consultar`.
- `transitionAccess` recebe o estado atual, o contexto do autor e um comando com empresa e usuário-alvo explícitos. `grant` cria apenas um vínculo inexistente (versão esperada `null`); `replace` e `revoke` operam sobre vínculo ativo na versão esperada; só `regrant` reativa um vínculo revogado, com um novo conjunto explícito de capacidades. Toda mudança aumenta a versão do alvo; a revogação preserva sua identidade e versão, mas remove as capacidades. Um alvo de outra empresa recebe `not-found`.
- Regra provisória: cada empresa deve manter ao menos um administrador ativo; administradores de outra empresa não contam. Não há fluxo de recuperação administrativa neste módulo.
- Uma alteração devolve novo estado com vínculo e evento juntos. O evento contém apenas empresa, ID (único por empresa), autor, ação, usuário-alvo, instante UTC no formato de `toISOString()` e nova versão do alvo. Recusas e substituições equivalentes devolvem o estado original, sem evento.
- O estado completo é interno ao domínio e contém as duas empresas da fixture; não é resposta de API. O chamador usa o estado atual produzido pelo módulo, não um estado recebido de cliente. A marca sintética não autentica ninguém. Sessão, persistência transacional, controle de concorrência, RLS e UI ficam fora desta entrega.

Teste local: `node --test tests/access-policy.test.mjs`. Para a suíte Node completa: `node --test 'tests/*.test.mjs'`.
