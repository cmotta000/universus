-- =========================================================
-- UNIVERSUS
-- Sistema de criação e personalização de personagens
-- =========================================================

-- Cria a tabela de personagens dos jogadores.
-- Cada usuário poderá ter um único personagem salvo.

CREATE TABLE IF NOT EXISTS public.personagens_jogador (
    user_id UUID PRIMARY KEY
        REFERENCES auth.users(id)
        ON DELETE CASCADE,

    modelo TEXT NOT NULL DEFAULT 'masculino'
        CHECK (modelo IN ('masculino', 'feminino')),

    cabelo INTEGER NOT NULL DEFAULT 1
        CHECK (cabelo BETWEEN 1 AND 5),

    olhos INTEGER NOT NULL DEFAULT 1
        CHECK (olhos BETWEEN 1 AND 5),

    nariz INTEGER NOT NULL DEFAULT 1
        CHECK (nariz BETWEEN 1 AND 5),

    boca INTEGER NOT NULL DEFAULT 1
        CHECK (boca BETWEEN 1 AND 5),

    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ativa a segurança por linha.
ALTER TABLE public.personagens_jogador
ENABLE ROW LEVEL SECURITY;

-- Remove políticas anteriores com os mesmos nomes,
-- caso o script seja executado novamente.

DROP POLICY IF EXISTS "Jogador pode consultar seu personagem"
ON public.personagens_jogador;

DROP POLICY IF EXISTS "Jogador pode criar seu personagem"
ON public.personagens_jogador;

DROP POLICY IF EXISTS "Jogador pode atualizar seu personagem"
ON public.personagens_jogador;

-- Cada jogador consulta somente o próprio personagem.

CREATE POLICY "Jogador pode consultar seu personagem"
ON public.personagens_jogador
FOR SELECT
TO authenticated
USING (
    (SELECT auth.uid()) = user_id
);

-- Cada jogador pode criar somente o próprio personagem.

CREATE POLICY "Jogador pode criar seu personagem"
ON public.personagens_jogador
FOR INSERT
TO authenticated
WITH CHECK (
    (SELECT auth.uid()) = user_id
);

-- Cada jogador pode atualizar somente o próprio personagem.

CREATE POLICY "Jogador pode atualizar seu personagem"
ON public.personagens_jogador
FOR UPDATE
TO authenticated
USING (
    (SELECT auth.uid()) = user_id
)
WITH CHECK (
    (SELECT auth.uid()) = user_id
);

-- Permissões para usuários autenticados.

GRANT SELECT, INSERT, UPDATE
ON public.personagens_jogador
TO authenticated;