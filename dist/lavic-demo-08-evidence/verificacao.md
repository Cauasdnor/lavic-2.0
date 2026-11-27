# Verificação — Demo 08 offline

- Fonte: `62d63e5977905bb2b60e1b1512d4878ef9f72e3c`. HTML SHA-256: `95c0585a8c774c351a15e09aae093e139132f424eb9932f0ae86a09403920c79`. Dois checkouts independentes do pin, LF e CRLF, produziram exatamente os mesmos bytes. Demos 01 a 07 e suas evidências permanecem idênticas ao ponto de partida.
- RED: a jornada `--result-history` falhou na Demo 07 congelada por ausência da rota. O bundle de teste sem `Buffer` também falhou antes da adaptação Base64; agora reproduz o arquivo inteiro do Node nativo usando uma subvisão dos bytes com BOM/CRLF.
- GREEN: sete jornadas opcionais e o fluxo base executados no HTML fixado, via `file://`, proxy inoperante e HTTP(S)/WS(S) bloqueados. O [relatório](browser.json) contém 89 observações em Chromium 143.0.7499.0, sem violações axe detectadas, tentativas externas ou erros de página. Foram gerados 83 PNGs; os nove do histórico (lista, preliminar e completo reexecutado × 320, 768 e 1440 px) estão neste diretório.
- Nos dois registros, IDs, versões e hash coincidem com Node; datas, mínimos e os 30 dias consolidados por opção coincidem com o ledger independente. Reexecutar o registro antigo depois do novo preserva a cobertura original; o parcial mantém os saldos e omite classificação e folga. Também foram checados foco, teclado, rolagem local, árvore de acessibilidade, filtros, reinício, perfis sintéticos e hash inalterado em Início.
- Node: 114 passaram e nenhum foi pulado em cada fuso (`UTC` e `America/Sao_Paulo`). O CLI de TypeScript não foi executado: o ambiente bloqueou a leitura do executável pelo limite de tamanho do guard. O bundle de produção compilou normalmente.

```sh
node tests/offline.mjs dist/lavic-demo-08.html .proof/final --result-history --import-preview --batch-comparison --batch-activation --coverage-confirmation --batch-projection --residual-projection
```

Limites: dados sintéticos em memória. Nenhum leitor de tela real, outro motor de navegador, backend, autenticação ou autorização de produção foi testado.
