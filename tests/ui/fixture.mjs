/** Synthetic presentation fixture. Never used by production or as Windows/backend evidence. */
const now = 1_795_780_800_000;
const campos = {
  prompt: [{no:'6',campo:'text'}], negativo: [{no:'7',campo:'text'}],
  semente: [{no:'3',campo:'seed'}], largura: [{no:'5',campo:'width'}],
  altura: [{no:'5',campo:'height'}], quantidade: [{no:'5',campo:'batch_size'}],
  imagem: [], quadros: [], segundos: [], fps: []
};
const profiles = [
  {id:'31000000-0000-4000-8000-000000000001',nome:'Pesquisa 01',etiquetas:['Pesquisa'],plataforma:'windows',site:'https://example.com/'},
  {id:'31000000-0000-4000-8000-000000000002',nome:'Produção 02',etiquetas:['Produção'],plataforma:'windows',site:'https://example.org/'}
];
export const advancedFixture = {
  obterConfig: {
    recursosExtras:{retryLeituras:false,diarioOperacoes:false,historicoPersistente:false,categorizarFalhas:false,detectarIpsRepetidos:false,historicoTestesProxy:false,validadeProxyInformativa:false,validarAbertura:false},
    siteInicial:'https://example.com/',conferirIp:true,testarProxyAntes:false,reabrirSeCair:true,tentativasReabrir:3,
    limitadorRam:true,limiteRam:90,limparRamAuto:true,usarListaDeProxies:false,modoDistribuicao:'sequencia',tipoProxyPadrao:'http',
    miniaturas:'normal',intervaloVerificacao:10,iniciarComWindows:false,fecharTodosAoSair:true,manterAtivas:true,aberturasSimultaneas:2,
    intervaloEntreAberturasMs:1500,reorganizarAposLote:true,cookiesPadrao:'recusar',diagnosticoReproducao:true,recuperarTravamento:true,
    apagarAoSair:false,etiquetaApagarAoSair:'Testes',janelas:{ativo:true,largura:640,altura:720,colunas:3,linhas:2,ordem:'blocos-3x2',espaco:0,monitores:[]},
    repoAtualizacao:'9rw4w59zk2-boop/meu-navegador-studio'
  },
  rede:{edicao:'completa',papel:'unico',conectado:false,conectando:false,meusIps:['192.0.2.10'],meuNome:'Computador de prévia',pcs:[]},
  estado:{pausado:false,navegadores:[{slot:1,perfilId:profiles[0].id,perfilNome:profiles[0].nome,sistema:'windows',status:'ok',quedas:0,abertoEm:now,url:'https://example.com/',siteOk:true,verificadoEm:now,reproducao:'sem-video',historico:[]}],fila:0,ram:{usada:8*1024**3,total:32*1024**3,porcentagem:25},avisos:[],proxiesEsgotados:false,capacidadePorGrupo:6,totalGrupos:1,grupoVisivel:0,ciclosEmEspera:[]},
  listarPerfis:profiles,
  nomesPerfisNoPc:profiles.map(p=>p.nome),
  listarFavoritosPerfis:[{id:'favorite-preview',nome:'Pesquisa',site:'https://example.com/'}],
  cicloProgramado:null,criacoesEmMassaEmAndamento:[],
  proxies:[{id:'proxy-preview',tipo:'http',host:'192.0.2.42',porta:8080,usos:0}],
  monitores:[{id:1,nome:'Monitor principal',x:0,y:0,largura:1920,altura:1080,principal:true}],
  hardwareTodos:{este:{nome:'Computador de prévia',cpu:{nome:'CPU sintética',porcentagem:18},ram:{usadaGb:8,totalGb:32,porcentagem:25},gpu:{nome:'GPU de prévia',porcentagem:12,vramUsadaGb:2,vramTotalGb:8},quando:now},outro:null,remotos:[],papel:'unico'},
  iaStatus:{conectado:true,endereco:'http://127.0.0.1:8188',versao:'prévia',placa:'GPU de prévia',vramTotalGb:8,vramLivreGb:6,autoDesligar:true},
  iaFluxos:[
    {id:'fixture-image',nome:'Imagem de referência',tipo:'imagem',campos,padroes:{largura:1024,altura:1024},embutido:true,descricao:'Fluxo sintético de teste visual.'},
    {id:'fixture-edit',nome:'Editar imagem',tipo:'imagem',campos:{...campos,imagem:[{no:'10',campo:'image',rotulo:'Imagem de entrada'}]},padroes:{largura:1024,altura:1024}},
    {id:'fixture-video',nome:'Animar imagem',tipo:'video',campos:{...campos,imagem:[{no:'10',campo:'image',rotulo:'Imagem de entrada'}],quadros:[{no:'9',campo:'length'}],fps:[{no:'11',campo:'fps'}]},padroes:{largura:832,altura:480,fps:24}}
  ],
  iaModelos:[{arquivo:'preview-model.safetensors',pasta:'checkpoints',familia:'Modelo de prévia',uso:'Somente renderização da interface em teste.',categoria:'imagem'}],
  iaTrabalhos:[],galeria:[],promptConfig:{motor:'local',claudeChave:'',claudeModelo:''},
  obsConfig:{endereco:'127.0.0.1',porta:4455,senha:'',alertas:true},
  obsStatus:{conectado:false,erro:'OBS não conectado nesta prévia.',cenas:[],canais:[]},
  listarLivesVps:[],operacoes:[],sugestoes:[],
  logs:[{id:1,quando:now,nivel:'info',origem:'Interface',texto:'Dados sintéticos para inspeção visual. Nenhum serviço real executado.'}],
  versao:'0.4.0',estadoAtualizacao:{versaoAtual:'0.4.0',status:'em-dia'},estadoAtualizacaoOutro:null,
  testarMotor:{nuvem:true,local:true,catalogo:true,motor:true,version:'160.0.8176.0'},
  abasNavegador:[{indice:0,titulo:'Example Domain',url:'https://example.com/',ativa:true}],miniaturaGrande:null
};

