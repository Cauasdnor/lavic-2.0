# LAVIC | primeira demonstração sintética

A integração inicia depois do aceite do motor. Este HTML não é o MVP de produção e não valida controles de acesso ou isolamento no banco.

## Telas e estados mínimos

- Landing: a marca aprovada, texto sobre reposição de estoque, caso de R$ 40.000 e ação 'Ver demonstração'. O exemplo vem dos resultados verificados do motor, não de cifras copiadas do quadro de identidade.
- Início: natureza sintética explícita. Seletor de perfil de demonstração (gestor, financeiro, consulta). Frase de resposta, gráfico 30 dias e tabela. Estado sem dados não mostra zero, gráfico ou métrica. Estado parcial mostra a falta de cobertura antes das cifras e não usa rótulo de aprovação. Consulta vê 'Peça revisão ao financeiro'; ações que ainda não existem são declaradas no texto, não botões falsos.
- Simulação: valor por extenso e condições expandidas apenas quando marcadas sob 'Fornecedor ofereceu'. Validação de datas e somas em centavos; encargos informados a prazo. Comparativo sem inventar condições, com datas, menor saldo e folga; parcelas futuras separadas e aviso 'Adiar não é economizar'. Projeção parcial e comparativo têm o contexto junto dos números.
- Premissas e rastreabilidade: data-base, reserva, retrato, cobertura, premissas e regras perto da leitura, sem barra técnica dominante.

## Construção e aceite

Um HTML offline numerado, em português, com fonte embutida, sem requisições externas ou configuração de conta real; ações sintéticas não sobrevivem a recarga. Preserve entradas e resultados independentes. Se a entrada offline integrar o motor interativo, não duplicar as regras no navegador: isolar somente o adaptador de hash/build e provar igualdade de resultados com o executável Node. Sem importação real, login, banco, deploy ou IA externa nesta entrega.

Antes de gerar: comprometer fonte, builder e teste em revisão local; banner do demo aponta para o SHA da fonte. Conferir 320/768/1440 px, teclado e foco, estado parcial/sem condições/sem dados, renderização da Manrope e zero chamadas fora do arquivo. Executar axe se disponível e relatar o limite sem equiparar smoke a certificação. Não fazer push.
