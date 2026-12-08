import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { ATACADO_BRANCH_CODE, DPA_BRANCH_CODE, FILIAIS } from '../config/constants.js';
import { familiaCorSql } from './dashboardEstoque.service.js';
import { filtroLocalEstoqueSql, getColunasEstoque, localEstoqueSql } from './estoqueLocal.service.js';
import {
  AGRUPAMENTO_COR_JOIN, OPERACAO_JOIN, PCP_ESTOQUE_LIQUIDO_SKU_FILTER,
  QUANTIDADE_COM_SINAL, SALE_OPERATION_FILTER,
} from './relatorioBase.service.js';
import { getProducaoAtual, ProducaoRelatorioDados } from './relatorioBaseProducao.service.js';

export const CLASSIFICACOES_GRADE = {
  categoria: 'class_categoria',
  linha: 'class_linha',
  genero: 'class_genero',
  status: 'class_status',
  colecao: 'class_colecao',
} as const;

export type ClassificacaoGrade = keyof typeof CLASSIFICACOES_GRADE;

interface RecorteCor {
  corGeral?: string;
  corAgrupada?: string;
  corFinal?: string;
}

export interface SelecaoGrade extends RecorteCor {
  referencia?: string;
  classificacao?: { chave: ClassificacaoGrade; valor: string };
}

interface GradeFiltro extends RecorteCor {
  inicio: string;
  fim: string;
  referencia?: string;
  referenciaExata?: boolean;
  loja?: number;
  selecoes?: SelecaoGrade[];
  classificarPor?: ClassificacaoGrade;
  classificacoes: Partial<Record<ClassificacaoGrade, string[]>>;
}

const REFERENCIAS_POR_PAGINA = 50;

function sugerirCorGeral(cor: Prisma.Sql): Prisma.Sql {
  const familia = familiaCorSql(cor);
  return Prisma.sql`COALESCE(REGEXP_REPLACE(REGEXP_REPLACE(${familia}, '^AZUL MARINHO$', 'AZUL'), '^MARRON$', 'MARROM'), UPPER(${cor}))`;
}

const corAgrupada = Prisma.sql`NULLIF(TRIM(ag.nome), '')`;
const corOriginal = Prisma.sql`COALESCE(NULLIF(TRIM(a.color_name), ''), NULLIF(TRIM(a.color_code), ''))`;
const corGeralSugerida = sugerirCorGeral(corAgrupada);
const familiaCorOriginal = sugerirCorGeral(corOriginal);
const corAgrupadaNome = Prisma.sql`COALESCE(${corAgrupada}, ${corOriginal})`;
const corAgrupadaChave = Prisma.sql`CASE WHEN ag.id IS NULL
  THEN 'cor:' || COALESCE(UPPER(${corAgrupadaNome}), '')
  ELSE 'grupo:' || ag.id::text
END`;
const corFinalChave = Prisma.sql`COALESCE(NULLIF(TRIM(a.color_code), ''), NULLIF(TRIM(a.color_name), ''), '')`;

async function joinCorGeral() {
  const [schema] = await prisma.$queryRaw<Array<{ existe: boolean }>>`
    SELECT to_regclass('pcp_cor_geral_de_para') IS NOT NULL AS existe
  `;
  return schema.existe
    ? { join: Prisma.sql`LEFT JOIN pcp_cor_geral_de_para cg ON cg.grupo_id = ag.id`, cor: Prisma.sql`cg.cor_geral` }
    : { join: Prisma.empty, cor: Prisma.sql`NULL::text` };
}

export async function getCoresGerais() {
  const mapeamento = await joinCorGeral();
  return prisma.$queryRaw<Array<{ grupoId: number; corAgrupada: string; corGeral: string | null; sugestao: string | null }>>`
    SELECT ag.id AS "grupoId", ag.nome AS "corAgrupada", ${mapeamento.cor} AS "corGeral",
      ${corGeralSugerida} AS sugestao
    FROM agrupamento_grupos ag
    ${mapeamento.join}
    WHERE ag.tipo = 'cor_produto'
    ORDER BY ag.nome
  `;
}

interface GradeRow {
  raiz: string;
  descricao: string | null;
  tamanho: string;
  cor_geral: string | null;
  cor_agrupada: string | null;
  cor_agrupada_chave: string;
  cor_final_chave: string;
  cor_codigo: string | null;
  cor_nome: string | null;
  product_code: number;
  sku_venda: boolean;
  venda: Prisma.Decimal;
  estoque: Prisma.Decimal;
}

