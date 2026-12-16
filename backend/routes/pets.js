// Rotas dos pets do cliente (Clube Dengo).
//
// Cada cliente só enxerga e altera os próprios pets. Pet de outra pessoa
// responde 404, igual a pet inexistente, para não vazar a existência de
// dados alheios. Excluir é arquivar (ativo = false): o histórico de
// agendamentos do pet continua existindo.

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { verificarOrigem } = require('../middleware/origem');
const { exigirPapel } = require('../middleware/papel');
const {
    textoObrigatorio,
    textoOpcional,
    idValido,
    corpoValido
} = require('../utils/validacao');
const { hojeEmSalvador } = require('../utils/agendamento');
const { validarDataUrlImagem } = require('../utils/imagem');

// Teto anti-abuso: pets ativos por conta. Quem tem mais animais
// que isso fala com a loja; arquivar um pet libera vaga.
const MAX_PETS_ATIVOS = 10;

const ESPECIES = ['Cachorro', 'Gato', 'Outro'];
const SEXOS = ['Macho', 'Fêmea'];

// Colunas devolvidas para o site. Nunca devolvemos o customer_id: o dono
// do pet é sempre quem está logado.
const COLUNAS_PET = `
    id, nome, especie, raca, sexo,
    TO_CHAR(data_nascimento, 'YYYY-MM-DD') AS data_nascimento,
    peso_kg, informacoes_saude, foto_url, avatar_modelo, ativo,
    created_at, updated_at
`;

// Foto do pet: o site redimensiona/comprime no navegador e envia
// como data URL de imagem. Só aceitamos esse formato (nada de URL
// externa arbitrária) e o conteúdo é conferido de verdade em
// utils/imagem.js: base64 estrito, tamanho decodificado, magic
// bytes do formato declarado e dimensões do cabeçalho. null
// remove a foto.
const FOTO_PET_MAX_CARACTERES = 400 * 1024;

// Modelos de avatar por raça, para pet sem foto: o site mostra a
// ilustração do modelo escolhido. Lista fechada, espelhada no
// frontend; foto real (foto_url) tem prioridade na exibição.
const AVATARES_PET = [
    'cao-srd', 'cao-poodle', 'cao-shih-tzu', 'cao-lhasa-apso',
    'cao-yorkshire', 'cao-maltes', 'cao-spitz-alemao', 'cao-pinscher',
    'cao-dachshund', 'cao-pug', 'cao-bulldog-frances',
    'cao-golden-retriever', 'cao-labrador', 'cao-border-collie',
    'cao-husky', 'cao-pastor-alemao',
    'gato-srd', 'gato-siames', 'gato-persa', 'gato-maine-coon',
    'gato-angora', 'gato-british-shorthair', 'gato-ragdoll',
    'gato-bengal'
];

function validarFotoPet(valor) {
    if (valor === null || valor === '') return { valor: null };
    if (typeof valor !== 'string' ||
        valor.length > FOTO_PET_MAX_CARACTERES ||
        !validarDataUrlImagem(valor).ok) {
        return {
            erro: 'A foto do pet deve ser uma imagem JPEG, PNG ou ' +
                'WebP de até cerca de 300 KB. Tente outra foto.'
        };
    }
    return { valor };
}

