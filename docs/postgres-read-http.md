# PostgreSQL local — leitura HTTP do catálogo sintético

A integração usa a migração `001_read_isolation.sql` sem mudanças. A Demo 09 permanece offline. Não há servidor público, login real, escrita HTTP ou dados financeiros.

## Contrato

| Requisição | Sucesso |
| --- | --- |
| `GET /snapshots` | `200`, lista ordenada por `snapshot_id` (pode ser vazia) |
| `GET /snapshots/:id` | `200`, um retrato |

Cada retrato contém apenas `snapshot_id` e `label`. As respostas são JSON com `Cache-Control: no-store`. Sem sessão: `401`. Vínculo ausente, revogado, desatualizado ou sem `consultar`: `403` genérico. Para um leitor autorizado, um ID inexistente e um ID exclusivo de outra empresa dão o mesmo `404`. Outros métodos nas rotas reconhecidas dão `405` (`Allow: GET`). Falhas internas dão `500` sem detalhes do banco.

O esquema atual aceita `snapshot_id` vazio, mas a rota de detalhe exige um segmento não vazio. Antes de adicionar um escritor para o catálogo, é preciso validar que todo ID gravado pode ser endereçado pela rota de detalhe. A migração continua inalterada neste recorte.

`createSnapshotHandler({ pool, resolveSession })`, de `src/snapshot-http.mjs`, adapta as duas rotas ao `node:http`. O host fornece um pool dedicado com login que herda apenas `lavic_read`, e um resolvedor server-side que retorna `{ companyId, actorId, membershipVersion }` ou nenhuma sessão (retorno síncrono ou assíncrono). A versão é texto decimal canônico positivo. Empresa, ator e versão nunca são aceitos como valores de escopo enviados na URL, nos cabeçalhos ou no corpo. O gate conecta esse resolvedor ao [ciclo de sessão sintética](synthetic-session.md); o único uso de `Authorization` é localizar uma sessão em memória por token opaco efêmero. Isso não é autenticação de produção.

O handler obtém o contexto antes de tomar a conexão, usa `BEGIN READ ONLY` e `set_config(..., true)` com parâmetros. Um único `SELECT` decide a autorização sob RLS e lê os retratos na mesma visão do banco. A conexão é devolvida após `COMMIT` ou `ROLLBACK`, antes da resposta, e descartada se o rollback falhar. Revogações já confirmadas são observadas na próxima leitura; o recorte não promete interromper uma consulta em andamento. A listagem é integral apenas para o catálogo sintético; não é uma API paginada para dados de produção.

Se o banco desconectar um cliente ocioso, o `pg` o remove do pool e o handler registra apenas uma mensagem genérica. Se a conexão cair durante uma leitura, a requisição recebe `500` genérico e a conexão é descartada. Não há nova tentativa automática: uma próxima requisição pode usar uma conexão nova.

O gate usa `pg` como dependência de desenvolvimento, com versão exata no lockfile: fornece parâmetros nativos do protocolo e permite provar o reaproveitamento da conexão, em vez de abrir um processo `psql` por requisição. Referências: [transações de node-postgres](https://node-postgres.com/features/transactions), [parâmetros](https://node-postgres.com/features/queries) e [pool](https://node-postgres.com/apis/pool).

## Executar localmente

Com Node.js, npm, Python 3, PostgreSQL 17+ e um usuário sem privilégios de root:

```sh
npm ci
LAVIC_PG_BIN=/absolute/path/to/postgres/bin \
LAVIC_SCRATCH=/absolute/path/to/approved/scratch \
PGOPTIONS='-c gate.inherited_probe=present' \
python3 scripts/test-postgres-read.py --http
node --test --test-concurrency=2 tests/*.test.mjs
git diff --exit-code 749b759 -- dist
```

Se necessário, defina `LD_LIBRARY_PATH` para as bibliotecas da instalação portátil. O primeiro gate inicializa seu próprio PostgreSQL em loopback, verifica a identidade do cluster antes de aplicar a migração, executa as verificações SQL originais e abre um servidor HTTP em uma porta efêmera de loopback. O processo de teste usa uma conexão de bootstrap separada para simular falha de leitura e revogação; o handler recebe somente o pool do leitor. O processo termina sem deixar o servidor ou o cluster iniciados. Sem `--http`, o comando continua executando somente as verificações SQL originais.

### Evidência do recorte

- RED: com um handler inicial que retornava `501`, as seis verificações HTTP falharam nos códigos esperados; as 16 verificações SQL já passavam.
- GREEN: PostgreSQL 17.12, 16 verificações SQL e 6 subtestes HTTP passaram; a suíte Node passou com 123 testes, sem falhas ou skips.
- `git diff --exit-code 749b759 -- dist` e `git diff --exit-code 98313ce -- db/migrations` sem diferenças. O `npm audit` ainda aponta o mesmo aviso de severidade baixa do `esbuild` encontrado na base; esta integração não usa o servidor de desenvolvimento desse pacote.

### Regressão de desconexão

- RED: desconectar o cliente ocioso produziu um erro não tratado no pool. Após corrigir esse caminho, desconectar o cliente enquanto a leitura aguardava um bloqueio confirmou o erro não tratado no cliente emprestado.
- GREEN: no PostgreSQL 17.12 descartável, ambos os testes se recuperaram com um novo PID e sem contexto residual. O teste em andamento recebeu somente o `500` genérico; o teste de timeout continuou reutilizando o mesmo PID após o rollback. Passaram 16 verificações SQL, 9 subtestes HTTP e 123 testes Node, sem skips.
