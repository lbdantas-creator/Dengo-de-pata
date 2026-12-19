// Rotas de autenticação: cadastro, login, sessão, logout e recuperação
// de senha por e-mail.
//
// O login é único para os quatro papéis (cliente, funcionario, dono e
// veterinario); quem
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
    linkVerificacaoEmail,
    enviarEmailRecuperacaoSenha,
    enviarEmailVerificacao
} = require('../utils/email');
const {
    registrarAuditoriaNaTransacao
} = require('../utils/auditoria');

// Define a duração da sessão: 7 dias
const DURACAO_SESSAO = 7 * 24 * 60 * 60 * 1000;

// Nome do cookie de autenticação
const NOME_COOKIE = 'dengo_session';

// Número máximo de sessões ativas por conta. Ao passar do teto, as sessões
// mais antigas são encerradas (por exemplo, aparelhos esquecidos logados).
const MAX_SESSOES_POR_CONTA = 5;

// Validade do link de redefinição de senha: 1 hora, uso único.
const DURACAO_TOKEN_REDEFINICAO = 60 * 60 * 1000;

// Validade do link de verificação de e-mail: 24 horas, uso único.
const DURACAO_TOKEN_VERIFICACAO = 24 * 60 * 60 * 1000;

// Resposta única do cadastro duplicado. Não diz se foi o CPF ou o
// e-mail que já existe (anti-enumeração: ninguém descobre por aqui
// se um CPF/e-mail tem conta), mas aponta o caminho para quem já é
// cliente: entrar ou recuperar a senha.
const MENSAGEM_CADASTRO_DUPLICADO =
    'Não foi possível concluir o cadastro com estes dados. ' +
    'Se você já tem uma conta, entre com seu e-mail ou recupere ' +
    'a senha.';

// Resposta única do "esqueci minha senha", exista a conta ou não, para
// a rota não revelar quais e-mails estão cadastrados.
const MENSAGEM_LINK_VERIFICACAO_INVALIDO =
    'Este link de verificação é inválido ou expirou. ' +
    'Entre na sua conta e peça um novo link.';

