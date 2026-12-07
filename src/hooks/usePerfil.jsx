
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { supabase } from "../lib/supabaseClient";

const PerfilContext = createContext(null);

const CAMPOS =
  "id, name, email, role, xp, nivel, avatar_config, created_at";

export function PerfilProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [perfil, setPerfil] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const requisicaoAtual = useRef(0);

  const carregarPerfil = useCallback(async (user) => {
    const requisicao = ++requisicaoAtual.current;

    if (!user) {
      setPerfil(null);
      setCarregando(false);
      return;
    }

    try {
      setErro("");

      const { data, error } = await supabase
        .from("profiles")
        .select(CAMPOS)
        .eq("id", user.id)
        .single();

      if (error) throw error;

      if (requisicao === requisicaoAtual.current) {
        setPerfil(data);
      }
    } catch (err) {
      if (requisicao === requisicaoAtual.current) {
        setPerfil(null);
        setErro(err.message);
      }
    } finally {
      if (requisicao === requisicaoAtual.current) {
        setCarregando(false);
      }
    }
  }, []);

  // Id do usuario cujo perfil ja esta na tela.
  const idAtual = useRef(null);

  useEffect(() => {
    let ativo = true;
    let temporizador = null;

    function agendarCarga(user) {
      if (temporizador) clearTimeout(temporizador);

      // Executa a consulta fora do callback de autenticação.
      temporizador = setTimeout(() => {
        temporizador = null;
        if (ativo) carregarPerfil(user);
      }, 0);
    }

    const { data: listener } =
      supabase.auth.onAuthStateChange((event, session) => {
        const user = session?.user ?? null;

        if (!user) {
          if (temporizador) {
            clearTimeout(temporizador);
            temporizador = null;
          }
          idAtual.current = null;
          requisicaoAtual.current++;
          setUsuario(null);
          setPerfil(null);
          setErro("");
          setCarregando(false);
          return;
        }

        // Mesmo usuario: TOKEN_REFRESHED (a cada ~1 h) e o SIGNED_IN que o
        // supabase-js repete quando a aba volta ao foco. Antes isso ligava
        // `carregando`, a RotaProtegida trocava a pagina por "Carregando..."
        // e o formulario em edicao (Criar Quiz) era desmontado e perdido.
        // Agora so atualiza a sessao, sem tela de carregamento.
        //
        // Importante: aqui NAO se cancela a carga pendente. Na volta do
        // login Google o supabase-js emite INITIAL_SESSION e SIGNED_IN no
        // mesmo instante; cancelar no segundo evento deixava a tela presa
        // em "Carregando..." ate recarregar a pagina.
        if (user.id === idAtual.current) {
          setUsuario(user);

          if (event === "USER_UPDATED" && !temporizador) {
            agendarCarga(user);
          }

          return;
        }

        // Usuario novo (login ou troca de conta): carrega o perfil dele.
        idAtual.current = user.id;
        setUsuario(user);
        setPerfil(null);
        setErro("");
        setCarregando(true);
        agendarCarga(user);
      });

    return () => {
      ativo = false;

      if (temporizador) {
        clearTimeout(temporizador);
      }

      listener.subscription.unsubscribe();
    };
  }, [carregarPerfil]);

  const recarregar = useCallback(() => {
    return carregarPerfil(usuario);
  }, [carregarPerfil, usuario]);

  const valor = useMemo(
    () => ({
      usuario,
      perfil,
      carregando,
      erro,
      recarregar,
      // Estavel (sem dependencias): recarrega o perfil de um usuario
      // especifico. O /auth/callback usa logo depois de corrigir o papel,
      // quando o `usuario` do estado ainda pode nao ter chegado.
      carregarPerfilDe: carregarPerfil,
      setPerfil,
    }),
    [usuario, perfil, carregando, erro, recarregar, carregarPerfil]
  );

  return (
    <PerfilContext.Provider value={valor}>
      {children}
    </PerfilContext.Provider>
  );
}

// Provider e hook juntos e o padrao de context do React. A regra so avisa
// que o fast refresh recarrega o arquivo inteiro ao editar o hook.
// eslint-disable-next-line react-refresh/only-export-components
export function usePerfil() {
  const contexto = useContext(PerfilContext);

  if (!contexto) {
    throw new Error(
      "usePerfil deve ser utilizado dentro de PerfilProvider."
    );
  }

  return contexto;
}
