# LAVIC — importação: primeiro recorte

Objetivo: prévia local de CSV com dados sintéticos, sem persistir, ativar lote ou alterar projeções. A Demo 01 permanece congelada no commit 8cc72d5.

- Contrato provisório: CSV único separado por ponto e vírgula, campos entre aspas com escape duplo, data ISO e moeda decimal com vírgula. Tipos LOTE, CONTA, TITULO e COMPROMISSO. Exemplo sintético versionado, cabeçalho do lote com fonte, versão, data-base, responsável e escopo. Limite 10 mil linhas e limite explícito de bytes. Sem contrapartes e sem registro de conteúdo bruto.
- Primeiro ciclo: congelar fixture e resultados, verificar RED; criar `previewCsv(bytes: Uint8Array, ...)` em `src/import/csv.ts` com inventário por registro (linha de origem, estado aceito/rejeitado/pendente e motivo), valores normalizados em centavos e datas civis. Erro estrutural do lote bloqueia revisão/aproveitamento sem apagar diagnósticos recuperáveis. UTF-8 estrito, BOM fixa codificação; alternativa Windows-1252 nunca silenciosa. Identidade por tipo/ID/parcela dentro da fonte do lote; ambiguidades não são mescladas. Conta informada desconhecida vira pendência; em branco não recebe conta automática. Validação antes de mutação; esta função não tem mutação persistente.
- Portões: fixture feliz, inválidos localizados, campos citados, duplicata ambígua, escopo declarado, data/centavos inválidos e volume excessivo. Fazer `node --test tests/*.test.mjs` sem regressão no motor. Depois: prévia na interface com seleção sintética, equivalência em XLSX e revisão de diferenças entre lotes. Ativação imutável é uma etapa separada de confirmar cobertura. Não usar dados reais ou IA nem publicar.

## Contrato local v0

O exemplo e o inventário esperado estão em `tests/fixtures/import-synthetic.csv` e `tests/fixtures/import-synthetic.expected.json`. Não há linha de nomes de colunas. Cada registro usa estas posições; campos opcionais devem manter seu delimitador:

```text
LOTE;v0;fonte;data-base;responsável;tipos-no-escopo;contas-no-escopo
CONTA;id;nome;saldo;data-do-saldo
TITULO;P-ou-R;id;parcela;vencimento;original;aberto;conta?;data-prevista?;pedido?;categoria?
COMPROMISSO;pedido;original;cancelado?;data:valor|data:valor
```

- `LOTE` é único e vem primeiro. Escopo: listas separadas por vírgula, sem repetição, de tipos de dados e IDs de conta. `-` declara nenhuma conta e é permitido quando `CONTA` não faz parte do escopo. A presença de um tipo no escopo não exige linhas desse tipo. Um registro `CONTA` fora da lista ou um tipo fora do escopo bloqueia o lote; a referência de um título a uma conta não aceita no lote é pendência, não uma declaração de saldo. A fonte é comum a todas as identidades deste lote; não há comparação com lotes anteriores.
- `previewCsv(bytes, { encoding? })` usa UTF-8 estrito por padrão e retorna a codificação usada. `windows-1252` exige escolha explícita e um BOM UTF-8 prevalece sobre essa escolha. Aceita fim de linha LF, CRLF ou CR, inclusive dentro de aspas, e aspas duplicadas em campos citados. O número de linha identifica a primeira linha física de cada registro. Linhas vazias não aparecem no inventário, mas contam para o limite de 10.000 registros lógicos, junto com `LOTE`. Acima de 2 MiB (2.097.152 bytes) o arquivo não é escaneado; acima do limite de registros, só os primeiros 10.000 são inventariados.
- Espaços nas extremidades são aparados. Datas civis `AAAA-MM-DD` e valores decimais com vírgula são validados antes da normalização. Só o saldo admite sinal negativo; os valores em centavos não podem ultrapassar a faixa de inteiros seguros. IDs preservam caixa e zeros à esquerda; notação científica é inválida. Duplicatas de conta, título (direção, ID e parcela) ou compromisso ficam pendentes se válidas; não se fundem. `TOTAL` e `SUBTOTAL` explícitos são pendências sem valor normalizado.
- O resultado contém `status` (`ready` ou `blocked`), `encoding`, metadados `batch` (ou `null`), `issues` de lote e `rows` com `line`, `kind`, `state`, `reason` e, quando válido, `value`. `ready` indica estrutura utilizável para prévia, não que todas as linhas estão aceitas, nem autorização de ativação. Quando bloqueado, as linhas recuperadas são apenas diagnósticos. Uma falha de codificação não apaga registros separáveis; uma falha em aspas que torna o limite incerto interrompe a leitura. Motivos não incluem valores brutos de linhas rejeitadas. Não há I/O, persistência, conciliação, projeção ou vínculo automático neste módulo.

A [prévia XLSX sintética local](importacao-xlsx-local.md) reutiliza este contrato; é uma CLI separada, não uma mudança na Demo 02.

## Prévia na Demo 02

Abra a demonstração e escolha **Prévia de CSV** no perfil Gestor ou Financeiro. Consulta não oferece a rota; isso é comportamento da demonstração, não controle de acesso de produção. A tela embute apenas os bytes versionados de `import-synthetic.csv` e `import-blocked.csv`; o seletor chama o próprio `previewCsv`. O inventário inclui `LOTE` na contagem, conserva a linha física, expõe valores normalizados e permite filtrar Aceito, Pendente e Rejeitado. No exemplo bloqueado, nem as linhas aceitas podem ser aproveitadas. Campos brutos rejeitados não aparecem na tela. Não há seletor de arquivo, envio, confirmação, persistência, Excel ou integração com as projeções.

Em um checkout do commit de fonte indicado em `dist/README.md`, com as dependências travadas já instaladas:

```sh
node --test tests/*.test.mjs
node scripts/build-offline.mjs <SHA-completo-da-fonte> /caminho/novo/lavic-demo-02.html
node tests/offline.mjs /caminho/novo/lavic-demo-02.html /caminho/evidencia --import-preview
```

O gerador rejeita arquivos de saída existentes e o nome `lavic-demo-01.html`. Para executar explicitamente o gerador histórico da Demo 01, volte ao commit de fonte `5a0fdcdd25a4f15a7b38d7938db3232dc9a8a8da` em outro worktree (com as dependências disponíveis), entre no diretório desse checkout e rode `node scripts/build-offline.mjs 5a0fdcdd25a4f15a7b38d7938db3232dc9a8a8da /caminho/novo/lavic-demo-01.html`. A cópia publicada anteriormente é o HTML congelado em `8cc72d5`; uma reconstrução nunca o substitui.