// Valida os campos de um pet. Com "parcial", só valida o que veio no
// corpo (edição); sem, exige os campos obrigatórios (cadastro).
// Devolve { dados } prontos para o banco ou { erro } com a mensagem.
function validarPet(corpo, { parcial = false } = {}) {
    const dados = {};

    if (!parcial || corpo.nome !== undefined) {
        const nome = textoObrigatorio(corpo.nome, 80);

        if (!nome) {
            return { erro: 'Informe o nome do pet.' };
        }

        dados.nome = nome;
    }

    if (!parcial || corpo.especie !== undefined) {
        if (!ESPECIES.includes(corpo.especie)) {
            return {
                erro: `A espécie deve ser uma destas: ${ESPECIES.join(', ')}.`
            };
        }

        dados.especie = corpo.especie;
    }

    if (corpo.raca !== undefined) {
        const raca = textoOpcional(corpo.raca, 80);

        if (!raca.ok) {
            return { erro: 'A raça informada é inválida.' };
        }

        dados.raca = raca.valor;
    }

    if (corpo.sexo !== undefined) {
        if (corpo.sexo !== null && corpo.sexo !== '' &&
            !SEXOS.includes(corpo.sexo)) {
            return { erro: `O sexo deve ser: ${SEXOS.join(' ou ')}.` };
        }

        dados.sexo = corpo.sexo || null;
    }

    if (corpo.data_nascimento !== undefined) {
        const nascimento = corpo.data_nascimento;

        if (nascimento !== null && nascimento !== '') {
            const formatoValido = typeof nascimento === 'string' &&
                /^\d{4}-\d{2}-\d{2}$/.test(nascimento) &&
                !Number.isNaN(Date.parse(`${nascimento}T12:00:00Z`));

            if (!formatoValido) {
                return { erro: 'Informe a data de nascimento como AAAA-MM-DD.' };
            }

            // Comparação de textos AAAA-MM-DD funciona como comparação de
            // datas, e "hoje" é o dia em Salvador.
            if (nascimento > hojeEmSalvador()) {
                return { erro: 'A data de nascimento não pode ser no futuro.' };
            }

            dados.data_nascimento = nascimento;
        } else {
            dados.data_nascimento = null;
        }
    }

    if (corpo.peso_kg !== undefined) {
        const peso = corpo.peso_kg;

        if (peso !== null && peso !== '') {
            const numero = typeof peso === 'string'
                ? Number(peso.replace(',', '.'))
                : peso;

            if (typeof numero !== 'number' || !Number.isFinite(numero) ||
                numero <= 0 || numero > 200) {
                return { erro: 'Informe um peso válido, em quilos.' };
            }

            dados.peso_kg = Math.round(numero * 100) / 100;
        } else {
            dados.peso_kg = null;
        }
    }

    if (corpo.foto_url !== undefined) {
        const foto = validarFotoPet(corpo.foto_url);

        if (foto.erro) {
            return { erro: foto.erro };
        }

        dados.foto_url = foto.valor;
    }

    if (corpo.avatar_modelo !== undefined) {
        if (corpo.avatar_modelo !== null && corpo.avatar_modelo !== '' &&
            !AVATARES_PET.includes(corpo.avatar_modelo)) {
            return { erro: 'Escolha um modelo de avatar válido.' };
        }

        dados.avatar_modelo = corpo.avatar_modelo || null;
    }

    if (corpo.informacoes_saude !== undefined) {
        const informacoes = textoOpcional(corpo.informacoes_saude, 1000);

        if (!informacoes.ok) {
            return { erro: 'As informações de saúde são inválidas.' };
        }

        dados.informacoes_saude = informacoes.valor;
    }

    return { dados };
}

// O PostgreSQL devolve NUMERIC como texto; para o site, peso é número.
function formatarPet(pet) {
    if (!pet) {
        return pet;
    }

    return {
        ...pet,
        peso_kg: pet.peso_kg === null || pet.peso_kg === undefined
            ? null
            : Number(pet.peso_kg)
    };
}

