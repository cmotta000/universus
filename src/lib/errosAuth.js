// Traduz erros do Supabase Auth (GoTrue) para mensagens em português.
// Prioriza `code`/`error_code`, estáveis entre versões; o texto em inglês
// fica como reserva para versões que não enviam o código.

const LINK_EXPIRADO =
  "Este link ou código expirou ou já foi usado. Peça um novo e tente de novo.";

const POR_CODIGO = {
  invalid_credentials: "E-mail ou senha inválidos.",
  email_not_confirmed: "Confirme seu e-mail antes de entrar.",
  otp_expired: LINK_EXPIRADO,
  flow_state_expired: LINK_EXPIRADO,
  flow_state_not_found: LINK_EXPIRADO,
  bad_code_verifier:
    "Abra o link no mesmo navegador em que você fez o pedido, ou peça um novo.",
  over_email_send_rate_limit:
    "Muitos e-mails enviados em pouco tempo. Aguarde alguns minutos e tente de novo.",
  over_request_rate_limit: "Muitas tentativas. Aguarde um pouco e tente de novo.",
  user_already_exists: "Já existe uma conta com este e-mail.",
  email_exists: "Já existe uma conta com este e-mail.",
  weak_password: "Senha fraca. Use pelo menos 6 caracteres.",
  same_password: "A nova senha precisa ser diferente da atual.",
  email_address_invalid: "Informe um e-mail válido.",
  validation_failed: "Confira os dados informados.",
  signup_disabled: "O cadastro está desativado no momento.",
  email_provider_disabled: "O login por e-mail está desativado no momento.",
  session_not_found: "Sua sessão expirou. Entre novamente.",
  session_expired: "Sua sessão expirou. Entre novamente.",
  user_not_found: "Não encontramos uma conta com este e-mail.",
  access_denied: "O acesso foi negado ou cancelado.",
};

const POR_TEXTO = [
  [/invalid login credentials/i, POR_CODIGO.invalid_credentials],
  [/email not confirmed/i, POR_CODIGO.email_not_confirmed],
  [/(link|token).*(invalid|expired)|has expired/i, LINK_EXPIRADO],
  [
    /after (\d+) seconds?/i,
    (m) => `Por segurança, aguarde ${m[1]} segundos antes de pedir outro e-mail.`,
  ],
  [/rate limit/i, POR_CODIGO.over_email_send_rate_limit],
  [/already (been )?registered|already exists/i, POR_CODIGO.user_already_exists],
  [/password should be|weak password/i, POR_CODIGO.weak_password],
  [/should be different/i, POR_CODIGO.same_password],
  [/unable to validate email|invalid format/i, POR_CODIGO.email_address_invalid],
  [/failed to fetch|networkerror|load failed/i,
    "Sem conexão com o servidor. Verifique sua internet e tente de novo."],
];

export function mensagemErroAuth(erro, padrao = "Algo deu errado. Tente novamente.") {
  if (!erro) return padrao;

  const codigo = erro.code || erro.error_code;
  const texto = erro.message || erro.msg || erro.error_description || "";

  // O aviso de espera traz os segundos só no texto; ele vale mais que o código.
  const espera = /after (\d+) seconds?/i.exec(texto);
  if (espera) {
    return `Por segurança, aguarde ${espera[1]} segundos antes de pedir outro e-mail.`;
  }

  if (codigo && POR_CODIGO[codigo]) return POR_CODIGO[codigo];

  for (const [regex, mensagem] of POR_TEXTO) {
    const m = regex.exec(texto);
    if (m) return typeof mensagem === "function" ? mensagem(m) : mensagem;
  }

  return padrao;
}

export function ehEmailNaoConfirmado(erro) {
  return (
    erro?.code === "email_not_confirmed" ||
    /email not confirmed/i.test(erro?.message ?? "")
  );
}

// Segundos de espera pedidos pelo servidor para reenviar e-mail, se houver.
export function segundosParaReenviar(erro) {
  const m = /after (\d+) seconds?/i.exec(erro?.message ?? "");
  return m ? Number(m[1]) : null;
}

// Erros que o Auth devolve na URL de retorno (query ou hash), como
// `#error=access_denied&error_code=otp_expired&error_description=...`.
export function erroAuthDaUrl(local = window.location) {
  const parametros = [
    new URLSearchParams(local.search),
    new URLSearchParams((local.hash || "").replace(/^#/, "")),
  ];

  for (const p of parametros) {
    if (p.get("error") || p.get("error_code")) {
      return {
        code: p.get("error_code") || p.get("error"),
        message: p.get("error_description") || "",
      };
    }
  }

  return null;
}
