'use client';

import { FormEvent, Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ProdutoImagensModal } from '@/components/pcp/ProdutoImagensModal';
import { Button } from '@/components/ui/Button';
import { ClassificacaoMultiSelect } from '@/components/ui/ClassificacaoMultiSelect';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { gradeVendaEstoqueConfigApi, produtosApi } from '@/lib/api';
import {
  gradeVendaEstoqueApi, pcpApi, GradeVendaEstoqueClassificacao, GradeVendaEstoqueCorGeral,
  GradeVendaEstoqueFiltro, GradeVendaEstoqueMedidas, GradeVendaEstoqueNo, GradeVendaEstoqueResponse, GradeVendaEstoqueSelecao,
  PcpClassificacaoDimensao,
} from '@/lib/pcpApi';

const dimensoes = {
  categoria: 'Categoria', linha: 'Linha', genero: 'Gênero', status: 'Status', colecao: 'Coleção',
} as const;
const chaves = Object.keys(dimensoes) as GradeVendaEstoqueClassificacao[];
const quantidade = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 });
const cobertura = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const campos = [
  { chave: 'venda', rotulo: 'Venda TT' },
  { chave: 'estoque', rotulo: 'Estoque TT' },
  { chave: 'cobertura', rotulo: 'Cobertura' },
  { chave: 'emProcesso', rotulo: 'Em processo' },
] as const;
const medidasVazias = { venda: 0, estoque: 0, emProcesso: 0 };
type Campo = (typeof campos)[number]['chave'];

// A API de fotos aceita quatro consultas simultâneas. Reserva uma para abrir a galeria.
const filasMiniaturas = [Promise.resolve(), Promise.resolve(), Promise.resolve()];
let proximaFilaMiniaturas = 0;

function enfileirarMiniatura(carregar: () => Promise<void>) {
  const fila = proximaFilaMiniaturas;
  proximaFilaMiniaturas = (fila + 1) % filasMiniaturas.length;
  filasMiniaturas[fila] = filasMiniaturas[fila].then(carregar).catch(() => {});
}

interface SelecaoGrade {
  id: string;
  titulo: string;
  recorte: GradeVendaEstoqueSelecao;
}

function formatar(campo: Campo, medidas: GradeVendaEstoqueMedidas, producaoDisponivel: boolean) {
  if (campo === 'cobertura') return medidas.venda === 0 ? '—' : cobertura.format(medidas.estoque / medidas.venda);
  if (campo === 'emProcesso' && !producaoDisponivel) return '—';
  return quantidade.format(medidas[campo] ?? 0);
}

function FotoReferencia({ referencia, codigo, token }: {
  referencia: string; codigo: number; token: string;
}) {
  const [foto, setFoto] = useState<string | null>();
  const [aberta, setAberta] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function carregar() {
      if (controller.signal.aborted) return;
      const dados = await produtosApi.getImagens(token, codigo, controller.signal);
      if (controller.signal.aborted) return;
      const imagem = dados.images[0];
      setFoto(imagem ? `data:${imagem.mimeType};base64,${imagem.base64}` : null);
    }

    const elemento = botao.current;
    if (!elemento) return;
    if (typeof IntersectionObserver === 'undefined') {
      enfileirarMiniatura(carregar);
      return () => controller.abort();
    }
    const observador = new IntersectionObserver(entradas => {
      if (controller.signal.aborted || !entradas.some(entrada => entrada.isIntersecting)) return;
      observador.disconnect();
      enfileirarMiniatura(carregar);
    });
    observador.observe(elemento);
    return () => {
      observador.disconnect();
      controller.abort();
    };
  }, [codigo, token]);

  if (foto === null && !aberta) return <span className="text-xs text-slate-500">Sem foto</span>;

  return (
    <>
      <button ref={botao} type="button" className="inline-flex h-20 w-20 items-center justify-center text-xs font-medium text-blue-800 hover:underline"
        aria-label={`Ver fotos de ${referencia}`} onClick={() => setAberta(true)}>
        {foto ? <img className="mx-auto h-20 w-20 rounded object-contain" src={foto} alt={referencia}
          onError={() => setFoto(undefined)} /> : 'Ver fotos'}
      </button>
      {aberta && createPortal(
        <ProdutoImagensModal referencia={referencia} codigo={codigo} onClose={() => setAberta(false)} />,
        document.body,
      )}
    </>
  );
}

