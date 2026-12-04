import HelpMenu from "@/components/layout/HelpMenu";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InteractiveQuiz } from "@/components/InteractiveQuiz";
import { exportQuestionsForPdf, getQuestionSelection } from "@/services/questions.service";
import { useAppliedQuestionBrowse } from "@/hooks/useAppliedQuestionBrowse";
import { hasMeaningfulBrowseFilters, questionBrowseFiltersSchema, type BrowseFilters, type BrowseResult } from "@shared/questionBrowse";
import { questionPdfFailureMessage } from "@/lib/questionPdfDiagnostics";
import { buildPdfFilterSummary } from "@/lib/questionPdfLayout";
import type { QuestionPdfFilters } from "@shared/questionPdf";
import { trpc } from "@/lib/trpc";
import { useSupabaseAuth } from "@/hooks/useSupabaseAuth";
import type { Question } from "@/types/question";
import { getDifficultyLabel, getDifficultyOrder, normalizeDifficulty } from "@shared/difficulty";
import { parseQuestionBankUrlFilters } from "@shared/questionBankUrlFilters";
import "./questionBankLoading.css";
import {
  ArrowLeft,
  Zap,
  BarChart3,
  BookMarked,
  Filter,
  BrainCircuit,
  ChevronDown,
  Building2,
  CalendarDays,
  GraduationCap,
  FolderOpen,
  Tags,
  Gauge,
  X,
  ListFilter,
  Search,
  FileDown,
  LoaderCircle,
  NotebookPen,
} from "lucide-react";

