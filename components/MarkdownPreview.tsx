import React, { useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { ArrowRightLeft, Code2, Eye, Upload } from 'lucide-react';

interface MarkdownPreviewProps {
  markdown: string;
  onChangeMarkdown: (nextMd: string) => void;
  onConvertToSteps: (md: string) => void;
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  markdown,
  onChangeMarkdown,
  onConvertToSteps,
}) => {
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onChangeMarkdown(text);
    setView('edit');
    e.target.value = '';
  };

  return (
    <div className="flex h-full flex-col rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <span className="text-xs font-semibold text-slate-700">
          script/naskah_tutorial.md
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Impor file .md dari komputer"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3 w-3" />
            Impor .md
          </button>

          <button
            type="button"
            onClick={() => onConvertToSteps(markdown)}
            title="Konversi naskah .md ini ke Editor Langkah per step"
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
          >
            <ArrowRightLeft className="h-3 w-3" />
            Convert ke Editor Langkah
          </button>

          <div className="flex rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setView('edit')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium ${
                view === 'edit'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> Raw .md
            </button>
            <button
              type="button"
              onClick={() => setView('preview')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium ${
                view === 'preview'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="h-3.5 w-3.5" /> Preview
            </button>
          </div>
        </div>
      </div>

      {view === 'edit' ? (
        <textarea
          value={markdown}
          onChange={(e) => onChangeMarkdown(e.target.value)}
          spellCheck={false}
          placeholder="Tempel atau tulis naskah .md di sini (format ### Langkah 1 atau daftar 1. ...), lalu klik 'Convert ke Editor Langkah'"
          className="min-h-[380px] flex-1 resize-none p-3.5 font-mono text-xs leading-relaxed text-slate-800 focus:outline-none"
        />
      ) : (
        <div className="prose prose-sm max-w-none flex-1 overflow-y-auto p-4 text-slate-800">
          <Markdown>{markdown}</Markdown>
        </div>
      )}
    </div>
  );
};
