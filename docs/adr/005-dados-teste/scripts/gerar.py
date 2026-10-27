#!/usr/bin/env python3
"""Gera os dados de teste da ADR 005 (UNIVERSUS).

Saidas (relativas a --out, padrao: pasta pai deste script):
  pdfs/*.pdf                  3 PDFs de questoes (para testar o import via Gemini)
  dados/gabarito_questoes.csv verdade-terreno: resposta correta, dificuldade declarada x latente
  dados/alunos.csv            verdade-terreno: proficiencia latente por aluno x subcategoria
  dados/respostas_simuladas.csv  respostas simuladas (modelo IRT 3PL simplificado)

Uso: python3 gerar.py [--out DIR] [--seed 42]
Requer: reportlab (pip install reportlab)
"""
import argparse, csv, html, math, os, random
from datetime import datetime, timedelta

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

# ---------------------------------------------------------------------------
# BANCO DE QUESTOES
# (id, materia, subcategoria, enunciado, [A,B,C,D], idx_correta, explicacao,
#  dificuldade_declarada, dificuldade_latente, observacao)
# declarada = o que um professor/Gemini provavelmente rotularia
# latente   = a dificuldade "real" usada para simular os alunos
# ---------------------------------------------------------------------------
TEXTO_INTERP = ("A biblioteca da escola ficava no ultimo andar e, durante anos, ninguem subia "
                "ate la. Quando Marta abriu a primeira janela, a luz entrou como se tivesse "
                "esperado muito tempo.").replace("ultimo", "último").replace("ninguem", "ninguém").replace(" ate ", " até ").replace(" la.", " lá.")