type EscopoGrade = 'detalhe' | 'geral' | 'referencias' | 'lojas';

const localVenda = Prisma.sql`CASE
  WHEN t.branch_code = 2 AND co.description ILIKE '%ATACADO%' THEN ${ATACADO_BRANCH_CODE}::int
  WHEN t.branch_code = 2 THEN ${DPA_BRANCH_CODE}::int
  ELSE t.branch_code
END`;

function temRecorteCor(filtro: RecorteCor) {
  return filtro.corGeral !== undefined || filtro.corAgrupada !== undefined || filtro.corFinal !== undefined;
}

function condicoesCor(filtro: RecorteCor, corGeral: Prisma.Sql) {
  const condicoes: Prisma.Sql[] = [];
  if (filtro.corGeral !== undefined) condicoes.push(Prisma.sql`COALESCE(${corGeral}, '') = ${filtro.corGeral}`);
  if (filtro.corAgrupada !== undefined) condicoes.push(Prisma.sql`${corAgrupadaChave} = ${filtro.corAgrupada}`);
  if (filtro.corFinal !== undefined) condicoes.push(Prisma.sql`${corFinalChave} = ${filtro.corFinal}`);
  return condicoes;
}

async function gradeSql(filtro: GradeFiltro, escopo: EscopoGrade, cursor?: string): Promise<Prisma.Sql> {
  const selecoes = filtro.selecoes ?? [];
  const mapeamento = escopo === 'detalhe' || temRecorteCor(filtro) || selecoes.some(temRecorteCor) ? await joinCorGeral() : null;
  const raiz = filtro.classificarPor
    ? Prisma.sql`TRIM(${Prisma.raw(`a.${CLASSIFICACOES_GRADE[filtro.classificarPor]}`)})`
    : Prisma.sql`TRIM(a.reference_code)`;
  const codigo = filtro.referencia;
  const sufixo = ` ${codigo ?? ''}`;
  const referencia = !codigo ? Prisma.empty
    : filtro.referenciaExata ? Prisma.sql`AND TRIM(a.reference_code) = ${codigo}`
    : codigo.includes(' ') ? Prisma.sql`AND a.reference_code = ${codigo}`
    : Prisma.sql`AND (a.reference_code = ${codigo} OR RIGHT(RTRIM(a.reference_code), LENGTH(${sufixo}::text)) = ${sufixo})`;
  const classificacoes = Object.entries(filtro.classificacoes).map(([chave, valores]) =>
    Prisma.sql`TRIM(${Prisma.raw(`a.${CLASSIFICACOES_GRADE[chave as ClassificacaoGrade]}`)}) IN (${Prisma.join(valores)})`);
  const classFiltro = classificacoes.length ? Prisma.sql`AND ${Prisma.join(classificacoes, ' AND ')}` : Prisma.empty;

  const corGeral = Prisma.sql`CASE WHEN ag.id IS NOT NULL THEN COALESCE(${mapeamento?.cor ?? Prisma.sql`NULL::text`}, ${corGeralSugerida})
          ELSE ${familiaCorOriginal}
        END`;
  const colunasCor = escopo === 'detalhe' ? Prisma.sql`
        ${corGeral} AS cor_geral, ${corAgrupadaNome} AS cor_agrupada,
        ${corAgrupadaChave} AS cor_agrupada_chave, ${corFinalChave} AS cor_final_chave,
        NULLIF(TRIM(a.color_code), '') AS cor_codigo, NULLIF(TRIM(a.color_name), '') AS cor_nome,
  ` : Prisma.empty;
  const condicoesRecorte = condicoesCor(filtro, corGeral);
  if (selecoes.length) {
    const opcoes = selecoes.map(selecao => {
      const condicoes = condicoesCor(selecao, corGeral);
      if (selecao.referencia !== undefined) condicoes.push(Prisma.sql`TRIM(a.reference_code) = ${selecao.referencia}`);
      if (selecao.classificacao) {
        const { chave, valor } = selecao.classificacao;
        condicoes.push(Prisma.sql`TRIM(${Prisma.raw(`a.${CLASSIFICACOES_GRADE[chave]}`)}) = ${valor}`);
      }
      return Prisma.sql`(${Prisma.join(condicoes, ' AND ')})`;
    });
    condicoesRecorte.push(Prisma.sql`(${Prisma.join(opcoes, ' OR ')})`);
  }
  const colunaRecorte = condicoesRecorte.length
    ? Prisma.sql`, (${Prisma.join(condicoesRecorte, ' AND ')}) AS no_selecionado`
    : Prisma.empty;
  const depoisDaReferencia = escopo === 'referencias' && cursor
    ? Prisma.sql`AND ${raiz} > ${cursor}`
    : Prisma.empty;
  const porLoja = escopo === 'lojas';
  const localSaldo = porLoja ? Prisma.sql`, ${localEstoqueSql('s')} AS local` : Prisma.empty;
  const colunaLocalEstoque = porLoja ? Prisma.sql`, local` : Prisma.empty;
  const colunaLocalVenda = porLoja ? Prisma.sql`, ${localVenda} AS local` : Prisma.empty;
  const grupoLocalVenda = porLoja ? Prisma.sql`, 2` : Prisma.empty;
  const filtroVenda = filtro.loja === undefined ? Prisma.empty : Prisma.sql`AND ${localVenda} = ${filtro.loja}`;
  return Prisma.sql`
    WITH produtos_validos AS MATERIALIZED (
      SELECT ${colunasCor} a.product_sku, a.product_code, ${raiz} AS raiz,
        NULLIF(TRIM(a.reference_name), '') AS descricao,
        COALESCE(NULLIF(TRIM(a.size), ''), 'Sem tamanho') AS tamanho ${colunaRecorte}
      FROM produto_analitico a
      LEFT JOIN produtos p ON p.product_sku = a.product_sku
      ${mapeamento ? Prisma.sql`${AGRUPAMENTO_COR_JOIN} ${mapeamento.join}` : Prisma.empty}
      WHERE NULLIF(TRIM(a.reference_code), '') IS NOT NULL
        AND (p.is_finished_product = true OR p.is_finished_product IS NULL)
        AND TRIM(UPPER(COALESCE(a.class_tipo, ''))) <> 'USO E CONSUMO'
        ${PCP_ESTOQUE_LIQUIDO_SKU_FILTER}
        ${referencia} ${classFiltro} ${depoisDaReferencia}
    ), skus AS MATERIALIZED (
      SELECT * FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY product_code ORDER BY
          (product_sku LIKE 'PRODUCT_CODE:%'), product_sku) = 1 AS sku_venda
        FROM produtos_validos
      ) classificados
      ${condicoesRecorte.length ? Prisma.sql`WHERE no_selecionado` : Prisma.empty}
    ), ultimo_saldo AS (
      SELECT DISTINCT ON (s.product_sku, s.branch_code, s.stock_code) s.product_sku, s.stock ${localSaldo}
      FROM skus a JOIN prd_saldo s ON s.product_sku = a.product_sku
      WHERE TRUE ${filtroLocalEstoqueSql(filtro.loja === undefined ? undefined : [filtro.loja], 's')}
      ORDER BY s.product_sku, s.branch_code, s.stock_code, s.captured_at DESC, s.id DESC
    ), estoque AS (
      SELECT product_sku ${colunaLocalEstoque}, SUM(stock) AS quantidade
      FROM ultimo_saldo GROUP BY product_sku ${colunaLocalEstoque}
    ), periodo AS MATERIALIZED (
      SELECT branch_code, transaction_code, operation_code FROM transacoes
      WHERE status = 4 AND dt_fatura >= ${filtro.inicio}::date AND dt_fatura < ${filtro.fim}::date + INTERVAL '1 day'
      UNION ALL
      SELECT branch_code, transaction_code, operation_code FROM transacoes
      WHERE status = 4 AND dt_fatura IS NULL
        AND transaction_date >= ${filtro.inicio}::date AND transaction_date < ${filtro.fim}::date + INTERVAL '1 day'
    ), vendas AS (
      SELECT ti.product_code ${colunaLocalVenda}, SUM(${QUANTIDADE_COM_SINAL}) AS quantidade
      FROM skus a
      JOIN transacao_itens ti ON ti.product_code = a.product_code AND ti.seller_code != 1
      JOIN periodo t ON t.branch_code = ti.branch_code AND t.transaction_code = ti.transaction_code
      ${OPERACAO_JOIN}
      WHERE a.sku_venda AND ${SALE_OPERATION_FILTER} ${filtroVenda}
      GROUP BY 1 ${grupoLocalVenda}
    )
  `;
}

