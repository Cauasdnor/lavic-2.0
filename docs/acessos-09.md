# LAVIC — domínio de acessos e trilha de auditoria

Base congelada: Demo 08 (`924c4c3`). Plano mestre T10, §§7.3–7.5 e ADR-15. Implementar domínio puro para administrar vínculos sintéticos, antes de conectar API ou banco. Não é autenticação nem RLS e não libera dados reais.

1. Congelar fixtures de duas empresas e testes RED. Usar as capacidades `administrar`, `importar`, `consultar`. Contexto explícito deve identificar uma associação ativa e sua versão; revalidar a versão para alterações. Só quem tem `administrar` na empresa pode conceder, substituir ou revogar capacidades. Não permitir afetar outra empresa, restaurar acesso implicitamente ou deixar a empresa sem administrador ativo; documentar esta última decisão provisória.
2. Implementar domínio TypeScript puro com versão incrementada em cada transição e evento sem dados financeiros brutos, gravado como parte do mesmo resultado imutável. Receber instante e ID do evento de forma explícita. Recusas e ações sem mudança não alteram vínculos nem auditoria de transições; nenhum acesso real, serviço, credencial, UI ou efeito externo.
3. Verificar sucesso e recusa com autoridade revogada/desatualizada, separação entre empresas, último administrador, repetição e trilha de auditoria sem referências mutáveis. Rodar toda a suíte Node e mostrar que `dist` continua idêntico ao pin inicial. Commit local, sem push.
