import { prisma } from '../config/database.js';
import { Prisma } from '@prisma/client';
import { FILIAIS, EXCLUDED_BRANCH_CODES, EXCLUDED_SELLER_CODES, GERAL_SELLER_CODE } from '../config/constants.js';
import { Decimal } from '@prisma/client/runtime/library';
import * as metasService from './metas.service.js';

const EXCLUDED_BRANCH_LIST = [...EXCLUDED_BRANCH_CODES];
const EXCLUDED_SELLER_LIST = [...EXCLUDED_SELLER_CODES];
// Mesma lista sem o GERAL, para o ranking e o cadastro de metas.
const EXCLUDED_SELLER_LIST_SEM_GERAL = EXCLUDED_SELLER_LIST.filter((c) => c !== GERAL_SELLER_CODE);

// Classificacao de operacao vem do cache local (classificacao_operacoes, sincronizado
// direto de general/v2/operations na API do TOTVS) em vez de lista de operation_code
// fixa na mao. O TOTVS ja criou operacao nova (compra, consignacao, remessa, brinde)
// varias vezes sem avisar, e cada vez que isso acontece ela cai silenciosamente como
// "venda" ate alguem desconfiar de um numero errado - ja causou faturamento inflado
// mais de uma vez. O que caracteriza uma venda de verdade NUNCA e o operation_code em
// si (o TOTVS pode criar/aposentar codigo a qualquer momento) - e sempre a combinacao
// invoiceData.operationsType='S' + operationMode='4'. Devolucao e sempre 'E'+'3'.
// Operacao sem classificacao no cache (nunca sincronizada) fica de fora por padrao -
// mais seguro errar excluindo um codigo novo do que inflar faturamento silenciosamente
// (que era exatamente o comportamento antigo).
const OPERACAO_JOIN = Prisma.sql`LEFT JOIN classificacao_operacoes co ON co.operation_code = t.operation_code`;
const IS_VENDA = Prisma.sql`(co.operations_type = 'S' AND co.operation_mode = '4')`;
const IS_DEVOLUCAO = Prisma.sql`(co.operations_type = 'E' AND co.operation_mode = '3')`;

// A filial 02 abriga dois negocios distintos, separados pela DESCRICAO DA OPERACAO e
// nao por branch_code - no TOTVS os dois sao a filial 2. O 2.3 e um codigo sintetico:
// nao existe no banco, so na aplicacao, e e o mesmo que getVendasFabricaDividida ja
// devolve pra desenhar as duas linhas da tabela do dashboard.
//
// E_ATACADO/E_DPA existem pra que filtro e tabela NUNCA possam divergir: as duas linhas
// da tabela saem do mesmo par de predicados que o filtro usa. Medido em set/2026, o
// corte e bem desigual - DPA R$ 4.274,28 contra ATACADO R$ 212.577,68 -, e era por isso
// que filtrar "FABRICA" na pratica mostrava so o atacado, com o DPA sumindo no
// arredondamento.
export const FABRICA_BRANCH_CODE = 2;
export const ATACADO_BRANCH_CODE = 2.3;
const E_ATACADO = Prisma.sql`co.description ILIKE '%ATACADO%'`;
// Espelha o ELSE do CASE: descricao nula nao casa com ILIKE e portanto e DPA.
const E_DPA = Prisma.sql`(co.description NOT ILIKE '%ATACADO%' OR co.description IS NULL)`;

// HISTÓRICO: customer_code >= 110000000 já foi usado como heurística pra excluir "conta
// interna do TOTVS" (transferência entre filiais, ajuste de estoque, amostra, perda) que
// entrava como faturamento de verdade por causa das listas antigas de operation_code fixas
// e imprecisas (bug real: ~59 mil transações / R$21,6mi inflados no histórico). Essa
// heurística ficou REDUNDANTE e ativamente prejudicial depois que a classificação virou
// dinâmica e precisa (IS_VENDA/IS_DEVOLUCAO via operationsType/operationMode, sincronizado
// direto do TOTVS): uma transferência/ajuste real NUNCA tem operationsType='S'+operationMode=
// '4', então IS_VENDA já exclui ela sozinha, sem precisar olhar customer_code. Enquanto isso,
// o customer_code>=110000000 também aparece em vendas E devoluções REAIS e completas
// (status=4/Atendida) - o TOTVS usa esse código como fallback quando não há CPF/cadastro do
// cliente balcão. Excluir por customer_code jogava fora receita real dos dois lados (achado
// batendo contra o FISFL024: maio/2026 tinha R$251,96 de devolução real descartada; 17/04/2026
// tinha uma venda real de R$379,98 descartada, filial 11, cliente 110000011, op 1200 Atendida).
// Conferido no histórico inteiro (2019-2026): só 20 vendas reais nesse padrão, R$2.996,51 no
// total, nada parecido com o bug antigo - seguro remover o filtro de cliente por completo.
// Filtro reutilizado: transação não cancelada, operação de venda-ou-devolução real (a
// classificação por operationsType/operationMode já garante isso sozinha). Qualquer outra
// classificação (compra, consignação, remessa, brinde, transferência, ou operação nunca
// sincronizada) já fica fora daqui.
const SALE_OPERATION_FILTER = Prisma.sql`(${IS_VENDA} OR ${IS_DEVOLUCAO})`;
// O ETL grava net_value/quantity de devolução com o sinal que o TOTVS mandou - às vezes
// positivo, às vezes já negativo, inconsistente (confirmado em todo o historico, todas as
// filiais). Um "* -1" simples inverteria de volta pra positivo quando já vinha negativo,
// cancelando a devolução em vez de subtrair (bug real: ~R$11,27mi inflados no historico
// inteiro). ABS() normaliza pro valor absoluto antes de aplicar o sinal negativo, entao
// funciona certo independente de como o dado chegou do ETL. SALE_OPERATION_FILTER já
// garante que só sobra venda ou devolução aqui, então o ELSE é sempre venda.
const FATURAMENTO_COM_SINAL = Prisma.sql`(CASE WHEN ${IS_DEVOLUCAO} THEN -ABS(ti.net_value) ELSE ti.net_value END)`;
const PECAS_COM_SINAL = Prisma.sql`(CASE WHEN ${IS_DEVOLUCAO} THEN -ABS(ti.quantity) ELSE ti.quantity END)`;
// Só conta como "venda" (transação/cliente) quando não é devolução
const IS_SALE = IS_VENDA;
// Filtro reutilizado: filial de venda (exclui filiais em EXCLUDED_BRANCH_CODES, se houver)
const STORE_BRANCH_FILTER = EXCLUDED_BRANCH_LIST.length > 0
  ? Prisma.sql`t.branch_code NOT IN (${Prisma.join(EXCLUDED_BRANCH_LIST)})`
  : Prisma.sql`TRUE`;
// Filtro reutilizado nos relatorios POR VENDEDOR (nao usado nos totais por loja) - tira os
// seller_code que sao bucket generico do TOTVS, ver EXCLUDED_SELLER_CODES.
const SELLER_FILTER = Prisma.sql`ti.seller_code NOT IN (${Prisma.join(EXCLUDED_SELLER_LIST)})`;
const SELLER_FILTER_COM_GERAL = Prisma.sql`ti.seller_code NOT IN (${Prisma.join(EXCLUDED_SELLER_LIST_SEM_GERAL)})`;

interface VendasFilial {
  branch_code: number;
  branch_name: string;
  transacoes: number;
  pecas: number;
  faturamento: number;
  pa: number;
  tm: number;
  clientes: number;
  pm: number;
  tm_cliente: number;
  pac: number;
}

interface VendasDiarias {
  data: string;
  transacoes: number;
  pecas: number;
  faturamento: number;
}

interface VendasVendedor {
  seller_code: number;
  seller_name?: string;
  branch_codes: number[];
  branch_names: string[];
  transacoes: number;
  pecas: number;
  faturamento: number;
  pa: number;
  tm: number;
}

interface VendasVendedorFilial {
  seller_code: number;
  seller_name?: string;
  branch_code: number;
  transacoes: number;
  pecas: number;
  faturamento: number;
  pa: number;
  tm: number;
}

interface Produto {
  referencia: string;
  nome: string;
  quantidade: number;
  valor: number;
  // Um product_code da referencia, so pra abrir as fotos (a rota de imagens e por produto).
  productCode: number | null;
}

// Lojas fechadas ficam fora das colunas de estoque do Top Produtos (mesma lista do pcp-api,
// LOJAS_VAREJO_FECHADAS - sem import cruzado entre os apps).
const FILIAIS_FECHADAS = [10, 16, 18, 19];

export interface EstoqueReferencias {
  filiais: { branchCode: number; label: string }[];
  // referencia -> branch_code -> pecas
  porReferencia: Record<string, Record<number, number>>;
  capturadoEm: string | null;
}

