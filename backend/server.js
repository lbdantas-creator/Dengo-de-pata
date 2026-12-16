// Ponto de entrada do backend: sobe o servidor HTTP.
//
// A montagem das rotas fica no app.js; aqui só escutamos a porta e cuidamos
// do encerramento gracioso quando a hospedagem (Render) reinicia o serviço.

const { criarApp } = require('./app');
const { porta } = require('./config');
const pool = require('./database');
const { migrarCpfsAntigos } = require('./utils/migrar-cpfs');
const { configuracaoEmail } = require('./utils/email');

// Avisos de configuração da segurança (só nomes de variáveis, nunca
// valores). Nada disto derruba o servidor: sem CPF_HMAC_KEY o cadastro
// segue guardando o CPF em texto, e sem as variáveis de e-mail a
// recuperação de senha responde genérico sem enviar nada. Os avisos
// existem para a falta não passar despercebida no log do Render.

const emailFaltantes = configuracaoEmail().faltantes;
if (emailFaltantes.length > 0) {
    console.warn(
        'Aviso: recuperação de senha por e-mail desativada; faltam ' +
        `as variáveis ${emailFaltantes.join(', ')} (veja o README).`
    );
}

const app = criarApp({ pool });

// Migra os CPFs antigos em texto para a forma protegida, se a chave
// estiver configurada. Roda em segundo plano, sem segurar a subida nem
// derrubar o servidor em caso de falha (a função registra o erro e a
// próxima subida tenta de novo). Sem a chave, só avisa no log.
migrarCpfsAntigos(pool).catch(() => {});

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
