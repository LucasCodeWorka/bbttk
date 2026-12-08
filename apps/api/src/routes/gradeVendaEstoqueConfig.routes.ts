import { Router } from 'express';
import { prisma } from '../config/database.js';
import { adminOnly, authMiddleware } from '../middleware/auth.middleware.js';

const router = Router();

router.put('/grade-venda-estoque/cores-gerais/:grupoId', authMiddleware, adminOnly, async (req, res, next) => {
  const grupoId = Number(req.params.grupoId);
  const nome = req.body?.corGeral;
  if (!Number.isInteger(grupoId) || grupoId < 1 || grupoId > 2147483647 || typeof nome !== 'string') {
    res.status(400).json({ error: 'Informe um grupo e o nome da Cor Geral.' });
    return;
  }
  const corGeral = nome.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
  if (corGeral.length > 100) {
    res.status(400).json({ error: 'A Cor Geral deve ter no máximo 100 caracteres.' });
    return;
  }

  try {
    const grupoExiste = await prisma.$transaction(async (tx) => {
      const grupos = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM agrupamento_grupos WHERE id = ${grupoId} AND tipo = 'cor_produto' FOR KEY SHARE
      `;
      if (!grupos.length) return false;

      const [schema] = await tx.$queryRaw<Array<{ existe: boolean }>>`
        SELECT to_regclass('pcp_cor_geral_de_para') IS NOT NULL AS existe
      `;
      if (!schema.existe) {
        if (!corGeral) return true;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pcp_cor_geral_de_para'))`;
        await tx.$executeRaw`
          CREATE TABLE IF NOT EXISTS pcp_cor_geral_de_para (
            grupo_id INTEGER PRIMARY KEY REFERENCES agrupamento_grupos(id) ON DELETE CASCADE ON UPDATE CASCADE,
            cor_geral VARCHAR(100) NOT NULL
          )
        `;
      }

      if (corGeral) {
        await tx.$executeRaw`
          INSERT INTO pcp_cor_geral_de_para (grupo_id, cor_geral) VALUES (${grupoId}, ${corGeral})
          ON CONFLICT (grupo_id) DO UPDATE SET cor_geral = EXCLUDED.cor_geral
        `;
      } else {
        await tx.$executeRaw`DELETE FROM pcp_cor_geral_de_para WHERE grupo_id = ${grupoId}`;
      }
      return true;
    });

    if (!grupoExiste) {
      res.status(404).json({ error: 'O agrupamento de cor não foi encontrado.' });
      return;
    }
    res.json({ grupoId, corGeral: corGeral || null });
  } catch (error) {
    next(error);
  }
});

export default router;
