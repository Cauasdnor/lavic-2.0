# PostgreSQL local — isolamento de leitura (primeiro recorte)

A partir da Demo 09 (`749b759af69c92d8023e63af8407ffa39c683920`), a migração `db/migrations/001_read_isolation.sql` cria somente empresas, vínculos e um catálogo sintético de retratos. O catálogo não é histórico financeiro. O HTML da Demo 09 permanece offline e inalterado.

## Contrato e limite de confiança

- `lavic_owner` não faz login. A aplicação deverá usar um login dedicado que herde apenas `lavic_read`; esse papel tem `USAGE` no esquema e somente `SELECT` nas três tabelas. A migração não cria credenciais nem concede acesso ao dono. O login do teste só existe no cluster descartável.
- As três tabelas usam `ENABLE` e `FORCE ROW LEVEL SECURITY`. A empresa e seus retratos só aparecem quando existe um vínculo visível com `consultar`, não revogado, e cuja versão coincide com a da sessão. O vínculo visível é somente o do ator em contexto. O ID de retrato pode se repetir entre empresas; a referência do retrato ao vínculo inclui a empresa.
- A futura camada de servidor deverá obter empresa ativa, ator e versão de vínculo de uma sessão autenticada sob seu controle, nunca do corpo da requisição ou da URL. Na mesma conexão, abrirá uma transação curta `READ ONLY`, definirá as três chaves usando parâmetros e `set_config(..., true)` e executará a consulta. Deve encerrar a transação antes de devolver a conexão. Não usar configuração de sessão, defaults de papel/banco nem inicialização de pool para esses valores.

```sql
BEGIN READ ONLY;
-- $1 = empresa, $2 = ator, $3 = versão canônica positiva em decimal (texto).
SELECT set_config('lavic.company_id', $1, true),
       set_config('lavic.actor_id', $2, true),
       set_config('lavic.membership_version', $3, true);
SELECT snapshot_id, label FROM lavic.snapshot ORDER BY snapshot_id;
COMMIT;
```

**Essas chaves são afirmações do servidor confiável, não autenticação.** Um cliente com acesso SQL direto ao login de serviço pode definir as chaves. Não entregar esse login a usuários, não aceitar SQL arbitrário e não expor o banco. A RLS não protege contra comprometimento desse servidor/login nem substitui autenticação, autorização de sessão ou revisão de deploy. A migração não inclui API, autenticação, provisionamento de usuários, caminho de escrita, worker ou dados reais. A [integração HTTP local](postgres-read-http.md) exercita essa migração sem alterá-la.

## Gate local obrigatório

Com Python 3, um usuário sem privilégios de root, PostgreSQL 17+ (`initdb`, `pg_ctl`, `psql` no mesmo diretório) e um diretório temporário autorizado:

```sh
LAVIC_PG_BIN=/absolute/path/to/postgres/bin \
LAVIC_SCRATCH=/absolute/path/to/approved/scratch \
PGOPTIONS='-c gate.inherited_probe=present' \
python3 scripts/test-postgres-read.py
```

Instalações portáteis podem precisar de `LD_LIBRARY_PATH` para suas bibliotecas. O comando falha se faltarem os pré-requisitos: não pula o gate silenciosamente. Inicializa um cluster exclusivo em loopback, sem socket Unix, com senhas efêmeras e SCRAM; descarta variáveis libpq herdadas; confere a identidade do destino na sessão que roda a migração; encerra e remove o cluster. Os testes usam login restrito real e dados sintéticos, não `SET ROLE` no usuário de bootstrap. O caso de FK é semeado pelo bootstrap e não concede escrita ao papel leitor.

O gate cobre projeções exatas das três tabelas para os dois escopos, escopo ausente/incompleto/incompatível, versão inválida ou antiga, revogação, falta de capacidade, privilégios e ausência de contexto na mesma conexão depois de `COMMIT` e `ROLLBACK`. A regressão offline continua separada: `node --test --test-concurrency=2 tests/*.test.mjs` após `npm ci`.
