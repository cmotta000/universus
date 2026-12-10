# Edge runtime do Supabase ja com as functions do Universus.
#
# main/index.ts e o servico principal que a Supabase CLI usa: recebe a
# requisicao do Kong, confere o JWT e despacha para a function certa,
# lendo os caminhos de SUPABASE_INTERNAL_FUNCTIONS_CONFIG (relativos ao
# WORKDIR). As chaves (ANTHROPIC_API_KEY, JWT) entram pelo env do compose,
# nunca na imagem.
#
# Build (contexto = raiz do repositorio):
#   docker build -f docker/supabase/edge/Dockerfile -t luismotta19/universus-supabase-edge-runtime:v1supa .

FROM public.ecr.aws/supabase/edge-runtime:v1.76.2

COPY docker/supabase/edge/main/index.ts /root/index.ts

WORKDIR /app
COPY supabase/functions/ /app/supabase/functions/

ENV SUPABASE_INTERNAL_FUNCTIONS_CONFIG='{"classificar-questoes":{"verifyJWT":true,"entrypointPath":"supabase/functions/classificar-questoes/index.ts"},"gerar-questoes":{"verifyJWT":true,"entrypointPath":"supabase/functions/gerar-questoes/index.ts"},"enviar-imagem":{"verifyJWT":true,"entrypointPath":"supabase/functions/enviar-imagem/index.ts"},"classificar-pendentes":{"verifyJWT":true,"entrypointPath":"supabase/functions/classificar-pendentes/index.ts"},"assistente-professor":{"verifyJWT":true,"entrypointPath":"supabase/functions/assistente-professor/index.ts"}}'

EXPOSE 8081

# oneshot: sem hot reload, que so faz sentido com o codigo montado do host.
CMD ["start", "--main-service=/root", "--port=8081", "--policy=oneshot"]
