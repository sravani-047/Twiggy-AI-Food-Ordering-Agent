import { useEffect, useRef, useState } from 'react';
import { Download, Play, RotateCcw, Upload, Wrench } from 'lucide-react';
import type { DatasetInfo, IntentCase, McpToolDefinition } from '../shared/types';

interface DatasetAndApiViewProps {
  dataset: DatasetInfo | null;
  onDatasetUpdated: (info: DatasetInfo) => void;
  onRunIntentInGenie: (utterance: string) => void;
  userId: string;
  onCartChanged: () => void;
}

export function DatasetAndApiView({
  dataset,
  onDatasetUpdated,
  onRunIntentInGenie,
  userId,
  onCartChanged,
}: DatasetAndApiViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [intents, setIntents] = useState<IntentCase[]>([]);
  const [mcpTools, setMcpTools] = useState<McpToolDefinition[]>([]);
  const [selectedTool, setSelectedTool] = useState<string>('search_dishes');
  const [toolArgsText, setToolArgsText] = useState<string>(
    JSON.stringify({ city: 'Mumbai', is_jain: true, max_price: 250, exclude_allergens: ['nuts'] }, null, 2)
  );
  const [toolRunning, setToolRunning] = useState(false);
  const [toolOutput, setToolOutput] = useState<{ durationMs: number; isError: boolean; data: unknown } | null>(null);

  useEffect(() => {
    fetch('/api/intents')
      .then((r) => r.json())
      .then((d) => setIntents(d.intents ?? []))
      .catch(() => {});

    fetch('/api/mcp/tools')
      .then((r) => r.json())
      .then((d) => setMcpTools(d.tools ?? []))
      .catch(() => {});
  }, [dataset?.importedAt]);

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const form = new FormData();
      Array.from(fileList).forEach((f) => form.append('files', f));
      const res = await fetch('/api/dataset/import', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        setImportMsg({ type: 'error', text: data.error || 'Import failed.' });
        return;
      }
      onDatasetUpdated(data.dataset);
      onCartChanged();
      setImportMsg({
        type: 'ok',
        text: `Imported ${data.dataset.restaurantCount} restaurants, ${data.dataset.dishCount} dishes, and ${data.dataset.intentCount} intents.`,
      });
    } catch (err) {
      setImportMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReset = async () => {
    setImporting(true);
    setImportMsg(null);
    try {
      const res = await fetch('/api/dataset/reset', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        onDatasetUpdated(data.dataset);
        onCartChanged();
        setImportMsg({ type: 'ok', text: 'Restored built-in sample preview dataset.' });
      }
    } finally {
      setImporting(false);
    }
  };

  const handleSelectTool = (name: string) => {
    setSelectedTool(name);
    setToolOutput(null);
    const defaults: Record<string, Record<string, unknown>> = {
      search_restaurants: { city: 'Bengaluru', open_now: true, pure_veg: true },
      get_restaurant_details: { restaurant_id: 'R001' },
      check_restaurant_status: { restaurant_id: 'R001' },
      search_dishes: { city: 'Mumbai', is_jain: true, max_price: 250, exclude_allergens: ['nuts'] },
      get_dish_details: { dish_id: 'D0001' },
      get_cart: { user_id: userId },
      add_to_cart: { user_id: userId, dish_id: 'D0019', quantity: 1 },
      update_cart_item: { user_id: userId, dish_id: 'D0019', quantity: 2 },
      remove_from_cart: { user_id: userId, dish_id: 'D0019' },
      clear_cart: { user_id: userId },
      list_orders: { user_id: userId },
    };
    setToolArgsText(JSON.stringify(defaults[name] ?? {}, null, 2));
  };

  const runMcpTool = async () => {
    setToolRunning(true);
    setToolOutput(null);
    try {
      const args = JSON.parse(toolArgsText || '{}') as Record<string, unknown>;
      const res = await fetch('/api/mcp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolName: selectedTool, args, userId }),
      });
      const data = await res.json();
      setToolOutput({
        durationMs: data.durationMs ?? 0,
        isError: Boolean(data.isError),
        data: data.data ?? data,
      });
      if (['add_to_cart', 'update_cart_item', 'remove_from_cart', 'clear_cart', 'place_order'].includes(selectedTool)) {
        onCartChanged();
      }
    } catch (err) {
      setToolOutput({
        durationMs: 0,
        isError: true,
        data: { error: err instanceof Error ? err.message : 'Invalid JSON arguments' },
      });
    } finally {
      setToolRunning(false);
    }
  };

  const activeToolDef = mcpTools.find((t) => t.name === selectedTool);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#1C1917] tracking-tight">
          Dataset, MCP Server & Commerce API
        </h1>
        <p className="text-sm text-[#57534E] mt-1 max-w-2xl">
          Inspect the active SQLite catalog, upload the official Twiggy Genie v1 dataset ZIP (R001–R120, D0001–D3000), run intent tests through Genie, or invoke live Streamable HTTP MCP tools.
        </p>
      </div>

      {/* Dataset status & ZIP importer */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6">
        <div className="bg-white border border-[#E7E5E4] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1C1917]">Active Dataset</h2>
              <p className="text-sm text-[#57534E] mt-0.5">
                {dataset?.source === 'sample_preview'
                  ? 'Sample Preview catalog (official Twiggy Genie v1 ZIP was not attached at build time)'
                  : dataset?.sourceLabel || 'Loaded'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/api/export/fastapi"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] border border-[#D6D3D1] rounded-lg hover:bg-[#F5F5F4] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download FastAPI
              </a>
              {dataset?.source !== 'sample_preview' && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={importing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#57534E] border border-[#D6D3D1] rounded-lg hover:bg-[#F5F5F4] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset sample
                </button>
              )}
            </div>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#F5F5F4]">
            <div>
              <dt className="text-xs text-[#57534E]">Restaurants</dt>
              <dd className="font-mono text-2xl font-medium text-[#1C1917] tabular-nums mt-0.5">
                {dataset?.restaurantCount ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#57534E]">Dishes</dt>
              <dd className="font-mono text-2xl font-medium text-[#1C1917] tabular-nums mt-0.5">
                {dataset?.dishCount ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#57534E]">Cities</dt>
              <dd className="font-mono text-2xl font-medium text-[#1C1917] tabular-nums mt-0.5">
                {dataset?.cities.length ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#57534E]">Intents</dt>
              <dd className="font-mono text-2xl font-medium text-[#1C1917] tabular-nums mt-0.5">
                {dataset?.intentCount ?? 0}
              </dd>
            </div>
          </dl>

          {dataset?.cities && dataset.cities.length > 0 && (
            <div className="text-xs text-[#57534E]">
              <span className="font-medium text-[#1C1917]">Cities:</span> {dataset.cities.join(' · ')}
            </div>
          )}

          {dataset?.warnings && dataset.warnings.length > 0 && (
            <div className="space-y-1 text-xs text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded-lg p-3">
              {dataset.warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          )}

          {dataset?.readmeMarkdown && (
            <details className="border-t border-[#F5F5F4] pt-3">
              <summary className="text-xs font-medium text-[#1C1917] cursor-pointer">
                Inspect README.md
              </summary>
              <pre className="mt-2 p-3 bg-[#FAFAF9] border border-[#E7E5E4] rounded-lg text-xs font-mono text-[#44403C] whitespace-pre-wrap max-h-60 overflow-y-auto thin-scroll">
                {dataset.readmeMarkdown}
              </pre>
            </details>
          )}
        </div>

        {/* Upload Dropzone */}
        <div className="bg-white border border-[#E7E5E4] rounded-xl p-6 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">Import Official ZIP</h2>
            <p className="text-xs text-[#57534E] mt-1 leading-relaxed">
              Upload your Twiggy Genie v1 <code className="font-mono">.zip</code> (or individual{' '}
              <code className="font-mono">restaurants.json/.csv</code>, <code className="font-mono">dishes.json/.csv</code>,{' '}
              <code className="font-mono">intents.json</code>, <code className="font-mono">README.md</code>). Original IDs R001–R120 and D0001–D3000 are preserved verbatim.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".zip,.json,.csv,.md,.txt"
            onChange={(e) => handleUpload(e.target.files)}
            className="hidden"
          />

          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-2 border border-dashed border-[#A8A29E] hover:border-[#C2410C] bg-[#FAFAF9] hover:bg-[#FFF7ED]/50 rounded-xl py-8 px-4 transition-colors"
          >
            <Upload className="w-6 h-6 text-[#C2410C]" />
            <span className="text-sm font-medium text-[#1C1917]">
              {importing ? 'Importing into SQLite…' : 'Choose dataset ZIP or files'}
            </span>
            <span className="text-xs text-[#78716C]">Supports up to 50 MB</span>
          </button>

          {importMsg && (
            <div
              className={`text-xs rounded-lg px-3 py-2 border ${
                importMsg.type === 'ok'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              {importMsg.text}
            </div>
          )}
        </div>
      </section>

      {/* Streamable HTTP MCP Inspector */}
      <section className="bg-white border border-[#E7E5E4] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">
              Streamable HTTP MCP Tool Tester
            </h2>
            <p className="text-xs text-[#57534E] mt-0.5 font-mono">
              POST /mcp · JSON-RPC 2.0 · {mcpTools.length} tools exposed · REST Commerce API at /api/v1
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5">
          <div className="space-y-1 max-h-[360px] overflow-y-auto thin-scroll pr-1">
            {mcpTools.map((t) => (
              <button
                key={t.name}
                type="button"
                onClick={() => handleSelectTool(t.name)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-mono transition-colors ${
                  selectedTool === t.name
                    ? 'bg-[#1C1917] text-white'
                    : 'text-[#44403C] hover:bg-[#F5F5F4]'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {activeToolDef && (
              <div className="text-xs text-[#57534E] flex items-start gap-2">
                <Wrench className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#C2410C]" />
                <span>{activeToolDef.description}</span>
              </div>
            )}
            <textarea
              value={toolArgsText}
              onChange={(e) => setToolArgsText(e.target.value)}
              rows={5}
              aria-label="MCP tool JSON arguments"
              className="w-full p-3 text-xs font-mono bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg text-[#1C1917]"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={toolRunning}
                onClick={runMcpTool}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#A8A29E] rounded-lg transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                {toolRunning ? 'Running…' : 'Execute tool'}
              </button>
              {toolOutput && (
                <span className="text-xs font-mono text-[#57534E] tabular-nums">
                  {toolOutput.isError ? 'Error' : 'Success'} · {toolOutput.durationMs}ms
                </span>
              )}
            </div>
            {toolOutput && (
              <pre className="p-3 bg-[#1C1917] text-[#F5F5F4] rounded-lg text-xs font-mono overflow-auto max-h-72 thin-scroll">
                {JSON.stringify(toolOutput.data, null, 2)}
              </pre>
            )}
          </div>
        </div>
      </section>

      {/* Intents Test Suite */}
      <section className="bg-white border border-[#E7E5E4] rounded-xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1C1917]">
            Intents Evaluation Suite ({intents.length})
          </h2>
          <p className="text-xs text-[#57534E] mt-0.5">
            Run any case from <code className="font-mono">intents.json</code> directly inside Genie to verify live tool calling and grounded responses.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E5E4] text-xs text-[#57534E]">
                <th className="py-2 pr-3 font-medium">ID</th>
                <th className="py-2 pr-3 font-medium">Utterance</th>
                <th className="py-2 pr-3 font-medium">Intent</th>
                <th className="py-2 pr-3 font-medium">Expected Tools</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {intents.map((item) => (
                <tr key={item.id} className="hover:bg-[#FAFAF9]">
                  <td className="py-2.5 pr-3 font-mono text-xs text-[#78716C] whitespace-nowrap">{item.id}</td>
                  <td className="py-2.5 pr-3 text-[#1C1917]">{item.utterance}</td>
                  <td className="py-2.5 pr-3 font-mono text-xs text-[#57534E] whitespace-nowrap">{item.intent}</td>
                  <td className="py-2.5 pr-3 font-mono text-xs text-[#57534E] whitespace-nowrap">
                    {item.expectedTools.join(', ') || '—'}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onRunIntentInGenie(item.utterance)}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-[#C2410C] hover:bg-[#FFF7ED] border border-[#FED7AA] rounded-md transition-colors"
                    >
                      <Play className="w-3 h-3" /> Run in Genie
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
