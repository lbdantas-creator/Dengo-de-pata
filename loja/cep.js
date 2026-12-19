// ==========================================================
// DENGO DE PATA — CEP (PADRÃO ÚNICO)
//
// Máscara 00000-000 enquanto digita, 8 dígitos exigidos e
// envio normalizado (só dígitos) em todos os campos: checkout
// (entrega local e Correios), simulação da Central, endereço
// do funcionário e CEP de origem do envio nacional.
//
// Busca de endereço: GET /api/cep/:cep (backend) e, se a rota
// ainda não existir, o padrão já usado no site (BrasilAPI).
// A faixa de CEP da cidade não garante que o CEP exista
// (ex.: 40000-001 pode não existir), então quem decide é a
// consulta — nunca a faixa no frontend. Erros vêm com codigo
// e viram mensagem específica e amigável, nada genérico.
// ==========================================================

(function () {
    'use strict';

    const API_BASE_URL =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
            ? 'http://localhost:3000'
            : window.location.hostname.endsWith('.github.io')
                ? 'https://landing-pet.onrender.com'
                : '';

    function digitos(valor) {
        return String(valor || '').replace(/\D/g, '').slice(0, 8);
    }

    function mascara(valor) {
        const limpo = digitos(valor);
        return limpo.length > 5
            ? limpo.slice(0, 5) + '-' + limpo.slice(5)
            : limpo;
    }

    function completo(valor) {
        return digitos(valor).length === 8;
    }

    // Mensagens por codigo do backend (contexto: 'local'
    // oferece Correios; 'geral' é neutro).
    function mensagemErro(codigo, contexto) {
        switch (codigo) {
            case 'cep_incompleto':
            case 'cep_formato_invalido':
            case 'formato_invalido':
                return 'Confira o CEP: são 8 dígitos, no formato ' +
                    '00000-000.';
            case 'cep_nao_encontrado':
            case 'nao_encontrado':
                return 'Este CEP não foi encontrado. Confira os ' +
                    'números — nem todo CEP da faixa da cidade ' +
                    'existe — ou informe outro CEP.';
            case 'fora_de_salvador':
            case 'fora_salvador':
            case 'fora_da_area':
            case 'fora_area_entrega':
                return contexto === 'local'
                    ? 'Este CEP fica fora de Salvador, então a ' +
                      'entrega local não atende. Você pode usar o ' +
                      'envio nacional pelos Correios PAC/SEDEX ' +
                      'quando ativado, ou retirar no Shopping Barra.'
                    : 'Este CEP fica fora da área de entrega local ' +
                      'de Salvador.';
            case 'consulta_indisponivel':
            case 'cep_indisponivel':
                return 'Não foi possível consultar o CEP agora. ' +
                    'Confira o endereço digitado e tente de novo ' +
                    'em instantes.';
            default:
                return null;
        }
    }

    function erroComCodigo(codigo, mensagem) {
        const erro = new Error(
            mensagem || mensagemErro(codigo) ||
            'Não foi possível consultar o CEP agora.');
        erro.codigo = codigo;
        return erro;
    }

    /* Busca rua/bairro/cidade/UF do CEP. Resolve com
       { cep, rua, bairro, cidade, uf } (campos podem vir
       vazios) ou rejeita com erro.codigo específico.
       Nunca apaga nada: quem chama só preenche os campos
       de endereço, preservando número e complemento. */
    async function buscar(valor) {
        const cep = digitos(valor);
        if (cep.length !== 8) {
            throw erroComCodigo('cep_incompleto');
        }
        try {
            const resposta = await fetch(
                API_BASE_URL + '/api/cep/' + cep,
                { credentials: 'include' });
            const corpo = await resposta.json().catch(() => null);
            if (resposta.ok && corpo) {
                const dados = corpo.endereco || corpo;
                return {
                    cep,
                    rua: dados.rua || dados.logradouro ||
                        dados.street || '',
                    bairro: dados.bairro || dados.neighborhood || '',
                    cidade: dados.cidade || dados.localidade ||
                        dados.city || '',
                    uf: dados.uf || dados.estado || dados.state || ''
                };
            }
            const codigo = corpo &&
                (corpo.codigo || corpo.code);
            if (codigo) throw erroComCodigo(codigo,
                corpo.mensagem || corpo.erro);
            if (resposta.status === 404 &&
                !(corpo && (corpo.mensagem || corpo.erro))) {
                // Rota ainda sem backend: cai para o padrão
                // existente do site abaixo.
                throw erroComCodigo('sem_rota');
            }
            if (resposta.status === 404) {
                throw erroComCodigo('cep_nao_encontrado',
                    corpo && (corpo.mensagem || corpo.erro));
            }
            throw erroComCodigo('consulta_indisponivel');
        } catch (erro) {
            if (erro.codigo && erro.codigo !== 'sem_rota') throw erro;
            // Padrão existente do site (BrasilAPI), como na
            // cotação de frete.
            let resposta;
            try {
                resposta = await fetch(
                    'https://brasilapi.com.br/api/cep/v2/' + cep);
            } catch (falhaRede) {
                throw erroComCodigo('consulta_indisponivel');
            }
            if (resposta.status === 404) {
                throw erroComCodigo('cep_nao_encontrado');
            }
            if (!resposta.ok) {
                throw erroComCodigo('consulta_indisponivel');
            }
            const dados = await resposta.json().catch(() => null);
            if (!dados) throw erroComCodigo('consulta_indisponivel');
            return {
                cep,
                rua: dados.street || '',
                bairro: dados.neighborhood || '',
                cidade: dados.city || '',
                uf: dados.state || ''
            };
        }
    }

    /* Liga a máscara a um campo e, ao completar 8 dígitos,
       busca o endereço e preenche rua/bairro/cidade/UF nos
       campos informados — sem tocar em número, complemento,
       referência ou destinatário. Falha não apaga campos;
       onErro(codigo, mensagem) avisa quem chamou. */
    function ligarCampo(campo, camposEndereco, opcoes) {
        if (!campo) return;
        const opts = opcoes || {};
        let ultimoBuscado = '';
        campo.addEventListener('input', async () => {
            campo.value = mascara(campo.value);
            if (opts.aoDigitar) opts.aoDigitar(campo.value);
            const cep = digitos(campo.value);
            if (cep.length !== 8 || cep === ultimoBuscado) return;
            ultimoBuscado = cep;
            try {
                const endereco = await buscar(cep);
                if (digitos(campo.value) !== cep) return;
                const preencher = (elemento, valor) => {
                    if (elemento && valor) elemento.value = valor;
                };
                const campos = camposEndereco || {};
                preencher(campos.rua, endereco.rua);
                preencher(campos.bairro, endereco.bairro);
                preencher(campos.cidade, endereco.cidade);
                preencher(campos.uf, endereco.uf);
                if (opts.aoEncontrar) opts.aoEncontrar(endereco);
            } catch (erro) {
                if (digitos(campo.value) !== cep) return;
                ultimoBuscado = '';
                if (opts.aoErro) {
                    opts.aoErro(erro.codigo || 'consulta_indisponivel',
                        mensagemErro(erro.codigo, opts.contexto) ||
                        erro.message);
                }
            }
        });
    }

    window.DengoCep = {
        digitos,
        mascara,
        completo,
        buscar,
        mensagemErro,
        ligarCampo
    };
})();