// Token vindo do corpo, ou null se não for um texto plausível.
function corpoToken(corpo) {
    const token = corpo && typeof corpo.token === 'string'
        ? corpo.token.trim()
        : '';
    return token && token.length <= 256 ? token : null;
}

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
function criarRotasAuth({
    pool,
    enviarEmail = enviarEmailRecuperacaoSenha,
    enviarEmailVerificacao: enviarVerificacao = enviarEmailVerificacao
}) {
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

    // Limita tentativas de usar um link de verificação de e-mail.
    const limitarVerificarEmail = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas de verificação de e-mail. ' +
                'Aguarde 15 minutos.'
        }
    });

    // Limita reenvios do link de verificação (não encher a caixa
    // de entrada de ninguém).
    const limitarReenviarVerificacao = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos reenvios do link de verificação. ' +
                'Aguarde uma hora.'
        }
    });

    // Limita tentativas de exclusão de conta (confere a senha).
    const limitarExcluirConta = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 5,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitas tentativas. Aguarde uma hora e ' +
                'tente novamente.'
        }
    });

    // Cria um token de verificação de e-mail para a conta,
    // invalidando os anteriores ainda não usados. No banco fica só
    // o hash. Devolve o token puro (para o link) ou null se a
    // tabela ainda não existir (código publicado antes da migração
    // 015): o cadastro não pode quebrar por isso — a conta nasce
    // "não verificada" e o reenvio funciona depois da migração.
    async function criarTokenVerificacao(clienteId, client = pool) {
        const token = crypto.randomBytes(32).toString('hex');
        try {
            await client.query('SAVEPOINT verificacao_email');
            try {
                await client.query(
                    `UPDATE email_verification_tokens
                     SET used_at = NOW()
                     WHERE customer_id = $1
                       AND used_at IS NULL`,
                    [clienteId]
                );
                await client.query(
                    `INSERT INTO email_verification_tokens
                        (customer_id, token_hash, expires_at)
                     VALUES ($1, $2, $3)`,
                    [
                        clienteId,
                        gerarHashToken(token),
                        new Date(Date.now() + DURACAO_TOKEN_VERIFICACAO)
                    ]
                );
                await client.query('RELEASE SAVEPOINT verificacao_email');
            } catch (erro) {
                await client.query(
                    'ROLLBACK TO SAVEPOINT verificacao_email'
                );
                await client.query('RELEASE SAVEPOINT verificacao_email');
                throw erro;
            }
            return token;
        } catch (erro) {
            console.warn(
                'Verificação de e-mail: não foi possível gerar o ' +
                `token (${erro.code || erro.message}).`
            );
            return null;
        }
    }

    // Envia o link de verificação. Devolve true só quando o envio
    // foi aceito de verdade; sem Resend configurado (ou com o
    // domínio ainda não verificado), devolve false e a resposta da
    // rota conta isso sem fingir envio.
    async function enviarLinkVerificacao(cliente, token) {
        if (!token) {
            return false;
        }
        try {
            return await enviarVerificacao({
                para: cliente.email,
                link: linkVerificacaoEmail(token)
            }) === true;
        } catch (erro) {
            console.warn(
                'Verificação de e-mail: falha ao enviar ' +
                `(${erro.name || 'erro'}).`
            );
            return false;
        }
    }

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

    // Veterinário vinculado à conta (role 'veterinario', migração
    // 016): é o que o front usa para abrir a área do veterinário.
    function veterinarioDaConta(conta) {
        if (!conta || conta.role !== 'veterinario' ||
            !conta.veterinarian_id) {
            return null;
        }
        return {
            id: String(conta.veterinarian_id),
            nome: conta.veterinario_nome ?? null,
            especialidade: conta.veterinario_especialidade ?? null,
            modalidade: conta.veterinario_modalidade ?? null,
            crmv: conta.veterinario_crmv ?? null,
            whatsapp: conta.veterinario_whatsapp ?? null,
            link_teleconsulta_padrao:
                conta.veterinario_link_padrao ?? null
        };
    }

    function limparCamposVeterinario(conta) {
        delete conta.veterinario_nome;
        delete conta.veterinario_especialidade;
        delete conta.veterinario_modalidade;
        delete conta.veterinario_crmv;
        delete conta.veterinario_whatsapp;
        delete conta.veterinario_link_padrao;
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
                customers.ativo,
                customers.email_verificado_em,
                customers.veterinarian_id,
                veterinarians.nome AS veterinario_nome,
                veterinarians.especialidade
                    AS veterinario_especialidade,
                veterinarians.modalidade AS veterinario_modalidade,
                veterinarians.crmv AS veterinario_crmv,
                veterinarians.whatsapp AS veterinario_whatsapp,
                veterinarians.link_teleconsulta_padrao
                    AS veterinario_link_padrao
             FROM customer_sessions
             INNER JOIN customers
                ON customers.id = customer_sessions.customer_id
             LEFT JOIN veterinarians
                ON veterinarians.id = customers.veterinarian_id
             WHERE customer_sessions.token_hash = $1
               AND customer_sessions.expires_at > NOW()`,
            [gerarHashToken(token)]
        );

        const conta = resultado.rows[0];

        if (!conta || conta.ativo === false) {
            return null;
        }

        // Veterinário sem vínculo não tem área: sessão inválida
        // (fail-closed; a constraint do banco também impede).
        if (conta.role === 'veterinario' &&
            !conta.veterinarian_id) {
            return null;
        }

        conta.veterinario_id = conta.veterinarian_id
            ? String(conta.veterinarian_id)
            : null;
        delete conta.veterinarian_id;
        conta.veterinario = veterinarioDaConta({
            ...conta,
            veterinarian_id: conta.veterinario_id
        });
        limparCamposVeterinario(conta);

        delete conta.ativo;
        // O front só precisa saber se o e-mail está verificado
        // (para mostrar o aviso e o botão de reenviar), não quando.
        conta.email_verificado = Boolean(conta.email_verificado_em);
        delete conta.email_verificado_em;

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
            // Resposta autenticada nunca vai para cache (nem do
            // navegador, nem de intermediário).
            res.set('Cache-Control', 'no-store');
            res.set('Pragma', 'no-cache');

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

            if (req.cliente) {
                res.set('Cache-Control', 'no-store');
                res.set('Pragma', 'no-cache');
            }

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
                    RETURNING id, full_name, email, whatsapp, role,
                              email_verificado_em`,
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
                    RETURNING id, full_name, email, whatsapp, role,
                              email_verificado_em`,
                    [nomeLimpo, cpfLimpo, emailLimpo, senhaHash, whatsappLimpo]
                );

            const cliente = resultado.rows[0];

            // Token de verificação de e-mail, na mesma transação.
            // A conta já funciona sem verificar (não travar a loja
            // enquanto o domínio do Resend não é verificado); o
            // status "não verificado" fica visível no perfil, com
            // reenvio. Contas antigas foram marcadas verificadas
            // pela migração 015.
            const tokenVerificacao = await criarTokenVerificacao(
                cliente.id, client
            );

            // Cria a sessão usando a mesma conexão
            const token = await criarSessao(cliente.id, client);

            // Confirma as duas operações no banco
            await client.query('COMMIT');
            transacaoIniciada = false;

            // Só envia o cookie depois que a transação for confirmada
            res.cookie(NOME_COOKIE, token, configuracaoCookie);
            res.set('Cache-Control', 'no-store');

            // Envia o link de verificação agora (com teto de tempo
            // no envio). Se o Resend não estiver configurado ou
            // recusar, "enviado" sai false: a resposta não finge
            // que o e-mail foi, e o front mostra o reenvio.
            const verificacaoEnviada = await enviarLinkVerificacao(
                cliente, tokenVerificacao
            );

            cliente.email_verificado =
                Boolean(cliente.email_verificado_em);
            delete cliente.email_verificado_em;

            return res.status(201).json({
                mensagem: 'Cadastro realizado com sucesso!',
                cliente,
                verificacao_email: {
                    status: cliente.email_verificado
                        ? 'verificado'
                        : 'pendente',
                    enviado: verificacaoEnviada
                }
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

            // Dado duplicado (CPF ou e-mail): a resposta é a mesma
            // nos dois casos, sem dizer qual deles já existe —
            // senão o cadastro viraria um oráculo para descobrir
            // quem tem conta na loja (anti-enumeração).
            if (erro.code === '23505') {
                return res.status(409).json({
                    mensagem: MENSAGEM_CADASTRO_DUPLICADO,
                    codigo: 'cadastro_nao_concluido'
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
                `SELECT customers.id, customers.full_name,
                        customers.email, customers.whatsapp,
                        customers.role, customers.ativo,
                        customers.password_hash,
                        customers.email_verificado_em,
                        customers.anonimizado_em,
                        customers.veterinarian_id,
                        veterinarians.nome AS veterinario_nome,
                        veterinarians.especialidade
                            AS veterinario_especialidade,
                        veterinarians.modalidade
                            AS veterinario_modalidade,
                        veterinarians.crmv AS veterinario_crmv,
                        veterinarians.whatsapp
                            AS veterinario_whatsapp,
                        veterinarians.link_teleconsulta_padrao
                            AS veterinario_link_padrao
                 FROM customers
                 LEFT JOIN veterinarians
                    ON veterinarians.id = customers.veterinarian_id
                 WHERE LOWER(customers.email) = $1`,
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

            // Conta anonimizada (exclusão LGPD) não entra mais, e
            // a resposta é a mesma de senha errada: não confirmamos
            // que a conta existiu.
            if (!cliente || !senhaCorreta || cliente.anonimizado_em) {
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

            if (cliente.role === 'veterinario' &&
                !cliente.veterinarian_id) {
                return res.status(403).json({
                    mensagem: 'Sua conta não está vinculada a ' +
                        'um veterinário. Fale com a Dengo de Pata.'
                });
            }

            const token = await criarSessao(cliente.id);
            res.cookie(NOME_COOKIE, token, configuracaoCookie);

            cliente.veterinario_id = cliente.veterinarian_id
                ? String(cliente.veterinarian_id)
                : null;
            cliente.veterinario = veterinarioDaConta(cliente);
            delete cliente.veterinarian_id;
            limparCamposVeterinario(cliente);

            delete cliente.password_hash;
            delete cliente.ativo;
            cliente.email_verificado =
                Boolean(cliente.email_verificado_em);
            delete cliente.email_verificado_em;
            delete cliente.anonimizado_em;
            res.set('Cache-Control', 'no-store');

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

    // VERIFICAR E-MAIL com o token recebido por e-mail.
    //
    // Uso único, vale por 24 horas. Não exige login (o link pode
    // abrir em outro navegador); quem prova a posse da caixa é o
    // próprio token. Token inválido, usado ou vencido responde a
    // mesma mensagem, sem dizer qual foi o caso.
    router.post(
        '/verificar-email',
        verificarOrigem,
        limitarVerificarEmail,
        async (req, res) => {
            const token = corpoToken(req.body);

            if (!token) {
                return res.status(400).json({
                    mensagem: MENSAGEM_LINK_VERIFICACAO_INVALIDO
                });
            }

            let client;
            let transacaoIniciada = false;

            try {
                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                const resultado = await client.query(
                    `SELECT id, customer_id, expires_at, used_at
                     FROM email_verification_tokens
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
                        mensagem: MENSAGEM_LINK_VERIFICACAO_INVALIDO
                    });
                }

                await client.query(
                    `UPDATE customers
                     SET email_verificado_em =
                             COALESCE(email_verificado_em, NOW())
                     WHERE id = $1`,
                    [registro.customer_id]
                );

                // Marca este token como usado e invalida qualquer
                // outro link pendente da conta.
                await client.query(
                    `UPDATE email_verification_tokens
                     SET used_at = NOW()
                     WHERE customer_id = $1
                       AND used_at IS NULL`,
                    [registro.customer_id]
                );

                await client.query('COMMIT');
                transacaoIniciada = false;

                return res.status(200).json({
                    mensagem: 'E-mail verificado com sucesso!',
                    email_verificado: true
                });

            } catch (erro) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch (erroRollback) {
                        console.error(
                            'Erro ao desfazer verificação de e-mail:',
                            erroRollback.message
                        );
                    }
                }

                console.error(
                    'Erro ao verificar e-mail:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível verificar o e-mail.'
                });

            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

    // REENVIAR O LINK DE VERIFICAÇÃO (logado).
    //
    // A conta funciona sem verificar; isto é para quem não recebeu
    // ou perdeu o link. Se já estiver verificado, responde isso sem
    // enviar nada. "enviado" só é true quando o Resend aceitou:
    // sem envio configurado, a resposta é honesta e o front avisa
    // que o e-mail ainda não pôde ser enviado.
    router.post(
        '/reenviar-verificacao-email',
        verificarOrigem,
        limitarReenviarVerificacao,
        exigirAutenticacao,
        async (req, res) => {
            try {
                if (req.cliente.email_verificado) {
                    return res.status(200).json({
                        mensagem: 'Seu e-mail já está verificado.',
                        email_verificado: true,
                        enviado: false
                    });
                }

                const token = await criarTokenVerificacao(
                    req.cliente.id
                );
                const enviado = await enviarLinkVerificacao(
                    req.cliente, token
                );

                return res.status(200).json({
                    mensagem: enviado
                        ? 'Enviamos um novo link de verificação ' +
                          'para o seu e-mail.'
                        : 'Ainda não foi possível enviar o e-mail ' +
                          'de verificação. Sua conta continua ' +
                          'funcionando; tente reenviar mais tarde.',
                    email_verificado: false,
                    enviado
                });

            } catch (erro) {
                console.error(
                    'Erro ao reenviar verificação:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível reenviar o link ' +
                        'de verificação.'
                });
            }
        }
    );

    // EXCLUIR MINHA CONTA (LGPD): anonimização com confirmação de
    // senha, só para cliente. Funcionário/dono são geridos pela
    // loja (desativação na equipe), não por aqui.
    //
    // O que acontece, numa transação:
    // - a conta é anonimizada (nome, e-mail, WhatsApp, CPF e
    //   preferências apagados; senha trocada por uma aleatória;
    //   ativo = FALSE e anonimizado_em carimbado): login e
    //   recuperação de senha deixam de funcionar e todas as
    //   sessões e tokens caem;
    // - pets são arquivados e anonimizados (sem foto, sem dados
    //   de saúde, sem nascimento/raça);
    // - pedidos aguardando confirmação são cancelados; pedidos já
    //   confirmados/em andamento mantêm o endereço só até a
    //   conclusão (necessário para entregar) e os demais pedidos
    //   têm endereço e observações apagados — itens, valores e
    //   status ficam, sem dado pessoal, pelo prazo de retenção
    //   fiscal/consumerista documentado no README;
    // - agendamentos futuros são cancelados e as observações de
    //   todos são apagadas; serviço, data e status ficam para o
    //   histórico da loja, sem dado pessoal;
    // - notificações são apagadas e a inscrição na newsletter com
    //   o mesmo e-mail é removida.
    // Pontos e movimentos financeiros não são apagados: fazem
    // parte do histórico de compras retido (sem identificar a
    // pessoa depois da anonimização).
    router.post(
        '/excluir-conta',
        verificarOrigem,
        limitarExcluirConta,
        exigirAutenticacao,
        async (req, res) => {
            if (req.cliente.role !== 'cliente') {
                return res.status(403).json({
                    mensagem: 'Contas da equipe são geridas pela ' +
                        'loja. Fale com a Dengo de Pata.'
                });
            }

            const senha = req.body && typeof req.body.senha === 'string'
                ? req.body.senha
                : '';

            if (!senha || senha.length > 72) {
                return res.status(400).json({
                    mensagem: 'Informe sua senha para confirmar a ' +
                        'exclusão da conta.'
                });
            }

            let client;
            let transacaoIniciada = false;

            try {
                const contaResultado = await pool.query(
                    `SELECT id, email, password_hash
                     FROM customers
                     WHERE id = $1`,
                    [req.cliente.id]
                );
                const conta = contaResultado.rows[0];

                const senhaCorreta = conta
                    ? await bcrypt.compare(senha, conta.password_hash)
                    : false;

                if (!conta || !senhaCorreta) {
                    return res.status(401).json({
                        mensagem: 'Senha incorreta. A conta não ' +
                            'foi excluída.'
                    });
                }

                client = await pool.connect();
                await client.query('BEGIN');
                transacaoIniciada = true;

                // Pedidos ainda não confirmados são cancelados;
                // os em andamento seguem até a conclusão.
                await client.query(
                    `UPDATE orders
                     SET status = 'cancelado', updated_at = NOW()
                     WHERE customer_id = $1
                       AND status = 'aguardando_confirmacao'`,
                    [conta.id]
                );

                // Endereço e observações saem de todos os pedidos,
                // menos dos que estão em andamento (confirmado,
                // preparando, pronto ou saiu para entrega), onde o
                // endereço ainda é necessário para concluir.
                await client.query(
                    `UPDATE orders
                     SET endereco_cep = NULL, endereco_rua = NULL,
                         endereco_numero = NULL,
                         endereco_complemento = NULL,
                         endereco_bairro = NULL,
                         endereco_cidade = NULL,
                         observacoes = NULL, updated_at = NOW()
                     WHERE customer_id = $1
                       AND status NOT IN ('confirmado', 'preparando',
                           'pronto_retirada', 'saiu_entrega')`,
                    [conta.id]
                );

                // Agendamentos futuros caem; observações de todos
                // são apagadas.
                await client.query(
                    `UPDATE appointments
                     SET status = 'cancelado', observacoes = NULL,
                         updated_at = NOW()
                     WHERE customer_id = $1
                       AND status IN ('aguardando_confirmacao',
                           'confirmado')
                       AND data_hora > NOW()`,
                    [conta.id]
                );
                await client.query(
                    `UPDATE appointments
                     SET observacoes = NULL, updated_at = NOW()
                     WHERE customer_id = $1
                       AND observacoes IS NOT NULL`,
                    [conta.id]
                );

                await client.query(
                    `UPDATE pets
                     SET nome = 'Pet', raca = NULL,
                         data_nascimento = NULL,
                         informacoes_saude = NULL, foto_url = NULL,
                         avatar_modelo = NULL, ativo = FALSE,
                         updated_at = NOW()
                     WHERE customer_id = $1`,
                    [conta.id]
                );

                await client.query(
                    `DELETE FROM notifications
                     WHERE customer_id = $1`,
                    [conta.id]
                );

                await client.query(
                    `DELETE FROM newsletter
                     WHERE LOWER(email) = $1`,
                    [conta.email.toLowerCase()]
                );

                await client.query(
                    `DELETE FROM customer_sessions
                     WHERE customer_id = $1`,
                    [conta.id]
                );
                await client.query(
                    `DELETE FROM password_reset_tokens
                     WHERE customer_id = $1`,
                    [conta.id]
                );
                await client.query(
                    `DELETE FROM email_verification_tokens
                     WHERE customer_id = $1`,
                    [conta.id]
                );

                // Senha aleatória: nem a senha antiga, nem
                // recuperação por e-mail (o e-mail vira um endereço
                // inexistente) voltam a abrir esta conta.
                const senhaAleatoria = await bcrypt.hash(
                    crypto.randomBytes(32).toString('hex'), 12
                );

                await client.query(
                    `UPDATE customers
                     SET full_name = 'Conta excluída',
                         email = $2,
                         whatsapp = '',
                         cpf = NULL,
                         cpf_hash = NULL,
                         cpf_ultimos_digitos = NULL,
                         password_hash = $3,
                         ativo = FALSE,
                         ofertas_email = FALSE,
                         ofertas_whatsapp = FALSE,
                         preferencias_comunicacao_atualizadas_em =
                             NOW(),
                         email_verificado_em = NULL,
                         anonimizado_em = NOW()
                     WHERE id = $1`,
                    [
                        conta.id,
                        `excluida+${conta.id}@anonimizado.invalid`,
                        senhaAleatoria
                    ]
                );

                await registrarAuditoriaNaTransacao(client, {
                    ator: { id: conta.id, role: 'cliente' },
                    acao: 'conta_anonimizada',
                    entidade: 'cliente',
                    entidadeId: conta.id,
                    detalhes: {}
                });

                await client.query('COMMIT');
                transacaoIniciada = false;

                res.clearCookie(NOME_COOKIE, {
                    httpOnly: true,
                    secure: emProducao,
                    sameSite: emProducao ? 'none' : 'lax',
                    path: '/'
                });
                res.set('Cache-Control', 'no-store');

                return res.status(200).json({
                    mensagem: 'Sua conta foi excluída e seus dados ' +
                        'pessoais foram anonimizados. Registros de ' +
                        'compras e atendimentos são mantidos sem ' +
                        'identificar você, pelo prazo legal ' +
                        'documentado na política de privacidade.'
                });

            } catch (erro) {
                if (client && transacaoIniciada) {
                    try {
                        await client.query('ROLLBACK');
                    } catch (erroRollback) {
                        console.error(
                            'Erro ao desfazer exclusão de conta:',
                            erroRollback.message
                        );
                    }
                }

                console.error(
                    'Erro ao excluir conta:', erro.message
                );

                return res.status(500).json({
                    mensagem: 'Não foi possível excluir a conta.'
                });

            } finally {
                if (client) {
                    client.release();
                }
            }
        }
    );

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
