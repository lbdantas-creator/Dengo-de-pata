// ==========================================================
// 1. CARREGAMENTO DAS CONFIGURAÇÕES DE ACESSO
// ==========================================================

// Importa o módulo "path", que permite trabalhar com caminhos de arquivos
const path = require('path');

// Importa a biblioteca dotenv, responsável por ler arquivos de configuração
// e disponibilizar suas informações através de process.env.
//
// Os caminhos são explícitos, relativos a esta pasta, para o comportamento
// ser o mesmo independentemente de onde o comando "node" foi executado.
// (Antes, o segundo arquivo era procurado na pasta atual do terminal.)
//
// Primeiro, procura o arquivo .env.local na pasta principal do projeto.
// Esse arquivo contém a URL de conexão com o banco de dados hospedado no Neon.
require('dotenv').config({
    path: path.resolve(__dirname, '../.env.local'),
    quiet: true
});

// Depois, carrega o arquivo .env que fica dentro da pasta backend.
// Ele contém as informações necessárias para acessar o PostgreSQL instalado
// no computador, como endereço, porta, nome do banco, usuário e senha.
//
// O segundo dotenv não substitui variáveis que já foram carregadas.
// Assim, se DATABASE_URL já existir (arquivo ou hospedagem), ela é preservada.
require('dotenv').config({
    path: path.resolve(__dirname, '.env'),
    quiet: true
});


// ==========================================================
// 2. VALIDAÇÃO DA CONFIGURAÇÃO
// ==========================================================

// Sem configuração, é melhor falhar na subida do servidor, com uma mensagem
// clara, do que subir "funcionando" e só quebrar na primeira requisição.
// A mensagem lista apenas os NOMES das variáveis faltantes, nunca valores.
// Em produção, só DATABASE_URL (Neon, com SSL validado abaixo):
// o conjunto DB_* é para o PostgreSQL local de desenvolvimento e
// conecta sem SSL. DATABASE_URL com sslmode=disable também é
// recusada aqui, mesmo que o server.js já confira (defesa em
// profundidade: qualquer script que importe o pool fica protegido).
if (process.env.NODE_ENV === 'production') {
    if (!process.env.DATABASE_URL) {
        throw new Error(
            'Configuração de produção inválida: DATABASE_URL não ' +
            'definida. Em produção o banco é o Neon, com SSL; o ' +
            'conjunto DB_* local não é aceito. Veja ' +
            'backend/.env.example.'
        );
    }

    if (/sslmode=disable/i.test(process.env.DATABASE_URL)) {
        throw new Error(
            'Configuração de produção inválida: DATABASE_URL com ' +
            'sslmode=disable. A conexão com o banco em produção ' +
            'precisa de SSL.'
        );
    }
}

if (!process.env.DATABASE_URL) {
    const variaveisNecessarias = [
        'DB_HOST',
        'DB_PORT',
        'DB_NAME',
        'DB_USER',
        'DB_PASSWORD'
    ];

    const faltantes = variaveisNecessarias.filter(
        nome => !process.env[nome]
    );

    if (faltantes.length > 0) {
        throw new Error(
            'Configuração do banco de dados incompleta. ' +
            'Defina DATABASE_URL ou o conjunto DB_*. ' +
            `Variáveis faltantes: ${faltantes.join(', ')}. ` +
            'Veja backend/.env.example.'
        );
    }
}


// ==========================================================
// 3. IMPORTAÇÃO DA FERRAMENTA DE CONEXÃO COM O POSTGRESQL
// ==========================================================

// Importa a classe Pool da biblioteca pg.
//
// A biblioteca "pg" permite que o Node.js converse com bancos PostgreSQL.
//
// O Pool gerencia um conjunto de conexões com o banco de dados.
// Isso evita que seja necessário abrir uma nova conexão manualmente
// toda vez que a aplicação precisar consultar ou salvar informações.
const { Pool } = require('pg');


// ==========================================================
// 4. ESCOLHA DO BANCO DE DADOS
// ==========================================================

// Limites do conjunto de conexões: no máximo 10 conexões simultâneas,
// conexões ociosas são fechadas após 30 segundos e uma tentativa de
// conexão desiste após 10 segundos, em vez de travar a requisição.
const limitesDoPool = {
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
};

// Verifica se existe uma variável chamada DATABASE_URL.
//
// Quando essa variável existe, significa que temos disponível
// o endereço de conexão com o banco de dados hospedado no Neon.
//
// Quando ela não existe, o sistema utiliza as configurações DB_*
// do arquivo .env, permitindo continuar usando o PostgreSQL local.
const pool = process.env.DATABASE_URL

    // CONEXÃO COM O BANCO DE DADOS HOSPEDADO NO NEON
    ? new Pool({
        ...limitesDoPool,

        // Informa ao PostgreSQL o endereço completo de conexão
        // disponibilizado pelo Neon.
        connectionString: process.env.DATABASE_URL,

        // O Neon exige uma conexão protegida por SSL.
        // O SSL criptografa os dados transmitidos entre o backend
        // e o banco de dados, protegendo informações durante o envio.
        ssl: {
            // Exige que o certificado apresentado pelo servidor
            // seja validado. Isso ajuda a impedir conexões com
            // servidores que não possam comprovar sua identidade.
            rejectUnauthorized: true
        }
    })

    // CONEXÃO COM O POSTGRESQL INSTALADO NO COMPUTADOR
    : new Pool({
        ...limitesDoPool,

        // Endereço do computador onde o PostgreSQL está funcionando.
        host: process.env.DB_HOST,

        // Porta utilizada pelo PostgreSQL para receber conexões.
        port: Number(process.env.DB_PORT),

        // Nome do banco de dados que será acessado.
        database: process.env.DB_NAME,

        // Nome do usuário autorizado a acessar o banco de dados.
        user: process.env.DB_USER,

        // Senha do usuário autorizado a acessar o banco de dados.
        password: process.env.DB_PASSWORD
    });

// Se uma conexão ociosa falhar (por exemplo, o banco reiniciou), registramos
// o erro em vez de deixar o processo cair por um evento não tratado.
pool.on('error', (erro) => {
    console.error('Erro inesperado no conjunto de conexões:', erro.message);
});


// ==========================================================
// 5. DISPONIBILIZAÇÃO DA CONEXÃO PARA O RESTANTE DO BACKEND
// ==========================================================

// Exporta o conjunto de conexões para que outros arquivos
// possam utilizar o banco de dados.
//
// Por exemplo, o arquivo server.js entrega este pool para o app.js,
// que o repassa às rotas para executar comandos SQL, como INSERT,
// SELECT, UPDATE e DELETE.
//
// Dessa forma, a configuração da conexão fica centralizada
// neste arquivo, evitando repetir essas informações em várias partes.
module.exports = pool;
