# LAVIC Offline — Demo 09

Abra [`dist/lavic-demo-09.html`](../dist/lavic-demo-09.html) direto no navegador, sem servidor. Vá a **Ver demonstração → Acessos**, no perfil sintético **Gestor**.

1. Em `sint-empresa-a`, selecione `sint-novo` e **Concessão**. Revise e cancele: nada muda. Repita e confirme: aparece o vínculo na versão 1 e o primeiro evento na trilha.
2. Selecione **Revogação**, revise e confirme. O vínculo fica revogado na versão 2 e sem capacidades. Tentar concedê-lo novamente é recusado; **Restauração explícita** cria a versão 3.
3. Tente revogar `sint-admin`: a regra provisória impede remover o último administrador ativo. Nenhuma recusa altera vínculos nem gera evento.
4. Troque para `sint-empresa-b`: ela tem vínculos próprios e não mostra nem recebe os eventos da outra empresa. Trocar empresa ou perfil descarta uma revisão pendente. **Financeiro** e **Consulta** não têm acesso ao exercício.
5. Volte a **Início**: o caixa não mudou. Recarregue para recuperar todas as condições iniciais, sem histórico de alterações.

As identidades, ações e capacidades oferecidas são fechadas; a trilha é volátil e usa instantes sintéticos determinísticos. O exercício não é login, autorização real, sessão persistente, banco ou RLS. Substituição arbitrária de capacidades continua fora da interface; não há envio de dados nem integração com os exercícios de caixa. Veja o [contrato do domínio](acessos-09.md).
