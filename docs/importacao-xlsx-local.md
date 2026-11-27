# LAVIC — prévia local de XLSX sintético (v0)

Este protótipo CLI não altera a Demo 06 nem implementa upload, ativação, persistência ou projeção. Use apenas arquivos sintéticos; a CLI local não autentica a origem do arquivo e não é um importador de produção.

```sh
node scripts/preview-xlsx.mjs tests/fixtures/import-synthetic.xlsx
node scripts/preview-xlsx.mjs tests/fixtures/import-formula.xlsx
node --test --test-concurrency=2 tests/*.test.mjs
```

Use Node com suporte a importação nativa de TypeScript (verificado com Node 26) e Python com `openpyxl==3.1.5` disponível (já instalado no ambiente de ensaio). O padrão é `python3`; a variável `LAVIC_PYTHON` seleciona outro executável. A CLI emite JSON com `format`, `status`, `batch`, `rows` e `issues`; sai com `0` para `ready` e `1` para `blocked`. `ready` permite revisão, não atesta que todas as linhas foram aceitas.

## Recorte do formato

- XLSX OOXML em ZIP, com uma aba visível `LOTE` (um registro na linha 1) e abas de dados opcionais `CONTA`, `TITULO` e `COMPROMISSO`. Os nomes são exatos. Sem rótulos de coluna e sem a primeira coluna de tipo do CSV: a aba determina o tipo. Os demais campos seguem a ordem do [contrato CSV](importacao-02.md), da coluna A em diante. Lacunas viram campos vazios, linhas vazias são omitidas e a leitura usa a ordem `LOTE`, `CONTA`, `TITULO`, `COMPROMISSO`. Por isso a equivalência compara registros, valores e diagnósticos na mesma ordem de tipos, não posições físicas entre formatos.
- Identificadores são texto (incluindo parcela `01`). Datas são texto ISO ou células de data civil (ISO sem hora ou serial inteiro positivo com estilo de data, conforme a época 1900/1904). O serial 60 na época 1900 não é uma data válida. Não se interpretam seriais sem estilo, horas ou datas com fração. Valores monetários em texto usam a vírgula do CSV; células numéricas usam os dígitos decimais gravados no XML, sem expoente, sem arredondar ou passar o valor de ponto flutuante ao normalizador. Acima de duas casas o validador rejeita a linha. Não se recupera precisão já perdida na planilha: use texto para valores que precisam preservar todos os dígitos.
- O leitor Python abre em modo somente leitura, com `data_only=False` e `keep_links=False`. Rejeita fórmulas, mesmo com cache, macros, vínculos externos, partes fora da lista permitida e layouts não suportados (por exemplo, abas extras, ocultação explícita de linhas/colunas e células mescladas). Não extrai o ZIP para o disco, avalia fórmulas nem registra dados brutos rejeitados. Limites: 2 MiB de entrada e de representação textual, 8 MiB declarados descompactados, 32 partes, e 10.000 linhas declaradas por lote e como maior número de linha por aba. Não é suporte geral a planilhas Excel enriquecidas.
- Uma recusa estrutural do leitor não retorna lote nem linhas; o diagnóstico pode identificar aba, linha e coluna quando conhecidas. Para XLSX legível, o adaptador reutiliza `previewCsv`: erros de negócio e diagnósticos recuperáveis mantêm `origin: {sheet, row}`, mesmo quando o lote está bloqueado. Não há I/O de rede nem integração com retratos de caixa.

Os pares `import-synthetic` e `import-xlsx-diagnostics` cobrem, respectivamente, equivalência de valores normalizados e equivalência de diagnósticos de um lote bloqueado. O arquivo congelado `import-formula.xlsx` dá uma recusa localizada. `python3 tests/fixtures/make-xlsx.py` recria os exemplos (timestamps do contêiner podem mudar); os demais controles do teste são gerados em diretório temporário.
