const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

interface FetchOptions extends RequestInit {
  token?: string;
}

export const gradeVendaEstoqueConfigApi = {
  salvarCorGeral: (token: string, grupoId: number, corGeral: string) =>
    fetchApi<{ grupoId: number; corGeral: string | null }>(`/api/pcp/grade-venda-estoque/cores-gerais/${grupoId}`, {
      method: 'PUT', token, body: JSON.stringify({ corGeral }),
    }),
};

async function fetchApi<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options;

  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Erro desconhecido' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }

  return response.json();
}

// Auth
export const authApi = {
  login: (email: string, password: string) =>
    fetchApi<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: (token: string) =>
    fetchApi<{ user: User }>('/api/auth/me', { token }),

  getUsers: (token: string) =>
    fetchApi<{ users: User[] }>('/api/auth/users', { token }),

  createUser: (token: string, data: CreateUserData) =>
    fetchApi<{ user: User }>('/api/auth/users', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateUser: (token: string, id: number, data: Partial<CreateUserData>) =>
    fetchApi<{ user: User }>(`/api/auth/users/${id}`, {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteUser: (token: string, id: number) =>
    fetchApi<{ success: boolean }>(`/api/auth/users/${id}`, {
      token,
      method: 'DELETE',
    }),
};

// Vendas
// Monta a query string ?branches=1,3,4 a partir de uma lista de filiais (vazio/undefined = todas)
function branchesQuery(branchCodes?: number[]): string {
  return branchCodes && branchCodes.length > 0 ? `branches=${branchCodes.join(',')}` : '';
}

// Filtro de classificacao de produto (categoria, genero, status, linha, colecao, tecido)
export interface ProdutoFiltro {
  categoria?: string[];
  genero?: string[];
  status?: string[];
  linha?: string[];
  colecao?: string[];
  tecido?: string[];
}

function produtoFiltroQuery(filtro?: ProdutoFiltro): string {
  if (!filtro) return '';
  return Object.entries(filtro)
    .filter(([, valores]) => valores && valores.length > 0)
    .map(([chave, valores]) => `${chave}=${(valores as string[]).map(encodeURIComponent).join(',')}`)
    .join('&');
}

// Dias desmarcados dentro do intervalo (calendario do Dashboard de Vendas).
function diasExcluidosQuery(dias?: string[]): string {
  if (!dias || dias.length === 0) return '';
  return `diasExcluidos=${dias.join(',')}`;
}

function joinQuery(...parts: string[]): string {
  const filtered = parts.filter(Boolean);
  return filtered.length > 0 ? `?${filtered.join('&')}` : '';
}

export const vendasApi = {
  getClientesPeriodo: (token: string, inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<ClientesPeriodoResponse>(
      `/api/vendas/clientes/periodo/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`,
      { token }
    ),

  getPeriodo: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<VendasResponse>(
      `/api/vendas/periodo/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getDiarias: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<VendasDiariasResponse>(
      `/api/vendas/diarias/periodo/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getHorarias: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<VendasDiariasResponse>(
      `/api/vendas/horarias/periodo/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getDiaSemana: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<VendasDiariasResponse>(
      `/api/vendas/dia-semana/periodo/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getMensais: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<VendasDiariasResponse>(
      `/api/vendas/mensais/periodo/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getVendedores: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<VendedoresResponse>(
      `/api/vendedores${joinQuery(`start=${inicio}`, `end=${fim}`, branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getVendedoresLista: (soAtivos?: boolean) =>
    fetchApi<{ vendedores: { code: number; name: string }[] }>(`/api/vendedores-lista${soAtivos ? '?ativos=true' : ''}`),

  getVendedoresPorFilial: (branchCode: number, ano: number, mes: number) =>
    fetchApi<VendedoresPorFilialResponse>(
      `/api/vendedores-por-filial/${branchCode}/${ano}/${mes}`
    ),

  getTopProdutos: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<TopProdutosResponse>(
      `/api/top-produtos${joinQuery(`start=${inicio}`, `end=${fim}`, branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getComparativoAno: (inicio: string, fim: string, branchCodes?: number[], produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<ComparativoAnoResponse>(
      `/api/comparativo-ano/${inicio}/${fim}${joinQuery(branchesQuery(branchCodes), produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getProjecaoMes: (branchCode?: number, produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<ProjecaoMesResponse>(
      `/api/projecao-mes${branchCode ? `/${branchCode}` : ''}${joinQuery(produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`
    ),

  getProjecaoFiliais: (produtoFiltro?: ProdutoFiltro, diasExcluidos?: string[]) =>
    fetchApi<ProjecaoFiliaisResponse>(`/api/projecao-filiais${joinQuery(produtoFiltroQuery(produtoFiltro), diasExcluidosQuery(diasExcluidos))}`),

  getClassificacoes: () =>
    fetchApi<{ dimensoes: ClassificacaoDimensao[] }>('/api/produtos/classificacoes'),

  getHistoricoLojas: (ano: number, mes: number) =>
    fetchApi<{ lojas: HistoricoLoja[] }>(`/api/historico-lojas/${ano}/${mes}`),

  getHistoricoVendedores: (ano: number, mes: number) =>
    fetchApi<{ vendedores: HistoricoVendedor[] }>(`/api/vendedores-historico/${ano}/${mes}`),
};

// Entregas
export const entregasApi = {
  getAll: () => fetchApi<{ entregas: Entrega[] }>('/api/entregas'),
};

// Upload de arquivo (nao usa fetchApi pois FormData nao pode ter Content-Type forcado)
async function uploadFile<T>(endpoint: string, token: string, file: File): Promise<T> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${API_URL}${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Erro desconhecido' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }

  return response.json();
}

// Produtos
export interface ProdutoImagensResponse {
  productCode: number;
  images: { imageCode: number; imageName: string; imageDescription: string | null;
    typeImageCode: string | null; typeImageName: string | null; mimeType: string; base64: string }[];
}

export const produtosApi = {
  getImagens: (token: string, productCode: number, signal?: AbortSignal) =>
    fetchApi<ProdutoImagensResponse>(`/api/produtos/${productCode}/imagens`, { token, signal }),
  getCores: (token: string, tipo?: string, grupoId?: number) => {
    const params = new URLSearchParams();
    if (tipo) params.set('tipo', tipo);
    if (grupoId) params.set('grupoId', String(grupoId));
    const qs = params.toString();
    return fetchApi<{ cores: CorProduto[] }>(`/api/produtos/cores${qs ? `?${qs}` : ''}`, { token });
  },

  getImpactoAgrupamento: (token: string, tipo: string, cores: { color_code: string | null; color_name: string | null }[], excluirGrupoId?: number) =>
    fetchApi<{ impacto: ImpactoAgrupamentoItem[] }>('/api/produtos/impacto-agrupamento', {
      token,
      method: 'POST',
      body: JSON.stringify({ tipo, cores, excluirGrupoId }),
    }),
};

// Agrupamentos (configurador generico)
export const agrupamentosApi = {
  getGrupos: (token: string, tipo: string) =>
    fetchApi<{ grupos: AgrupamentoGrupo[] }>(`/api/agrupamentos?tipo=${tipo}`, { token }),

  createGrupo: (token: string, data: CreateGrupoData) =>
    fetchApi<{ grupo: AgrupamentoGrupo }>('/api/agrupamentos', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  renomearGrupo: (token: string, id: number, nome: string) =>
    fetchApi<{ grupo: AgrupamentoGrupo }>(`/api/agrupamentos/${id}`, {
      token,
      method: 'PATCH',
      body: JSON.stringify({ nome }),
    }),

  adicionarMembros: (token: string, id: number, membros: AgrupamentoMembroData[]) =>
    fetchApi<{ grupo: AgrupamentoGrupo }>(`/api/agrupamentos/${id}/membros`, {
      token,
      method: 'POST',
      body: JSON.stringify({ membros }),
    }),

  deleteGrupo: (token: string, id: number) =>
    fetchApi<{ success: boolean }>(`/api/agrupamentos/${id}`, { token, method: 'DELETE' }),

  deleteMembro: (token: string, id: number) =>
    fetchApi<{ success: boolean }>(`/api/agrupamentos/membros/${id}`, { token, method: 'DELETE' }),

  uploadCoresCsv: (token: string, file: File) =>
    uploadFile<{ cores: CorProduto[]; total_linhas: number }>('/api/agrupamentos/cores/csv', token, file),
};

// Configurador PCP (dias de giro, meses de cobertura, cobertura ideal por loja e
// codigos de preco do TOTVS; custo PCP fica fixo em producao/codigo 1).
export interface PcpRelatorioConfig {
  relatorio: string;
  giroDias: number;
  coberturaMeses: number;
  riscoCoberturaMeses: number;
  atacadoCoberturaBase: string;
  custoCode: number;
  pdvVarejoCode: number;
  pdvAtacadoCode: number;
  precoCustoBranchCode: number;
}

export interface PcpEstoqueSemGiroConfig {
  relatorio: string;
  maturacaoDias: number;
  coberturaLimiteVerde: number;
  coberturaLimiteVermelho: number;
}

export interface PcpRedistribuicaoConfig {
  relatorio: string;
  coberturaIdealMeses: number;
  maturacaoDias: number;
  estoqueMinimoPecas: number;
  lojasRemetentes: number[];
  lojasDestinatarias: number[];
}

export interface PcpCoberturaIdealItem {
  branchCode: number;
  coberturaIdealMeses: number;
}

export interface PcpCodigoOpcao {
  code: number;
  name: string;
}

export interface PcpCodigosDisponiveis {
  custos: PcpCodigoOpcao[];
  precos: PcpCodigoOpcao[];
}

export interface PcpCurvaAbcConfig {
  relatorio: string;
  giroDias: number;
  curvaALimitePercent: number;
  curvaBLimitePercent: number;
  curvaCLimitePercent: number;
}

export interface PcpMetaVisaoGeral {
  relatorio: string;
  metaCoberturaGeralMeses: number;
  metaGiroAnualizado: number;
  metaEstoqueMortoPercent: number;
  metaCoberturaBasicoMeses: number;
  metaCoberturaColecaoMeses: number;
  estoqueMortoDias: number;
}

export interface PcpCustoPrecoSyncJobProgresso {
  linhasTotal: number;
  produtosTotal: number;
  chunkIndex: number;
  totalChunks: number;
  page: number;
}

export interface PcpSugestaoProducaoConfig {
  relatorio: string;
  giroDias: number;
  coberturaMeses: number;
  coberturaAlvoMeses: number;
  corteMinimoDefault: number;
}

export interface PcpCorteMinimoSkuItem {
  sku: string;
  corteMinimo: number;
}

// Foto do preco promocional vigente (PDV ATUAL do Relatorio Base).
export interface PcpPrecosPromocionaisSyncJob {
  status: 'running' | 'done' | 'error';
  startedAt: string;
  finishedAt?: string;
  progress: { chunkIndex: number; totalChunks: number; page: number; produtosLidos: number; promocoes: number } | null;
  resultado?: { branchCode: number; produtos: number; promocoes: number; duracaoMs: number };
  erro?: string;
}

export interface PcpCustoPrecoSyncJob {
  status: 'running' | 'done' | 'error';
  startedAt: string;
  finishedAt?: string;
  progress: { custo: PcpCustoPrecoSyncJobProgresso; preco: PcpCustoPrecoSyncJobProgresso };
  resultado?: { productCodes: number; custos: { produtos: number; linhas: number }; precos: { produtos: number; linhas: number } };
  erro?: string;
}

export const pcpConfigApi = {
  getConfig: (token: string, relatorio = 'relatorio_base') =>
    fetchApi<{ config: PcpRelatorioConfig }>(`/api/pcp-config?relatorio=${relatorio}`, { token }),

  updateConfig: (token: string, data: PcpRelatorioConfig) =>
    fetchApi<{ config: PcpRelatorioConfig }>('/api/pcp-config', {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getCodigosDisponiveis: (token: string) =>
    fetchApi<PcpCodigosDisponiveis>('/api/pcp-config/codigos', { token }),

  // Dispara a sincronizacao assincrona (nao espera terminar) - retorna na hora se ja
  // tinha uma rodando. Acompanhar progresso via getStatusSincronizacaoCustosPrecos.
  sincronizarCustosPrecos: (token: string) =>
    fetchApi<{ jaEmAndamento: boolean }>('/api/pcp-config/sincronizar-custos-precos', { token, method: 'POST' }),

  getStatusSincronizacaoCustosPrecos: (token: string) =>
    fetchApi<{ job: PcpCustoPrecoSyncJob | null }>('/api/pcp-config/sincronizar-custos-precos/status', { token }),

  sincronizarPrecosPromocionais: (token: string) =>
    fetchApi<{ jaEmAndamento: boolean }>('/api/pcp-config/sincronizar-precos-promocionais', { token, method: 'POST' }),

  getStatusSincronizacaoPrecosPromocionais: (token: string) =>
    fetchApi<{ job: PcpPrecosPromocionaisSyncJob | null }>('/api/pcp-config/sincronizar-precos-promocionais/status', { token }),

  sincronizarEmProducao: (token: string) =>
    fetchApi<{ ordens: number; linhas: number }>('/api/pcp-config/sincronizar-em-producao', { token, method: 'POST' }),

  getCoberturaIdeal: (token: string, relatorio = 'relatorio_base') =>
    fetchApi<{ items: PcpCoberturaIdealItem[] }>(`/api/pcp-config/cobertura-ideal?relatorio=${relatorio}`, { token }),

  updateCoberturaIdeal: (token: string, relatorio: string, items: PcpCoberturaIdealItem[]) =>
    fetchApi<{ items: PcpCoberturaIdealItem[] }>('/api/pcp-config/cobertura-ideal', {
      token,
      method: 'PUT',
      body: JSON.stringify({ relatorio, items }),
    }),

  getMetaVisaoGeral: (token: string, relatorio = 'visao_geral') =>
    fetchApi<{ meta: PcpMetaVisaoGeral }>(`/api/pcp-config/meta-visao-geral?relatorio=${relatorio}`, { token }),

  updateMetaVisaoGeral: (token: string, data: PcpMetaVisaoGeral) =>
    fetchApi<{ meta: PcpMetaVisaoGeral }>('/api/pcp-config/meta-visao-geral', {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getCurvaAbcConfig: (token: string, relatorio = 'curva_abc') =>
    fetchApi<{ config: PcpCurvaAbcConfig }>(`/api/pcp-config/curva-abc?relatorio=${relatorio}`, { token }),

  updateCurvaAbcConfig: (token: string, data: PcpCurvaAbcConfig) =>
    fetchApi<{ config: PcpCurvaAbcConfig }>('/api/pcp-config/curva-abc', {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getEstoqueSemGiroConfig: (token: string, relatorio = 'estoque_sem_giro') =>
    fetchApi<{ config: PcpEstoqueSemGiroConfig }>(`/api/pcp-config/estoque-sem-giro?relatorio=${relatorio}`, { token }),

  updateEstoqueSemGiroConfig: (token: string, data: PcpEstoqueSemGiroConfig) =>
    fetchApi<{ config: PcpEstoqueSemGiroConfig }>('/api/pcp-config/estoque-sem-giro', {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getRedistribuicaoConfig: (token: string, relatorio = 'redistribuicao') =>
    fetchApi<{ config: PcpRedistribuicaoConfig }>(`/api/pcp-config/redistribuicao?relatorio=${relatorio}`, { token }),

  updateRedistribuicaoConfig: (token: string, data: PcpRedistribuicaoConfig) =>
    fetchApi<{ config: PcpRedistribuicaoConfig }>('/api/pcp-config/redistribuicao', {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getSugestaoProducaoConfig: (token: string, relatorio = 'sugestao_producao') =>
    fetchApi<{ config: PcpSugestaoProducaoConfig }>(`/api/pcp-config/sugestao-producao?relatorio=${relatorio}`, { token }),

  updateSugestaoProducaoConfig: (token: string, data: PcpSugestaoProducaoConfig) =>
    fetchApi<{ config: PcpSugestaoProducaoConfig }>('/api/pcp-config/sugestao-producao', {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getCorteMinimoSkus: (token: string, relatorio = 'sugestao_producao') =>
    fetchApi<{ items: PcpCorteMinimoSkuItem[] }>(`/api/pcp-config/corte-minimo-sku?relatorio=${relatorio}`, { token }),

  updateCorteMinimoSkus: (token: string, relatorio: string, items: PcpCorteMinimoSkuItem[]) =>
    fetchApi<{ items: PcpCorteMinimoSkuItem[] }>('/api/pcp-config/corte-minimo-sku', {
      token,
      method: 'PUT',
      body: JSON.stringify({ relatorio, items }),
    }),

  deleteCorteMinimoSku: (token: string, sku: string, relatorio = 'sugestao_producao') =>
    fetchApi<{ success: boolean }>(`/api/pcp-config/corte-minimo-sku/${encodeURIComponent(sku)}?relatorio=${relatorio}`, {
      token,
      method: 'DELETE',
    }),

  uploadCorteMinimoCsv: (token: string, file: File, relatorio = 'sugestao_producao') =>
    uploadFile<{ items: PcpCorteMinimoSkuItem[]; total_salvos: number; linhas_invalidas: number }>(
      `/api/pcp-config/corte-minimo-sku/upload?relatorio=${relatorio}`,
      token,
      file
    ),
};

// Meta de venda mensal por classificacao (categoria/linha/genero/colecao) - cadastrada
// no modal da tela "Acompanhamento por Linha" (PCP).
export interface PcpMetaClassificacaoItem {
  id: number;
  ano: number;
  mes: number;
  tipoClassificacao: string;
  valorClassificacao: string;
  metaValor: number;
}

export interface PcpMetaClassificacaoInput {
  tipoClassificacao: string;
  valorClassificacao: string;
  metaValor: number;
}

export const metaClassificacaoApi = {
  getMetas: (token: string, ano: number, mes: number) =>
    fetchApi<{ metas: PcpMetaClassificacaoItem[] }>(`/api/pcp-meta-classificacao?ano=${ano}&mes=${mes}`, { token }),

  salvarMetas: (token: string, ano: number, mes: number, items: PcpMetaClassificacaoInput[]) =>
    fetchApi<{ metas: PcpMetaClassificacaoItem[] }>('/api/pcp-meta-classificacao', {
      token,
      method: 'PUT',
      body: JSON.stringify({ ano, mes, items }),
    }),

  deleteMeta: (token: string, id: number) =>
    fetchApi<{ success: boolean }>(`/api/pcp-meta-classificacao/${id}`, { token, method: 'DELETE' }),

  getValores: (token: string, tipo: string) =>
    fetchApi<{ valores: string[] }>(`/api/pcp-meta-classificacao/valores/${tipo}`, { token }),
};

// Metas
export const metasApi = {
  getNiveis: () =>
    fetchApi<{ niveis: MetaNivel[] }>('/api/meta-niveis'),

  updateNiveis: (token: string, niveis: MetaNivel[]) =>
    fetchApi<{ success: boolean }>('/api/meta-niveis', {
      token,
      method: 'POST',
      body: JSON.stringify({ niveis }),
    }),

  getMetas: (ano: number, mes: number, branchCode?: number) =>
    fetchApi<{ metas: Meta[]; ano: number; mes: number }>(
      `/api/metas?ano=${ano}&mes=${mes}${branchCode ? `&branch_code=${branchCode}` : ''}`
    ),

  saveMeta: (token: string, data: MetaData) =>
    fetchApi<{ success: boolean }>('/api/metas', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteMeta: (token: string, id: number) =>
    fetchApi<{ success: boolean }>(`/api/metas/${id}`, {
      token,
      method: 'DELETE',
    }),

  distribuir: (token: string, data: DistribuicaoData) =>
    fetchApi<{ success: boolean; distribution: MetaDistribution }>('/api/metas/distribuir', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getDistribuicoes: (ano: number, mes: number) =>
    fetchApi<{ distributions: MetaDistribution[] }>(
      `/api/metas/distribuicoes?ano=${ano}&mes=${mes}`
    ),

  getComissoes: (ano: number, mes: number, branchCodes?: number[], diaInicio?: number, diaFim?: number) =>
    fetchApi<ComissoesResponse>(
      `/api/metas/comissoes${joinQuery(`ano=${ano}`, `mes=${mes}`, branchesQuery(branchCodes), diaInicio ? `dia_inicio=${diaInicio}` : '', diaFim ? `dia_fim=${diaFim}` : '')}`
    ),

  salvarDistribuicao: (token: string, data: SalvarDistribuicaoData) =>
    fetchApi<{ success: boolean; distribution: MetaDistribution }>('/api/metas/salvar-distribuicao', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// Types
export interface User {
  id: number;
  email: string;
  name: string;
  role: string;
  branchCodes: number[];
  sellerCode?: number;
  isActive?: boolean;
  moduleAccess?: string[];
}

export interface CreateUserData {
  email: string;
  password: string;
  name: string;
  role: string;
  branchCodes?: number[];
  sellerCode?: number;
  isActive?: boolean;
  moduleAccess?: string[];
}

export interface Filial {
  branch_code: number;
  branch_name: string;
  transacoes: number;
  pecas: number;
  faturamento: number;
  pa: number;
  tm: number;
}

export interface VendasResponse {
  periodo: { inicio: string; fim: string };
  filiais: Filial[];
  total: {
    faturamento: number;
    pecas: number;
    transacoes: number;
    pa: number;
    tm: number;
    clientes: number;
    pm: number;
  };
}

export interface ClienteMovimentoPeriodo {
  tipo: 'compra' | 'devolucao';
  codigo: string; nome: string; telefone: string | null; email: string | null;
  cidade: string | null; uf: string | null; branchCode: number; loja: string;
  movimentos: number; pecas: number; valor: number; ticketMedio: number | null;
  primeiroMovimento: string | null; ultimoMovimento: string | null;
}

export interface ClientesPeriodoResponse {
  periodo: { inicio: string; fim: string };
  compras: ClienteMovimentoPeriodo[];
  devolucoes: ClienteMovimentoPeriodo[];
}

export interface VendasDiariasResponse {
  periodo: { inicio: string; fim: string };
  dados: {
    data: string;
    transacoes: number;
    pecas: number;
    faturamento: number;
  }[];
}

export interface Vendedor {
  seller_code: number;
  seller_name: string;
  is_geral?: boolean;
  branch_codes: number[];
  branch_names: string[];
  transacoes: number;
  pecas: number;
  faturamento: number;
  pa: number;
  tm: number;
  meta: number;
  debito_meta: number;
  pct_meta: number;
  // null quando o filtro nao cobre um unico mes corrente - ai nao ha o que projetar
  // (a extrapolacao assume o mes em andamento). A tela mostra "-" nesse caso.
  projecao: number | null;
  pct_proj: number;
}

export interface VendedoresResponse {
  periodo: { inicio: string; fim: string };
  vendedores: Vendedor[];
}

export interface VendedorPorFilial {
  seller_code: number;
  seller_name: string;
  faturamento: number;
  // Vendedor GERAL do TOTVS (50): recebe o restante da meta da loja.
  is_geral?: boolean;
}

export interface VendedoresPorFilialResponse {
  periodo: { inicio: string; fim: string };
  vendedores: VendedorPorFilial[];
}

export interface HistoricoLoja {
  branch_code: number;
  branch_name: string;
  faturamento_3m: number;
}

export interface HistoricoVendedor {
  seller_code: number;
  seller_name: string;
  faturamento_3m: number;
}

export interface Produto {
  referencia: string;
  nome: string;
  quantidade: number;
  valor: number;
  productCode: number | null;
}

// Estoque fisico de hoje (stock_code 1) por referencia e filial aberta.
export interface EstoqueReferencias {
  filiais: { branchCode: number; label: string }[];
  porReferencia: Record<string, Record<number, number>>;
  capturadoEm: string | null;
}

export interface TopProdutosResponse {
  periodo: { inicio: string; fim: string };
  produtos: Produto[];
  estoque?: EstoqueReferencias;
}

export interface FilialComparativo {
  branch_code: number;
  branch_name: string;
  atual: {
    faturamento: number;
    pecas: number;
    transacoes: number;
    pa: number;
    tm: number;
    clientes: number;
    pm: number;
    tm_cliente: number;
    pac: number;
    pct_tt_faturamento: number;
    pct_tt_pecas: number;
  };
  ano_anterior: {
    faturamento: number;
    pecas: number;
    transacoes: number;
    pa: number;
    tm: number;
    clientes: number;
    pm: number;
    tm_cliente: number;
    pac: number;
  };
  variacao: {
    faturamento: number;
    pecas: number;
    transacoes: number;
    clientes: number;
    pm: number;
    tm: number;
    tm_cliente: number;
    pa: number;
    pac: number;
  };
  devolucoes: {
    valor: number;
    qtde: number;
    pct: number;
  };
  clientes_novos: {
    qtde: number;
    faturamento: number;
    pct: number;
  };
  meta: {
    valor: number;
    pct: number;
    meta_dia: number;
  };
}

export interface ComparativoAnoResponse {
  periodo_atual: { inicio: string; fim: string };
  periodo_anterior: { inicio: string; fim: string };
  filiais: FilialComparativo[];
  total: {
    atual: { faturamento: number; pecas: number; transacoes: number; pa: number; tm: number; clientes: number; pm: number; tm_cliente: number; pac: number };
    ano_anterior: { faturamento: number; pecas: number; transacoes: number; pa: number; tm: number; clientes: number; pm: number; tm_cliente: number; pac: number };
    variacao: {
      faturamento: { atual: number; anterior: number; diferenca: number; percentual: number };
      pecas: { atual: number; anterior: number; diferenca: number; percentual: number };
      transacoes: { atual: number; anterior: number; diferenca: number; percentual: number };
      clientes: { atual: number; anterior: number; diferenca: number; percentual: number };
      tm: { atual: number; anterior: number; diferenca: number; percentual: number };
      pa: { atual: number; anterior: number; diferenca: number; percentual: number };
      pm: { atual: number; anterior: number; diferenca: number; percentual: number };
    };
  };
}

export interface ProjecaoMesResponse {
  periodo_atual: {
    inicio: string;
    fim: string;
    dias_decorridos: number;
    dias_restantes: number;
    dias_total: number;
  };
  realizado: {
    faturamento: number;
    pecas: number;
    transacoes: number;
    tm: number;
    pa: number;
  };
  caminhada: number;
  projecao: { faturamento: number };
  falta_vender: {
    faturamento: number;
    media_diaria_necessaria: number;
  };
  variacao_vs_ano_anterior: number;
}

export interface ProjecaoFilial {
  branch_code: number;
  branch_name: string;
  realizado: number;
  caminhada: number;
  projecao: number;
  falta: number;
  ano_anterior_completo: number;
  variacao_vs_ano_anterior: number;
}

export interface ProjecaoFiliaisResponse {
  periodo: {
    inicio: string;
    fim: string;
    dias_decorridos: number;
    dias_restantes: number;
  };
  filiais: ProjecaoFilial[];
  total: {
    realizado: number;
    projecao: number;
    falta: number;
    ano_anterior_completo: number;
    variacao_vs_ano_anterior: number;
  };
}

export interface Entrega {
  title: string;
  date: string;
  modulo: string;
  body: string;
}

export interface ClassificacaoOpcao {
  valor: string;
  qtd_skus: number;
}

export interface ClassificacaoDimensao {
  chave: string;
  label: string;
  opcoes: ClassificacaoOpcao[];
}

export interface CorProduto {
  color_code: string | null;
  color_name: string | null;
  qtd_referencias: number;
  qtd_skus: number;
}

export interface ImpactoAgrupamentoItem {
  reference_code: string;
  reference_name: string | null;
  color_code: string | null;
  color_name: string | null;
  qtd_skus: number;
  ja_agrupado_em: string | null;
}

export interface AgrupamentoMembroData {
  referenceCode: string;
  colorCode: string | null;
  colorName: string | null;
}

export interface AgrupamentoMembro extends AgrupamentoMembroData {
  id: number;
  grupoId: number;
  createdAt: string;
}

export interface AgrupamentoGrupo {
  id: number;
  tipo: string;
  nome: string;
  createdAt: string;
  membros: AgrupamentoMembro[];
}

export interface CreateGrupoData {
  tipo: string;
  nome: string;
  membros: AgrupamentoMembroData[];
}

export interface MetaNivel {
  nivel_ordem: number;
  nivel_nome: string;
  nivel_cor: string;
  comissao_percentual: number;
}

export interface ComissaoCelula {
  branch_code: number;
  branch_name: string;
  faturamento: number;
  nivel_1: number;
  nivel_2: number;
  nivel_3: number;
  nivel_4: number;
  nivel_5: number;
  nivel_atingido: number;
  resultado_pct: number;
  comissao_pct: number;
  comissao_valor: number;
}

export interface VendedorComissao {
  seller_code: number;
  seller_name: string;
  filiais: number[];
  faturamento: number;
  nivel_1: number;
  nivel_2: number;
  nivel_3: number;
  nivel_4: number;
  nivel_5: number;
  nivel_atingido: number;
  resultado_pct: number;
  comissao_pct: number;
  comissao_valor: number;
  celulas: ComissaoCelula[];
}

export interface CanalComissao {
  canal: string;
  nome: string;
  faturamento: number;
  meta: number;
  pct_meta: number;
}

export interface ComissoesResponse {
  periodo: { ano: number; mes: number; dia_inicio?: number; dia_fim?: number };
  resumo: { realizado: number; meta: number; resultado_pct: number };
  canal: CanalComissao[];
  niveis: MetaNivel[];
  vendedores: VendedorComissao[];
  top3: VendedorComissao[];
}

export interface Meta {
  id: number;
  ano: number;
  mes: number;
  branch_code: number;
  seller_code: number | null;
  nivel_1: number;
  nivel_2: number;
  nivel_3: number;
  nivel_4: number;
  nivel_5: number;
  comissao_nivel_1: number | null;
  comissao_nivel_2: number | null;
  comissao_nivel_3: number | null;
  comissao_nivel_4: number | null;
  comissao_nivel_5: number | null;
}

export interface MetaData {
  ano: number;
  mes: number;
  branch_code: number;
  seller_code?: number | null;
  nivel_1: number;
  nivel_2: number;
  nivel_3: number;
  nivel_4: number;
  nivel_5: number;
  comissao_nivel_1?: number | null;
  comissao_nivel_2?: number | null;
  comissao_nivel_3?: number | null;
  comissao_nivel_4?: number | null;
  comissao_nivel_5?: number | null;
}

export interface DistribuicaoItem {
  branchCode: number;
  sellerCode?: number;
  percentage: number;
}

export interface DistribuicaoData {
  name?: string;
  ano: number;
  mes: number;
  totalValue: number;
  distributionType: 'manual' | 'igual' | 'proporcional';
  items: DistribuicaoItem[];
}

export interface ComissaoOverrideData {
  nivel1?: number | null;
  nivel2?: number | null;
  nivel3?: number | null;
  nivel4?: number | null;
  nivel5?: number | null;
}

export interface SalvarDistribuicaoVendedor {
  sellerCode: number;
  valor: number;
  comissaoOverride?: ComissaoOverrideData | null;
  isGerente?: boolean;
}

export interface SalvarDistribuicaoLoja {
  branchCode: number;
  valor: number;
  comissaoOverride?: ComissaoOverrideData | null;
  vendedores: SalvarDistribuicaoVendedor[];
  // true = a lista de vendedores acima e a lista COMPLETA e definitiva dessa loja/
  // periodo (backend apaga quem nao estiver nela); omitido/false = so upsert do que
  // veio, sem apagar ninguem (usado quando a loja foi selecionada mas a lista de
  // vendedores nunca foi carregada nessa sessao). Ver metas.service.ts.
  sincronizarVendedores?: boolean;
}

export interface SalvarDistribuicaoData {
  ano: number;
  mes: number;
  totalValue: number;
  distributionType: 'manual' | 'igual' | 'proporcional';
  lojas: SalvarDistribuicaoLoja[];
}

export interface MetaDistribution {
  id: number;
  name: string | null;
  ano: number;
  mes: number;
  totalValue: number;
  distributionType: string;
  createdAt: string;
  items: {
    id: number;
    branchCode: number;
    sellerCode: number | null;
    percentage: number;
    valorCalculado: number;
  }[];
}
