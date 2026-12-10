import { Request, Response, Router } from 'express';
import {
  CLASSIFICACOES_GRADE, ClassificacaoGrade, SelecaoGrade, getCoresGerais, getGradeVendaEstoque,
  getGradeVendaEstoqueGeral, getGradeVendaEstoqueLojas,
} from '../services/gradeVendaEstoque.service.js';
import { ATACADO_BRANCH_CODE, DPA_BRANCH_CODE } from '../config/constants.js';

const router = Router();
const dimensoes = Object.keys(CLASSIFICACOES_GRADE) as ClassificacaoGrade[];

function dataValida(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith('0000')) return false;
  const data = new Date(valor);
  return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}

function selecaoValida(valor: unknown): valor is SelecaoGrade {
  if (!valor || typeof valor !== 'object') return false;
  const item = valor as Record<string, unknown>;
  if (['corGeral', 'corAgrupada', 'corFinal'].some(chave =>
    item[chave] !== undefined && typeof item[chave] !== 'string')) return false;
  if (item.referencia !== undefined) {
    return typeof item.referencia === 'string' && item.referencia.length > 0 && item.classificacao === undefined;
  }
  if (!item.classificacao || typeof item.classificacao !== 'object') return false;
  const { chave, valor: classificacao } = item.classificacao as Record<string, unknown>;
  return dimensoes.some(dimensao => dimensao === chave) && typeof classificacao === 'string' && classificacao.length > 0;
}

router.get('/grade-venda-estoque/cores-gerais', async (_req, res) => {
  try {
    res.json(await getCoresGerais());
  } catch (error) {
    console.error('Erro ao consultar o de-para de Cor Geral:', error);
    res.status(500).json({ error: 'Não foi possível carregar o de-para de Cor Geral.' });
  }
});

async function consultarGrade(req: Request, res: Response) {
  const { inicio, fim, referencia, classificarPor, nivel, depoisDaReferencia, loja: lojaQuery } = req.query;
  const { corGeral, corAgrupada, corFinal } = req.query;
  const selecoes: unknown = req.method === 'POST' ? req.body?.selecoes : undefined;
  if (req.method === 'POST' && (!Array.isArray(selecoes) || !selecoes.every(selecaoValida))) {
    res.status(400).json({ error: 'Seleção de linhas inválida.' });
    return;
  }
  if (!dataValida(inicio) || !dataValida(fim) || inicio > fim) {
    res.status(400).json({ error: 'Informe um período de venda válido.' });
    return;
  }
  const referenciaExata = req.query.referenciaExata === 'true';
  if ((corGeral !== undefined && typeof corGeral !== 'string')
    || (corAgrupada !== undefined && typeof corAgrupada !== 'string')
    || (corFinal !== undefined && typeof corFinal !== 'string')) {
    res.status(400).json({ error: 'Seleção de cor inválida.' });
    return;
  }
  const codigo = typeof referencia === 'string' ? referencia.trim() : '';
  const classificacoes: Partial<Record<ClassificacaoGrade, string[]>> = {};
  for (const dimensao of dimensoes) {
    const query = req.query[dimensao];
    const valores = (Array.isArray(query) ? query : [query])
      .flatMap(valor => typeof valor === 'string' && valor.trim() ? [valor.trim()] : []);
    if (valores.length) classificacoes[dimensao] = [...new Set(valores)];
  }
  const dimensao = dimensoes.find(chave => chave === classificarPor);
  if (classificarPor !== undefined && (!dimensao || !classificacoes[dimensao]?.length)) {
    res.status(400).json({ error: 'Selecione os valores da classificação analisada.' });
    return;
  }
  const cursor = typeof depoisDaReferencia === 'string' ? depoisDaReferencia : undefined;
  const loja = typeof lojaQuery === 'string' && /^-?[1-9]\d*$/.test(lojaQuery) ? Number(lojaQuery) : undefined;
  if (lojaQuery !== undefined && (loja === undefined || loja > 2147483647 || loja === 2
    || (loja < 0 && loja !== DPA_BRANCH_CODE && loja !== ATACADO_BRANCH_CODE))) {
    res.status(400).json({ error: 'Informe uma loja válida.' });
    return;
  }
  if ((nivel !== undefined && nivel !== 'referencias' && nivel !== 'lojas')
    || (nivel === 'lojas' && (loja !== undefined || dimensao))
    || (nivel === 'referencias' && (dimensao || (loja === undefined && codigo)))
    || (loja !== undefined && nivel === undefined && (!codigo || dimensao))
    || (depoisDaReferencia !== undefined && (nivel !== 'referencias' || !cursor))) {
    res.status(400).json({ error: 'Seleção de referências inválida.' });
    return;
  }

  try {
    const filtro = {
      inicio, fim, referencia: dimensao ? undefined : referenciaExata ? codigo : codigo.toUpperCase(),
      referenciaExata, classificarPor: dimensao, classificacoes, loja, corGeral, corAgrupada, corFinal,
      selecoes: Array.isArray(selecoes) ? selecoes : undefined,
    };
    if (nivel === 'lojas') {
      res.json(await getGradeVendaEstoqueLojas(filtro));
    } else if (nivel === 'referencias') {
      res.json(await getGradeVendaEstoqueGeral(filtro, nivel, cursor));
    } else if (codigo || dimensao) {
      res.json(await getGradeVendaEstoque(filtro));
    } else {
      res.json(await getGradeVendaEstoqueGeral(filtro, 'geral'));
    }
  } catch (error) {
    console.error('Erro ao consultar a Grade de Vendas e Estoque:', error);
    res.status(500).json({ error: 'Não foi possível consultar a Grade de Vendas e Estoque.' });
  }
}

router.route('/grade-venda-estoque').get(consultarGrade).post(consultarGrade);

export default router;
