import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { supabaseAdmin } from "./_core/supabaseAdmin.js";
import { getExamAliases } from "./vet/vetQuestionSelection.js";
import { answerPublicQuestion, getPublicQuestion } from "./publicQuestions.js";

const featuredExams = [
  "ENEM",
  "FUVEST",
  "ITA",
  "IME",
  "EFOMM",
  "EsPCEx",
  "EPCAR",
  "EEAR",
  "Colégio Naval",
  "AFA",
  "Escola Naval",
];
const additionalAliases: Record<string, string[]> = {
  ENEM: ["Exame Nacional do Ensino Médio"],
  FUVEST: ["Fundação Universitária para o Vestibular"],
  ITA: ["Instituto Tecnológico de Aeronáutica"],
  IME: ["Instituto Militar de Engenharia"],
  EFOMM: ["Escola de Formação de Oficiais da Marinha Mercante"],
  EEAR: ["Escola de Especialistas de Aeronáutica"],
  "Colégio Naval": ["CN"],
};
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
const summarySchema = z.object({
  questionCount: z.number().int().nonnegative(),
  resolvedCount: z.number().int().nonnegative(),
  institutions: z.array(z.string()),
});
type LandingSummary = {
  questionCount: number;
  resolvedCount: number;
  exams: string[];
};
let cached: { expires: number; value: Promise<LandingSummary> } | undefined;

async function loadSummary(): Promise<LandingSummary> {
  const { data, error } = await supabaseAdmin.rpc("vet_landing_summary");
  const result = summarySchema.safeParse(data);
  if (
    error ||
    !result.success ||
    result.data.resolvedCount > result.data.questionCount
  ) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Dados do banco indisponíveis no momento.",
    });
  }
  const institutions = new Set(result.data.institutions.map(normalize));
  const exams = featuredExams.filter(exam =>
    [...getExamAliases(exam), ...(additionalAliases[exam] ?? [])].some(alias =>
      institutions.has(normalize(alias))
    )
  );
  return {
    questionCount: result.data.questionCount,
    resolvedCount: result.data.resolvedCount,
    exams,
  };
}

export function getLandingSummary(): Promise<LandingSummary> {
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = loadSummary().catch(error => {
    if (cached?.value === value) cached = undefined;
    throw error;
  });
  cached = { expires: Date.now() + 5 * 60 * 1000, value };
  return value;
}

// A fixed question that must still meet the public publication policy at request time.
const exampleSlug = "eear-2016-fisica-harmonicos-q00002";
export async function getLandingExample() {
  const question = await getPublicQuestion(exampleSlug);
  if (!question) return null;
  const answer = await answerPublicQuestion(exampleSlug, "a");
  const firstText = answer.resolution.find(block => block.text.trim())?.text;
  if (!firstText) return null;
  // Keep the first few complete paragraphs/formulas, never a truncated math delimiter.
  const paragraphs = firstText.split(/\n\s*\n/);
  const contextIndex = Math.max(
    0,
    paragraphs.findIndex(paragraph => paragraph.includes("tubo aberto"))
  );
  const excerpt = paragraphs.slice(contextIndex, contextIndex + 2).join("\n\n");
  return {
    slug: question.slug,
    title: question.title,
    institution: question.institution,
    year: question.year,
    statement: question.statement,
    resolution: excerpt,
  };
}