Q = [
 # ---------------- MATEMATICA ----------------
 ("M01","Matemática","Funções","Se f(x) = 2x + 3, qual é o valor de f(4)?",["8","11","14","10"],1,"f(4) = 2·4 + 3 = 11.","facil","facil",""),
 ("M02","Matemática","Funções","Qual é a raiz da função f(x) = 3x - 12?",["3","12","4","-4"],2,"3x - 12 = 0, logo x = 4.","medio","medio",""),
 ("M03","Matemática","Funções","Qual é o vértice da parábola y = x² - 6x + 5?",["(3, -4)","(-3, 4)","(3, 4)","(6, 5)"],0,"xv = -b/2a = 3; yv = 9 - 18 + 5 = -4.","medio","medio",""),
 ("M04","Matemática","Funções","Quantos números inteiros x satisfazem x² - 5x + 4 < 0?",["1","2","3","4"],1,"As raízes são 1 e 4; a desigualdade vale entre elas (exclusive): x = 2 e x = 3.","dificil","dificil",""),
 ("M05","Matemática","Geometria","Qual é a área de um retângulo de lados 5 cm e 8 cm?",["13 cm²","26 cm²","40 cm²","80 cm²"],2,"Área = base × altura = 5 × 8 = 40 cm².","facil","facil",""),
 ("M06","Matemática","Geometria","Qual é a soma dos ângulos internos de um hexágono?",["540°","720°","900°","360°"],1,"S = (n - 2)·180° = 4·180° = 720°.","facil","medio","DESALINHADA: declarada facil, latente medio"),
 ("M07","Matemática","Geometria","Em um triângulo retângulo de catetos 6 e 8, qual é a hipotenusa?",["14","12","10","100"],2,"Pitágoras: 6² + 8² = 100, logo a hipotenusa é 10.","medio","facil","DESALINHADA: declarada medio, latente facil"),
 ("M08","Matemática","Geometria","Qual é a medida da diagonal de um cubo de aresta 4?",["4 raiz de 2","4 raiz de 3","8","12"],1,"A diagonal do cubo é a·raiz de 3 = 4·raiz de 3.","dificil","dificil",""),
 ("M09","Matemática","Probabilidade","Ao lançar um dado justo de 6 faces, qual é a probabilidade de sair um número par?",["1/6","1/3","1/2","2/3"],2,"Pares: 2, 4 e 6, ou seja, 3 em 6 = 1/2.","facil","facil",""),
 ("M10","Matemática","Probabilidade","Ao lançar duas moedas justas, qual é a probabilidade de saírem duas caras?",["1/2","1/3","1/4","1/8"],2,"(1/2)·(1/2) = 1/4.","medio","medio",""),
 ("M11","Matemática","Probabilidade","Uma urna tem 3 bolas vermelhas e 2 azuis. Retirando-se uma bola ao acaso, qual é a probabilidade de ela ser azul?",["2/3","2/5","3/5","1/2"],1,"Casos favoráveis 2, casos possíveis 5: 2/5.","medio","medio",""),
 ("M12","Matemática","Probabilidade","Uma urna tem 3 bolas vermelhas e 2 azuis. Retiram-se duas bolas, sem reposição. Qual é a probabilidade de ambas serem vermelhas?",["9/25","3/10","1/2","2/5"],1,"(3/5)·(2/4) = 6/20 = 3/10.","dificil","dificil","DRIFT: a partir da semana 4 fica mais facil (professor revisou o conteudo)"),
 # ---------------- PORTUGUES ----------------
 ("P01","Português","Gramática","Em 'O menino correu rápido.', qual palavra é um substantivo?",["correu","rápido","menino","o"],2,"'Menino' nomeia um ser; é o substantivo da oração.","facil","facil",""),
 ("P02","Português","Gramática","Qual é o plural correto de 'cidadão'?",["cidadões","cidadãos","cidadães","cidadãoes"],1,"O plural de 'cidadão' é 'cidadãos'.","facil","facil",""),
 ("P03","Português","Gramática","Assinale a frase com concordância correta.",["Fazem dois anos que moro aqui.","Faz dois anos que moro aqui.","Houveram muitos problemas.","Haviam dúvidas sobre o prazo."],1,"'Fazer' indicando tempo decorrido e 'haver' no sentido de existir são impessoais: ficam no singular.","medio","medio",""),
 ("P04","Português","Gramática","Em qual alternativa o uso da crase está correto?",["Estou disposto à ajudar.","Cheguei às duas da tarde.","Ela andava à pé.","Refiro-me à qualquer aluno."],1,"Crase antes de horas determinadas ('às duas'). Não há crase antes de verbo, de palavra masculina ou de pronome indefinido.","dificil","dificil",""),
 ("P05","Português","Ortografia e Acentuação","Assinale a palavra escrita corretamente.",["exceção","esceção","excessão","eceção"],0,"O correto é 'exceção'.","facil","facil",""),
 ("P06","Português","Ortografia e Acentuação","Qual palavra é acentuada pela mesma regra de 'país' (i tônico em hiato)?",["saída","heroico","jiboia","ideia"],0,"'Saída' (sa-í-da) tem i tônico em hiato; 'heroico', 'jiboia' e 'ideia' perderam o acento pelo Acordo Ortográfico.","medio","dificil","DESALINHADA: declarada medio, latente dificil"),
 ("P07","Português","Ortografia e Acentuação","Complete: 'Estudei muito, ___ não passei.'",["mais","mas","más","mais que"],1,"'Mas' é conjunção adversativa.","medio","facil","DESALINHADA: declarada medio, latente facil"),
 ("P08","Português","Ortografia e Acentuação","Complete: 'Não sei ___ ele faltou à aula.'",["porque","por que","por quê","porquê"],1,"Em interrogativa indireta no meio da frase, usa-se 'por que' (separado e sem acento).","dificil","dificil","DRIFT: a partir da semana 4 fica mais facil (professor revisou o conteudo)"),
 ("P09","Português","Interpretação de Texto","Texto: \"" + TEXTO_INTERP + "\"\n\nSegundo o texto, onde ficava a biblioteca da escola?",["No térreo","No último andar","No subsolo","No pátio"],1,"O texto diz que ficava no último andar.","facil","facil",""),
 ("P10","Português","Interpretação de Texto","Texto: \"" + TEXTO_INTERP + "\"\n\nEm 'a luz entrou como se tivesse esperado muito tempo', a luz é apresentada como se:",["tivesse paciência, sugerindo o longo abandono do lugar","fosse perigosa para quem entrasse","fosse artificial","viesse de outra sala"],0,"A luz ganha traço humano (esperar), sugerindo que o lugar ficou muito tempo fechado.","medio","medio",""),
 ("P11","Português","Interpretação de Texto","Texto: \"" + TEXTO_INTERP + "\"\n\nO texto permite concluir que a biblioteca:",["era a mais frequentada da escola","estava havia muito tempo sem uso","acabara de ser construída","era proibida para os alunos"],1,"'Durante anos, ninguém subia até lá' indica longo período sem uso.","medio","medio",""),
 ("P12","Português","Interpretação de Texto","Texto: \"" + TEXTO_INTERP + "\"\n\nQual figura de linguagem predomina em 'a luz entrou como se tivesse esperado'?",["Hipérbole","Personificação","Antítese","Pleonasmo"],1,"Atribui-se ação humana (esperar) a algo inanimado: personificação (prosopopeia).","dificil","dificil",""),
 # ---------------- HISTORIA ----------------
 ("H01","História","Brasil Colônia","Em que ano os portugueses chegaram ao Brasil?",["1492","1500","1822","1889"],1,"A chegada de Cabral foi em 1500.","facil","facil",""),
 ("H02","História","Brasil Colônia","Em que ano foram criadas as capitanias hereditárias, por D. João III?",["1500","1534","1549","1808"],1,"O sistema de capitanias hereditárias foi implantado a partir de 1534.","medio","dificil","DESALINHADA: declarada medio, latente dificil"),
 ("H03","História","Brasil Colônia","Qual foi o principal produto da economia colonial no século XVI?",["Café","Ouro","Açúcar","Borracha"],2,"A economia açucareira dominou o período.","facil","facil",""),
 ("H04","História","Brasil Colônia","A Inconfidência Mineira (1789) foi motivada principalmente por:",["abolição da escravidão","derrama e cobrança de tributos","chegada da família real","Guerra do Paraguai"],1,"A ameaça da derrama e o peso dos impostos sobre o ouro motivaram a conjuração.","dificil","medio","DESALINHADA: declarada dificil, latente medio"),
 ("H05","História","Brasil Império","Em que ano foi proclamada a Independência do Brasil?",["1808","1822","1889","1888"],1,"7 de setembro de 1822.","facil","facil",""),
 ("H06","História","Brasil Império","Quem foi o primeiro imperador do Brasil?",["D. Pedro II","D. Pedro I","D. João VI","Deodoro da Fonseca"],1,"D. Pedro I governou de 1822 a 1831.","facil","facil",""),
 ("H07","História","Brasil Império","Em que ano foi assinada a Lei Áurea?",["1871","1885","1888","1889"],2,"A Lei Áurea foi assinada pela Princesa Isabel em 13 de maio de 1888.","medio","medio",""),
 ("H08","História","Brasil Império","Qual lei, de 1850, proibiu o tráfico atlântico de africanos escravizados para o Brasil?",["Lei do Ventre Livre","Lei dos Sexagenários","Lei Eusébio de Queirós","Lei Áurea"],2,"A Lei Eusébio de Queirós (1850) extinguiu o tráfico transatlântico.","dificil","dificil",""),
 ("H09","História","Brasil República","Em que ano foi proclamada a República no Brasil?",["1822","1889","1930","1964"],1,"15 de novembro de 1889, por Deodoro da Fonseca.","facil","facil",""),
 ("H10","História","Brasil República","A chamada 'política do café com leite' consistia em:",["alternância entre militares e civis","alternância de presidentes de São Paulo e Minas Gerais","domínio dos estados do Nordeste","governo exclusivo dos tenentes"],1,"Paulistas e mineiros se revezavam na Presidência durante a República Velha.","medio","medio",""),
 ("H11","História","Brasil República","Em que ano foi instaurado o Estado Novo por Getúlio Vargas?",["1930","1937","1945","1964"],1,"O Estado Novo começou com o golpe de 10 de novembro de 1937.","medio","dificil","DESALINHADA: declarada medio, latente dificil"),
 ("H12","História","Brasil República","Qual presidente renunciou em agosto de 1961?",["Juscelino Kubitschek","Jânio Quadros","João Goulart","Café Filho"],1,"Jânio Quadros renunciou em 25 de agosto de 1961, após cerca de sete meses de governo.","dificil","dificil",""),
]
CLS_B = {"facil": -1.4, "medio": 0.0, "dificil": 1.4}
QUIZ = {"Matemática": "QZ-MAT", "Português": "QZ-POR", "História": "QZ-HIS"}
SUBCATS = {"Matemática": ["Funções", "Geometria", "Probabilidade"],
           "Português": ["Gramática", "Ortografia e Acentuação", "Interpretação de Texto"],
           "História": ["Brasil Colônia", "Brasil Império", "Brasil República"]}
