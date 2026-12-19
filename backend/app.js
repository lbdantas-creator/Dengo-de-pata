// Montagem da aplicação Express, separada da subida do servidor.
//
// Antes, o server.js criava o app e já começava a escutar a porta, o que
// impedia testar as rotas sem subir o servidor de verdade. Agora, esta
// fábrica recebe o conjunto de conexões com o banco e devolve o app pronto;
// quem escuta a porta é o server.js, e os testes podem injetar um banco
// falso.

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { origensPermitidas } = require('./config');
const { criarRotasAuth } = require('./routes/auth');
const { criarRotasNewsletter } = require('./routes/newsletter');
const { criarRotasPets } = require('./routes/pets');
const {
    criarRotasPreferenciasComunicacao
} = require('./routes/preferencias-comunicacao');
const { criarRotasAgendamentos } = require('./routes/agendamentos');
const { criarRotasProdutos } = require('./routes/produtos');
const { criarRotasAdmin } = require('./routes/admin');
const {
    criarRotasPedidos,
    criarRotasAdminPedidos
} = require('./routes/pedidos');
const {
    criarRotasEntregas,
    criarRotasAdminEntregas
} = require('./routes/entregas');
const {
    criarRotasServicos,
    criarRotasAdminServicos
} = require('./routes/servicos');
const { criarRotasPontos } = require('./routes/pontos');
const {
    criarRotasVeterinarios,
    criarRotasAdminVeterinarios
} = require('./routes/veterinarios');
const {
    criarRotasNotificacoes
} = require('./routes/notificacoes');
const {
    criarRotasVeterinario,
    criarRotasClinico,
    criarRotasAdminClinico
} = require('./routes/veterinario');
const {
    criarRotasWhatsappWebhook,
    criarRotasWhatsappPublico
} = require('./routes/whatsapp');
const {
    criarRotasLoja,
    criarRotasAdminLoja
} = require('./routes/loja');
const { criarRotasPerfil } = require('./routes/perfil');
const { criarRotasCep } = require('./routes/cep');
const { criarCotadorFrete } = require('./utils/frete-km');

