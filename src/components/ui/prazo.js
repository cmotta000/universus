// src/components/ui/prazo.js
//
// Janela do quiz aberto em texto de gente: "fecha hoje as 23:59",
// "abre sexta as 08:00", "sem prazo". Fica ao lado de formato.js porque
// e so apresentacao — nenhuma linha aqui toca no banco.
//
// Tambem faz a ponte com o <input type="datetime-local">, que trabalha em
// hora LOCAL sem fuso: quem manda para o back precisa converter com
// new Date(valor).toISOString(), nunca colando um "Z" no fim do texto.

const HORA = { hour: "2-digit", minute: "2-digit" };
const DIA_MES = { day: "2-digit", month: "2-digit" };

const UM_DIA = 24 * 60 * 60 * 1000;

function hora(data) {
  return data.toLocaleTimeString("pt-BR", HORA);
}

function diaMes(data) {
  return data.toLocaleDateString("pt-BR", DIA_MES);
}

function inicioDoDia(data) {
  const copia = new Date(data);

  copia.setHours(0, 0, 0, 0);

  return copia;
}

// Distancia em dias de CALENDARIO: as 23h de hoje e 1h de amanha sao duas
// horas de diferenca, mas para o aluno ja e "amanha".
function diasAte(alvo, base) {
  return Math.round((inicioDoDia(alvo) - inicioDoDia(base)) / UM_DIA);
}

export function dataValida(valor) {
  if (!valor) return null;

  const data = new Date(valor);

  return Number.isNaN(data.getTime()) ? null : data;
}

// "13/09/2026, 23:59"
export function formatarDataHora(valor) {
  const data = dataValida(valor);

  return data
    ? data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
    : "";
}

// Prazo de fechamento. A `urgencia` vira a cor do selo na tela.
export function descreverPrazo(fechaEm, agora = new Date()) {
  const data = dataValida(fechaEm);

  if (!data) {
    return { texto: "Sem prazo", urgencia: "neutro", vencido: false };
  }

  const restante = data.getTime() - agora.getTime();

  if (restante <= 0) {
    return { texto: "Prazo encerrado", urgencia: "urgente", vencido: true };
  }

  const minutos = Math.max(1, Math.floor(restante / 60000));

  if (minutos < 60) {
    return {
      texto: `Fecha em ${minutos} min`,
      urgencia: "urgente",
      vencido: false,
    };
  }

  const dias = diasAte(data, agora);

  if (dias <= 0) {
    return { texto: `Fecha hoje às ${hora(data)}`, urgencia: "urgente", vencido: false };
  }

  if (dias === 1) {
    return {
      texto: `Fecha amanhã às ${hora(data)}`,
      urgencia: "proximo",
      vencido: false,
    };
  }

  if (dias <= 6) {
    return {
      texto: `Fecha em ${dias} dias`,
      urgencia: dias <= 2 ? "proximo" : "tranquilo",
      vencido: false,
    };
  }

  return {
    texto: `Fecha em ${diaMes(data)}`,
    urgencia: "tranquilo",
    vencido: false,
  };
}

// Devolve null quando o quiz JA esta aberto — assim a tela so precisa
// perguntar "tem texto de abertura?" para saber se e uma sala agendada.
export function descreverAbertura(abreEm, agora = new Date()) {
  const data = dataValida(abreEm);

  if (!data || data.getTime() <= agora.getTime()) return null;

  const dias = diasAte(data, agora);

  if (dias <= 0) return `Abre hoje às ${hora(data)}`;
  if (dias === 1) return `Abre amanhã às ${hora(data)}`;

  if (dias <= 6) {
    const semana = data.toLocaleDateString("pt-BR", { weekday: "long" });

    return `Abre ${semana} às ${hora(data)}`;
  }

  return `Abre em ${diaMes(data)} às ${hora(data)}`;
}

// Janela inteira, para o painel do professor.
export function descreverJanela(abreEm, fechaEm) {
  const abertura = formatarDataHora(abreEm);
  const fechamento = formatarDataHora(fechaEm);

  if (abertura && fechamento) return `${abertura} → ${fechamento}`;
  if (fechamento) return `Até ${fechamento}`;
  if (abertura) return `A partir de ${abertura} · sem prazo`;

  return "Aberto desde já · sem prazo";
}

// --- Ponte com o <input type="datetime-local"> -------------------------

export function paraInputLocal(valor) {
  const data = dataValida(valor);

  if (!data) return "";

  const dois = (numero) => String(numero).padStart(2, "0");

  return (
    `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}` +
    `T${dois(data.getHours())}:${dois(data.getMinutes())}`
  );
}

// O valor do input e hora local; o Date o interpreta assim e o toISOString
// aplica o fuso do navegador. Concatenar "Z" na mao mandaria a hora errada.
export function doInputParaIso(valor) {
  const data = dataValida(valor);

  return data ? data.toISOString() : null;
}

// Somar `dias * 24h` erra uma hora nos dias em que o fuso muda (horario de
// verao). Andar no calendario com setDate mantem a mesma hora do relogio.
export function daquiADias(dias) {
  const data = new Date();

  data.setDate(data.getDate() + dias);

  return paraInputLocal(data);
}