LETRAS = "ABCD"

# ---------------------------------------------------------------------------
def gerar_pdfs(outdir):
    os.makedirs(os.path.join(outdir, "pdfs"), exist_ok=True)
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontSize=18)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], spaceBefore=14)
    body = ParagraphStyle("b", parent=ss["BodyText"], fontSize=11, leading=15)
    alt = ParagraphStyle("a", parent=body, leftIndent=18)
    nomes = {"Matemática": "simulado_matematica.pdf", "Português": "simulado_portugues.pdf", "História": "simulado_historia_brasil.pdf"}
    for mat, fname in nomes.items():
        qs = [q for q in Q if q[1] == mat]
        doc = SimpleDocTemplate(os.path.join(outdir, "pdfs", fname), pagesize=A4,
                                leftMargin=2*cm, rightMargin=2*cm, topMargin=2*cm, bottomMargin=2*cm,
                                title=f"Simulado de {mat} - dados de teste ADR 005")
        st = [Paragraph(f"Simulado de {mat}", h1),
              Paragraph("Dados de teste - UNIVERSUS / ADR 005. Cada questão possui 4 alternativas (A a D) e uma única resposta correta. Gabarito comentado ao final.", body),
              Spacer(1, 8)]
        n = 0
        for sub in SUBCATS[mat]:
            st.append(Paragraph(f"Tópico: {sub}", h2))
            grupo = [x for x in qs if x[2] == sub]
            if "\n\n" in grupo[0][3]:  # texto-base compartilhado, impresso uma unica vez
                st.append(Paragraph("<i>Leia o texto e responda às questões seguintes.</i>", body))
                st.append(Paragraph(html.escape(grupo[0][3].split("\n\n")[0].replace("Texto: ", "")), body))
                st.append(Spacer(1, 6))
            for q in grupo:
                n += 1
                enun = html.escape(q[3].split("\n\n")[-1])
                st.append(Paragraph(f"<b>Questão {n}.</b> {enun}", body))
                for i, a in enumerate(q[4]):
                    st.append(Paragraph(f"{LETRAS[i]}) {html.escape(a)}", alt))
                st.append(Spacer(1, 8))
        st.append(PageBreak())
        st.append(Paragraph("Gabarito comentado", h1))
        for k, q in enumerate(qs, 1):
            st.append(Paragraph(f"<b>{k}. {LETRAS[q[5]]}</b> - {html.escape(q[6])}", body))
        doc.build(st)