// Helpers
function decimalToNumber(value: Decimal | number | null): number {
  if (value === null) return 0;
  if (typeof value === 'number') return value;
  return Number(value);
}

function round(value: number, decimals: number = 2): number {
  return Math.round(value * Math.pow(10, decimals)) / Math.pow(10, decimals);
}

// Filtro de filiais reutilizado: aceita uma ou varias (undefined/vazio = todas)
// Aceita, alem das filiais reais, as duas metades da Fabrica: 2 = DPA e 2.3 = ATACADO.
// Como toda query que chama esta funcao ja traz o OPERACAO_JOIN, da pra cortar pela
// descricao da operacao aqui mesmo - e assim os 9 pontos que filtram por filial ganham
// o comportamento de uma vez, sem cada servico ter que saber do assunto.
function buildBranchFilter(branchCodes?: number[]) {
  if (!branchCodes || branchCodes.length === 0) return Prisma.empty;

  const querDpa = branchCodes.includes(FABRICA_BRANCH_CODE);
  const querAtacado = branchCodes.includes(ATACADO_BRANCH_CODE);
  const outras = branchCodes.filter(
    (c) => c !== FABRICA_BRANCH_CODE && c !== ATACADO_BRANCH_CODE
  );

  if (!querDpa && !querAtacado) {
    return Prisma.sql`AND t.branch_code IN (${Prisma.join(outras)})`;
  }

  // As duas metades juntas sao a filial 2 inteira: nao vale pagar o custo de olhar a
  // descricao da operacao so pra reunir o que nunca foi separado no banco.
  const fabrica =
    querDpa && querAtacado
      ? Prisma.sql`t.branch_code = ${FABRICA_BRANCH_CODE}`
      : Prisma.sql`(t.branch_code = ${FABRICA_BRANCH_CODE} AND ${querAtacado ? E_ATACADO : E_DPA})`;

  if (outras.length === 0) return Prisma.sql`AND ${fabrica}`;
  return Prisma.sql`AND (t.branch_code IN (${Prisma.join(outras)}) OR ${fabrica})`;
}

// Dias "furados" dentro do periodo: o usuario escolhe o intervalo no calendario e
// desmarca dias avulsos dentro dele (loja fechada, evento atipico, falha de sistema).
// Formato 'YYYY-MM-DD'; fora do intervalo e ignorado pelo proprio BETWEEN.
export type DiasExcluidos = string[] | undefined;

// Data de competencia da venda - use SEMPRE esta, nunca `t.transaction_date` solta.
//
// `transaction_date` e a data em que a transacao foi criada no TOTVS. No atacado/fabrica
// o pedido pode ser lancado num dia e faturado em outro, e o TOTVS reporta a venda na
// data da NOTA FISCAL (coluna `dt_fatura`, preenchida pelo ETL a partir do endpoint
// fiscal/v2/invoices/search). Caso que motivou a mudanca: a transacao 914090 da Janaina,
// criada em 30/09 e faturada em 01/10 - o COMFL007 conta em outubro, nos contavamos em
// setembro, e a vendedora fechava 145 pc / R$ 2.185,05 contra 199 pc / R$ 4.682,71.
//
// Antes disso tentamos `COALESCE(last_change_date, transaction_date)`: consertava a
// Janaina e QUEBRAVA Larissa e Lauriane, porque venda antiga que sofre correcao depois
// nao muda de competencia. A data da NF resolve os dois casos - reproduz as quatro
// vendedoras do COMFL007. Verificado em 16/10/2026.
//
// O COALESCE cobre a transacao sem NF (venda de funcionario, operacao que nao emite
// documento) e o varejo, onde a NF sai sempre no mesmo dia da venda - 12.823 saidas
// conferidas em out/2025 e mai/2026, zero divergencias.
const DATA_PERIODO = Prisma.sql`COALESCE(t.dt_fatura, t.transaction_date)`;

function buildDiasExcluidosFilter(diasExcluidos: DiasExcluidos): Prisma.Sql {
  if (!diasExcluidos || diasExcluidos.length === 0) return Prisma.empty;
  // Cast explicito pra `date`: passar `new Date('2026-09-15T00:00:00')` daria meia-noite
  // LOCAL (03:00Z no Brasil) e a comparacao com a coluna `date` escorregava de dia.
  // Com a string crua + ::date a comparacao e dia contra dia, sem fuso no meio.
  const datas = diasExcluidos.map((d) => Prisma.sql`${d}::date`);
  return Prisma.sql`AND ${DATA_PERIODO} NOT IN (${Prisma.join(datas)})`;
}

// Periodo + furos numa fragmento so. Substitui o `t.transaction_date BETWEEN a AND b`
// solto que estava repetido em toda query - centralizar evita que uma consulta nova
// esqueca de aplicar as exclusoes e passe a divergir das outras.
function buildPeriodoFilter(startDate: Date, endDate: Date, diasExcluidos?: DiasExcluidos): Prisma.Sql {
  return Prisma.sql`${DATA_PERIODO} BETWEEN ${startDate} AND ${endDate} ${buildDiasExcluidosFilter(diasExcluidos)}`;
}

// Espelha os dias excluidos um ano pra tras, pra comparacao "ano anterior" ficar com a
// mesma quantidade de dias (29 contra 29, nao 29 contra 30) - decisao do usuario.
// Usar SO no periodo PARCIAL do ano anterior; o MES COMPLETO de referencia da projecao
// (caminhada) continua inteiro, senao a projecao passaria a mirar "mes menos um dia".
// Quantos dos dias desmarcados caem de fato dentro do intervalo analisado. Usado pelas
// projecoes: dia que nao entrou no faturamento tambem nao pode contar como dia
// decorrido, senao o ritmo diario sai diluido e a projecao subestimada.
export function contarDiasExcluidosNoPeriodo(
  diasExcluidos: DiasExcluidos,
  startDate: Date,
  endDate: Date
): number {
  if (!diasExcluidos || diasExcluidos.length === 0) return 0;
  const inicio = startDate.toISOString().slice(0, 10);
  const fim = endDate.toISOString().slice(0, 10);
  return diasExcluidos.filter((dia) => dia >= inicio && dia <= fim).length;
}

