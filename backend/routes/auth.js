// Rotas de autenticação: cadastro, login, sessão, logout e recuperação
// de senha por e-mail.
//
// O login é único para os três papéis (cliente, funcionario e dono); quem
// decide para qual área cada um vai é o front, a partir do campo "role"
// devolvido aqui. O cadastro público sempre cria um cliente: nenhum papel
// pode ser escolhido pelo site. Funcionário é criado pelo dono e a conta
// de dono é promovida uma única vez fora do site (scripts/promover-dono.js).

const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { emProducao } = require('../config');
const { verificarOrigem } = require('../middleware/origem');
const { emailValido, cpfValido, whatsappValido } = require('../utils/validacao');
const { protegerCpf } = require('../utils/cpf-protegido');
const {
    linkRedefinicaoSenha,
    enviarEmailRecuperacaoSenha
} = require('../utils/email');

// Define a duração da sessão: 7 dias
const DURACAO_SESSAO = 7 * 24 * 60 * 60 * 1000;

// Nome do cookie de autenticação
const NOME_COOKIE = 'dengo_session';

// Número máximo de sessões ativas por conta. Ao passar do teto, as sessões
// mais antigas são encerradas (por exemplo, aparelhos esquecidos logados).
const MAX_SESSOES_POR_CONTA = 5;

// Validade do link de redefinição de senha: 1 hora, uso único.
const DURACAO_TOKEN_REDEFINICAO = 60 * 60 * 1000;

// Resposta única do "esqueci minha senha", exista a conta ou não, para
// a rota não revelar quais e-mails estão cadastrados.
const MENSAGEM_ESQUECI_SENHA =
    'Se este e-mail estiver cadastrado, você receberá um link para ' +
    'redefinir a senha.';

const configuracaoCookie = {
    httpOnly: true,
    secure: emProducao,
    sameSite: emProducao ? 'none' : 'lax',
    path: '/',
    maxAge: DURACAO_SESSAO
};

// Hash usado apenas para igualar o tempo de resposta do login quando o
// e-mail não existe. Sem isso, responder "na hora" para e-mails não
// cadastrados e demorar (por causa do bcrypt) para os cadastrados permitiria
// descobrir quais e-mails têm conta medindo o tempo da resposta.
// O valor é aleatório e o resultado da comparação é sempre descartado.
const HASH_DUMMY = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12);

// Lê o cookie enviado pelo navegador
function obterToken(req) {
    const cookies = req.headers.cookie || '';

    const cookie = cookies
        .split(';')
        .map(item => item.trim())
        .find(item => item.startsWith(`${NOME_COOKIE}=`));

    return cookie ? cookie.substring(NOME_COOKIE.length + 1) : null;
}

// Gera o hash do token antes de armazená-lo no banco
function gerarHashToken(token) {
    return crypto
        .createHash('sha256')
        .update(token)
        .digest('hex');
}

