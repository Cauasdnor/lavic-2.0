# Sessão sintética — leitura HTTP local

Base: `811502b035ed146bba10234731ebe06f8ea1a0ba`. Este recorte implementa a origem server-side do escopo e mantém a revalidação do vínculo do §7.3 do plano mestre. O host emite tokens para perfis sintéticos; a API não recebe empresa, ator ou versão do cliente e não oferece rota de emissão ou logout.

## Contrato do host

- `createSyntheticSessionStore({ ttlMs, now })`, de `src/synthetic-session.mjs`: armazenamento em memória, por processo. Por padrão, a validade é de 15 minutos desde a emissão, medida por relógio monotônico; a leitura não renova a sessão. O relógio injetado deve retornar milissegundos como número finito e monotônico (não decrescente). Uma leitura inválida impede a emissão com `RangeError` e, na resolução, não autentica a requisição. A emissão também rejeita um prazo que não seja finito ou não seja posterior à leitura. O gate injeta o relógio para testar o instante exato da expiração.
- `issue({ companyId, actorId, membershipVersion })`: recebe somente escopo sintético escolhido pelo host, guarda uma cópia imutável e retorna um token opaco de 32 bytes aleatórios (base64url). A versão é texto decimal canônico positivo. Emitir não concede capacidade no banco.
- `resolveSession(req)`: aceita somente um cabeçalho `Authorization: Bearer <token>` válido. Conecte-o como `createSnapshotHandler({ pool, resolveSession: sessions.resolveSession })`. Sem sessão, token inválido, expirado ou encerrado: `401` genérico, antes de obter uma conexão.
- `revoke(token)`: logout explícito pelo host. Invalida apenas aquele token para novas requisições. Não interrompe uma leitura que já resolveu a sessão.

Uma sessão ativa continua sujeita ao RLS a cada leitura: vínculo revogado, desatualizado ou sem capacidade de consulta dá `403`; recurso de outra empresa é indistinguível de um ID inexistente (`404`). O gate HTTP existente usa o módulo com o login restrito e dois perfis que têm retratos com o mesmo ID.

## Verificação

Execute o gate de [leitura HTTP](postgres-read-http.md) com `python3 scripts/test-postgres-read.py --http`, usando o PostgreSQL descartável de loopback. O gate verifica emissão pelo host, isolamento, expiração, logout, revalidação após revogação de vínculo e as regressões anteriores de conexão. Rode também `node --test --test-concurrency=2 tests/*.test.mjs`.

A Demo 09 offline e a migração existente não mudam. Não há login real, senha, SSO, renovação automática, sessão persistente, implantação nem dados reais. Reiniciar o processo encerra todas as sessões. O módulo não registra tokens.
