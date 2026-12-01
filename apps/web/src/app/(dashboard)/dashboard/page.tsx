'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { FilialMultiSelect } from '@/components/ui/FilialMultiSelect';
import { DiasExcluidosPicker } from '@/components/ui/DiasExcluidosPicker';
import { ClassificacaoMultiSelect } from '@/components/ui/ClassificacaoMultiSelect';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { KPICard } from '@/components/dashboard/KPICard';
import { LineChart } from '@/components/charts/LineChart';
import { BarChart } from '@/components/charts/BarChart';
import { Table, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/Table';
import { Badge, VariationBadge } from '@/components/ui/Badge';
import { LoadingOverlay } from '@/components/ui/LoadingOverlay';
import { vendasApi, VendasResponse, VendasDiariasResponse, ComparativoAnoResponse, VendedoresResponse, TopProdutosResponse, ProjecaoFiliaisResponse, FilialComparativo, ProjecaoFilial, ProdutoFiltro, ClassificacaoDimensao } from '@/lib/api';
import { formatDate, formatMoney, formatNumber, FABRICA_BRANCH_CODE, FABRICA_METADES, FILIAIS, getMonthStart, getToday, isMesUnico } from '@/lib/utils';
import { exportMultiSheetExcel, ExcelColumn } from '@/lib/exportExcel';
import { useAuth } from '@/contexts/AuthContext';
import { ProdutoImagensModal } from '@/components/pcp/ProdutoImagensModal';

type LinhaComparativo = FilialComparativo & { proj?: ProjecaoFilial; bateMeta: boolean | null; debitoMeta: number | null; isTotal?: boolean };

const AREA_GRAFICO_HORIZONTAL = 'h-[500px] overflow-y-auto pr-4';

interface FiltroClientesDashboard {
  inicio: string;
  fim: string;
  branches?: number[];
  produto: ProdutoFiltro;
  diasExcluidos: string[];
}

const LOJA_LABELS: Record<number, string> = {
  1: '1 IGUAT.',
  2: '2 FAB.',
  3: '3 BENF.',
  4: '4 DEL PAS.',
  5: '5 PATIO',
  6: '6 SOBRAL',
  7: '7 PARANG.',
  8: '8 RIOMAR',
  9: '9 IGUAT EXP.',
  10: '10 MOSSORO',
  11: '11 RIOMAR PK',
  12: '12 MESSEJ.',
  13: '13 EUSEBIO',
  16: '16 VIA SUL',
  17: '17 NORTH',
  18: '18 TERRAZO',
  19: '19 MART MODA',
};

// Valor numerico de cada coluna ordenavel, usado tanto pro clique no cabecalho quanto pro export
const SORT_GETTERS: Record<string, (f: LinhaComparativo) => number> = {
  debito_meta: (f) => f.debitoMeta ?? -Infinity,
  faturamento: (f) => f.atual.faturamento,
  pct_tt_faturamento: (f) => f.atual.pct_tt_faturamento,
  fat_ant: (f) => f.ano_anterior.faturamento,
  var_faturamento: (f) => f.variacao.faturamento,
  pecas: (f) => f.atual.pecas,
  pct_tt_pecas: (f) => f.atual.pct_tt_pecas,
  pecas_ant: (f) => f.ano_anterior.pecas,
  var_pecas: (f) => f.variacao.pecas,
  pm: (f) => f.atual.pm,
  pm_ant: (f) => f.ano_anterior.pm,
  var_pm: (f) => f.variacao.pm,
  tm: (f) => f.atual.tm,
  tm_ant: (f) => f.ano_anterior.tm,
  var_tm: (f) => f.variacao.tm,
  pa: (f) => f.atual.pa,
  pa_ant: (f) => f.ano_anterior.pa,
  var_pa: (f) => f.variacao.pa,
  clientes: (f) => f.atual.clientes,
  clientes_ant: (f) => f.ano_anterior.clientes,
  var_clientes: (f) => f.variacao.clientes,
  atendimento: (f) => f.atual.transacoes,
  atendimento_ant: (f) => f.ano_anterior.transacoes,
  var_atendimento: (f) => f.variacao.transacoes,
  devolucoes_valor: (f) => f.devolucoes.valor,
  devolucoes_qtde: (f) => f.devolucoes.qtde,
  devolucoes_pct: (f) => f.devolucoes.pct,
  pct_cn: (f) => f.clientes_novos.pct,
  clientes_novos: (f) => f.clientes_novos.qtde,
  faturamento_cn: (f) => f.clientes_novos.faturamento,
  meta: (f) => f.meta.valor,
  pct_meta: (f) => f.meta.pct,
  meta_dia: (f) => f.meta.meta_dia,
  projecao: (f) => f.proj?.projecao ?? -Infinity,
  pct_proj: (f) => f.meta.valor > 0 && f.proj ? (f.proj.projecao / f.meta.valor) * 100 : -Infinity,
  vs_ano_ant: (f) => f.proj?.variacao_vs_ano_anterior ?? -Infinity,
};

export default function DashboardPage() {
  const { user, token } = useAuth();
  const { showToast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [dataInicio, setDataInicio] = useState(getMonthStart());
  const [dataFim, setDataFim] = useState(getToday());
  // Dias desmarcados dentro do intervalo (loja fechada, evento atipico). Saem da
  // analise atual E do mesmo dia no ano anterior, pra comparacao nao ficar 29x30.
  const [diasExcluidos, setDiasExcluidos] = useState<string[]>([]);
  const [filiaisSelecionadas, setFiliaisSelecionadas] = useState<number[]>([]);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [sortKeyVendedores, setSortKeyVendedores] = useState<string | null>(null);
  const [sortDirVendedores, setSortDirVendedores] = useState<'asc' | 'desc'>('desc');
  const [sortKeyProdutos, setSortKeyProdutos] = useState<string | null>(null);
  const [sortDirProdutos, setSortDirProdutos] = useState<'asc' | 'desc'>('desc');
  const [fotosProduto, setFotosProduto] = useState<{ referencia: string; codigo: number | null } | null>(null);
  const [limiteRankingVendedores, setLimiteRankingVendedores] = useState<'10' | '20' | 'todos'>('10');
  const [exibirGraficoVendedores, setExibirGraficoVendedores] = useState(false);
  const [graficoVendasModo, setGraficoVendasModo] = useState<'dia' | 'semana'>('dia');
  const comparativoScrollRef = useRef<HTMLDivElement>(null);
  const comparativoTopScrollRef = useRef<HTMLDivElement>(null);
  const [comparativoScrollWidth, setComparativoScrollWidth] = useState(0);
  const vendedoresScrollRef = useRef<HTMLDivElement>(null);
  const vendedoresTopScrollRef = useRef<HTMLDivElement>(null);
  const [vendedoresScrollWidth, setVendedoresScrollWidth] = useState(0);

  function rolarComparativo(direcao: 'esquerda' | 'direita') {
    comparativoScrollRef.current?.scrollBy({ left: direcao === 'esquerda' ? -320 : 320, behavior: 'smooth' });
  }

  function sincronizarComparativoPeloTopo() {
    const topo = comparativoTopScrollRef.current;
    const tabela = comparativoScrollRef.current;
    if (!topo || !tabela) return;
    tabela.scrollLeft = topo.scrollLeft;
  }

  function sincronizarVendedoresPeloTopo() {
    const topo = vendedoresTopScrollRef.current;
    const tabela = vendedoresScrollRef.current;
    if (!topo || !tabela) return;
    tabela.scrollLeft = topo.scrollLeft;
  }

  // Filtro de classificacao de produto (categoria, genero, grupo, linha, colecao, tecido)
  const [classificacoes, setClassificacoes] = useState<ClassificacaoDimensao[]>([]);
  const [produtoFiltro, setProdutoFiltro] = useState<ProdutoFiltro>({});

  // Dados
  const [vendas, setVendas] = useState<VendasResponse | null>(null);
  const [vendasDiarias, setVendasDiarias] = useState<VendasDiariasResponse | null>(null);
  const [comparativo, setComparativo] = useState<ComparativoAnoResponse | null>(null);
  const [vendedores, setVendedores] = useState<VendedoresResponse | null>(null);
  const [produtos, setProdutos] = useState<TopProdutosResponse | null>(null);
  const [projecao, setProjecao] = useState<ProjecaoFiliaisResponse | null>(null);
  const [filtroClientesCarregado, setFiltroClientesCarregado] = useState<FiltroClientesDashboard | null>(null);
  const [exportandoClientes, setExportandoClientes] = useState(false);

  const mesUnico = isMesUnico(dataInicio, dataFim);

  const carregarDados = useCallback(async () => {
    if (!user) return;
    if (user.role !== 'admin' && user.branchCodes.length === 0) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const branchCodes = filiaisSelecionadas.length > 0 ? filiaisSelecionadas
        : user.role === 'admin' ? undefined
          : user.branchCodes.flatMap(code => code === FABRICA_BRANCH_CODE ? [code, 2.3] : [code]);
      const granularidade = isMesUnico(dataInicio, dataFim) ? 'diario' : 'mensal';

      const [vendasRes, diariasRes, compRes, vendRes, prodRes, projRes] = await Promise.all([
        vendasApi.getPeriodo(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos),
        graficoVendasModo === 'semana'
          ? vendasApi.getDiaSemana(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos)
          : granularidade === 'diario'
            ? vendasApi.getDiarias(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos)
            : vendasApi.getMensais(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos),
        vendasApi.getComparativoAno(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos),
        vendasApi.getVendedores(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos),
        vendasApi.getTopProdutos(dataInicio, dataFim, branchCodes, produtoFiltro, diasExcluidos),
        vendasApi.getProjecaoFiliais(produtoFiltro, diasExcluidos),
      ]);

      setVendas(vendasRes);
      setFiltroClientesCarregado({ inicio: dataInicio, fim: dataFim, branches: branchCodes,
        produto: produtoFiltro, diasExcluidos });
      setVendasDiarias(diariasRes);
      setComparativo(compRes);
      setVendedores(vendRes);
      setProdutos(prodRes);
      setProjecao(projRes);
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      setIsLoading(false);
    }
  }, [dataInicio, dataFim, diasExcluidos, filiaisSelecionadas, produtoFiltro, graficoVendasModo, user]);

  async function exportarClientes() {
    if (!token || !filtroClientesCarregado || exportandoClientes) return;
    const filtro = filtroClientesCarregado;
    setExportandoClientes(true);
    try {
      const resposta = await vendasApi.getClientesPeriodo(token, filtro.inicio, filtro.fim,
        filtro.branches, filtro.produto, filtro.diasExcluidos);
      if (!resposta.compras.length && !resposta.devolucoes.length) {
        showToast('Nenhum cliente encontrado para os filtros selecionados.', 'info');
        return;
      }
      const identidade: ExcelColumn[] = [
        { key: 'branchCode', header: 'Cód. Loja', width: 11, type: 'number' },
        { key: 'loja', header: 'Loja', width: 22, type: 'text' },
        { key: 'codigo', header: 'Código Cliente', width: 16, type: 'text' },
        { key: 'nome', header: 'Nome do cliente', width: 38, type: 'text' },
        { key: 'telefone', header: 'Telefone', width: 20, type: 'text' },
        { key: 'email', header: 'E-mail', width: 35, type: 'text' },
        { key: 'cidade', header: 'Cidade', width: 22, type: 'text' },
        { key: 'uf', header: 'UF', width: 6, type: 'text' },
      ];
      exportMultiSheetExcel(`clientes-dashboard-${filtro.inicio}-a-${filtro.fim}`, [
        { sheetName: 'Compras', registros: resposta.compras },
        { sheetName: 'Devoluções', registros: resposta.devolucoes },
      ].map(({ sheetName, registros }) => {
        const compra = sheetName === 'Compras';
        return {
          sheetName,
          title: `Clientes por loja — ${sheetName} — ${formatDate(filtro.inicio)} a ${formatDate(filtro.fim)}`,
          columns: [...identidade,
            { key: 'movimentos', header: compra ? 'Quantidade de compras' : 'Quantidade de devoluções', width: 26, type: 'number' },
            { key: 'pecas', header: compra ? 'Peças compradas' : 'Peças devolvidas', width: 19, type: 'number' },
            { key: 'valor', header: compra ? 'Valor total de compras' : 'Valor devolvido', width: 24, type: 'currency' },
            { key: 'ticketMedio', header: compra ? 'Ticket médio' : 'Valor médio por devolução', width: 28, type: 'currency' },
            { key: 'primeiroMovimento', header: compra ? 'Primeira compra no período' : 'Primeira devolução no período', width: 31, type: 'text' },
            { key: 'ultimoMovimento', header: compra ? 'Última compra no período' : 'Última devolução no período', width: 31, type: 'text' },
          ] as ExcelColumn[],
          data: registros.map(c => ({ ...c,
            primeiroMovimento: c.primeiroMovimento ? formatDate(c.primeiroMovimento) : '',
            ultimoMovimento: c.ultimoMovimento ? formatDate(c.ultimoMovimento) : '',
          })),
        };
      }));
    } catch (error) {
      console.error('Erro ao exportar clientes:', error);
      showToast('Não foi possível baixar o Excel de clientes. Tente novamente.', 'error');
    } finally {
      setExportandoClientes(false);
    }
  }

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  // Carrega as opcoes de classificacao de produto uma unica vez
  useEffect(() => {
    vendasApi.getClassificacoes()
      .then((res) => setClassificacoes(res.dimensoes))
      .catch((error) => console.error('Erro ao carregar classificacoes:', error));
  }, []);

  function atualizarProdutoFiltro(chave: keyof ProdutoFiltro, valores: string[]) {
    setProdutoFiltro((prev) => ({ ...prev, [chave]: valores.length > 0 ? valores : undefined }));
  }

  // Filtrar filiais do usuário
  const filiaisDisponiveis = Object.entries(FILIAIS)
    .filter(([code]) => {
      if (user?.role === 'admin') return true;
      return user?.branchCodes.includes(parseInt(code));
    })
    .map(([code, name]) => ({ value: code, label: name }));

  // A Fabrica entra como DUAS opcoes, DPA e ATACADO, e nao como uma "FABRICA" so: e o
  // mesmo corte que a tabela de lojas abaixo ja mostra. Enquanto o filtro dizia
  // "FABRICA" e a tabela dizia DPA/ATACADO, o usuario procurava no filtro um nome que
  // nao existia ali e concluia que a Fabrica tinha sumido. Alem do nome, nao havia como
  // isolar uma das metades - e como o DPA e 2% do movimento da filial, filtrar
  // "FABRICA" era na pratica olhar so o atacado.
  const filialOptions = filiaisDisponiveis.flatMap((f) =>
    Number(f.value) === FABRICA_BRANCH_CODE
      ? FABRICA_METADES
      : [{ value: Number(f.value), label: f.label }]
  );

  // Dados para o gráfico de barras - todas as filiais, nao so as primeiras 8
  const dadosBarras = vendas?.filiais?.map(f => ({
    name: f.branch_name,
    value: f.faturamento,
  })) || [];

  // Criar mapa de projeções
  const projecaoMap = new Map(projecao?.filiais.map(p => [p.branch_code, p]));

  // Linhas da tabela Comparativo, ja com projecao/bateMeta anexados e ordenadas
  // pela coluna clicada (default: numero da filial, crescente)
  const linhas: LinhaComparativo[] = useMemo(() => {
    const base = (comparativo?.filiais || []).map((f) => {
      const proj = projecaoMap.get(f.branch_code);
      const bateMeta = f.meta.valor > 0 && proj ? proj.projecao >= f.meta.valor : null;
      const debitoMeta = f.meta.valor > 0 ? Math.max(0, f.meta.valor - f.atual.faturamento) : null;
      return { ...f, proj, bateMeta, debitoMeta };
    });

    if (sortKey === 'branch_name' || !sortKey) {
      base.sort((a, b) => (a.branch_code - b.branch_code) * (sortKey === 'branch_name' && sortDir === 'desc' ? -1 : 1));
      return base;
    }

    const getter = SORT_GETTERS[sortKey];
    if (getter) {
      base.sort((a, b) => (getter(a) - getter(b)) * (sortDir === 'asc' ? 1 : -1));
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparativo, projecao, sortKey, sortDir]);

  const vendedoresRanking = useMemo(() => {
    const linhas = vendedores?.vendedores || [];
    const gerais = linhas.filter((v) => v.is_geral);
    let lista = linhas.filter((v) => !v.is_geral);

    // Aplicar ordenação se houver
    if (sortKeyVendedores) {
      lista = [...lista].sort((a, b) => {
        let aVal: number | string = 0;
        let bVal: number | string = 0;

        switch (sortKeyVendedores) {
          case 'seller_name':
            aVal = a.seller_name;
            bVal = b.seller_name;
            break;
          case 'faturamento':
            aVal = a.faturamento;
            bVal = b.faturamento;
            break;
          case 'meta':
            aVal = a.meta;
            bVal = b.meta;
            break;
          case 'debito_meta':
            aVal = a.debito_meta;
            bVal = b.debito_meta;
            break;
          case 'pct_meta':
            aVal = a.pct_meta;
            bVal = b.pct_meta;
            break;
          case 'pct_proj':
            aVal = a.pct_proj;
            bVal = b.pct_proj;
            break;
          case 'pa':
            aVal = a.pa;
            bVal = b.pa;
            break;
          case 'tm':
            aVal = a.tm;
            bVal = b.tm;
            break;
          default:
            return 0;
        }

        if (typeof aVal === 'string' && typeof bVal === 'string') {
          return aVal.localeCompare(bVal) * (sortDirVendedores === 'asc' ? 1 : -1);
        }
        return ((aVal as number) - (bVal as number)) * (sortDirVendedores === 'asc' ? 1 : -1);
      });
    }

    // Aplicar limite
    const ranking = limiteRankingVendedores === 'todos' ? lista : lista.slice(0, Number(limiteRankingVendedores));
    return [...ranking, ...gerais];
  }, [vendedores, limiteRankingVendedores, sortKeyVendedores, sortDirVendedores]);

  const totaisVendedoresRanking = useMemo(() => {
    const faturamento = vendedoresRanking.reduce((sum, v) => sum + v.faturamento, 0);
    const meta = vendedoresRanking.reduce((sum, v) => sum + v.meta, 0);
    const debitoMeta = vendedoresRanking.reduce((sum, v) => sum + v.debito_meta, 0);
    // Periodo sem projecao (varios meses, ou mes ja fechado) devolve null por vendedor -
    // o total fica 0 e o % de projecao zera junto, em vez de somar NaN na tabela.
    const projecaoTotal = vendedoresRanking.reduce((sum, v) => sum + (v.projecao ?? 0), 0);
    const pecas = vendedoresRanking.reduce((sum, v) => sum + v.pecas, 0);
    const transacoes = vendedoresRanking.reduce((sum, v) => sum + v.transacoes, 0);

    return {
      faturamento,
      meta,
      debitoMeta,
      pctMeta: meta > 0 ? (faturamento / meta) * 100 : 0,
      pctProj: meta > 0 ? (projecaoTotal / meta) * 100 : 0,
      pa: transacoes > 0 ? pecas / transacoes : 0,
      tm: transacoes > 0 ? faturamento / transacoes : 0,
    };
  }, [vendedoresRanking]);

  // Estoque fisico de hoje do Top Produtos (pedido da Gleici/Renata): por filial e total empresa.
  const filiaisEstoque = produtos?.estoque?.filiais ?? [];
  const estoqueReferencia = (referencia: string, filial: number) => produtos?.estoque?.porReferencia[referencia]?.[filial] ?? 0;
  const estoqueTotalReferencia = (referencia: string) =>
    Object.values(produtos?.estoque?.porReferencia[referencia] ?? {}).reduce((soma, qtd) => soma + qtd, 0);

  const produtosOrdenados = useMemo(() => {
    const lista = produtos?.produtos || [];
    if (!sortKeyProdutos) return lista;

    return [...lista].sort((a, b) => {
      let aVal: number | string = 0;
      let bVal: number | string = 0;

      switch (sortKeyProdutos) {
        case 'referencia':
          aVal = a.referencia;
          bVal = b.referencia;
          break;
        case 'nome':
          aVal = a.nome;
          bVal = b.nome;
          break;
        case 'quantidade':
          aVal = a.quantidade;
          bVal = b.quantidade;
          break;
        case 'valor':
          aVal = a.valor;
          bVal = b.valor;
          break;
        case 'pct_total':
          aVal = vendas?.total?.faturamento ? (a.valor / vendas.total.faturamento) * 100 : 0;
          bVal = vendas?.total?.faturamento ? (b.valor / vendas.total.faturamento) * 100 : 0;
          break;
        case 'estoque_total':
          aVal = estoqueTotalReferencia(a.referencia);
          bVal = estoqueTotalReferencia(b.referencia);
          break;
        default:
          if (sortKeyProdutos.startsWith('estoque_')) {
            const filial = Number(sortKeyProdutos.slice(8));
            aVal = estoqueReferencia(a.referencia, filial);
            bVal = estoqueReferencia(b.referencia, filial);
            break;
          }
          return 0;
      }

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return aVal.localeCompare(bVal) * (sortDirProdutos === 'asc' ? 1 : -1);
      }
      return ((aVal as number) - (bVal as number)) * (sortDirProdutos === 'asc' ? 1 : -1);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produtos, sortKeyProdutos, sortDirProdutos, vendas]);
  useEffect(() => {
    const tabela = comparativoScrollRef.current;
    const topo = comparativoTopScrollRef.current;
    if (!tabela || !topo) return;

    let frame = 0;
    const atualizarLargura = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setComparativoScrollWidth(tabela.scrollWidth);
        topo.scrollLeft = tabela.scrollLeft;
      });
    };

    const sincronizarTopo = () => {
      topo.scrollLeft = tabela.scrollLeft;
    };

    tabela.addEventListener('scroll', sincronizarTopo, { passive: true });
    atualizarLargura();

    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(atualizarLargura) : null;
    resizeObserver?.observe(tabela);
    const tableElement = tabela.querySelector('table');
    if (tableElement) resizeObserver?.observe(tableElement);
    window.addEventListener('resize', atualizarLargura);

    return () => {
      cancelAnimationFrame(frame);
      tabela.removeEventListener('scroll', sincronizarTopo);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', atualizarLargura);
    };
  }, [linhas.length, isLoading]);

  useEffect(() => {
    const tabela = vendedoresScrollRef.current;
    const topo = vendedoresTopScrollRef.current;
    if (!tabela || !topo) return;

    let frame = 0;
    const atualizarLargura = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setVendedoresScrollWidth(tabela.scrollWidth);
        topo.scrollLeft = tabela.scrollLeft;
      });
    };

    const sincronizarTopo = () => {
      topo.scrollLeft = tabela.scrollLeft;
    };

    tabela.addEventListener('scroll', sincronizarTopo, { passive: true });
    atualizarLargura();

    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(atualizarLargura) : null;
    resizeObserver?.observe(tabela);
    const tableElement = tabela.querySelector('table');
    if (tableElement) resizeObserver?.observe(tableElement);
    window.addEventListener('resize', atualizarLargura);

    return () => {
      cancelAnimationFrame(frame);
      tabela.removeEventListener('scroll', sincronizarTopo);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', atualizarLargura);
    };
  }, [vendedoresRanking.length, isLoading]);

  function handleSort(key: string) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  }

  function handleSortVendedores(key: string) {
    if (sortKeyVendedores === key) {
      setSortDirVendedores((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKeyVendedores(key);
      setSortDirVendedores('desc');
    }
  }

  function handleSortProdutos(key: string) {
    if (sortKeyProdutos === key) {
      setSortDirProdutos((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKeyProdutos(key);
      setSortDirProdutos('desc');
    }
  }

  function criarLinhaTotalComparativo(): LinhaComparativo | null {
    if (!comparativo) return null;

    const metaTotal = comparativo.filiais.reduce((s, f) => s + f.meta.valor, 0);
    const debitoMetaTotal = linhas.reduce((s, f) => s + (f.debitoMeta || 0), 0);
    const devolucoesValorTotal = comparativo.filiais.reduce((s, f) => s + f.devolucoes.valor, 0);
    const devolucoesQtdeTotal = comparativo.filiais.reduce((s, f) => s + f.devolucoes.qtde, 0);
    const clientesNovosTotal = comparativo.filiais.reduce((s, f) => s + f.clientes_novos.qtde, 0);
    const faturamentoClientesNovosTotal = comparativo.filiais.reduce((s, f) => s + f.clientes_novos.faturamento, 0);

    return {
      branch_code: 0,
      branch_name: 'TOTAL',
      atual: {
        ...comparativo.total.atual,
        pct_tt_faturamento: 100,
        pct_tt_pecas: 100,
      },
      ano_anterior: comparativo.total.ano_anterior,
      variacao: {
        faturamento: comparativo.total.variacao.faturamento.percentual,
        pecas: comparativo.total.variacao.pecas.percentual,
        transacoes: comparativo.total.variacao.transacoes.percentual,
        clientes: comparativo.total.variacao.clientes.percentual,
        pm: comparativo.total.variacao.pm.percentual,
        tm: comparativo.total.variacao.tm.percentual,
        tm_cliente: 0,
        pa: comparativo.total.variacao.pa.percentual,
        pac: 0,
      },
      devolucoes: { valor: devolucoesValorTotal, qtde: devolucoesQtdeTotal, pct: 0 },
      clientes_novos: { qtde: clientesNovosTotal, faturamento: faturamentoClientesNovosTotal, pct: 0 },
      meta: { valor: metaTotal, pct: 0, meta_dia: 0 },
      proj: projecao
        ? {
            branch_code: 0,
            branch_name: 'TOTAL',
            realizado: projecao.total.realizado,
            caminhada: 0,
            projecao: projecao.total.projecao,
            falta: projecao.total.falta,
            ano_anterior_completo: projecao.total.ano_anterior_completo,
            variacao_vs_ano_anterior: projecao.total.variacao_vs_ano_anterior,
          }
        : undefined,
      bateMeta: null,
      debitoMeta: debitoMetaTotal,
      isTotal: true,
    };
  }


  // Retorna string formatada para uso visual (ex: "12,3%")
  function formatarPercentualExportacao(value: number): string {
    return `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)}%`;
  }

  // Retorna numero arredondado para export Excel (ex: 12.3)
  function percentualNumerico(value: number): number | string {
    if (!Number.isFinite(value)) return '';
    return Math.round(value * 10) / 10;
  }

  // Retorna numero arredondado para export Excel (ex: 1234.56)
  function valorNumerico(value: number | null | undefined): number | string {
    if (value === null || value === undefined || !Number.isFinite(value)) return '';
    return Math.round(value * 100) / 100;
  }

  function calcularPctProjecao(projecaoValor: number | undefined, metaValor: number): number | null {
    return metaValor > 0 && typeof projecaoValor === 'number' ? (projecaoValor / metaValor) * 100 : null;
  }

  function renderBadgeAtingimentoMeta(pct: number) {
    const atingimento = Math.max(0, pct);
    const variant = atingimento >= 100 ? 'success' : atingimento > 90 ? 'warning' : 'danger';

    return (
      <Badge variant={variant}>
        {formatarPercentualExportacao(atingimento)}
      </Badge>
    );
  }

  // Extrai apenas nome e sobrenome (primeiro e segundo nome)
  function getNomeSobrenome(nomeCompleto: string): string {
    const partes = nomeCompleto.trim().split(/\s+/);
    if (partes.length <= 2) return nomeCompleto;
    return `${partes[0]} ${partes[1]}`;
  }

  function getLojasVendedor(vendedor: { branch_codes?: number[]; branch_names?: string[] }): { label: string; title: string } {
    const codes = vendedor.branch_codes || [];
    const labels = codes.map((code) => LOJA_LABELS[code] || `${code} ${FILIAIS[code] || 'LOJA'}`);
    return {
      label: labels.length > 0 ? labels.join(', ') : '-',
      title: (vendedor.branch_names || codes.map((code) => FILIAIS[code] || `Filial ${code}`)).join(', '),
    };
  }

  function exportarComparativo() {
    const linhaTotal = criarLinhaTotalComparativo();
    const linhasExportacao = linhaTotal ? [...linhas, linhaTotal] : linhas;

    const colunas: ExcelColumn[] = [
      { key: 'branch_name', header: 'Filial', width: 20, type: 'text' },
      { key: 'meta_valor', header: 'Meta', width: 14, type: 'currency' },
      { key: 'faturamento', header: 'Faturamento', width: 14, type: 'currency' },
      { key: 'pct_meta', header: '% Meta', width: 10, type: 'percent' },
      { key: 'fat_ant', header: 'Fat. Ant.', width: 14, type: 'currency' },
      { key: 'var_fat', header: 'Var % Fat.', width: 12, type: 'percent' },
      { key: 'pct_tt_fat', header: '%TT Fat.', width: 10, type: 'percent' },
      { key: 'projecao', header: 'Projecao', width: 14, type: 'currency' },
      { key: 'pct_proj', header: '% Proj', width: 10, type: 'percent' },
      { key: 'pa', header: 'PA', width: 8, type: 'number' },
      { key: 'pa_ant', header: 'PA Ant.', width: 8, type: 'number' },
      { key: 'var_pa', header: 'Var % PA', width: 10, type: 'percent' },
      { key: 'tm', header: 'TM', width: 12, type: 'currency' },
      { key: 'tm_ant', header: 'TM Ant.', width: 12, type: 'currency' },
      { key: 'var_tm', header: 'Var % TM', width: 10, type: 'percent' },
      { key: 'meta_dia', header: 'Meta Dia', width: 12, type: 'currency' },
      { key: 'pecas', header: 'Pecas', width: 10, type: 'number' },
      { key: 'pecas_ant', header: 'Pecas Ant.', width: 10, type: 'number' },
      { key: 'debito_meta', header: 'Debito Meta', width: 14, type: 'currency' },
      { key: 'pct_tt_pecas', header: '%TT Pecas', width: 10, type: 'percent' },
      { key: 'var_pecas', header: 'Var % Pecas', width: 12, type: 'percent' },
      { key: 'pm', header: 'PM', width: 12, type: 'currency' },
      { key: 'pm_ant', header: 'PM Ant.', width: 12, type: 'currency' },
      { key: 'var_pm', header: 'Var % PM', width: 10, type: 'percent' },
      { key: 'clientes', header: 'Clientes', width: 10, type: 'number' },
      { key: 'clientes_ant', header: 'Clientes Ant.', width: 12, type: 'number' },
      { key: 'var_clientes', header: 'Var % Clientes', width: 14, type: 'percent' },
      { key: 'atendimento', header: 'Atendimento', width: 12, type: 'number' },
      { key: 'atend_ant', header: 'Atend. Ant.', width: 12, type: 'number' },
      { key: 'var_atend', header: 'Var % Atend.', width: 12, type: 'percent' },
      { key: 'devolucoes', header: 'Devolucoes', width: 14, type: 'currency' },
      { key: 'qtde_dev', header: 'Qtde Dev', width: 10, type: 'number' },
      { key: 'pct_dev', header: '% Dev', width: 10, type: 'percent' },
      { key: 'pct_cn', header: '% CN', width: 10, type: 'percent' },
      { key: 'clientes_novos', header: 'Clientes Novos', width: 14, type: 'number' },
      { key: 'fat_cn', header: 'Fat. CN', width: 14, type: 'currency' },
      { key: 'vs_ano_ant', header: 'Vs Ano Ant.', width: 12, type: 'percent' },
      { key: 'bate_meta', header: 'Bate Meta', width: 10, type: 'text' },
    ];

    const dados = linhasExportacao.map(f => {
      const pctProj = calcularPctProjecao(f.proj?.projecao, f.meta.valor);
      return {
        branch_name: f.branch_name,
        meta_valor: valorNumerico(f.meta.valor),
        faturamento: valorNumerico(f.atual.faturamento),
        pct_meta: f.isTotal ? '' : percentualNumerico(Math.max(0, f.meta.pct)),
        fat_ant: valorNumerico(f.ano_anterior.faturamento),
        var_fat: percentualNumerico(f.variacao.faturamento),
        pct_tt_fat: percentualNumerico(f.atual.pct_tt_faturamento),
        projecao: f.proj ? valorNumerico(f.proj.projecao) : '',
        pct_proj: pctProj === null ? '' : percentualNumerico(pctProj),
        pa: f.atual.pa,
        pa_ant: f.ano_anterior.pa,
        var_pa: f.isTotal ? '' : percentualNumerico(f.variacao.pa),
        tm: valorNumerico(f.atual.tm),
        tm_ant: valorNumerico(f.ano_anterior.tm),
        var_tm: f.isTotal ? '' : percentualNumerico(f.variacao.tm),
        meta_dia: !f.isTotal && f.meta.meta_dia > 0 ? valorNumerico(f.meta.meta_dia) : '',
        pecas: f.atual.pecas,
        pecas_ant: f.ano_anterior.pecas,
        debito_meta: valorNumerico(f.debitoMeta),
        pct_tt_pecas: percentualNumerico(f.atual.pct_tt_pecas),
        var_pecas: percentualNumerico(f.variacao.pecas),
        pm: valorNumerico(f.atual.pm),
        pm_ant: valorNumerico(f.ano_anterior.pm),
        var_pm: percentualNumerico(f.variacao.pm),
        clientes: f.atual.clientes,
        clientes_ant: f.ano_anterior.clientes,
        var_clientes: f.isTotal ? '' : percentualNumerico(f.variacao.clientes),
        atendimento: f.atual.transacoes,
        atend_ant: f.ano_anterior.transacoes,
        var_atend: percentualNumerico(f.variacao.transacoes),
        devolucoes: valorNumerico(f.devolucoes.valor),
        qtde_dev: f.devolucoes.qtde,
        pct_dev: f.isTotal ? '' : percentualNumerico(f.devolucoes.pct),
        pct_cn: f.isTotal ? '' : percentualNumerico(f.clientes_novos.pct),
        clientes_novos: f.clientes_novos.qtde,
        fat_cn: valorNumerico(f.clientes_novos.faturamento),
        vs_ano_ant: f.proj ? percentualNumerico(f.proj.variacao_vs_ano_anterior) : '',
        bate_meta: f.isTotal || f.bateMeta === null ? '' : f.bateMeta ? 'Sim' : 'Nao',
      };
    });

    exportMultiSheetExcel(`comparativo-filiais-${dataInicio}-a-${dataFim}`, [
      {
        sheetName: 'Comparativo por filial',
        columns: colunas,
        data: dados,
        title: `Comparativo por Filial - ${dataInicio} a ${dataFim}`,
      },
    ]);
  }

  function exportarRankingVendedores() {
    const colunas: ExcelColumn[] = [
      { key: 'posicao', header: '#', width: 6, type: 'number' },
      { key: 'lojas', header: 'Loja', width: 18, type: 'text' },
      { key: 'seller_name', header: 'Vendedor', width: 25, type: 'text' },
      { key: 'faturamento', header: 'Faturamento', width: 14, type: 'currency' },
      { key: 'meta', header: 'Meta', width: 14, type: 'currency' },
      { key: 'debito_meta', header: 'Debito', width: 14, type: 'currency' },
      { key: 'pct_meta', header: '% Meta', width: 10, type: 'percent' },
      { key: 'pct_proj', header: '% Proj', width: 10, type: 'percent' },
      { key: 'pa', header: 'PA', width: 8, type: 'number' },
      { key: 'tm', header: 'TM', width: 12, type: 'currency' },
    ];

    const dados = vendedoresRanking.map((v, i) => ({
      posicao: v.is_geral ? '' : i + 1,
      lojas: getLojasVendedor(v).label,
      seller_name: v.seller_name,
      faturamento: valorNumerico(v.faturamento),
      meta: valorNumerico(v.meta),
      debito_meta: valorNumerico(v.debito_meta),
      pct_meta: v.meta > 0 ? percentualNumerico(v.pct_meta) : '',
      pct_proj: v.meta > 0 && v.projecao !== null ? percentualNumerico(v.pct_proj) : '',
      pa: Math.round(v.pa * 100) / 100,
      tm: valorNumerico(v.tm),
    }));

    const totais: Record<string, number | string> = {
      posicao: '',
      lojas: '',
      seller_name: 'TOTAL',
      faturamento: valorNumerico(totaisVendedoresRanking.faturamento),
      meta: valorNumerico(totaisVendedoresRanking.meta),
      debito_meta: valorNumerico(totaisVendedoresRanking.debitoMeta),
      pct_meta: percentualNumerico(totaisVendedoresRanking.pctMeta),
      pct_proj: percentualNumerico(totaisVendedoresRanking.pctProj),
      pa: Math.round(totaisVendedoresRanking.pa * 100) / 100,
      tm: valorNumerico(totaisVendedoresRanking.tm),
    };

    exportMultiSheetExcel(`ranking-vendedores-${dataInicio}-a-${dataFim}`, [
      {
        sheetName: 'Ranking vendedores',
        columns: colunas,
        data: dados,
        title: `Ranking de Vendedores - ${dataInicio} a ${dataFim}`,
        totals: totais,
      },
    ]);
  }
  function exportarTopProdutos() {
    const lista = produtosOrdenados;
    const colunas: ExcelColumn[] = [
      { header: 'Referência', key: 'referencia', width: 18 },
      { header: 'Produto', key: 'nome', width: 40 },
      { header: 'Qtd vendida', key: 'quantidade', width: 12 },
      { header: 'Valor', key: 'valor', width: 14 },
      ...filiaisEstoque.map(f => ({ header: `Estoque ${f.label}`, key: `est_${f.branchCode}`, width: 10 })),
      { header: 'Estoque total empresa', key: 'est_total', width: 14 },
    ];
    const dados = lista.map(p => ({
      referencia: p.referencia, nome: p.nome, quantidade: p.quantidade, valor: p.valor,
      ...Object.fromEntries(filiaisEstoque.map(f => [`est_${f.branchCode}`, estoqueReferencia(p.referencia, f.branchCode)])),
      est_total: estoqueTotalReferencia(p.referencia),
    }));
    const totais = {
      referencia: 'TOTAL', nome: '',
      quantidade: lista.reduce((s, p) => s + p.quantidade, 0),
      valor: Math.round(lista.reduce((s, p) => s + p.valor, 0) * 100) / 100,
      ...Object.fromEntries(filiaisEstoque.map(f => [`est_${f.branchCode}`, lista.reduce((s, p) => s + estoqueReferencia(p.referencia, f.branchCode), 0)])),
      est_total: lista.reduce((s, p) => s + estoqueTotalReferencia(p.referencia), 0),
    };
    exportMultiSheetExcel(`top-produtos-${dataInicio}-a-${dataFim}`, [
      { sheetName: 'Top produtos', columns: colunas, data: dados, title: `Top Produtos - ${dataInicio} a ${dataFim} (estoque físico de hoje)`, totals: totais },
    ]);
  }

  function ThSort({ label, sortKeyName, align = 'right', title }: { label: string; sortKeyName: string; align?: 'left' | 'right' | 'center'; title?: string }) {
    const active = sortKey === sortKeyName || (sortKeyName === 'branch_name' && !sortKey);
    const justifyClass = align === 'left' ? 'justify-start' : align === 'center' ? 'justify-center' : 'justify-end';
    return (
      <TableCell
        isHeader
        align={align}
        title={title}
        className={`whitespace-nowrap cursor-pointer select-none transition-colors ${active ? 'bg-gray-100' : 'hover:bg-gray-50'}`}
        onClick={() => handleSort(sortKeyName)}
      >
        <span className={`flex items-center gap-1 ${justifyClass}`}>
          {label}
          {active ? (
            <span className="text-xs">{sortDir === 'asc' ? '▲' : '▼'}</span>
          ) : (
            <span className="text-xs text-gray-300">▼</span>
          )}
        </span>
      </TableCell>
    );
  }

  function ThSortVendedores({ label, sortKeyName, align = 'right' }: { label: string; sortKeyName: string; align?: 'left' | 'right' | 'center' }) {
    const active = sortKeyVendedores === sortKeyName;
    const justifyClass = align === 'left' ? 'justify-start' : align === 'center' ? 'justify-center' : 'justify-end';
    return (
      <TableCell
        isHeader
        align={align}
        className={`whitespace-nowrap cursor-pointer select-none transition-colors ${active ? 'bg-gray-100' : 'hover:bg-gray-50'}`}
        onClick={() => handleSortVendedores(sortKeyName)}
      >
        <span className={`flex items-center gap-1 ${justifyClass}`}>
          {label}
          {active ? (
            <span className="text-xs">{sortDirVendedores === 'asc' ? '▲' : '▼'}</span>
          ) : (
            <span className="text-xs text-gray-300">▼</span>
          )}
        </span>
      </TableCell>
    );
  }

  function ThSortProdutos({ label, sortKeyName, align = 'right', divisor = false }: { label: string; sortKeyName: string; align?: 'left' | 'right' | 'center'; divisor?: boolean }) {
    const active = sortKeyProdutos === sortKeyName;
    const justifyClass = align === 'left' ? 'justify-start' : align === 'center' ? 'justify-center' : 'justify-end';
    return (
      <TableCell
        isHeader
        align={align}
        className={`whitespace-nowrap cursor-pointer select-none transition-colors ${active ? 'bg-gray-100' : 'hover:bg-gray-50'} ${divisor ? 'border-l border-gray-200' : ''} ${sortKeyName.startsWith('estoque_') ? '!px-2 !text-[11px]' : ''}`}
        onClick={() => handleSortProdutos(sortKeyName)}
      >
        <span className={`flex items-center gap-1 ${justifyClass}`}>
          {label}
          {active ? (
            <span className="text-xs">{sortDirProdutos === 'asc' ? '▲' : '▼'}</span>
          ) : (
            <span className="text-xs text-gray-300">▼</span>
          )}
        </span>
      </TableCell>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">Dashboard de Vendas</h1>

        {/* Filtros */}
        <div className="flex flex-wrap items-end gap-3">
          <Input
            type="date"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            label="Inicio"
            className="w-36"
          />
          <Input
            type="date"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            label="Fim"
            className="w-36"
          />
          <DiasExcluidosPicker
            dataInicio={dataInicio}
            dataFim={dataFim}
            diasExcluidos={diasExcluidos}
            onChange={setDiasExcluidos}
            label="Dias"
            className="w-52"
          />
          <FilialMultiSelect
            selected={filiaisSelecionadas}
            onChange={setFiliaisSelecionadas}
            options={filialOptions}
            label="Filial"
            className="w-52"
          />
          <Button onClick={carregarDados} isLoading={isLoading}>
            Atualizar
          </Button>
        </div>
      </div>

      {/* Filtros de Produto (classificacao) */}
      {classificacoes.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          {classificacoes.map((dim) => (
            <ClassificacaoMultiSelect
              key={dim.chave}
              label={dim.label}
              options={dim.opcoes.map((o) => ({ value: o.valor, label: o.valor }))}
              selected={produtoFiltro[dim.chave as keyof ProdutoFiltro] || []}
              onChange={(valores) => atualizarProdutoFiltro(dim.chave as keyof ProdutoFiltro, valores)}
              className="w-44"
            />
          ))}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <KPICard
          title="Venda"
          value={formatMoney(vendas?.total?.faturamento || 0)}
          variation={comparativo?.total?.variacao?.faturamento?.percentual}
          color="red"
          valueSize="xs"
          isLoading={isLoading}
        />
        <KPICard
          title="Quantidade"
          value={formatNumber(vendas?.total?.pecas || 0)}
          variation={comparativo?.total?.variacao?.pecas?.percentual}
          color="green"
          valueSize="xs"
          isLoading={isLoading}
        />
        <KPICard
          title="TKM"
          value={formatMoney(vendas?.total?.tm || 0)}
          variation={comparativo?.total?.variacao?.tm?.percentual}
          color="yellow"
          valueSize="xs"
          isLoading={isLoading}
        />
        <KPICard
          title="PA"
          value={(vendas?.total?.pa || 0).toFixed(2)}
          variation={comparativo?.total?.variacao?.pa?.percentual}
          color="purple"
          valueSize="xs"
          isLoading={isLoading}
        />
        <KPICard
          title="Atendimento"
          value={formatNumber(vendas?.total?.transacoes || 0)}
          variation={comparativo?.total?.variacao?.transacoes?.percentual}
          color="blue"
          valueSize="xs"
          isLoading={isLoading}
        />
        <KPICard
          title="Clientes"
          value={formatNumber(vendas?.total?.clientes || 0)}
          variation={comparativo?.total?.variacao?.clientes?.percentual}
          color="red"
          valueSize="xs"
          isLoading={isLoading}
          valueAction={
            <button
              type="button"
              onClick={exportarClientes}
              disabled={isLoading || exportandoClientes || !token || !filtroClientesCarregado}
              aria-label="Baixar clientes em Excel"
              aria-busy={exportandoClientes}
              title="Baixar clientes com vendas ou devoluções no período, por loja"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded text-[11px] text-gray-500 transition-colors hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M5 16v4h14v-4" />
              </svg>
              {exportandoClientes ? 'Gerando Excel…' : 'Excel'}
            </button>
          }
        />
        <KPICard
          title="Preco Medio"
          value={formatMoney(vendas?.total?.pm || 0)}
          variation={comparativo?.total?.variacao?.pm?.percentual}
          color="green"
          valueSize="xs"
          isLoading={isLoading}
        />
      </div>

      {/* Gráficos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>
              {graficoVendasModo === 'semana'
                ? 'Media por Dia da Semana'
                : 'Vendas Diarias'}
            </CardTitle>
            <div className="inline-grid grid-cols-2 overflow-hidden rounded-lg border border-gray-300 bg-white shadow-sm">
              {[
                { value: 'dia', label: 'DIA' },
                { value: 'semana', label: 'SEMANA' },
              ].map((modo) => {
                const ativo = graficoVendasModo === modo.value;
                return (
                  <button
                    key={modo.value}
                    type="button"
                    onClick={() => setGraficoVendasModo(modo.value as 'dia' | 'semana')}
                    className={ativo
                      ? 'min-w-20 bg-[var(--bbtk-red)] px-3 py-2 text-xs font-bold text-white'
                      : 'min-w-20 px-3 py-2 text-xs font-bold text-gray-600 hover:bg-gray-50'}
                  >
                    {modo.label}
                  </button>
                );
              })}
            </div>
          </CardHeader>
          <LoadingOverlay active={isLoading}>
            <LineChart
              data={vendasDiarias?.dados || []}
              granularidade={graficoVendasModo === 'semana' ? 'horario' : mesUnico ? 'diario' : 'mensal'}
            />
          </LoadingOverlay>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Vendas por Filial</CardTitle>
          </CardHeader>
          <div className="mb-4 pb-4 border-b border-gray-100">
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Total</p>
            <p className="text-sm font-bold text-gray-900">{formatMoney(vendas?.total?.faturamento || 0)}</p>
          </div>
          <LoadingOverlay active={isLoading}>
            <div className={AREA_GRAFICO_HORIZONTAL} role="region" aria-label="Gráfico de vendas por filial" tabIndex={0}>
              <BarChart data={dadosBarras} horizontal />
            </div>
          </LoadingOverlay>
        </Card>
      </div>

      {/* Tabela de Filiais - todas as colunas */}
      <Card>
        <CardHeader>
          <CardTitle>Comparativo por Filial</CardTitle>
          <Button variant="secondary" size="sm" onClick={exportarComparativo}>
            Exportar Excel
          </Button>
        </CardHeader>
        <LoadingOverlay active={isLoading}>
        <div className="relative">
        <button
          type="button"
          aria-label="Rolar tabela para a esquerda"
          onClick={() => rolarComparativo('esquerda')}
          className="absolute -left-4 top-1/2 -translate-y-1/2 z-20 text-gray-300 hover:text-gray-600 text-2xl leading-none transition-colors"
        >
          ‹
        </button>
        <button
          type="button"
          aria-label="Rolar tabela para a direita"
          onClick={() => rolarComparativo('direita')}
          className="absolute -right-4 top-1/2 -translate-y-1/2 z-20 text-gray-300 hover:text-gray-600 text-2xl leading-none transition-colors"
        >
          ›
        </button>
        <div
          ref={comparativoTopScrollRef}
          onScroll={sincronizarComparativoPeloTopo}
          className="mb-2 overflow-x-auto overflow-y-hidden"
        >
          <div style={{ width: comparativoScrollWidth || '100%', height: 1 }} />
        </div>
        <Table ref={comparativoScrollRef} className="[scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <TableHead>
            <TableRow>
              <ThSort label="Filial" sortKeyName="branch_name" align="left" />
              <ThSort label="Meta" sortKeyName="meta" />
              <ThSort label="Faturamento" sortKeyName="faturamento" />
              <ThSort label="% Meta" sortKeyName="pct_meta" align="center" />
              <ThSort label="Fat. Ant." sortKeyName="fat_ant" />
              <ThSort label="Var %" sortKeyName="var_faturamento" align="center" />
              <ThSort label="%TT" sortKeyName="pct_tt_faturamento" align="center" />
              <ThSort label="Projecao" sortKeyName="projecao" />
              <ThSort label="% Proj" sortKeyName="pct_proj" align="center" />
              <ThSort label="PA" sortKeyName="pa" />
              <ThSort label="PA Ant." sortKeyName="pa_ant" />
              <ThSort label="Var %" sortKeyName="var_pa" align="center" />
              <ThSort label="TM" sortKeyName="tm" />
              <ThSort label="TM Ant." sortKeyName="tm_ant" />
              <ThSort label="Var %" sortKeyName="var_tm" align="center" />
              <ThSort
                label="Meta Dia"
                sortKeyName="meta_dia"
                title="Meta diária planejada para a data final do filtro. 60% da meta mensal nos dias 1 a 15 e 40% do dia 16 ao fim do mês, em dias corridos."
              />
              <ThSort label="Pecas" sortKeyName="pecas" />
              <ThSort label="Pecas Ant." sortKeyName="pecas_ant" />
              <ThSort label="Debito p/ Meta" sortKeyName="debito_meta" />
              <ThSort label="%TT" sortKeyName="pct_tt_pecas" align="center" />
              <ThSort label="Var %" sortKeyName="var_pecas" align="center" />
              <ThSort label="PM" sortKeyName="pm" />
              <ThSort label="PM Ant." sortKeyName="pm_ant" />
              <ThSort label="Var %" sortKeyName="var_pm" align="center" />
              <ThSort label="Clientes" sortKeyName="clientes" />
              <ThSort label="Clientes Ant." sortKeyName="clientes_ant" />
              <ThSort label="Var %" sortKeyName="var_clientes" align="center" />
              <ThSort label="Atendimento" sortKeyName="atendimento" />
              <ThSort label="Atend. Ant." sortKeyName="atendimento_ant" />
              <ThSort label="Var %" sortKeyName="var_atendimento" align="center" />
              <ThSort label="Devolucoes" sortKeyName="devolucoes_valor" />
              <ThSort label="Qtde Dev" sortKeyName="devolucoes_qtde" />
              <ThSort label="% Dev" sortKeyName="devolucoes_pct" align="center" />
              <ThSort label="% CN" sortKeyName="pct_cn" align="center" />
              <ThSort label="Clientes Novos" sortKeyName="clientes_novos" />
              <ThSort label="Faturamento CN" sortKeyName="faturamento_cn" />
              <ThSort label="Vs Ano Ant." sortKeyName="vs_ano_ant" align="center" />
              <TableCell isHeader align="center" className="whitespace-nowrap">Bate Meta</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {linhas.map((f) => {
              const proj = f.proj;
              const bateMeta = f.bateMeta;
              return (
                <TableRow
                  key={f.branch_code}
                  onClick={() => setFiliaisSelecionadas([f.branch_code])}
                >
                  <TableCell className="font-medium whitespace-nowrap sticky left-0 bg-white">{f.branch_name}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{f.meta.valor > 0 ? formatMoney(f.meta.valor) : '-'}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatMoney(f.atual.faturamento)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap">
                    {f.meta.valor > 0 ? renderBadgeAtingimentoMeta(f.meta.pct) : '-'}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatMoney(f.ano_anterior.faturamento)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.faturamento} /></TableCell>
                  <TableCell align="center" className="whitespace-nowrap text-gray-500">{f.atual.pct_tt_faturamento.toFixed(1)}%</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{proj ? formatMoney(proj.projecao) : '-'}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap">
                    {(() => {
                      const pctProj = calcularPctProjecao(proj?.projecao, f.meta.valor);
                      return pctProj === null ? '-' : renderBadgeAtingimentoMeta(pctProj);
                    })()}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{f.atual.pa.toFixed(2)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{f.ano_anterior.pa.toFixed(2)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.pa} /></TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatMoney(f.atual.tm)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatMoney(f.ano_anterior.tm)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.tm} /></TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{f.meta.meta_dia > 0 ? formatMoney(f.meta.meta_dia) : '-'}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatNumber(f.atual.pecas)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatNumber(f.ano_anterior.pecas)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{f.debitoMeta === null ? '-' : formatMoney(f.debitoMeta)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap text-gray-500">{f.atual.pct_tt_pecas.toFixed(1)}%</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.pecas} /></TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatMoney(f.atual.pm)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatMoney(f.ano_anterior.pm)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.pm} /></TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatNumber(f.atual.clientes)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatNumber(f.ano_anterior.clientes)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.clientes} /></TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatNumber(f.atual.transacoes)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatNumber(f.ano_anterior.transacoes)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={f.variacao.transacoes} /></TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatMoney(f.devolucoes.valor)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatNumber(f.devolucoes.qtde)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap">
                    <Badge variant={f.devolucoes.pct > 10 ? 'danger' : f.devolucoes.pct > 5 ? 'warning' : 'default'}>
                      {f.devolucoes.pct.toFixed(1)}%
                    </Badge>
                  </TableCell>
                  <TableCell align="center" className="whitespace-nowrap text-gray-500">{f.clientes_novos.pct.toFixed(1)}%</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatNumber(f.clientes_novos.qtde)}</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{formatMoney(f.clientes_novos.faturamento)}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap">
                    {proj ? <VariationBadge value={proj.variacao_vs_ano_anterior} /> : '-'}
                  </TableCell>
                  <TableCell align="center" className="whitespace-nowrap">
                    {bateMeta === null ? '-' : (
                      <Badge variant={bateMeta ? 'success' : 'danger'}>{bateMeta ? 'Sim' : 'Nao'}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {/* Linha de Total */}
            {comparativo && (
              <TableRow isHighlighted>
                <TableCell className="font-bold whitespace-nowrap sticky left-0 bg-yellow-50">TOTAL</TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {formatMoney(comparativo.filiais.reduce((s, f) => s + f.meta.valor, 0))}
                </TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{formatMoney(comparativo.total.atual.faturamento)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap">
                  {(() => {
                    const metaTotal = comparativo.filiais.reduce((s, f) => s + f.meta.valor, 0);
                    const pctMetaTotal = metaTotal > 0 ? (comparativo.total.atual.faturamento / metaTotal) * 100 : 0;
                    return metaTotal > 0 ? renderBadgeAtingimentoMeta(pctMetaTotal) : '-';
                  })()}
                </TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatMoney(comparativo.total.ano_anterior.faturamento)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.faturamento.percentual} /></TableCell>
                <TableCell align="center" className="whitespace-nowrap">100%</TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {projecao ? formatMoney(projecao.total.projecao) : '-'}
                </TableCell>
                <TableCell align="center" className="whitespace-nowrap">
                  {(() => {
                    const metaTotal = comparativo.filiais.reduce((s, f) => s + f.meta.valor, 0);
                    const pctProjTotal = calcularPctProjecao(projecao?.total.projecao, metaTotal);
                    return pctProjTotal === null ? '-' : renderBadgeAtingimentoMeta(pctProjTotal);
                  })()}
                </TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{comparativo.total.atual.pa.toFixed(2)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{comparativo.total.ano_anterior.pa.toFixed(2)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.pa.percentual} /></TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{formatMoney(comparativo.total.atual.tm)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatMoney(comparativo.total.ano_anterior.tm)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.tm.percentual} /></TableCell>
                <TableCell align="right" className="whitespace-nowrap">-</TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{formatNumber(comparativo.total.atual.pecas)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatNumber(comparativo.total.ano_anterior.pecas)}</TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {formatMoney(linhas.reduce((s, f) => s + (f.debitoMeta || 0), 0))}
                </TableCell>
                <TableCell align="center" className="whitespace-nowrap">100%</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.pecas.percentual} /></TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{formatMoney(comparativo.total.atual.pm)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatMoney(comparativo.total.ano_anterior.pm)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.pm.percentual} /></TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{formatNumber(comparativo.total.atual.clientes)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatNumber(comparativo.total.ano_anterior.clientes)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.clientes.percentual} /></TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">{formatNumber(comparativo.total.atual.transacoes)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap text-gray-500">{formatNumber(comparativo.total.ano_anterior.transacoes)}</TableCell>
                <TableCell align="center" className="whitespace-nowrap"><VariationBadge value={comparativo.total.variacao.transacoes.percentual} /></TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {formatMoney(comparativo.filiais.reduce((s, f) => s + f.devolucoes.valor, 0))}
                </TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {formatNumber(comparativo.filiais.reduce((s, f) => s + f.devolucoes.qtde, 0))}
                </TableCell>
                <TableCell align="center" className="whitespace-nowrap">-</TableCell>
                <TableCell align="center" className="whitespace-nowrap">-</TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {formatNumber(comparativo.filiais.reduce((s, f) => s + f.clientes_novos.qtde, 0))}
                </TableCell>
                <TableCell align="right" className="font-bold whitespace-nowrap">
                  {formatMoney(comparativo.filiais.reduce((s, f) => s + f.clientes_novos.faturamento, 0))}
                </TableCell>
                <TableCell align="center" className="whitespace-nowrap">
                  {projecao ? <VariationBadge value={projecao.total.variacao_vs_ano_anterior} /> : '-'}
                </TableCell>
                <TableCell align="center" className="whitespace-nowrap">-</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        </div>
        </LoadingOverlay>
      </Card>

      {/* Vendedores e Produtos: Top Produtos fica EMBAIXO do ranking, em largura total, pra
          caber o estoque por filial (pedido da Renata, 24/11/2026). */}
      <div className="grid grid-cols-1 gap-6">
        {/* Ranking Vendedores */}
        <Card>
          <CardHeader className="flex-wrap gap-2">
            <CardTitle>Ranking Vendedores</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Quantidade de vendedores no ranking"
                value={limiteRankingVendedores}
                onChange={(e) => setLimiteRankingVendedores(e.target.value as '10' | '20' | 'todos')}
                options={[
                  { value: '10', label: 'TOP 10' },
                  { value: '20', label: 'TOP 20' },
                  { value: 'todos', label: 'TODOS' },
                ]}
                className="w-32"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="whitespace-nowrap"
                onClick={() => setExibirGraficoVendedores((exibir) => !exibir)}
              >
                {exibirGraficoVendedores ? 'Ver tabela' : 'Ver gráfico'}
              </Button>
              <Button variant="secondary" size="sm" onClick={exportarRankingVendedores}>
                Exportar Excel
              </Button>
            </div>
          </CardHeader>
          <LoadingOverlay active={isLoading}>
          {exibirGraficoVendedores && (
            <div className={AREA_GRAFICO_HORIZONTAL} role="region" aria-label="Gráfico de faturamento por vendedor" tabIndex={0}>
              <BarChart
                data={vendedoresRanking.map((vendedor) => ({
                  id: vendedor.is_geral ? `geral-${vendedor.branch_codes[0]}` : vendedor.seller_code,
                  name: vendedor.is_geral ? `GERAL · ${getLojasVendedor(vendedor).label}` : vendedor.seller_name,
                  value: vendedor.faturamento,
                }))}
                horizontal
              />
            </div>
          )}
          <div ref={vendedoresScrollRef} className="max-h-[600px] overflow-auto" hidden={exibirGraficoVendedores}>
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-gray-50">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold text-gray-700 whitespace-nowrap">#</th>
                  <th className="px-2 py-2 text-left font-semibold text-gray-700 whitespace-nowrap">Loja</th>
                  <th className="px-2 py-2 text-left font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('seller_name')}>
                    Vendedor {sortKeyVendedores === 'seller_name' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-2 py-2 text-right font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('faturamento')}>
                    Fat. {sortKeyVendedores === 'faturamento' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('meta')}>
                    Meta {sortKeyVendedores === 'meta' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('debito_meta')}>
                    Debito {sortKeyVendedores === 'debito_meta' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-3 py-2 text-center font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('pct_meta')}>
                    % Meta {sortKeyVendedores === 'pct_meta' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-3 py-2 text-center font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('pct_proj')}>
                    % Proj {sortKeyVendedores === 'pct_proj' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-2 py-2 text-right font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('pa')}>
                    PA {sortKeyVendedores === 'pa' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th className="px-3 py-2 text-right font-semibold text-gray-700 whitespace-nowrap cursor-pointer hover:bg-gray-100" onClick={() => handleSortVendedores('tm')}>
                    TM {sortKeyVendedores === 'tm' ? (sortDirVendedores === 'asc' ? '▲' : '▼') : ''}
                  </th>
                </tr>
              </thead>
              <tbody>
                {vendedoresRanking.map((v, i) => {
                  const lojas = getLojasVendedor(v);
                  return (
                    <tr key={v.is_geral ? `geral-${v.branch_codes[0]}` : v.seller_code} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="px-3 py-2">
                        {v.is_geral ? '–' : i < 3 ? (
                          <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold text-white ${
                            i === 0 ? 'bg-yellow-500' : i === 1 ? 'bg-gray-400' : 'bg-orange-400'
                          }`}>
                            {i + 1}
                          </span>
                        ) : (
                          <span className="text-gray-500">{i + 1}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-left">
                        <span
                          className="inline-flex rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600"
                          title={lojas.title}
                        >
                          {lojas.label}
                        </span>
                      </td>
                      <td className="px-2 py-1 font-medium whitespace-nowrap">
                        <span className="text-xs" title={v.seller_name}>{getNomeSobrenome(v.seller_name)}</span>
                      </td>
                      <td className="px-2 py-2 text-right text-xs">{formatMoney(v.faturamento)}</td>
                      <td className="px-3 py-2 text-right">{v.meta > 0 ? formatMoney(v.meta) : '-'}</td>
                      <td className="px-3 py-2 text-right">{v.meta > 0 ? formatMoney(v.debito_meta) : '-'}</td>
                      <td className="px-3 py-2 text-center">{v.meta > 0 ? renderBadgeAtingimentoMeta(v.pct_meta) : '-'}</td>
                      {/* Sem projecao (periodo de varios meses ou mes fechado) mostra "-"
                          em vez de um badge de 0%, que leria como "projecao zerada". */}
                      <td className="px-3 py-2 text-center">{v.meta > 0 && v.projecao !== null ? renderBadgeAtingimentoMeta(v.pct_proj) : '-'}</td>
                      <td className="px-2 py-2 text-right text-xs">{v.pa.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">{formatMoney(v.tm)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {vendedoresRanking.length > 0 && (
                <tfoot className="sticky bottom-0 z-10 bg-yellow-50 border-t-2 border-gray-300">
                  <tr className="font-bold">
                    <td className="px-3 py-2">TOTAL</td>
                    <td className="px-2 py-1"></td>
                    <td className="px-2 py-1"></td>
                    <td className="px-2 py-2 text-right text-xs">{formatMoney(totaisVendedoresRanking.faturamento)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(totaisVendedoresRanking.meta)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(totaisVendedoresRanking.debitoMeta)}</td>
                    <td className="px-3 py-2 text-center">{totaisVendedoresRanking.meta > 0 ? renderBadgeAtingimentoMeta(totaisVendedoresRanking.pctMeta) : '-'}</td>
                    <td className="px-3 py-2 text-center">{totaisVendedoresRanking.meta > 0 ? renderBadgeAtingimentoMeta(totaisVendedoresRanking.pctProj) : '-'}</td>
                    <td className="px-2 py-2 text-right text-xs">{totaisVendedoresRanking.pa.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(totaisVendedoresRanking.tm)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          </LoadingOverlay>
        </Card>

        {/* Top Produtos */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Produtos</CardTitle>
              <p className="text-xs text-gray-500 mt-1">
                Estoque físico de hoje (saldo físico, sem segunda qualidade e atacado)
                {produtos?.estoque?.capturadoEm ? ` · atualizado em ${new Date(produtos.estoque.capturadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={exportarTopProdutos} disabled={!produtos?.produtos.length}>
              Exportar Excel
            </Button>
          </CardHeader>
          <LoadingOverlay active={isLoading} className="overflow-x-auto">
            <Table tableClassName="text-sm">
              <TableHead>
                <TableRow>
                  <TableCell isHeader className="!px-2 w-10" rowSpan={2}>#</TableCell>
                  <TableCell isHeader className="!py-1" colSpan={4}>Venda no período</TableCell>
                  {filiaisEstoque.length > 0 && (
                    <TableCell isHeader align="center" className="!py-1 border-l border-gray-200" colSpan={filiaisEstoque.length + 1}>
                      Estoque físico hoje
                    </TableCell>
                  )}
                </TableRow>
                <TableRow>
                  <ThSortProdutos label="Produto" sortKeyName="referencia" align="left" />
                  <ThSortProdutos label="Qtd" sortKeyName="quantidade" align="right" />
                  <ThSortProdutos label="Valor" sortKeyName="valor" align="right" />
                  <ThSortProdutos label="% Total" sortKeyName="pct_total" align="right" />
                  {filiaisEstoque.map((f, idx) => (
                    <ThSortProdutos key={f.branchCode} label={f.label} sortKeyName={`estoque_${f.branchCode}`} align="right" divisor={idx === 0} />
                  ))}
                  {filiaisEstoque.length > 0 && <ThSortProdutos label="Total empresa" sortKeyName="estoque_total" align="right" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {produtosOrdenados.map((p, i) => (
                  <TableRow key={p.referencia}>
                    <TableCell className="!px-2">
                      {i < 3 ? (
                        <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold text-white ${
                          i === 0 ? 'bg-yellow-500' : i === 1 ? 'bg-gray-400' : 'bg-orange-400'
                        }`}>
                          {i + 1}
                        </span>
                      ) : (
                        <span className="text-gray-500">{i + 1}</span>
                      )}
                    </TableCell>
                    <TableCell className="font-medium min-w-[200px]" title={`${p.referencia} - ${p.nome}`}>
                      <div className="leading-tight">
                        <div className="text-sm whitespace-nowrap">{p.referencia}</div>
                        <div className="text-xs text-gray-500 font-normal line-clamp-2 mt-0.5">
                          {p.nome}
                        </div>
                        <button type="button" aria-label={`Ver fotos da referência ${p.referencia}`}
                          className="mt-1 inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                          onClick={() => setFotosProduto({ referencia: p.referencia, codigo: p.productCode })}>
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                            <path d="M3 7h4l2-3h6l2 3h4v13H3V7Z" /><circle cx="12" cy="13" r="4" />
                          </svg>
                          Fotos
                        </button>
                      </div>
                    </TableCell>
                    <TableCell align="right" className="!px-2">{formatNumber(p.quantidade)}</TableCell>
                    <TableCell align="right" className="!px-2 whitespace-nowrap">{formatMoney(p.valor)}</TableCell>
                    <TableCell align="right" className="!px-2">
                      {vendas?.total?.faturamento ? `${((p.valor / vendas.total.faturamento) * 100).toFixed(1)}%` : '-'}
                    </TableCell>
                    {filiaisEstoque.map((f, idx) => {
                      const qtd = estoqueReferencia(p.referencia, f.branchCode);
                      return (
                        <TableCell key={f.branchCode} align="right" className={`!px-2 text-xs tabular-nums ${idx === 0 ? 'border-l border-gray-200' : ''} ${qtd <= 0 ? 'text-red-600' : ''}`}>
                          {formatNumber(qtd)}
                        </TableCell>
                      );
                    })}
                    {filiaisEstoque.length > 0 && (
                      <TableCell align="right" className="!px-2 text-xs font-semibold tabular-nums">{formatNumber(estoqueTotalReferencia(p.referencia))}</TableCell>
                    )}
                  </TableRow>
                ))}
                {(produtos?.produtos.length || 0) > 0 && (
                  <TableRow isHighlighted>
                    <TableCell className="font-bold !px-2" colSpan={2}>TOTAL</TableCell>
                    <TableCell align="right" className="font-bold !px-2">
                      {formatNumber(produtos?.produtos.reduce((sum, p) => sum + p.quantidade, 0) || 0)}
                    </TableCell>
                    <TableCell align="right" className="font-bold !px-2 whitespace-nowrap">
                      {formatMoney(produtos?.produtos.reduce((sum, p) => sum + p.valor, 0) || 0)}
                    </TableCell>
                    <TableCell align="right" className="font-bold !px-2">
                      {vendas?.total?.faturamento
                        ? `${(((produtos?.produtos.reduce((sum, p) => sum + p.valor, 0) || 0) / vendas.total.faturamento) * 100).toFixed(1)}%`
                        : '-'}
                    </TableCell>
                    {filiaisEstoque.map((f, idx) => (
                      <TableCell key={f.branchCode} align="right" className={`font-bold !px-2 tabular-nums ${idx === 0 ? 'border-l border-gray-200' : ''}`}>
                        {formatNumber((produtos?.produtos ?? []).reduce((soma, p) => soma + estoqueReferencia(p.referencia, f.branchCode), 0))}
                      </TableCell>
                    ))}
                    {filiaisEstoque.length > 0 && (
                      <TableCell align="right" className="font-bold !px-2 tabular-nums">
                        {formatNumber((produtos?.produtos ?? []).reduce((soma, p) => soma + estoqueTotalReferencia(p.referencia), 0))}
                      </TableCell>
                    )}
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </LoadingOverlay>
        </Card>
      {fotosProduto && <ProdutoImagensModal {...fotosProduto} onClose={() => setFotosProduto(null)} />}
      </div>
    </div>
  );
}
