# LAVIC — confirmação de cobertura sintética

Base congelada: Demo 04, `7bd0557`. Fonte de verdade: `~/LAVIC-INICIO.md`, Parte 4 §§4, 7.4–7.5 e ADR-08/35/41. Criar primeiro contrato puro e testes para registrar cobertura explícita de um retrato existente; sem interface, integração ao caixa, banco, autenticação, dados reais ou XLSX.

1. Congelar casos de testes, executar RED. Cinco itens: saldo conciliado, atrasos, folha, impostos, pedidos não faturados. Estados: confirmado com valor, ausência confirmada, estimado e não informado. Diferenciar zero explícito de ausência. Uma estimativa jamais confirma. Não inferir dados da ativação. Validação em centavos inteiros e datas civis; quando aplicável registrar responsável sintético, data explícita e validade informada. Não fixar sete dias como política aprovada. Avaliação usa data explícita; validade inclusive, futuro não conta.
2. Implementar em `src/import/coverage.ts`: versão determinística imutável, vinculada à empresa e versão do retrato, preservando estados e proveniência. Contexto inválido ou troca de retrato/empresa não reutilizam cobertura, e atualização explícita cria sucessor sem alterar o anterior. Produzir uma leitura que diga quais itens faltam, estão vencidos, pendentes ou estimados. O futuro adaptador do motor não pode transformar um valor registrado em fluxo/posição sem conciliação; contradições da carteira seguem bloqueadas pelo motor. Documentar interfaces e limites; resultado sintético não equivale à autorização.
3. GREEN com Node, incluindo datas-limite, zero/ausência, confirmações futuras, estimativas, troca de retrato e reprodutibilidade. Confirmar `dist` idêntico à Demo 04 e manter commits locais sem push. Só integrar à próxima demo depois de revisar resultado.

## Contrato puro v0

- `recordCoverage(context, items, previous?)` registra um checklist completo para a referência de um retrato sintético existente (`synthetic: true`, `companyId`, `version`). Aceita `balances`, `arrears`, `payroll`, `taxes` e `unbilledOrders`. Item omitido vira `not-informed`; não há herança implícita do antecessor ou do lote ativado. `previous`, quando fornecido, é uma versão da mesma empresa e retrato; registrar nessa condição cria um sucessor, com `previousVersion`, sem modificar o antecessor. Para outro retrato, registrar separadamente.
- Estados: `confirmed` e `estimated` exigem `amountCents` inteiro seguro com sinal; zero registrado continua sendo um valor. `confirmed-absent` e `not-informed` não recebem valor. Cada confirmação exige `confirmedBy` (identificador sintético), `confirmedOn` e `validThrough` (datas civis `AAAA-MM-DD` existentes e em ordem). Todos os estados aceitam `note` textual opcional; estimativas não recebem metadados de confirmação. Não há prazo presumido.
- A versão é um objeto serializável e congelado, inclusive seus itens. O identificador `coverage-v0:<sha256>` usa o JSON de `[formato, empresa, versão do retrato, versão anterior ou null, itens normalizados]`, com a ordem do checklist acima e campos por item em ordem fixa: estado, valor se aplicável, responsável/data/validade se aplicáveis, nota se presente. Reordenar chaves não muda a versão; alterar conteúdo ou antecessor muda. Arquivar a versão inteira permite leitura histórica sem buscar a mais recente.
- `evaluateCoverage(context, evaluationDate, coverage?)` devolve `complete` só se os cinco itens estiverem confirmados e vigentes, inclusive nas datas de confirmação e de validade; caso contrário retorna `partial` com listas disjuntas: `missing` (não informado), `expired` (vencido), `pending` (confirmação futura) e `estimated`. Sem versão explícita, todos faltam. Contexto inválido, versão incompatível ou conteúdo malformado lança `RangeError` em vez de reaproveitar cobertura. O módulo não consulta relógio, carteira ou serviço algum.
- Completude é apenas do checklist: não representa conciliação, autorização ou liberação para dados reais. A referência ao retrato e o responsável sintético são fornecidos pelo chamador, sem verificação de existência ou identidade. O hash detecta divergência em relação ao conteúdo da versão, mas não autentica ninguém. Um futuro adaptador deve usar a versão arquivada e reconciliar os registros da carteira antes de produzir posições ou movimentos. Valores de cobertura não são lançamentos; as contradições da carteira continuam sendo bloqueadas pelo motor.

Verificação local: `TZ=UTC node --test tests/*.test.mjs`, `TZ=America/Sao_Paulo node --test tests/*.test.mjs` e `git diff --exit-code 7bd0557 -- dist`.

## Exercício offline — Demo 05

Em [Demonstrações offline](../dist/README.md), abra a Demo 05 e escolha **Ver demonstração → Ativar lote** como Gestor ou Financeiro. Revise e confirme a ativação do lote apto. Em **Confirmar cobertura**, os cinco itens começam não informados. Escolha um dos três exemplos fechados, acione **Revisar cobertura** e só então **Registrar versão de cobertura**. Cancelar, trocar de exemplo ou sair da tela descarta a proposta sem afetar versões registradas.

O exercício usa a data explícita de **05/03/2024**. O exemplo completo distingue atraso de R$ 0,00, confirmado com valor, de folha com ausência confirmada. Nos outros exemplos, folha estimada e confirmação de impostos vencida produzem leituras parciais. Cada registro vincula uma nova versão ao mesmo retrato ativado; a tela conserva o checklist imediatamente anterior em memória. A validade dos exemplos não estabelece uma política de produção.

O checklist não é gravado no retrato e não alimenta a projeção, seu seletor ou suas conclusões. Não há entrada livre, upload, dados reais, autenticação, autorização de produção, banco ou persistência. Consulta não tem acesso à rota do exercício; recarregar reinicia tanto a ativação quanto a cobertura.

No checkout do SHA publicado no índice, com as dependências travadas:

```sh
node --test tests/*.test.mjs
node scripts/build-offline.mjs <SHA-completo-da-fonte> /caminho/novo/lavic-demo-05.html
node tests/offline.mjs /caminho/novo/lavic-demo-05.html /caminho/evidencia --import-preview --batch-comparison --batch-activation --coverage-confirmation
```