// Cria as rotas de autenticação usando o conjunto de conexões informado.
// Receber o pool por parâmetro permite testar as rotas com um banco falso;
// o envio do e-mail de recuperação também pode ser injetado nos testes
// (o padrão é o envio de verdade, pela API do Resend).
function criarRotasAuth({ pool, enviarEmail = enviarEmailRecuperacaoSenha }) {
    const router = express.Router();

    // Limita tentativas de cadastro para evitar abusos
    const limitarCadastro = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas de cadastro. Aguarde uma hora.'
        }
    });

    // Limita tentativas de login para proteger as contas
    const limitarLogin = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas de login. Aguarde 15 minutos.'
        }
    });

    // Limita pedidos de recuperação de senha (evita usar a rota para
    // encher a caixa de entrada de alguém).
    const limitarEsqueciSenha = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos pedidos de recuperação de senha. ' +
                'Aguarde uma hora.'
        }
    });

    // Limita tentativas de usar um link de redefinição.
    const limitarRedefinirSenha = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas de redefinição de senha. ' +
                'Aguarde 15 minutos.'
        }
    });

    // Cria uma sessão para o cliente, usando a conexão informada quando o
    // cadastro está dentro de uma transação.
    async function criarSessao(clienteId, client = pool) {
        // Aproveita para remover as sessões já expiradas deste cliente,
        // para a tabela não acumular sessões mortas.
        await client.query(
            `DELETE FROM customer_sessions
             WHERE customer_id = $1
               AND expires_at <= NOW()`,
            [clienteId]
        );

        const token = crypto.randomBytes(32).toString('hex');
        const tokenHash = gerarHashToken(token);
        const expiracao = new Date(Date.now() + DURACAO_SESSAO);

        await client.query(
            `INSERT INTO customer_sessions
                (customer_id, token_hash, expires_at)
             VALUES ($1, $2, $3)`,
            [clienteId, tokenHash, expiracao]
        );

        // Mantém apenas as sessões mais recentes, até o teto por conta.
        // Como todas duram o mesmo tempo, a sessão mais nova é a que expira
        // por último.
        await client.query(
            `DELETE FROM customer_sessions
             WHERE customer_id = $1
               AND token_hash NOT IN (
                   SELECT token_hash
                   FROM customer_sessions
                   WHERE customer_id = $1
                   ORDER BY expires_at DESC
                   LIMIT $2
               )`,
            [clienteId, MAX_SESSOES_POR_CONTA]
        );

        return token;
    }

    // Busca a conta dona da sessão informada no cookie. Devolve null
    // quando não há cookie, a sessão expirou ou a conta foi desativada
    // (funcionário desativado perde o acesso na hora, mesmo que algum
    // cookie antigo ainda exista no navegador dele).
    async function buscarContaDaSessao(req) {
        const token = obterToken(req);

        if (!token) {
            return null;
        }

        const resultado = await pool.query(
            `SELECT
                customers.id,
                customers.full_name,
                customers.email,
                customers.whatsapp,
                customers.role,
                customers.ativo
             FROM customer_sessions
             INNER JOIN customers
                ON customers.id = customer_sessions.customer_id
             WHERE customer_sessions.token_hash = $1
               AND customer_sessions.expires_at > NOW()`,
            [gerarHashToken(token)]
        );

        const conta = resultado.rows[0];

        if (!conta || conta.ativo === false) {
            return null;
        }

        delete conta.ativo;

        return conta;
    }

    // Middleware que verifica se a pessoa está autenticada
    async function exigirAutenticacao(req, res, next) {
        try {
            const conta = await buscarContaDaSessao(req);

            if (!conta) {
                return res.status(401).json({
                    mensagem: 'Faça login para continuar.'
                });
            }

            req.cliente = conta;

            return next();

        } catch (erro) {
            console.error('Erro ao verificar autenticação:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível verificar sua sessão.'
            });
        }
    }

    // Autenticação opcional, para rotas públicas que mostram mais para a
    // equipe logada (ex.: a lista de produtos). Sem sessão válida, a
    // requisição segue como visitante, sem erro.
    async function autenticacaoOpcional(req, res, next) {
        try {
            req.cliente = await buscarContaDaSessao(req);

            return next();

        } catch (erro) {
            console.error('Erro ao verificar autenticação:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível verificar sua sessão.'
            });
        }
    }

    // CADASTRO DE CLIENTE
    router.post('/register', verificarOrigem, limitarCadastro, async (req, res) => {
        let client;
        let transacaoIniciada = false;

        try {
            // Recebe os dados enviados pelo formulário de cadastro.
            const { nome, cpf, email, whatsapp, senha } = req.body || {};

            if (
                typeof nome !== 'string' ||
                typeof cpf !== 'string' ||
                typeof email !== 'string' ||
                typeof whatsapp !== 'string' ||
                typeof senha !== 'string'
            ) {
                return res.status(400).json({
                    mensagem: 'Preencha todos os campos corretamente.'
                });
            }

            // Limpa e padroniza os dados recebidos do formulário.
            const nomeLimpo = nome.trim();
            const cpfLimpo = cpf.replace(/\D/g, '');
            const emailLimpo = email.trim().toLowerCase();
            const whatsappLimpo = whatsapp.trim();

            if (
                !nomeLimpo ||
                nomeLimpo.length > 100 ||
                !cpfValido(cpfLimpo) ||
                !emailValido(emailLimpo) ||
                !whatsappValido(whatsappLimpo) ||
                senha.length < 8 ||
                senha.length > 72
            ) {
                return res.status(400).json({
                    mensagem: 'Confira os dados e a senha informados.'
                });
            }

            const senhaHash = await bcrypt.hash(senha, 12);

            // Reserva uma conexão exclusiva para a transação
            client = await pool.connect();

            // Inicia a transação no banco de dados
            await client.query('BEGIN');
            transacaoIniciada = true;

            // Cadastra o cliente. O papel é sempre "cliente": mesmo que
            // o corpo da requisição traga um campo "role" ou "ativo",
            // ele é ignorado de propósito.
            //
            // Com CPF_HMAC_KEY configurada, o CPF não vai em texto para
            // o banco: gravamos só o HMAC (que detecta duplicidade) e
            // os 4 últimos dígitos. Sem a chave, mantém o comportamento
            // antigo (CPF em texto) para o cadastro não quebrar antes
            // de a chave ser configurada no Render.
            const cpfProtegido = protegerCpf(cpfLimpo);

            const resultado = cpfProtegido
                ? await client.query(
                    `INSERT INTO customers
                        (full_name, cpf, cpf_hash, cpf_ultimos_digitos,
                         email, password_hash, whatsapp, role, ativo)
                    VALUES ($1, NULL, $2, $3, $4, $5, $6, 'cliente', TRUE)
                    RETURNING id, full_name, email, whatsapp, role`,
                    [
                        nomeLimpo,
                        cpfProtegido.cpfHash,
                        cpfProtegido.cpfUltimosDigitos,
                        emailLimpo,
                        senhaHash,
                        whatsappLimpo
                    ]
                )
                : await client.query(
                    `INSERT INTO customers
                        (full_name, cpf, email, password_hash, whatsapp,
                         role, ativo)
                    VALUES ($1, $2, $3, $4, $5, 'cliente', TRUE)
                    RETURNING id, full_name, email, whatsapp, role`,
                    [nomeLimpo, cpfLimpo, emailLimpo, senhaHash, whatsappLimpo]
                );

            const cliente = resultado.rows[0];

            // Cria a sessão usando a mesma conexão
            const token = await criarSessao(cliente.id, client);

            // Confirma as duas operações no banco
            await client.query('COMMIT');
            transacaoIniciada = false;

            // Só envia o cookie depois que a transação for confirmada
            res.cookie(NOME_COOKIE, token, configuracaoCookie);

            return res.status(201).json({
                mensagem: 'Cadastro realizado com sucesso!',
                cliente
            });

        } catch (erro) {
            // Desfaz o cadastro e a sessão se alguma etapa falhar
            if (client && transacaoIniciada) {
                try {
                    await client.query('ROLLBACK');
                } catch (erroRollback) {
                    console.error('Erro ao desfazer cadastro:', erroRollback.message);
                }
            }

            // Identifica se o cadastro foi impedido por um dado duplicado.
            if (erro.code === '23505') {

                // Informa quando o CPF já pertence a outra conta. Com a
                // proteção ativa, quem acusa é o índice único do HMAC.
                if (erro.constraint === 'customers_cpf_unique' ||
                    erro.constraint === 'customers_cpf_hash_unique') {
                    return res.status(409).json({
                        mensagem: 'Este CPF já possui uma conta.'
                    });
                }

                // Informa quando o e-mail já está cadastrado.
                return res.status(409).json({
                    mensagem: 'Este e-mail já possui uma conta.'
                });
            }

            console.error('Erro no cadastro:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível realizar o cadastro.'
            });

        } finally {
            // Devolve a conexão ao conjunto de conexões disponíveis
            if (client) {
                client.release();
            }
        }
    });

    // LOGIN DO CLIENTE
    router.post('/login', verificarOrigem, limitarLogin, async (req, res) => {
        try {
            const { email, senha } = req.body || {};

            if (
                typeof email !== 'string' ||
                typeof senha !== 'string' ||
                email.length > 254 ||
                senha.length > 72
            ) {
                return res.status(400).json({
                    mensagem: 'Informe um e-mail e uma senha válidos.'
                });
            }

            const emailLimpo = email.trim().toLowerCase();

            const resultado = await pool.query(
                `SELECT id, full_name, email, whatsapp, role, ativo,
                        password_hash
                 FROM customers
                 WHERE LOWER(email) = $1`,
                [emailLimpo]
            );

            const cliente = resultado.rows[0];

            // Compara a senha mesmo quando o e-mail não existe (contra um
            // hash dummy), para o tempo de resposta não revelar se a conta
            // existe. A mensagem de erro é a mesma nos dois casos.
            const senhaCorreta = await bcrypt.compare(
                senha,
                cliente ? cliente.password_hash : HASH_DUMMY
            );

            if (!cliente || !senhaCorreta) {
                return res.status(401).json({
                    mensagem: 'E-mail ou senha incorretos.'
                });
            }

            // Conta desativada (ex.: funcionário que saiu da equipe) não
            // entra, mesmo com a senha certa.
            if (cliente.ativo === false) {
                return res.status(403).json({
                    mensagem: 'Sua conta está desativada. ' +
                        'Fale com a Dengo de Pata.'
                });
            }

            const token = await criarSessao(cliente.id);
            res.cookie(NOME_COOKIE, token, configuracaoCookie);

            delete cliente.password_hash;
            delete cliente.ativo;

            return res.status(200).json({
                mensagem: 'Login realizado com sucesso!',
                cliente
            });

        } catch (erro) {
            console.error('Erro no login:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível realizar o login.'
            });
        }
    });

    // CONSULTA DA CONTA AUTENTICADA
    router.get('/me', exigirAutenticacao, async (req, res) => {
        return res.status(200).json({
            cliente: req.cliente
        });
    });

    // ENCERRAMENTO DA SESSÃO
    router.post('/logout', verificarOrigem, async (req, res) => {
        try {
            const token = obterToken(req);

            // Remove a sessão do cliente no banco de dados
            if (token) {
                const tokenHash = gerarHashToken(token);

                await pool.query(
                    `DELETE FROM customer_sessions
                     WHERE token_hash = $1`,
                    [tokenHash]
                );
            }

            // Remove o cookie de autenticação do navegador
            res.clearCookie(NOME_COOKIE, {
                httpOnly: true,
                secure: emProducao,
                sameSite: emProducao ? 'none' : 'lax',
                path: '/'
            });

            return res.status(200).json({
                mensagem: 'Logout realizado com sucesso!'
            });

        } catch (erro) {
            console.error('Erro no logout:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível encerrar a sessão.'
            });
        }
    });

    // ESQUECI MINHA SENHA: pede o link de redefinição por e-mail.
    //
    // A resposta é sempre a mesma mensagem genérica — e-mail válido ou
    // não, conta existente ou não, envio configurado ou não — para a
    // rota não revelar quais e-mails têm conta. O e-mail é disparado em
    // segundo plano, depois da resposta, para o tempo de envio também
    // não denunciar que a conta existe.
    router.post(
        '/esqueci-senha',
        verificarOrigem,
        limitarEsqueciSenha,
        async (req, res) => {
            try {
                const email = req.body && typeof req.body.email === 'string'
                    ? req.body.email.trim().toLowerCase()
                    : '';

                // O token nasce sempre (32 bytes aleatórios), mesmo sem
                // conta, para o trabalho da rota ser parecido nos dois
                // casos. No banco fica só o hash SHA-256 dele.
                const token = crypto.randomBytes(32).toString('hex');
                const tokenHash = gerarHashToken(token);

                if (emailValido(email)) {
                    const resultado = await pool.query(
                        `SELECT id, email, ativo
                         FROM customers
                         WHERE LOWER(email) = $1`,
                        [email]
                    );

                    const conta = resultado.rows[0];

                    // Conta desativada não recupera senha por aqui.
                    if (conta && conta.ativo !== false) {
                        // Um pedido novo invalida os links anteriores
                        // ainda não usados desta conta.
                        await pool.query(
                            `UPDATE password_reset_tokens
                             SET used_at = NOW()
                             WHERE customer_id = $1
                               AND used_at IS NULL`,
                            [conta.id]
                        );

                        await pool.query(
                            `INSERT INTO password_reset_tokens
                                (customer_id, token_hash, expires_at)
                             VALUES ($1, $2, $3)`,
                            [
                                conta.id,
                                tokenHash,
                                new Date(
                                    Date.now() + DURACAO_TOKEN_REDEFINICAO
                                )
                            ]
                        );

                        // O link leva o token puro; o frontend lê o
                        // parâmetro "redefinir-senha" e pede a nova
                        // senha. Sem APP_URL/RESEND_API_KEY/EMAIL_FROM,
                        // o envio é pulado com aviso no log e a
                        // resposta continua a mesma.
                        const link = linkRedefinicaoSenha(token);
                        Promise.resolve()
                            .then(() => enviarEmail({
                                para: conta.email,
                                link
                            }))
                            .catch(erro => {
                                console.warn(
                                    'Recuperação de senha: falha ao ' +
                                    'enviar o e-mail ' +
                                    `(${erro.name || 'erro'}).`
                                );
                            });
                    }
                }
            } catch (erro) {
                // Nem erro de banco muda a resposta: genérica sempre.
                console.error(
                    'Erro ao pedir recuperação de senha:',
                    erro.message
                );
            }

            return res.status(200).json({
                mensagem: MENSAGEM_ESQUECI_SENHA
            });
        }
    );

    // REDEFINIR SENHA com o token recebido por e-mail.
    //
    // O token é de uso único e vale por 1 hora. Ao trocar a senha,
    // todas as sessões da conta são encerradas (quem estava logado com
    // a senha antiga cai) e os outros links pendentes são invalidados.
    router.post(
        '/redefinir-senha',
        verificarOrigem,
        limitarRedefinirSenha,
        async (req, res) => {
            const { token, nova_senha: novaSenha } = req.body || {};

            // Mesma validação de senha do cadastro: de 8 a 72 caracteres.
            if (typeof novaSenha !== 'string' ||
                novaSenha.length < 8 ||
                novaSenha.length > 72) {
                return res.status(400).json({
                    mensagem: 'Confira a nova senha informada ' +
                        '(mínimo de 8 caracteres).'
                });
            }

            if (typeof token !== 'string' || !token ||
                token.length > 256) {
                return res.status(400).json({
                    mensagem: 'Este link de redefinição é inválido ou ' +
                        'expirou. Solicite um novo.'
                });
            }

            let client;
            let transacaoIniciada = false;

            try {
                // Mesmo custo de bcrypt do cadastro.
                const senhaHash = await bcrypt.hash(novaSenha, 12);

                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                // Trava a linha do token para dois usos simultâneos do
                // mesmo link não passarem os dois.
                const resultado = await client.query(
                    `SELECT id, customer_id, expires_at, used_at
                     FROM password_reset_tokens
                     WHERE token_hash = $1
                     FOR UPDATE`,
                    [gerarHashToken(token)]
                );

                const registro = resultado.rows[0];

                if (!registro || registro.used_at ||
                    new Date(registro.expires_at) <= new Date()) {
                    await client.query('ROLLBACK');
                    transacaoIniciada = false;

                    return res.status(400).json({
                        mensagem: 'Este link de redefinição é inválido ' +
                            'ou expirou. Solicite um novo.'
                    });
                }

                await client.query(
                    `UPDATE customers
                     SET password_hash = $2
                     WHERE id = $1`,
                    [registro.customer_id, senhaHash]
                );

                // Encerra todas as sessões da conta.
                await client.query(
                    `DELETE FROM customer_sessions
                     WHERE customer_id = $1`,
                    [registro.customer_id]
                );

                // Marca este token como usado e invalida qualquer outro
                // link pendente da conta.
                await client.query(
                    `UPDATE password_reset_tokens
                     SET used_at = NOW()
                     WHERE customer_id = $1
                       AND used_at IS NULL`,
                    [registro.customer_id]
                );

                await client.query('COMMIT');
                transacaoIniciada = false;

                return res.status(200).json({
                    mensagem: 'Senha redefinida com sucesso! ' +
                        'Entre com a nova senha.'
                });

            } catch (erro) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch (erroRollback) {
                        console.error(
                            'Erro ao desfazer redefinição de senha:',
                            erroRollback.message
                        );
                    }
                }

                console.error('Erro ao redefinir senha:', erro.message);

                return res.status(500).json({
                    mensagem: 'Não foi possível redefinir a senha.'
                });

            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

    return {
        router,
        exigirAutenticacao,
        autenticacaoOpcional
    };
}

module.exports = {
    criarRotasAuth
};
