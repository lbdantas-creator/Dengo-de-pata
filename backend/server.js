// Ponto de entrada do backend: sobe o servidor HTTP.
//
// A montagem das rotas fica no app.js; aqui só escutamos a porta e cuidamos
// do encerramento gracioso quando a hospedagem (Render) reinicia o serviço.

const { criarApp } = require('./app');
const { porta } = require('./config');
const pool = require('./database');

const app = criarApp({ pool });

// Inicia o servidor e permite que ele receba solicitações
const servidor = app.listen(porta, () => {
    console.log(`Servidor rodando na porta ${porta}`);
});

// Encerramento gracioso: para de aceitar novas solicitações, espera as que
// estão em andamento terminarem e fecha as conexões com o banco, em vez de
// cortar tudo no meio de uma requisição.
let encerrando = false;

function encerrar(sinal) {
    if (encerrando) {
        return;
    }
    encerrando = true;

    console.log(`Recebido ${sinal}, encerrando o servidor...`);

    // Se algo travar, encerra mesmo assim depois de 10 segundos.
    const limite = setTimeout(() => {
        console.error('Encerramento demorou demais, forçando a saída.');
        process.exit(1);
    }, 10000);
    limite.unref();

    servidor.close(async () => {
        try {
            await pool.end();
            console.log('Servidor encerrado.');
            process.exit(0);
        } catch (erro) {
            console.error('Erro ao fechar o banco de dados:', erro.message);
            process.exit(1);
        }
    });
}

process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
