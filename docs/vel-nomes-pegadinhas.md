# Reação a nomes de pegadinha

Pesquisa feita em 13/10/2026. Catálogo em `shared/velJokeNames.ts`, com variantes de escrita encontradas nas fontes. Uma entrada em uma lista de humor não prova que o nome é falso: a pessoa pode confirmar e continuar.

Fontes consultadas:
- [Relato de narradores sobre as pegadinhas, ge](https://ge.globo.com/google/amp/sp/futebol/noticia/2023/06/20/giuseppe-cadura-pegadinhas-viram-febre-e-infernizam-a-vida-de-narradores-nas-transmissoes-video.ghtml)
- [Pegadinha Simas Turbo, Lance!](https://www.lance.com.br/fora-de-campo/mauro-cezar-cai-oficina-simas-turbo-comentario-web.html)
- [Lista e comentários, r/tiodopave](https://www.reddit.com/r/tiodopave/comments/1jb894r/utilidade_p%C3%BAblica/)
- [Lista e variantes adicionais, r/QuintaSerie](https://www.reddit.com/r/QuintaSerie/comments/1m0rl3y/me_ajudem_com_nomes_de_duplo_sentido/)
- [Lista e comentários, r/brasil](https://www.reddit.com/r/brasil/comments/ypwqlt/lista_de_nomes_malinos_para_fazer_o_seu_fake_na/)
- [Lista ampla de apelidos, The Clutch](https://theclutch.com.br/ferramentas/nomes-duplo-sentido/)
- [Trocadilhos com nomes, umCOMO](https://tempolivre.umcomo.com.br/artigo/trocadilhos-com-nomes-29823.html)

Critérios:
- Comparação do candidato inteiro e de sequências de palavras completas, após remover acentos, pontuação e espaços e normalizar números comuns em apelidos. Reconhece trocadilhos ou personagens cercados por sobrenomes, sem procurar pedaços dentro de um sobrenome. Não há inferência pelo país de origem.
- Reconhece também apelidos de personagens conhecidos (por exemplo, Batman e Harry Potter) e frases/valores de teste misturados ao nome (por exemplo, “Irineu Você Não Sabe Nem Eu” e “Ana Teste Souza”). Nomes comuns de personagens isolados, como Harry ou Bruce, continuam aceitos normalmente. A pessoa pode confirmar qualquer nome reconhecido.
- Palavrões explícitos são reconhecidos como palavras completas. Pinto, Rego, Paula, Jacinto e demais nomes/sobrenomes isolados não são palavrões.
- Não incluímos nomes reais apenas por constarem de uma lista, como Shota Nakama, nem nomes de celebridades usados em piadas sobre palavras, como Paulo Carvalho.
- A detecção vale para o início do preenchimento de nome, tanto no card quanto no chat. Pedidos mistos não são interrompidos pelo extrator de mensagens.
- A mensagem começa como a saudação normal: “Prazer, Cuca! ... pera aí, kkkkkk 😬 É esse nome mesmo ou você tá me testando? 😂”. Usa o primeiro nome informado ou a preferência de tratamento da sessão. O GIF é a imagem fornecida pelo usuário, copiada para `public/gif/nome-pegadinha.gif`.
- A Vel recolhe o card e mostra a mensagem com o GIF. Após 7 segundos da resposta exibida, reabre o card de nome vazio. Não marca a etapa como concluída nem avança ao cargo.
- O botão “É meu nome mesmo” confirma o valor original e segue para cargo; não prende nomes reais em um ciclo de rejeição.
- Resposta nova, mudança de etapa, edição manual, troca de sessão ou novo currículo impedem a reabertura pendente. A regra usa os mesmos controles de sessão do chat.

O catálogo é extensível, não garante reconhecer toda nova piada. Não são enviados nomes a serviços externos para esta detecção.
