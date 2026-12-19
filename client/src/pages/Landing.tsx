import { Link } from "wouter";
import { MathFormula } from "@/components/MathFormula";
import { parseRichQuestionText } from "@/lib/richQuestionContent";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Filter,
  NotebookPen,
  ShieldCheck,
  Target,
} from "lucide-react";
import PublicHeader from "@/components/layout/PublicHeader";
import { campaignLink } from "@/lib/campaignLinks";
import { trpc } from "@/lib/trpc";
import { formatPlanPrice } from "@/services/billing.service";

const primaryButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-cyan-300 px-5 py-3.5 font-bold text-slate-950 transition hover:bg-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300";
const secondaryButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-600 px-5 py-3.5 font-semibold text-slate-100 transition hover:bg-slate-800";

const features = [
  {
    icon: Filter,
    title: "Banco de questões",
    description:
      "Filtre por instituição, ano, disciplina, conteúdo, assunto e dificuldade. Monte listas para praticar o que precisa.",
  },
  {
    icon: BookOpen,
    title: "Resoluções comentadas",
    description:
      "Revise o raciocínio por trás da resposta e identifique onde precisa melhorar.",
  },
  {
    icon: NotebookPen,
    title: "Caderno digital e escrita",
    description:
      "Organize seus estudos, reúna questões e faça anotações no caderno integrado ao Google Drive, quando disponível.",
  },
  {
    icon: Brain,
    title: "VET",
    description:
      "Use o diagnóstico de desempenho e um plano de treino para definir prioridades de estudo.",
  },
  {
    icon: Calculator,
    title: "Simuladores interativos",
    description:
      "Explore conceitos de exatas visualmente, alterando parâmetros e observando os resultados.",
  },
  {
    icon: Target,
    title: "Treino e simulados",
    description:
      "Pratique questões, acompanhe seus erros e avalie seu desempenho em sessões de treino.",
  },
];

const questions = [
  {
    question: "Quais matérias posso estudar?",
    answer:
      "O Projeto Vetor tem foco em Física, Matemática e Química, com questões de vestibulares e concursos militares.",
  },
  {
    question: "Como começo a estudar?",
    answer:
      "Crie sua conta, escolha o plano e finalize o pagamento. O acesso é liberado após a confirmação da assinatura.",
  },
  {
    question: "Posso escolher o período de acesso?",
    answer:
      "Sim. Consulte os prazos, preços e métodos de pagamento disponíveis na página de planos antes de finalizar. Pacotes pré-pagos não têm renovação automática.",
  },
  {
    question: "Funciona no celular?",
    answer:
      "Sim. Você pode acessar o Projeto Vetor pelo navegador do celular ou do computador.",
  },
  {
    question: "O que significa a fase beta?",
    answer:
      "A plataforma já está disponível para assinantes e recebe novos conteúdos, ajustes e melhorias. Alguns recursos podem evoluir ao longo do período.",
  },
];

function ExampleText({ text }: { text: string }) {
  return (
    <div className="break-words leading-relaxed">
      {parseRichQuestionText(text).map((node, index) => {
        if (node.type === "lineBreak") return <br key={index} />;
        if (node.type === "text") return <span key={index}>{node.value}</span>;
        if (node.type === "inlineMath" || node.type === "blockMath")
          return (
            <MathFormula
              key={index}
              formula={node.value}
              inline={node.type === "inlineMath"}
            />
          );
        return null;
      })}
    </div>
  );
}

