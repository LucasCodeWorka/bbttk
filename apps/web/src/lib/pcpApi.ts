const PCP_API_URL = process.env.NEXT_PUBLIC_PCP_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';

interface FetchOptions extends RequestInit {
  token?: string;
}

async function fetchPcpApi<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options;
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${PCP_API_URL}${endpoint}`, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Erro desconhecido' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }

  return response.json();
}

export interface PcpClassificacaoOpcao {
  valor: string;
  qtd_skus: number;
}

export interface PcpClassificacaoDimensao {
  chave: string;
  label: string;
  opcoes: PcpClassificacaoOpcao[];
}

export interface PcpLojaFiltro {
  branch_code: number;
  branch_name: string;
}

export interface EstoqueSemGiroFiltro {
  dias?: number;
  branches?: number[];
  cobertura?: '6-12' | '12-24' | '24+';
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  limit?: number | 'all';
  agruparPorCorSalva?: boolean;
}

export interface EstoqueSemGiroResumoItem {
  dias: number;
  label: string;
  sku_count: number;
  ref_count: number;
  quantidade: number;
  valor: number;
  pct_total: number;
}

export interface EstoqueSemGiroResumoLoja {
  branch_code: number;
  branch_name: string;
  sku_count: number;
  quantidade: number;
  valor: number;
  pct_quantidade: number;
}

export interface EstoqueSemGiroSku {
  sku: string;
  referencia: string;
  descricao: string;
  colecao: string | null;
  grade: string | null;
  cor: string;
  cor_de_para: string | null;
  skus_agrupados: number;
  dias_sem_giro: number;
  ultima_venda: string | null;
  lojas_total: number;
  lojas_sem_venda: number;
  quantidade: number;
  valor: number;
  cobertura_meses: number | null;
  lojas: {
    branch_code: number;
    branch_name: string;
    quantidade: number;
  }[];
}

export interface EstoqueSemGiroResponse {
  atualizado_em: string | null;
  dias_selecionado: number;
  resumo: EstoqueSemGiroResumoItem[];
  total: {
    sku_count: number;
    quantidade: number;
    valor: number;
  };
  lojas: PcpLojaFiltro[];
  resumo_lojas: EstoqueSemGiroResumoLoja[];
  top_skus: EstoqueSemGiroSku[];
}

export interface EstoqueSemGiroFiltrosResponse {
  classificacoes: PcpClassificacaoDimensao[];
  lojas: PcpLojaFiltro[];
}

export interface DashboardEstoqueFiltro {
  data: string;
  branches?: number[];
  stockCodes?: number[];
  search?: string;
  produtos?: string[];
  tipo?: string[];
  categoria?: string[];
  grupo?: string[];
  linha?: string[];
  colecao?: string[];
  genero?: string[];
  modelo?: string[];
  tecido?: string[];
  lancamento?: string[];
  status?: string[];
  motorPromocional?: string[];
  campanha?: string[];
  refresh?: boolean;
  agruparPorCorSalva?: boolean;
}

export interface DashboardEstoqueBucket {
  label: string;
  quantidade: number;
  valorCusto: number;
  skus: number;
  referencias: number;
  pctQuantidade: number;
}

export interface DashboardEstoqueSaldoTipo {
  stockCode: number;
  label: string;
  quantidade: number;
}

export interface DashboardEstoqueGrade {
  cor: string;
  tamanho: string;
  quantidade: number;
  valorCusto: number;
  valorVarejo: number;
  valorAtacado: number;
  custo: number | null;
  skus: number;
  saldos: DashboardEstoqueSaldoTipo[];
}

export interface DashboardEstoqueReferencia {
  referencia: string;
  descricao: string;
  colecao: string | null;
  linha: string | null;
  categoria: string | null;
  genero: string | null;
  status: string | null;
  quantidade: number;
  valorCusto: number;
  valorVarejo: number;
  valorAtacado: number;
  custo: number | null;
  skus: number;
  saldos: DashboardEstoqueSaldoTipo[];
  grades: DashboardEstoqueGrade[];
}

export interface DashboardEstoqueResponse {
  data: string;
  atualizadoEm: string | null;
  config: {
    precoCustoBranchCode: number;
    custoCode: number;
  };
  total: {
    quantidade: number;
    valorCusto: number;
    valorVarejo: number;
    valorAtacado: number;
    skus: number;
    referencias: number;
    filiais: number;
  };
  graficos: {
    colecao: DashboardEstoqueBucket[];
    linha: DashboardEstoqueBucket[];
    categoria: DashboardEstoqueBucket[];
    status: DashboardEstoqueBucket[];
    filial: DashboardEstoqueBucket[];
  };
  tiposSaldo: DashboardEstoqueSaldoTipo[];
  itens: DashboardEstoqueReferencia[];
  lojas: PcpLojaFiltro[];
}

export interface DashboardEstoqueFiltrosResponse {
  classificacoes: PcpClassificacaoDimensao[];
  tiposEstoque: { stockCode: number; label: string; qtd_skus: number }[];
  lojas: PcpLojaFiltro[];
}

export interface DashboardEstoqueProdutoSugestao {
  referencia: string;
  descricao: string;
  skus: number;
}

function appendList(params: URLSearchParams, key: string, values?: Array<string | number>) {
  if (values && values.length > 0) {
    params.set(key, values.join(','));
  }
}

export const pcpApi = {
  getEstoqueSemGiro: (token: string, filtro: EstoqueSemGiroFiltro = {}) => {
    const params = new URLSearchParams();
    if (filtro.dias) params.set('dias', String(filtro.dias));
    if (filtro.cobertura) params.set('cobertura', filtro.cobertura);
    if (filtro.limit) params.set('limit', String(filtro.limit));
    if (filtro.agruparPorCorSalva) params.set('agruparPorCorSalva', 'true');
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);

    const query = params.toString();
    return fetchPcpApi<EstoqueSemGiroResponse>(`/api/pcp/estoque-sem-giro${query ? `?${query}` : ''}`, { token });
  },

  getFiltrosEstoqueSemGiro: (token: string) =>
    fetchPcpApi<EstoqueSemGiroFiltrosResponse>('/api/pcp/estoque-sem-giro/filtros', { token }),

  getDashboardEstoque: (token: string, filtro: DashboardEstoqueFiltro) => {
    const params = new URLSearchParams();
    params.set('data', filtro.data);
    if (filtro.search?.trim()) params.set('search', filtro.search.trim());
    appendList(params, 'produtos', filtro.produtos);
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'stockCodes', filtro.stockCodes);
    appendList(params, 'tipo', filtro.tipo);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'grupo', filtro.grupo);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'colecao', filtro.colecao);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'modelo', filtro.modelo);
    appendList(params, 'tecido', filtro.tecido);
    appendList(params, 'lancamento', filtro.lancamento);
    appendList(params, 'status', filtro.status);
    appendList(params, 'motorPromocional', filtro.motorPromocional);
    appendList(params, 'campanha', filtro.campanha);
    if (filtro.agruparPorCorSalva) params.set('agruparPorCorSalva', 'true');
    if (filtro.refresh) params.set('refresh', '1');

    return fetchPcpApi<DashboardEstoqueResponse>(`/api/pcp/dashboard-estoque?${params.toString()}`, { token });
  },

  getFiltrosDashboardEstoque: (token: string) =>
    fetchPcpApi<DashboardEstoqueFiltrosResponse>('/api/pcp/dashboard-estoque/filtros', { token }),

  getProdutosDashboardEstoque: (token: string, search: string) => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    return fetchPcpApi<{ produtos: DashboardEstoqueProdutoSugestao[] }>(`/api/pcp/dashboard-estoque/produtos?${params.toString()}`, { token });
  },
};

// Relatorio Base
export interface RelatorioBaseFiltro {
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  branches?: number[];
  search?: string;
  dataPosicao?: string;
  incluirComparativoAnoAnterior?: boolean;
  page?: number;
  pageSize?: number;
  agruparPorCorSalva?: boolean;
  // Lista so as referencias com SKU em alerta de preco (cards da Visao Geral).
  alertaPreco?: RelatorioBaseAlertaPreco;
}

export type RelatorioBaseAlertaPreco = 'preco_custo' | 'markup_fora';

export interface RelatorioBaseColunaFilial {
  giro: number;
  est: number;
  cob: number | null;
}

// Drill-down da referencia: 1 linha por COR (o detalhamento por SKU foi removido do
// payload por consumo de memoria). coresOriginais > 1 = varias cores do TOTVS unificadas
// pelo Agrupamento de Cores nessa linha.
export interface RelatorioBaseRow {
  sku: string;
  codigo: number | null;
  referenceCode: string;
  cor: string;
  tamanho: string;
  refCorTam: string;
  descricao: string;
  descricaoCompleta: string;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  modelo: string | null;
  status: string | null;
  lancamento: string | null;
  ultimaEntrada: string | null;
  custo: number | null;
  pdvAtual: number | null;
  pdvRealVar: number | null;
  markupVar: number | null;
  pdvRealAta: number | null;
  markupAta: number | null;
  estDisponivel: null;
  emProducao: number | null;
  estPrevisto: null;
  estTt: number;
  giroTt1: number;
  giroTt3: number;
  giroTt6: number;
  branches: Record<number, RelatorioBaseColunaFilial>;
}

export interface RelatorioBaseCorRow {
  cor: string;
  refCor: string;
  coresOriginais: number;
  totalSkus: number;
  custo: number | null;
  pdvAtual: number | null;
  pdvRealVar: number | null;
  markupVar: number | null;
  pdvRealAta: number | null;
  markupAta: number | null;
  emProducao: number | null;
  estTt: number;
  giroTt1: number;
  giroTt3: number;
  giroTt6: number;
  branches: Record<number, RelatorioBaseColunaFilial>;
}

export interface RelatorioBaseReferenciaRow {
  referenceCode: string;
  referenceName: string;
  totalSkus: number;
  descricao: string;
  descricaoCompleta: string;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  modelo: string | null;
  status: string | null;
  lancamento: string | null;
  ultimaEntrada: string | null;
  custo: number | null;
  pdvAtual: number | null;
  pdvRealVar: number | null;
  markupVar: number | null;
  pdvRealAta: number | null;
  markupAta: number | null;
  emProducao: number | null;
  estTt: number;
  giroTt1: number;
  giroTt3: number;
  giroTt6: number;
  branches: Record<number, RelatorioBaseColunaFilial>;
  skus: RelatorioBaseRow[];
  cores: RelatorioBaseCorRow[];
}

export interface RelatorioBaseResponse {
  dataPosicao: string;
  producao: {
    disponivel: boolean;
    capturedAt: string | null;
    fonte: 'diario' | 'atual' | 'indisponivel';
  };
  config: {
    giroDias: number;
    coberturaMeses: number;
    atacadoCoberturaBase: string;
    coberturaLimiteVerde: number;
    coberturaLimiteVermelho: number;
  };
  kpis: {
    giroTt1: number;
    giroTt3: number;
    giroTt6: number;
    giroTt30: number;
    giroTt60: number;
    giroTt90: number;
    estTt: number;
    skuCount: number;
  };
  kpisExtra: RelatorioBaseKpisExtra;
  matriz: {
    // "linha" agrupa em Basico / Basico Renovavel / Style (o resto cai em NAO
    // CLASSIFICADO); "linhaCompleta" traz a linha como esta no cadastro.
    linha: RelatorioBaseMatrizLinha[];
    linhaCompleta: RelatorioBaseMatrizLinha[];
    categoria: RelatorioBaseMatrizLinha[];
    genero: RelatorioBaseMatrizLinha[];
    status: RelatorioBaseMatrizLinha[];
    colecao: RelatorioBaseMatrizLinha[];
  };
  pagination: { page: number; pageSize: number; totalReferencias: number; totalPages: number };
  colunas: { branchCode: number; label: string }[];
  rows: RelatorioBaseReferenciaRow[];
  // PDV ATUAL troca pelo preco promocional do TOTVS (foto sincronizada em
  // sincronizadoEm). aplicado=false: posicao anterior a foto, mostra a tabela.
  precosPromocionais?: { sincronizadoEm: string | null; aplicado: boolean; skusEmPromocao: number };
}

export interface RelatorioBaseKpisExtra {
  coberturaGeral: number | null;
  coberturaVarejo: number | null;
  coberturaAtacado: number | null;
  giroAnualizado: number;
  valorEstoqueTotal: number;
  valorEstoqueAnoAnterior: number | null;
  valorEstoqueVariacaoPercent: number | null;
  estoqueMortoQtd: number;
  estoqueMortoValor: number;
  estoqueMortoPercent: number;
  estoquePromocaoQtd: number;
  estoquePromocaoValor: number;
  estoquePromocaoPercent: number;
  coberturaBasico: number | null;
  coberturaBasicoRenovavel: number | null;
  coberturaColecao: number | null;
  referenciasComEstoque: number;
  estoqueAtivos: RelatorioBaseEstoqueAtivos;
  itensSemVenda30d: RelatorioBaseEstoqueAnaliseKpi;
  itensEnvelhecidos60a90d: RelatorioBaseEstoqueAnaliseKpi;
  itensEnvelhecidos90Mais: RelatorioBaseEstoqueAnaliseKpi;
  ruptura: {
    basico: RelatorioBaseRupturaLinhaKpi;
    renovavel: RelatorioBaseRupturaLinhaKpi;
  };
  statusBreakdown: { status: string; estTt: number; percent: number }[];
  // Contagem sobre todo o recorte filtrado (nao so a pagina carregada).
  alertasPreco?: {
    precoAbaixoCusto: { skus: number; referencias: number };
    markupFora: { skus: number; referencias: number };
  };
}

export interface RelatorioBaseEstoqueAtivos {
  referencias: { comEstoque: number; totalAtivos: number; percent: number };
  skus: { comEstoque: number; totalAtivos: number; percent: number };
}

export interface RelatorioBaseEstoqueAnaliseKpi {
  quantidade: number;
  referencias: number;
  quantidadePercent: number;
  valor: number;
  valorPercent: number;
}

export interface RelatorioBaseRupturaLinhaKpi {
  skus: number;
  totalSkus: number;
  percent: number;
}

export interface RelatorioBaseMatrizValores {
  estoqueVarejo: number;
  estoqueAtacado: number;
  estoqueTotal: number;
  valorEstoque: number;
  vendaVarejo: number;
  vendaAtacado: number;
  vendaTotal: number;
  coberturaVarejo: number | null;
  coberturaAtacado: number | null;
  coberturaGeral: number | null;
}

export interface RelatorioBaseMatrizReferencia extends RelatorioBaseMatrizValores {
  referenceCode: string;
  descricao: string;
  statusOriginais: string[];
  estTt: number;
}

export interface RelatorioBaseMatrizLinha extends RelatorioBaseMatrizValores {
  referencias?: RelatorioBaseMatrizReferencia[];
  label: string;
}

export interface RelatorioBaseFiltrosResponse {
  classificacoes: PcpClassificacaoDimensao[];
  colunas: { branchCode: number; label: string }[];
}

export interface RelatorioBaseComparativo {
  dataPosicao: string;
  dataAnoAnterior: string;
  inicioVendas: string;
  estoque: number;
  vendas30d: number;
  valorEstoque: number;
  estoqueAtivos: { referencias: number; skus: number };
  coberturaGeral: number | null;
  coberturaBasico: number | null;
  coberturaBasicoRenovavel: number | null;
  coberturaColecao: number | null;
}

function relatorioBaseParams(filtro: RelatorioBaseFiltro) {
    const params = new URLSearchParams();
    if (filtro.search) params.set('search', filtro.search);
    if (filtro.dataPosicao) params.set('dataPosicao', filtro.dataPosicao);
    if (filtro.page) params.set('page', String(filtro.page));
    if (filtro.pageSize) params.set('pageSize', String(filtro.pageSize));
    if (filtro.agruparPorCorSalva) params.set('agruparPorCorSalva', 'true');
    if (filtro.incluirComparativoAnoAnterior === false) params.set('incluirComparativoAnoAnterior', 'false');
    if (filtro.alertaPreco) params.set('alertaPreco', filtro.alertaPreco);
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'status', filtro.status);

    return params.toString();
}

export const relatorioBaseApi = {
  getRelatorioBase: (token: string, filtro: RelatorioBaseFiltro = {}, signal?: AbortSignal) => {
    const query = relatorioBaseParams(filtro);
    return fetchPcpApi<RelatorioBaseResponse>(`/api/pcp/relatorio-base${query ? `?${query}` : ''}`, { token, signal });
  },
  getComparativoAnoAnterior: (token: string, filtro: RelatorioBaseFiltro, signal?: AbortSignal) => {
    const query = relatorioBaseParams(filtro);
    return fetchPcpApi<RelatorioBaseComparativo>(`/api/pcp/relatorio-base/comparativo-ano-anterior?${query}`, { token, signal });
  },

  getRupturaItens: (token: string, filtro: RelatorioBaseFiltro, signal?: AbortSignal) => {
    const query = relatorioBaseParams(filtro);
    return fetchPcpApi<RupturaItensResponse>(`/api/pcp/relatorio-base/ruptura-itens?${query}`, { token, signal });
  },

  getFiltrosRelatorioBase: (token: string) =>
    fetchPcpApi<RelatorioBaseFiltrosResponse>('/api/pcp/relatorio-base/filtros', { token }),
};

// Relacao dos itens da ruptura (botao do card da Visao Geral). Base: Basico/Renovavel
// ATIVO que ja tiveram entrada e venderam nos ultimos 12 meses.
export interface RupturaItemSku {
  productSku: string;
  cor: string;
  tamanho: string;
  estoque: number;
  emRuptura: boolean;
  ultimaVenda: string | null;
  venda12m: number;
  ultimaEntrada: string | null;
}

export interface RupturaItemReferencia {
  referencia: string;
  nome: string;
  linha: string;
  productCode: number | null;
  skusBase: number;
  skusRuptura: number;
  percent: number;
  venda12m: number;
  ultimaVenda: string | null;
  skus: RupturaItemSku[];
}

export interface RupturaItensResponse {
  dataPosicao: string;
  referencias: RupturaItemReferencia[];
  totalSkusBase: number;
  totalSkusRuptura: number;
}

// ---- Visao Geral (indicadores extra, reusados de Analise de Grade/Estoque Sem
// Giro/Curva ABC - ver apps/pcp-api/src/services/visaoGeral.service.ts) ----

export interface VisaoGeralExtrasResponse {
  meta: {
    metaCoberturaGeralMeses: number;
    metaGiroAnualizado: number;
    metaEstoqueMortoPercent: number;
    metaCoberturaBasicoMeses: number;
    metaCoberturaColecaoMeses: number;
  };
  skusEmRisco: {
    percent: number;
    referenciasCriticas: number;
    skusEmRiscoTotal: number;
    totalSkus: number;
  };
  estoqueSemGiro: { dias: number; label: string; sku_count: number; quantidade: number; valor: number; pct_total: number }[];
  curvaAbc: { curva: 'A' | 'B' | 'C'; percentDoTotal: number }[];
}

export interface VisaoGeralExtrasFiltro {
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  branches?: number[];
}

// ---- Analise de Grade ----

export type AnaliseGradeStatusReferencia = 'saudavel' | 'atencao' | 'critica';
export type AnaliseGradeStatusSku = 'ok' | 'risco';

export interface PcpGradeDetalheSku {
  sku: string;
  refCorTam: string;
  cor: string;
  tamanho: string;
  estoque: number;
  emProducao: number;
  vendaMes1: number;
  vendaMes2: number;
  vendaMes3: number;
  mediaMensal: number;
  cobertura: number | null;
  status: AnaliseGradeStatusSku;
}

export interface PcpGradeSaldoFilial {
  branchCode: number;
  branchName: string;
  estoque: number;
}

export interface PcpGradeReferencia {
  referenceCode: string;
  referenceName: string;
  curva: CurvaLetra;
  estoqueTotal: number;
  emProducao: number;
  vendaMes1: number;
  vendaMes2: number;
  vendaMes3: number;
  mediaMensal: number;
  coberturaGeral: number | null;
  totalSkus: number;
  skusEmRisco: number;
  percentGradeEmRisco: number;
  status: AnaliseGradeStatusReferencia;
  prioridade: number;
  detalhes: PcpGradeDetalheSku[];
  saldoPorFilial: PcpGradeSaldoFilial[];
}

export interface AnaliseGradeResponse {
  config: {
    mesesFechados: number;
    riscoCoberturaMeses: number;
    statusAtencaoLimitePercent: number;
    meses: string[];
  };
  referencias: PcpGradeReferencia[];
  indicadores: {
    referenciasTotal: number;
    referenciasCriticas: number;
    skusEmRiscoTotal: number;
    totalSkus: number;
    percentSkusEmRisco: number;
  };
}

export interface CurvaAbcTamanhoResponse {
  meses: number;
  linhas: Array<{ size: string; giro: number; percentVendas: number; percentAcumulado: number; classe: 'A' | 'B' | 'C' }>;
}

export interface AnaliseGradeFiltro {
  referencia?: string;
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  cor?: string[];
  branches?: number[];
  agruparPorCorSalva?: boolean;
}

// ---- Curva ABC (produto) ----

export type CurvaLetra = 'A' | 'B' | 'C';
export type CurvaGrupo = CurvaLetra | 'SEM_VENDA';

export interface CurvaLinhaBucket {
  bucket: string;
  quantidade: number;
  valorReais: number;
  percentDoValorCurva: number;
}

export interface ReferenciaAbc {
  referenceCode: string;
  referenceName: string;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  status: string | null;
  lancamento: string | null;
  ultimaEntrada: string | null;
  curva: CurvaGrupo;
  rankQtd: number;
  rankCurva: number;
  qtdVendida: number;
  mediaMensal: number;
  giro90dPercent: number | null;
  giro30dPercent: number | null;
  totalSkus: number;
  mediaPorSku: number;
  mediaPorSkuAnterior: number;
  tendenciaMediaSku: 'up' | 'down' | 'flat';
  rankValor: number;
  valorReais: number;
  valorMedioMensal: number;
  representatividadeValor: number;
  representatividadeAcumulada: number;
  estoqueAtacado: number;
  estoqueVarejo: number;
  estoqueTotal: number;
  valorEstoqueCusto: number;
}

export interface CurvaResumo {
  curva: CurvaLetra;
  totalReferencias: number;
  quantidade: number;
  valorReais: number;
  totalSkus: number;
  mediaMensal: number;
  percentDoTotal: number;
  porLinha: CurvaLinhaBucket[];
}

export interface VendaEstoqueResumoLinha {
  grupo: CurvaGrupo | 'TOTAL';
  totalReferencias: number;
  percentReferencias: number;
  qtdVendida: number;
  valorVenda: number;
  percentValorVenda: number;
  estoquePecas: number;
  valorEstoqueCusto: number;
  percentValorEstoque: number;
}

export interface CurvaAbcResumoResponse {
  config: { giroDias: number; mesesFechados: number; curvaALimitePercent: number; curvaBLimitePercent: number; curvaCLimitePercent: number };
  totalAnalisadas: number;
  totalSemVenda: number;
  curvas: CurvaResumo[];
  resumoVendaEstoque: VendaEstoqueResumoLinha[];
  referencias: ReferenciaAbc[];
}

export interface SkuAbc {
  sku: string;
  refCorTam: string;
  referenceCode: string;
  referenceName: string;
  cor: string;
  tamanho: string;
  curva: CurvaLetra;
  rankQtd: number;
  qtdVendida: number;
  mediaMensal: number;
  giro90dPercent: number | null;
  giro30dPercent: number | null;
  rankValor: number;
  valorReais: number;
  valorMedioMensal: number;
  representatividadeValor: number;
  representatividadeAcumulada: number;
  estoqueAtacado: number;
  estoqueVarejo: number;
  estoqueTotal: number;
}

export interface SkuCurvaResumo {
  curva: CurvaLetra;
  totalItens: number;
  quantidade: number;
  valorReais: number;
  mediaMensal: number;
  percentDoTotal: number;
  porLinha: CurvaLinhaBucket[];
}

export interface CurvaAbcResumoSkuResponse {
  config: { mesesFechados: number; curvaALimitePercent: number; curvaBLimitePercent: number; curvaCLimitePercent: number };
  totalAnalisadas: number;
  curvas: SkuCurvaResumo[];
  itens: SkuAbc[];
}

export interface CurvaAbcSkuLinha {
  sku: string;
  refCorTam: string;
  referenceCode: string | null;
  referenceName: string | null;
  qtdVendida: number;
  valorReais: number;
  estoqueVarejo: number;
  estoqueAtacado: number;
}

export interface CurvaAbcSkusResponse {
  total: number;
  page: number;
  pageSize: number;
  linhas: CurvaAbcSkuLinha[];
}

export interface CurvaAbcFiltro {
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  familia?: string[];
  agruparPorCorSalva?: boolean;
}

export const visaoGeralApi = {
  getVisaoGeralExtras: (token: string, filtro: VisaoGeralExtrasFiltro = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'status', filtro.status);
    const query = params.toString();
    return fetchPcpApi<VisaoGeralExtrasResponse>(`/api/pcp/visao-geral${query ? `?${query}` : ''}`, { token, signal });
  },
};

export const analiseGradeApi = {
  getGrade: (token: string, filtro: AnaliseGradeFiltro = {}) => {
    const params = new URLSearchParams();
    if (filtro.referencia) params.set('referencia', filtro.referencia);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'status', filtro.status);
    appendList(params, 'cor', filtro.cor);
    appendList(params, 'branches', filtro.branches);
    if (filtro.agruparPorCorSalva) params.set('agruparPorCorSalva', 'true');
    const query = params.toString();
    return fetchPcpApi<AnaliseGradeResponse>(`/api/pcp/analise-grade${query ? `?${query}` : ''}`, { token });
  },

  getCurvaAbcTamanho: (token: string, filtro: AnaliseGradeFiltro = {}) => {
    const params = new URLSearchParams();
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'cor', filtro.cor);
    appendList(params, 'branches', filtro.branches);
    const query = params.toString();
    return fetchPcpApi<CurvaAbcTamanhoResponse>(`/api/pcp/analise-grade/curva-abc-tamanho${query ? `?${query}` : ''}`, { token });
  },
};

function appendCurvaAbcFiltro(params: URLSearchParams, filtro: CurvaAbcFiltro) {
  appendList(params, 'categoria', filtro.categoria);
  appendList(params, 'linha', filtro.linha);
  appendList(params, 'genero', filtro.genero);
  appendList(params, 'status', filtro.status);
  appendList(params, 'familia', filtro.familia);
  if (filtro.agruparPorCorSalva) params.set('agruparPorCorSalva', 'true');
}

export const curvaAbcApi = {
  getResumo: (token: string, filtro: CurvaAbcFiltro = {}) => {
    const params = new URLSearchParams();
    appendCurvaAbcFiltro(params, filtro);
    const query = params.toString();
    return fetchPcpApi<CurvaAbcResumoResponse>(`/api/pcp/curva-abc${query ? `?${query}` : ''}`, { token });
  },

  getResumoPorSku: (token: string, filtro: CurvaAbcFiltro = {}) => {
    const params = new URLSearchParams();
    appendCurvaAbcFiltro(params, filtro);
    const query = params.toString();
    return fetchPcpApi<CurvaAbcResumoSkuResponse>(`/api/pcp/curva-abc/resumo-sku${query ? `?${query}` : ''}`, { token });
  },

  getSkus: (token: string, filtro: CurvaAbcFiltro & { referencia?: string; page: number; pageSize: number }) => {
    const params = new URLSearchParams();
    appendCurvaAbcFiltro(params, filtro);
    if (filtro.referencia) params.set('referencia', filtro.referencia);
    params.set('page', String(filtro.page));
    params.set('pageSize', String(filtro.pageSize));
    const query = params.toString();
    return fetchPcpApi<CurvaAbcSkusResponse>(`/api/pcp/curva-abc/skus${query ? `?${query}` : ''}`, { token });
  },
};

// ---- Em Producao ----

export interface EmProducaoFiltro {
  status?: number[];
  colecao?: string[];
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  statusProduto?: string[];
  search?: string;
  dataInicio?: string;
  considerarSemReferencia?: boolean;
}

export interface EmProducaoRow {
  id: number;
  branchCode: number;
  branchName: string;
  orderCode: number;
  status: number;
  statusLabel: string;
  dtInicio: string | null;
  dtPrevisao: string | null;
  insertDate: string | null;
  lastChangeDate: string | null;
  productCode: number;
  referenceCode: string | null;
  descricao: string;
  cor: string | null;
  tamanho: string | null;
  colecao: string | null;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  statusProduto: string | null;
  quantidadeOp: number;
  quantidadeFinalizada: number;
  quantidadePendente: number;
  percentFinalizado: number;
  diasEmProcesso: number | null;
  diasAtraso: number;
  syncedAt: string | null;
}

export interface EmProducaoResponse {
  atualizadoEm: string | null;
  kpis: {
    ordens: number;
    linhas: number;
    referencias: number;
    produtos: number;
    quantidadeOp: number;
    quantidadeFinalizada: number;
    quantidadePendente: number;
    percentFinalizado: number;
    ordensAtrasadas: number;
    quantidadeAtrasada: number;
  };
  statusResumo: Array<{ status: number; statusLabel: string; ordens: number; quantidadePendente: number }>;
  rows: EmProducaoRow[];
}

export interface EmProducaoFiltrosResponse {
  status: Array<{ valor: number; label: string; qtd: number }>;
  colecoes: PcpClassificacaoOpcao[];
  classificacoes: PcpClassificacaoDimensao[];
  lojas: Array<{ branchCode: number; label: string; qtd: number }>;
}

export const emProducaoApi = {
  getEmProducao: (token: string, filtro: EmProducaoFiltro = {}) => {
    const params = new URLSearchParams();
    if (filtro.search) params.set('search', filtro.search);
    if (filtro.dataInicio) params.set('dataInicio', filtro.dataInicio);
    if (filtro.considerarSemReferencia !== undefined) params.set('considerarSemReferencia', String(filtro.considerarSemReferencia));
    appendList(params, 'status', filtro.status);
    appendList(params, 'colecao', filtro.colecao);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'statusProduto', filtro.statusProduto);
    const query = params.toString();
    return fetchPcpApi<EmProducaoResponse>(`/api/pcp/em-producao${query ? `?${query}` : ''}`, { token });
  },

  getFiltros: (token: string) =>
    fetchPcpApi<EmProducaoFiltrosResponse>('/api/pcp/em-producao/filtros', { token }),
};
// ---- Performance Colecao ----

export interface PerformanceColecaoFiltro {
  dataInicio: string;
  dataFim: string;
  colecao?: string[];
  branches?: number[];
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  search?: string;
}

export interface PerformanceColecaoMetricas {
  custo: number | null;
  pdvVarejo: number | null;
  markupVarejo: number | null;
  pdvAtacado: number | null;
  markupAtacado: number | null;
  qtdesLiberadas: number;
  qtdeEntregue: number;
  saldoAEntregar: number;
  percentEntregue: number | null;
  vendaMes1: number;
  vendaMes2: number;
  vendaMes3: number;
  valorMes1: number;
  valorMes2: number;
  valorMes3: number;
  estoqueFinal: number;
  // Estoque de agora, sem corte de data (divisor do giroAteHoje).
  estoqueAtual: number;
  giroPeriodo: number;
  giroAteHoje: number | null;
  totalVendaValor: number;
  totalVendaCusto: number;
  totalEstoqueCusto: number;
  totalEstoqueVenda: number;
}

export interface PerformanceColecaoTamanho extends PerformanceColecaoMetricas {
  tamanho: string;
}

export interface PerformanceColecaoCor extends PerformanceColecaoMetricas {
  cor: string;
  tamanhos: PerformanceColecaoTamanho[];
}

export interface PerformanceColecaoRow extends PerformanceColecaoMetricas {
  colecao: string | null;
  referenceCode: string;
  descricao: string;
  categoria: string | null;
  linha: string | null;
  cores: PerformanceColecaoCor[];
}

export interface PerformanceColecaoResumoMes {
  mes: string;
  dataEstoque: string;
  qtdeEntregue: number;
  pecasVendidasColecao: number;
  estoqueFinal: number;
  estoqueValorCusto: number;
  estoqueValorVenda: number;
  markupEstoque: number | null;
  giroPecasPercent: number;
  vendaColecaoValor: number;
  vendaTotalPecas: number;
  participacaoColecaoPecasPercent: number;
}

export interface PerformanceColecaoResumoProducao {
  valorTotal: number;
  custoTotal: number;
  markup: number | null;
  pecas: number;
  precoVendaMedio: number | null;
  precoCustoMedio: number | null;
}

export interface PerformanceColecaoResponse {
  config: {
    precoCustoBranchCode: number;
    custoCode: number;
    pdvVarejoCode: number;
    pdvAtacadoCode: number;
  };
  periodo: { dataInicio: string; dataFim: string; meses: string[] };
  kpis: {
    referencias: number;
    qtdesLiberadas: number;
    qtdeEntregue: number;
    saldoAEntregar: number;
    percentEntregue: number | null;
    qtdeVendida: number;
    estoqueFinal: number;
    // Estoque de agora, sem corte de data. Igual ao estoqueFinal quando a data fim
    // do filtro e hoje - as duas medidas coincidem mesmo nesse caso.
    estoqueAtual: number;
    totalVendaValor: number;
    totalVendaCusto: number;
    totalEstoqueCusto: number;
    totalEstoqueVenda: number;
    participacaoColecaoPercent: number;
    giroPeriodo: number;
    giroAteHoje: number | null;
  };
  resumoProducao: PerformanceColecaoResumoProducao;
  resumoMensal: PerformanceColecaoResumoMes[];
  rows: PerformanceColecaoRow[];
}

export interface PerformanceColecaoFiltrosResponse {
  colecoes: PcpClassificacaoOpcao[];
  classificacoes: PcpClassificacaoDimensao[];
  lojas: { branchCode: number; label: string }[];
}

export const performanceColecaoApi = {
  getPerformance: (token: string, filtro: PerformanceColecaoFiltro) => {
    const params = new URLSearchParams();
    params.set('dataInicio', filtro.dataInicio);
    params.set('dataFim', filtro.dataFim);
    if (filtro.search) params.set('search', filtro.search);
    appendList(params, 'colecao', filtro.colecao);
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'status', filtro.status);
    return fetchPcpApi<PerformanceColecaoResponse>(`/api/pcp/performance-colecao?${params.toString()}`, { token });
  },

  getFiltros: (token: string) =>
    fetchPcpApi<PerformanceColecaoFiltrosResponse>('/api/pcp/performance-colecao/filtros', { token }),
};
// ---- Raio X ----

export interface RaioXFiltro {
  dataInicio: string;
  dataFim: string;
  referencias?: string[];
  categorias?: string[];
  lojas?: number[];
  canal?: 'varejo' | 'atacado' | 'todos';
  visao?: 'sintetico' | 'analitico';
  agruparPorCor?: boolean;
}

export interface RaioXGrade {
  tamanho: string;
  estoqueInicial: number;
  transferencias: number; // Movimento de estoque reconciliado: estoqueFinal - estoqueInicial + vendas
  vendasVarejo: number;
  vendasAtacado: number;
  estoqueFinal: number;
  pecasEmProducao: number;
  cobertura: number;
  // true quando a celula tem estoque e nao teve venda no periodo: a cobertura vem
  // calculada assumindo 1 peca, so pra nao virar "INF". A tela marca esse numero.
  coberturaSemVenda: boolean;
}

export interface RaioXLoja {
  branchCode: number;
  branchName: string;
  grades: RaioXGrade[];
  totais: {
    estoqueInicial: number;
    transferencias: number; // Movimento de estoque reconciliado: estoqueFinal - estoqueInicial + vendas
    vendasVarejo: number;
    vendasAtacado: number;
    estoqueFinal: number;
    pecasEmProducao: number;
    cobertura: number;
  // true quando a celula tem estoque e nao teve venda no periodo: a cobertura vem
  // calculada assumindo 1 peca, so pra nao virar "INF". A tela marca esse numero.
  coberturaSemVenda: boolean;
  };
}

export interface RaioXProduto {
  productSku?: string;
  referenceCode: string;
  referenceName: string;
  productCode?: number;
  cor?: string;
  fotoUrl?: string | null;
  emPromocao?: boolean;
  lojas: RaioXLoja[];
  totalGeral: {
    estoqueInicial: number;
    transferencias: number; // Movimento de estoque reconciliado: estoqueFinal - estoqueInicial + vendas
    vendasVarejo: number;
    vendasAtacado: number;
    estoqueFinal: number;
    pecasEmProducao: number;
    cobertura: number;
  // true quando a celula tem estoque e nao teve venda no periodo: a cobertura vem
  // calculada assumindo 1 peca, so pra nao virar "INF". A tela marca esse numero.
  coberturaSemVenda: boolean;
  };
}

export interface RaioXResponse {
  produtos: RaioXProduto[];
  config: {
    coberturaLimiteVerde: number;
    coberturaLimiteVermelho: number;
  };
}

export interface RaioXProdutoSearch {
  reference_code: string;
  reference_name: string;
}

export const raioXApi = {
  buscarProdutos: (token: string, search: string = '', limit: number = 20) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    params.set('limit', String(limit));
    const query = params.toString();
    return fetchPcpApi<RaioXProdutoSearch[]>(`/api/pcp/raio-x/produtos${query ? `?${query}` : ''}`, { token });
  },

  getRaioX: (token: string, filtro: RaioXFiltro) => {
    const params = new URLSearchParams();
    params.set('dataInicio', filtro.dataInicio);
    params.set('dataFim', filtro.dataFim);
    if (filtro.referencias) params.set('referencias', filtro.referencias.join(','));
    if (filtro.categorias) params.set('categorias', filtro.categorias.join(','));
    if (filtro.lojas) params.set('lojas', filtro.lojas.join(','));
    if (filtro.canal) params.set('canal', filtro.canal);
    if (filtro.visao) params.set('visao', filtro.visao);
    if (filtro.agruparPorCor !== undefined) params.set('agruparPorCor', String(filtro.agruparPorCor));
    const query = params.toString();
    return fetchPcpApi<RaioXResponse>(`/api/pcp/raio-x${query ? `?${query}` : ''}`, { token });
  },
};

// ---- Venda do Dia por Classificação ----

export type VendaDiaTipoClassificacao = 'categoria' | 'linha' | 'colecao' | 'status';

export interface VendaDiaFiltro {
  tipoClassificacao: VendaDiaTipoClassificacao;
  classificacaoValores?: string[];
  branches?: number[];
  agruparLojas?: boolean;
}

export interface VendaDiaLinha {
  branchCode: number | null;
  branchName: string;
  branchAbrev: string;
  estoqueDiaAnterior: number;
  vendaDiaAnterior: number;
  vendaUltimaSemana: number;
  vendaMes: number;
  giroMes: number | null;
}

export interface VendaDiaKpis {
  estoqueTotal: number;
  vendaDiaAnteriorTotal: number;
  vendaUltimaSemanaTotal: number;
  vendaMesTotal: number;
  giroMesTotal: number | null;
  ticketMedioDia: number | null;
  ticketMedioSemana: number | null;
  ticketMedioMes: number | null;
}

export interface VendaDiaResponse {
  dataReferencia: string;
  periodoSemana: { inicio: string; fim: string };
  periodoMes: { inicio: string; fim: string };
  tipoClassificacao: VendaDiaTipoClassificacao;
  classificacaoSelecionada: string[];
  agrupadoPorLoja: boolean;
  kpis: VendaDiaKpis;
  linhas: VendaDiaLinha[];
}

export interface VendaDiaClassificacaoOpcao {
  tipo: VendaDiaTipoClassificacao;
  label: string;
  opcoes: { valor: string; qtd_skus: number }[];
}

export interface VendaDiaFiltrosResponse {
  classificacoes: VendaDiaClassificacaoOpcao[];
  lojas: { branchCode: number; label: string; abrev: string }[];
}

export const vendaDiaApi = {
  getVendaDia: (token: string, filtro: VendaDiaFiltro) => {
    const params = new URLSearchParams();
    params.set('tipoClassificacao', filtro.tipoClassificacao);
    if (filtro.classificacaoValores && filtro.classificacaoValores.length > 0) {
      params.set('classificacaoValores', filtro.classificacaoValores.join(','));
    }
    if (filtro.branches && filtro.branches.length > 0) {
      params.set('branches', filtro.branches.join(','));
    }
    if (filtro.agruparLojas !== undefined) {
      params.set('agruparLojas', String(filtro.agruparLojas));
    }
    return fetchPcpApi<VendaDiaResponse>(`/api/pcp/venda-dia?${params.toString()}`, { token });
  },

  getFiltros: (token: string) =>
    fetchPcpApi<VendaDiaFiltrosResponse>('/api/pcp/venda-dia/filtros', { token }),

  getAcompanhamento: (token: string, filtro: AcompanhamentoDiarioFiltro) => {
    const params = new URLSearchParams();
    params.set('tipoClassificacao', filtro.tipoClassificacao);
    params.set('canal', filtro.canal);
    appendList(params, 'branches', filtro.branches);
    if (filtro.dataInicio) params.set('dataInicio', filtro.dataInicio);
    if (filtro.dataFim) params.set('dataFim', filtro.dataFim);
    return fetchPcpApi<AcompanhamentoDiarioResponse>(`/api/pcp/venda-dia/acompanhamento?${params.toString()}`, { token });
  },
};

export type TipoClassificacaoDiario = 'categoria' | 'linha' | 'genero' | 'colecao' | 'status';
export type Canal = 'varejo' | 'atacado' | 'todos';

export interface AcompanhamentoDiarioFiltro {
  tipoClassificacao: TipoClassificacaoDiario;
  canal: Canal;
  branches?: number[];
  dataInicio?: string;
  dataFim?: string;
}

export interface AcompanhamentoDiarioLinha {
  classificacao: string;
  vendaValorAtual: number;
  vendaValorAnoAnterior: number;
  evolucaoValorPercent: number | null;
  vendaPecasAtual: number;
  vendaPecasAnoAnterior: number;
  evolucaoPecasPercent: number | null;
  metaPeriodo: number | null;
  atingimentoMetaPercent: number | null;
  participacaoPercent: number;
  coberturaMesesAtual: number | null;
  coberturaMesesAnoAnterior: number | null;
  estoqueFisico: number;
  /** Saiu da Fabrica e ainda nao entrou na loja: nao esta no estoque de ninguem. */
  pecasEmTransito: number;
  estoqueMaisTransito: number;
  coberturaMesesEstoqueTransito: number | null;
  pecasEmProducao: number;
}

export type AcompanhamentoDiarioTotais = Omit<AcompanhamentoDiarioLinha, 'classificacao'>;

export interface AcompanhamentoDiarioResponse {
  periodoAtual: { inicio: string; fim: string };
  periodoAnoAnterior: { inicio: string; fim: string };
  tipoClassificacao: TipoClassificacaoDiario;
  canal: Canal;
  kpis: {
    vendaValorTotal: number;
    vendaValorAnoAnteriorTotal: number;
    evolucaoValorPercent: number | null;
    estoqueFisicoTotal: number;
    pecasEmTransitoTotal: number;
    estoqueMaisTransitoTotal: number;
    pecasEmProducaoTotal: number;
    metaPeriodoTotal: number | null;
    metaDiaria: number | null;
  };
  diasPeriodo: number;
  linhas: AcompanhamentoDiarioLinha[];
  totais: AcompanhamentoDiarioTotais;
}

export type TipoAnalisePesosGrades = 'item' | 'categoria';

export interface PesosGradesFiltro {
  tipoAnalise: TipoAnalisePesosGrades;
  referencias?: string[];
  categorias?: string[];
  linhas?: string[];
  generos?: string[];
  dataInicio: string;
  dataFim: string;
  fatorDivisor: number;
}

export interface PesosGradesTamanho {
  tamanho: string;
  quantidadeVendida: number;
  frequencia: number;
}

export interface PesosGradesReferencia {
  referenceCode: string;
  descricao: string;
  tamanhos: PesosGradesTamanho[];
  totalVendido: number;
}

export interface PesosGradesResponse {
  fatorDivisor: number;
  periodo: { inicio: string; fim: string };
  referencias: PesosGradesReferencia[];
}

export interface PesosGradesReferenciaOpcao {
  referenceCode: string;
  referenceName: string;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
}

export interface BuscarReferenciasPesosGradesFiltro {
  search?: string;
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  limit?: number;
}

export const pesosGradesApi = {
  getPesosGrades: (token: string, filtro: PesosGradesFiltro) => {
    const params = new URLSearchParams();
    params.set('tipoAnalise', filtro.tipoAnalise);
    params.set('dataInicio', filtro.dataInicio);
    params.set('dataFim', filtro.dataFim);
    params.set('fatorDivisor', String(filtro.fatorDivisor));
    appendList(params, 'referencias', filtro.referencias);
    appendList(params, 'categorias', filtro.categorias);
    appendList(params, 'linhas', filtro.linhas);
    appendList(params, 'generos', filtro.generos);
    return fetchPcpApi<PesosGradesResponse>(`/api/pcp/pesos-grades?${params.toString()}`, { token });
  },

  buscarReferencias: (token: string, filtro: BuscarReferenciasPesosGradesFiltro = {}) => {
    const params = new URLSearchParams();
    if (filtro.search) params.set('search', filtro.search);
    if (filtro.limit) params.set('limit', String(filtro.limit));
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'status', filtro.status);
    const query = params.toString();
    return fetchPcpApi<{ referencias: PesosGradesReferenciaOpcao[] }>(`/api/pcp/pesos-grades/referencias${query ? `?${query}` : ''}`, { token });
  },
};

// ---- Redistribuicao ----

export interface RedistribuicaoFiltro {
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  referencia?: string;
  branches?: number[];
}

export interface RedistribuicaoConfig {
  maturacaoDias: number;
  coberturaIdealMeses: number;
  estoqueMinimoPecas: number;
  pesos: {
    cobertura: number;
    curva: number;
    giro: number;
  };
  lojasRemetentes: number[];
  lojasDestinatarias: number[];
}

export interface RedistribuicaoSugestao {
  sku: string;
  productCode: number;
  referenceCode: string;
  referenceName: string;
  cor: string | null;
  tamanho: string;
  curva: 'A' | 'B' | 'C' | null;
  origem: {
    branchCode: number;
    branchName: string;
    estoqueAtual: number;
    coberturaMeses: number | null;
    giro3m: number;
    mediaMensal: number;
    primeiraEntrada: string | null;
  };
  destino: {
    branchCode: number;
    branchName: string;
    estoqueAtual: number;
    coberturaMeses: number | null;
    giro3m: number;
    mediaMensal: number;
    vendeu: boolean;
  };
  quantidadeSugerida: number;
  scorePrioridade: number;
  motivoScore: string;
}

export interface RedistribuicaoResultado {
  calculadoEm: string;
  configSnapshot: RedistribuicaoConfig;
  kpis: {
    skusAnalisados: number;
    skusElegiveis: number;
    sugestoesCriadas: number;
    pecasASugerir: number;
  };
  sugestoes: RedistribuicaoSugestao[];
}

export interface RedistribuicaoJobStatus {
  jobId: number;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'timeout';
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  resultado?: RedistribuicaoResultado;
  errorMessage?: string;
}

export interface RedistribuicaoDadosBase {
  config: RedistribuicaoConfig;
  resumo: {
    skusComEstoque: number;
    lojasAtivas: number;
  };
  distribuicaoPorLoja: Array<{
    branchCode: number;
    branchName: string;
    skusExcesso: number;
    skusRuptura: number;
    estoqueTotal: number;
  }>;
}

export const redistribuicaoApi = {
  getDadosBase: (token: string) =>
    fetchPcpApi<RedistribuicaoDadosBase>('/api/pcp/redistribuicao/dados-base', { token }),

  iniciarJob: (token: string, filtros: RedistribuicaoFiltro) =>
    fetchPcpApi<{ jobId: number }>('/api/pcp/redistribuicao/jobs', {
      token,
      method: 'POST',
      body: JSON.stringify(filtros),
    }),

  getJobStatus: (token: string, jobId: number) =>
    fetchPcpApi<RedistribuicaoJobStatus>(`/api/pcp/redistribuicao/jobs/${jobId}`, { token }),

  listarJobs: (token: string, limit: number = 10) =>
    fetchPcpApi<
      Array<{
        jobId: number;
        status: string;
        createdAt: string;
        completedAt: string | null;
        resultadoSkusTotal: number | null;
        resultadoSugestoesTotal: number | null;
      }>
    >(`/api/pcp/redistribuicao/jobs?limit=${limit}`, { token }),
};
// ---- Sugestao de Producao ----

export interface SugestaoProducaoFiltro {
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  status?: string[];
  search?: string;
  apenasComSugestao?: boolean;
}

export interface SugestaoProducaoRow {
  sku: string;
  productCode: number | null;
  referenceCode: string;
  referenceName?: string;
  descricao: string;
  cor: string;
  corCodigo?: string | null;
  corAgrupada?: string | null;
  tamanho: string;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  status: string | null;
  estoqueAtual: number;
  emProducao: number;
  estoqueFuturo: number;
  vendaPeriodoAtual: number;
  vendaPeriodoAnterior: number;
  vendaMediaMensal: number;
  estoqueMinimo: number;
  corteMinimo: number;
  sugestaoProducao: number;
}

export interface SugestaoProducaoResponse {
  config: { giroDias: number; coberturaMeses: number; coberturaAlvoMeses: number; corteMinimoDefault: number };
  periodo: { atualInicio: string; atualFim: string; anteriorInicio: string; anteriorFim: string };
  kpis: {
    skuCount: number;
    skusComSugestao: number;
    totalSugerido: number;
    totalEstoqueAtual: number;
    totalEmProducao: number;
  };
  rows: SugestaoProducaoRow[];
}

export interface SugestaoProducaoFiltrosResponse {
  categoria: PcpClassificacaoOpcao[];
  linha: PcpClassificacaoOpcao[];
  genero: PcpClassificacaoOpcao[];
  status: PcpClassificacaoOpcao[];
}

export interface SugestaoProducaoOpDetalhe {
  orderCode: number;
  branchCode: number;
  branchName: string;
  status: number;
  statusLabel: string;
  dtInicio: string | null;
  dtPrevisao: string | null;
  quantidadeOp: number;
  quantidadeFinalizada: number;
  quantidadePendente: number;
}

export const sugestaoProducaoApi = {
  getOpsDetalheGrupo: (token: string, productCodes: number[]) =>
    fetchPcpApi<SugestaoProducaoOpDetalhe[]>('/api/pcp/sugestao-producao/ops', {
      token,
      method: 'POST',
      body: JSON.stringify({ productCodes }),
    }),
  getSugestaoProducao: (token: string, filtro: SugestaoProducaoFiltro = {}) => {
    const params = new URLSearchParams();
    if (filtro.search) params.set('search', filtro.search);
    if (filtro.apenasComSugestao !== undefined) params.set('apenasComSugestao', String(filtro.apenasComSugestao));
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'status', filtro.status);
    const query = params.toString();
    return fetchPcpApi<SugestaoProducaoResponse>(`/api/pcp/sugestao-producao${query ? `?${query}` : ''}`, { token });
  },

  getFiltros: (token: string) =>
    fetchPcpApi<SugestaoProducaoFiltrosResponse>('/api/pcp/sugestao-producao/filtros', { token }),

  getOpsDetalhe: (token: string, productCode: number) =>
    fetchPcpApi<SugestaoProducaoOpDetalhe[]>(`/api/pcp/sugestao-producao/ops/${productCode}`, { token }),
};

// ---- Venda e Desconto por Classificação (Relatório 5) ----

export type VendaDescontoClassificacao = 'categoria' | 'linha' | 'colecao' | 'status';

export interface VendaDescontoFiltro {
  dataInicio: string;
  dataFim: string;
  branches?: number[];
  agruparLojas?: boolean;
  classificacao: VendaDescontoClassificacao;
  itensClassificacao?: string[];
}

export interface VendaDescontoRow {
  codigo: string;
  descricao: string;
  categoria: string | null;
  linha: string | null;
  status: string | null;
  colecao: string | null;
  custoProducao: number;
  pdvOriginal: number;
  pdvAtual: number;
  markup: number;
  descontoPct: number;
  pdvVenda: number;
  vendas: number;
  estoqueFim: number;
  giro: number;
  ttEstqVdaOriginal: number;
  ttEstqVdaAtual: number;
  pctDesconto: number;
  ttVdaVda: number;
  ttDescontoVenda: number;
}

export interface VendaDescontoTotais {
  vendas: number;
  estoqueFim: number;
  giro: number;
  ttEstqVdaOriginal: number;
  ttEstqVdaAtual: number;
  pctDesconto: number;
  ttVdaVda: number;
  ttDescontoVenda: number;
}

export interface VendaDescontoGerais {
  vendaTotalGeralQtd: number;
  vendaBruta: number;
  descontoConcedido: number;
  vendaLiquida: number;
  descontoPct: number;
}

export interface VendaDescontoResponse {
  filtro: VendaDescontoFiltro;
  rows: VendaDescontoRow[];
  totais: VendaDescontoTotais;
  gerais: VendaDescontoGerais;
}

export interface VendaDescontoFiltrosResponse {
  categorias: string[];
  linhas: string[];
  colecoes: string[];
  status: string[];
  branches: Array<{ branch_code: number; branch_name: string }>;
}

export const vendaDescontoApi = {
  getVendaDesconto: (token: string, filtro: VendaDescontoFiltro) => {
    const params = new URLSearchParams();
    params.set('dataInicio', filtro.dataInicio);
    params.set('dataFim', filtro.dataFim);
    params.set('classificacao', filtro.classificacao);
    if (filtro.agruparLojas !== undefined) params.set('agruparLojas', String(filtro.agruparLojas));
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'itensClassificacao', filtro.itensClassificacao);
    return fetchPcpApi<VendaDescontoResponse>(`/api/pcp/venda-desconto?${params.toString()}`, { token });
  },

  getFiltros: (token: string) =>
    fetchPcpApi<VendaDescontoFiltrosResponse>('/api/pcp/venda-desconto/filtros', { token }),
};

// ---- Resumo da Promoção por Loja (Relatório 5.1) ----

export interface ResumoPromocaoFiltro {
  dataInicio: string;
  dataFim: string;
  branches?: number[];
  statusPromo?: string[];
}

export interface ResumoPromocaoLojaRow {
  branchCode: number;
  branchName: string;
  statusPromocao: string | null;
  vendaTotalPromo: number;
  vendaPromoPecas: number;
  vendaTotalGeralPeriodo: number;
  vendaBrutaGeralPeriodo: number;
  participacaoPromoPct: number;
  giroPromoPct: number;
  estoqueFinalPromo: number;
  estoqueFinalGeralPecas: number;
  participacaoEstoquePromoPct: number;
}

export interface ResumoPromocaoResponse {
  filtro: ResumoPromocaoFiltro;
  rows: ResumoPromocaoLojaRow[];
}

export const resumoPromocaoApi = {
  getResumoPromocao: (token: string, filtro: ResumoPromocaoFiltro) => {
    const params = new URLSearchParams();
    params.set('dataInicio', filtro.dataInicio);
    params.set('dataFim', filtro.dataFim);
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'statusPromo', filtro.statusPromo);
    return fetchPcpApi<ResumoPromocaoResponse>(`/api/pcp/resumo-promocao?${params.toString()}`, { token });
  },
};

// ---- Cobertura do Agrupamento de Cores ----

export interface AgrupamentoCoberturaStats {
  totalGrupos: number;
  totalCoresAgrupadas: number;
  totalReferenciasAtingidas: number;
}

export interface AgrupamentoCoberturaLinha {
  referenceCode: string;
  descricao: string;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  colecao: string | null;
  corOriginal: string;
  corAgrupada: string;
  qtdSkus: number;
}

export interface AgrupamentoCoberturaResponse {
  stats: AgrupamentoCoberturaStats;
  linhas: AgrupamentoCoberturaLinha[];
}

export const agrupamentoCoberturaApi = {
  getCobertura: (token: string) => fetchPcpApi<AgrupamentoCoberturaResponse>('/api/pcp/agrupamento-cores/cobertura', { token }),
};

export type GradeVendaEstoqueClassificacao = 'categoria' | 'linha' | 'genero' | 'status' | 'colecao';

export interface GradeVendaEstoqueSelecao {
  referencia?: string;
  classificacao?: { chave: GradeVendaEstoqueClassificacao; valor: string };
  corGeral?: string;
  corAgrupada?: string;
  corFinal?: string;
}

export interface GradeVendaEstoqueFiltro {
  inicio: string;
  fim: string;
  referencia?: string;
  referenciaExata?: boolean;
  classificarPor?: GradeVendaEstoqueClassificacao;
  nivel?: 'referencias' | 'lojas';
  loja?: number;
  corGeral?: string;
  corAgrupada?: string;
  corFinal?: string;
  selecoes?: GradeVendaEstoqueSelecao[];
  depoisDaReferencia?: string;
  classificacoes: Partial<Record<GradeVendaEstoqueClassificacao, string[]>>;
}

export interface GradeVendaEstoqueMedidas {
  venda: number;
  estoque: number;
  emProcesso?: number;
}

export interface GradeVendaEstoqueNo {
  chave: string;
  nome: string;
  descricao?: string;
  codigoFoto?: number;
  total: GradeVendaEstoqueMedidas;
  grade: Record<string, GradeVendaEstoqueMedidas>;
  filhos: GradeVendaEstoqueNo[];
}

export interface GradeVendaEstoqueResponse {
  tamanhos: string[];
  producao: { disponivel: boolean; capturedAt: string | null };
  linhas: GradeVendaEstoqueNo[];
  proximaReferencia?: string | null;
}

export interface GradeVendaEstoqueCorGeral {
  grupoId: number;
  corAgrupada: string;
  corGeral: string | null;
  sugestao: string | null;
}

export const gradeVendaEstoqueApi = {
  getGrade: (token: string, filtro: GradeVendaEstoqueFiltro, signal?: AbortSignal) => {
    const params = new URLSearchParams({ inicio: filtro.inicio, fim: filtro.fim });
    if (filtro.referencia) params.set('referencia', filtro.referencia);
    if (filtro.referenciaExata) params.set('referenciaExata', 'true');
    if (filtro.classificarPor) params.set('classificarPor', filtro.classificarPor);
    if (filtro.nivel) params.set('nivel', filtro.nivel);
    if (filtro.loja !== undefined) params.set('loja', String(filtro.loja));
    if (filtro.corGeral !== undefined) params.set('corGeral', filtro.corGeral);
    if (filtro.corAgrupada !== undefined) params.set('corAgrupada', filtro.corAgrupada);
    if (filtro.corFinal !== undefined) params.set('corFinal', filtro.corFinal);
    if (filtro.depoisDaReferencia) params.set('depoisDaReferencia', filtro.depoisDaReferencia);
    for (const [chave, valores] of Object.entries(filtro.classificacoes)) {
      for (const valor of valores) params.append(chave, valor);
    }
    return fetchPcpApi<GradeVendaEstoqueResponse>(`/api/pcp/grade-venda-estoque?${params}`, {
      token, signal, ...(filtro.selecoes?.length && { method: 'POST', body: JSON.stringify({ selecoes: filtro.selecoes }) }),
    });
  },
  getCoresGerais: (token: string, signal?: AbortSignal) =>
    fetchPcpApi<GradeVendaEstoqueCorGeral[]>('/api/pcp/grade-venda-estoque/cores-gerais', { token, signal }),
};

// ---- Estoque em Transito (materializado por rebuild-estoque-transito) ----

export type EstoqueTransitoStatus = 'em_transito' | 'parcial' | 'recebido';

/** Desde 14/10/2026 a baixa e sempre 'vinculo'; 'fifo'/'misto' so vem de foto antiga. */
export type EstoqueTransitoMetodo = 'vinculo' | 'fifo' | 'misto';

export interface EstoqueTransitoFiltro {
  status?: EstoqueTransitoStatus[];
  branches?: number[];
  categoria?: string[];
  linha?: string[];
  genero?: string[];
  statusProduto?: string[];
  search?: string;
  idadeMin?: number;
  idadeMax?: number;
  apenasPendentes?: boolean;
  confiabilidade?: 'vinculo' | 'sem_vinculo';
  /** Ordenacao e paginacao sao do servidor: ordenar no navegador sobre uma pagina daria amostra enviesada. */
  ordenarPor?: string;
  direcao?: 'asc' | 'desc';
  offset?: number;
  limite?: number;
  /** Janela do prazo medio por loja: 30, 90 ou 180 dias. */
  prazoDias?: number;
}

export interface EstoqueTransitoPrazoLoja {
  branchCode: number;
  branchName: string;
  lojaFechada: boolean;
  diasMedio: number;
  diasMediana: number;
  diasMaximo: number;
  linhas: number;
  pecas: number;
}

export interface EstoqueTransitoRow {
  id: number;
  statusTransito: EstoqueTransitoStatus;
  metodoBaixa: EstoqueTransitoMetodo | null;
  temVinculo: boolean;
  entradaDocs: string | null;
  destinoBranchCode: number;
  destinoBranchName: string;
  saidaTransactionCode: number;
  saidaTransactionDate: string;
  saidaOperationCode: number;
  saidaOperationDescription: string | null;
  productCode: number;
  productSku: string | null;
  referenceCode: string | null;
  productName: string | null;
  colorName: string | null;
  size: string | null;
  colecao: string | null;
  categoria: string | null;
  linha: string | null;
  genero: string | null;
  statusProduto: string | null;
  quantidadeSaida: number;
  quantidadeRecebida: number;
  quantidadeEmTransito: number;
  primeiraEntradaDate: string | null;
  ultimaEntradaDate: string | null;
  diasEmTransito: number;
}

export interface EstoqueTransitoKpis {
  documentos: number;
  lojas: number;
  linhas: number;
  pecasSaida: number;
  pecasRecebidas: number;
  pecasEmTransito: number;
  pendencias: number;
  parciais: number;
  recebidas: number;
  pendenciasAntigas90d: number;
  pecasLojasFechadas: number;
  pecasAbertasComVinculo: number;
  pecasAbertasSemVinculo: number;
}

export interface EstoqueTransitoConfiabilidade {
  linhasComVinculo: number;
  linhasSemVinculo: number;
  pecasComVinculo: number;
  pecasSemVinculo: number;
  primeiraSaidaComVinculo: string | null;
}

export interface EstoqueTransitoIdadeBucket {
  label: string;
  min: number;
  max: number | null;
  pecas: number;
  linhas: number;
}

export interface EstoqueTransitoPorLoja {
  branchCode: number;
  branchName: string;
  lojaFechada: boolean;
  documentos: number;
  linhas: number;
  pecasEmTransito: number;
  maisAntiga: string | null;
  maisRecente: string | null;
}

export interface EstoqueTransitoPorStatus {
  status: EstoqueTransitoStatus;
  label: string;
  linhas: number;
  pecas: number;
}

export interface EstoqueTransitoCobertura {
  ultimaSaida: string | null;
  defasagemDias: number | null;
  incompleta: boolean;
}

export interface EstoqueTransitoResponse {
  atualizadoEm: string | null;
  janela: { inicio: string | null; fim: string | null };
  cobertura: EstoqueTransitoCobertura;
  /** true quando ainda ha pagina seguinte (KPIs sempre descrevem o recorte inteiro). */
  temMais: boolean;
  offset: number;
  limite: number;
  kpis: EstoqueTransitoKpis;
  confiabilidade: EstoqueTransitoConfiabilidade;
  idadeBuckets: EstoqueTransitoIdadeBucket[];
  porLoja: EstoqueTransitoPorLoja[];
  porStatus: EstoqueTransitoPorStatus[];
  /** Prazo de entrega por loja. Nao respeita os filtros de recorte, so o de loja. */
  prazoEntrega: {
    dias: number;
    porLoja: EstoqueTransitoPrazoLoja[];
    mediaGeral: number | null;
    linhasConsideradas: number;
  };
  rows: EstoqueTransitoRow[];
}

export interface EstoqueTransitoFiltrosResponse {
  lojas: PcpLojaFiltro[];
  classificacoes: PcpClassificacaoDimensao[];
}

export const estoqueTransitoApi = {
  getEstoqueTransito: (token: string, filtro: EstoqueTransitoFiltro = {}) => {
    const params = new URLSearchParams();
    appendList(params, 'status', filtro.status);
    appendList(params, 'branches', filtro.branches);
    appendList(params, 'categoria', filtro.categoria);
    appendList(params, 'linha', filtro.linha);
    appendList(params, 'genero', filtro.genero);
    appendList(params, 'statusProduto', filtro.statusProduto);
    if (filtro.search) params.set('search', filtro.search);
    if (filtro.idadeMin !== undefined) params.set('idadeMin', String(filtro.idadeMin));
    if (filtro.idadeMax !== undefined) params.set('idadeMax', String(filtro.idadeMax));
    if (filtro.apenasPendentes !== undefined) params.set('apenasPendentes', String(filtro.apenasPendentes));
    if (filtro.confiabilidade) params.set('confiabilidade', filtro.confiabilidade);
    if (filtro.ordenarPor) params.set('ordenarPor', filtro.ordenarPor);
    if (filtro.direcao) params.set('direcao', filtro.direcao);
    if (filtro.offset !== undefined) params.set('offset', String(filtro.offset));
    if (filtro.limite !== undefined) params.set('limite', String(filtro.limite));
    if (filtro.prazoDias !== undefined) params.set('prazoDias', String(filtro.prazoDias));
    const query = params.toString();
    return fetchPcpApi<EstoqueTransitoResponse>(`/api/pcp/estoque-transito${query ? `?${query}` : ''}`, { token });
  },

  getFiltros: (token: string) =>
    fetchPcpApi<EstoqueTransitoFiltrosResponse>('/api/pcp/estoque-transito/filtros', { token }),
};
