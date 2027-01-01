import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  Link2,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  AGENT_TOOL_DEFINITIONS,
  buildAgentManifest,
  STROFA_AGENT_API_VERSION,
  STROFA_AGENT_PROTOCOL,
} from '../agent/toolDefinitions';
import { AGENT_DOWNLOADABLE_DOCS } from '../agent/agentDocsBundle';
import { triggerBlobDownload } from '../utils/pdfExporter';
import {
  copyDeepLinkToClipboard,
  formatHelpSectionHash,
  getHelpSectionDomId,
  setUrlHashSilently,
} from '../utils/deepLinks';

const CATEGORY_LABELS: Record<string, string> = {
  read: 'Чтение и проверка',
  edit: 'Правка (через Undo/Redo)',
  navigate: 'Навигация',
  export: 'Экспорт и печать',
};

interface AgentApiHelpSectionProps {
  isHighlighted?: boolean;
  onNavigateAnchor?: (sectionId: 'agent-api') => void;
}

export const AgentApiHelpSection: React.FC<AgentApiHelpSectionProps> = ({
  isHighlighted = false,
  onNavigateAnchor,
}) => {
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const groupedTools = (['read', 'edit', 'navigate', 'export'] as const).map((cat) => ({
    category: cat,
    label: CATEGORY_LABELS[cat],
    tools: AGENT_TOOL_DEFINITIONS.filter((t) => t.category === cat),
  }));

  const handleCopySchema = async () => {
    const json = JSON.stringify(buildAgentManifest(), null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setCopiedSchema(true);
      window.setTimeout(() => setCopiedSchema(false), 2200);
    } catch {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      triggerBlobDownload(blob, 'agent-tools.json');
      setDownloadNotice('Буфер обмена недоступен — файл agent-tools.json сохранён.');
      window.setTimeout(() => setDownloadNotice(null), 3200);
    }
  };

  const handleDownloadDoc = (docId: string) => {
    const doc = AGENT_DOWNLOADABLE_DOCS.find((d) => d.id === docId);
    if (!doc) return;
    const blob = new Blob([doc.getContent()], { type: doc.mimeType });
    triggerBlobDownload(blob, doc.filename);
    setDownloadNotice(`Скачан файл ${doc.filename}.`);
    window.setTimeout(() => setDownloadNotice(null), 2800);
  };

  const sectionHash = formatHelpSectionHash('agent-api');

  const handleCopyAnchor = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setUrlHashSilently(sectionHash);
    if (onNavigateAnchor) onNavigateAnchor('agent-api');
    const url = await copyDeepLinkToClipboard(sectionHash);
    setCopiedLink(true);
    setDownloadNotice(
      url ? `Ссылка на раздел скопирована: ${sectionHash}` : `Адрес раздела обновлён: ${sectionHash}`
    );
    window.setTimeout(() => setCopiedLink(false), 2000);
    window.setTimeout(() => setDownloadNotice(null), 2800);
  };

  return (
    <section
      id={getHelpSectionDomId('agent-api')}
      className={`scroll-mt-16 lg:scroll-mt-6 -mx-2 px-2 sm:-mx-3 sm:px-3 pt-8 pb-8 border-t border-[#E3DFD4] dark:border-[#202028] space-y-6 rounded-xl transition-all duration-500 ${
        isHighlighted
          ? 'bg-[#C85A32]/[0.045] dark:bg-[#C85A32]/[0.09] ring-1 ring-[#C85A32]/40'
          : ''
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-mono-tabular font-semibold text-[#C85A32] dark:text-[#F08860]">
            <Terminal className="w-3.5 h-3.5 shrink-0" />
            <span>
              {STROFA_AGENT_PROTOCOL} · v{STROFA_AGENT_API_VERSION}
            </span>
          </div>
          <h2 className="group font-editorial text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2 flex-wrap">
            <span>API, WebMCP и скилы для внешних ИИ-агентов</span>
            <a
              href={sectionHash}
              onClick={(e) => void handleCopyAnchor(e)}
              title={`Скопировать ссылку на этот раздел (${sectionHash})`}
              aria-label={`Скопировать ссылку на раздел API для агентов (${sectionHash})`}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#8A857A] dark:text-[#787886] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-[#C85A32]/10 focus:opacity-100 opacity-75 sm:opacity-45 sm:group-hover:opacity-100 transition-all shrink-0"
            >
              {copiedLink ? <Check className="w-4 h-4 text-[#2E7D6B]" /> : <Link2 className="w-4 h-4" />}
            </a>
          </h2>
          <p className="text-sm text-[#5C5952] dark:text-[#9E9EAB] leading-relaxed">
            Интерфейс «Строфы» создан в первую очередь для человека, а для автоматизации
            и внешних браузерных агентов предусмотрен единый типизированный слой из{' '}
            {AGENT_TOOL_DEFINITIONS.length} команд — без захламления редактора.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleCopySchema()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#D4D0C4] dark:border-[#2E2E38] bg-[#FAF9F6] dark:bg-[#15151B] hover:border-[#C85A32] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedSchema ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#2E7D6B]" />
              <span>JSON Schema скопирована</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Скопировать JSON Schema</span>
            </>
          )}
        </button>
      </div>

      {downloadNotice && (
        <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2E7D6B]/30 bg-[#2E7D6B]/10 text-xs text-[#206656] dark:text-[#6AD0B8]">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{downloadNotice}</span>
        </div>
      )}

      {/* Connectors overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="min-w-0 overflow-hidden p-4 rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] space-y-1.5">
          <div className="text-xs font-semibold text-[#171717] dark:text-[#F0F0F5]">
            WebMCP (W3C Draft)
          </div>
          <p className="text-xs text-[#5C5952] dark:text-[#9A9AA8] leading-relaxed">
            Регистрация команд через{' '}
            <code className="font-mono-tabular text-[11px] inline-block">document.modelContext</code>{' '}
            (<code className="font-mono-tabular text-[11px]">registerTool</code> +{' '}
            <code className="font-mono-tabular text-[11px]">AbortSignal</code>), fallback на{' '}
            <code className="font-mono-tabular text-[11px] inline-block">navigator.modelContext</code>.
          </p>
        </div>

        <div className="min-w-0 overflow-hidden p-4 rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] space-y-1.5">
          <div className="text-xs font-semibold text-[#171717] dark:text-[#F0F0F5]">
            Прямой JS-коннектор
          </div>
          <p className="text-xs text-[#5C5952] dark:text-[#9A9AA8] leading-relaxed">
            Объект <code className="font-mono-tabular text-[11px]">window.strofa</code> для
            Playwright, расширений и скриптов:{' '}
            <code className="font-mono-tabular text-[11px]">listTools()</code>,{' '}
            <code className="font-mono-tabular text-[11px]">getState()</code>,{' '}
            <code className="font-mono-tabular text-[11px]">call(name, args)</code>,{' '}
            <code className="font-mono-tabular text-[11px]">subscribe()</code>.
          </p>
        </div>

        <div className="min-w-0 overflow-hidden p-4 rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] space-y-1.5">
          <div className="text-xs font-semibold text-[#171717] dark:text-[#F0F0F5]">
            postMessage и Discovery
          </div>
          <p className="text-xs text-[#5C5952] dark:text-[#9A9AA8] leading-relaxed">
            JSON-RPC мост <code className="font-mono-tabular text-[11px]">{STROFA_AGENT_PROTOCOL}</code>{' '}
            принимает только same-origin. Открыты{' '}
            <code className="font-mono-tabular text-[11px] inline-block">/agent-tools.json</code>,{' '}
            <code className="font-mono-tabular text-[11px]">/llms.txt</code> и полный справочник{' '}
            <code className="font-mono-tabular text-[11px]">/llms-full.txt</code>; в{' '}
            <code className="font-mono-tabular text-[11px]">export_file</code> добавлен{' '}
            <code className="font-mono-tabular text-[11px]">printWhiteBackground</code>, а в{' '}
            <code className="font-mono-tabular text-[11px]">get_project_summary</code> —{' '}
            <code className="font-mono-tabular text-[11px]">paperTint</code> и{' '}
            <code className="font-mono-tabular text-[11px]">defaultFont</code>.
          </p>
        </div>
      </div>

      {/* Non-connector browser / DOM agent support */}
      <div className="p-4 rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] space-y-1.5">
        <div className="text-xs font-semibold text-[#171717] dark:text-[#F0F0F5]">
          Для браузерных и DOM-агентов без WebMCP и коннекторов
        </div>
        <p className="text-xs text-[#5C5952] dark:text-[#9A9AA8] leading-relaxed">
          Если агент не видит <code className="font-mono-tabular text-[11px]">window.strofa</code>{' '}
          или WebMCP, ему доступны стандартные ориентиры страницы: семантический{' '}
          <code className="font-mono-tabular text-[11px]">&lt;main id=&quot;main-content&quot;&gt;</code>,{' '}
          подписанные <code className="font-mono-tabular text-[11px]">aria-label</code>,{' '}
          прямые <code className="font-mono-tabular text-[11px]">#hash</code>-маршруты (
          <code className="font-mono-tabular text-[11px]">#manuscript</code>,{' '}
          <code className="font-mono-tabular text-[11px]">#editor</code>,{' '}
          <code className="font-mono-tabular text-[11px]">#imposition</code>,{' '}
          <code className="font-mono-tabular text-[11px]">#preview3d</code>,{' '}
          <code className="font-mono-tabular text-[11px]">#projects</code>,{' '}
          <code className="font-mono-tabular text-[11px]">#help</code>),{' '}
          <code className="font-mono-tabular text-[11px]">JSON-LD WebApplication v{STROFA_AGENT_API_VERSION}</code>,{' '}
          <code className="font-mono-tabular text-[11px]">&lt;link rel=&quot;alternate&quot;&gt;</code>{' '}
          и блок <code className="font-mono-tabular text-[11px]">&lt;noscript&gt;</code> с картой
          разделов и ссылками на все 3 <code className="font-mono-tabular text-[11px]">SKILL.md</code>.
        </p>
      </div>

      {/* Safety guarantees */}
      <div className="p-4 rounded-xl border border-[#DDD9CE] dark:border-[#272732] bg-[#EFECE3] dark:bg-[#15151C] flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-[#2E7D6B] dark:text-[#66C7AF] shrink-0 mt-0.5" />
        <p className="text-xs text-[#3A3731] dark:text-[#C8C8D2] leading-relaxed">
          <strong className="font-semibold text-[#171717] dark:text-[#F0F0F5]">
            Границы безопасности:
          </strong>{' '}
          никакого <code className="font-mono-tabular text-[11px]">eval</code> и открытого{' '}
          <code className="font-mono-tabular text-[11px]">postMessage(&apos;*&apos;)</code>; каждый
          вызов проходит строгую проверку типов и диапазонов JSON Schema, все правки сборника идут
          через историю Undo/Redo с учётом ролей соавторов
          (<code className="font-mono-tabular text-[11px]">READ_ONLY</code> /{' '}
          <code className="font-mono-tabular text-[11px]">FORBIDDEN_ROLE</code>), а вход/выход,
          удаление облачных проектов, изменение ролей и управление белым списком администратора
          (<code className="font-mono-tabular text-[11px]">admins</code> /{' '}
          <code className="font-mono-tabular text-[11px]">appConfig/access</code> /{' '}
          <code className="font-mono-tabular text-[11px]">allowedCreators</code>) намеренно
          исключены из API.
        </p>
      </div>

      {/* Downloadable AAIF / agentskills.io files (work offline in standalone HTML too) */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#6B6760] dark:text-[#9696A4]">
          <FileJson className="w-3.5 h-3.5 text-[#C85A32]" />
          <span>Файлы стандартов AAIF (AGENTS.md, SKILL.md, JSON Schema) — работают и офлайн</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {AGENT_DOWNLOADABLE_DOCS.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => handleDownloadDoc(doc.id)}
              className="text-left p-3.5 rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] hover:border-[#C85A32] transition-colors flex flex-col gap-1 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#171717] dark:text-[#EFEFF4]">
                  {doc.label}
                </span>
                <Download className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
              </div>
              <span className="text-[11px] text-[#5C5952] dark:text-[#9A9AA8] leading-snug">
                {doc.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Compact Tool Catalog */}
      <div className="rounded-xl border border-[#DDD9CE] dark:border-[#24242E] bg-[#FAF9F6] dark:bg-[#131318] divide-y divide-[#ECE8DE] dark:divide-[#1E1E26] overflow-hidden">
        {groupedTools.map((group) => (
          <div key={group.category} className="p-4 space-y-2">
            <div className="text-xs font-semibold text-[#6B6760] dark:text-[#9696A4]">
              {group.label} ({group.tools.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.tools.map((tool) => (
                <span
                  key={tool.name}
                  title={tool.description}
                  className="inline-block px-2 py-0.5 rounded border border-[#D4D0C4] dark:border-[#2E2E3A] bg-[#F1EFE8] dark:bg-[#1B1B24] font-mono-tabular text-[11px] text-[#2A2824] dark:text-[#DADAE4]"
                >
                  {tool.name}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
