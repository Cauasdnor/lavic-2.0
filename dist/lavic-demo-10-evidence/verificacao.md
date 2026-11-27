# Verificação — LAVIC Offline Demo 10

**Revisão:** fonte `8adcfb5c7e4729e5ca3b3fae3dfb86c69e0c4534`, a partir de `feabb95a074ff2f609fbc5a2bd567319eb16984b`. Demo 09 congelada em `749b759`. SHA-256 do HTML: `8baead54dc06ecc1b6e873f3a2ae96382493107cc791206dfe01bf7138ddf731`. Uma segunda geração para outro caminho foi idêntica byte a byte.

## Dobra e leitura

A regressão falhou primeiro na Demo 09: a parte inferior do saldo mínimo estava em 966,83 px e a da data em 964,88 px (viewport de 740 px, sem rolagem). No HTML novo, medimos estes limites inferiores em 320 × 740 px:

| Cobertura | Saldo mínimo | Data | Simular compra |
| --- | ---: | ---: | ---: |
| Completa | 517,34 px | 515,39 px | 572,13 px |
| Parcial | 656,53 px | 654,58 px | 711,31 px |

Em **Completa**, um Tab a partir do título chega à ação. O caminho testado é **Início → Simular compra → Comparar opções**. O menu nativo foi aberto por teclado, teve seu estado expandido confirmado na árvore de acessibilidade e permitiu visitar as oito rotas secundárias do Gestor. O foco chegou aos títulos; Financeiro manteve os sete exercícios permitidos e Consulta não recebeu rotas de edição.

O resumo mostra as quatro opções em 320 e 768 px sem rolagem lateral; a tabela detalhada abre por teclado, aceita ArrowRight sem rolar a página no eixo horizontal e fecha com foco no seu acionador. As datas, saldos e pagamentos foram comparados com `tests/oracle.py`; **A prazo** mostra R$ 40.000,00 após o horizonte. Cobertura parcial não mostra conclusão sobre a reserva, e condição ausente não cria métricas. Um teste adicional passou pela interface com parcelas cujo total excede a faixa de inteiros seguros do JavaScript, preservando os centavos exatos. Motor, regras, insumos e oráculo não foram alterados.

## Testes

- `node --test`: 131 passaram, nenhum falhou ou foi pulado. A checagem TypeScript estrita da entrada offline também passou.
- Chromium 143.0.7499.0, via `file://` com bloqueio HTTP(S)/WS(S), proxy local inativo e CSP sem conexões: 115 observações cumulativas em 320/768/1440 px. Zero violações reportadas pelo axe, tentativas de acesso externo ou erros de página. O relatório `browser.json` lista as nove jornadas e os pares tela/largura. Os PNGs guardados são o subconjunto da jornada Gestor; os hashes constam no relatório.
- Impeccable `detect --json` em 15 snapshots do DOM renderizado: 12 ocorrências de `cramped-padding`, todas no contêiner `.table-scroll` já existente. O contêiner não tem padding próprio, mas o texto das células do comparativo tem recuo medido de 8,80 px a 320 e 13,59 px a 768. O detector está registrado sem supressões. Contraste calculado para as cores existentes: CTA 5,61:1, rótulos do resumo 12,41:1, situação adversa 12,79:1 e foco sobre o painel 12,78:1.

```sh
node tests/offline.mjs dist/lavic-demo-10.html /caminho/evidencia \
  --mobile-gestor --access-audit --result-history --import-preview \
  --batch-comparison --batch-activation --coverage-confirmation \
  --batch-projection --residual-projection
```

Não testados: aparelho físico, leitor de tela real, outros motores de navegador ou backend. Nenhum push, deploy ou hook habilitado.