function MatrizGrade({ data, filtro, rotulo, token, porLoja = false, selecoes, onSelecionar }: {
  data: GradeVendaEstoqueResponse; filtro: GradeVendaEstoqueFiltro; rotulo: string; token: string; porLoja?: boolean;
  selecoes?: SelecaoGrade[]; onSelecionar?: (selecao: SelecaoGrade) => void;
}) {
  const prefixo = useId();
  const idsSelecionados = new Set(selecoes?.map(item => item.id));
  const geral = !filtro.referencia && !filtro.classificarPor;
  const carregaReferencias = geral || porLoja;
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [paginas, setPaginas] = useState<Record<string, { referencias: GradeVendaEstoqueNo[]; proxima: string | null }>>({});
  const [detalhes, setDetalhes] = useState<Record<string, GradeVendaEstoqueNo[]>>({});
  const [estados, setEstados] = useState<Record<string, 'carregando' | 'erro' | undefined>>({});
  const requisicoes = useRef(new Map<string, AbortController>());
  const temFoto = carregaReferencias || data.linhas.some(no => no.codigoFoto);
  const colunas = data.tamanhos.length + (temFoto ? 4 : 3);

  useEffect(() => {
    const atuais = requisicoes.current;
    return () => atuais.forEach(controller => controller.abort());
  }, []);

  async function carregar(
    id: string,
    selecao: GradeVendaEstoqueFiltro,
    aplicar: (resposta: GradeVendaEstoqueResponse) => void,
  ) {
    if (requisicoes.current.has(id)) return;
    const controller = new AbortController();
    requisicoes.current.set(id, controller);
    setEstados(atuais => ({ ...atuais, [id]: 'carregando' }));
    try {
      const resposta = await gradeVendaEstoqueApi.getGrade(token, selecao, controller.signal);
      if (controller.signal.aborted) return;
      aplicar(resposta);
      setEstados(atuais => ({ ...atuais, [id]: undefined }));
    } catch {
      if (!controller.signal.aborted) setEstados(atuais => ({ ...atuais, [id]: 'erro' }));
    } finally {
      requisicoes.current.delete(id);
    }
  }

  function carregarPagina(id: string, loja?: number, depoisDaReferencia?: string) {
    void carregar(id, { ...filtro, loja, nivel: 'referencias', depoisDaReferencia }, resposta => {
      setPaginas(atuais => ({
        ...atuais,
        [id]: {
          referencias: [...(atuais[id]?.referencias ?? []), ...resposta.linhas],
          proxima: resposta.proximaReferencia ?? null,
        },
      }));
    });
  }

  function carregarCores(id: string, referencia: string, loja?: number) {
    void carregar(id, { ...filtro, referencia, referenciaExata: true, loja }, resposta => {
      setDetalhes(atuais => ({ ...atuais, [id]: resposta.linhas[0]?.filhos ?? [] }));
    });
  }

  function alternar(id: string) {
    setAbertos(atuais => {
      const novos = new Set(atuais);
      if (novos.has(id)) novos.delete(id);
      else novos.add(id);
      return novos;
    });
  }

  function linhas(nos: GradeVendaEstoqueNo[], nivel = 0, caminho: string[] = [], nomes: string[] = []) {
    return nos.map((no, indiceNo) => {
      const caminhoAtual = [...caminho, no.chave];
      const nomesAtuais = [...nomes, no.nome];
      const id = JSON.stringify(caminhoAtual);
      const aberto = abertos.has(id);
      const selecionado = idsSelecionados.has(id);
      const nivelCor = carregaReferencias ? nivel - 1 : nivel;
      const iniciaPorReferencia = nivelCor === -1;
      const selecionavel = onSelecionar !== undefined && !iniciaPorReferencia;
      const checkboxId = `${prefixo}-${encodeURIComponent(id)}`;
      const referenciaPaginada = carregaReferencias && nivelCor === 0;
      const pagina = paginas[id];
      const loja = porLoja ? Number(caminhoAtual[0]) : undefined;
      const filhos = iniciaPorReferencia ? pagina?.referencias : referenciaPaginada ? detalhes[id] : no.filhos;
      const expansivel = filhos === undefined || filhos.length > 0;
      const metricas = nivelCor === 3 ? campos.slice(0, 2) : campos;
      const tipo = iniciaPorReferencia && porLoja ? 'Loja' : [rotulo, 'Cor geral', 'Cor agrupada', 'Cor final'][nivelCor];
      const carregarFilhos = iniciaPorReferencia ? () => carregarPagina(id, loja) : () => carregarCores(id, no.chave, loja);

      function expandir() {
        alternar(id);
        if (!aberto && filhos === undefined) carregarFilhos();
      }

      function selecionar() {
        const [raiz, corGeral, corAgrupada, corFinal] = carregaReferencias ? caminhoAtual.slice(1) : caminhoAtual;
        const recorte = filtro.classificarPor
          ? { classificacao: { chave: filtro.classificarPor, valor: raiz } }
          : { referencia: raiz };
        onSelecionar?.({
          id,
          titulo: (carregaReferencias ? nomesAtuais.slice(1) : nomesAtuais).join(' / '),
          recorte: { ...recorte, corGeral, corAgrupada, corFinal },
        });
      }

      return (
        <Fragment key={id}>
          {nivelCor > 0 && indiceNo > 0 && (
            <tbody aria-hidden="true">
              <tr><td colSpan={colunas} className="h-3 bg-blue-100" /></tr>
            </tbody>
          )}
          <tbody>
          {metricas.map(({ chave, rotulo: metrica }, indice) => (
            <tr key={chave} className={indice === 0 ? 'border-t border-slate-200' : undefined}>
              {temFoto && indice === 0 && (
                <td rowSpan={metricas.length} className="sticky left-0 z-[1] w-24 min-w-24 bg-white px-2 text-center">
                  {no.codigoFoto && <FotoReferencia referencia={no.nome} codigo={no.codigoFoto} token={token} />}
                </td>
              )}
              {indice === 0 && (
                <th scope="rowgroup" rowSpan={metricas.length}
                  className={`min-w-56 py-2 pr-3 text-left align-top ${selecionado ? 'bg-blue-100' : 'bg-white'}`}
                  style={{ paddingLeft: 12 + nivel * 22 }}>
                  {selecionavel ? (
                    <div className="flex items-start gap-2">
                      <div className="flex w-5 shrink-0 flex-col items-center gap-1">
                        {expansivel && (
                          <button type="button" aria-expanded={aberto}
                            aria-label={`${aberto ? 'Recolher' : 'Expandir'} ${no.nome}`} onClick={expandir}
                            className="h-5 w-5 rounded font-semibold text-blue-800 hover:bg-blue-50">
                            {aberto ? '−' : '+'}
                          </button>
                        )}
                        <input id={checkboxId} type="checkbox" checked={selecionado} onChange={selecionar}
                          className="h-4 w-4 cursor-pointer accent-blue-700" />
                      </div>
                      <div>
                        {tipo && <span className="block text-xs font-medium text-slate-500">{tipo}</span>}
                        <label htmlFor={checkboxId} className="block cursor-pointer py-1 font-semibold text-slate-900 hover:text-blue-800">
                          {no.nome}
                        </label>
                      </div>
                    </div>
                  ) : (
                    <>
                      {tipo && <span className="block text-xs font-medium text-slate-500">{tipo}</span>}
                      {expansivel ? (
                        <button type="button" aria-expanded={aberto} onClick={expandir}
                          className="inline-flex items-baseline gap-2 rounded py-1 text-left font-semibold text-slate-900 hover:text-blue-800">
                          <span aria-hidden="true" className="w-4 text-center text-blue-800">{aberto ? '−' : '+'}</span>
                          {no.nome}
                        </button>
                      ) : <span className="block py-1 font-semibold text-slate-900">{no.nome}</span>}
                    </>
                  )}
                  {no.descricao && <span className="block text-xs font-normal text-slate-600">{no.descricao}</span>}
                  {aberto && estados[id] === 'carregando' && <span role="status" className="block text-xs text-slate-600">Carregando…</span>}
                  {aberto && iniciaPorReferencia && pagina?.referencias.length === 0 && (
                    <span role="status" className="block text-xs text-slate-600">Nenhuma referência com venda, estoque ou produção.</span>
                  )}
                  {aberto && estados[id] === 'erro' && filhos === undefined && (
                    <button type="button" className="block text-xs text-red-700 underline" onClick={carregarFilhos}>
                      Falha ao carregar. Tentar novamente
                    </button>
                  )}
                </th>
              )}
              <th scope="row" title={chave === 'cobertura' ? 'Estoque atual dividido pela venda líquida do período' : undefined}
                className="min-w-28 whitespace-nowrap px-3 py-1.5 text-left font-medium">
                {metrica}
              </th>
              <td className="min-w-20 bg-slate-100 px-3 text-right font-semibold tabular-nums">
                {formatar(chave, no.total, data.producao.disponivel)}
              </td>
              {data.tamanhos.map(tamanho => (
                <td key={tamanho} className="min-w-16 px-3 text-right tabular-nums">
                  {formatar(chave, no.grade[tamanho] ?? medidasVazias, data.producao.disponivel)}
                </td>
              ))}
            </tr>
          ))}
          </tbody>
          {aberto && filhos && linhas(filhos, nivel + 1, caminhoAtual, nomesAtuais)}
          {aberto && pagina?.proxima && (
            <tbody>
              <tr>
                <td colSpan={colunas} className="border-t border-slate-200 px-3 py-2">
                  <Button type="button" variant="outline" size="sm" isLoading={estados[id] === 'carregando'}
                    onClick={() => carregarPagina(id, loja, pagina.proxima ?? undefined)}>
                    {estados[id] === 'erro' ? 'Tentar carregar novamente' : 'Carregar mais referências'}
                  </Button>
                </td>
              </tr>
            </tbody>
          )}
        </Fragment>
      );
    });
  }

  return (
    <div role="region" aria-label={porLoja ? 'Grade por loja' : 'Grade consolidada'} tabIndex={0}
      className="max-h-[60dvh] overflow-auto rounded-lg border border-slate-200 bg-white">
      <table aria-label="Grade de vendas e estoque por tamanho" className="w-full border-collapse text-sm text-slate-800">
        <thead className="sticky top-0 z-10 bg-blue-100 text-slate-900">
          <tr>
            {temFoto && <th scope="col" className="sticky left-0 z-[1] bg-blue-100 px-2 text-center">Foto</th>}
            <th scope="col" className="px-3 py-3 text-left">
              {porLoja ? 'Loja / Referência / Cor' : geral ? 'Geral / Referência / Cor' : `${rotulo} / Cor`}
            </th>
            <th scope="col" className="px-3 text-left">Indicador</th>
            <th scope="col" className="px-3 text-right">Total</th>
            {data.tamanhos.map(tamanho => <th scope="col" key={tamanho} className="px-3 text-right">{tamanho}</th>)}
          </tr>
        </thead>
        {linhas(data.linhas)}
      </table>
    </div>
  );
}

