/** Research sources and matching policy: docs/vel-nomes-pegadinhas.md. */
export const JOKE_NAME_CARD_DELAY_MS = 7000;
export function jokeNameReply(name: string, preferredName?: string): string {
  const firstName = preferredName || name.trim().split(/\s+/)[0];
  return `Prazer, ${firstName}! ... pera aí, kkkkkk 😬 É esse nome mesmo ou você tá me testando? 😂`;
}

// Full names only. A hit asks for confirmation; it is never a permanent ban.
export const JOKE_NAMES = `
Abraão Toba
Alan Bedoura De Pinto
Alan Berrola
Alan Bida do Rego
Alan Bida Nossako
Alan Brado
Alê Itada
Ana Konda
Armando Botelho Pinto
Armando Pinto
Aron Bado
Balan Sarrola
Beijamin Arrola
Benjamin Arrola
Botelho Kunavara
Botelho Pinto
Caio Pinto
Caio Rolando da Rocha
Cíntia Amin Avara
Crispin Tinho
Crispim Tinho
Crispin Tudo
Crispim Tudo
Cuca Areka
Cuca Areca
Cuca Beludo
Dayde Costa
Dayde Costas
Deide Costa
Davi Agra
Déssio Pinto
Diva Aginaberta
Diva Gina Berta
Dr. Castro Pinto
Castro Pinto
Elba Tiúma
Elma Maria Pinto
Ema Conieira
Eulavo Pinto
Eva Dias
Eva Gabunda
Eva Gina Berta
Fê Zanall
Giuseppe Cadura
Giuseppe Kadura
Giuseppe Camole
Giussepe Camole
Giuseppe Camolli
H. Romeu Pinto
Henrique Cando
Hideo Ohabo
Igor Dinho
Inês Kescivel
Isadora Bocchetti
Isadora Leite
Isadora Pinto
Jacinto Dores Aquino Rego
Jacinto Leite Aquino Rego
Jacinto Pinto Aquino Rego
Jacinto Leite Akino Rego
Jacinto Pinto
Jacinto Leite
Jacintho Leite Aquino Rego
Jaem Rabei
Jalin Habey
Alim Habey
Jamila Ambeiro Pinto
Jé Badura
Jahlan Bypal
Jalam Bipal
Julia Mello Pinto
Kelly Inguissa
Kerlin Guissa
Kemel Pinto
Kevin Mamar
Laís Correga Navara
Levi Adão
Licarco Ferro
Lucas Trado
Luma Madeira
Liury Nei
Marco Zinho De Oliveira
Melbi Lau
Meubi Lau
Melby Lao Takossano
Mia Regazza
Mia Regarza
Mila Ascaro
Mila Ambeiro
Mila Ambuza
Omar Telo
Oscar Aglio
Oscar Alho
Patricia De Paula Dentro
Paul Herguido
Paul Mollie
Paula Ambeno
Paula Ambido
Paula da Roça
Paula Dentro
Paula Nabussa
Paula Nabunda
Paula Noku
Paula Nashana
Paula Tejano
Paula Tejando
Paula Vadinho
Patty Farias
Pati Farias
Patty Ingatar
Peri Kitho
Power Guido
Power Guidão
Rolando Pinto
Sarah Pinto
Sávio Lado
Sebastian Pugneta
Shana Berta
Sheila Meusako
Sheila Meusaco
Silas Cando
Simas Turbano
Simas Turbo
Sophie Zanall
Tadeu de Costa
Tadeu Latraz
Tais Condida
Tais Follando
Tasha Padona
Tatá Arado
Tati Komenno
Tati Komendo
Thaís Freganno Pinto
Thaís Freganno
Thais Melo Pinto
Thiago Zado
Tico Meria
Tim Habay
Tomas Cando
Tomas Turbano
Tomás Turbando
Thomas Turbano Pinto
Thomas Noku
Tommy Jado
Tommy Leite
Valemtim Terra
Valentim Terra
Vailin Rabar
Vanessa Fadinha
Vanessa Fada
Vivara Grande
Yasmin Asbolla
Yuri Nado
Yuri Nei
Zeca Basso
Zeca Gado
Fuderu Kamiyamoto
Fujiro Kamiyamoto
Fujiro Nakombi
Kagaru Nakama
Kagaro Nakama
Kagaru Nakombi
Kara Kopoka Pika
Kasamba Urinawa
Kawara Nofuro
Kifoda Daruku
Ki Mytora
Komeru Miamada
Kotóba Nokano
Koy Tannal
Kozaro Nakamisa
Kozaro Namiakara
Kozei Nakara
Kudo Endo
Kyuku Takareka
Masaro Miamoto
Mijaru Nakama
Mijaru Nomuro
Minna Kimataru
Myhamada Kylarga
Nokomo Kudekara
Sujiro Kimimame
Suigiro Kimimame
Sujiro Kesuma
Shingaro Miyamoto
Tadechiko Nahasha
Takamassa Nomuro
Takacara Nokocho
Takacara Nomuro
Takaro Ishifoda
Takeiavara Nakara
Takei Noteuku
Tekomo Nakama
Tekomo Namata
Tokoku Navara
Zentaro Nomura
Andressa Colindo
Lima Maria
Pauca Beludo
Caio Deboca
Siri Rica
Maria Unpajote
Geralda Okuyama
Limbo Quetey
Diva Gina Allberta
Joaoxu Passeios
Lee Ziona Chana
Paulim Pinho
Cabo Ceta
Tholin Habbano
Lin Habbarey
Volin Habbar
Spam Cachota
All Games Tupra
Pikachu Pay
Elma Maria
Kushai Shang
Góuzaro Nakamisa
Kerum Tinhabar
Yoku Takareka
Mijaro Nakalssa
Mijaru Nakara
Mijaro Nakamiza
Mijaro Notobba
Mijaru Noppai
Mijaru Natia
Mijaru Nokanguru
Mijaru Nokamello
Mijaru Nokoalla
Mijaru Nakakatua
Mijaru Nokupin
Mijaru Nakabana
Komio Kudekara
Ana Katenke Noku
Volin Shedeh Leit
Boss Talikida
Josep Ica Mome
Jhony Esgole Gallauey
Gaston Mew Cu
Justin Te Melley Of Seman
Meuba Godoy
Paulo Strozzo
Paulo Minozzo
Pauno Seuku
José Cobra Pinto
Kimi Komy
Mike Hock
`.trim().split('\n');