export default function Landing() {
  const example = trpc.landingExample.useQuery(undefined, {
    retry: false,
    staleTime: 60_000,
  });
  const summary = trpc.landingSummary.useQuery(undefined, {
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const plans = trpc.billing.listPublicPlans.useQuery(undefined, {
    staleTime: 60 * 1000,
    retry: false,
  });
  const plan = plans.data?.find(
    item =>
      !item.requires_legacy_founder_eligibility &&
      item.currency === "BRL" &&
      item.billing_cycle === "MONTHLY" &&
      item.is_active
  );
  const price = plan ? formatPlanPrice(plan.price_cents) : null;
  const available = plan?.has_available_slots !== false && plan?.can_checkout;
  const signup = campaignLink("/cadastro", window.location.search);
  const login = campaignLink("/login", window.location.search);
  const pricing = campaignLink("/planos", window.location.search);
  const exampleUrl = example.data
    ? "https://www.projetovetor.com" +
      campaignLink(`/questoes/${example.data.slug}`, window.location.search)
    : null;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <PublicHeader />
      <section className="relative isolate overflow-hidden border-b border-slate-800 bg-gradient-to-br from-[#07152c] via-slate-950 to-[#082b3d]">
        <div className="mx-auto grid max-w-6xl items-center gap-5 px-5 py-6 sm:gap-9 sm:px-6 sm:py-14 lg:grid-cols-[1fr_1fr] lg:gap-12 lg:py-20">
          <div className="min-w-0">
            <p className="mb-3 flex items-center gap-2 text-sm font-bold text-cyan-300">
              <span className="h-2 w-2 rounded-full bg-cyan-300" /> Física ·
              Matemática · Química
            </p>
            <h1 className="text-[2rem] font-black leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.45rem]">
              Banco de questões de exatas,{" "}
              <span className="text-cyan-300">com resolução comentada.</span>
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-lg">
              Prepare-se para vestibulares e provas militares com questões
              organizadas por banca, assunto e dificuldade.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3 sm:mt-6">
              {summary.data && (
                <div className="min-w-0 rounded-xl border border-cyan-300/25 bg-cyan-300/10 px-4 py-3">
                  <p className="text-xl font-black tabular-nums text-cyan-200 sm:text-2xl">
                    {summary.data.questionCount > 5000
                      ? "Mais de 5.000"
                      : summary.data.questionCount.toLocaleString("pt-BR")}
                  </p>
                  <p className="text-xs font-medium text-slate-300">
                    questões disponíveis
                  </p>
                </div>
              )}
              {price && (
                <div className="px-2">
                  <p className="text-xl font-bold text-white">
                    {price}
                    <span className="text-sm font-normal text-slate-300">
                      /mês
                    </span>
                  </p>
                  <p className="text-xs text-slate-400">{plan?.name}</p>
                </div>
              )}
            </div>
            {summary.data?.exams.length ? (
              <div
                className="mt-3 flex flex-wrap gap-2 sm:mt-4"
                aria-label="Instituições disponíveis"
              >
                {summary.data.exams.map(exam => (
                  <span
                    key={exam}
                    className="rounded-md border border-slate-600 bg-slate-800/60 px-2.5 py-1 text-xs font-bold text-slate-200"
                  >
                    {exam}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="mt-4 flex flex-col gap-1 sm:mt-6 sm:flex-row sm:flex-wrap">
              <Link href={signup} className={primaryButton}>
                Criar conta e ver planos <ArrowRight size={19} />
              </Link>
              {exampleUrl && (
                <a
                  href={exampleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={secondaryButton}
                >
                  Experimentar uma questão
                </a>
              )}
            </div>
            <p className="mt-2 flex items-center gap-2 text-xs leading-relaxed text-slate-400">
              <ShieldCheck size={16} className="shrink-0 text-cyan-300" />{" "}
              Acesso liberado após a confirmação do pagamento.
            </p>
          </div>
          {example.data && exampleUrl && (
            <figure
              id="questao-publica"
              className="min-w-0 rounded-2xl border border-slate-700 bg-[#101f36] p-3 shadow-xl shadow-slate-950/50 sm:p-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 text-xs font-semibold text-slate-300">
                <span className="flex items-center gap-2">
                  <BookOpen size={16} className="text-cyan-300" /> Questão
                  pública real
                </span>
                <span className="rounded-md bg-cyan-300/10 px-2 py-1 text-cyan-200">
                  {example.data.institution} {example.data.year}
                </span>
              </div>
              <article className="rounded-xl bg-white p-4 text-slate-900 sm:p-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Banco de questões · Física
                </p>
                <h2 className="mt-2 text-base font-bold sm:text-lg">
                  {example.data.title}
                </h2>
                <div className="mt-3 text-sm sm:text-[15px]">
                  <ExampleText text={example.data.statement} />
                </div>
                <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 sm:p-4">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-emerald-900">
                    <CheckCircle2 size={18} /> Resolução comentada
                  </h3>
                  <div className="mt-2 text-sm text-slate-800">
                    <ExampleText text={example.data.resolution} />
                  </div>
                </div>
                <a
                  href={exampleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-blue-800"
                >
                  Ver questão e resolução completas <ChevronRight size={17} />
                </a>
              </article>
              <figcaption className="mt-3 text-xs text-slate-400">
                Enunciado e trecho da resolução retirados da questão pública.
              </figcaption>
            </figure>
          )}
        </div>
      </section>

      <section
        id="demonstracao"
        className="mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-20"
      >
        <div className="grid items-start gap-8 lg:grid-cols-[1fr_1fr] lg:gap-14">
          <div>
            <p className="text-sm font-bold text-cyan-300">Na prática</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
              Encontre a questão certa para o seu próximo treino.
            </h2>
            <p className="mt-4 leading-relaxed text-slate-300">
              Escolha uma disciplina, refine por prova e conteúdo, resolva a
              questão e confira a explicação. Use seus resultados para orientar
              a próxima sessão de estudo.
            </p>
            <ol className="mt-7 grid gap-4">
              {[
                "Selecione a instituição, o assunto e a dificuldade.",
                "Resolva e confira a resolução comentada.",
                "Revise erros e acompanhe sua evolução.",
              ].map((step, index) => (
                <li
                  key={step}
                  className="flex gap-3 items-center text-slate-200"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-300/15 font-bold text-cyan-200">
                    {index + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <Filter size={22} className="text-cyan-300" />
              <h3 className="text-lg font-bold">
                Filtros do banco de questões
              </h3>
            </div>
            <p className="mt-2 text-sm text-slate-400">
              Exemplos de como você pode organizar seu treino.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              {[
                ["Disciplina", "Física"],
                ["Instituição", "EEAR"],
                ["Conteúdo", "Ondulatória"],
                ["Dificuldade", "Médio"],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="min-w-0 rounded-xl border border-slate-700 bg-slate-950 p-3"
                >
                  <p className="text-xs text-slate-400">{label}</p>
                  <p className="mt-1 flex items-center justify-between gap-1 text-sm font-semibold">
                    {value}
                    <ChevronDown
                      size={15}
                      className="shrink-0 text-slate-500"
                    />
                  </p>
                </div>
              ))}
            </div>
            <Link href={signup} className={`${primaryButton} mt-5 w-full`}>
              Acessar o banco de questões <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-800 bg-slate-900/70">
        <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-20">
          <h2 className="max-w-2xl text-3xl font-black tracking-tight sm:text-4xl">
            Tudo para praticar, entender e evoluir.
          </h2>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, description }) => (
              <article
                key={title}
                className="rounded-2xl border border-slate-700 bg-slate-950/60 p-5"
              >
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-300/10 text-cyan-300">
                  <Icon size={22} />
                </div>
                <h3 className="font-bold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {summary.data?.exams.length ? (
        <section className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-16">
          <h2 className="text-3xl font-black tracking-tight">
            Provas disponíveis
          </h2>
          <p className="mt-3 text-slate-300">
            Pratique com questões de instituições presentes no banco.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {summary.data.exams.map(exam => (
              <span
                key={exam}
                className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 font-semibold text-cyan-200"
              >
                {exam}
              </span>
            ))}
          </div>
          {typeof summary.data.resolvedCount === "number" && (
            <p className="mt-5 text-sm text-slate-300">
              {summary.data.resolvedCount.toLocaleString("pt-BR")} questões com
              resolução cadastrada.
            </p>
          )}
        </section>
      ) : null}

      <section
        id="planos"
        className="mx-auto grid max-w-6xl items-center gap-8 px-5 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1fr_0.85fr] lg:gap-16"
      >
        <div>
          <p className="text-sm font-bold text-cyan-300">Planos de acesso</p>
          <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
            Comece o seu próximo treino com o Projeto Vetor.
          </h2>
          <p className="mt-4 leading-relaxed text-slate-300">
            Crie uma conta e confira os planos e períodos disponíveis. O acesso
            é vinculado à sua conta após a confirmação do pagamento.
          </p>
          <p className="mt-4 text-sm leading-relaxed text-slate-400">
            A plataforma está em fase beta, com conteúdos em expansão e
            melhorias contínuas.
          </p>
        </div>
        <div className="rounded-2xl border border-cyan-300/30 bg-gradient-to-b from-cyan-950/50 to-slate-900 p-6 sm:p-8">
          <h3 className="text-xl font-bold">
            {plan?.name || "Planos disponíveis"}
          </h3>
          {price ? (
            <p className="mt-3 text-4xl font-black text-cyan-200">
              {price}
              <span className="text-base font-medium text-slate-300">
                {" "}
                / mês
              </span>
            </p>
          ) : (
            <p className="mt-3 text-lg font-semibold text-cyan-200">
              {plans.isLoading
                ? "Consultando preço atualizado…"
                : "Consulte o preço atual"}
            </p>
          )}
          <p className="mt-2 text-sm text-slate-300">
            {plan && !available
              ? "Consulte a disponibilidade atual na página de planos."
              : "Consulte os valores e condições de cada período no checkout."}
          </p>
          <ul className="mt-5 grid gap-3 text-sm text-slate-200">
            {[
              "Banco de questões, resoluções e ferramentas de estudo",
              "Pacotes pré-pagos com pagamento único, sem renovação automática",
              "Opção de assinatura mensal recorrente no cartão, conforme o checkout",
            ].map(item => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 size={18} className="shrink-0 text-cyan-300" />
                {item}
              </li>
            ))}
          </ul>
          <Link href={signup} className={`${primaryButton} mt-6 w-full`}>
            Criar conta e ver planos <ArrowRight size={18} />
          </Link>
          <Link
            href={pricing}
            className="mt-3 block text-center text-sm font-semibold text-cyan-200 hover:underline"
          >
            Ver planos e condições
          </Link>
        </div>
      </section>

      <section className="border-t border-slate-800 bg-slate-900/70">
        <div className="mx-auto max-w-3xl px-5 py-14 sm:px-6 sm:py-20">
          <h2 className="text-3xl font-black tracking-tight">
            Perguntas frequentes
          </h2>
          <div className="mt-6 divide-y divide-slate-700 rounded-2xl border border-slate-700 bg-slate-950/60">
            {questions.map(({ question, answer }) => (
              <details key={question} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-white">
                  {question}
                  <ChevronDown
                    size={20}
                    className="shrink-0 text-cyan-300 transition group-open:rotate-180"
                  />
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  {answer}
                </p>
              </details>
            ))}
          </div>
          <div className="mt-8 flex flex-col items-center gap-3 text-center">
            <Link href={signup} className={primaryButton}>
              Criar conta e ver planos <ArrowRight size={18} />
            </Link>
            <Link
              href={login}
              className="text-sm font-semibold text-cyan-200 hover:underline"
            >
              Já tenho conta
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