def sig(x): return 1 / (1 + math.exp(-x))

def gerar_csvs(outdir, seed):
    rng = random.Random(seed)
    os.makedirs(os.path.join(outdir, "dados"), exist_ok=True)
    # dificuldade latente numerica (b) com pequeno jitter
    b = {q[0]: CLS_B[q[8]] + rng.uniform(-0.25, 0.25) for q in Q}
    with open(os.path.join(outdir, "dados", "gabarito_questoes.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["questao_id","quiz_codigo","materia","subcategoria","enunciado_resumo","resposta_correta",
                    "dificuldade_declarada","dificuldade_latente_classe","dificuldade_latente_b","observacao"])
        for q in Q:
            resumo = q[3].split("\n\n")[-1][:90]
            w.writerow([q[0], QUIZ[q[1]], q[1], q[2], resumo, LETRAS[q[5]], q[7], q[8], round(b[q[0]], 3), q[9]])

    # alunos
    perfis = [("exatas_forte", {"Matemática": 1.0, "Português": -0.3, "História": -0.3}),
              ("humanas_forte", {"Matemática": -0.8, "Português": 0.6, "História": 0.9}),
              ("equilibrado", {"Matemática": 0.0, "Português": 0.0, "História": 0.0}),
              ("iniciante", {"Matemática": -1.1, "Português": -1.1, "História": -1.1}),
              ("avancado", {"Matemática": 1.2, "Português": 1.2, "História": 1.2})]
    fracos = {2:"Geometria",7:"Funções",13:"Brasil República",18:"Gramática",24:"Funções",
              26:"Ortografia e Acentuação",30:"Brasil Colônia",50:"Probabilidade",55:"Brasil Império",58:"Interpretação de Texto"}
    N = 60
    alunos = []
    for i in range(N):
        pn, base = perfis[i // 12]
        theta = {}
        for mat, subs in SUBCATS.items():
            m = base[mat] + rng.gauss(0, 0.35)
            for s in subs:
                theta[s] = m + rng.gauss(0, 0.3) - (1.8 if fracos.get(i) == s else 0)
        alunos.append({"id": f"A{i+1:02d}", "perfil": pn, "theta": theta,
                       "velocidade": max(0.6, rng.gauss(1.0, 0.15)), "fraco": fracos.get(i, "")})
    allsubs = [s for subs in SUBCATS.values() for s in subs]
    with open(os.path.join(outdir, "dados", "alunos.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["aluno_id","perfil","ponto_fraco_injetado"] + [f"theta_{s}" for s in allsubs])
        for a in alunos:
            w.writerow([a["id"], a["perfil"], a["fraco"]] + [round(a["theta"][s], 3) for s in allsubs])

    # respostas: cada aluno joga cada quiz 3x (semanas 1-2, 3-4, 5-6), 12 perguntas por partida
    inicio = datetime(2026, 9, 14, 8, 0)  # segunda-feira
    A, CHANCE, LIMITE = 1.2, 0.25, 30.0
    linhas = []
    for a in alunos:
        for mat, qid in QUIZ.items():
            qs = [q for q in Q if q[1] == mat]
            for play in range(3):
                semana = play * 2 + rng.choice([1, 2])
                t0 = inicio + timedelta(weeks=semana - 1, days=rng.randint(0, 4), hours=rng.randint(0, 11), minutes=rng.randint(0, 59))
                sessao = f"S-{qid}-{a['id']}-{play+1}"
                ordem = qs[:]; rng.shuffle(ordem)
                t = t0
                for pos, q in enumerate(ordem, 1):
                    bq = b[q[0]] - (1.6 if (q[0] in ("M12", "P08") and semana >= 4) else 0)
                    p = CHANCE + (1 - CHANCE) * sig(A * (a["theta"][q[2]] - bq))
                    acertou = rng.random() < p
                    tempo = max(2.0, rng.lognormvariate(math.log(max(5.0, 10 + 4 * bq) * a["velocidade"] * (1.0 if acertou else 1.25)), 0.45))
                    estourou = tempo > LIMITE
                    if estourou:
                        acertou, tempo, esc = False, LIMITE, ""
                    elif acertou:
                        esc = LETRAS[q[5]]
                    else:
                        esc = rng.choice([l for i, l in enumerate(LETRAS) if i != q[5]])
                    t += timedelta(seconds=tempo + rng.uniform(2, 6))
                    linhas.append([sessao, a["id"], qid, q[0], pos, esc, int(acertou), round(tempo, 2), int(estourou),
                                   t.strftime("%Y-%m-%dT%H:%M:%S-03:00"), semana])
    with open(os.path.join(outdir, "dados", "respostas_simuladas.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["sessao_id","aluno_id","quiz_codigo","questao_id","ordem_apresentada","alternativa_escolhida",
                    "acertou","tempo_resposta_s","estourou_tempo","respondido_em","semana"])
        w.writerows(linhas)
    return len(linhas)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args()
    gerar_pdfs(a.out)
    n = gerar_csvs(a.out, a.seed)
    print(f"OK: 3 PDFs, {len(Q)} questoes, 60 alunos, {n} respostas em {a.out}")