// buscarJson é injetável para os testes mockarem as APIs externas do
// frete por quilômetro (BrasilAPI/OSRM); em produção vale o fetch
// global com timeout (utils/frete-km.js).
function criarApp({
    pool,
    enviarEmail,
    enviarEmailVerificacao,
    enviarEmailNewsletter,
    enviarEmailNewsletterJaInscrito,
    buscarJson,
    // WhatsApp oficial injetável nos testes (ambiente e fetch da
    // Meta falsos); em produção valem process.env e o fetch
    // global. Sem credenciais, nada é enviado de verdade e a
    // outbox registra nao_enviado_configuracao.
    whatsappEnv = process.env,
    whatsappFetch = globalThis.fetch,
    // Frete nacional (Frenet/Correios) injetável nos testes;
    // em produção valem o ambiente e o fetch global. Sem
    // token/credenciais, a cotação é indisponível honesta.
    correiosEnv = process.env,
    correiosFetch = globalThis.fetch
}) {
    // Cria a aplicação
    const app = express();

    // Informa ao Express que a aplicação está atrás de um proxy, como o do Render
    app.set('trust proxy', 1);

    // Desativa a identificação da tecnologia utilizada pelo servidor
    app.disable('x-powered-by');

    // Adiciona cabeçalhos HTTP de segurança
    app.use(helmet());

    // Permite solicitações do site oficial e dos endereços locais de desenvolvimento.
    app.use(cors({
        origin: origensPermitidas,
        credentials: true
    }));

    // Limita o tamanho dos dados JSON recebidos pelo servidor.
    // Exceções: cadastro/edição de pet aceita a foto do pet como
    // data URL e cadastro/edição de serviço na Central aceita a foto
    // do serviço do mesmo jeito (ambas validadas e limitadas na
    // rota), então só /api/pets e /api/admin/servicos têm teto
    // maior. O mesmo vale para a foto do funcionário
    // (/api/admin/equipe e /api/admin/funcionarios) e a logo da
    // loja (/api/admin/loja, migração 017); o resto da API
    // continua em 10kb.
    // Webhook do WhatsApp antes do parser JSON: a assinatura da
    // Meta é conferida sobre o corpo bruto, byte a byte.
    app.use(
        '/api/whatsapp/webhook',
        express.raw({ type: '*/*', limit: '256kb' }),
        criarRotasWhatsappWebhook({ pool, whatsappEnv })
    );

    const jsonPadrao = express.json({ limit: '10kb' });
    const jsonComFoto = express.json({ limit: '600kb' });
    // Arquivo clínico: até 5 MiB binários em base64 (~6,7 MiB).
    const jsonComArquivo = express.json({ limit: '8mb' });
    const rotaComFoto = caminho =>
        caminho === '/api/pets' || caminho.startsWith('/api/pets/') ||
        caminho === '/api/admin/servicos' ||
        caminho.startsWith('/api/admin/servicos/') ||
        caminho === '/api/admin/equipe' ||
        caminho.startsWith('/api/admin/equipe/') ||
        caminho === '/api/admin/funcionarios' ||
        caminho.startsWith('/api/admin/funcionarios/') ||
        caminho === '/api/admin/loja' ||
        caminho.startsWith('/api/admin/loja/');
    const rotaComArquivo = caminho =>
        /^\/api\/veterinario\/pacientes\/\d+\/arquivos$/
            .test(caminho);
    app.use((req, res, next) => {
        const parser = rotaComArquivo(req.path)
            ? jsonComArquivo
            : rotaComFoto(req.path) ? jsonComFoto : jsonPadrao;
        return parser(req, res, next);
    });

    // Respostas de autenticação e de áreas logadas nunca vão para
    // cache. As rotas autenticadas também marcam no-store no
    // middleware de autenticação (routes/auth.js); aqui cobrimos
    // /api/auth inteira, inclusive login/cadastro e erros.
    app.use('/api/auth', (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        res.set('Pragma', 'no-cache');
        return next();
    });

    // Endereço inicial da API, usado para verificar se o servidor está funcionando
    app.get('/', (req, res) => {
        res.send('API da Dengo de Pata funcionando!');
    });

    // Verificação de saúde: confirma que a API e o banco estão respondendo.
    // Se o banco estiver fora, responde 503 sem expor detalhes internos.
    app.get('/health', async (req, res) => {
        try {
            await pool.query('SELECT 1');

            return res.status(200).json({
                status: 'ok',
                banco: 'ok'
            });
        } catch (erro) {
            console.error('Erro na verificação de saúde:', erro.message);

            return res.status(503).json({
                status: 'erro',
                mensagem: 'Serviço indisponível no momento.'
            });
        }
    });

    // Conecta as rotas de cadastro, login e sessão. O middleware de
    // autenticação é compartilhado com as rotas protegidas: é ele que
    // descobre quem está logado e qual é o papel da conta.
    const {
        router: authRouter,
        exigirAutenticacao,
        autenticacaoOpcional
    } = criarRotasAuth({ pool, enviarEmail, enviarEmailVerificacao });
    app.use('/api/auth', authRouter);

    // Conecta a rota de cadastro na newsletter
    app.use('/api/newsletter', criarRotasNewsletter({
        pool,
        enviarEmail: enviarEmailNewsletter,
        enviarEmailJaInscrito: enviarEmailNewsletterJaInscrito
    }));

    // Pets e agendamentos do cliente (Clube Dengo)
    app.use('/api/pets', criarRotasPets({ pool, exigirAutenticacao }));

    // Preferências de comunicação do cliente (ofertas por e-mail e
    // WhatsApp; opt-in, desligadas por padrão — migração 011)
    app.use(
        '/api/preferencias-comunicacao',
        criarRotasPreferenciasComunicacao({ pool, exigirAutenticacao })
    );
    // Pontos do Clube Dengo (saldo, pendentes e histórico;
    // migrações 013/014 — ponto só soma ao concluir, antes fica
    // pendente visível)
    app.use('/api/pontos', criarRotasPontos({
        pool, exigirAutenticacao
    }));
    app.use(
        '/api/agendamentos',
        criarRotasAgendamentos({
            pool, exigirAutenticacao, whatsappEnv
        })
    );

    // Área do veterinário, ficha clínica do tutor e rotas
    // públicas do WhatsApp (confirmação pelo link, teleconsulta
    // e cron de processamento).
    app.use(
        '/api/veterinario',
        criarRotasVeterinario({ pool, exigirAutenticacao })
    );
    // A mesma ficha/linha do tempo do tutor responde em
    // /api/clinico (contrato antigo) e em /api/clube
    // (GET /api/clube/pets/:petId/prontuario e download em
    // /api/clube/arquivos/:id/download).
    const rotasClinicoTutor = criarRotasClinico({
        pool, exigirAutenticacao
    });
    app.use('/api/clinico', rotasClinicoTutor);
    app.use('/api/clube', rotasClinicoTutor);
    app.use('/api', criarRotasWhatsappPublico({
        pool, whatsappEnv, whatsappFetch
    }));

    // Notificações do cliente (área do coração): só lê e marca como
    // lida; quem gera são os eventos de agendamento e pedido.
    app.use(
        '/api/notificacoes',
        criarRotasNotificacoes({ pool, exigirAutenticacao })
    );

    // Produtos: vitrine pública e gestão pela equipe
    app.use('/api/produtos', criarRotasProdutos({
        pool,
        exigirAutenticacao,
        autenticacaoOpcional
    }));

    // Pedidos do cliente e entregas (cotação pública e configuração).
    // Um único cotador de frete por km para os dois, compartilhando o
    // cache de distâncias por CEP.
    const cotarFrete = criarCotadorFrete({ buscarJson });
    app.use('/api/pedidos', criarRotasPedidos({
        pool, exigirAutenticacao, cotarFrete, buscarJson,
        correiosEnv, correiosFetch
    }));
    app.use('/api/entregas', criarRotasEntregas({
        pool, cotarFrete, buscarJson, correiosEnv, correiosFetch
    }));

    // Consulta pública de CEP (existência, cidade e UF reais)
    app.use('/api/cep', criarRotasCep({ buscarJson }));

    // Serviços com preços por porte (vitrine pública)
    app.use('/api/servicos', criarRotasServicos({ pool }));

    // Identidade pública da loja (nome, WhatsApp e logo que a
    // dona edita na Central; migração 017)
    app.use('/api/loja', criarRotasLoja({ pool }));

    // Perfil da própria conta (corrigir o próprio nome)
    app.use('/api/perfil', criarRotasPerfil({
        pool, exigirAutenticacao
    }));

    // Veterinários ativos (vitrine pública, para o cliente escolher
    // quem atende a consulta e ver o valor de cada um)
    app.use('/api/veterinarios', criarRotasVeterinarios({ pool }));

    // Áreas do dono e do funcionário (agenda, equipe e resumo), mais os
    // pedidos, as entregas e os serviços da Central do lojista
    app.use(
        '/api/admin/pedidos',
        criarRotasAdminPedidos({ pool, exigirAutenticacao })
    );
    app.use(
        '/api/admin/entregas',
        criarRotasAdminEntregas({
            pool, exigirAutenticacao, buscarJson, correiosEnv
        })
    );
    app.use(
        '/api/admin/servicos',
        criarRotasAdminServicos({ pool, exigirAutenticacao })
    );
    app.use(
        '/api/admin/veterinarios',
        criarRotasAdminVeterinarios({ pool, exigirAutenticacao })
    );
    app.use(
        '/api/admin/loja',
        criarRotasAdminLoja({ pool, exigirAutenticacao })
    );
    app.use(
        '/api/admin',
        criarRotasAdminClinico({
            pool, exigirAutenticacao, whatsappEnv
        })
    );
    app.use('/api/admin', criarRotasAdmin({ pool, exigirAutenticacao }));

    // Qualquer endereço não previsto responde 404 em JSON
    app.use((req, res) => {
        return res.status(404).json({
            mensagem: 'Rota não encontrada.'
        });
    });

    // Tratamento central de erros, sempre respondendo em JSON.
    // Inclui o JSON malformado enviado pelo cliente, que antes caía na
    // página de erro padrão do Express.
    app.use((erro, req, res, next) => {
        if (erro.type === 'entity.parse.failed' ||
            (erro instanceof SyntaxError && erro.status === 400)) {
            return res.status(400).json({
                mensagem: 'O JSON enviado é inválido.'
            });
        }

        if (erro.type === 'entity.too.large') {
            return res.status(413).json({
                mensagem: 'Os dados enviados são muito grandes.'
            });
        }

        console.error('Erro inesperado:', erro.message);

        return res.status(500).json({
            mensagem: 'Ocorreu um erro no servidor. Tente novamente.'
        });
    });

    return app;
}

module.exports = {
    criarApp
};