async function getGradeRows(filtro: GradeFiltro): Promise<GradeRow[]> {
  const cte = await gradeSql(filtro, 'detalhe');
  return prisma.$queryRaw<GradeRow[]>`
    ${cte}
    SELECT a.*, COALESCE(v.quantidade, 0) AS venda, COALESCE(e.quantidade, 0) AS estoque
    FROM skus a
    LEFT JOIN vendas v ON a.sku_venda AND v.product_code = a.product_code
    LEFT JOIN estoque e ON e.product_sku = a.product_sku
    ORDER BY a.raiz, a.product_code, a.product_sku
  `;
}

interface Medidas {
  venda: number;
  estoque: number;
  emProcesso: number;
}

interface NoGrade {
  chave: string;
  nome: string;
  descricao?: string;
  codigoFoto?: number;
  total: Medidas;
  grade: Map<string, Medidas>;
  filhos: Map<string, NoGrade>;
}

const ordenar = new Intl.Collator('pt-BR', { numeric: true });
const gradeLetras = ['RN', 'PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'U'];

function ordenarTamanhos(tamanhos: Set<string>) {
  const posicao = (tamanho: string) => {
    const indice = gradeLetras.indexOf(tamanho.toUpperCase());
    return indice < 0 ? gradeLetras.length : indice;
  };
  return [...tamanhos].sort((a, b) => posicao(a) - posicao(b) || ordenar.compare(a, b));
}

function somar(destino: Medidas, medidas: Medidas) {
  destino.venda += medidas.venda;
  destino.estoque += medidas.estoque;
  destino.emProcesso += medidas.emProcesso;
}

function temMedidas({ venda, estoque, emProcesso }: Medidas) {
  return venda !== 0 || estoque !== 0 || emProcesso !== 0;
}

function tamanhosComMedidas(nos: Map<string, NoGrade>, tamanhos = new Set<string>()) {
  for (const no of nos.values()) {
    for (const [tamanho, medidas] of no.grade) {
      if (temMedidas(medidas)) tamanhos.add(tamanho);
    }
    tamanhosComMedidas(no.filhos, tamanhos);
  }
  return tamanhos;
}

function acumular(nos: Map<string, NoGrade>, chave: string, nome: string, tamanho: string, medidas: Medidas) {
  let no = nos.get(chave);
  if (!no) {
    no = { chave, nome, total: { venda: 0, estoque: 0, emProcesso: 0 }, grade: new Map(), filhos: new Map() };
    nos.set(chave, no);
  }
  const celula = no.grade.get(tamanho) ?? { venda: 0, estoque: 0, emProcesso: 0 };
  somar(celula, medidas);
  no.grade.set(tamanho, celula);
  somar(no.total, medidas);
  return no;
}

function serializar(nos: Map<string, NoGrade>, nivel = 0, ordenarNos = true): GradeNo[] {
  const valores = [...nos.values()];
  if (ordenarNos) valores.sort((a, b) => ordenar.compare(a.nome, b.nome));
  return valores.map(no => {
    const { grade, filhos, ...dados } = no;
    const medidas = ({ venda, estoque, emProcesso }: Medidas) =>
      nivel === 3 ? { venda, estoque } : { venda, estoque, emProcesso };
    return {
      ...dados, total: medidas(no.total),
      grade: Object.fromEntries([...grade].map(([tamanho, celula]) => [tamanho, medidas(celula)])),
      filhos: serializar(filhos, nivel + 1),
    };
  });
}

interface GradeNo {
  chave: string;
  nome: string;
  descricao?: string;
  codigoFoto?: number;
  total: Omit<Medidas, 'emProcesso'> & Partial<Pick<Medidas, 'emProcesso'>>;
  grade: Record<string, GradeNo['total']>;
  filhos: GradeNo[];
}

async function getProducaoPorLoja(loja?: number) {
  const filtro = loja === undefined ? Prisma.empty : Prisma.sql`WHERE op.local = ${loja}`;
  const dados = await prisma.$queryRaw<Array<{
    captured_at: Date | null; local: number | null; product_code: number | null; quantidade: Prisma.Decimal | null;
  }>>`
    WITH captura AS (SELECT MAX(synced_at) AS captured_at FROM ops_em_producao),
    pendencias AS (
      SELECT CASE WHEN o.branch_code = 2 THEN ${DPA_BRANCH_CODE}::int ELSE o.branch_code END AS local,
        o.product_code, o.quantidade_pendente
      FROM ops_em_producao o CROSS JOIN captura c
      WHERE o.quantidade_pendente > 0
        AND (COALESCE(o.insert_date, o.dt_inicio) IS NULL OR COALESCE(o.insert_date, o.dt_inicio)::date
          <= ((c.captured_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date)
    )
    SELECT c.captured_at, p.local, p.product_code, p.quantidade
    FROM captura c
    LEFT JOIN (
      SELECT op.local, op.product_code, SUM(op.quantidade_pendente) AS quantidade
      FROM pendencias op ${filtro} GROUP BY 1, 2
    ) p ON TRUE
  `;
  const capturedAt = dados[0]?.captured_at?.toISOString() ?? null;
  const info: ProducaoRelatorioDados['info'] = {
    disponivel: capturedAt !== null, capturedAt, fonte: capturedAt ? 'atual' : 'indisponivel',
  };
  return {
    info,
    rows: dados.flatMap(({ local, product_code, quantidade }) =>
      local === null || product_code === null || quantidade === null ? [] : [{ local, product_code, quantidade }]),
  };
}

function getProducaoGrade(filtro: GradeFiltro): Promise<ProducaoRelatorioDados> {
  return filtro.loja === undefined ? getProducaoAtual() : getProducaoPorLoja(filtro.loja);
}

export async function getGradeVendaEstoqueLojas(filtro: GradeFiltro) {
  const [cte, producao, locais] = await Promise.all([
    gradeSql(filtro, 'lojas'), getProducaoPorLoja(), getColunasEstoque(),
  ]);
  const rows = await prisma.$queryRaw<Array<{
    local: number; tamanho: string; venda: Prisma.Decimal; estoque: Prisma.Decimal; em_processo: Prisma.Decimal;
  }>>`
    ${cte}, em_processo AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(producao.rows)}::jsonb)
        AS op(local integer, product_code integer, quantidade numeric)
    ), medidas AS (
      SELECT e.local, a.tamanho, 0 AS venda, e.quantidade AS estoque, 0 AS em_processo
      FROM estoque e JOIN skus a ON a.product_sku = e.product_sku
      UNION ALL
      SELECT v.local, a.tamanho, v.quantidade, 0, 0
      FROM vendas v JOIN skus a ON a.sku_venda AND a.product_code = v.product_code
      UNION ALL
      SELECT op.local, a.tamanho, 0, 0, op.quantidade
      FROM em_processo op JOIN skus a ON a.sku_venda AND a.product_code = op.product_code
    )
    SELECT local, tamanho, COALESCE(SUM(venda), 0) AS venda,
      COALESCE(SUM(estoque), 0) AS estoque, COALESCE(SUM(em_processo), 0) AS em_processo
    FROM medidas WHERE venda <> 0 OR estoque <> 0 OR em_processo <> 0
    GROUP BY local, tamanho
  `;
  const raizes = new Map<string, NoGrade>();
  const tamanhos = new Set<string>();
  const nomes = new Map(locais.map(local => [local.branchCode, local.label]));
  for (const row of rows) {
    tamanhos.add(row.tamanho);
    acumular(raizes, String(row.local), nomes.get(row.local) ?? FILIAIS[row.local] ?? `Filial ${row.local}`, row.tamanho, {
      venda: Number(row.venda), estoque: Number(row.estoque), emProcesso: Number(row.em_processo),
    });
  }
  const ordem = new Map(locais.map(({ branchCode }, indice) => [String(branchCode), indice]));
  const linhas = serializar(raizes).sort((a, b) =>
    (ordem.get(a.chave) ?? locais.length) - (ordem.get(b.chave) ?? locais.length));
  return { tamanhos: ordenarTamanhos(tamanhos), producao: producao.info, linhas };
}

export async function getGradeVendaEstoqueGeral(filtro: GradeFiltro, escopo: 'geral' | 'referencias', cursor?: string) {
  const [cte, producao] = await Promise.all([gradeSql(filtro, escopo, cursor), getProducaoGrade(filtro)]);
  const raiz = escopo === 'geral' ? Prisma.sql`'Geral'::text` : Prisma.sql`a.raiz`;
  // Um total zerado pode conter valores que se compensam e aparecem ao expandir a grade.
  const tamanhosComDados = escopo === 'geral' ? Prisma.sql`
    HAVING BOOL_OR(COALESCE(v.quantidade, 0) <> 0 OR COALESCE(e.quantidade, 0) <> 0 OR COALESCE(op.quantidade, 0) <> 0)
  ` : Prisma.empty;
  const pagina = escopo === 'referencias' ? Prisma.sql`
    JOIN (
      SELECT raiz FROM grade
      GROUP BY raiz
      HAVING BOOL_OR(venda <> 0 OR estoque <> 0 OR em_processo <> 0)
      ORDER BY raiz
      LIMIT ${REFERENCIAS_POR_PAGINA + 1}
    ) referencias USING (raiz)
  ` : Prisma.empty;
  const pendencias = JSON.stringify(producao.rows);
  const rows = await prisma.$queryRaw<Array<{
    raiz: string;
    tamanho: string;
    descricao: string | null;
    codigo_foto: number | null;
    venda: Prisma.Decimal;
    estoque: Prisma.Decimal;
    em_processo: Prisma.Decimal;
  }>>`
    ${cte}, em_processo AS (
      SELECT * FROM jsonb_to_recordset(${pendencias}::jsonb) AS op(product_code integer, quantidade numeric)
    ), grade AS (
      SELECT ${raiz} AS raiz, a.tamanho,
        MIN(a.descricao) AS descricao,
        MIN(a.product_code) FILTER (WHERE a.product_code > 0) AS codigo_foto,
        COALESCE(SUM(v.quantidade), 0) AS venda,
        COALESCE(SUM(e.quantidade), 0) AS estoque,
        COALESCE(SUM(op.quantidade), 0) AS em_processo
      FROM skus a
      LEFT JOIN vendas v ON a.sku_venda AND v.product_code = a.product_code
      LEFT JOIN estoque e ON e.product_sku = a.product_sku
      LEFT JOIN em_processo op ON a.sku_venda AND op.product_code = a.product_code
      GROUP BY 1, 2
      ${tamanhosComDados}
    )
    SELECT grade.* FROM grade ${pagina} ORDER BY grade.raiz, grade.tamanho
  `;
  const raizes = new Map<string, NoGrade>();
  const tamanhos = new Set<string>();
  let temMais = false;
  for (const row of rows) {
    if (!raizes.has(row.raiz) && raizes.size >= REFERENCIAS_POR_PAGINA) {
      temMais = true;
      break;
    }
    const medidas = {
      venda: Number(row.venda), estoque: Number(row.estoque), emProcesso: Number(row.em_processo),
    };
    if (escopo === 'geral' || temMedidas(medidas)) tamanhos.add(row.tamanho);
    const no = acumular(raizes, row.raiz, row.raiz, row.tamanho, medidas);
    if (escopo === 'referencias') {
      if (row.descricao) no.descricao ??= row.descricao;
      if (row.codigo_foto) no.codigoFoto ??= row.codigo_foto;
    }
  }
  const linhas = serializar(raizes, 0, false);
  return {
    tamanhos: ordenarTamanhos(tamanhos), producao: producao.info, linhas,
    proximaReferencia: temMais ? linhas.at(-1)!.chave : null,
  };
}

export async function getGradeVendaEstoque(filtro: GradeFiltro) {
  const [rows, producao] = await Promise.all([getGradeRows(filtro), getProducaoGrade(filtro)]);
  const pendencias = new Map(producao.rows.map(row => [row.product_code, Number(row.quantidade)]));
  const raizes = new Map<string, NoGrade>();
  for (const row of rows) {
    const medidas = {
      venda: Number(row.venda),
      estoque: Number(row.estoque),
      emProcesso: row.sku_venda ? (pendencias.get(row.product_code) ?? 0) : 0,
    };
    const raiz = acumular(raizes, row.raiz, row.raiz, row.tamanho, medidas);
    if (!filtro.classificarPor) {
      if (row.descricao) raiz.descricao ??= row.descricao;
      if (row.product_code > 0) raiz.codigoFoto ??= row.product_code;
    }
    const geral = acumular(raiz.filhos, row.cor_geral ?? '', row.cor_geral ?? 'Sem cor geral', row.tamanho, medidas);
    const agrupada = acumular(geral.filhos, row.cor_agrupada_chave, row.cor_agrupada ?? 'Sem cor', row.tamanho, medidas);
    const corFinal = row.cor_codigo && row.cor_nome && row.cor_codigo !== row.cor_nome
      ? `${row.cor_codigo} - ${row.cor_nome}`
      : row.cor_nome ?? row.cor_codigo ?? 'Sem cor';
    acumular(agrupada.filhos, row.cor_final_chave, corFinal, row.tamanho, medidas);
  }
  if (!filtro.classificarPor) {
    for (const [chave, no] of raizes) {
      const temInformacao = [...no.grade.values()].some(temMedidas);
      if (!temInformacao) raizes.delete(chave);
    }
  }
  return {
    tamanhos: ordenarTamanhos(tamanhosComMedidas(raizes)),
    producao: producao.info,
    linhas: serializar(raizes),
  };
}
