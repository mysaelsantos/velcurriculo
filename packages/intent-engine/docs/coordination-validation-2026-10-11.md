# Correções e comandos coordenados — 11/10/2026

## Falhas reproduzidas

- Depois de uma edição de nome, “Não, mude minha idade para 24” gravava o comando no nome. Outras respostas com negação, cancelamento ou um novo campo tinham o mesmo problema.
- “Mude meu telefone para 31987654321 e copie o telefone para o WhatsApp” copiava o telefone antigo. A cópia era validada e registrada como pedido independente.
- “Meu endereço é Avenida Mude e Troque, 10” perdia a parte final. “Meu nome é Ana Silva e estou com 24 anos” gravava a declaração de idade dentro do nome.
- Remover várias habilidades, cursos ou idiomas por nome abria um card. Lista de exceções com nomes entre aspas e contendo “e” não era separada corretamente.
- Trocar cor e modelo com o segundo campo sem verbo, atualizar dois contatos com o mesmo valor e alterar o nível de dois idiomas existentes exigiam edição manual.

## Implementação

A introdução “Não, ...” é analisada antes da memória de valor. Um novo comando ou declaração explícita prevalece sobre o último campo e as pendências. Uma negação não vira valor. Cancelamento e desfazer seguem os controles existentes. Perguntas e condições não autorizam gravação; condições também são bloqueadas no preenchimento de pendências. Uma palavra numérica isolada não é aceita como correção de nome. Valores literais entre aspas continuam preservados.

Cópias de telefone/WhatsApp observam os comandos anteriores da mesma mensagem. Se o número é alterado primeiro, a alteração e a cópia formam um único grupo atômico, inclusive para validação e desfazer. Um número inválido não permite copiar silenciosamente o anterior. Se a cópia é pedida antes da alteração, ela usa o número que estava disponível naquele instante. Comandos independentes mantêm seus grupos; conflitos de valor continuam exigindo escolha. O diálogo registra os dois campos do grupo e não presume um alvo único numa correção posterior.

A separação exige evidência de outro campo/comando quando está dentro de um valor livre. Declarações de idade/estado civil e atribuições de WhatsApp são reconhecidas como novos campos. Termos de ação isolados dentro de nomes/endereços são preservados. Cumprimentos, agradecimentos e confirmações antes de um comando completo não criam uma chamada extra de conversa.

Listas de remoção resolvem todos os itens antes da operação. Falta ou duplicidade impede o grupo inteiro. Nomes completos existentes têm precedência sobre a conjunção; separadores dentro de aspas ficam literais. Aspas incompletas exigem esclarecimento. Grupos grandes usam filtragem validada, evitando truncar a remoção de mais de 15 habilidades. A limpeza de seções continua usando o catálogo fechado existente, inclusive “cursos complementares”.

O nível comum para dois idiomas exige que ambos já existam e sejam únicos. Inclusões novas continuam exigindo proficiência. Renomear com “de Ana Silva para Marcos Santos” exige que o nome de origem corresponda ao currículo; outra pessoa ou referência divergente exige esclarecimento.

## Validação

- `test:intent-coordination`: 219 casos sintéticos comparando o currículo final inteiro, incluindo ranking adversarial, pendências, correções, perguntas, condições, IDs, listas, cópias em ambas as ordens, grupo atômico, desfazer e conflito com edição manual. O diálogo “Não, não é Ana” → “Beatriz” também é validado: o esclarecimento mantém uma pendência protegida pelo valor atual.
- Regressões: motor; 600 casos de robustez (200 críticos); 728 casos próximos; 542 comandos simples; 39 cenários congelados; operações naturais; coleções; API e chat. Os atalhos incompletos de visual e a limpeza de cursos foram corrigidos após detecção pela regressão, sem mudar os resultados esperados desses testes.
- Interface em 390 e 1440 px: persistência, respostas, correções, cópia, desfazer, nome com idade, endereço literal, remoção e restauração de cursos, rejeição integral de referência ausente. IA indisponível/desligada nos testes.
- Diálogos naturais e conversa por voz no navegador: fluxo real; captura/transcrição simuladas. Não certifica ASR do Groq ou Android físico.
- Tipos, imports do servidor e build de produção.

Pesos, tokenizer, runtime, bancos semânticos e URLs do modelo foram preservados. Os resultados são de conjuntos sintéticos e regressões; não constituem garantia de compreensão de qualquer frase. Listas sem aspas cujo conteúdo admite mais de uma divisão podem exigir esclarecimento. Novos idiomas com nível não informado continuam pendentes.