/** Serializable as page.addInitScript(installAdvancedMock, advancedFixture). */
export function installAdvancedMock(fixture) {
  const data=structuredClone(fixture), events=new Map(), calls=[];
  const emit=(name,value)=>{for(const listener of events.get(name)??[])listener(structuredClone(value));};
  const bridge={
    on(name,listener){const list=events.get(name)??new Set();list.add(listener);events.set(name,list);return()=>list.delete(listener);},
    async call(name,args=[]) {
      calls.push({name,args:structuredClone(args)});
      if(name==='salvarConfig'){data.obterConfig={...data.obterConfig,...args[0]};return structuredClone(data.obterConfig);}
      if(name==='criarEmMassa'){
        if(data.creationError)throw new Error(data.creationError);
        const total=args[0].quantidade;
        emit('progresso-criacao',{feitos:0,total,criados:0,pulados:0,erros:[],estado:'executando',terminou:false});
        const result={feitos:total,total,criados:total,pulados:0,erros:[],estado:'concluido',terminou:true};
        emit('progresso-criacao',result);return result;
      }
      if(name==='pausar'||name==='retomar'){data.estado.pausado=name==='pausar';emit('estado',data.estado);return;}
      if(name==='limparAvisos'){data.estado.avisos=[];emit('estado',data.estado);return;}
      if(name==='salvarPromptConfig'){data.promptConfig={...data.promptConfig,...args[0]};return structuredClone(data.promptConfig);}
      if(name==='iaAutoDesligar'){data.iaStatus.autoDesligar=args[0];emit('ia-status',data.iaStatus);return;}
      if(name==='iaConectar'){data.iaStatus={...data.iaStatus,endereco:args[0]||data.iaStatus.endereco,conectado:true};emit('ia-status',data.iaStatus);return structuredClone(data.iaStatus);}
      if(name==='iaLigar'||name==='iaDesligar'){data.iaStatus.desligada=name==='iaDesligar'?'manual':undefined;emit('ia-status',data.iaStatus);return structuredClone(data.iaStatus);}
      if(name==='salvarProxies'){data.proxies=args[0];emit('proxies',data.proxies);return structuredClone(data.proxies);}
      if(name==='limparLogs'){data.logs=[];return;}
      if(name==='selecionarPcDestino'){data.rede.alvoAtivoId=args[0];emit('rede',data.rede);return;}
      if(name==='salvarRede'){data.rede={...data.rede,...args[0]};emit('rede',data.rede);return;}
      if(name==='procurarPcs')return [];
      if(name==='novoCodigo'){data.rede.meuCodigo='0123456789abcdef0123456789abcdef';emit('rede',data.rede);return data.rede.meuCodigo;}
      if(name==='gerarPrompt')return {prompt:'Synthetic UI fixture prompt.',motor:'Fixture'};
      if(name==='limparRam')return {antes:25,depois:25,liberado:0};
      if(Object.hasOwn(data,name))return structuredClone(data[name]);
      throw new Error(`A ação ${name} não possui simulação neste ensaio visual.`);
    }
  };
  window.desktop={...(window.desktop??{}),advanced:bridge};
  window.__advancedFixture={data,calls,emit,bridge};
}