function criarRotasPets({ pool, exigirAutenticacao }) {
    const router = express.Router();

    // Só clientes usam estas rotas. A equipe lê os pets pela agenda.
    router.use(exigirAutenticacao, exigirPapel('cliente'));

    const limitarCadastro = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 30,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
            mensagem: 'Muitos cadastros em pouco tempo. Aguarde um pouco.'
        }
    });

    // CADASTRAR PET
    router.post('/', verificarOrigem, limitarCadastro, async (req, res) => {
        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const { dados, erro } = validarPet(req.body);

        if (erro) {
            return res.status(400).json({ mensagem: erro });
        }

        try {
            const ativos = await pool.query(
                `SELECT COUNT(*)::int AS total FROM pets
                 WHERE customer_id = $1 AND ativo = TRUE`,
                [req.cliente.id]
            );

            if (Number(ativos.rows[0].total) >= MAX_PETS_ATIVOS) {
                return res.status(409).json({
                    mensagem: `Você já tem ${MAX_PETS_ATIVOS} pets ` +
                        'ativos cadastrados, que é o limite por ' +
                        'conta. Arquive um pet ou fale com a ' +
                        'Dengo de Pata.'
                });
            }

            const resultado = await pool.query(
                `INSERT INTO pets
                    (customer_id, nome, especie, raca, sexo,
                     data_nascimento, peso_kg, informacoes_saude, foto_url,
                     avatar_modelo)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 RETURNING ${COLUNAS_PET}`,
                [
                    req.cliente.id,
                    dados.nome,
                    dados.especie,
                    dados.raca ?? null,
                    dados.sexo ?? null,
                    dados.data_nascimento ?? null,
                    dados.peso_kg ?? null,
                    dados.informacoes_saude ?? null,
                    dados.foto_url ?? null,
                    dados.avatar_modelo ?? null
                ]
            );

            return res.status(201).json({
                mensagem: 'Pet cadastrado com sucesso!',
                pet: formatarPet(resultado.rows[0])
            });

        } catch (erroBanco) {
            console.error('Erro ao cadastrar pet:', erroBanco.message);

            return res.status(500).json({
                mensagem: 'Não foi possível cadastrar o pet.'
            });
        }
    });

    // LISTAR OS MEUS PETS (arquivados só se pedir)
    router.get('/', async (req, res) => {
        const incluirArquivados = req.query.incluir_arquivados === 'true';

        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_PET}
                 FROM pets
                 WHERE customer_id = $1
                   AND ($2::boolean OR ativo = TRUE)
                 ORDER BY nome ASC`,
                [req.cliente.id, incluirArquivados]
            );

            return res.status(200).json({ pets: resultado.rows.map(formatarPet) });

        } catch (erro) {
            console.error('Erro ao listar pets:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível listar seus pets.'
            });
        }
    });

    // CONSULTAR UM PET MEU
    router.get('/:id', async (req, res) => {
        const id = idValido(req.params.id);

        if (!id) {
            return res.status(404).json({ mensagem: 'Pet não encontrado.' });
        }

        try {
            const resultado = await pool.query(
                `SELECT ${COLUNAS_PET}
                 FROM pets
                 WHERE id = $1 AND customer_id = $2`,
                [id, req.cliente.id]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Pet não encontrado.'
                });
            }

            return res.status(200).json({ pet: formatarPet(resultado.rows[0]) });

        } catch (erro) {
            console.error('Erro ao consultar pet:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível consultar o pet.'
            });
        }
    });

    // EDITAR UM PET MEU
    router.patch('/:id', verificarOrigem, async (req, res) => {
        const id = idValido(req.params.id);

        if (!id) {
            return res.status(404).json({ mensagem: 'Pet não encontrado.' });
        }

        if (!corpoValido(req.body)) {
            return res.status(400).json({
                mensagem: 'Os dados enviados são inválidos.'
            });
        }

        const { dados, erro } = validarPet(req.body, { parcial: true });

        if (erro) {
            return res.status(400).json({ mensagem: erro });
        }

        const campos = Object.keys(dados);

        if (campos.length === 0) {
            return res.status(400).json({
                mensagem: 'Nenhum campo para atualizar.'
            });
        }

        // Os nomes das colunas vêm da lista fixa de validarPet, nunca do
        // corpo da requisição; os valores vão parametrizados.
        const atribuicoes = campos
            .map((campo, indice) => `${campo} = $${indice + 3}`)
            .join(', ');

        try {
            const resultado = await pool.query(
                `UPDATE pets
                 SET ${atribuicoes}, updated_at = NOW()
                 WHERE id = $1 AND customer_id = $2
                 RETURNING ${COLUNAS_PET}`,
                [id, req.cliente.id, ...campos.map(campo => dados[campo])]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Pet não encontrado.'
                });
            }

            return res.status(200).json({
                mensagem: 'Pet atualizado com sucesso!',
                pet: formatarPet(resultado.rows[0])
            });

        } catch (erroBanco) {
            console.error('Erro ao editar pet:', erroBanco.message);

            return res.status(500).json({
                mensagem: 'Não foi possível atualizar o pet.'
            });
        }
    });

    // ARQUIVAR UM PET MEU (não apaga o histórico)
    router.delete('/:id', verificarOrigem, async (req, res) => {
        const id = idValido(req.params.id);

        if (!id) {
            return res.status(404).json({ mensagem: 'Pet não encontrado.' });
        }

        try {
            const resultado = await pool.query(
                `UPDATE pets
                 SET ativo = FALSE, updated_at = NOW()
                 WHERE id = $1 AND customer_id = $2
                 RETURNING ${COLUNAS_PET}`,
                [id, req.cliente.id]
            );

            if (resultado.rows.length === 0) {
                return res.status(404).json({
                    mensagem: 'Pet não encontrado.'
                });
            }

            return res.status(200).json({
                mensagem: 'Pet arquivado.',
                pet: formatarPet(resultado.rows[0])
            });

        } catch (erro) {
            console.error('Erro ao arquivar pet:', erro.message);

            return res.status(500).json({
                mensagem: 'Não foi possível arquivar o pet.'
            });
        }
    });

    return router;
}

module.exports = {
    criarRotasPets,
    ESPECIES,
    SEXOS,
    AVATARES_PET,
    MAX_PETS_ATIVOS
};