function MatrizLojas({ filtro, token, selecoes, limparSelecao }: {
  filtro: GradeVendaEstoqueFiltro; token: string; selecoes: SelecaoGrade[]; limparSelecao: () => void;
}) {
  const [data, setData] = useState<GradeVendaEstoqueResponse>();
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const filtroLoja = useMemo(() => ({
    ...filtro, classificarPor: undefined, selecoes: selecoes.map(item => item.recorte),
  }), [filtro, selecoes]);
  useEffect(() => {
    const controller = new AbortController();
    const agendamento = window.setTimeout(() => {
      gradeVendaEstoqueApi.getGrade(token, { ...filtroLoja, nivel: 'lojas' }, controller.signal)
        .then(resposta => { if (!controller.signal.aborted) setData(resposta); })
        .catch(error => { if (!controller.signal.aborted) setErro((error as Error).message); });
    }, filtroLoja.selecoes.length ? 180 : 0);
    return () => {
      window.clearTimeout(agendamento);
      controller.abort();
    };
  }, [filtroLoja, token, tentativa]);

  return (
    <section className="space-y-2" aria-label="Vendas e estoque por loja">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Por loja</h2>
        {data && <p className="text-sm text-slate-700">{data.producao.capturedAt
          ? `Posição de produção · ${dataHora.format(new Date(data.producao.capturedAt))}`
          : 'Posição de produção indisponível'}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        {selecoes.length > 0 ? (
          <>
            <p>
              {selecoes.length === 1 ? 'Seleção da grade acima' : `${selecoes.length} seleções na grade acima`} ·{' '}
              <strong>{selecoes.slice(0, 3).map(item => item.titulo).join(' · ')}</strong>
              {selecoes.length > 3 && ` e mais ${selecoes.length - 3}`}
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={limparSelecao}>Limpar seleção</Button>
          </>
        ) : <p>Marque as caixas de seleção na grade acima para filtrar por loja.</p>}
      </div>
      {erro && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
          <p role="alert" className="text-sm text-red-800">{erro}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => {
            setErro('');
            setTentativa(n => n + 1);
          }}>Tentar novamente</Button>
        </div>
      )}
      {!data && !erro && <p role="status" className="text-sm text-slate-600">Consultando a grade por loja…</p>}
      {data && (data.linhas.length
        ? <MatrizGrade data={data} filtro={filtroLoja} rotulo="Referência" token={token} porLoja />
        : <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">
          Nenhuma loja com venda, estoque ou produção para os filtros aplicados.
        </p>)}
    </section>
  );
}