export function espelharDiasExcluidosAnoAnterior(diasExcluidos: DiasExcluidos): DiasExcluidos {
  if (!diasExcluidos || diasExcluidos.length === 0) return diasExcluidos;
  return diasExcluidos.map((dia) => {
    const [ano, mes, d] = dia.split('-').map(Number);
    return `${ano - 1}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  });
}

// Filtro por classificacao de produto (categoria, genero, status, linha,
// colecao, tecido) - vem da tabela `produto_analitico`, sincronizada pelo ETL
// com as classificacoes cadastradas no ERP. Cada dimensao aceita varios valores
// (OR entre valores da mesma dimensao, AND entre dimensoes diferentes).
export interface ProdutoFiltro {
  categoria?: string[];
  genero?: string[];
  status?: string[];
  linha?: string[];
  colecao?: string[];
  tecido?: string[];
}

const CLASSIFICACAO_COLUNAS: Record<keyof ProdutoFiltro, string> = {
  categoria: 'class_categoria',
  genero: 'class_genero',
  status: 'class_status',
  linha: 'class_linha',
  colecao: 'class_colecao',
  tecido: 'class_tecido',
};

function temFiltroProduto(filtro?: ProdutoFiltro): boolean {
  if (!filtro) return false;
  return Object.values(filtro).some((v) => v && v.length > 0);
}

function buildProdutoFilter(filtro?: ProdutoFiltro): Prisma.Sql {
  if (!temFiltroProduto(filtro)) return Prisma.empty;
  const condicoes: Prisma.Sql[] = [];
  for (const chave of Object.keys(CLASSIFICACAO_COLUNAS) as (keyof ProdutoFiltro)[]) {
    const valores = filtro![chave];
    if (valores && valores.length > 0) {
      condicoes.push(Prisma.sql`TRIM(pa.${Prisma.raw(CLASSIFICACAO_COLUNAS[chave])}) IN (${Prisma.join(valores)})`);
    }
  }
  return Prisma.sql`
    AND EXISTS (
      SELECT 1
      FROM produto_analitico pa
      WHERE pa.product_code = ti.product_code
        AND ${Prisma.join(condicoes, ' AND ')}
    )
  `;
}

// Vendas por período (por filial de venda, exclui Fábrica e devoluções)
export async function getVendasPeriodo(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasFilial[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    branch_code: number;
    branch_name: string;
    transacoes: bigint;
    pecas: Decimal;
    faturamento: Decimal;
    clientes: bigint;
  }>>`
    SELECT
      t.branch_code,
      t.branch_name,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN t.transaction_code END) as transacoes,
      COALESCE(SUM(${PECAS_COM_SINAL}), 0) as pecas,
      COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN t.customer_code END) as clientes
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
      ${produtoFilter}
    GROUP BY t.branch_code, t.branch_name
    ORDER BY faturamento DESC
  `;

  return results.map(row => {
    const transacoes = Number(row.transacoes);
    const pecas = decimalToNumber(row.pecas);
    const faturamento = decimalToNumber(row.faturamento);
    const clientes = Number(row.clientes);

    return {
      branch_code: row.branch_code,
      branch_name: FILIAIS[row.branch_code] || row.branch_name || `Filial ${row.branch_code}`,
      transacoes,
      pecas: Math.round(pecas),
      faturamento: round(faturamento),
      pa: transacoes > 0 ? round(pecas / transacoes) : 0,
      tm: transacoes > 0 ? round(faturamento / transacoes) : 0,
      clientes,
      pm: pecas > 0 ? round(faturamento / pecas) : 0,
      tm_cliente: clientes > 0 ? round(faturamento / clientes) : 0,
      pac: clientes > 0 ? round(pecas / clientes) : 0,
    };
  });
}

export interface ClientePeriodo {
  tipo: 'compra' | 'devolucao';
  codigo: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  cidade: string | null;
  uf: string | null;
  branchCode: number;
  loja: string;
  movimentos: number;
  pecas: number;
  valor: number;
  ticketMedio: number | null;
  primeiroMovimento: string | null;
  ultimoMovimento: string | null;
}

// Cliente distinto POR LOJA e TIPO de movimento, antes do split DPA/Atacado.
// As abas ficam independentes: quem comprou e devolveu participa das duas.
// Agrega antes de juntar o cadastro, preservando clientes sem dim_cliente e
// vendas sem itens elegiveis (o LEFT JOIN do indicador tambem as contabiliza).
export function buildClientesPeriodoSql(
  startDate: Date, endDate: Date, branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro, diasExcluidos?: DiasExcluidos
): Prisma.Sql {
  return Prisma.sql`
    WITH clientes_periodo AS (
      SELECT t.branch_code, t.branch_name, t.customer_code,
        CASE WHEN ${IS_SALE} THEN 'compra' ELSE 'devolucao' END AS tipo,
        COUNT(DISTINCT t.transaction_code) AS movimentos,
        COALESCE(SUM(${PECAS_COM_SINAL}), 0) AS pecas,
        COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) AS valor,
        to_char(MIN(${DATA_PERIODO}), 'YYYY-MM-DD') AS primeiro_movimento,
        to_char(MAX(${DATA_PERIODO}), 'YYYY-MM-DD') AS ultimo_movimento
      FROM transacoes t
      LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
        AND t.transaction_code = ti.transaction_code AND ti.seller_code != 1
      ${OPERACAO_JOIN}
      WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
        AND t.status = 4 AND t.customer_code IS NOT NULL
        AND ${SALE_OPERATION_FILTER} AND ${STORE_BRANCH_FILTER}
        ${buildBranchFilter(branchCodes)} ${buildProdutoFilter(produtoFiltro)}
      GROUP BY t.branch_code, t.branch_name, t.customer_code, tipo
    )
    SELECT c.*, COALESCE(NULLIF(TRIM(d.nome), ''), NULLIF(TRIM(d.nome_fantasia), ''),
      'Cliente ' || c.customer_code::text) AS nome,
      d.telefone_principal AS telefone, d.email_principal AS email, d.cidade, d.uf
    FROM clientes_periodo c
    LEFT JOIN dim_cliente d ON d.idcliente = c.customer_code
    ORDER BY c.branch_code, nome, c.customer_code, c.tipo
  `;
}

export async function getClientesPeriodo(
  startDate: Date, endDate: Date, branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro, diasExcluidos?: DiasExcluidos
): Promise<ClientePeriodo[]> {
  const rows = await prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    await tx.$executeRawUnsafe("SELECT set_config('statement_timeout', '30s', true), set_config('lock_timeout', '5s', true)");
    return tx.$queryRaw<Array<{
      branch_code: number; branch_name: string | null; customer_code: bigint;
      nome: string; telefone: string | null; email: string | null;
      cidade: string | null; uf: string | null; tipo: 'compra' | 'devolucao'; movimentos: bigint;
      pecas: Decimal; valor: Decimal; primeiro_movimento: string | null; ultimo_movimento: string | null;
    }>>(buildClientesPeriodoSql(startDate, endDate, branchCodes, produtoFiltro, diasExcluidos));
  }, { timeout: 35000 });
  const fabrica = branchCodes?.includes(ATACADO_BRANCH_CODE) && !branchCodes.includes(FABRICA_BRANCH_CODE)
    ? 'ATACADO' : branchCodes?.includes(FABRICA_BRANCH_CODE) && !branchCodes.includes(ATACADO_BRANCH_CODE)
      ? 'DPA' : 'DPA / ATACADO';
  return rows.map(r => ({
    tipo: r.tipo, codigo: String(r.customer_code), nome: r.nome, telefone: r.telefone, email: r.email,
    cidade: r.cidade, uf: r.uf, branchCode: r.branch_code,
    loja: r.branch_code === FABRICA_BRANCH_CODE ? fabrica : FILIAIS[r.branch_code] || r.branch_name || `Filial ${r.branch_code}`,
    movimentos: Number(r.movimentos), pecas: decimalToNumber(r.pecas), valor: round(decimalToNumber(r.valor)),
    ticketMedio: Number(r.movimentos) > 0 ? round(decimalToNumber(r.valor) / Number(r.movimentos)) : null,
    primeiroMovimento: r.primeiro_movimento, ultimoMovimento: r.ultimo_movimento,
  }));
}

export interface FaturamentoHistoricoLoja {
  branch_code: number;
  branch_name: string;
  faturamento_3m: number;
}

// Faturamento por filial nos 3 meses calendario completos imediatamente antes do mes da
// meta (mesma janela de getVendasVendedor/rota vendedores-por-filial - ex: meta de
// julho/2026 considera abril, maio e junho/2026) - usado pra pesar a distribuicao
// "por historico de vendas" no cadastro de metas. branch_code=2 (Fabrica) entra como
// uma linha so, sem o split de canal usado em getVendasFabricaDividida - a tabela
// metas guarda por branch_code real, nao por canal.
export async function getFaturamentoHistoricoLojas(ano: number, mes: number): Promise<FaturamentoHistoricoLoja[]> {
  const startDate = new Date(ano, mes - 4, 1);
  const endDate = new Date(ano, mes - 1, 0);

  const filiais = await getVendasPeriodo(startDate, endDate);

  return filiais.map(f => ({
    branch_code: f.branch_code,
    branch_name: f.branch_name,
    faturamento_3m: f.faturamento,
  }));
}

export interface FaturamentoHistoricoVendedor {
  seller_code: number;
  seller_name: string;
  faturamento_3m: number;
}

// Faturamento de cada vendedor somado em TODAS as lojas (sem quebrar por filial) nos 3
// meses calendario completos antes do mes da meta - mesma janela de
// getFaturamentoHistoricoLojas/vendedores-por-filial. Usado pra pesar a distribuicao "por
// historico de vendas" entre vendedoras VOLANTE (sem loja fixa) no cadastro de metas.
export async function getFaturamentoHistoricoVendedores(ano: number, mes: number): Promise<FaturamentoHistoricoVendedor[]> {
  const startDate = new Date(ano, mes - 4, 1);
  const endDate = new Date(ano, mes - 1, 0);

  const [vendedores, nomes] = await Promise.all([
    getVendasVendedor(startDate, endDate),
    getVendedoresMap(),
  ]);

  return vendedores
    .map(v => ({
      seller_code: v.seller_code,
      seller_name: nomes.get(v.seller_code) || `Vendedor ${v.seller_code}`,
      faturamento_3m: v.faturamento,
    }))
    .sort((a, b) => b.faturamento_3m - a.faturamento_3m);
}

// Divide a Fabrica (branch_code=2) em 2 linhas por operacao: 2-DPA e 2.3-ATACADO. Sao
// dois negocios distintos dentro da mesma filial, e antes tudo virava uma linha so
// misturada. So cobre as metricas de venda pura (faturamento/pecas/transacoes/clientes)
// - meta e clientes-novos nao tem infraestrutura pra separar por operacao (ficam so na
// linha "2-DPA" principal, igual ja era antes do split).
export async function getVendasFabricaDividida(
  startDate: Date,
  endDate: Date,
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasFilial[]> {
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    linha: string;
    transacoes: bigint;
    pecas: Decimal;
    faturamento: Decimal;
    clientes: bigint;
  }>>`
    SELECT
      CASE
        WHEN ${E_ATACADO} THEN '2.3'
        ELSE '2'
      END as linha,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN t.transaction_code END) as transacoes,
      COALESCE(SUM(${PECAS_COM_SINAL}), 0) as pecas,
      COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN t.customer_code END) as clientes
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND t.branch_code = 2
      AND ${SALE_OPERATION_FILTER}
      ${produtoFilter}
    GROUP BY linha
  `;

  // Duas linhas, do jeito que a devolutiva de 25/08 definiu: DPA = filial 02 Fisico +
  // Segunda qualidade, ATACADO = filial 02 Atacado. O criterio e a descricao da
  // operacao, nao o local de estoque - venda nao carrega stock_code. E o MESMO
  // criterio que o PCP ja usa (buildAcompanhamentoVendaFilter: DPA = filial 02 cuja
  // operacao NOT ILIKE '%ATACADO%'), entao os dois sistemas passam a falar a mesma
  // lingua.
  //
  // O DELIVERY deixou de ser linha propria e voltou pra dentro do DPA, que e onde ele
  // cai nesse criterio. Nao some faturamento: era 0,8% do movimento da filial
  // (R$ 23.974,95 de R$ 2,87 mi desde out/2025) e continua somado no DPA.
  const INFO_LINHA: Record<string, { code: number; name: string }> = {
    '2': { code: 2, name: 'DPA' },
    '2.3': { code: 2.3, name: 'ATACADO' },
  };

  return results.map(row => {
    const transacoes = Number(row.transacoes);
    const pecas = decimalToNumber(row.pecas);
    const faturamento = decimalToNumber(row.faturamento);
    const clientes = Number(row.clientes);
    const info = INFO_LINHA[row.linha] || INFO_LINHA['2'];

    return {
      branch_code: info.code,
      branch_name: info.name,
      transacoes,
      pecas: Math.round(pecas),
      faturamento: round(faturamento),
      pa: transacoes > 0 ? round(pecas / transacoes) : 0,
      tm: transacoes > 0 ? round(faturamento / transacoes) : 0,
      clientes,
      pm: pecas > 0 ? round(faturamento / pecas) : 0,
      tm_cliente: clientes > 0 ? round(faturamento / clientes) : 0,
      pac: clientes > 0 ? round(pecas / clientes) : 0,
    };
  });
}

// Quais metades da Fabrica o filtro pediu. Sem filtro, as duas.
export function metadesFabricaPedidas(branchCodes?: number[]) {
  return {
    dpa: !branchCodes || branchCodes.includes(FABRICA_BRANCH_CODE),
    atacado: !branchCodes || branchCodes.includes(ATACADO_BRANCH_CODE),
  };
}

// Troca a linha unica da Fabrica pelas duas metades, DPA e ATACADO, respeitando o
// filtro: se o usuario pediu so uma delas, so ela volta.
//
// ATENCAO ao total: nao da pra chamar calcularTotais depois disto. Ele soma `clientes`
// linha a linha, e o mesmo cliente pode comprar no DPA e no ATACADO - partindo a
// Fabrica ele seria contado duas vezes e os cards de Clientes, TM/cliente e PA/cliente
// subiriam sem que nada tivesse mudado na venda. Calcule o total ANTES do split.
//
// Faturamento, pecas e transacoes nao sofrem disso: cada transacao pertence a exatamente
// uma das metades, porque o corte e pela operacao da propria transacao. Conferido em
// set/2026 - DPA + ATACADO = R$ 216.851,96, identico a linha unica da Fabrica.
export async function dividirFabricaNasLinhas(
  linhas: VendasFilial[],
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasFilial[]> {
  const { dpa, atacado } = metadesFabricaPedidas(branchCodes);
  if (!dpa && !atacado) return linhas;
  if (!linhas.some(f => f.branch_code === FABRICA_BRANCH_CODE)) return linhas;

  const metades = await getVendasFabricaDividida(startDate, endDate, produtoFiltro, diasExcluidos);
  const pedida = (code: number) => (code === ATACADO_BRANCH_CODE ? atacado : dpa);

  // Reordena porque o concat quebraria o ORDER BY faturamento DESC que getVendasPeriodo
  // entrega: as duas metades iam parar no fim da lista, e o ATACADO - que costuma ser a
  // MAIOR barra do grafico - aparecia depois da menor loja da rede.
  return linhas
    .filter(f => f.branch_code !== FABRICA_BRANCH_CODE)
    .concat(metades.filter(f => pedida(f.branch_code)))
    .sort((a, b) => b.faturamento - a.faturamento);
}

// Vendas diárias (por filial de venda, exclui Fábrica e devoluções)
export async function getVendasDiarias(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasDiarias[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    data: Date;
    transacoes: bigint;
    pecas: Decimal;
    faturamento: Decimal;
  }>>`
    SELECT
      -- Agrupa pela MESMA data que filtra o periodo (DATA_PERIODO). Agrupar por
      -- transaction_date aqui colocaria a venda numa barra fora do intervalo escolhido.
      ${DATA_PERIODO} as data,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN t.transaction_code END) as transacoes,
      COALESCE(SUM(${PECAS_COM_SINAL}), 0) as pecas,
      COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
      ${produtoFilter}
    GROUP BY ${DATA_PERIODO}
    ORDER BY ${DATA_PERIODO}
  `;

  return results.map(row => ({
    data: row.data.toISOString().split('T')[0],
    transacoes: Number(row.transacoes),
    pecas: Math.round(decimalToNumber(row.pecas)),
    faturamento: round(decimalToNumber(row.faturamento)),
  }));
}

// Vendas por hora no periodo selecionado, preenchendo 0h-23h com media diaria.
export async function getVendasHorarias(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasDiarias[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    hora: number;
    transacoes: Decimal;
    pecas: Decimal;
    faturamento: Decimal;
  }>>`
    WITH periodo AS (
      SELECT GREATEST((${endDate}::date - ${startDate}::date + 1), 1)::numeric as dias
    ), horas AS (
      SELECT generate_series(0, 23)::int as hora
    ), transacoes_com_hora AS (
      SELECT
        t.branch_code,
        t.transaction_code,
        CASE
          WHEN t.additional_information ~* '(hora|horario|time)[^0-9]*[0-2]?[0-9]\s*(:|h)'
            THEN (regexp_match(LOWER(t.additional_information), '(hora|horario|time)[^0-9]*([0-2]?[0-9])\s*(:|h)'))[2]::int
          ELSE NULL
        END as hora
      FROM transacoes t
      WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
        AND t.status = 4
        AND ${STORE_BRANCH_FILTER}
        ${branchFilter}
    ), vendas_hora AS (
      SELECT
        th.hora,
        COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN (t.branch_code, t.transaction_code) END) as transacoes,
        COALESCE(SUM(${PECAS_COM_SINAL}), 0) as pecas,
        COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento
      FROM transacoes_com_hora th
      JOIN transacoes t ON t.branch_code = th.branch_code
        AND t.transaction_code = th.transaction_code
      LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
        AND t.transaction_code = ti.transaction_code
        AND ti.seller_code != 1
      ${OPERACAO_JOIN}
      WHERE th.hora BETWEEN 0 AND 23
        AND ${SALE_OPERATION_FILTER}
        ${produtoFilter}
      GROUP BY th.hora
    )
    SELECT
      h.hora,
      COALESCE(v.transacoes, 0) / p.dias as transacoes,
      COALESCE(v.pecas, 0) / p.dias as pecas,
      COALESCE(v.faturamento, 0) / p.dias as faturamento
    FROM horas h
    CROSS JOIN periodo p
    LEFT JOIN vendas_hora v ON v.hora = h.hora
    ORDER BY h.hora
  `;

  return results.map(row => ({
    data: `${String(row.hora).padStart(2, '0')}h`,
    transacoes: round(decimalToNumber(row.transacoes), 1),
    pecas: round(decimalToNumber(row.pecas), 1),
    faturamento: round(decimalToNumber(row.faturamento)),
  }));
}

// Media de vendas por dia da semana no periodo selecionado, de DOM a SAB.
export async function getVendasDiaSemana(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasDiarias[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    dia_semana: number;
    label: string;
    transacoes: Decimal;
    pecas: Decimal;
    faturamento: Decimal;
  }>>`
    WITH calendario AS (
      SELECT dia::date, EXTRACT(DOW FROM dia)::int as dia_semana
      FROM generate_series(${startDate}::date, ${endDate}::date, interval '1 day') dia
    ), vendas_dia AS (
      SELECT
        ${DATA_PERIODO} as dia,
        COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN (t.branch_code, t.transaction_code) END) as transacoes,
        COALESCE(SUM(${PECAS_COM_SINAL}), 0) as pecas,
        COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento
      FROM transacoes t
      LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
        AND t.transaction_code = ti.transaction_code
        AND ti.seller_code != 1
      ${OPERACAO_JOIN}
      WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
        AND t.status = 4
        AND ${SALE_OPERATION_FILTER}
        AND ${STORE_BRANCH_FILTER}
        ${branchFilter}
        ${produtoFilter}
      GROUP BY ${DATA_PERIODO}
    )
    SELECT
      c.dia_semana,
      CASE c.dia_semana
        WHEN 0 THEN 'DOM'
        WHEN 1 THEN 'SEG'
        WHEN 2 THEN 'TER'
        WHEN 3 THEN 'QUA'
        WHEN 4 THEN 'QUI'
        WHEN 5 THEN 'SEX'
        ELSE 'SAB'
      END as label,
      AVG(COALESCE(v.transacoes, 0)) as transacoes,
      AVG(COALESCE(v.pecas, 0)) as pecas,
      AVG(COALESCE(v.faturamento, 0)) as faturamento
    FROM calendario c
    LEFT JOIN vendas_dia v ON v.dia = c.dia
    GROUP BY c.dia_semana
    ORDER BY c.dia_semana
  `;

  return results.map(row => ({
    data: row.label,
    transacoes: round(decimalToNumber(row.transacoes), 1),
    pecas: round(decimalToNumber(row.pecas), 1),
    faturamento: round(decimalToNumber(row.faturamento)),
  }));
}

// Vendas mensais (mesmo formato de getVendasDiarias, mas agregado por mes -
// usado quando o periodo filtrado passa de 1 mes, pra nao poluir o grafico com dias)
export async function getVendasMensais(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<VendasDiarias[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    mes: Date;
    transacoes: bigint;
    pecas: Decimal;
    faturamento: Decimal;
  }>>`
    SELECT
      DATE_TRUNC('month', ${DATA_PERIODO}) as mes,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN t.transaction_code END) as transacoes,
      COALESCE(SUM(${PECAS_COM_SINAL}), 0) as pecas,
      COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
      ${produtoFilter}
    GROUP BY DATE_TRUNC('month', ${DATA_PERIODO})
    ORDER BY mes
  `;

  return results.map(row => ({
    data: row.mes.toISOString().split('T')[0],
    transacoes: Number(row.transacoes),
    pecas: Math.round(decimalToNumber(row.pecas)),
    faturamento: round(decimalToNumber(row.faturamento)),
  }));
}

// Vendas por vendedor
// Com o GERAL habilitado, o ranking e o cadastro de metas recebem seu subtotal por filial.
export async function getVendasVendedor(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos,
  incluirGeralPorFilial = false
): Promise<VendasVendedor[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);
  const filialGeral = incluirGeralPorFilial
    ? Prisma.sql`, CASE WHEN ti.seller_code = ${GERAL_SELLER_CODE} THEN ti.branch_code END`
    : Prisma.empty;

  const results = await prisma.$queryRaw<Array<{
    seller_code: number;
    branch_codes: number[];
    transacoes: bigint;
    pecas: Decimal;
    faturamento: Decimal;
  }>>`
    SELECT
      ti.seller_code,
      ARRAY_AGG(DISTINCT ti.branch_code ORDER BY ti.branch_code) as branch_codes,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN (ti.branch_code, ti.transaction_code) END) as transacoes,
      SUM(${PECAS_COM_SINAL}) as pecas,
      SUM(${FATURAMENTO_COM_SINAL}) as faturamento
    FROM transacao_itens ti
    JOIN transacoes t ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${incluirGeralPorFilial ? SELLER_FILTER_COM_GERAL : SELLER_FILTER}
      AND ti.seller_code IS NOT NULL
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
      ${produtoFilter}
    GROUP BY ti.seller_code ${filialGeral}
    ORDER BY faturamento DESC
  `;

  return results.map(row => {
    const transacoes = Number(row.transacoes);
    const pecas = decimalToNumber(row.pecas);
    const faturamento = decimalToNumber(row.faturamento);

    return {
      seller_code: row.seller_code,
      branch_codes: row.branch_codes || [],
      branch_names: (row.branch_codes || []).map((code) => FILIAIS[code] || `Filial ${code}`),
      transacoes,
      pecas: Math.round(pecas),
      faturamento: round(faturamento),
      pa: transacoes > 0 ? round(pecas / transacoes) : 0,
      tm: transacoes > 0 ? round(faturamento / transacoes) : 0,
    };
  });
}

// Vendas por vendedor, quebrado por filial (matriz vendedor x loja) - usado pela tela de
// Comissoes pra deixar explicito de qual(is) loja(s) cada vendedor e, ja que um vendedor
// pode vender em mais de uma filial no mesmo mes.
export async function getVendasVendedorPorFilial(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  diasExcluidos?: DiasExcluidos
): Promise<VendasVendedorFilial[]> {
  const branchFilter = buildBranchFilter(branchCodes);

  const results = await prisma.$queryRaw<Array<{
    seller_code: number;
    branch_code: number;
    transacoes: bigint;
    pecas: Decimal;
    faturamento: Decimal;
  }>>`
    SELECT
      ti.seller_code,
      ti.branch_code,
      COUNT(DISTINCT CASE WHEN ${IS_SALE} THEN (ti.branch_code, ti.transaction_code) END) as transacoes,
      SUM(${PECAS_COM_SINAL}) as pecas,
      SUM(${FATURAMENTO_COM_SINAL}) as faturamento
    FROM transacao_itens ti
    JOIN transacoes t ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${SELLER_FILTER}
      AND ti.seller_code IS NOT NULL
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
    GROUP BY ti.seller_code, ti.branch_code
    ORDER BY ti.seller_code, faturamento DESC
  `;

  return results.map(row => {
    const transacoes = Number(row.transacoes);
    const pecas = decimalToNumber(row.pecas);
    const faturamento = decimalToNumber(row.faturamento);

    return {
      seller_code: row.seller_code,
      branch_code: row.branch_code,
      transacoes,
      pecas: Math.round(pecas),
      faturamento: round(faturamento),
      pa: transacoes > 0 ? round(pecas / transacoes) : 0,
      tm: transacoes > 0 ? round(faturamento / transacoes) : 0,
    };
  });
}

// Nomes de vendedor - vem de dim_vendedor (sincronizado pelo ETL), nao mais de uma
// chamada ao vivo na API do TOTVS. A busca ao vivo (seller/v2/search) so cobria uma
// lista fixa de filiais no codigo (nunca incluia Fabrica/2 nem 10/16/18/19), entao
// vendedor dessas filiais sempre caia no fallback "Vendedor {code}". dim_vendedor cobre
// todas as filiais e se corrige sozinho se o ETL atualizar um nome depois.
// soAtivos=true exclui vendedor com is_inactive=true (TOTVS) - usado nas listas de
// SELECAO pra cadastrar meta nova (nao faz sentido oferecer vendedor desligado como
// candidato). Default (false) mantem todos, inclusive inativos - necessario pra
// resolver o nome de vendedor em metas/vendas JA cadastradas no passado, que nao
// podem virar "Vendedor {code}" so porque a pessoa saiu da empresa depois.
export async function getVendedoresMap(soAtivos = false): Promise<Map<number, string>> {
  const rows = await prisma.dim_vendedor.findMany({
    select: { seller_code: true, seller_name: true },
    where: soAtivos ? { is_inactive: { not: true } } : undefined,
  });
  const map = new Map<number, string>();
  for (const r of rows) {
    // GERAL fica no mapa so pra resolver nome de meta ja salva pra ele (ver
    // GERAL_SELLER_CODE); /vendedores-lista?ativos=true tira ele da selecao.
    if (r.seller_name && (!EXCLUDED_SELLER_CODES.has(r.seller_code) || r.seller_code === GERAL_SELLER_CODE)) {
      map.set(r.seller_code, r.seller_name);
    }
  }
  return map;
}

// Vendedoras oficialmente vinculadas a uma filial no cadastro do TOTVS
// (dim_vendedor.dados_api.branchInformations), independente de terem vendido la ou
// nao - ao contrario da antiga logica baseada em venda (getVendasVendedor). Usado no
// Cadastro de Metas pra nao esconder vendedora nova (sem venda ainda) nem obrigar a
// loja a so oferecer quem ja vendeu. Pode trazer codigo "tecnico" (ex: canal online da
// mesma pessoa) que nao deveria virar meta - o usuario remove manualmente na tela
// ("desconsiderar vendedora" no CadastroMetaModal), nao tentamos adivinhar por nome.
// O GERAL (50) entra de proposito - e o destino do restante da meta da loja (ver
// GERAL_SELLER_CODE); o 1 e o 51 continuam fora.
export async function getVendedoresVinculadosLoja(branchCode: number): Promise<{ seller_code: number; seller_name: string }[]> {
  return prisma.$queryRaw<{ seller_code: number; seller_name: string }[]>`
    SELECT seller_code, seller_name
    FROM dim_vendedor
    WHERE is_inactive IS NOT TRUE
      AND seller_name IS NOT NULL
      AND seller_code NOT IN (${Prisma.join(EXCLUDED_SELLER_LIST_SEM_GERAL)})
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(dados_api->'branchInformations') AS bi
        WHERE (bi->>'branchCode')::int = ${branchCode}
          AND (bi->>'isInactive')::boolean IS NOT TRUE
      )
    ORDER BY seller_name
  `;
}

// Top produtos
export async function getTopProdutos(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  limit: number = 10,
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<Produto[]> {
  const branchFilter = buildBranchFilter(branchCodes);
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    referencia: string;
    nome: string;
    quantidade: Decimal;
    valor: Decimal;
    product_code: number | null;
  }>>`
    SELECT
      COALESCE(p.reference_code, ti.product_code::text) as referencia,
      COALESCE(p.reference_name, p.product_name, 'Produto ' || ti.product_code) as nome,
      SUM(${PECAS_COM_SINAL}) as quantidade,
      SUM(${FATURAMENTO_COM_SINAL}) as valor,
      MIN(ti.product_code) as product_code
    FROM transacao_itens ti
    JOIN transacoes t ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
    LEFT JOIN produtos p ON p.product_code = ti.product_code
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ti.seller_code != 1
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
      ${produtoFilter}
    GROUP BY COALESCE(p.reference_code, ti.product_code::text),
             COALESCE(p.reference_name, p.product_name, 'Produto ' || ti.product_code)
    ORDER BY valor DESC
    LIMIT ${limit}
  `;

  return results.map(row => ({
    referencia: row.referencia,
    nome: row.nome,
    quantidade: Math.round(decimalToNumber(row.quantidade)),
    valor: round(decimalToNumber(row.valor)),
    productCode: row.product_code !== null ? Number(row.product_code) : null,
  }));
}

// Estoque FISICO de hoje (stock_code 1) por referencia e filial, pro Top Produtos do
// Comercial (pedido da Gleici/Renata, 24/11/2026). prd_saldo e changelog: o saldo atual de
// cada SKU/filial e a ultima linha gravada (DISTINCT ON ... captured_at DESC). Mostra todas
// as filiais abertas, inclusive a Fabrica, independente do filtro de loja do dashboard -
// o "total empresa" precisa ser a empresa inteira.
export async function getEstoqueReferencias(referencias: string[]): Promise<EstoqueReferencias> {
  if (referencias.length === 0) return { filiais: [], porReferencia: {}, capturadoEm: null };
  const rows = await prisma.$queryRaw<Array<{ referencia: string; branch_code: number; estoque: Decimal; capturado: Date | null }>>`
    WITH ultimo AS (
      SELECT DISTINCT ON (s.product_sku, s.branch_code)
        p.reference_code, s.branch_code, s.stock, s.captured_at
      FROM prd_saldo s
      JOIN produtos p ON p.product_sku = s.product_sku
      WHERE s.stock_code = 1
        AND p.reference_code IN (${Prisma.join(referencias)})
        AND s.branch_code NOT IN (${Prisma.join(FILIAIS_FECHADAS)})
      ORDER BY s.product_sku, s.branch_code, s.captured_at DESC
    )
    SELECT reference_code AS referencia, branch_code, SUM(stock) AS estoque, MAX(captured_at) AS capturado
    FROM ultimo
    GROUP BY reference_code, branch_code
  `;
  const filiaisRows = await prisma.$queryRaw<Array<{ branch_code: number; label: string }>>`
    SELECT branch_code, COALESCE(NULLIF(TRIM(abrev), ''), description, branch_code::text) AS label
    FROM branches
    WHERE branch_code NOT IN (${Prisma.join(FILIAIS_FECHADAS)})
    ORDER BY branch_code
  `;
  const porReferencia: Record<string, Record<number, number>> = {};
  let capturadoEm: Date | null = null;
  const comEstoque = new Set<number>();
  for (const r of rows) {
    const qtd = Math.round(decimalToNumber(r.estoque));
    (porReferencia[r.referencia] ||= {})[r.branch_code] = qtd;
    if (qtd !== 0) comEstoque.add(r.branch_code);
    if (r.capturado && (!capturadoEm || r.capturado > capturadoEm)) capturadoEm = r.capturado;
  }
  // So filiais que existem no cadastro e tem algum saldo nessas referencias (evita coluna
  // de filial tecnica sempre zerada).
  const filiais = filiaisRows
    .filter(f => comEstoque.has(f.branch_code))
    .map(f => ({ branchCode: f.branch_code, label: f.label }));
  return { filiais, porReferencia, capturadoEm: capturadoEm ? (capturadoEm as Date).toISOString() : null };
}

// Devoluções por filial (operações com operationsType='E' e operationMode='3' no TOTVS)
export async function getDevolucoesPorFilial(
  startDate: Date,
  endDate: Date,
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<Map<number, { valor: number; qtde: number }>> {
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    branch_code: number;
    qtde_dev: bigint;
    valor_dev: Decimal;
  }>>`
    SELECT
      t.branch_code,
      COUNT(DISTINCT t.transaction_code) as qtde_dev,
      COALESCE(SUM(ABS(ti.net_value)), 0) as valor_dev
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${IS_DEVOLUCAO}
      AND ${STORE_BRANCH_FILTER}
      ${produtoFilter}
    GROUP BY t.branch_code
  `;

  const map = new Map<number, { valor: number; qtde: number }>();
  for (const row of results) {
    map.set(row.branch_code, {
      valor: round(decimalToNumber(row.valor_dev)),
      qtde: Number(row.qtde_dev),
    });
  }
  return map;
}

// Mesma divisao de getVendasFabricaDividida, aplicada a devolucao - sem isso, toda
// devolucao da Fabrica (que na pratica e quase toda do Atacado) cairia na linha "2"
// mesmo com pouca venda ali, mostrando um % de devolucao sem sentido.
export async function getDevolucoesFabricaDividida(
  startDate: Date,
  endDate: Date,
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<Map<number, { valor: number; qtde: number }>> {
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    linha: string;
    qtde_dev: bigint;
    valor_dev: Decimal;
  }>>`
    SELECT
      CASE
        WHEN ${E_ATACADO} THEN '2.3'
        ELSE '2'
      END as linha,
      COUNT(DISTINCT t.transaction_code) as qtde_dev,
      COALESCE(SUM(ABS(ti.net_value)), 0) as valor_dev
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND t.branch_code = 2
      AND ${IS_DEVOLUCAO}
      ${produtoFilter}
    GROUP BY linha
  `;

  // Mesmas duas linhas de getVendasFabricaDividida (DPA / ATACADO) - devolucao tem que
  // cair na mesma linha da venda que a originou, senao o liquido da linha fica torto.
  const CODIGO_LINHA: Record<string, number> = { '2': 2, '2.3': 2.3 };

  const map = new Map<number, { valor: number; qtde: number }>();
  for (const row of results) {
    map.set(CODIGO_LINHA[row.linha] ?? 2, {
      valor: round(decimalToNumber(row.valor_dev)),
      qtde: Number(row.qtde_dev),
    });
  }
  return map;
}

// Clientes novos por filial: customer_code cuja primeira compra válida (em toda a história)
// cai dentro do período. Faturamento CN = receita desses clientes no período, na filial onde compraram.
export async function getClientesNovosPorFilial(
  startDate: Date,
  endDate: Date,
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
): Promise<Map<number, { qtde: number; faturamento: number }>> {
  const produtoFilter = buildProdutoFilter(produtoFiltro);

  const results = await prisma.$queryRaw<Array<{
    branch_code: number;
    clientes_novos: bigint;
    faturamento_cn: Decimal;
  }>>`
    WITH primeira_compra AS (
      -- Mesmo calendario do resto do dashboard (DATA_PERIODO): "cliente novo no
      -- periodo" tem que usar a mesma regra que define o periodo, senao a primeira
      -- compra e comparada numa data e o faturamento dele e somado em outra.
      SELECT t.customer_code, MIN(${DATA_PERIODO}) as primeira_data
      FROM transacoes t
      ${OPERACAO_JOIN}
      WHERE t.customer_code IS NOT NULL
        AND t.status = 4
        AND ${SALE_OPERATION_FILTER}
        AND ${IS_SALE}
        AND ${STORE_BRANCH_FILTER}
      GROUP BY t.customer_code
    ),
    novos AS (
      SELECT customer_code FROM primeira_compra
      WHERE primeira_data BETWEEN ${startDate} AND ${endDate}
    )
    SELECT
      t.branch_code,
      COUNT(DISTINCT t.customer_code) as clientes_novos,
      COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as faturamento_cn
    FROM transacoes t
    JOIN novos n ON n.customer_code = t.customer_code
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${produtoFilter}
    GROUP BY t.branch_code
  `;

  const map = new Map<number, { qtde: number; faturamento: number }>();
  for (const row of results) {
    map.set(row.branch_code, {
      qtde: Number(row.clientes_novos),
      faturamento: round(decimalToNumber(row.faturamento_cn)),
    });
  }
  return map;
}

// Todo operation_code distinto ja visto no historico - usado pra sincronizar a
// classificacao (classificacao_operacoes) direto da API do TOTVS.
export async function getTodosOperationCodes(): Promise<number[]> {
  const rows = await prisma.$queryRaw<Array<{ operation_code: number }>>`
    SELECT DISTINCT operation_code FROM transacoes WHERE operation_code IS NOT NULL
  `;
  return rows.map((r) => r.operation_code);
}

// Faturamento por canal (Varejo x Atacado) - Atacado NAO e definido por filial (a
// Fabrica/branch 2 vende Atacado, mas tambem Varejo/Delivery dentro da mesma filial,
// e contava tudo como Atacado por engano). O sinal de canal vem da descricao da
// operacao classificada (ex: "800 - VENDA ATACADO (FABRICA)", "802 - DEVOLUCAO VENDA
// ATACADO (FABRICA)") em vez de um operation_code fixo, pelo mesmo motivo de sempre:
// o TOTVS pode criar/trocar o codigo, a descricao e o sinal mais estavel.
export async function getVendasPorCanal(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[],
  diasExcluidos?: DiasExcluidos
): Promise<{ varejo: number; atacado: number }> {
  const branchFilter = buildBranchFilter(branchCodes);

  const results = await prisma.$queryRaw<Array<{ atacado: Decimal | null; total: Decimal | null }>>`
    SELECT
      COALESCE(SUM(CASE WHEN co.description ILIKE '%ATACADO%' THEN ${FATURAMENTO_COM_SINAL} ELSE 0 END), 0) as atacado,
      COALESCE(SUM(${FATURAMENTO_COM_SINAL}), 0) as total
    FROM transacoes t
    LEFT JOIN transacao_itens ti ON t.branch_code = ti.branch_code
      AND t.transaction_code = ti.transaction_code
      AND ti.seller_code != 1
    ${OPERACAO_JOIN}
    WHERE ${buildPeriodoFilter(startDate, endDate, diasExcluidos)}
      AND t.status = 4
      AND ${SALE_OPERATION_FILTER}
      AND ${STORE_BRANCH_FILTER}
      ${branchFilter}
  `;

  const row = results[0];
  const atacado = round(decimalToNumber(row?.atacado ?? null));
  const total = round(decimalToNumber(row?.total ?? null));
  return { varejo: round(total - atacado), atacado };
}

// Meta (nível 3 = 100%) por filial, apenas metas de loja (seller_code IS NULL)
export async function getMetasPorFilial(ano: number, mes: number): Promise<Map<number, number>> {
  const metas = await metasService.getMetas(ano, mes);
  const map = new Map<number, number>();
  for (const m of metas) {
    if (m.seller_code === null) {
      map.set(m.branch_code, m.nivel_3);
    }
  }
  return map;
}

export interface PeriodoMes {
  ano: number;
  mes: number;
  diasSelecionados: number;
  diasNoMes: number;
}

// Quebra o intervalo nos meses de calendario que ele atravessa, com quantos dias de
// cada um entraram. E o que permite ratear a meta mensal por periodo parcial.
//
// Usa os getters UTC de proposito. As datas chegam de `new Date('2026-03-01')`, que o
// JS interpreta como meia-noite UTC; ler com getMonth() local num fuso negativo (BRT e
// UTC-3) devolveria o mes ANTERIOR pro primeiro dia de cada mes. Com getUTCMonth() o
// que volta e exatamente a data que o usuario escolheu no filtro.
export function getPeriodosCalendario(startDate: Date, endDate: Date): PeriodoMes[] {
  const periodos: PeriodoMes[] = [];
  const anoFim = endDate.getUTCFullYear();
  const mesFim = endDate.getUTCMonth();
  let cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));

  while (
    cursor.getUTCFullYear() < anoFim ||
    (cursor.getUTCFullYear() === anoFim && cursor.getUTCMonth() <= mesFim)
  ) {
    const ano = cursor.getUTCFullYear();
    const mes = cursor.getUTCMonth();
    const diasNoMes = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
    const ehMesInicial = ano === startDate.getUTCFullYear() && mes === startDate.getUTCMonth();
    const ehMesFinal = ano === anoFim && mes === mesFim;
    const primeiroDia = ehMesInicial ? startDate.getUTCDate() : 1;
    const ultimoDia = ehMesFinal ? endDate.getUTCDate() : diasNoMes;

    periodos.push({ ano, mes: mes + 1, diasSelecionados: ultimoDia - primeiroDia + 1, diasNoMes });
    cursor = new Date(Date.UTC(ano, mes + 1, 1));
  }

  return periodos;
}

// A meta do período soma o rateio pelos dias selecionados de cada mês.
// A meta diária planejada usa a meta mensal integral e a faixa da data final do filtro.
export async function getMetasComparativoPorFilial(
  startDate: Date,
  endDate: Date
): Promise<Map<number, { periodo: number; diaPlanejado: number }>> {
  const periodos = getPeriodosCalendario(startDate, endDate);
  const ultimoPeriodo = periodos.at(-1);
  const corteDaPrimeiraFaixa = 15;
  const primeiraFaixa = endDate.getUTCDate() <= corteDaPrimeiraFaixa;
  const pesoFaixa = primeiraFaixa ? 0.6 : 0.4;
  const metasPorFilial = new Map<number, { periodo: number; diaPlanejado: number }>();

  for (const periodo of periodos) {
    const metasDoMes = await getMetasPorFilial(periodo.ano, periodo.mes);
    const proporcao = periodo.diasSelecionados / periodo.diasNoMes;
    const diasFaixa = primeiraFaixa ? corteDaPrimeiraFaixa : periodo.diasNoMes - corteDaPrimeiraFaixa;
    for (const [branchCode, valor] of metasDoMes) {
      const meta = metasPorFilial.get(branchCode) ?? { periodo: 0, diaPlanejado: 0 };
      meta.periodo += valor * proporcao;
      if (periodo === ultimoPeriodo && valor > 0) {
        meta.diaPlanejado = round(valor * pesoFaixa / diasFaixa);
      }
      metasPorFilial.set(branchCode, meta);
    }
  }

  for (const meta of metasPorFilial.values()) {
    meta.periodo = round(meta.periodo);
  }
  return metasPorFilial;
}

// Mesma regra de rateio, no grao de vendedor (nivel_3 das metas com seller_code).
export async function getMetasRankingPeriodo(
  startDate: Date,
  endDate: Date,
  branchCodes?: number[]
) {
  const periodos = getPeriodosCalendario(startDate, endDate);
  const porVendedor = new Map<number, number>();
  const geralPorFilial = new Map<number, number>();

  for (const periodo of periodos) {
    const metas = await metasService.getMetas(periodo.ano, periodo.mes);
    const proporcao = periodo.diasSelecionados / periodo.diasNoMes;
    for (const meta of metas) {
      if (meta.seller_code === null) continue;
      // A meta da filial real 2 pertence ao Atacado (2.3 na selecao), como no
      // comparativo por loja. DPA nao recebe essa meta. Filtramos cada registro
      // uma vez, mesmo quando DPA e Atacado estao selecionados juntos.
      const filialMeta = meta.branch_code === FABRICA_BRANCH_CODE
        ? ATACADO_BRANCH_CODE
        : meta.branch_code;
      if (branchCodes?.length && !branchCodes.includes(filialMeta)) continue;
      const isGeral = meta.seller_code === GERAL_SELLER_CODE;
      const acumulado = isGeral ? geralPorFilial : porVendedor;
      const chave = isGeral ? meta.branch_code : meta.seller_code;
      if (isGeral && (chave === 0 || EXCLUDED_BRANCH_CODES.has(chave))) continue;
      acumulado.set(
        chave,
        (acumulado.get(chave) || 0) + meta.nivel_3 * proporcao
      );
    }
  }

  for (const acumulado of [porVendedor, geralPorFilial]) {
    for (const [chave, valor] of acumulado) {
      acumulado.set(chave, round(valor));
    }
  }
  return { porVendedor, geralPorFilial };
}

// Calcular totais
export function calcularTotais(filiais: VendasFilial[]) {
  const totalFaturamento = filiais.reduce((sum, f) => sum + f.faturamento, 0);
  const totalPecas = filiais.reduce((sum, f) => sum + f.pecas, 0);
  const totalTransacoes = filiais.reduce((sum, f) => sum + f.transacoes, 0);
  const totalClientes = filiais.reduce((sum, f) => sum + f.clientes, 0);

  return {
    faturamento: round(totalFaturamento),
    pecas: totalPecas,
    transacoes: totalTransacoes,
    pa: totalTransacoes > 0 ? round(totalPecas / totalTransacoes) : 0,
    tm: totalTransacoes > 0 ? round(totalFaturamento / totalTransacoes) : 0,
    clientes: totalClientes,
    pm: totalPecas > 0 ? round(totalFaturamento / totalPecas) : 0,
    tm_cliente: totalClientes > 0 ? round(totalFaturamento / totalClientes) : 0,
    pac: totalClientes > 0 ? round(totalPecas / totalClientes) : 0,
  };
}

// Calcular variação
export function calcularVariacao(atual: number, anterior: number) {
  let percentual: number;
  if (anterior === 0) {
    percentual = atual > 0 ? 100 : 0;
  } else {
    percentual = ((atual - anterior) / anterior) * 100;
  }

  return {
    atual,
    anterior,
    diferenca: round(atual - anterior),
    percentual: round(percentual),
  };
}

// Projeção do mês (caminhada)
export async function getProjecaoMes(
  branchCode?: number,
  produtoFiltro?: ProdutoFiltro,
  diasExcluidos?: DiasExcluidos
) {
  const today = new Date();

  const startAtual = new Date(today.getFullYear(), today.getMonth(), 1);
  const endAtual = today;

  // Dia desmarcado nao conta como dia percorrido (mesma regra de getProjecaoFiliais).
  const diaAtual = Math.max(
    today.getDate() - contarDiasExcluidosNoPeriodo(diasExcluidos, startAtual, endAtual),
    1
  );

  const startAntParcial = new Date(today.getFullYear() - 1, today.getMonth(), 1);
  const endAntParcial = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());

  const ultimoDiaAntCompleto = new Date(today.getFullYear() - 1, today.getMonth() + 1, 0);
  const startAntCompleto = new Date(today.getFullYear() - 1, today.getMonth(), 1);

  // Parciais perdem os mesmos dias; o mes completo do ano anterior fica inteiro, porque
  // e o alvo da projecao (ver comentario em getProjecaoFiliais).
  const diasExcluidosAA = espelharDiasExcluidosAnoAnterior(diasExcluidos);
  const branchCodes = branchCode ? [branchCode] : undefined;
  const vendasAtual = await getVendasPeriodo(startAtual, endAtual, branchCodes, produtoFiltro, diasExcluidos);
  const vendasAntParcial = await getVendasPeriodo(startAntParcial, endAntParcial, branchCodes, produtoFiltro, diasExcluidosAA);
  const vendasAntCompleto = await getVendasPeriodo(startAntCompleto, ultimoDiaAntCompleto, branchCodes, produtoFiltro);

  const totalAtual = calcularTotais(vendasAtual);
  const totalAntParcial = calcularTotais(vendasAntParcial);
  const totalAntCompleto = calcularTotais(vendasAntCompleto);

  // Calcular caminhada
  let caminhadaFat: number;
  if (totalAntCompleto.faturamento > 0) {
    caminhadaFat = totalAntParcial.faturamento / totalAntCompleto.faturamento;
  } else {
    caminhadaFat = diaAtual / ultimoDiaAntCompleto.getDate();
  }
  caminhadaFat = Math.max(caminhadaFat, 0.01);

  const projecaoFaturamento = totalAtual.faturamento / caminhadaFat;
  const faltaFaturamento = projecaoFaturamento - totalAtual.faturamento;

  const ultimoDia = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const diasRestantes = Math.max(ultimoDia.getDate() - diaAtual, 0);

  const mediaDiariaNecessaria = diasRestantes > 0 ? faltaFaturamento / diasRestantes : 0;

  let varProjecaoVsAnt = 0;
  if (totalAntCompleto.faturamento > 0) {
    varProjecaoVsAnt = ((projecaoFaturamento - totalAntCompleto.faturamento) / totalAntCompleto.faturamento) * 100;
  }

  return {
    periodo_atual: {
      inicio: startAtual.toISOString().split('T')[0],
      fim: endAtual.toISOString().split('T')[0],
      dias_decorridos: diaAtual,
      dias_restantes: diasRestantes,
      dias_total: ultimoDia.getDate(),
    },
    realizado: {
      faturamento: totalAtual.faturamento,
      pecas: totalAtual.pecas,
      transacoes: totalAtual.transacoes,
      tm: totalAtual.tm,
      pa: totalAtual.pa,
    },
    caminhada: round(caminhadaFat * 100, 1),
    projecao: {
      faturamento: round(projecaoFaturamento),
    },
    falta_vender: {
      faturamento: round(faltaFaturamento),
      media_diaria_necessaria: round(mediaDiariaNecessaria),
    },
    variacao_vs_ano_anterior: round(varProjecaoVsAnt, 1),
  };
}

// Projeção por filiais
export async function getProjecaoFiliais(produtoFiltro?: ProdutoFiltro, diasExcluidos?: DiasExcluidos) {
  const today = new Date();

  const startAtual = new Date(today.getFullYear(), today.getMonth(), 1);
  const endAtual = today;

  // Dia corrido sem os dias desmarcados: o dia que nao entrou no faturamento tambem nao
  // pode contar como dia percorrido, senao a caminhada sai inflada e a projecao baixa.
  const diaAtual = Math.max(
    today.getDate() - contarDiasExcluidosNoPeriodo(diasExcluidos, startAtual, endAtual),
    1
  );

  const startAntParcial = new Date(today.getFullYear() - 1, today.getMonth(), 1);
  const endAntParcial = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());

  const ultimoDiaAntCompleto = new Date(today.getFullYear() - 1, today.getMonth() + 1, 0);
  const startAntCompleto = new Date(today.getFullYear() - 1, today.getMonth(), 1);

  const ultimoDia = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const diasRestantes = Math.max(ultimoDia.getDate() - today.getDate(), 0);

  // Os dois lados PARCIAIS perdem os mesmos dias (o do ano anterior espelhado), pra
  // caminhada comparar periodos equivalentes. O MES COMPLETO do ano anterior fica
  // inteiro de proposito: e o alvo da projecao - descontar dia dele faria a projecao
  // mirar "mes menos um dia" em vez do mes cheio.
  const diasExcluidosAA = espelharDiasExcluidosAnoAnterior(diasExcluidos);
  const filiaisAtual = await getVendasPeriodo(startAtual, endAtual, undefined, produtoFiltro, diasExcluidos);
  const filiaisAntParcial = await getVendasPeriodo(startAntParcial, endAntParcial, undefined, produtoFiltro, diasExcluidosAA);
  const filiaisAntCompleto = await getVendasPeriodo(startAntCompleto, ultimoDiaAntCompleto, undefined, produtoFiltro);

  // Criar dicionários para lookup
  const antParcialDict = new Map(filiaisAntParcial.map(f => [f.branch_code, f]));
  const antCompletoDict = new Map(filiaisAntCompleto.map(f => [f.branch_code, f]));

  // Calcular projeção por filial
  const projecoes = filiaisAtual.map(f => {
    const antParcial = antParcialDict.get(f.branch_code) || { faturamento: 0 };
    const antCompleto = antCompletoDict.get(f.branch_code) || { faturamento: 0 };

    let caminhada: number;
    if (antCompleto.faturamento > 0) {
      caminhada = antParcial.faturamento / antCompleto.faturamento;
    } else {
      caminhada = diaAtual / ultimoDia.getDate();
    }
    caminhada = Math.max(caminhada, 0.01);

    const projecaoFat = f.faturamento / caminhada;
    const falta = projecaoFat - f.faturamento;

    let varVsAnt = 0;
    if (antCompleto.faturamento > 0) {
      varVsAnt = ((projecaoFat - antCompleto.faturamento) / antCompleto.faturamento) * 100;
    }

    return {
      branch_code: f.branch_code,
      branch_name: f.branch_name,
      realizado: round(f.faturamento),
      caminhada: round(caminhada * 100, 1),
      projecao: round(projecaoFat),
      falta: round(falta),
      ano_anterior_completo: round(antCompleto.faturamento),
      variacao_vs_ano_anterior: round(varVsAnt, 1),
    };
  });

  // Calcular totais
  const totalRealizado = projecoes.reduce((sum, p) => sum + p.realizado, 0);
  const totalProjecao = projecoes.reduce((sum, p) => sum + p.projecao, 0);
  const totalFalta = projecoes.reduce((sum, p) => sum + p.falta, 0);
  const totalAntCompleto = projecoes.reduce((sum, p) => sum + p.ano_anterior_completo, 0);

  let totalVar = 0;
  if (totalAntCompleto > 0) {
    totalVar = ((totalProjecao - totalAntCompleto) / totalAntCompleto) * 100;
  }

  return {
    periodo: {
      inicio: startAtual.toISOString().split('T')[0],
      fim: endAtual.toISOString().split('T')[0],
      dias_decorridos: diaAtual,
      dias_restantes: diasRestantes,
    },
    filiais: projecoes,
    total: {
      realizado: round(totalRealizado),
      projecao: round(totalProjecao),
      falta: round(totalFalta),
      ano_anterior_completo: round(totalAntCompleto),
      variacao_vs_ano_anterior: round(totalVar, 1),
    },
  };
}
