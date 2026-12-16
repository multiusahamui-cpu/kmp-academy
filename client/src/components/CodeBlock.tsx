import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { codeLang } from '@shared/studio-code';
import { useT } from '../i18n';

/** Blok kode di materi teks: monospace, label bahasa, dan tombol Salin. */
export const CodeBlock: React.FC<{ lang: string; body: string }> = ({ lang, body }) => {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
    } catch {
      // Cadangan untuk peramban yang menolak clipboard API (mis. bukan HTTPS).
      const ta = document.createElement('textarea');
      ta.value = body; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div dir="ltr" className="overflow-hidden rounded-lg border border-gray-700 bg-gray-950">
      <div className="flex items-center justify-between border-b border-gray-800 px-3 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{codeLang(lang).label}</span>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-gray-300 hover:bg-gray-800">
          {copied ? <><Check size={12} className="text-green-400" /> {t('learn.copied')}</> : <><Copy size={12} /> {t('learn.copy')}</>}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[13px] leading-relaxed text-gray-100"><code>{body}</code></pre>
    </div>
  );
};

export default CodeBlock;
