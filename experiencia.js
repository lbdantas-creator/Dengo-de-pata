/* Guia opcional: só abre por escolha do visitante e não altera dados da conta. */
(() => {
    const dialogo = document.querySelector('#guia-dengo');
    if (!dialogo || !dialogo.showModal) return;
    const passos = [
        {titulo:'Um cuidado para cada necessidade.', descricao:'Conheça os serviços, confira as orientações e consulte os valores por porte. Ao agendar, você escolhe o pet, a data e revisa a solicitação antes do envio.', alvo:'#servicos', acao:'Explorar os serviços'},
        {titulo:'Mimos e benefícios para a rotina.', descricao:'Explore a lojinha por categoria e compare o Clube Grátis e o Premium. Você pode conhecer tudo antes de criar uma conta.', alvo:'#clube-dengo', acao:'Comparar os planos'},
        {titulo:'A equipe está aqui para ajudar.', descricao:'Tire suas dúvidas nas perguntas frequentes ou fale pelo WhatsApp. A loja confirma os detalhes dos atendimentos e pedidos com você.', alvo:'#contato', acao:'Ver contato e atendimento'}
    ];
    let atual=0, origem=null;
    const titulo=dialogo.querySelector('#guia-titulo');
    const voltar=dialogo.querySelector('[data-guia-voltar]');
    const avancar=dialogo.querySelector('[data-guia-avancar]');
    const explorar=dialogo.querySelector('.guia-explorar');
    function atualizar(focar=true) {
        const p=passos[atual];
        titulo.textContent=p.titulo;
        dialogo.querySelector('#guia-descricao').textContent=p.descricao;
        dialogo.querySelector('.guia-passo').textContent=`Passo ${atual+1} de ${passos.length}`;
        const progresso=dialogo.querySelector('.guia-progresso');
        progresso.setAttribute('aria-valuenow',String(atual+1));
        progresso.querySelector('span').style.width=`${(atual+1)/passos.length*100}%`;
        voltar.disabled=atual===0;
        avancar.textContent=atual===passos.length-1?'Concluir apresentação':'Próximo →';
        explorar.href=p.alvo; explorar.textContent=p.acao+' →';
        if(focar) titulo.focus();
    }
    document.querySelectorAll('[data-abrir-guia]').forEach(b=>b.addEventListener('click',()=>{
        origem=b; atual=0; atualizar(false); dialogo.showModal(); titulo.focus();
    }));
    dialogo.querySelectorAll('[data-fechar-guia]').forEach(b=>b.addEventListener('click',()=>dialogo.close()));
    voltar.addEventListener('click',()=>{if(atual>0){atual--;atualizar();}});
    avancar.addEventListener('click',()=>{if(atual===passos.length-1)dialogo.close();else{atual++;atualizar();}});
    dialogo.addEventListener('close',()=>origem?.focus({preventScroll:true}));
    explorar.addEventListener('click',()=>dialogo.close());
    dialogo.addEventListener('click',e=>{const r=dialogo.getBoundingClientRect();if(e.target===dialogo&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialogo.close();});
    // One question open at a time keeps long FAQ answers easy to follow.
    const perguntas=[...document.querySelectorAll('#faq details')];
    perguntas.forEach(p=>p.addEventListener('toggle',()=>{if(p.open)perguntas.forEach(outro=>{if(outro!==p)outro.open=false;});}));
})();