const normalized = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const jokeNameKey = (text: string) => normalized(text).replace(/[013457]/g, c => ({0:'o',1:'i',3:'e',4:'a',5:'s',7:'t'}[c]!)).replace(/[^a-z]/g, '');
const known = new Set(JOKE_NAMES.map(jokeNameKey));
const profanity = /(?:^|\s)(?:caralho|porra|buceta|boceta|piroca|puta|puto|merda|cacete|foda|foder|cu|fodase|foda-se|vai se foder)(?:\s|$)/;
const fictionalAliases = [
  'Batman', 'Superman', 'Super Homem', 'Homem Aranha', 'Spider Man', 'Spiderman',
  'Mulher Maravilha', 'Capitao America', 'Homem de Ferro', 'Darth Vader',
  'Harry Potter', 'Hermione Granger', 'Lord Voldemort', 'Goku', 'Vegeta',
  'Naruto', 'Bob Esponja', 'Homer Simpson', 'Bart Simpson', 'Shrek',
  'Mickey Mouse', 'Pato Donald', 'Pernalonga', 'Pica Pau', 'Scooby Doo',
].map(jokeNameKey);
const placeholders = ['Fulano de Tal', 'Beltrano de Tal', 'Ciclano de Tal', 'Nome Sobrenome', 'Nome Completo', 'Seu Nome Aqui'].map(jokeNameKey);
const fiction = new Set([...fictionalAliases, ...placeholders]);
const strayPhrase = /(?:^|\s)(?:voce nao sabe(?: nem eu)?|nem eu sei|nao sei(?: meu nome)?|sei la|nome (?:falso|ficticio)|teste(?: de teste)?|testando|asdf|qwerty)(?:\s|$)/;

/** Match complete contiguous tokens, including an alias surrounded by surnames.
 * Never search inside a surname: e.g. Cupertino is not the word "cu". */
function containsKnownName(tokens: string[]): boolean {
  for (let start = 0; start < tokens.length; start++) {
    let key = '';
    for (let end = start; end < Math.min(tokens.length, start + 8); end++) {
      key += jokeNameKey(tokens[end]);
      if (key && (known.has(key) || fiction.has(key))) return true;
    }
  }
  return false;
}

/** Known aliases and unmistakable phrases trigger a reversible confirmation. */
export function isJokeName(candidate: string): boolean {
  const text = normalized(candidate).replace(/[.!?,;:_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return !!text && (known.has(jokeNameKey(candidate)) || fiction.has(jokeNameKey(candidate)) || profanity.test(text) || strayPhrase.test(text) || containsKnownName(text.split(/[\s-]+/)));
}

/** Name intake only. Mixed commands keep going through the editing engine. */
export function jokeNameFromMessage(message: string): string | undefined {
  const candidate = message.trim().replace(/^(?:meu nome (?:e|é)|me chamo|pode me chamar de|sou (?:o|a))\s+/i, '').replace(/[.!?]+$/, '').trim();
  if (/[,;\n]|\b(?:mude|troque|coloque|adicione|remova|mas|porque|quero|recomenda)\b/.test(normalized(candidate)) || /^(?:nao|o que|quem|como|voce|posso|me ajude|gosto|adoro|sou fa)\b/.test(normalized(candidate))) return undefined;
  return isJokeName(candidate) ? candidate : undefined;
}
