# Verificação — LAVIC Offline Demo 10.1

Abra `dist/lavic-demo-10.1.html` diretamente no navegador, sem servidor. Selecione **Ver demonstração** e use o perfil sintético **Gestor**. O HTML original da Demo 10 permanece disponível e inalterado.

| Regressão | Demo 10 original | Demo 10.1 |
| --- | --- | --- |
| **Início**, a 320 px: abra **Outras rotas** com Enter, avance com Tab até **Cobertura sintética** e selecione **Parcial** com seta para baixo. | O menu fecha, mas o foco vai para o título. | O menu fecha, a leitura passa a preliminar e o seletor mantém foco visível. Ao navegar para outra rota, o foco continua indo ao título. |
| **Início → Simular compra → Comparar opções**, a 320 px: abra **Ver tabela detalhada** com Enter, use Tab para focar a região e redimensione a janela para 1000 px e de volta a 320 px. | O foco cai em `BODY`, a tabela é recriada e volta fechada. | O mesmo elemento continua focado, visível e aberto nas duas transições. Shift+Tab e Enter voltam ao acionador e fecham a tabela. |

Fonte: `a7713e59cd91513ca99dc15fb8108d6c36d8ce6d`. SHA-256 do HTML: `e9403510455c2a20813789afea7d081dea80ac4881fdb947eea8f9278da330fc`. Uma segunda geração produziu bytes idênticos.

- `node --test`: 131 passaram; nenhum falhou ou foi pulado.
- Chromium 143.0.7499.0: 115 observações, nove jornadas cumulativas, larguras de 320, 768 e 1440 px, além da transição de foco em 1000 px. Nenhuma violação reportada pelo axe, tentativa de acesso externo ou erro de página. Capturas registram os dois alvos com foco a 320 px.

```sh
node tests/offline.mjs dist/lavic-demo-10.1.html /caminho/evidencia \
  --mobile-gestor --access-audit --result-history --import-preview \
  --batch-comparison --batch-activation --coverage-confirmation \
  --batch-projection --residual-projection
```

Não testados: leitor de tela real, aparelho físico, outros motores de navegador ou backend. A execução direta do `tsc` foi bloqueada pelo limite de tamanho do verificador local de comandos. Nenhum push ou deploy.
