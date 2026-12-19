// Área do veterinário — Dengo de Pata.
// Contrato: /api/veterinario (só role veterinario vinculado).
// Dados da API sempre via textContent/createElement.
(function () {
    'use strict';
    const API_BASE_URL =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
            ? 'http://localhost:3000'
            : window.location.hostname.endsWith('.github.io')
                ? 'https://landing-pet.onrender.com'
                : '';

    let perfil = null;
    let pacientesCache = [];
    let fichaAtual = null; // { paciente, consultas, prontuarios, receitas, arquivos }
    let petFichaId = null;

    const elementoMensagem = document.getElementById('mensagem');
    /* Mesmo padrão da Central: aviso temporário, fecha no
       botão, some sozinho e é limpo ao trocar de aba. */
    let temporizadorMensagem = null;
    function limparMensagem() {
        if (temporizadorMensagem !== null) {
            window.clearTimeout(temporizadorMensagem);
            temporizadorMensagem = null;
        }
        if (elementoMensagem) {
            elementoMensagem.hidden = true;
            elementoMensagem.replaceChildren();
        }
    }
    function mostrarMensagem(texto, tipo) {
        if (!elementoMensagem) return;
        if (temporizadorMensagem !== null) {
            window.clearTimeout(temporizadorMensagem);
            temporizadorMensagem = null;
        }
        if (!texto) { limparMensagem(); return; }
        const fechar = criar('button', 'mensagem-fechar');
        fechar.type = 'button';
        fechar.setAttribute('aria-label', 'Fechar aviso');
        fechar.innerHTML = '<svg class="icone-svg" viewBox="0 0 24 24" ' +
            'fill="none" stroke="currentColor" stroke-width="2" ' +
            'stroke-linecap="round" aria-hidden="true" ' +
            'focusable="false"><path d="M6 6l12 12"/>' +
            '<path d="M18 6L6 18"/></svg>';
        fechar.addEventListener('click', limparMensagem);
        elementoMensagem.replaceChildren(
            criar('span', 'mensagem-texto', texto), fechar);
        elementoMensagem.className = 'mensagem' + (tipo ? ' ' + tipo : '');
        elementoMensagem.hidden = false;
        temporizadorMensagem = window.setTimeout(limparMensagem, 5500);
    }
    async function chamarApi(caminho, opcoes) {
        const resposta = await fetch(API_BASE_URL + caminho, {
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            ...(opcoes || {})
        });
        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok) {
            const erro = new Error((resultado && resultado.mensagem) ||
                'Não foi possível concluir a operação. Tente novamente.');
            erro.status = resposta.status;
            throw erro;
        }
        return resultado || {};
    }
    function criar(tag, classe, texto) {
        const el = document.createElement(tag);
        if (classe) el.className = classe;
        if (texto !== undefined && texto !== null) el.textContent = texto;
        return el;
    }
    function estadoVazio(container, texto) {
        container.replaceChildren(criar('p', 'estado', texto));
    }
    function nomeExibicao(nome) {
        const minusculas = ['de', 'da', 'do', 'das', 'dos', 'e'];
        return String(nome || '').trim().split(/\s+/).filter(Boolean)
            .map((parte, i) => {
                const baixa = parte.toLocaleLowerCase('pt-BR');
                if (i > 0 && minusculas.includes(baixa)) return baixa;
                return baixa.charAt(0).toLocaleUpperCase('pt-BR') + baixa.slice(1);
            }).join(' ');
    }
    function formatarDataHora(valor) {
        if (!valor) return '';
        const data = new Date(valor);
        if (Number.isNaN(data.getTime())) return String(valor);
        return data.toLocaleString('pt-BR', {
            timeZone: 'America/Bahia', weekday: 'short', day: '2-digit',
            month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    }
    function formatarCentavos(centavos) {
        const valor = Number(centavos);
        if (!Number.isFinite(valor) || valor <= 0) return null;
        return (valor / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }
    function linkHttps(valor) {
        if (!valor || typeof valor !== 'string') return null;
        try {
            const url = new URL(valor.trim());
            return url.protocol === 'https:' ? url.href : null;
        } catch (erro) { return null; }
    }
    const ROTULOS_STATUS = {
        aguardando_confirmacao: 'Aguardando confirmação',
        confirmado: 'Confirmado', em_andamento: 'Em andamento',
        concluido: 'Concluído', cancelado: 'Cancelado', recusado: 'Recusado'
    };
    function paginaDaArea(papel) {
        if (papel === 'dono') return '../dono/dono.html';
        if (papel === 'funcionario') return '../funcionario/funcionario.html';
        if (papel === 'veterinario') return 'veterinario.html';
        return '../clube-dengo/clube-dengo.html';
    }
    function avatarPet(pet) {
        const caixa = criar('span', 'avatar-pet');
        const foto = pet && pet.foto_url;
        if (typeof foto === 'string' &&
            (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(foto) ||
             /^https:\/\//.test(foto))) {
            const img = document.createElement('img');
            img.src = foto;
            img.alt = 'Foto de ' + ((pet && pet.nome) || 'pet');
            caixa.appendChild(img);
            return caixa;
        }
        const nome = String((pet && pet.nome) || 'Pet').trim();
        caixa.textContent = nome.slice(0, 2).toLocaleUpperCase('pt-BR');
        caixa.setAttribute('aria-hidden', 'true');
        return caixa;
    }
    async function baixarArquivo(caminho, nomeSugerido) {
        const resposta = await fetch(API_BASE_URL + caminho, { credentials: 'include' });
        if (!resposta.ok) {
            const corpo = await resposta.json().catch(() => null);
            throw new Error((corpo && corpo.mensagem) || 'Não foi possível baixar o arquivo agora.');
        }
        const blob = await resposta.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = nomeSugerido || 'arquivo-clinico';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    function imprimirReceita(receita, petNome) {
        const area = document.getElementById('area-impressao');
        area.replaceChildren();
        area.appendChild(criar('h1', null, 'Receita veterinária — Dengo de Pata'));
        if (perfil) {
            area.appendChild(criar('p', null,
                nomeExibicao(perfil.nome) +
                (perfil.especialidade ? ' · ' + perfil.especialidade : '') +
                (perfil.crmv ? ' · CRMV ' + perfil.crmv : '')));
        }
        if (petNome) area.appendChild(criar('p', null, 'Paciente: ' + nomeExibicao(petNome)));
        const data = receita.created_at || receita.atualizado_em;
        if (data) area.appendChild(criar('p', null, 'Data: ' + formatarDataHora(data)));
        const lista = criar('ol', 'lista-medicamentos');
        (receita.itens || []).forEach(item => {
            const partes = [item.medicamento, item.dose, item.frequencia,
                item.duracao, item.orientacoes].filter(Boolean);
            lista.appendChild(criar('li', null, partes.join(' — ')));
        });
        area.appendChild(lista);
        if (receita.orientacoes_gerais) {
            area.appendChild(criar('p', 'detalhe-clinico',
                'Orientações gerais: ' + receita.orientacoes_gerais));
        }
        window.print();
    }

    // ---------- Navegação ----------
    const barraLateral = document.querySelector('.sidebar');
    const botaoMenu = document.getElementById('botao-menu');
    function fecharMenu() {
        if (!barraLateral.classList.contains('menu-aberto')) return;
        barraLateral.classList.remove('menu-aberto');
        botaoMenu.setAttribute('aria-expanded', 'false');
        botaoMenu.setAttribute('aria-label', 'Abrir menu da área do veterinário');
    }
    botaoMenu.addEventListener('click', () => {
        const aberto = barraLateral.classList.toggle('menu-aberto');
        botaoMenu.setAttribute('aria-expanded', String(aberto));
        botaoMenu.setAttribute('aria-label', aberto
            ? 'Fechar menu da área do veterinário'
            : 'Abrir menu da área do veterinário');
    });
    document.addEventListener('keydown', evento => {
        if (evento.key === 'Escape') fecharMenu();
    });
    function irParaSecao(chave) {
        limparMensagem();
        fecharMenu();
        document.querySelectorAll('[data-secao-alvo]').forEach(botao => {
            botao.setAttribute('aria-pressed', String(botao.dataset.secaoAlvo === chave));
        });
        document.querySelectorAll('[data-secao]').forEach(secao => {
            secao.hidden = secao.dataset.secao !== chave;
        });
        window.scrollTo({ top: 0 });
    }
    document.querySelectorAll('[data-secao-alvo]').forEach(botao => {
        botao.addEventListener('click', () => irParaSecao(botao.dataset.secaoAlvo));
    });

    async function sair() {
        try {
            await chamarApi('/api/auth/logout', { method: 'POST' });
            window.location.href = '../index.html';
        } catch (erro) { mostrarMensagem(erro.message, 'erro'); }
    }
    document.getElementById('botao-sair').addEventListener('click', sair);

    // ---------- Acesso e perfil ----------
    async function verificarAcesso() {
        let resultado;
        try {
            resultado = await chamarApi('/api/auth/me', { method: 'GET' });
        } catch (erro) {
            if (erro.status === 401) {
                window.location.href = '../index.html?sessao=nao-reconhecida';
                return false;
            }
            mostrarMensagem('Não foi possível verificar sua conta agora. Tente novamente em instantes.', 'erro');
            return false;
        }
        const usuario = resultado.cliente || {};
        const papel = usuario.role || 'cliente';
        const nomeReal = nomeExibicao(usuario.full_name || usuario.nome || '');
        document.getElementById('nome-usuario').textContent = nomeReal || usuario.email || '';
        document.getElementById('email-usuario').textContent =
            nomeReal && usuario.email ? usuario.email : '';
        const hora = new Date().getHours();
        const periodo = hora < 12 ? 'Bom dia' : (hora < 18 ? 'Boa tarde' : 'Boa noite');
        document.getElementById('saudacao').textContent =
            periodo + (nomeReal ? ', ' + nomeReal.split(/\s+/)[0] : '') + '!';
        if (papel !== 'veterinario') {
            const rotulos = { dono: 'Proprietário', funcionario: 'Funcionário', cliente: 'Cliente' };
            document.getElementById('acesso-negado').hidden = false;
            document.getElementById('acesso-negado-texto').textContent =
                'Sua conta é de ' + (rotulos[papel] || papel) +
                ' e esta área é só para o veterinário vinculado pela proprietária.';
            document.getElementById('link-area-certa').href = paginaDaArea(papel);
            return false;
        }
        document.getElementById('conteudo').hidden = false;
        return true;
    }

    async function carregarPerfil() {
        const resumo = document.getElementById('resumo-perfil');
        try {
            const resultado = await chamarApi('/api/veterinario/perfil', { method: 'GET' });
            perfil = resultado.veterinario || {};
            resumo.replaceChildren();
            const linhas = [
                ['Nome', nomeExibicao(perfil.nome)],
                ['Especialidade', perfil.especialidade],
                ['Modalidade', perfil.modalidade === 'ambos' ? 'Presencial ou teleconsulta'
                    : perfil.modalidade === 'teleconsulta' ? 'Teleconsulta' : 'Presencial'],
                ['CRMV', perfil.crmv],
                ['WhatsApp para avisos', perfil.whatsapp || 'Não cadastrado — cadastre abaixo para receber avisos de presença.'],
                ['Link padrão da teleconsulta', perfil.link_teleconsulta_padrao || 'Nenhum link padrão cadastrado.']
            ];
            linhas.forEach(([rotulo, valor]) => {
                if (!valor) return;
                const p = criar('p');
                p.append(criar('strong', null, rotulo + ': '), document.createTextNode(String(valor)));
                resumo.appendChild(p);
            });
            document.getElementById('perfil-whatsapp').value = perfil.whatsapp || '';
            document.getElementById('perfil-link-padrao').value =
                perfil.link_teleconsulta_padrao || '';
        } catch (erro) {
            estadoVazio(resumo, 'Não foi possível carregar seu perfil: ' + erro.message);
        }
    }
    document.getElementById('formulario-perfil').addEventListener('submit', async evento => {
        evento.preventDefault();
        const retorno = document.getElementById('perfil-retorno');
        retorno.textContent = '';
        const whatsapp = document.getElementById('perfil-whatsapp').value.trim();
        const link = document.getElementById('perfil-link-padrao').value.trim();
        if (link && !linkHttps(link)) {
            retorno.textContent = 'O link padrão precisa ser um endereço https válido.';
            document.getElementById('perfil-link-padrao').focus();
            return;
        }
        const botao = document.getElementById('botao-salvar-perfil');
        botao.disabled = true;
        try {
            await chamarApi('/api/veterinario/perfil', {
                method: 'PATCH',
                body: JSON.stringify({
                    whatsapp: whatsapp || null,
                    link_teleconsulta_padrao: link || null
                })
            });
            mostrarMensagem('Perfil atualizado.', 'sucesso');
            await carregarPerfil();
            carregarAgenda();
        } catch (erro) {
            retorno.textContent = 'Não foi possível salvar: ' + erro.message;
        } finally { botao.disabled = false; }
    });

    // ---------- Agenda ----------
    async function alterarStatusConsulta(consulta, status) {
        const rotulo = ROTULOS_STATUS[status] || status;
        if (!window.confirm('Marcar esta consulta como "' + rotulo + '"?')) return;
        try {
            await chamarApi('/api/veterinario/agenda/' +
                encodeURIComponent(consulta.id) + '/status', {
                method: 'PATCH', body: JSON.stringify({ status })
            });
            mostrarMensagem('Consulta atualizada para "' + rotulo + '".', 'sucesso');
            await carregarAgenda();
        } catch (erro) { mostrarMensagem(erro.message, 'erro'); }
    }
    function montarCartaoConsulta(consulta) {
        const cartao = criar('article', 'item');
        const pet = consulta.pet || {};
        const cliente = consulta.cliente || {};
        const titulo = criar('div', 'titulo-com-avatar');
        titulo.append(avatarPet(pet), criar('h4', null,
            (consulta.servico || 'Consulta veterinária') + ' — ' +
            nomeExibicao(pet.nome || 'Pet')));
        cartao.appendChild(titulo);
        const linhaStatus = criar('p');
        linhaStatus.append(
            criar('span', 'status status-' + (consulta.status || ''),
                ROTULOS_STATUS[consulta.status] || consulta.status || ''),
            document.createTextNode('  ' + formatarDataHora(consulta.data_hora)));
        cartao.appendChild(linhaStatus);
        const detalhesPet = [pet.especie, pet.raca].filter(Boolean).join(' · ');
        if (detalhesPet) cartao.appendChild(criar('p', null, 'Pet: ' + detalhesPet));
        const contato = [nomeExibicao(cliente.full_name), cliente.whatsapp, cliente.email]
            .filter(Boolean).join(' · ');
        if (contato) cartao.appendChild(criar('p', null, 'Tutor: ' + contato));
        const partes = [];
        if (consulta.modalidade_consulta) {
            partes.push('Modalidade: ' + (consulta.modalidade_consulta === 'teleconsulta'
                ? 'Teleconsulta' : 'Presencial no Shopping Barra'));
        }
        const valor = formatarCentavos(consulta.valor_consulta_centavos);
        if (valor) partes.push('Valor da consulta: ' + valor);
        if (partes.length) cartao.appendChild(criar('p', null, partes.join(' · ')));
        if (consulta.presenca_confirmada_em) {
            cartao.appendChild(criar('p', 'presenca-confirmada',
                'Presença confirmada pelo tutor em ' +
                formatarDataHora(consulta.presenca_confirmada_em) +
                (consulta.presenca_confirmada_via
                    ? ' (' + consulta.presenca_confirmada_via + ')' : '') + '.'));
        } else if (['aguardando_confirmacao', 'confirmado'].includes(consulta.status)) {
            cartao.appendChild(criar('p', 'ajuda', 'Presença ainda não confirmada pelo tutor.'));
        }
        if (consulta.lembretes_whatsapp_consentidos !== undefined) {
            cartao.appendChild(criar('p', 'ajuda', consulta.lembretes_whatsapp_consentidos
                ? 'Tutor autorizou lembretes por WhatsApp desta consulta.'
                : 'Tutor não autorizou lembretes por WhatsApp desta consulta.'));
        }
        if (consulta.observacoes) {
            cartao.appendChild(criar('p', null, 'Observações: ' + consulta.observacoes));
        }
        const ehTele = consulta.modalidade_consulta === 'teleconsulta';
        const linkEfetivo = linkHttps(consulta.link_teleconsulta_efetivo);
        if (ehTele) {
            if (linkEfetivo) {
                const p = criar('p');
                const entrar = criar('a', 'botao', 'Entrar na teleconsulta');
                entrar.href = linkEfetivo;
                entrar.target = '_blank';
                entrar.rel = 'noopener noreferrer';
                p.appendChild(entrar);
                cartao.appendChild(p);
                cartao.appendChild(criar('p', 'ajuda',
                    consulta.link_teleconsulta
                        ? 'Link próprio desta consulta.'
                        : 'Usando seu link padrão de teleconsulta.'));
            } else {
                cartao.appendChild(criar('p', 'ajuda',
                    'Teleconsulta sem link ainda: cadastre um link abaixo ou o link padrão no seu perfil, para o tutor conseguir entrar.'));
            }
            const form = criar('form', 'form-link-consulta');
            const rotulo = criar('label', null, 'Link desta teleconsulta (https)');
            const campo = document.createElement('input');
            campo.type = 'url'; campo.inputMode = 'url'; campo.maxLength = 500;
            campo.placeholder = 'https://…';
            campo.value = consulta.link_teleconsulta || '';
            campo.setAttribute('aria-label', 'Link desta teleconsulta');
            rotulo.appendChild(campo);
            const salvar = criar('button', 'botao secundario', 'Salvar link');
            salvar.type = 'submit';
            const remover = criar('button', 'botao secundario', 'Remover link');
            remover.type = 'button';
            remover.disabled = !consulta.link_teleconsulta;
            form.append(rotulo, salvar, remover);
            const salvarLink = async valorLink => {
                salvar.disabled = true; remover.disabled = true;
                try {
                    await chamarApi('/api/veterinario/agenda/' +
                        encodeURIComponent(consulta.id) + '/link-teleconsulta', {
                        method: 'PATCH',
                        body: JSON.stringify({ link_teleconsulta: valorLink })
                    });
                    mostrarMensagem(valorLink
                        ? 'Link da teleconsulta salvo.'
                        : 'Link próprio removido; vale o link padrão, se houver.', 'sucesso');
                    await carregarAgenda();
                } catch (erro) {
                    mostrarMensagem(erro.message, 'erro');
                    salvar.disabled = false; remover.disabled = !consulta.link_teleconsulta;
                }
            };
            form.addEventListener('submit', evento => {
                evento.preventDefault();
                const valorLink = campo.value.trim();
                if (!linkHttps(valorLink)) {
                    mostrarMensagem('Informe um link https válido, ou use Remover link.', 'erro');
                    campo.focus();
                    return;
                }
                salvarLink(valorLink);
            });
            remover.addEventListener('click', () => salvarLink(null));
            cartao.appendChild(form);
        }
        const acoes = criar('div', 'acoes');
        const botoes = {
            aguardando_confirmacao: [['confirmado', 'Confirmar consulta', 'botao'],
                ['cancelado', 'Cancelar consulta', 'botao perigo']],
            confirmado: [['concluido', 'Concluir consulta', 'botao'],
                ['cancelado', 'Cancelar consulta', 'botao perigo']],
            em_andamento: [['concluido', 'Concluir consulta', 'botao'],
                ['cancelado', 'Cancelar consulta', 'botao perigo']]
        }[consulta.status] || [];
        botoes.forEach(([status, texto, classe]) => {
            const botao = criar('button', classe, texto);
            botao.type = 'button';
            botao.addEventListener('click', () => alterarStatusConsulta(consulta, status));
            acoes.appendChild(botao);
        });
        if (pet.id !== undefined && pet.id !== null) {
            const ficha = criar('button', 'botao secundario', 'Abrir ficha do paciente');
            ficha.type = 'button';
            ficha.addEventListener('click', () => abrirFicha(pet.id));
            acoes.appendChild(ficha);
        }
        if (acoes.children.length) cartao.appendChild(acoes);
        return cartao;
    }
    async function carregarAgenda() {
        const lista = document.getElementById('lista-agenda');
        const parametros = new URLSearchParams();
        const status = document.getElementById('filtro-status-agenda').value;
        const de = document.getElementById('filtro-agenda-de').value;
        const ate = document.getElementById('filtro-agenda-ate').value;
        if (de && ate && de > ate) {
            estadoVazio(lista, 'Período inválido: a data inicial não pode ser depois da final.');
            return;
        }
        if (status) parametros.set('status', status);
        if (de) parametros.set('de', de);
        if (ate) parametros.set('ate', ate);
        estadoVazio(lista, 'Carregando sua agenda…');
        try {
            const resultado = await chamarApi('/api/veterinario/agenda' +
                (parametros.toString() ? '?' + parametros.toString() : ''), { method: 'GET' });
            const consultas = resultado.agendamentos || [];
            if (!consultas.length) {
                estadoVazio(lista, 'Nenhuma consulta sua encontrada para este filtro.');
            } else {
                lista.replaceChildren(...consultas.map(montarCartaoConsulta));
            }
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar sua agenda: ' + erro.message);
        }
    }
    document.getElementById('formulario-filtros-agenda')
        .addEventListener('submit', evento => { evento.preventDefault(); carregarAgenda(); });
    document.getElementById('botao-limpar-agenda').addEventListener('click', () => {
        document.getElementById('filtro-status-agenda').value = '';
        document.getElementById('filtro-agenda-de').value = '';
        document.getElementById('filtro-agenda-ate').value = '';
        carregarAgenda();
    });

    // ---------- Pacientes ----------
    function montarCartaoPaciente(paciente) {
        const cartao = criar('article', 'item');
        const tutor = paciente.tutor || paciente.cliente || {};
        const titulo = criar('div', 'titulo-com-avatar');
        titulo.append(avatarPet(paciente), criar('h4', null, nomeExibicao(paciente.nome || 'Pet')));
        cartao.appendChild(titulo);
        const detalhes = [paciente.especie, paciente.raca, paciente.sexo].filter(Boolean).join(' · ');
        if (detalhes) cartao.appendChild(criar('p', null, detalhes));
        const contato = [nomeExibicao(tutor.full_name || tutor.nome), tutor.whatsapp, tutor.email]
            .filter(Boolean).join(' · ');
        if (contato) cartao.appendChild(criar('p', null, 'Tutor: ' + contato));
        const resumo = [];
        if (paciente.total_consultas !== undefined) {
            resumo.push(paciente.total_consultas + (Number(paciente.total_consultas) === 1
                ? ' consulta com você' : ' consultas com você'));
        }
        if (paciente.ultima_consulta_em) resumo.push('Última: ' + formatarDataHora(paciente.ultima_consulta_em));
        if (paciente.proxima_consulta_em) resumo.push('Próxima: ' + formatarDataHora(paciente.proxima_consulta_em));
        if (resumo.length) cartao.appendChild(criar('p', null, resumo.join(' · ')));
        const acoes = criar('div', 'acoes');
        const abrir = criar('button', 'botao', 'Abrir ficha');
        abrir.type = 'button';
        abrir.addEventListener('click', () => abrirFicha(paciente.id));
        acoes.appendChild(abrir);
        cartao.appendChild(acoes);
        return cartao;
    }
    function renderizarPacientes() {
        const lista = document.getElementById('lista-pacientes');
        const busca = document.getElementById('busca-paciente').value
            .trim().toLocaleLowerCase('pt-BR');
        const filtrados = pacientesCache.filter(paciente => {
            if (!busca) return true;
            const tutor = paciente.tutor || paciente.cliente || {};
            return [paciente.nome, paciente.raca, tutor.full_name, tutor.nome]
                .filter(Boolean).join(' ').toLocaleLowerCase('pt-BR').includes(busca);
        });
        if (!pacientesCache.length) {
            estadoVazio(lista, 'Você ainda não tem pacientes. Quando uma consulta for agendada com você, o pet aparece aqui.');
        } else if (!filtrados.length) {
            estadoVazio(lista, 'Nenhum paciente encontrado para esta busca.');
        } else {
            lista.replaceChildren(...filtrados.map(montarCartaoPaciente));
        }
    }
    async function carregarPacientes() {
        const lista = document.getElementById('lista-pacientes');
        estadoVazio(lista, 'Carregando pacientes…');
        try {
            const resultado = await chamarApi('/api/veterinario/pacientes', { method: 'GET' });
            pacientesCache = resultado.pacientes || [];
            renderizarPacientes();
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os pacientes: ' + erro.message);
        }
    }
    document.getElementById('busca-paciente').addEventListener('input', renderizarPacientes);
    document.getElementById('botao-fechar-ficha').addEventListener('click', () => {
        document.getElementById('ficha-paciente').hidden = true;
        fichaAtual = null; petFichaId = null;
    });

    // ---------- Ficha ----------
    function preencherSelectConsultas(select, consultas, comVazio) {
        const atual = select.value;
        select.replaceChildren();
        if (comVazio) {
            const vazio = criar('option', null, 'Sem consulta vinculada');
            vazio.value = '';
            select.appendChild(vazio);
        }
        consultas.forEach(consulta => {
            const opcao = criar('option', null,
                formatarDataHora(consulta.data_hora) + ' — ' +
                (ROTULOS_STATUS[consulta.status] || consulta.status || 'consulta'));
            opcao.value = String(consulta.id);
            select.appendChild(opcao);
        });
        if ([...select.options].some(o => o.value === atual)) select.value = atual;
    }
    function linhaDetalhe(rotulo, valor) {
        if (!valor) return null;
        const p = criar('p', 'detalhe-clinico');
        p.append(criar('strong', null, rotulo + ': '), document.createTextNode(String(valor)));
        return p;
    }
    function renderizarFicha() {
        const paciente = (fichaAtual && fichaAtual.paciente) || {};
        const tutor = paciente.tutor || paciente.cliente || {};
        document.getElementById('titulo-ficha-paciente').textContent =
            'Ficha de ' + nomeExibicao(paciente.nome || 'paciente');
        document.getElementById('resumo-ficha-paciente').textContent =
            [paciente.especie, paciente.raca, paciente.sexo,
             paciente.peso_kg ? String(paciente.peso_kg).replace('.', ',') + ' kg' : null]
                .filter(Boolean).join(' · ');
        const detalhe = document.getElementById('detalhe-ficha-paciente');
        detalhe.replaceChildren();
        const titulo = criar('div', 'titulo-com-avatar');
        titulo.append(avatarPet(paciente), criar('h4', null, nomeExibicao(paciente.nome || 'Pet')));
        detalhe.appendChild(titulo);
        const contato = [nomeExibicao(tutor.full_name || tutor.nome), tutor.whatsapp, tutor.email]
            .filter(Boolean).join(' · ');
        if (contato) detalhe.appendChild(criar('p', null, 'Tutor: ' + contato));
        [linhaDetalhe('Nascimento', paciente.data_nascimento || paciente.nascimento),
         linhaDetalhe('Saúde e observações do tutor', paciente.saude || paciente.observacoes_saude)]
            .forEach(linha => { if (linha) detalhe.appendChild(linha); });

        const consultas = fichaAtual.consultas || [];
        const listaConsultas = document.getElementById('lista-consultas-ficha');
        if (!consultas.length) {
            estadoVazio(listaConsultas, 'Nenhuma consulta registrada nesta ficha.');
        } else {
            listaConsultas.replaceChildren(...consultas.map(consulta => {
                const cartao = criar('article', 'item');
                cartao.appendChild(criar('h4', null,
                    (consulta.servico || 'Consulta veterinária') + ' — ' +
                    formatarDataHora(consulta.data_hora)));
                cartao.appendChild(criar('p', null,
                    (ROTULOS_STATUS[consulta.status] || consulta.status || '') +
                    (consulta.modalidade_consulta
                        ? ' · ' + (consulta.modalidade_consulta === 'teleconsulta'
                            ? 'Teleconsulta' : 'Presencial') : '')));
                if (consulta.presenca_confirmada_em) {
                    cartao.appendChild(criar('p', 'presenca-confirmada',
                        'Presença confirmada em ' + formatarDataHora(consulta.presenca_confirmada_em) + '.'));
                }
                if (consulta.observacoes) {
                    cartao.appendChild(criar('p', null, 'Observações: ' + consulta.observacoes));
                }
                return cartao;
            }));
        }
        preencherSelectConsultas(document.getElementById('prontuario-consulta'), consultas, false);
        preencherSelectConsultas(document.getElementById('receita-consulta'), consultas, false);
        preencherSelectConsultas(document.getElementById('arquivo-consulta'), consultas, true);
        const selectProntuario = document.getElementById('arquivo-prontuario');
        selectProntuario.replaceChildren();
        const semProntuario = criar('option', null, 'Sem prontuário vinculado');
        semProntuario.value = '';
        selectProntuario.appendChild(semProntuario);
        (fichaAtual.prontuarios || []).forEach(prontuario => {
            const opcao = criar('option', null,
                'Prontuário de ' + formatarDataHora(prontuario.created_at || prontuario.atualizado_em));
            opcao.value = String(prontuario.id);
            selectProntuario.appendChild(opcao);
        });
        renderizarProntuarios();
        renderizarReceitas();
        renderizarArquivos();
    }
    async function abrirFicha(petId) {
        irParaSecao('pacientes');
        const ficha = document.getElementById('ficha-paciente');
        ficha.hidden = false;
        petFichaId = petId;
        document.getElementById('resumo-ficha-paciente').textContent = 'Carregando ficha…';
        document.getElementById('detalhe-ficha-paciente')
            .replaceChildren(criar('p', 'estado', 'Carregando ficha do paciente…'));
        ficha.scrollIntoView({ behavior: 'smooth', block: 'start' });
        try {
            fichaAtual = await chamarApi('/api/veterinario/pacientes/' +
                encodeURIComponent(petId), { method: 'GET' });
            limparFormularioProntuario();
            limparFormularioReceita();
            renderizarFicha();
        } catch (erro) {
            document.getElementById('detalhe-ficha-paciente')
                .replaceChildren(criar('p', 'estado',
                    'Não foi possível abrir esta ficha: ' + erro.message));
        }
    }
    async function recarregarFicha() {
        if (petFichaId === null) return;
        fichaAtual = await chamarApi('/api/veterinario/pacientes/' +
            encodeURIComponent(petFichaId), { method: 'GET' });
        renderizarFicha();
    }

    // Prontuário
    function renderizarProntuarios() {
        const lista = document.getElementById('lista-prontuarios');
        const prontuarios = (fichaAtual && fichaAtual.prontuarios) || [];
        if (!prontuarios.length) {
            estadoVazio(lista, 'Nenhum prontuário ainda. Crie o primeiro no formulário abaixo, ligado a uma consulta.');
            return;
        }
        lista.replaceChildren(...prontuarios.map(prontuario => {
            const cartao = criar('article', 'item');
            cartao.appendChild(criar('h4', null,
                'Prontuário de ' + formatarDataHora(prontuario.created_at)));
            if (prontuario.atualizado_em && prontuario.atualizado_em !== prontuario.created_at) {
                cartao.appendChild(criar('p', 'ajuda',
                    'Atualizado em ' + formatarDataHora(prontuario.atualizado_em) +
                    (prontuario.versao ? ' · versão ' + prontuario.versao : '') + '.'));
            }
            [['Motivo', prontuario.motivo],
             ['Observações do exame', prontuario.observacoes_exame],
             ['Diagnóstico', prontuario.diagnostico],
             ['Conduta', prontuario.conduta],
             ['Retorno recomendado', prontuario.retorno_recomendado],
             ['Observação interna (o tutor não vê)', prontuario.observacao_interna]]
                .forEach(([rotulo, valor]) => {
                    const linha = linhaDetalhe(rotulo, valor);
                    if (linha) cartao.appendChild(linha);
                });
            const acoes = criar('div', 'acoes');
            const editar = criar('button', 'botao secundario', 'Editar prontuário');
            editar.type = 'button';
            editar.addEventListener('click', () => preencherFormularioProntuario(prontuario));
            acoes.appendChild(editar);
            cartao.appendChild(acoes);
            return cartao;
        }));
    }
    function limparFormularioProntuario() {
        document.getElementById('formulario-prontuario').reset();
        document.getElementById('prontuario-id').value = '';
        document.getElementById('titulo-formulario-prontuario').textContent = 'Novo prontuário';
        document.getElementById('botao-salvar-prontuario').textContent = 'Salvar prontuário';
        document.getElementById('prontuario-retorno-mensagem').textContent = '';
        document.getElementById('prontuario-consulta').disabled = false;
        if (fichaAtual) {
            preencherSelectConsultas(document.getElementById('prontuario-consulta'),
                fichaAtual.consultas || [], false);
        }
    }
    function preencherFormularioProntuario(prontuario) {
        document.getElementById('prontuario-id').value = prontuario.id;
        document.getElementById('titulo-formulario-prontuario').textContent = 'Editar prontuário';
        document.getElementById('botao-salvar-prontuario').textContent = 'Salvar alterações';
        const select = document.getElementById('prontuario-consulta');
        if (prontuario.appointment_id !== undefined && prontuario.appointment_id !== null) {
            select.value = String(prontuario.appointment_id);
        }
        select.disabled = true;
        document.getElementById('prontuario-motivo').value = prontuario.motivo || '';
        document.getElementById('prontuario-exame').value = prontuario.observacoes_exame || '';
        document.getElementById('prontuario-diagnostico').value = prontuario.diagnostico || '';
        document.getElementById('prontuario-conduta').value = prontuario.conduta || '';
        document.getElementById('prontuario-retorno').value = prontuario.retorno_recomendado || '';
        document.getElementById('prontuario-interna').value = prontuario.observacao_interna || '';
        document.getElementById('formulario-prontuario')
            .scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('prontuario-motivo').focus();
    }
    document.getElementById('botao-cancelar-prontuario')
        .addEventListener('click', limparFormularioProntuario);
    document.getElementById('formulario-prontuario').addEventListener('submit', async evento => {
        evento.preventDefault();
        const retorno = document.getElementById('prontuario-retorno-mensagem');
        retorno.textContent = '';
        const id = document.getElementById('prontuario-id').value;
        const consultaId = document.getElementById('prontuario-consulta').value;
        if (!id && !consultaId) {
            retorno.textContent = 'Escolha a consulta deste prontuário.';
            return;
        }
        const dados = {
            motivo: document.getElementById('prontuario-motivo').value.trim() || null,
            observacoes_exame: document.getElementById('prontuario-exame').value.trim() || null,
            diagnostico: document.getElementById('prontuario-diagnostico').value.trim() || null,
            conduta: document.getElementById('prontuario-conduta').value.trim() || null,
            retorno_recomendado: document.getElementById('prontuario-retorno').value.trim() || null,
            observacao_interna: document.getElementById('prontuario-interna').value.trim() || null
        };
        const botao = document.getElementById('botao-salvar-prontuario');
        botao.disabled = true;
        try {
            if (id) {
                await chamarApi('/api/veterinario/prontuarios/' + encodeURIComponent(id),
                    { method: 'PATCH', body: JSON.stringify(dados) });
            } else {
                await chamarApi('/api/veterinario/pacientes/' +
                    encodeURIComponent(petFichaId) + '/prontuarios', {
                    method: 'POST',
                    body: JSON.stringify({ appointment_id: Number(consultaId), ...dados })
                });
            }
            mostrarMensagem(id ? 'Prontuário atualizado.' : 'Prontuário salvo. O tutor já pode ver no Clube, sem a observação interna.', 'sucesso');
            limparFormularioProntuario();
            await recarregarFicha();
        } catch (erro) {
            retorno.textContent = 'Não foi possível salvar: ' + erro.message;
        } finally { botao.disabled = false; }
    });

    // Receita
    function criarItemReceita(item) {
        const caixa = criar('div', 'item-receita');
        const campos = [
            ['medicamento', 'Medicamento *', 'Ex.: Dipirona 500 mg'],
            ['dose', 'Dose', 'Ex.: 1 comprimido'],
            ['frequencia', 'Frequência', 'Ex.: de 8 em 8 horas'],
            ['duracao', 'Duração', 'Ex.: por 5 dias'],
            ['orientacoes', 'Orientações', 'Ex.: dar após a refeição']
        ];
        campos.forEach(([nome, rotulo, exemplo]) => {
            const label = criar('label', null, rotulo);
            const input = document.createElement('input');
            input.maxLength = 500;
            input.placeholder = exemplo;
            input.dataset.campoReceita = nome;
            input.value = (item && item[nome]) || '';
            if (nome === 'medicamento') input.required = true;
            label.appendChild(input);
            caixa.appendChild(label);
        });
        const remover = criar('button', 'botao perigo', 'Remover medicamento');
        remover.type = 'button';
        remover.addEventListener('click', () => {
            const itens = document.getElementById('itens-receita');
            if (itens.children.length <= 1) {
                mostrarMensagem('A receita precisa de pelo menos um medicamento.', 'erro');
                return;
            }
            caixa.remove();
        });
        caixa.appendChild(remover);
        return caixa;
    }
    function coletarItensReceita() {
        return [...document.getElementById('itens-receita').children].map(caixa => {
            const item = {};
            caixa.querySelectorAll('[data-campo-receita]').forEach(campo => {
                item[campo.dataset.campoReceita] = campo.value.trim() || null;
            });
            return item;
        }).filter(item => item.medicamento);
    }
    document.getElementById('botao-adicionar-item-receita').addEventListener('click', () => {
        const itens = document.getElementById('itens-receita');
        if (itens.children.length >= 30) {
            mostrarMensagem('A receita pode ter no máximo 30 medicamentos.', 'erro');
            return;
        }
        itens.appendChild(criarItemReceita(null));
    });
    function renderizarReceitas() {
        const lista = document.getElementById('lista-receitas');
        const receitas = (fichaAtual && fichaAtual.receitas) || [];
        if (!receitas.length) {
            estadoVazio(lista, 'Nenhuma receita ainda. Crie a primeira no formulário abaixo.');
            return;
        }
        lista.replaceChildren(...receitas.map(receita => {
            const cartao = criar('article', 'item');
            cartao.appendChild(criar('h4', null,
                'Receita de ' + formatarDataHora(receita.created_at)));
            const medicamentos = criar('ol', 'lista-medicamentos');
            (receita.itens || []).forEach(item => {
                medicamentos.appendChild(criar('li', null,
                    [item.medicamento, item.dose, item.frequencia, item.duracao, item.orientacoes]
                        .filter(Boolean).join(' — ')));
            });
            cartao.appendChild(medicamentos);
            const orientacoes = linhaDetalhe('Orientações gerais', receita.orientacoes_gerais);
            if (orientacoes) cartao.appendChild(orientacoes);
            const acoes = criar('div', 'acoes');
            const editar = criar('button', 'botao secundario', 'Editar receita');
            editar.type = 'button';
            editar.addEventListener('click', () => preencherFormularioReceita(receita));
            const imprimir = criar('button', 'botao secundario', 'Imprimir ou baixar receita');
            imprimir.type = 'button';
            imprimir.addEventListener('click', () => imprimirReceita(receita,
                fichaAtual.paciente && fichaAtual.paciente.nome));
            acoes.append(editar, imprimir);
            cartao.appendChild(acoes);
            return cartao;
        }));
    }
    function limparFormularioReceita() {
        document.getElementById('formulario-receita').reset();
        document.getElementById('receita-id').value = '';
        document.getElementById('titulo-formulario-receita').textContent = 'Nova receita';
        document.getElementById('botao-salvar-receita').textContent = 'Salvar receita';
        document.getElementById('receita-retorno-mensagem').textContent = '';
        document.getElementById('receita-consulta').disabled = false;
        document.getElementById('itens-receita').replaceChildren(criarItemReceita(null));
        if (fichaAtual) {
            preencherSelectConsultas(document.getElementById('receita-consulta'),
                fichaAtual.consultas || [], false);
        }
    }
    function preencherFormularioReceita(receita) {
        document.getElementById('receita-id').value = receita.id;
        document.getElementById('titulo-formulario-receita').textContent = 'Editar receita';
        document.getElementById('botao-salvar-receita').textContent = 'Salvar alterações';
        const select = document.getElementById('receita-consulta');
        if (receita.appointment_id !== undefined && receita.appointment_id !== null) {
            select.value = String(receita.appointment_id);
        }
        select.disabled = true;
        document.getElementById('receita-orientacoes').value = receita.orientacoes_gerais || '';
        const itens = (receita.itens && receita.itens.length) ? receita.itens : [null];
        document.getElementById('itens-receita')
            .replaceChildren(...itens.map(item => criarItemReceita(item)));
        document.getElementById('formulario-receita')
            .scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    document.getElementById('botao-cancelar-receita')
        .addEventListener('click', limparFormularioReceita);
    document.getElementById('formulario-receita').addEventListener('submit', async evento => {
        evento.preventDefault();
        const retorno = document.getElementById('receita-retorno-mensagem');
        retorno.textContent = '';
        const id = document.getElementById('receita-id').value;
        const consultaId = document.getElementById('receita-consulta').value;
        const itens = coletarItensReceita();
        if (!itens.length) {
            retorno.textContent = 'Informe pelo menos um medicamento.';
            return;
        }
        if (itens.length > 30) {
            retorno.textContent = 'A receita pode ter no máximo 30 medicamentos.';
            return;
        }
        if (!id && !consultaId) {
            retorno.textContent = 'Escolha a consulta desta receita.';
            return;
        }
        const dados = {
            orientacoes_gerais: document.getElementById('receita-orientacoes').value.trim() || null,
            itens
        };
        const botao = document.getElementById('botao-salvar-receita');
        botao.disabled = true;
        try {
            if (id) {
                await chamarApi('/api/veterinario/receitas/' + encodeURIComponent(id),
                    { method: 'PATCH', body: JSON.stringify(dados) });
            } else {
                await chamarApi('/api/veterinario/pacientes/' +
                    encodeURIComponent(petFichaId) + '/receitas', {
                    method: 'POST',
                    body: JSON.stringify({ appointment_id: Number(consultaId), ...dados })
                });
            }
            mostrarMensagem(id ? 'Receita atualizada.' : 'Receita salva. O tutor já pode ver e imprimir no Clube.', 'sucesso');
            limparFormularioReceita();
            await recarregarFicha();
        } catch (erro) {
            retorno.textContent = 'Não foi possível salvar: ' + erro.message;
        } finally { botao.disabled = false; }
    });

    // Arquivos
    function renderizarArquivos() {
        const lista = document.getElementById('lista-arquivos');
        const arquivos = (fichaAtual && fichaAtual.arquivos) || [];
        if (!arquivos.length) {
            estadoVazio(lista, 'Nenhum arquivo ainda. Envie foto de exame ou PDF no formulário abaixo.');
            return;
        }
        lista.replaceChildren(...arquivos.map(arquivo => {
            const cartao = criar('article', 'item');
            cartao.appendChild(criar('h4', null, arquivo.titulo || arquivo.nome_original || 'Arquivo clínico'));
            const detalhes = [arquivo.nome_original, arquivo.mime_type,
                arquivo.created_at ? formatarDataHora(arquivo.created_at) : null]
                .filter(Boolean).join(' · ');
            if (detalhes) cartao.appendChild(criar('p', null, detalhes));
            const acoes = criar('div', 'acoes');
            const baixar = criar('button', 'botao secundario', 'Baixar arquivo');
            baixar.type = 'button';
            baixar.addEventListener('click', async () => {
                baixar.disabled = true;
                try {
                    await baixarArquivo('/api/veterinario/arquivos/' +
                        encodeURIComponent(arquivo.id) + '/download',
                        arquivo.nome_original || arquivo.titulo || 'arquivo-clinico');
                } catch (erro) { mostrarMensagem(erro.message, 'erro'); }
                finally { baixar.disabled = false; }
            });
            acoes.appendChild(baixar);
            cartao.appendChild(acoes);
            return cartao;
        }));
    }
    function lerArquivoBase64(arquivo) {
        return new Promise((resolve, reject) => {
            const leitor = new FileReader();
            leitor.onload = () => {
                const resultado = String(leitor.result || '');
                resolve(resultado.includes(',') ? resultado.split(',')[1] : resultado);
            };
            leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo escolhido.'));
            leitor.readAsDataURL(arquivo);
        });
    }
    document.getElementById('formulario-arquivo').addEventListener('submit', async evento => {
        evento.preventDefault();
        const retorno = document.getElementById('arquivo-retorno-mensagem');
        retorno.textContent = '';
        const titulo = document.getElementById('arquivo-titulo').value.trim();
        const campo = document.getElementById('arquivo-clinico');
        const arquivo = campo.files && campo.files[0];
        if (!titulo) { retorno.textContent = 'Informe um título para o arquivo.'; return; }
        if (!arquivo) { retorno.textContent = 'Escolha a foto ou o PDF para enviar.'; return; }
        const tipos = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
        if (!tipos.includes(arquivo.type)) {
            retorno.textContent = 'Formato não aceito: envie JPEG, PNG, WebP ou PDF.';
            return;
        }
        if (arquivo.size > 5 * 1024 * 1024) {
            retorno.textContent = 'Arquivo maior que 5 MB. Envie uma foto menor ou um PDF mais leve.';
            return;
        }
        const botao = document.getElementById('botao-enviar-arquivo');
        botao.disabled = true;
        botao.textContent = 'Enviando…';
        try {
            const dados = {
                titulo,
                nome_original: arquivo.name,
                mime_type: arquivo.type,
                conteudo_base64: await lerArquivoBase64(arquivo)
            };
            const consultaId = document.getElementById('arquivo-consulta').value;
            const prontuarioId = document.getElementById('arquivo-prontuario').value;
            if (consultaId) dados.appointment_id = Number(consultaId);
            if (prontuarioId) dados.prontuario_id = Number(prontuarioId);
            await chamarApi('/api/veterinario/pacientes/' +
                encodeURIComponent(petFichaId) + '/arquivos', {
                method: 'POST', body: JSON.stringify(dados)
            });
            mostrarMensagem('Arquivo enviado. O tutor já pode baixar no Clube.', 'sucesso');
            document.getElementById('formulario-arquivo').reset();
            await recarregarFicha();
        } catch (erro) {
            retorno.textContent = 'Não foi possível enviar: ' + erro.message;
        } finally {
            botao.disabled = false;
            botao.textContent = 'Enviar arquivo';
        }
    });

    // ---------- Alertas ----------
    function atualizarSeloAlertas(alertas) {
        const naoLidas = alertas.filter(alerta => !alerta.lida).length;
        const selo = document.getElementById('selo-alertas');
        selo.hidden = naoLidas === 0;
        selo.textContent = naoLidas > 99 ? '99+' : String(naoLidas);
    }
    async function carregarAlertas() {
        const lista = document.getElementById('lista-alertas');
        estadoVazio(lista, 'Carregando alertas…');
        try {
            const resultado = await chamarApi('/api/veterinario/alertas', { method: 'GET' });
            const alertas = resultado.alertas || [];
            atualizarSeloAlertas(alertas);
            if (!alertas.length) {
                estadoVazio(lista, 'Nenhum alerta por aqui. Quando um tutor confirmar presença, o aviso aparece nesta lista.');
                return;
            }
            lista.replaceChildren(...alertas.map(alerta => {
                const cartao = criar('article', 'item' + (alerta.lida ? '' : ' nao-lida'));
                cartao.appendChild(criar('h4', null, alerta.titulo || 'Alerta'));
                if (alerta.mensagem) cartao.appendChild(criar('p', null, alerta.mensagem));
                const quando = alerta.created_at ? formatarDataHora(alerta.created_at) : '';
                cartao.appendChild(criar('p', 'ajuda',
                    [quando, alerta.lida ? 'Lido' : 'Novo'].filter(Boolean).join(' · ')));
                if (!alerta.lida) {
                    const acoes = criar('div', 'acoes');
                    const marcar = criar('button', 'botao secundario', 'Marcar como lido');
                    marcar.type = 'button';
                    marcar.addEventListener('click', async () => {
                        marcar.disabled = true;
                        try {
                            await chamarApi('/api/veterinario/alertas/' +
                                encodeURIComponent(alerta.id) + '/lida', { method: 'PATCH' });
                            await carregarAlertas();
                        } catch (erro) {
                            mostrarMensagem(erro.message, 'erro');
                            marcar.disabled = false;
                        }
                    });
                    acoes.appendChild(marcar);
                    cartao.appendChild(acoes);
                }
                return cartao;
            }));
        } catch (erro) {
            estadoVazio(lista, 'Não foi possível carregar os alertas: ' + erro.message);
        }
    }
    document.getElementById('botao-atualizar-alertas')
        .addEventListener('click', carregarAlertas);

    // ---------- Início ----------
    limparFormularioReceita();
    (async function iniciar() {
        if (!(await verificarAcesso())) return;
        carregarPerfil();
        carregarAgenda();
        carregarPacientes();
        carregarAlertas();
    })();
})();