function DeParaCores({ token, fechar, atualizado }: { token: string; fechar: () => void; atualizado: () => void }) {
  const [grupos, setGrupos] = useState<GradeVendaEstoqueCorGeral[]>();
  const [rascunhos, setRascunhos] = useState<Record<number, string>>({});
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState<number>();
  const [mensagem, setMensagem] = useState<{ texto: string; erro: boolean }>();

  useEffect(() => {
    const controller = new AbortController();
    gradeVendaEstoqueApi.getCoresGerais(token, controller.signal).then(setGrupos).catch((error: Error) => {
      if (!controller.signal.aborted) setMensagem({ texto: error.message, erro: true });
    });
    return () => controller.abort();
  }, [token]);

  async function salvar(grupo: GradeVendaEstoqueCorGeral, valor: string) {
    setSalvando(grupo.grupoId);
    setMensagem(undefined);
    try {
      const salvo = await gradeVendaEstoqueConfigApi.salvarCorGeral(token, grupo.grupoId, valor);
      setGrupos(atuais => atuais?.map(g => g.grupoId === salvo.grupoId ? { ...g, corGeral: salvo.corGeral } : g));
      setRascunhos(atuais => ({ ...atuais, [grupo.grupoId]: salvo.corGeral ?? '' }));
      setMensagem({ texto: `De-para de ${grupo.corAgrupada} atualizado.`, erro: false });
      atualizado();
    } catch (error) {
      setMensagem({ texto: (error as Error).message, erro: true });
    } finally {
      setSalvando(undefined);
    }
  }

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const visiveis = grupos?.filter(grupo => [grupo.corAgrupada, grupo.corGeral, grupo.sugestao]
    .some(nome => nome?.toLocaleLowerCase('pt-BR').includes(termo)));
  const porCorGeral = new Map<string, GradeVendaEstoqueCorGeral[]>();
  for (const grupo of visiveis ?? []) {
    const corGeral = grupo.corGeral ?? grupo.sugestao ?? 'Sem cor geral';
    const membros = porCorGeral.get(corGeral) ?? [];
    membros.push(grupo);
    porCorGeral.set(corGeral, membros);
  }
  return (
    <Modal isOpen onClose={fechar} title="De-para de Cor Geral" size="lg">
      <p className="mb-4 text-sm text-slate-600">
        Use o mesmo nome de Cor Geral para reunir vários agrupamentos. Limpe o campo e salve para voltar à regra automática.
      </p>
      <Input aria-label="Buscar agrupamento" placeholder="Buscar agrupamento ou cor geral" value={busca}
        onChange={evento => setBusca(evento.target.value)} />
      {mensagem && <p role={mensagem.erro ? 'alert' : 'status'}
        className={`mt-3 text-sm ${mensagem.erro ? 'text-red-700' : 'text-green-800'}`}>{mensagem.texto}</p>}
      {!grupos && !mensagem && <p role="status" className="py-4 text-sm text-slate-600">Carregando agrupamentos…</p>}
      {visiveis?.length === 0 && <p className="py-4 text-sm text-slate-600">Nenhum agrupamento encontrado.</p>}
      <div className="mt-3 max-h-[55vh] space-y-3 overflow-auto">
        {[...porCorGeral.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).map(([corGeral, membros]) => (
          <section key={corGeral} className="overflow-hidden rounded-lg border border-slate-200">
            <h3 className="bg-blue-50 px-3 py-2 text-sm font-semibold text-slate-900">{corGeral}</h3>
            <div className="divide-y divide-slate-200 px-3">
              {membros.map(grupo => {
                const valor = rascunhos[grupo.grupoId] ?? grupo.corGeral ?? '';
                return (
                  <form key={grupo.grupoId} className="grid gap-2 py-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center"
                    onSubmit={evento => { evento.preventDefault(); void salvar(grupo, valor); }}>
                    <label className="text-sm font-medium text-slate-800" htmlFor={`cor-${grupo.grupoId}`}>
                      {grupo.corAgrupada}
                      <span className="block text-xs font-normal text-slate-600">Automática · {grupo.sugestao ?? 'Sem cor geral'}</span>
                    </label>
                    <Input id={`cor-${grupo.grupoId}`} maxLength={100} value={valor} disabled={salvando !== undefined}
                      placeholder={grupo.sugestao ?? 'Cor geral'} onChange={evento => {
                        const cor = evento.target.value;
                        setRascunhos(atuais => ({ ...atuais, [grupo.grupoId]: cor }));
                      }} />
                    <Button type="submit" variant="outline" size="sm" isLoading={salvando === grupo.grupoId}
                      disabled={salvando !== undefined || valor.trim() === (grupo.corGeral ?? '')}>Salvar</Button>
                  </form>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}

function hoje() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date());
}

export default function GradeVendaEstoquePage() {
  const { token, isAdmin } = useAuth();
  const [modo, setModo] = useState<'referencia' | GradeVendaEstoqueClassificacao>('referencia');
  const [referencia, setReferencia] = useState('');
  const [inicio, setInicio] = useState(() => `${hoje().slice(0, 7)}-01`);
  const [fim, setFim] = useState(hoje);
  const [classificacoes, setClassificacoes] = useState<GradeVendaEstoqueFiltro['classificacoes']>({});
  const [opcoes, setOpcoes] = useState<PcpClassificacaoDimensao[]>([]);
  const [erroOpcoes, setErroOpcoes] = useState('');
  const [resultado, setResultado] = useState<{ dados: GradeVendaEstoqueResponse; filtro: GradeVendaEstoqueFiltro; id: number }>();
  const [selecoes, setSelecoes] = useState<SelecaoGrade[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [configurando, setConfigurando] = useState(false);
  const requisicao = useRef<AbortController | null>(null);
  const sequencia = useRef(0);

  useEffect(() => {
    if (!token) return;
    let ativa = true;
    pcpApi.getFiltrosDashboardEstoque(token).then(dados => {
      if (ativa) setOpcoes(dados.classificacoes);
    }).catch(() => { if (ativa) setErroOpcoes('Não foi possível carregar as classificações de produto.'); });
    return () => { ativa = false; };
  }, [token]);

  const consultar = useCallback(async (filtro: GradeVendaEstoqueFiltro) => {
    if (!token) return;
    requisicao.current?.abort();
    const controller = new AbortController();
    requisicao.current = controller;
    setErro('');
    setCarregando(true);
    try {
      const dados = await gradeVendaEstoqueApi.getGrade(token, filtro, controller.signal);
      if (!controller.signal.aborted) {
        setResultado({ dados, filtro, id: ++sequencia.current });
        setSelecoes([]);
      }
    } catch (error) {
      if (!controller.signal.aborted) setErro((error as Error).message);
    } finally {
      if (!controller.signal.aborted) setCarregando(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const dataAtual = hoje();
    void consultar({ inicio: `${dataAtual.slice(0, 7)}-01`, fim: dataAtual, classificacoes: {} });
    return () => requisicao.current?.abort();
  }, [consultar, token]);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void consultar({
      inicio, fim, classificacoes,
      referencia: modo === 'referencia' ? referencia.trim() : undefined,
      classificarPor: modo === 'referencia' ? undefined : modo,
    });
  }

  const filtroAplicado = resultado?.filtro;
  const rotulo = filtroAplicado?.classificarPor ? dimensoes[filtroAplicado.classificarPor] : 'Referência';
  const periodo = (valor: string) => valor.split('-').reverse().join('/');

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Grade de Vendas e Estoque</h1>
          <p className="text-sm text-slate-600">Todas as lojas agrupadas</p>
        </div>
        {isAdmin && <Button type="button" variant="outline" onClick={() => setConfigurando(true)}>De-para de Cor Geral</Button>}
      </header>
      <form onSubmit={enviar} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
          <label className="block text-sm font-medium text-slate-700">
            Analisar por
            <select className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2"
              value={modo} onChange={evento => setModo(evento.target.value as typeof modo)}>
              <option value="referencia">Referência</option>
              {chaves.map(chave => <option key={chave} value={chave}>{dimensoes[chave]}</option>)}
            </select>
          </label>
          {modo === 'referencia' ? (
            <Input label="Referência (opcional)" aria-label="Referência" placeholder="Todas as referências"
              value={referencia} onChange={evento => setReferencia(evento.target.value)} />
          ) : (
            <ClassificacaoMultiSelect label={dimensoes[modo]} emptyLabel="Selecione para analisar"
              className="w-full" options={(opcoes.find(d => d.chave === modo)?.opcoes ?? [])
                .map(opcao => ({ value: opcao.valor, label: opcao.valor }))}
              selected={classificacoes[modo] ?? []} onChange={valores => setClassificacoes(atual => ({ ...atual, [modo]: valores }))} />
          )}
          <Input type="date" label="Início das vendas" aria-label="Início das vendas" max={fim} value={inicio}
            onChange={evento => setInicio(evento.target.value)} required />
          <Input type="date" label="Fim das vendas" aria-label="Fim das vendas" min={inicio} value={fim}
            onChange={evento => setFim(evento.target.value)} required />
          <Button type="submit" isLoading={carregando}
            disabled={modo !== 'referencia' && !classificacoes[modo]?.length}>Consultar</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {chaves.filter(chave => chave !== modo).map(chave => (
            <ClassificacaoMultiSelect key={chave} className="w-full" label={dimensoes[chave]}
              options={(opcoes.find(d => d.chave === chave)?.opcoes ?? []).map(opcao => ({ value: opcao.valor, label: opcao.valor }))}
              selected={classificacoes[chave] ?? []} onChange={valores => setClassificacoes(atual => ({ ...atual, [chave]: valores }))} />
          ))}
        </div>
        {erroOpcoes && <p role="alert" className="text-sm text-red-700">{erroOpcoes}</p>}
      </form>
      {erro && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
      {carregando && <p role="status" className="text-sm text-slate-600">Consultando a grade…</p>}
      {resultado && filtroAplicado && token && (
        <section className="space-y-2">
          <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-700">
            <p>Vendas de {periodo(filtroAplicado.inicio)} a {periodo(filtroAplicado.fim)} · Estoque atual</p>
            <p>{resultado.dados.producao.capturedAt
              ? `Posição de produção · ${dataHora.format(new Date(resultado.dados.producao.capturedAt))}`
              : 'Posição de produção indisponível'}</p>
          </div>
          {resultado.dados.linhas.length ? <MatrizGrade key={resultado.id} data={resultado.dados}
            filtro={filtroAplicado} rotulo={rotulo} token={token} selecoes={selecoes}
            onSelecionar={proxima => setSelecoes(atuais => atuais.some(item => item.id === proxima.id)
              ? atuais.filter(item => item.id !== proxima.id)
              : [...atuais, proxima])} />
            : <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">
              {filtroAplicado.referencia
                ? 'Nenhuma referência com venda, estoque ou produção para os filtros aplicados.'
                : 'Nenhum produto com venda, estoque ou produção para os filtros aplicados.'}
            </p>}
        </section>
      )}
      {resultado && filtroAplicado && token && (
        <MatrizLojas key={JSON.stringify([resultado.id, ...selecoes.map(item => item.id)])} filtro={filtroAplicado} token={token}
          selecoes={selecoes} limparSelecao={() => setSelecoes([])} />
      )}
      {configurando && token && <DeParaCores token={token} fechar={() => setConfigurando(false)}
        atualizado={() => { if (filtroAplicado) void consultar(filtroAplicado); }} />}
    </div>
  );
}