function normalizeText(value?: string | null) {
  return (value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function parseVetFiltersFromUrl() {
  return parseQuestionBankUrlFilters(typeof window === "undefined" ? "" : window.location.search);
}

function toggleValue(list: string[], value: string) {
  const normalized = normalizeText(value);

  return list.some((item) => normalizeText(item) === normalized)
    ? list.filter((item) => normalizeText(item) !== normalized)
    : [...list, value];
}

function QuestionBankLoadingState() {
  return (
    <div className="question-bank-loading-screen" aria-busy="true">
      <section className="question-bank-loading-card" role="status" aria-live="polite">
        <div className="question-bank-loading-mark" aria-hidden="true">
          <span className="question-bank-loading-ring" />
          <BookMarked className="question-bank-loading-book" />
        </div>
        <h1 className="question-bank-loading-title">Banco de Questões</h1>
        <p className="question-bank-loading-message">Carregando questões...</p>
        <p className="question-bank-loading-hint">Estamos preparando seu banco para você.</p>
      </section>
    </div>
  );
}

function matchesMulti(
  value: string | number | null | undefined,
  selected: string[]
) {
  if (selected.length === 0) return true;

  const normalizedValue = normalizeText(String(value ?? ""));

  return selected.some((item) => normalizeText(item) === normalizedValue);
}

function matchesMultiList(values: string[], selected: string[]) {
  if (selected.length === 0) return true;

  const normalizedValues = values.map((value) => normalizeText(value));

  return selected.some((item) => normalizedValues.includes(normalizeText(item)));
}

function getQuestionTopics(question: Question) {
  if (Array.isArray(question.topics) && question.topics.length > 0) {
    return question.topics.filter(Boolean);
  }

  return question.topic ? [question.topic] : [];
}

function getQuestionSubtopics(question: Question) {
  if (Array.isArray(question.subtopics) && question.subtopics.length > 0) {
    return question.subtopics.filter(Boolean);
  }

  return question.subtopic ? [question.subtopic] : [];
}

function getQuestionSubtopicsForTopics(
  question: Question,
  selectedTopics: string[]
) {
  if (selectedTopics.length === 0) {
    return getQuestionSubtopics(question);
  }

  const grouped = question.subtopicsByTopic ?? [];

  if (grouped.length === 0) {
    return getQuestionSubtopics(question);
  }

  const selectedNormalized = selectedTopics.map((topic) =>
    normalizeText(topic)
  );

  const subtopics = grouped
    .filter((item) => selectedNormalized.includes(normalizeText(item.topic)))
    .flatMap((item) => item.subtopics)
    .filter(Boolean);

  return Array.from(new Set(subtopics));
}

function formatSubjectLabel(value: string) {
  const normalized = normalizeText(value);

  if (normalized === "fisica") return "Física";
  if (normalized === "matematica") return "Matemática";
  if (normalized === "quimica") return "Química";

  return value;
}

function formatDifficultyLabel(value: string) {
  return getDifficultyLabel(value);
}
function sortSubjects(values: string[]) {
  const order: Record<string, number> = {
    fisica: 1,
    matematica: 2,
    quimica: 3,
  };

  return [...values].sort(
    (a, b) =>
      (order[normalizeText(a)] ?? 99) - (order[normalizeText(b)] ?? 99) ||
      a.localeCompare(b, "pt-BR")
  );
}

function sortDifficulties(values: string[]) {
  return [...values].sort(
    (a, b) =>
      getDifficultyOrder(a) - getDifficultyOrder(b) ||
      a.localeCompare(b, "pt-BR")
  );
}

type PracticeStatusFilter =
  | "all"
  | "unanswered"
  | "answered"
  | "correct"
  | "wrong";

type UserQuestionAttemptStatus = {
  attempted: boolean;
  latestIsCorrect: boolean | null;
  attempts: number;
  lastAnsweredAt?: string | null;
};

type UserAttemptSummaryRow = {
  question_id: string | null;
  is_correct: boolean | null;
  answered_at?: string | null;
};

const PRACTICE_STATUS_OPTIONS: { value: PracticeStatusFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "unanswered", label: "Não feitas" },
  { value: "answered", label: "Já feitas" },
  { value: "correct", label: "Acertei por último" },
  { value: "wrong", label: "Errei por último" },
];

function formatPracticeStatusLabel(value: PracticeStatusFilter) {
  return (
    PRACTICE_STATUS_OPTIONS.find((option) => option.value === value)?.label ??
    "Todas"
  );
}

function matchesPracticeStatus(
  questionId: string,
  status: PracticeStatusFilter,
  statusByQuestionId: Record<string, UserQuestionAttemptStatus>,
  hasUser: boolean
) {
  if (status === "all") return true;

  if (!hasUser) return false;

  const item = statusByQuestionId[questionId];
  const attempted = !!item?.attempted;

  if (status === "unanswered") return !attempted;
  if (status === "answered") return attempted;
  if (status === "correct") return attempted && item.latestIsCorrect === true;
  if (status === "wrong") return attempted && item.latestIsCorrect === false;

  return true;
}

function areNormalizedListsEqual(a: string[], b: string[]) {
  if (a.length !== b.length) return false;

  return a.every((item, index) => normalizeText(item) === normalizeText(b[index]));
}

function keepOnlyAvailableSelected(selected: string[], available: string[]) {
  const availableNormalized = available.map((item) => normalizeText(item));

  const filtered = selected.filter((item) =>
    availableNormalized.includes(normalizeText(item))
  );

  return areNormalizedListsEqual(selected, filtered) ? selected : filtered;
}

function getMultiSelectLabel(
  selected: string[],
  placeholder: string,
  formatter?: (value: string) => string
) {
  if (selected.length === 0) return placeholder;

  if (selected.length === 1) {
    return formatter ? formatter(selected[0]) : selected[0];
  }

  return `${selected.length} selecionados`;
}

function questionMatchesSearch(question: Question, searchTerm: string) {
  const term = normalizeText(searchTerm);

  if (!term) return true;

  const searchableParts = [
    question.codigo,
    question.id,
    question.statement,
    question.statementAfterImage,
    question.exam,
    question.institution,
    String(question.year ?? ""),
    question.subject,
    formatSubjectLabel(question.subject),
    question.difficulty,
    formatDifficultyLabel(String(question.difficulty ?? "")),
    ...getQuestionTopics(question),
    ...getQuestionSubtopics(question),
  ];

  return searchableParts.some((part) => normalizeText(part).includes(term));
}

type MultiSelectDropdownProps = {
  title: string;
  index?: number;
  items: string[];
  selected: string[];
  onToggle: (value: string) => void;
  placeholder: string;
  emptyMessage: string;
  formatter?: (value: string) => string;
  icon?: ComponentType<{ className?: string }>;
};

function MultiSelectDropdown({
  title,
  index,
  items,
  selected,
  onToggle,
  placeholder,
  emptyMessage,
  formatter,
  icon: Icon,
}: MultiSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (!wrapperRef.current) return;

      if (!wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);

    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div ref={wrapperRef} className="relative">
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
        <span className="inline-flex items-center gap-2">
          {Icon ? <Icon className="w-4 h-4 text-slate-500" /> : null}
          {index ? `${index}. ${title}` : title}
        </span>
      </label>

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-left text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-violet-500 flex items-center justify-between"
      >
        <span className="truncate">
          {getMultiSelectLabel(selected, placeholder, formatter)}
        </span>

        <ChevronDown
          className={`w-4 h-4 text-slate-500 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div className="absolute z-30 mt-2 w-full rounded-2xl border border-slate-200 bg-white shadow-xl p-3 max-h-64 overflow-y-auto">
          {items.length > 0 ? (
            <div className="space-y-2">
              {items.map((item) => {
                const checked = selected.some(
                  (value) => normalizeText(value) === normalizeText(item)
                );

                return (
                  <label
                    key={item}
                    className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-slate-50 cursor-pointer transition-all"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggle(item)}
                      className="h-4 w-4 rounded border-slate-300"
                    />

                    <span className="text-sm text-slate-700">
                      {formatter ? formatter(item) : item}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-slate-500 px-2 py-2">{emptyMessage}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

type ActiveFilterChipProps = {
  label: string;
  onRemove: () => void;
};

function ActiveFilterChip({ label, onRemove }: ActiveFilterChipProps) {
  return (
    <button
      type="button"
      onClick={onRemove}
      className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 px-3 py-1.5 text-xs font-semibold hover:bg-blue-100 transition-colors"
    >
      <span>{label}</span>
      <X className="w-3.5 h-3.5" />
    </button>
  );
}

export default function QuestionBankPage() {
  const { user, loading: authLoading } = useSupabaseAuth();
  const initialVetFilters = useMemo(() => parseVetFiltersFromUrl(), []);

  const [linkedExam, setLinkedExam] = useState(initialVetFilters.exam);
  const [linkedInterval, setLinkedInterval] = useState(initialVetFilters.interval);

  const [searchTerm, setSearchTerm] = useState("");

  const [selectedInstitutions, setSelectedInstitutions] = useState<string[]>(
    initialVetFilters.institution ? [initialVetFilters.institution] : []
  );
  const [selectedYears, setSelectedYears] = useState<string[]>(initialVetFilters.years);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(
    initialVetFilters.subjects
  );
  const [selectedTopics, setSelectedTopics] = useState<string[]>(
    initialVetFilters.topics
  );
  const [selectedSubtopics, setSelectedSubtopics] = useState<string[]>(initialVetFilters.subtopics);
  const [selectedDifficulties, setSelectedDifficulties] = useState<string[]>([]);
  const [selectedPracticeStatus, setSelectedPracticeStatus] =
    useState<PracticeStatusFilter>("all");
  const [attemptsLoading, setAttemptsLoading] = useState(false);
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [pdfMessage, setPdfMessage] = useState("");
  const [notebookDialogOpen, setNotebookDialogOpen] = useState(false);
  const [notebookName, setNotebookName] = useState("Lista de exercícios");
  const [notebookPaper, setNotebookPaper] = useState<"a5" | "a4" | "a3" | "infinite">("a4");
  const createNotebook = trpc.notebooks.create.useMutation();
  const [notebookLoading, setNotebookLoading] = useState(false);
  const [notebookError, setNotebookError] = useState('');

  async function handleCreateLinkedNotebook() {
    const name = notebookName.trim();
    if (!name || totalFiltered === 0 || notebookLoading) return;
    setNotebookLoading(true); setNotebookError('');
    try {
      const selected = await getQuestionSelection(filters, 100);
      const result = await createNotebook.mutateAsync({ name, paper: { size: notebookPaper, lined: false }, questionIds: selected.map(question => question.id) });
      window.location.assign(`/caderno/${result.id}`);
    } catch (error) { setNotebookError(error instanceof Error ? error.message : 'Não foi possível criar o caderno.'); }
    finally { setNotebookLoading(false); }
  }

  const [vetTopics, setVetTopics] = useState<string[]>(initialVetFilters.topics);
  const [vetBlock, setVetBlock] = useState<string>(initialVetFilters.block);

  const hasVetFilter = vetTopics.length > 0;

  const effectiveTopics =
    selectedTopics.length > 0 ? selectedTopics : vetTopics;

  const draftFilters = useMemo(() => questionBrowseFiltersSchema.parse({
    search: searchTerm, institutions: selectedInstitutions, years: selectedYears.map(Number), subjects: selectedSubjects,
    topics: effectiveTopics, subtopics: selectedSubtopics, difficulties: selectedDifficulties, practiceStatus: selectedPracticeStatus,
    exams: linkedExam ? [linkedExam] : [], yearFrom: linkedInterval?.from, yearTo: linkedInterval?.to,
  }), [searchTerm, selectedInstitutions, selectedYears, selectedSubjects, effectiveTopics, selectedSubtopics, selectedDifficulties, selectedPracticeStatus, linkedExam, linkedInterval]);
  const [appliedFilters, setAppliedFilters] = useState<BrowseFilters | null>(() => hasMeaningfulBrowseFilters(draftFilters) ? draftFilters : null);
  const [browseRevision, setBrowseRevision] = useState(0);
  const selectionKey = JSON.stringify({ filters: appliedFilters, user: user?.id, browseRevision });
  const latestSelectionKey = useRef(selectionKey);
  latestSelectionKey.current = selectionKey;
  const practiceRequest = useRef(0);
  const [practiceSummary, setPracticeSummary] = useState<{ key: string; stats: BrowseResult["stats"] } | null>(null);
  const [practiceSummaryError, setPracticeSummaryError] = useState("");
  const filters = appliedFilters ?? questionBrowseFiltersSchema.parse({});
  const hasPendingFilters = JSON.stringify(draftFilters) !== JSON.stringify(filters);
  const browse = useAppliedQuestionBrowse(appliedFilters, user?.id, !authLoading, browseRevision);
  const pageQuery = { ...browse, data: browse.summary };
  const globalQuery = trpc.questions.globalStats.useQuery(undefined, { enabled: !authLoading && Boolean(user), staleTime: 60_000, retry: false });
  const facetFilters = { ...draftFilters, search: "", practiceStatus: "all" as const, difficulties: [], subtopics: [] };
  const facetsQuery = trpc.questions.filterOptions.useQuery(facetFilters, { enabled: !authLoading && Boolean(user), staleTime: 30_000, retry: false, placeholderData: previous => previous, trpc: { abortOnUnmount: true } });
  const availableInstitutions = facetsQuery.data?.institutions ?? [];
  const availableYears = facetsQuery.data?.years ?? [];
  const availableSubjects = sortSubjects(facetsQuery.data?.subjects ?? []);
  const availableTopics = facetsQuery.data?.topics ?? [];
  const availableSubtopics = facetsQuery.data?.subtopics ?? [];
  const availableDifficulties = sortDifficulties(facetsQuery.data?.difficulties ?? []);
  const totalQuestions = globalQuery.data?.total ?? 0;
  const totalFiltered = pageQuery.data?.total ?? 0;
  const totalSubjects = Object.keys(globalQuery.data?.subjects ?? {}).length;
  const totalDifficulties = globalQuery.data?.totalDifficulties ?? 0;
  const practiceStats = (practiceSummary?.key === selectionKey ? practiceSummary.stats : pageQuery.data?.stats) ?? { answered:0, unanswered:0, correct:0, wrong:0 };
  const subjectStats = Object.entries(globalQuery.data?.subjects ?? {}).map(([key,count]) => ({key,count,label:formatSubjectLabel(key)})).sort((a,b)=>b.count-a.count);
  const difficultyStats = Object.entries(globalQuery.data?.difficulties ?? {}).map(([key,count]) => ({key,count,label:formatDifficultyLabel(key)})).sort((a,b)=>getDifficultyOrder(a.key)-getDifficultyOrder(b.key));
  const filteredDifficultyStats = [
    { key: "facil", label: "Fácil", colorClass: "bg-emerald-500" },
    { key: "medio", label: "Médio", colorClass: "bg-amber-500" },
    { key: "dificil", label: "Difícil", colorClass: "bg-rose-500" },
    { key: "muito_dificil", label: "Muito difícil", colorClass: "bg-indigo-700" },
  ].map(item=>({...item,count:pageQuery.data?.stats.filteredDifficulties[item.key] ?? 0}));
  const filteredQuestions = browse.questions;
  const [quizPosition, setQuizPosition] = useState(0);
  useEffect(() => {
    if (browse.hasNextPage && !browse.isFetching && !browse.error && quizPosition >= Math.max(0, filteredQuestions.length - 5)) void browse.fetchNextPage();
  }, [quizPosition, filteredQuestions.length, browse.hasNextPage, browse.isFetching, browse.error, browse.fetchNextPage]);
  useEffect(() => setQuizPosition(0), [selectionKey]);

  function applyFilters() {
    if (!hasMeaningfulBrowseFilters(draftFilters)) return;
    setAppliedFilters(draftFilters);
    setBrowseRevision(value => value + 1);
    setPdfMessage("");
    setPracticeSummaryError("");
  }

  const activeFilterChips = useMemo(() => {
    const chips: Array<{
      key: string;
      label: string;
      onRemove: () => void;
    }> = [];

    if (searchTerm.trim()) {
      chips.push({
        key: "search",
        label: `Busca: ${searchTerm.trim()}`,
        onRemove: () => setSearchTerm(""),
      });
    }

    selectedInstitutions.forEach((item) => {
      chips.push({
        key: `institution-${item}`,
        label: item,
        onRemove: () =>
          setSelectedInstitutions((prev) =>
            prev.filter((value) => normalizeText(value) !== normalizeText(item))
          ),
      });
    });

    selectedYears.forEach((item) => {
      chips.push({
        key: `year-${item}`,
        label: item,
        onRemove: () =>
          setSelectedYears((prev) =>
            prev.filter((value) => normalizeText(value) !== normalizeText(item))
          ),
      });
    });

    selectedSubjects.forEach((item) => {
      chips.push({
        key: `subject-${item}`,
        label: formatSubjectLabel(item),
        onRemove: () =>
          setSelectedSubjects((prev) =>
            prev.filter((value) => normalizeText(value) !== normalizeText(item))
          ),
      });
    });

    selectedTopics.forEach((item) => {
      chips.push({
        key: `topic-${item}`,
        label: item,
        onRemove: () =>
          setSelectedTopics((prev) =>
            prev.filter((value) => normalizeText(value) !== normalizeText(item))
          ),
      });
    });

    selectedSubtopics.forEach((item) => {
      chips.push({
        key: `subtopic-${item}`,
        label: item,
        onRemove: () =>
          setSelectedSubtopics((prev) =>
            prev.filter((value) => normalizeText(value) !== normalizeText(item))
          ),
      });
    });

    selectedDifficulties.forEach((item) => {
      chips.push({
        key: `difficulty-${item}`,
        label: formatDifficultyLabel(item),
        onRemove: () =>
          setSelectedDifficulties((prev) =>
            prev.filter((value) => normalizeText(value) !== normalizeText(item))
          ),
      });
    });

    if (selectedPracticeStatus !== "all") {
      chips.push({
        key: "practice-status",
        label: `Status: ${formatPracticeStatusLabel(selectedPracticeStatus)}`,
        onRemove: () => setSelectedPracticeStatus("all"),
      });
    }

    return chips;
  }, [
    searchTerm,
    selectedInstitutions,
    selectedYears,
    selectedSubjects,
    selectedTopics,
    selectedSubtopics,
    selectedDifficulties,
    selectedPracticeStatus,
  ]);

  const trpcUtils = trpc.useUtils();

  function clearAllFilters() {
    setAppliedFilters(null);
    setPdfMessage("");
    setPracticeSummaryError("");
    setNotebookDialogOpen(false);
    setSearchTerm("");
    setSelectedInstitutions([]);
    setLinkedExam("");
    setLinkedInterval(undefined);
    setSelectedYears([]);
    setSelectedSubjects([]);
    setSelectedTopics([]);
    setSelectedSubtopics([]);
    setSelectedDifficulties([]);
    setSelectedPracticeStatus("all");
    setVetTopics([]);
    setVetBlock("");
  }

  function clearVetFilterOnly() {
    setVetTopics([]);
    setVetBlock("");
  }

  async function handleExportPdf() {
    if (pdfGenerating || totalFiltered === 0 || !appliedFilters) return;
    const pdfFilters: QuestionPdfFilters = { ...filters, search: filters.search.trim() };
    setPdfGenerating(true);
    setPdfMessage("");
    let pdfStage: "server_search" | "generation" = "server_search";
    try {
      const result = await exportQuestionsForPdf(pdfFilters);
      if (!result.questions.length) {
        setPdfMessage("Nenhuma questão disponível para os filtros e o seu acesso atual.");
        return;
      }
      const summary = buildPdfFilterSummary(pdfFilters);
      pdfStage = "generation";
      const { generateQuestionPdf } = await import("@/lib/questionPdfGenerator");
      const generated = await generateQuestionPdf({ questions: result.questions, filterSummary: summary, correlationId: result.correlationId });
      setPdfMessage(result.truncated
        ? `PDF concluído com ${generated.questions} questões (limite seguro de ${result.limit} por arquivo).`
        : `PDF concluído com ${generated.questions} questões.`);
    } catch (error) {
      setPdfMessage(questionPdfFailureMessage(error, pdfStage));
    } finally {
      setPdfGenerating(false);
    }
  }

  async function refreshPracticeSummary() {
    if (!appliedFilters || !user) return;
    const key = selectionKey;
    const request = ++practiceRequest.current;
    try {
      // Refresh only the aggregate after a recorded answer; never replace the
      // appended quiz with a newly filtered list that could shift its indices.
      const summary = await trpcUtils.client.questions.browse.query({ filters: appliedFilters, page: 1, pageSize: 1 });
      if (latestSelectionKey.current === key && request === practiceRequest.current) {
        setPracticeSummary({ key, stats: summary.stats }); setPracticeSummaryError("");
      }
    } catch {
      if (latestSelectionKey.current === key && request === practiceRequest.current) setPracticeSummaryError("A resposta foi registrada, mas não foi possível atualizar o resumo do histórico.");
    }
  }

  function handleQuestionAnswered() {
    void refreshPracticeSummary();
  }

  return (
    <div className="theme-page min-h-screen bg-slate-50">
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-200/70">
        <div className="container py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/">
              <a className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors shadow-sm">
                <ArrowLeft className="w-4 h-4" />
                Voltar
              </a>
            </Link>

            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 shadow-sm sm:flex">
                <Zap className="w-5 h-5 text-white" />
              </div>

              <div className="min-w-0">
                <h1 className="text-base font-bold leading-tight text-slate-900 sm:text-xl md:text-2xl">
                  Banco de Questões
                </h1>

                <p className="text-xs text-slate-500 truncate">
                  Premium • Questões comentadas
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <Card className="hidden sm:flex items-center gap-3 px-4 py-2.5 border-slate-200 bg-white shadow-sm rounded-xl">
              <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
                <BookMarked className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-xl font-bold text-slate-900 leading-none">
                  {totalFiltered}
                </p>
                <p className="text-xs font-semibold text-blue-700">questões</p>
              </div>
            </Card>
            <HelpMenu className="text-foreground" />
          </div>
        </div>
      </header>

      <main className="container py-8 space-y-7">
        {globalQuery.error && <Card role="alert" className="p-4">Não foi possível atualizar os totais gerais. <Button variant="outline" onClick={() => void globalQuery.refetch()}>Tentar novamente</Button></Card>}
        {appliedFilters && pageQuery.error && <Card role="alert" className="p-4 text-amber-700 dark:text-amber-300">Não foi possível avançar na lista. Suas respostas continuam preservadas. Tente novamente; se a lista mudou, reaplique os filtros. <Button variant="outline" onClick={() => { if (browse.isFetchNextPageError) void browse.fetchNextPage(); else void pageQuery.refetch(); }}>Tentar novamente</Button></Card>}
        {hasPendingFilters && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Há alterações pendentes. Os resultados e ações continuam usando os últimos filtros aplicados até você clicar em Aplicar filtros.</p>}
        {facetsQuery.error && <p role="alert">Não foi possível carregar as opções de filtros. <Button variant="outline" onClick={() => void facetsQuery.refetch()}>Tentar novamente</Button></p>}
        {appliedFilters && practiceSummaryError && <p role="alert">{practiceSummaryError} <Button variant="outline" onClick={() => void refreshPracticeSummary()}>Atualizar resumo</Button></p>}
        {(linkedExam || linkedInterval) && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200">
          <span>Recorte da análise: {linkedExam || "Todas as bancas"}{linkedInterval ? ` · ${linkedInterval.from}–${linkedInterval.to}` : ""}</span>
          <Button variant="outline" onClick={() => { setLinkedExam(""); setLinkedInterval(undefined); }}>Remover recorte</Button>
        </div>}
        {hasVetFilter ? (
          <section>
            <Card className="p-4 md:p-5 border-emerald-200 bg-emerald-50/70 shadow-sm">
              <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center shrink-0">
                    <BrainCircuit className="w-5 h-5 text-emerald-700" />
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1">
                      Filtro vindo do VET
                    </h3>

                    <p className="text-sm text-slate-600 mb-3">
                      Você abriu o banco com uma recomendação estratégica
                      {vetBlock ? ` para o bloco de ${vetBlock}` : ""}.
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {vetTopics.map((topic) => (
                        <span
                          key={topic}
                          className="px-3 py-1 rounded-full border border-emerald-200 bg-white text-emerald-700 text-sm font-semibold"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <Button
                  variant="outline"
                  onClick={clearVetFilterOnly}
                  className="rounded-xl"
                >
                  Remover filtro do VET
                </Button>
              </div>
            </Card>
          </section>
        ) : null}

        <section className="grid xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="space-y-5">
            <div className="grid md:grid-cols-3 gap-4">
              <Card className="p-4 border-slate-200 bg-white shadow-sm rounded-xl">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 flex items-center justify-center">
                    <BookMarked className="w-5 h-5 text-blue-600" />
                  </div>

                  <div>
                    <p className="text-2xl font-bold text-slate-900 leading-tight">
                      {globalQuery.data ? totalQuestions : "—"}
                    </p>

                    <p className="text-sm font-semibold text-slate-800">
                      Total de Questões
                    </p>

                    <p className="text-xs text-slate-500">Disponíveis</p>
                  </div>
                </div>
              </Card>

              <Card className="p-4 border-slate-200 bg-white shadow-sm rounded-xl">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 flex items-center justify-center">
                    <GraduationCap className="w-5 h-5 text-blue-600" />
                  </div>

                  <div>
                    <p className="text-2xl font-bold text-slate-900 leading-tight">
                      {globalQuery.data ? totalSubjects : "—"}
                    </p>

                    <p className="text-sm font-semibold text-slate-800">
                      Disciplinas
                    </p>

                    <p className="text-xs text-slate-500">Cobertas</p>
                  </div>
                </div>
              </Card>

              <Card className="p-4 border-slate-200 bg-white shadow-sm rounded-xl">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center">
                    <BarChart3 className="w-5 h-5 text-slate-600" />
                  </div>

                  <div>
                    <p className="text-2xl font-bold text-slate-900 leading-tight">
                      {globalQuery.data ? totalDifficulties : "—"}
                    </p>

                    <p className="text-sm font-semibold text-slate-800">
                      Dificuldades
                    </p>

                    <p className="text-xs text-slate-500">
                      Fácil, Média, Difícil
                    </p>
                  </div>
                </div>
              </Card>
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <Card className="p-5 bg-white border-slate-200 shadow-sm rounded-xl">
                <h3 className="text-base font-bold text-slate-900 mb-4">
                  Questões por disciplina
                </h3>

                <div className="space-y-3">
                  {subjectStats.length > 0 ? (
                    subjectStats.map((item) => {
                      const percentage =
                        totalQuestions > 0
                          ? Math.round((item.count / totalQuestions) * 100)
                          : 0;

                      return (
                        <div key={item.key}>
                          <div className="flex justify-between items-center mb-1.5">
                            <span className="text-sm font-medium text-slate-700">
                              {item.label}
                            </span>

                            <span className="text-xs text-slate-500">
                              {item.count} ({percentage}%)
                            </span>
                          </div>

                          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-blue-600"
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-sm text-slate-500">
                      Nenhuma disciplina cadastrada ainda.
                    </p>
                  )}
                </div>
              </Card>

              <Card className="p-5 bg-white border-slate-200 shadow-sm rounded-xl">
                <h3 className="text-base font-bold text-slate-900 mb-4">
                  Questões por nível
                </h3>

                <div className="space-y-3">
                  {difficultyStats.length > 0 ? (
                    difficultyStats.map((item) => {
                      const percentage =
                        totalQuestions > 0
                          ? Math.round((item.count / totalQuestions) * 100)
                          : 0;

                      const colorClass =
                        item.key === "facil"
                          ? "bg-emerald-500"
                          : item.key === "medio"
                            ? "bg-amber-500"
                            : item.key === "dificil"
                              ? "bg-rose-500"
                              : "bg-indigo-700";

                      return (
                        <div key={item.key}>
                          <div className="flex justify-between items-center mb-1.5">
                            <span className="text-sm font-medium text-slate-700">
                              {item.label}
                            </span>

                            <span className="text-xs text-slate-500">
                              {item.count} ({percentage}%)
                            </span>
                          </div>

                          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${colorClass}`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-sm text-slate-500">
                      Nenhuma dificuldade cadastrada ainda.
                    </p>
                  )}
                </div>
              </Card>
            </div>

            <Card className="p-4 bg-white border-slate-200 shadow-sm rounded-xl">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between mb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center">
                    <Filter className="w-4 h-4 text-blue-600" />
                  </div>

                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      Filtros
                    </h3>

                    <p className="text-xs text-slate-500">
                      Busque por código, palavra-chave ou refine pela ordem estratégica.
                    </p>
                  </div>
                </div>

                <div className="grid w-full grid-cols-1 gap-3 xl:w-auto xl:shrink-0 xl:grid-cols-[auto_auto] xl:items-center">
                  <div className="flex w-full flex-col gap-2 sm:flex-row xl:w-auto">
                    <Button
                      variant="outline"
                      onClick={() => { setNotebookName(`${filters.subjects[0] || filters.topics[0] || "Questões"} — Lista de exercícios`); setNotebookDialogOpen(true); }}
                      disabled={totalFiltered === 0 || authLoading || !user}
                      className="h-9 shrink-0 rounded-xl px-4 text-sm sm:flex-1 xl:flex-none"
                    >
                      <NotebookPen className="mr-2 h-4 w-4" />Resolver no Caderno
                    </Button>
                    <Button
                      onClick={handleExportPdf}
                      disabled={pdfGenerating || totalFiltered === 0 || authLoading || !user}
                      className="h-9 shrink-0 rounded-lg bg-blue-600 px-4 text-sm hover:bg-blue-700 sm:flex-1 xl:flex-none"
                    >
                      {pdfGenerating ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                      {pdfGenerating ? "Gerando PDF..." : "Exportar PDF"}
                    </Button>
                  </div>
                  <div className="flex w-full justify-end border-t border-slate-100 pt-3 xl:w-auto xl:border-l xl:border-t-0 xl:pl-3 xl:pt-0">
                    <Button className="mr-2 h-9 rounded-xl" onClick={applyFilters} disabled={!hasMeaningfulBrowseFilters(draftFilters) || authLoading}>Aplicar filtros</Button>
                    <Button
                      variant="outline"
                      onClick={clearAllFilters}
                      className="h-9 shrink-0 rounded-xl px-4 text-sm text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                    >
                      Limpar filtros
                    </Button>
                  </div>
                </div>
              </div>

              {pdfMessage ? <p role="status" className="mb-4 text-sm font-medium text-slate-600">{pdfMessage}</p> : null}
              {facetsQuery.isFetching && <p role="status" className="mb-3 text-xs text-slate-500"><LoaderCircle className="mr-1 inline h-3 w-3 animate-spin"/>Carregando opções de filtros…</p>}

              <div className="mb-4">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Buscar questão
                </label>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />

                  <input
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    placeholder="Código, enunciado, banca, conteúdo ou assunto..."
                    className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 py-2.5 text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
              </div>

              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
                <MultiSelectDropdown
                  title="Instituição"
                  index={1}
                  items={availableInstitutions}
                  selected={selectedInstitutions}
                  onToggle={(value) =>
                    setSelectedInstitutions((prev) => toggleValue(prev, value))
                  }
                  placeholder="Todas"
                  emptyMessage="Nenhuma instituição disponível."
                  icon={Building2}
                />

                <MultiSelectDropdown
                  title="Ano"
                  index={2}
                  items={availableYears}
                  selected={selectedYears}
                  onToggle={(value) =>
                    setSelectedYears((prev) => toggleValue(prev, value))
                  }
                  placeholder="Todos"
                  emptyMessage="Nenhum ano disponível."
                  icon={CalendarDays}
                />

                <MultiSelectDropdown
                  title="Disciplina"
                  index={3}
                  items={availableSubjects}
                  selected={selectedSubjects}
                  onToggle={(value) =>
                    setSelectedSubjects((prev) => toggleValue(prev, value))
                  }
                  placeholder="Todas"
                  emptyMessage="Nenhuma disciplina disponível."
                  formatter={formatSubjectLabel}
                  icon={GraduationCap}
                />

                <MultiSelectDropdown
                  title="Conteúdo"
                  index={4}
                  items={availableTopics}
                  selected={selectedTopics}
                  onToggle={(value) =>
                    setSelectedTopics((prev) => toggleValue(prev, value))
                  }
                  placeholder="Todos"
                  emptyMessage="Nenhum conteúdo disponível."
                  icon={FolderOpen}
                />

                <MultiSelectDropdown
                  title="Assunto"
                  index={5}
                  items={availableSubtopics}
                  selected={selectedSubtopics}
                  onToggle={(value) =>
                    setSelectedSubtopics((prev) => toggleValue(prev, value))
                  }
                  placeholder="Todos"
                  emptyMessage="Nenhum assunto disponível."
                  icon={Tags}
                />

                <MultiSelectDropdown
                  title="Dificuldade"
                  index={6}
                  items={availableDifficulties}
                  selected={selectedDifficulties}
                  onToggle={(value) =>
                    setSelectedDifficulties((prev) => toggleValue(prev, value))
                  }
                  placeholder="Todas"
                  emptyMessage="Nenhuma dificuldade disponível."
                  formatter={formatDifficultyLabel}
                  icon={Gauge}
                />

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    <span className="inline-flex items-center gap-2">
                      <ListFilter className="w-4 h-4 text-slate-500" />
                      7. Status da questão
                    </span>
                  </label>

                  <select
                    value={selectedPracticeStatus}
                    onChange={(event) =>
                      setSelectedPracticeStatus(
                        event.target.value as PracticeStatusFilter
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {PRACTICE_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>

                  {!user?.id ? (
                    <p className="mt-1.5 text-[11px] font-medium text-amber-600">
                      Entre na conta para filtrar questões feitas.
                    </p>
                  ) : attemptsLoading ? (
                    <p className="mt-1.5 text-[11px] font-medium text-slate-500">
                      Carregando seu histórico...
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] font-medium text-slate-500">
                      {practiceStats.answered} feitas • {practiceStats.unanswered} não feitas
                    </p>
                  )}
                </div>
              </div>

              {activeFilterChips.length > 0 ? (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="flex items-center gap-2 mb-2">
                    <ListFilter className="w-4 h-4 text-slate-500" />

                    <p className="text-xs font-semibold text-slate-700">
                      Filtros em edição
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {activeFilterChips.map((chip) => (
                      <ActiveFilterChip
                        key={chip.key}
                        label={chip.label}
                        onRemove={chip.onRemove}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </Card>
          </div>

          <Card className="p-5 bg-white border-slate-200 shadow-sm xl:sticky xl:top-24">
            <div className="flex items-center gap-2 mb-5">
              <BookMarked className="w-5 h-5 text-violet-600" />

              <h3 className="text-lg font-bold text-slate-900">
                Resumo dos filtros aplicados
              </h3>
            </div>

            <div className="space-y-3 text-sm text-slate-700 mb-5">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Busca</span>

                <span className="font-semibold text-right">
                  {filters.search.trim() || "—"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Instituição</span>

                <span className="font-semibold text-right">
                  {filters.institutions.length > 0
                    ? filters.institutions.join(", ")
                    : "Todas"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Ano</span>

                <span className="font-semibold text-right">
                  {filters.years.length > 0
                    ? filters.years.join(", ")
                    : "Todos"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Disciplina</span>

                <span className="font-semibold text-right">
                  {filters.subjects.length > 0
                    ? filters.subjects.map(formatSubjectLabel).join(", ")
                    : "Todas"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Conteúdo</span>

                <span className="font-semibold text-right">
                  {filters.topics.length > 0
                    ? filters.topics.join(", ")
                    : "Todos"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Assunto</span>

                <span className="font-semibold text-right">
                  {filters.subtopics.length > 0
                    ? filters.subtopics.join(", ")
                    : "Todos"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Dificuldade</span>

                <span className="font-semibold text-right">
                  {filters.difficulties.length > 0
                    ? filters.difficulties.map(formatDifficultyLabel).join(", ")
                    : "Todas"}
                </span>
              </div>

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Status</span>

                <span className="font-semibold text-right">
                  {formatPracticeStatusLabel(filters.practiceStatus)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 mb-5">
              <p className="text-sm text-slate-500 mb-1">
                Questões encontradas
              </p>

              <p className="text-3xl font-bold text-slate-900">
                {totalFiltered}
              </p>
            </div>

            <div className="rounded-xl bg-blue-50 border border-blue-100 p-4 mb-5">
              <p className="text-sm font-bold text-slate-900 mb-3">
                Seu histórico
              </p>

              {user?.id ? (
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-slate-500">Já feitas</p>
                    <p className="text-xl font-bold text-blue-700">
                      {practiceStats.answered}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Não feitas</p>
                    <p className="text-xl font-bold text-slate-900">
                      {practiceStats.unanswered}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Última certa</p>
                    <p className="text-xl font-bold text-emerald-700">
                      {practiceStats.correct}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Última errada</p>
                    <p className="text-xl font-bold text-rose-700">
                      {practiceStats.wrong}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-600">
                  Entre na conta para ver questões feitas, acertos e erros.
                </p>
              )}
            </div>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-4">
                Questões por dificuldade
              </h4>

              <div className="space-y-4">
                {filteredDifficultyStats.map((item) => {
                  const percentage =
                    totalFiltered > 0
                      ? Math.round(
                          (item.count / totalFiltered) * 100
                        )
                      : 0;

                  return (
                    <div key={item.key}>
                      <div className="flex justify-between items-center mb-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${item.colorClass}`}
                          />

                          <span className="text-sm text-slate-700">
                            {item.label}
                          </span>
                        </div>

                        <span className="text-sm text-slate-500">
                          {item.count} ({percentage}%)
                        </span>
                      </div>

                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${item.colorClass}`}
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>
        </section>

        <section>
          {!appliedFilters ? <Card className="p-10 text-center"><Filter className="mx-auto mb-3 h-8 w-8 text-blue-600"/><h2 className="font-bold">Escolha os filtros para começar</h2><p className="mt-2 text-sm text-slate-600">Selecione ao menos um filtro ou digite uma busca e clique em Aplicar filtros.</p></Card> : filteredQuestions.length > 0 ? (
            <div>
            <p className="text-sm mb-3">{totalFiltered} questões encontradas · filtros aplicados</p>
            <InteractiveQuiz
              enableResolutionWorkspace
              key={selectionKey}
              questions={filteredQuestions}
              totalQuestions={totalFiltered}
              onPositionChange={setQuizPosition}
              onLoadNext={() => browse.fetchNextPage()}
              loadingNext={browse.isFetchingNextPage}
              navigationError={Boolean(browse.error)}
              onQuestionAnswered={handleQuestionAnswered}
              optionFeedbackTheme="question-bank"
            />
            </div>
          ) : pageQuery.isLoading ? <QuestionBankLoadingState /> : !pageQuery.error ? (
            <Card className="p-12 text-center bg-white border-slate-200">
              <p className="text-lg font-semibold text-slate-800 mb-3">
                Nenhuma questão encontrada com os filtros selecionados.
              </p>

              <p className="text-sm text-slate-500 mb-6">
                Ajuste os filtros e clique em Aplicar filtros para buscar novamente.
              </p>

              <Button onClick={clearAllFilters}>Limpar Filtros</Button>
            </Card>
          ) : null}
        </section>
      </main>

      {notebookDialogOpen ? (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="linked-notebook-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="linked-notebook-title" className="text-xl font-bold text-slate-900">Resolver no Caderno</h2>
            <p className="mt-1 text-sm text-slate-500">Crie um arquivo ligado às {Math.min(totalFiltered, 100)} questões desta lista.</p>
            <label className="mt-5 block text-sm font-semibold">Nome<input autoFocus maxLength={80} value={notebookName} onChange={event => setNotebookName(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" /></label>
            <label className="mt-4 block text-sm font-semibold">Papel<select value={notebookPaper} onChange={event => setNotebookPaper(event.target.value as typeof notebookPaper)} className="mt-1 w-full rounded-xl border px-3 py-2"><option value="a5">A5</option><option value="a4">A4</option><option value="a3">A3</option><option value="infinite">Folha infinita</option></select></label>
            {notebookError && <p role="alert" className="mt-3 text-sm text-red-600">{notebookError}</p>}
            <div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={() => setNotebookDialogOpen(false)}>Cancelar</Button><Button onClick={() => void handleCreateLinkedNotebook()} disabled={!notebookName.trim() || notebookLoading || createNotebook.isPending}>{notebookLoading || createNotebook.isPending ? "Criando..." : "Criar caderno"}</Button></div>
          </div>
        </div>
      ) : null}

      <footer className="bg-slate-900 text-slate-300 py-12 mt-20">
        <div className="container text-center">
          <p className="mb-4">
            © 2026 Domine Exatas. Banco de Questões Premium.
          </p>

          <p className="text-sm text-slate-500">
            Questões comentadas, análise de desempenho e simulados estratégicos.
          </p>
        </div>
      </footer>
    </div>
  );
}
