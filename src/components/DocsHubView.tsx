import { useEffect, useState, type ReactNode } from 'react';
import { BookOpen, FileCode2 } from 'lucide-react';
import type { ApiEnvelope, DocEntry } from '../shared/types';

function formatInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[#11222B]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#EEF3F6] text-[#06586D] font-mono text-[12px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderMarkdown(raw: string): ReactNode[] {
  const output: ReactNode[] = [];
  const sections = raw.split(/```[a-z]*\n([\s\S]*?)```/g);

  sections.forEach((section, sIdx) => {
    if (sIdx % 2 === 1) {
      output.push(
        <pre
          key={`code-${sIdx}`}
          className="bg-[#11222B] text-[#DCEEF2] text-xs font-mono p-4 rounded-xl overflow-x-auto leading-relaxed my-4"
        >
          <code>{section.trim()}</code>
        </pre>
      );
      return;
    }

    const lines = section.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i] ?? '';
      const trimmed = line.trim();

      if (trimmed.startsWith('|')) {
        const tableLines: string[] = [];
        while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
          tableLines.push((lines[i] ?? '').trim());
          i += 1;
        }
        const rows = tableLines
          .filter((r) => !/^\|[\s\-:|]+\|$/.test(r))
          .map((r) =>
            r
              .slice(1, r.endsWith('|') ? -1 : undefined)
              .split('|')
              .map((cell) => cell.trim())
          );
        const header = rows[0] ?? [];
        const body = rows.slice(1);
        output.push(
          <div
            key={`tbl-${sIdx}-${i}`}
            className="my-4 overflow-x-auto rounded-xl border border-[#E4EBF0]"
          >
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#F4F8FA] text-[#11222B]">
                <tr>
                  {header.map((h, hi) => (
                    <th key={hi} className="px-3.5 py-2.5 font-semibold border-b border-[#E4EBF0]">
                      {formatInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F6]">
                {body.map((row, ri) => (
                  <tr key={ri} className="align-top">
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3.5 py-2.5 text-[#384B56] leading-relaxed">
                        {formatInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      if (line.startsWith('# ')) {
        output.push(
          <h1 key={`h1-${sIdx}-${i}`} className="text-2xl font-bold text-[#11222B] mt-2 mb-4">
            {line.slice(2)}
          </h1>
        );
      } else if (line.startsWith('## ')) {
        output.push(
          <h2
            key={`h2-${sIdx}-${i}`}
            className="text-lg font-bold text-[#06718B] mt-6 mb-2 pb-1.5 border-b border-[#E4EBF0]"
          >
            {line.slice(3)}
          </h2>
        );
      } else if (line.startsWith('### ')) {
        output.push(
          <h3 key={`h3-${sIdx}-${i}`} className="text-sm font-bold text-[#11222B] mt-4 mb-1.5">
            {formatInline(line.slice(4))}
          </h3>
        );
      } else if (trimmed.startsWith('> ')) {
        output.push(
          <div
            key={`qt-${sIdx}-${i}`}
            className="my-3 px-4 py-3 rounded-xl bg-[#E6F4F7] border border-[#CFE7ED] text-xs text-[#0A4E5F] leading-relaxed"
          >
            {formatInline(trimmed.slice(2))}
          </div>
        );
      } else if (line.startsWith('- ')) {
        output.push(
          <li
            key={`li-${sIdx}-${i}`}
            className="text-sm text-[#384B56] ml-5 list-disc leading-relaxed my-1"
          >
            {formatInline(line.slice(2))}
          </li>
        );
      } else if (!trimmed) {
        output.push(<div key={`sp-${sIdx}-${i}`} className="h-2" />);
      } else {
        output.push(
          <p key={`p-${sIdx}-${i}`} className="text-sm text-[#384B56] leading-relaxed">
            {formatInline(line)}
          </p>
        );
      }
      i += 1;
    }
  });

  return output;
}

export function DocsHubView() {
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/v1/docs');
        const json = (await res.json()) as ApiEnvelope<DocEntry[]>;
        if (json.success && json.data) {
          setDocs(json.data);
          setActiveId(json.data[0]?.id ?? '');
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const activeDoc = docs.find((d) => d.id === activeId) ?? docs[0];

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 grid lg:grid-cols-[270px_minmax(0,1fr)] gap-6 items-start">
      <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-4 lg:sticky lg:top-20 min-w-0">
        <div>
          <h2 className="text-sm font-bold text-[#11222B]">Engineering Documentation</h2>
          <p className="text-xs text-[#5A6D78] mt-0.5">
            Cloudflare Edge + Singapore VPS (PG18/19)
          </p>
        </div>

        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-[#7B8E99] px-2 pb-1">
            Phase 1 Specifications
          </div>
          {docs
            .filter((d) => d.category === 'spec')
            .map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setActiveId(doc.id)}
                className={`w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-lg transition-colors ${
                  activeDoc?.id === doc.id
                    ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                    : 'text-[#425560] hover:bg-[#F4F6F8]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{doc.filename.replace('.md', '')}</span>
              </button>
            ))}
        </div>

        <div className="space-y-1 pt-2 border-t border-[#EEF3F6]">
          <div className="text-[11px] font-semibold text-[#7B8E99] px-2 pb-1">
            VPS Infra &amp; Scripts
          </div>
          {docs
            .filter((d) => d.category === 'infra')
            .map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setActiveId(doc.id)}
                className={`w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-lg transition-colors ${
                  activeDoc?.id === doc.id
                    ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                    : 'text-[#425560] hover:bg-[#F4F6F8]'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{doc.filename}</span>
              </button>
            ))}
        </div>
      </aside>

      <article className="bg-white rounded-2xl border border-[#E4EBF0] p-6 md:p-8 min-h-[520px] min-w-0 overflow-hidden break-words">
        {loading ? (
          <div className="text-sm text-[#5A6D78]">Loading engineering documentation...</div>
        ) : activeDoc ? (
          <div className="min-w-0">{renderMarkdown(activeDoc.content)}</div>
        ) : (
          <div className="text-sm text-[#5A6D78]">Select a document from the left panel.</div>
        )}
      </article>
    </div>
  );
}
