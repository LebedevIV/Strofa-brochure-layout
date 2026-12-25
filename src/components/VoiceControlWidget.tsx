import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Send, Sparkles, X } from 'lucide-react';
import type { AiStatusResponse } from '../services/aiClient';
import {
  isSpeechRecognitionSupported,
  parseLocalVoiceCommand,
  type LocalVoiceCommand,
} from '../utils/voiceCommands';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface VoiceControlWidgetProps {
  aiStatus: AiStatusResponse;
  onExecuteLocal: (cmd: LocalVoiceCommand) => string;
  onExecuteFreeform: (transcript: string) => Promise<string>;
}

const QUICK_PHRASES = [
  'Вставь разрыв',
  'Убери разрыв',
  'AI-разбивка',
  'Редактор',
  'Спуск полос',
  'Экспорт PDF',
];

export const VoiceControlWidget: React.FC<VoiceControlWidgetProps> = ({
  aiStatus,
  onExecuteLocal,
  onExecuteFreeform,
}) => {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [inputText, setInputText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [lastFeedback, setLastFeedback] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speechSupported = isSpeechRecognitionSupported();

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore stop error if already stopped
      }
    }
    setListening(false);
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore teardown errors
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopListening();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open, stopListening]);

  const runCommand = useCallback(
    async (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      setInputText('');
      setInterimText('');

      const localCmd = parseLocalVoiceCommand(cleaned);
      if (localCmd.kind !== 'unknown') {
        if (localCmd.kind === 'ai_split' && !aiStatus.available) {
          setLastFeedback({
            text:
              aiStatus.mode === 'standalone'
                ? 'Умная AI-разбивка доступна только в серверной веб-версии.'
                : 'Серверный Gemini не настроен (GEMINI_API_KEY).',
            isError: true,
          });
          return;
        }
        const msg = onExecuteLocal(localCmd);
        setLastFeedback({ text: msg });
        return;
      }

      if (!aiStatus.available) {
        setLastFeedback({
          text:
            aiStatus.mode === 'standalone'
              ? 'Свободные AI-команды доступны только в серверной веб-версии. Здесь работают локальные команды: «разрыв», «убери разрыв», «отмени», «редактор», «спуск», «экспорт PDF».'
              : 'Команда не распознана локально (серверный Gemini не настроен). Попробуйте: «разрыв», «убери разрыв», «редактор», «спуск», «страница 5», «экспорт PDF».',
          isError: true,
        });
        return;
      }

      setProcessing(true);
      try {
        const msg = await onExecuteFreeform(cleaned);
        setLastFeedback({ text: msg });
      } catch (err) {
        setLastFeedback({
          text: err instanceof Error ? err.message : 'Ошибка выполнения команды.',
          isError: true,
        });
      } finally {
        setProcessing(false);
      }
    },
    [aiStatus, onExecuteFreeform, onExecuteLocal]
  );

  const startListening = useCallback(() => {
    if (!speechSupported) {
      setOpen(true);
      setLastFeedback({
        text: 'Браузер не поддерживает голосовой ввод — можно ввести команду текстом ниже.',
        isError: true,
      });
      return;
    }

    const anyWin = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = anyWin.SpeechRecognition || anyWin.webkitSpeechRecognition;
    if (!Ctor) return;

    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore
    }

    const rec = new Ctor();
    rec.lang = 'ru-RU';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
      setOpen(true);
      setInterimText('');
      setLastFeedback({ text: 'Слушаю…' });
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        const t = r?.[0]?.transcript || '';
        if (r?.isFinal) finalChunk += t;
        else interim += t;
      }
      if (interim) setInterimText(interim.trim());
      if (finalChunk.trim()) {
        setInterimText(finalChunk.trim());
        void runCommand(finalChunk);
      }
    };

    rec.onerror = (ev) => {
      setListening(false);
      const code = ev?.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setLastFeedback({
          text: 'Доступ к микрофону запрещён. Разрешите микрофон в настройках браузера или введите команду текстом.',
          isError: true,
        });
      } else if (code === 'no-speech') {
        setLastFeedback({ text: 'Речь не обнаружена. Попробуйте ещё раз.' });
      } else if (code !== 'aborted') {
        setLastFeedback({
          text: 'Не удалось распознать речь. Можно ввести команду текстом ниже.',
          isError: true,
        });
      }
    };

    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
      setLastFeedback({
        text: 'Не удалось запустить микрофон. Попробуйте ввести команду текстом.',
        isError: true,
      });
    }
  }, [runCommand, speechSupported]);

  const handleToggleButton = () => {
    if (listening) {
      stopListening();
      return;
    }
    setOpen((v) => !v);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runCommand(inputText);
  };

  return (
    <div ref={panelRef} className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggleButton}
        aria-expanded={open}
        aria-label="Голосовое управление и быстрые команды"
        title={
          listening
            ? 'Остановить запись голоса'
            : aiStatus.available
              ? 'Голосовое управление (локально + Gemini)'
              : 'Голосовое управление (локальные команды)'
        }
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          listening
            ? 'border-[#C85A32] bg-[#C85A32] text-white'
            : open
              ? 'border-[#C85A32]/60 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74]'
              : 'border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white'
        }`}
      >
        {processing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : listening ? (
          <Mic className="w-3.5 h-3.5 animate-pulse" />
        ) : (
          <Mic className="w-3.5 h-3.5 text-[#C85A32]" />
        )}
        <span className="hidden lg:inline">Голос</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Панель голосового управления"
          className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-[6.25rem] sm:top-full sm:mt-2 sm:w-80 z-50 rounded-xl border border-[#DDD9CE] dark:border-[#2E2E3A] bg-[#FAF9F6] dark:bg-[#14141B] shadow-2xl p-3 space-y-2.5 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {aiStatus.available ? (
                <Sparkles className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
              )}
              <span className="font-medium text-[#171717] dark:text-[#EDEDEA] truncate">
                {aiStatus.available ? 'Голос + Gemini' : 'Голосовые команды'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                stopListening();
                setOpen(false);
              }}
              aria-label="Закрыть панель голосового управления"
              className="p-1 rounded-md text-[#6B6760] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => (listening ? stopListening() : startListening())}
            disabled={processing}
            className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              listening
                ? 'bg-[#C85A32] text-white hover:bg-[#B24B26]'
                : 'border border-[#C85A32]/50 bg-[#C85A32]/10 text-[#A63F1E] dark:text-[#F49A74] hover:bg-[#C85A32]/18'
            }`}
          >
            {listening ? (
              <>
                <MicOff className="w-4 h-4" />
                <span>Остановить запись</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>{speechSupported ? 'Сказать команду' : 'Микрофон недоступен'}</span>
              </>
            )}
          </button>

          {interimText && (
            <p className="px-2.5 py-1.5 rounded-lg bg-black/5 dark:bg-white/5 text-[#4A4741] dark:text-[#C5C5CE] italic">
              «{interimText}»
            </p>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                aiStatus.available
                  ? 'Или команда: «формат А7», «разбей стихи»…'
                  : 'Или команда: «разрыв», «редактор», «PDF»…'
              }
              aria-label="Текстовая команда для голосового управления"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#DDD9CE] dark:border-[#2A2A33] bg-white dark:bg-[#191922] text-[#171717] dark:text-[#EDEDEA] focus:outline-none focus:border-[#C85A32]"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || processing}
              aria-label="Выполнить команду"
              className="p-1.5 rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] disabled:opacity-40 cursor-pointer"
            >
              {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_PHRASES.filter((p) => p !== 'AI-разбивка' || aiStatus.available).map((phrase) => (
              <button
                key={phrase}
                type="button"
                disabled={processing}
                onClick={() => void runCommand(phrase)}
                className="px-2 py-1 rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[11px] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors cursor-pointer disabled:opacity-45"
              >
                {phrase}
              </button>
            ))}
          </div>

          {lastFeedback && (
            <p
              className={`text-[11px] leading-snug ${
                lastFeedback.isError
                  ? 'text-[#B24B26] dark:text-[#F49A74]'
                  : 'text-[#2E7D6B] dark:text-[#66C7AF]'
              }`}
            >
              {lastFeedback.text}
            </p>
          )}

          {!aiStatus.available && (
            <p className="text-[10.5px] leading-snug text-[#6B6760] dark:text-[#8E8E9A] border-t border-[#E5E2D8] dark:border-[#24242E] pt-2">
              {aiStatus.mode === 'standalone'
                ? 'В автономной HTML-копии работают локальные команды без ключа; свободные команды через Gemini доступны в серверной веб-версии.'
                : 'Локальные команды работают без ключа. Чтобы включить свободные команды и AI-разбивку, задайте GEMINI_API_KEY в настройках сервера.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
